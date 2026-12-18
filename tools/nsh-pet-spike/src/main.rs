use std::{
    cell::Cell,
    path::PathBuf,
    ptr::NonNull,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicU8, Ordering},
    },
    time::Instant,
};

use block2::RcBlock;
use image::GenericImageView;
use nsh_pet_spike::{
    FLIPPING, HEAD_PAT_FACE, HEAD_TAP_EVENT, IDLE_FACE, OVERLAY_SIZE, SMALL_SIZE, STATIC_MODE,
    happy_sway_motion, motion_starts, overlay_image_offset, overlay_window_mode, stage_size,
    static_motion,
};
use nsh_platform_macos::{AppOptions, AppView, AssetBase, set_ui_sets};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, rc::Retained};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSAutoresizingMaskOptions, NSBackingStoreType,
    NSColor, NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSFloatingWindowLevel,
    NSPanel, NSResponder, NSScreen, NSView, NSWindowCollectionBehavior, NSWindowOcclusionState,
    NSWindowStyleMask,
};
use objc2_foundation::{
    NSObject, NSObjectProtocol, NSPoint, NSRect, NSRunLoop, NSRunLoopCommonModes, NSSize, NSString,
    NSTimer,
};

const APP_ID: &str = "com.qzq.zpet.nsh.spike";
const PET_WIDTH: usize = 1_529;
const PET_HEIGHT: usize = 2_048;
const WINDOW_WIDTH: f64 = SMALL_SIZE.0 as f64;
const WINDOW_HEIGHT: f64 = SMALL_SIZE.1 as f64;
// Match NSH's AppKit window drag threshold in logical points.
const DRAG_THRESHOLD: f64 = 3.0;
const SAMPLE_PREFIX: &str = "ZPET_IDLE_BREATHING ";
// The WebView experiment reports its first snapshot 4 s after attaching.
const SAMPLE_WARM_UP: f64 = 4.0;
const SAMPLE_READY_RETRY: f64 = 0.25;
const SAMPLE_READY_RETRIES: u32 = 80;
// The configured idle animation policy. A static arm reports the same policy
// and differs only by `mode`, like the WebView experiment's frozen arm.
const SAMPLE_POLICY: &str = r#"{"enabled":true,"cadence":"continuous","targetFps":60,"translateYPx":4,"rotateDeg":1.6,"scaleAmplitude":0.018,"breatheCycleMs":4800,"swayCycleMs":5600}"#;

#[derive(Clone, Copy)]
enum IdleMotion {
    Breathing,
    Static,
}

fn within_tap_distance(start: NSPoint, current: NSPoint) -> bool {
    (current.x - start.x).hypot(current.y - start.y) < DRAG_THRESHOLD
}

fn image_point(point: NSPoint, width: f64, height: f64) -> Option<(usize, usize)> {
    let image_scale = (width / PET_WIDTH as f64).min(height / PET_HEIGHT as f64);
    let horizontal_inset = (width - PET_WIDTH as f64 * image_scale) * 0.5;
    let vertical_inset = (height - PET_HEIGHT as f64 * image_scale) * 0.5;
    let pixel_x = ((point.x - horizontal_inset) / image_scale).floor() as isize;
    let pixel_y = ((point.y - vertical_inset) / image_scale).floor() as isize;
    if !(0..PET_WIDTH as isize).contains(&pixel_x) || !(0..PET_HEIGHT as isize).contains(&pixel_y) {
        return None;
    }
    Some((pixel_x as usize, pixel_y as usize))
}

fn overlay_subject_origin(viewport: NSSize) -> NSPoint {
    NSPoint::new(
        ((viewport.width - f64::from(OVERLAY_SIZE.0)) * 0.5).max(0.0),
        (viewport.height - f64::from(OVERLAY_SIZE.1) - 36.0).max(0.0),
    )
}

fn drag_origin(
    start: NSPoint,
    point: NSPoint,
    origin: NSPoint,
    stage: NSRect,
    viewport: NSSize,
) -> Option<NSPoint> {
    if stage.origin == origin && within_tap_distance(start, point) {
        return None;
    }
    Some(NSPoint::new(
        (origin.x + point.x - start.x).clamp(0.0, (viewport.width - stage.size.width).max(0.0)),
        (origin.y + point.y - start.y).clamp(0.0, (viewport.height - stage.size.height).max(0.0)),
    ))
}

