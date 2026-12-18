//! Opt-in macOS NSH pet surface used by the isolated ZP-2026-0214 host trial.
//! AppKit objects remain on Tauri's main thread and this module never starts
//! another NSApplication event loop.

use std::{
    cell::{Cell, RefCell},
    path::{Path, PathBuf},
    ptr::NonNull,
    rc::Rc,
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};

use block2::RcBlock;
use image::GenericImageView;
use nsh_pet_spike::{
    handoff::Material,
    pose::{self, Frame},
    HEAD_TAP_EVENT, OVERLAY_SIZE, SMALL_SIZE,
};
use nsh_platform_macos::{set_ui_sets, App, AppOptions, AppView, AssetBase};
use objc2::{
    define_class, msg_send, rc::Retained, runtime::AnyObject, DefinedClass, MainThreadMarker,
    MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSAutoresizingMaskOptions, NSBackingStoreType, NSColor, NSEvent, NSEventMask,
    NSEventType, NSFloatingWindowLevel, NSPanel, NSResponder, NSScreen, NSView,
    NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::{
    NSObject, NSObjectProtocol, NSPoint, NSRect, NSRunLoop, NSRunLoopCommonModes, NSSize, NSString,
    NSTimer,
};
use tauri::{Manager, Runtime};

const EXPERIMENT_IDENTIFIER_PREFIX: &str = "com.qzq.zpet.nsh.";
const PET_WIDTH: usize = 1_529;
const PET_HEIGHT: usize = 2_048;
const DRAG_THRESHOLD: f64 = 3.0;
const SAMPLE_PREFIX: &str = "ZPET_IDLE_BREATHING ";
static VISIBLE: AtomicBool = AtomicBool::new(false);

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

pub(crate) fn requested<R: Runtime>(manager: &impl Manager<R>) -> bool {
    std::env::var("ZPET_NSH_PET_HOST").as_deref() == Ok("1")
        && manager
            .config()
            .identifier
            .starts_with(EXPERIMENT_IDENTIFIER_PREFIX)
}

pub(crate) fn validate<R: Runtime>(manager: &impl Manager<R>) -> Result<bool, String> {
    if std::env::var("ZPET_NSH_PET_HOST").as_deref() != Ok("1") {
        return Ok(false);
    }
    if !cfg!(target_os = "macos") {
        return Err("The NSH pet host trial is available only on macOS".into());
    }
    if !cfg!(feature = "nsh-pet-host") {
        return Err("The NSH pet host trial requires the nsh-pet-host build feature".into());
    }
    if !manager
        .config()
        .identifier
        .starts_with(EXPERIMENT_IDENTIFIER_PREFIX)
    {
        return Err(
            "The NSH pet host trial requires an isolated com.qzq.zpet.nsh.* identifier".into(),
        );
    }
    if std::env::var("ZPET_PET_WINDOW_MODE").as_deref() == Ok("single-display-overlay") {
        return Err(
            "The NSH pet host trial cannot be combined with the WebView overlay experiment".into(),
        );
    }
    Ok(true)
}

pub(crate) fn initialize<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<(), String> {
    let enabled = validate(app)?;
    if !enabled {
        return Ok(());
    }
    let mtm = MainThreadMarker::new().ok_or("NSH host setup must run on the AppKit main thread")?;
    let assets = asset_directory(app)?;
    let data_dir = crate::profile::app_support::local_data_dir(app)?.join("nsh-pet");
    std::fs::create_dir_all(&data_dir).map_err(|error| error.to_string())?;
    let overlay = nsh_pet_spike::overlay_window_mode();
    let (pet_width, pet_height) = nsh_pet_spike::stage_size();

    set_ui_sets(vec![nsh_base::registry(), nsh_pet_spike::registry()]);
    let _application = NSApplication::sharedApplication(mtm);
    let options = AppOptions {
        app_id: "com.qzq.zpet.nsh-pet-host".into(),
        title: "z-pet NSH trial".into(),
        size: (pet_width as i32, pet_height as i32),
        asset_base: Some(AssetBase::Directory(assets.clone())),
        data_dir: Some(data_dir),
        transparent: true,
        activation_policy: nsh_platform_macos::ActivationPolicy::Accessory,
        ..AppOptions::default()
    };
    let surface = AppView::new(mtm, options);
    let pose = pose::register(&surface, mtm);
    let trace: Rc<dyn Fn()> = Rc::new(pose::trace(pose.clone()));
    let root = || {
        App::Rust(
            nsh_platform_macos::Root::of::<nsh_pet_spike::PetStage>()
                .app_id("com.qzq.zpet.nsh-pet-host"),
        )
    };
    surface.load(root());

    let screen = NSScreen::mainScreen(mtm).ok_or("No main display is available for the NSH pet")?;
    let work = screen.visibleFrame();
    let viewport = if overlay {
        work.size
    } else {
        NSSize::new(f64::from(pet_width), f64::from(pet_height))
    };
    let frame = NSRect::new(
        if overlay {
            work.origin
        } else {
            NSPoint::new(
                (work.origin.x + (work.size.width - viewport.width) / 2.0).max(work.origin.x),
                (work.origin.y + 36.0).max(work.origin.y),
            )
        },
        viewport,
    );
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        frame,
        NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
        NSBackingStoreType::Buffered,
        false,
    );
    panel.setTitle(&NSString::from_str("z-pet"));
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(false);
    panel.setLevel(NSFloatingWindowLevel);
    panel.setHidesOnDeactivate(false);
    panel.setIgnoresMouseEvents(true);
    panel.setAcceptsMouseMovedEvents(true);
    if overlay {
        panel.setMovable(false);
        panel.setMovableByWindowBackground(false);
    }
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );

    let content = surface.view();
    let subject_origin = if overlay {
        overlay_subject_origin(viewport)
    } else {
        NSPoint::new(0.0, 0.0)
    };
    content.setFrame(NSRect::new(
        subject_origin,
        NSSize::new(f64::from(pet_width), f64::from(pet_height)),
    ));
    content.setAutoresizingMask(if overlay {
        NSAutoresizingMaskOptions::empty()
    } else {
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable
    });
    let hit_view = AlphaHitView::new(
        mtm,
        NSRect::new(NSPoint::new(0.0, 0.0), frame.size),
        pose,
        content.clone(),
        &assets,
        overlay,
    );
    if !overlay {
        hit_view.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
    }
    hit_view.addSubview(&content);
    panel.setContentView(Some(&hit_view));

    let local_panel = panel.clone();
    let local_hit = hit_view.clone();
    let local_host = surface.host();
    let tap = Cell::new(None::<(NSPoint, u64)>);
    let drag = Cell::new(None::<(NSPoint, NSPoint)>);
    let local_monitor = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        let event_ptr = event.as_ptr();
        let event = unsafe { event.as_ref() };
        if event.windowNumber() == local_panel.windowNumber() {
            let location = event.locationInWindow();
            let pose = local_hit.pose_frame();
            match event.r#type() {
                NSEventType::LeftMouseDown => {
                    tap.set(None);
                    drag.set(None);
                    if let Some(row) =
                        local_hit.opaque_pixel_row(local_hit.convertPoint_fromView(location, None))
                    {
                        if overlay {
                            drag.set(Some((
                                local_hit.convertPoint_fromView(location, None),
                                local_hit.stage_frame().origin,
                            )));
                        }
                        if row < PET_HEIGHT / 2 {
                            tap.set(Some((location, pose.get().generation)));
                        }
                    }
                }
                NSEventType::LeftMouseDragged => {
                    let point = local_hit.convertPoint_fromView(location, None);
                    if tap
                        .get()
                        .is_some_and(|(start, _)| !within_tap_distance(start, location))
                    {
                        tap.set(None);
                    }
                    if let Some((start, origin)) = drag.get() {
                        if let Some(next) = drag_origin(
                            start,
                            point,
                            origin,
                            local_hit.stage_frame(),
                            local_hit.bounds().size,
                        ) {
                            local_hit.ivars().stage.setFrameOrigin(next);
                        }
                    }
                }
                NSEventType::LeftMouseUp => {
                    drag.set(None);
                    if let Some((start, generation)) = tap.take() {
                        if within_tap_distance(start, location)
                            && pose.get().generation == generation
                            && pose.get().hit().is_some()
                        {
                            let _ = local_host.send(HEAD_TAP_EVENT, generation.into());
                        }
                    }
                }
                _ => {}
            }
        }
        update_pointer_passthrough(&local_panel, &local_hit);
        event_ptr
    });
    let local_token = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::MouseMoved
                | NSEventMask::LeftMouseDown
                | NSEventMask::LeftMouseDragged
                | NSEventMask::LeftMouseUp,
            &local_monitor,
        )
    };
    let global_panel = panel.clone();
    let global_hit = hit_view.clone();
    let global_monitor = RcBlock::new(move |_: NonNull<NSEvent>| {
        update_pointer_passthrough(&global_panel, &global_hit);
    });
    let global_token = NSEvent::addGlobalMonitorForEventsMatchingMask_handler(
        NSEventMask::MouseMoved | NSEventMask::LeftMouseUp,
        &global_monitor,
    );

    let mut host = Host {
        panel,
        hit_view,
        surface,
        local_token,
        global_token,
        timer: None,
        trace,
        root,
    };
    host.show();
    if let Some(seconds) = sample_seconds() {
        schedule_sample(seconds, 4.0);
    }
    HOST.with(|slot| *slot.borrow_mut() = Some(host));
    eprintln!("ZPET_NSH_HOST {{\"event\":\"ready\",\"webviewCount\":0,\"renderer\":\"nsh\"}}");
    Ok(())
}

