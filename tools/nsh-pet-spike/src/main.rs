use std::{
    path::PathBuf,
    ptr::NonNull,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU8, Ordering},
    },
};

use block2::RcBlock;
use image::GenericImageView;
use nsh_platform_macos::{AppOptions, AppView, AssetBase, set_ui_sets};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, rc::Retained};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSAutoresizingMaskOptions, NSBackingStoreType,
    NSColor, NSEvent, NSEventMask, NSFloatingWindowLevel, NSPanel, NSResponder, NSView,
    NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::{
    NSObject, NSObjectProtocol, NSPoint, NSRect, NSRunLoop, NSRunLoopCommonModes, NSSize, NSString,
    NSTimer,
};

const APP_ID: &str = "com.qzq.zpet.nsh.spike";
const HEAD_PAT_FACE: u8 = 1;
const FLIPPING: u8 = 2;
const PET_WIDTH: usize = 1_529;
const PET_HEIGHT: usize = 2_048;
const WINDOW_WIDTH: f64 = 392.0;
const WINDOW_HEIGHT: f64 = 512.0;

fn source_pixel(point: NSPoint, elapsed_ms: f32) -> Option<(usize, usize)> {
    let breathe = (1.0 - (elapsed_ms / 4_800.0 * std::f32::consts::TAU).cos()) * 0.5;
    let sway = (elapsed_ms / 5_600.0 * std::f32::consts::TAU).sin() * 1.6_f32.to_radians();
    let scale = 1.0 + breathe * 0.018;
    let center = NSPoint::new(WINDOW_WIDTH * 0.5, WINDOW_HEIGHT * 0.5);
    let dx = point.x - center.x;
    let dy = point.y - center.y + f64::from(4.0 * breathe);
    let cosine = f64::from(sway.cos());
    let sine = f64::from(sway.sin());
    let local_x = (cosine * dx + sine * dy) / f64::from(scale) + center.x;
    let local_y = (-sine * dx + cosine * dy) / f64::from(scale) + center.y;
    let image_scale = WINDOW_HEIGHT / PET_HEIGHT as f64;
    let horizontal_inset = (WINDOW_WIDTH - PET_WIDTH as f64 * image_scale) * 0.5;
    let pixel_x = ((local_x - horizontal_inset) / image_scale).floor() as isize;
    let pixel_y = (local_y / image_scale).floor() as isize;

    if !(0..PET_WIDTH as isize).contains(&pixel_x) || !(0..PET_HEIGHT as isize).contains(&pixel_y) {
        return None;
    }
    Some((pixel_x as usize, pixel_y as usize))
}

struct PetHitIvars {
    idle_alpha: Vec<u8>,
    head_pat_alpha: Vec<u8>,
    state: Arc<AtomicU8>,
    idle_epoch: Arc<Mutex<std::time::Instant>>,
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
        idle_epoch: Arc<Mutex<std::time::Instant>>,
    ) -> Retained<Self> {
        let this = mtm.alloc::<Self>().set_ivars(PetHitIvars {
            idle_alpha,
            head_pat_alpha,
            state,
            idle_epoch,
        });
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }

    fn alpha_hit(&self, point: NSPoint) -> bool {
        let state = self.ivars().state.load(Ordering::SeqCst);
        if state == FLIPPING {
            return false;
        }

        let alpha = if state == HEAD_PAT_FACE {
            &self.ivars().head_pat_alpha
        } else {
            &self.ivars().idle_alpha
        };
        let elapsed = self
            .ivars()
            .idle_epoch
            .lock()
            .expect("idle hit-test epoch lock")
            .elapsed()
            .as_secs_f32()
            * 1_000.0;
        let Some((pixel_x, pixel_y)) = source_pixel(point, elapsed) else {
            return false;
        };

        let pixel_index = pixel_y * PET_WIDTH + pixel_x;
        alpha.get(pixel_index).is_some_and(|alpha| *alpha >= 128)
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

fn main() -> std::process::ExitCode {
    set_ui_sets(vec![nsh_base::registry(), nsh_pet_spike::registry()]);
    let mtm = MainThreadMarker::new().expect("NSH pet spike runs on the AppKit main thread");
    let application = NSApplication::sharedApplication(mtm);
    application.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    let options = AppOptions {
        app_id: APP_ID.to_owned(),
        title: "Z-Pet NSH Spike".to_owned(),
        size: (392, 512),
        asset_base: Some(AssetBase::Directory(asset_directory())),
        transparent: true,
        activation_policy: nsh_platform_macos::ActivationPolicy::Accessory,
        ..AppOptions::default()
    };
    let surface = AppView::new(mtm, options);
    surface.load(nsh_platform_macos::App::Rust(
        nsh_platform_macos::Root::of::<nsh_pet_spike::PetStage>().app_id(APP_ID),
    ));

    let frame = NSRect::new(NSPoint::new(200.0, 220.0), NSSize::new(392.0, 512.0));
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
    panel.setMovableByWindowBackground(true);
    panel.setAcceptsMouseMovedEvents(true);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    let hit_view = PetHitView::new(
        mtm,
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(392.0, 512.0)),
        alpha_raster(asset_directory().join("@nsh-pet-spike/xiaoz-idle.webp")),
        alpha_raster(asset_directory().join("@nsh-pet-spike/xiaoz-feedback-head-pat.webp")),
        nsh_pet_spike::set_hit_state(),
        nsh_pet_spike::set_idle_epoch(),
    );
    hit_view.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    surface.view().setFrame(hit_view.bounds());
    surface.view().setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    hit_view.addSubview(&surface.view());
    panel.setContentView(Some(&hit_view));
    let local_panel = Retained::from(&panel);
    let local_hit_view = Retained::from(&hit_view);
    let local_monitor = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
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
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(monitor_mask, &local_monitor)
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
    application.run();
    std::process::ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hit_coordinates_follow_top_and_bottom_of_the_source_image() {
        let top = source_pixel(NSPoint::new(WINDOW_WIDTH * 0.5, 0.0), 0.0).unwrap();
        let middle =
            source_pixel(NSPoint::new(WINDOW_WIDTH * 0.5, WINDOW_HEIGHT * 0.5), 0.0).unwrap();
        let bottom =
            source_pixel(NSPoint::new(WINDOW_WIDTH * 0.5, WINDOW_HEIGHT - 0.25), 0.0).unwrap();

        assert_eq!(top.1, 0);
        assert_eq!(middle.1, PET_HEIGHT / 2);
        assert_eq!(bottom.1, PET_HEIGHT - 1);
    }

    #[test]
    fn transparent_horizontal_letterbox_is_outside_the_source_image() {
        assert_eq!(
            source_pixel(NSPoint::new(0.0, WINDOW_HEIGHT * 0.5), 0.0),
            None
        );
    }
}