fn source_pixel(
    point: NSPoint,
    size: NSSize,
    elapsed_ms: f32,
    state: u8,
    idle_motion: IdleMotion,
) -> Option<(usize, usize)> {
    let stage_width = size.width;
    let stage_height = size.height;
    let center = NSPoint::new(stage_width * 0.5, stage_height * 0.5);
    let (local_x, local_y) = match state {
        HEAD_PAT_FACE => {
            let (translate_x, rotate) = happy_sway_motion(elapsed_ms);
            let dx = point.x - center.x - translate_x;
            let dy = point.y - center.y;
            let radians = rotate.to_radians();
            let cosine = radians.cos();
            let sine = radians.sin();
            (
                cosine * dx + sine * dy + center.x,
                -sine * dx + cosine * dy + center.y,
            )
        }
        IDLE_FACE => {
            let (breathe, sway, scale) = match idle_motion {
                IdleMotion::Static => (0.0, 0.0, 1.0),
                IdleMotion::Breathing => {
                    let breathe =
                        (1.0 - (elapsed_ms / 4_800.0 * std::f32::consts::TAU).cos()) * 0.5;
                    let sway =
                        (elapsed_ms / 5_600.0 * std::f32::consts::TAU).sin() * 1.6_f32.to_radians();
                    (breathe, sway, 1.0 + breathe * 0.018)
                }
            };
            let dx = point.x - center.x;
            let dy = point.y - center.y + f64::from(4.0 * breathe);
            let cosine = f64::from(sway.cos());
            let sine = f64::from(sway.sin());
            (
                (cosine * dx + sine * dy) / f64::from(scale) + center.x,
                (-sine * dx + cosine * dy) / f64::from(scale) + center.y,
            )
        }
        _ => return None,
    };
    let (ox, oy) = if (stage_width as f32, stage_height as f32) == OVERLAY_SIZE {
        overlay_image_offset(state)
    } else {
        (0.0, 0.0)
    };
    image_point(
        NSPoint::new(local_x - f64::from(ox), local_y - f64::from(oy)),
        stage_width,
        stage_height,
    )
}

struct PetHitIvars {
    idle_alpha: Vec<u8>,
    head_pat_alpha: Vec<u8>,
    state: Arc<AtomicU8>,
    motion_epoch: Arc<Mutex<std::time::Instant>>,
    stage: Retained<NSView>,
    force_passthrough: bool,
}

define_class!(
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[ivars = PetHitIvars]
    #[name = "ZPetAlphaHitView"]
    struct PetHitView;

    unsafe impl NSObjectProtocol for PetHitView {}

    impl PetHitView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method_id(hitTest:))]
        fn hit_test(&self, point: NSPoint) -> Option<Retained<NSView>> {
            let superview = unsafe { self.superview() };
            let local_point = self.convertPoint_fromView(point, superview.as_deref());
            if self.alpha_hit(local_point) {
                unsafe { msg_send![super(self), hitTest: point] }
            } else {
                None
            }
        }
    }
);

impl PetHitView {
    fn new(
        mtm: MainThreadMarker,
        frame: NSRect,
        idle_alpha: Vec<u8>,
        head_pat_alpha: Vec<u8>,
        state: Arc<AtomicU8>,
        motion_epoch: Arc<Mutex<std::time::Instant>>,
        stage: Retained<NSView>,
    ) -> Retained<Self> {
        let this = mtm.alloc::<Self>().set_ivars(PetHitIvars {
            idle_alpha,
            head_pat_alpha,
            state,
            motion_epoch,
            stage,
            force_passthrough: overlay_window_mode() && sample_seconds().is_some(),
        });
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }

    fn alpha_hit(&self, point: NSPoint) -> bool {
        self.opaque_pixel_row(point).is_some()
    }

    fn head_hit(&self, point: NSPoint) -> bool {
        self.opaque_pixel_row(point)
            .is_some_and(|row| row < PET_HEIGHT / 2)
    }