fn sample_seconds() -> Option<f64> {
    std::env::var("ZPET_IDLE_BREATHING_SAMPLE_MS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|milliseconds| (1_000..=300_000).contains(milliseconds))
        .map(|milliseconds| f64::from(milliseconds) / 1_000.0)
}

fn schedule_sample(seconds: f64, delay: f64) {
    let block = RcBlock::new(move |_: NonNull<NSTimer>| {
        if !is_visible() {
            return;
        }
        println!("{}", sample_line("start"));
        let end = RcBlock::new(move |_: NonNull<NSTimer>| {
            if is_visible() {
                println!("{}", sample_line("end"));
            }
        });
        let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(seconds, false, &end) };
        unsafe {
            NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
        }
    });
    let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(delay, false, &block) };
    unsafe {
        NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
    }
}

fn sample_line(phase: &str) -> String {
    let (visible, ignores_mouse_events, dpr, viewport, stage) = HOST.with(|slot| {
        let slot = slot.borrow();
        slot.as_ref()
            .map(|host| {
                (
                    host.panel.isVisible(),
                    host.panel.ignoresMouseEvents(),
                    host.panel.backingScaleFactor(),
                    host.hit_view.bounds().size,
                    host.hit_view.stage_frame(),
                )
            })
            .unwrap_or((
                false,
                true,
                1.0,
                NSSize::new(0.0, 0.0),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0)),
            ))
    });
    let motion =
        std::env::var("ZPET_IDLE_BREATHING_MODE").unwrap_or_else(|_| "nsh-breathing".into());
    format!(
        "{SAMPLE_PREFIX}{{\"phase\":\"{phase}\",\"mode\":\"{motion}\",\"active\":true,\"renderer\":\"nsh\",\"policy\":{{\"enabled\":true,\"cadence\":\"continuous\",\"targetFps\":60,\"translateYPx\":4,\"rotateDeg\":1.6,\"scaleAmplitude\":0.018,\"breatheCycleMs\":4800,\"swayCycleMs\":5600}},\"callbacks\":0,\"starts\":{},\"styleWrites\":0,\"timestampMs\":{:.3},\"visible\":{visible},\"viewport\":[{:.1},{:.1}],\"stage\":[{:.1},{:.1},{:.1},{:.1}],\"ignoresMouseEvents\":{ignores_mouse_events},\"dpr\":{dpr:.1},\"image\":{{\"src\":\"xiaoz-idle.webp\",\"width\":1529,\"height\":2048}}}}",
        nsh_pet_spike::motion_starts(),
        sample_elapsed_ms(),
        viewport.width,
        viewport.height,
        stage.origin.x,
        stage.origin.y,
        stage.size.width,
        stage.size.height,
    )
}

fn sample_elapsed_ms() -> f64 {
    use std::sync::OnceLock;
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}

pub(crate) fn is_visible() -> bool {
    VISIBLE.load(Ordering::Acquire)
}

pub(crate) fn show<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<(), String> {
    with_host(app, |host| host.show())
}

pub(crate) fn hide<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<(), String> {
    with_host(app, |host| host.hide())
}

pub(crate) fn shutdown() {
    HOST.with(|slot| {
        if let Some(mut host) = slot.borrow_mut().take() {
            host.hide();
            host.surface.stop();
            unsafe {
                if let Some(token) = &host.local_token {
                    NSEvent::removeMonitor(token);
                }
                if let Some(token) = &host.global_token {
                    NSEvent::removeMonitor(token);
                }
            }
            host.panel.close();
        }
    });
}

fn with_host<R: Runtime>(
    app: &tauri::AppHandle<R>,
    action: impl FnOnce(&mut Host) + Send + 'static,
) -> Result<(), String> {
    if MainThreadMarker::new().is_some() {
        return HOST.with(|slot| {
            let mut slot = slot.borrow_mut();
            let host = slot
                .as_mut()
                .ok_or_else(|| "NSH pet surface is unavailable".to_string())?;
            action(host);
            Ok(())
        });
    }
    let app = app.clone();
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let result = HOST.with(|slot| {
            let mut slot = slot.borrow_mut();
            let host = slot
                .as_mut()
                .ok_or_else(|| "NSH pet surface is unavailable".to_string())?;
            action(host);
            Ok(())
        });
        let _ = tx.send(result);
    })
    .map_err(|error| error.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(3))
        .map_err(|error| format!("Timed out dispatching NSH surface action: {error}"))?
}