    fn opaque_pixel_row(&self, point: NSPoint) -> Option<usize> {
        let state = self.ivars().state.load(Ordering::SeqCst);
        if state == FLIPPING {
            return None;
        }

        let alpha = if state == HEAD_PAT_FACE {
            &self.ivars().head_pat_alpha
        } else {
            &self.ivars().idle_alpha
        };
        let elapsed = self
            .ivars()
            .motion_epoch
            .lock()
            .expect("pet hit-test epoch lock")
            .elapsed()
            .as_secs_f32()
            * 1_000.0;
        let idle_motion = if static_motion() {
            IdleMotion::Static
        } else {
            IdleMotion::Breathing
        };
        let frame = self.ivars().stage.frame();
        let origin = frame.origin;
        let stage_point = NSPoint::new(point.x - origin.x, point.y - origin.y);
        let (pixel_x, pixel_y) =
            source_pixel(stage_point, frame.size, elapsed, state, idle_motion)?;

        let pixel_index = pixel_y * PET_WIDTH + pixel_x;
        (alpha[pixel_index] >= 128).then_some(pixel_y)
    }
}

fn alpha_raster(path: PathBuf) -> Vec<u8> {
    let bytes = std::fs::read(path).expect("spike image asset exists");
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::WebP)
        .expect("spike WebP asset decodes");
    assert_eq!(image.dimensions(), (1_529, 2_048));
    image.into_rgba8().pixels().map(|pixel| pixel[3]).collect()
}

fn update_pointer_passthrough(panel: &NSPanel, hit_view: &PetHitView) {
    // Sampling must never intercept the user's desktop input. This also keeps
    // the overlay arm from accidentally skewing the underlying application.
    if hit_view.ivars().force_passthrough {
        if !panel.ignoresMouseEvents() {
            panel.setIgnoresMouseEvents(true);
        }
        return;
    }
    if NSEvent::pressedMouseButtons() != 0 {
        return;
    }
    let screen_point = NSEvent::mouseLocation();
    let window_point = panel.convertPointFromScreen(screen_point);
    let view_point = hit_view.convertPoint_fromView(window_point, None);
    let ignores_mouse_events = !hit_view.alpha_hit(view_point);
    if panel.ignoresMouseEvents() != ignores_mouse_events {
        panel.setIgnoresMouseEvents(ignores_mouse_events);
    }
}

fn asset_directory() -> PathBuf {
    let asset_directory = |directory: PathBuf| {
        if directory.join("xiaoz-idle.webp").is_file() {
            directory
        } else {
            directory.join("nsh/assets")
        }
    };
    let executable_directory = std::env::current_exe()
        .ok()
        .and_then(|executable| executable.parent()?.parent().map(PathBuf::from))
        .map(|contents| asset_directory(contents.join("Resources")));

    if let Some(assets) = executable_directory.filter(|assets| assets.is_dir()) {
        return assets;
    }

    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets")
}

fn elapsed_ms() -> f64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}

fn sample_seconds() -> Option<f64> {
    // Same accepted range as the WebView experiment host.
    std::env::var("ZPET_IDLE_BREATHING_SAMPLE_MS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|milliseconds| (1_000..=300_000).contains(milliseconds))
        .map(|milliseconds| f64::from(milliseconds) / 1_000.0)
}

struct SampleScene {
    phase: &'static str,
    mode: &'static str,
    active: bool,
    starts: u64,
    timestamp_ms: f64,
    visible: bool,
    viewport: (f64, f64),
    stage: NSRect,
    ignores_mouse_events: bool,
    dpr: f64,
}

fn sample_scene(panel: &NSPanel, hit_view: &PetHitView, phase: &'static str) -> SampleScene {
    let size = panel.frame().size;

    SampleScene {
        phase,
        mode: if static_motion() {
            STATIC_MODE
        } else {
            "nsh-breathing"
        },
        active: motion_starts() > 0,
        starts: motion_starts(),
        timestamp_ms: elapsed_ms(),
        visible: panel.isVisible()
            && panel
                .occlusionState()
                .contains(NSWindowOcclusionState::Visible),
        viewport: (size.width, size.height),
        stage: hit_view.ivars().stage.frame(),
        ignores_mouse_events: panel.ignoresMouseEvents(),
        dpr: panel.backingScaleFactor(),
    }
}

// Same stdout line as the WebView experiment; ops/sample-mac-idle-breathing.py reads it.
fn sample_line(scene: &SampleScene) -> String {
    format!(
        "{SAMPLE_PREFIX}{{\"phase\":\"{}\",\"mode\":\"{}\",\"active\":{},\"renderer\":\"nsh\",\
         \"policy\":{SAMPLE_POLICY},\"callbacks\":0,\"starts\":{},\"styleWrites\":0,\"timestampMs\":{:.3},\
         \"visible\":{},\"viewport\":[{:.1},{:.1}],\"stage\":[{:.1},{:.1},{:.1},{:.1}],\"ignoresMouseEvents\":{},\"dpr\":{:.1},\
         \"image\":{{\"src\":\"xiaoz-idle.webp\",\"width\":{PET_WIDTH},\"height\":{PET_HEIGHT}}}}}",
        scene.phase,
        scene.mode,
        scene.active,
        scene.starts,
        scene.timestamp_ms,
        scene.visible,
        scene.viewport.0,
        scene.viewport.1,
        scene.stage.origin.x,
        scene.stage.origin.y,
        scene.stage.size.width,
        scene.stage.size.height,
        scene.ignores_mouse_events,
        scene.dpr,
    )
}

fn schedule_on_main(delay: f64, fire: impl Fn() + 'static) {
    let block = RcBlock::new(move |_: NonNull<NSTimer>| fire());
    let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(delay, false, &block) };
    unsafe {
        NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
    }
}