struct Host {
    panel: Retained<NSPanel>,
    hit_view: Retained<AlphaHitView>,
    surface: Rc<AppView>,
    local_token: Option<Retained<AnyObject>>,
    global_token: Option<Retained<AnyObject>>,
    timer: Option<Retained<NSTimer>>,
    trace: Rc<dyn Fn()>,
    root: fn() -> App,
}

impl Host {
    fn show(&mut self) {
        if VISIBLE.swap(true, Ordering::AcqRel) {
            return;
        }
        self.surface.load((self.root)());
        self.panel.orderFrontRegardless();
        let panel = self.panel.clone();
        let hit_view = self.hit_view.clone();
        let trace = self.trace.clone();
        let timer_block = RcBlock::new(move |_: NonNull<NSTimer>| {
            trace();
            update_pointer_passthrough(&panel, &hit_view);
        });
        let timer = unsafe {
            NSTimer::scheduledTimerWithTimeInterval_repeats_block(1.0 / 60.0, true, &timer_block)
        };
        unsafe {
            NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
        }
        self.timer = Some(timer);
        update_pointer_passthrough(&self.panel, &self.hit_view);
    }

    fn hide(&mut self) {
        if !VISIBLE.swap(false, Ordering::AcqRel) {
            return;
        }
        self.panel.setIgnoresMouseEvents(true);
        self.panel.orderOut(None);
        if let Some(timer) = self.timer.take() {
            timer.invalidate();
        }
        self.surface.stop();
    }
}