fn schedule_sample_start(
    panel: Retained<NSPanel>,
    hit_view: Retained<PetHitView>,
    seconds: f64,
    delay: f64,
    retries: u32,
) {
    schedule_on_main(delay, move || {
        let scene = sample_scene(&panel, &hit_view, "start");
        if scene.active && scene.visible {
            println!("{}", sample_line(&scene));
            let end_panel = panel.clone();
            let end_hit_view = hit_view.clone();
            schedule_on_main(seconds, move || {
                println!(
                    "{}",
                    sample_line(&sample_scene(&end_panel, &end_hit_view, "end"))
                );
            });
        } else if retries > 0 {
            schedule_sample_start(
                panel.clone(),
                hit_view.clone(),
                seconds,
                SAMPLE_READY_RETRY,
                retries - 1,
            );
        }
    });
}

fn main() -> std::process::ExitCode {
    set_ui_sets(vec![nsh_base::registry(), nsh_pet_spike::registry()]);
    let mtm = MainThreadMarker::new().expect("NSH pet spike runs on the AppKit main thread");
    let application = NSApplication::sharedApplication(mtm);
    application.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    let overlay = overlay_window_mode();
    let frame = if overlay {
        let Some(screen) = NSScreen::mainScreen(mtm) else {
            eprintln!("No main display available for the NSH overlay");
            return std::process::ExitCode::FAILURE;
        };
        screen.visibleFrame()
    } else {
        NSRect::new(
            NSPoint::new(200.0, 220.0),
            NSSize::new(WINDOW_WIDTH, WINDOW_HEIGHT),
        )
    };
    let (width, height) = stage_size();
    let options = AppOptions {
        app_id: APP_ID.to_owned(),
        title: "Z-Pet NSH Spike".to_owned(),
        size: (width as i32, height as i32),
        asset_base: Some(AssetBase::Directory(asset_directory())),
        transparent: true,
        activation_policy: nsh_platform_macos::ActivationPolicy::Accessory,
        ..AppOptions::default()
    };
    let surface = AppView::new(mtm, options);
    surface.load(nsh_platform_macos::App::Rust(
        nsh_platform_macos::Root::of::<nsh_pet_spike::PetStage>().app_id(APP_ID),
    ));

    let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        frame,
        style,
        NSBackingStoreType::Buffered,
        false,
    );
    panel.setTitle(&NSString::from_str("Z-Pet NSH Spike"));
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(false);
    panel.setLevel(NSFloatingWindowLevel);
    panel.setHidesOnDeactivate(false);
    if overlay {
        panel.setIgnoresMouseEvents(true);
        panel.setMovable(false);
        panel.setMovableByWindowBackground(false);
    }
    panel.setAcceptsMouseMovedEvents(true);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    let subject_origin = if overlay {
        // Replay the WebView experiment’s saved placement without accessing its profile.
        std::env::var("ZPET_NSH_STAGE_ORIGIN")
            .ok()
            .and_then(|v| {
                let (x, y) = v.split_once(',')?;
                let point = NSPoint::new(x.parse().ok()?, y.parse().ok()?);
                (point.x >= 0.0
                    && point.y >= 0.0
                    && point.x + f64::from(width) <= frame.size.width
                    && point.y + f64::from(height) <= frame.size.height)
                    .then_some(point)
            })
            .unwrap_or_else(|| overlay_subject_origin(frame.size))
    } else {
        NSPoint::new(0.0, 0.0)
    };
    let hit_view = PetHitView::new(
        mtm,
        NSRect::new(NSPoint::new(0.0, 0.0), frame.size),
        alpha_raster(asset_directory().join("@nsh-pet-spike/xiaoz-idle.webp")),
        alpha_raster(asset_directory().join("@nsh-pet-spike/xiaoz-feedback-head-pat.webp")),
        nsh_pet_spike::set_hit_state(),
        nsh_pet_spike::motion_epoch(),
        surface.view(),
    );
    surface.view().setFrame(NSRect::new(
        subject_origin,
        NSSize::new(f64::from(width), f64::from(height)),
    ));
    if overlay {
        surface
            .view()
            .setAutoresizingMask(NSAutoresizingMaskOptions::empty());
    } else {
        hit_view.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
        surface.view().setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
    }
    hit_view.addSubview(&surface.view());
    panel.setContentView(Some(&hit_view));
    let local_panel = panel.clone();
    let local_hit_view = hit_view.clone();
    let host = surface.host();
    let tap_start = Cell::new(None);
    let drag_start = Cell::new(None::<(NSPoint, NSPoint)>);
    let local_monitor = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        let mouse = unsafe { event.as_ref() };
        let same_panel = mouse.windowNumber() == local_panel.windowNumber();
        // The overlay has a fixed, click-through host window. Only the local
        // subject frame moves while a pointer gesture is active.
        match mouse.r#type() {
            NSEventType::LeftMouseDown => {
                tap_start.set(None);
                drag_start.set(None);
                if same_panel
                    && !mouse
                        .modifierFlags()
                        .contains(NSEventModifierFlags::Control)
                {
                    let location = mouse.locationInWindow();
                    let point = local_hit_view.convertPoint_fromView(location, None);
                    if overlay && local_hit_view.alpha_hit(point) {
                        drag_start.set(Some((point, local_hit_view.ivars().stage.frame().origin)));
                    }
                    if local_hit_view.head_hit(point) {
                        tap_start.set(Some(location));
                    }
                }
            }
            NSEventType::LeftMouseDragged => {
                let location = mouse.locationInWindow();
                if tap_start
                    .get()
                    .is_some_and(|start| !same_panel || !within_tap_distance(start, location))
                {
                    tap_start.set(None);
                }
                if same_panel && let Some((start, origin)) = drag_start.get() {
                    let point = local_hit_view.convertPoint_fromView(location, None);
                    let stage = &local_hit_view.ivars().stage;
                    if let Some(next) = drag_origin(
                        start,
                        point,
                        origin,
                        stage.frame(),
                        local_hit_view.bounds().size,
                    ) {
                        stage.setFrameOrigin(next);
                    }
                }
            }
            NSEventType::LeftMouseUp => {
                drag_start.set(None);
                if tap_start.take().is_some_and(|start| {
                    same_panel && within_tap_distance(start, mouse.locationInWindow())
                }) {
                    host.send(HEAD_TAP_EVENT, nsh_core::JsonValue::Null)
                        .expect("valid spike head-tap event");
                }
            }
            _ => {}
        }
        update_pointer_passthrough(&local_panel, &local_hit_view);
        event.as_ptr()
    });
    let global_panel = Retained::from(&panel);
    let global_hit_view = Retained::from(&hit_view);
    let global_monitor = RcBlock::new(move |_: NonNull<NSEvent>| {
        update_pointer_passthrough(&global_panel, &global_hit_view);
    });
    let monitor_mask = NSEventMask::MouseMoved
        | NSEventMask::LeftMouseUp
        | NSEventMask::RightMouseUp
        | NSEventMask::OtherMouseUp;
    let _local_monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            monitor_mask | NSEventMask::LeftMouseDown | NSEventMask::LeftMouseDragged,
            &local_monitor,
        )
    };
    let _global_monitor =
        NSEvent::addGlobalMonitorForEventsMatchingMask_handler(monitor_mask, &global_monitor);
    let polling_panel = Retained::from(&panel);
    let polling_view = Retained::from(&hit_view);
    let polling = RcBlock::new(move |_: NonNull<NSTimer>| {
        update_pointer_passthrough(&polling_panel, &polling_view);
    });
    let timer = unsafe {
        NSTimer::scheduledTimerWithTimeInterval_repeats_block(1.0 / 60.0, true, &polling)
    };
    unsafe {
        NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
    }
    update_pointer_passthrough(&panel, &hit_view);
    panel.orderFrontRegardless();
    if let Some(seconds) = sample_seconds() {
        schedule_sample_start(
            panel.clone(),
            hit_view.clone(),
            seconds,
            SAMPLE_WARM_UP,
            SAMPLE_READY_RETRIES,
        );
    }
    application.run();
    std::process::ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    fn small_source_pixel(
        point: NSPoint,
        elapsed: f32,
        state: u8,
        idle: IdleMotion,
    ) -> Option<(usize, usize)> {
        source_pixel(
            point,
            NSSize::new(WINDOW_WIDTH, WINDOW_HEIGHT),
            elapsed,
            state,
            idle,
        )
    }

    #[test]
    fn head_tap_distance_excludes_native_window_drags() {
        let start = NSPoint::new(196.0, 120.0);

        assert!(within_tap_distance(start, NSPoint::new(198.0, 121.0)));
        assert!(!within_tap_distance(start, NSPoint::new(199.0, 120.0)));
    }

    #[test]
    fn hit_coordinates_follow_top_and_bottom_of_the_source_image() {
        let top = small_source_pixel(
            NSPoint::new(WINDOW_WIDTH * 0.5, 0.0),
            0.0,
            IDLE_FACE,
            IdleMotion::Breathing,
        )
        .unwrap();
        let middle = small_source_pixel(
            NSPoint::new(WINDOW_WIDTH * 0.5, WINDOW_HEIGHT * 0.5),
            0.0,
            IDLE_FACE,
            IdleMotion::Breathing,
        )
        .unwrap();
        let bottom = small_source_pixel(
            NSPoint::new(WINDOW_WIDTH * 0.5, WINDOW_HEIGHT - 0.25),
            0.0,
            IDLE_FACE,
            IdleMotion::Breathing,
        )
        .unwrap();

        assert_eq!(top.1, 0);
        assert_eq!(middle.1, PET_HEIGHT / 2);
        assert_eq!(bottom.1, PET_HEIGHT - 1);
    }

    #[test]
    fn static_idle_motion_holds_the_neutral_pose() {
        let crown = NSPoint::new(WINDOW_WIDTH * 0.5, 0.0);

        assert_eq!(
            small_source_pixel(crown, 2_400.0, IDLE_FACE, IdleMotion::Static),
            small_source_pixel(crown, 0.0, IDLE_FACE, IdleMotion::Static)
        );
        assert_ne!(
            small_source_pixel(crown, 2_400.0, IDLE_FACE, IdleMotion::Static),
            small_source_pixel(crown, 2_400.0, IDLE_FACE, IdleMotion::Breathing)
        );
    }

    #[test]
    fn sample_line_matches_the_webview_experiment_protocol() {
        let scene = SampleScene {
            phase: "start",
            mode: "nsh-breathing",
            active: true,
            starts: 1,
            timestamp_ms: 4_000.5,
            visible: true,
            viewport: (392.0, 512.0),
            stage: NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(392.0, 512.0)),
            ignores_mouse_events: true,
            dpr: 2.0,
        };

        let line = sample_line(&scene);
        let payload = line
            .strip_prefix(SAMPLE_PREFIX)
            .expect("sampler line prefix");
        assert!(payload.starts_with(r#"{"phase":"start","mode":"nsh-breathing","active":true,"renderer":"nsh","policy":{"enabled":true,"cadence":"continuous","targetFps":60,"translateYPx":4,"rotateDeg":1.6,"scaleAmplitude":0.018,"breatheCycleMs":4800,"swayCycleMs":5600},"callbacks":0,"starts":1,"styleWrites":0,"timestampMs":4000.500,"visible":true,"viewport":[392.0,512.0],"stage":[0.0,0.0,392.0,512.0],"ignoresMouseEvents":true,"dpr":2.0,"image":{"src":"xiaoz-idle.webp","width":1529,"height":2048}}"#));
        let static_line = sample_line(&SampleScene {
            mode: STATIC_MODE,
            ..scene
        });
        assert!(static_line.contains(r#""mode":"nsh-static","active":true"#));
        assert!(static_line.contains(r#""policy":{"enabled":true,"cadence":"continuous""#));
    }

    #[test]
    fn transparent_horizontal_letterbox_is_outside_the_source_image() {
        assert_eq!(
            small_source_pixel(
                NSPoint::new(0.0, WINDOW_HEIGHT * 0.5),
                0.0,
                IDLE_FACE,
                IdleMotion::Breathing
            ),
            None
        );
    }

    #[test]
    fn overlay_arm_matches_webview_subject_geometry_on_4k_work_area() {
        let viewport = NSSize::new(1920.0, 956.0);
        let origin = overlay_subject_origin(viewport);
        assert_eq!(origin, NSPoint::new(800.0, 480.0));
        let size = NSSize::new(f64::from(OVERLAY_SIZE.0), f64::from(OVERLAY_SIZE.1));
        assert_eq!(size, NSSize::new(320.0, 440.0));
        let (x, y) = overlay_image_offset(IDLE_FACE);
        let centered = NSPoint::new(160.0 + f64::from(x), 220.0 + f64::from(y));
        assert_eq!(
            source_pixel(centered, size, 0.0, IDLE_FACE, IdleMotion::Static),
            Some((764, 1024))
        );
        assert!((y - 19.92).abs() < 0.1);
        assert_eq!(
            image_point(NSPoint::new(160.0, 0.0), size.width, size.height),
            None
        );
        assert_eq!(
            image_point(NSPoint::new(160.0, 220.0), size.width, size.height),
            Some((764, 1024))
        );
    }

    #[test]
    fn overlay_drag_preserves_grab_offset_and_clamps_without_moving_panel() {
        let viewport = NSSize::new(1920.0, 956.0);
        let origin = overlay_subject_origin(viewport);
        let start = NSPoint::new(960.0, 580.0);
        let frame = NSRect::new(origin, NSSize::new(320.0, 440.0));
        let drag = |x, y| drag_origin(start, NSPoint::new(x, y), origin, frame, viewport);
        assert_eq!(drag(961.0, 581.0), None);
        assert_eq!(drag(1000.0, 492.0), Some(NSPoint::new(840.0, 392.0)));
        assert_eq!(drag(-10.0, 1100.0), Some(NSPoint::new(0.0, 516.0)));
    }

    #[test]
    fn head_pat_hit_coordinates_follow_the_happy_sway_transform() {
        let elapsed_ms = 270.0;
        let expected = (1_050, 900);
        let (translate_x, rotate) = happy_sway_motion(elapsed_ms);
        let image_scale = WINDOW_HEIGHT / PET_HEIGHT as f64;
        let horizontal_inset = (WINDOW_WIDTH - PET_WIDTH as f64 * image_scale) * 0.5;
        let image_point = NSPoint::new(
            horizontal_inset + (expected.0 as f64 + 0.5) * image_scale,
            (expected.1 as f64 + 0.5) * image_scale,
        );
        let center_x = WINDOW_WIDTH * 0.5;
        let center_y = WINDOW_HEIGHT * 0.5;
        let dx = image_point.x - center_x;
        let dy = image_point.y - center_y;
        let radians = rotate.to_radians();
        let cosine = radians.cos();
        let sine = radians.sin();
        let screen_point = NSPoint::new(
            center_x + translate_x + cosine * dx - sine * dy,
            center_y + sine * dx + cosine * dy,
        );
        let source = small_source_pixel(
            screen_point,
            elapsed_ms,
            HEAD_PAT_FACE,
            IdleMotion::Breathing,
        )
        .unwrap();

        assert!((source.0 as isize - expected.0 as isize).abs() <= 1);
        assert!((source.1 as isize - expected.1 as isize).abs() <= 1);
    }
}