struct HitIvars {
    alpha: [Option<Vec<u8>>; 3],
    pose: Rc<Cell<Frame>>,
    stage: Retained<NSView>,
    overlay: bool,
}

define_class!(
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[ivars = HitIvars]
    #[name = "ZPetNshHostAlphaHitView"]
    struct AlphaHitView;
    unsafe impl NSObjectProtocol for AlphaHitView {}
    impl AlphaHitView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool { true }
        #[unsafe(method_id(hitTest:))]
        fn hit_test(&self, point: NSPoint) -> Option<Retained<NSView>> {
            let parent = unsafe { self.superview() };
            let local = self.convertPoint_fromView(point, parent.as_deref());
            if self.alpha_hit(local) { unsafe { msg_send![super(self), hitTest: point] } } else { None }
        }
    }
);

impl AlphaHitView {
    fn new(
        mtm: MainThreadMarker,
        frame: NSRect,
        pose: Rc<Cell<Frame>>,
        stage: Retained<NSView>,
        root: &Path,
        overlay: bool,
    ) -> Retained<Self> {
        let alpha = [Material::Idle, Material::HeadPat, Material::Working]
            .map(|material| alpha_raster(&asset_path(&root, material.file())));
        let this = mtm.alloc::<Self>().set_ivars(HitIvars {
            alpha,
            pose,
            stage,
            overlay,
        });
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }
    fn pose_frame(&self) -> Rc<Cell<Frame>> {
        self.ivars().pose.clone()
    }
    fn stage_frame(&self) -> NSRect {
        self.ivars().stage.frame()
    }
    fn alpha_hit(&self, point: NSPoint) -> bool {
        self.opaque_pixel_row(point).is_some()
    }
    fn opaque_pixel_row(&self, point: NSPoint) -> Option<usize> {
        let pose = self.ivars().pose.get();
        let (material, _) = pose.hit()?;
        let alpha = self.ivars().alpha[material as usize].as_ref()?;
        let stage = self.stage_frame();
        let point = NSPoint::new(point.x - stage.origin.x, point.y - stage.origin.y);
        let (x, y) = source_pixel(point, stage.size, pose, self.ivars().overlay)?;
        (*alpha.get(y * PET_WIDTH + x)? >= 128).then_some(y)
    }
}

fn source_pixel(
    point: NSPoint,
    size: NSSize,
    frame: Frame,
    overlay: bool,
) -> Option<(usize, usize)> {
    let (material, [x, y, scale, tilt]) = frame.hit()?;
    if !point.x.is_finite()
        || !point.y.is_finite()
        || (size.width, size.height)
            != if overlay {
                (f64::from(OVERLAY_SIZE.0), f64::from(OVERLAY_SIZE.1))
            } else {
                (f64::from(SMALL_SIZE.0), f64::from(SMALL_SIZE.1))
            }
    {
        return None;
    }
    let (offset_x, offset_y) = if overlay {
        material.offset()
    } else {
        (0.0, 0.0)
    };
    let (cx, cy) = (size.width / 2.0, size.height / 2.0);
    let (dx, dy) = (point.x - cx, point.y - cy - y);
    let (sine, cosine) = tilt.to_radians().sin_cos();
    let local = NSPoint::new(
        (cosine * dx + sine * dy) / scale + cx - x - f64::from(offset_x),
        (-sine * dx + cosine * dy) / scale + cy - f64::from(offset_y),
    );
    image_point(local, size.width, size.height)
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

fn image_point(point: NSPoint, width: f64, height: f64) -> Option<(usize, usize)> {
    let scale = (width / PET_WIDTH as f64).min(height / PET_HEIGHT as f64);
    let x = ((point.x - (width - PET_WIDTH as f64 * scale) * 0.5) / scale).floor() as isize;
    let y = ((point.y - (height - PET_HEIGHT as f64 * scale) * 0.5) / scale).floor() as isize;
    if !(0..PET_WIDTH as isize).contains(&x) || !(0..PET_HEIGHT as isize).contains(&y) {
        return None;
    }
    Some((x as usize, y as usize))
}

fn alpha_raster(path: &Path) -> Option<Vec<u8>> {
    let image =
        image::load_from_memory_with_format(&std::fs::read(path).ok()?, image::ImageFormat::WebP)
            .ok()?;
    if image.dimensions() != (PET_WIDTH as u32, PET_HEIGHT as u32) {
        return None;
    }
    Some(image.into_rgba8().pixels().map(|pixel| pixel[3]).collect())
}

fn asset_directory<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    if let Ok(resources) = app.path().resource_dir() {
        let path = resources.join("nsh/assets");
        if path.is_dir() {
            return Ok(path);
        }
    }
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tools/nsh-pet-spike/assets");
    path.is_dir()
        .then_some(path)
        .ok_or_else(|| "NSH pet assets are unavailable".into())
}

fn asset_path(root: &Path, name: &str) -> PathBuf {
    let direct = root.join(name);
    if direct.is_file() {
        return direct;
    }
    root.join("@nsh-pet-spike").join(name)
}

fn update_pointer_passthrough(panel: &NSPanel, hit_view: &AlphaHitView) {
    if !VISIBLE.load(Ordering::Acquire) || NSEvent::pressedMouseButtons() != 0 {
        return;
    }
    let screen = NSEvent::mouseLocation();
    let window = panel.convertPointFromScreen(screen);
    let local = hit_view.convertPoint_fromView(window, None);
    panel.setIgnoresMouseEvents(!hit_view.alpha_hit(local));
}

fn within_tap_distance(start: NSPoint, current: NSPoint) -> bool {
    (current.x - start.x).hypot(current.y - start.y) < DRAG_THRESHOLD
}

fn overlay_subject_origin(viewport: NSSize) -> NSPoint {
    NSPoint::new(
        ((viewport.width - f64::from(OVERLAY_SIZE.0)) * 0.5).max(0.0),
        (viewport.height - f64::from(OVERLAY_SIZE.1) - 36.0).max(0.0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn neutral_pose() -> Frame {
        Frame {
            blocked: false,
            angle: 0.0,
            poses: [[0.0, 0.0, 1.0, 0.0]; 2],
            ..Frame::default()
        }
    }

    #[test]
    fn overlay_matches_webview_geometry_on_a_four_k_display() {
        assert_eq!(
            overlay_subject_origin(NSSize::new(1920.0, 956.0)),
            NSPoint::new(800.0, 480.0)
        );
        assert_eq!(OVERLAY_SIZE, (320.0, 440.0));
    }

    #[test]
    fn overlay_hit_transform_uses_the_same_offset_and_alpha_raster_geometry() {
        let material = Material::Idle;
        let (offset_x, offset_y) = material.offset();
        let center = NSPoint::new(160.0 + f64::from(offset_x), 220.0 + f64::from(offset_y));
        assert_eq!(
            source_pixel(center, NSSize::new(320.0, 440.0), neutral_pose(), true),
            Some((764, 1024))
        );
        assert_eq!(image_point(NSPoint::new(160.0, 0.0), 320.0, 440.0), None);
    }

    #[test]
    fn stage_drag_preserves_grab_offset_and_stays_inside_the_workspace() {
        let viewport = NSSize::new(1920.0, 956.0);
        let origin = overlay_subject_origin(viewport);
        let start = NSPoint::new(960.0, 580.0);
        let frame = NSRect::new(origin, NSSize::new(320.0, 440.0));
        assert_eq!(
            drag_origin(start, NSPoint::new(961.0, 581.0), origin, frame, viewport),
            None
        );
        assert_eq!(
            drag_origin(start, NSPoint::new(1000.0, 492.0), origin, frame, viewport),
            Some(NSPoint::new(840.0, 392.0))
        );
        assert_eq!(
            drag_origin(start, NSPoint::new(-10.0, 1100.0), origin, frame, viewport),
            Some(NSPoint::new(0.0, 516.0))
        );
    }
}
