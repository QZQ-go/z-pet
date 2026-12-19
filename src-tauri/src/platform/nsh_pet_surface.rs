//! Opt-in macOS NSH pet surface used by the isolated ZP-2026-0214 host trial.
//! AppKit objects remain on Tauri's main thread and this module never starts
//! another NSApplication event loop. ZP-2026-0215 routes pointer capture through
//! [`InputGate`], adds the watchdog, replayable fault injection and the
//! click-through `-nohit` diagnostic arm.

use std::{
    cell::{Cell, RefCell},
    path::{Path, PathBuf},
    ptr::NonNull,
    rc::Rc,
    sync::{
        Condvar, Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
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

use super::{
    nsh_pet_input_gate::{self as input_gate, InputGate, ReleaseReason, Transition},
    trial_host,
};

const EXPERIMENT_IDENTIFIER_PREFIX: &str = "com.qzq.zpet.nsh.";
const PET_WIDTH: usize = 1_529;
const PET_HEIGHT: usize = 2_048;
const DRAG_THRESHOLD: f64 = 3.0;
const SAMPLE_PREFIX: &str = "ZPET_IDLE_BREATHING ";
const EVENT_PREFIX: &str = "ZPET_NSH_HOST ";
/// NSH publishes a crate's files as `asset:/@<package>/<path>`.
const ASSET_SCOPE: &str = "@nsh-pet-spike";
/// `ops/build-nsh-pet-macos.mjs` maps the textures under `Resources/<this>/<scope>`.
const BUNDLED_ASSET_DIRECTORY: &str = "nsh/assets";
/// Flat development sources; release bundles move them under `nsh/assets/<scope>`.
const DEV_ASSET_DIRECTORY: &str = "../tools/nsh-pet-spike/assets";
const UNREADY_CHECK_SECONDS: f64 = 5.0;
const HIT_INTERVAL_SECONDS: f64 = 1.0 / 60.0;
static VISIBLE: AtomicBool = AtomicBool::new(false);
static GATE: Mutex<InputGate> = Mutex::new(InputGate::new());
/// The watchdog sleeps until the panel captures, so an idle pet pays no wakeups.
static WATCH: Mutex<Watch> = Mutex::new(Watch {
    running: false,
    armed: false,
});
static WATCH_CHANGED: Condvar = Condvar::new();
/// Process time after which an injected hit-update stall ends; zero when none.
static STALL_UNTIL_MS: AtomicU64 = AtomicU64::new(0);
/// Process time of the injected stall and of the first pointer event another
/// application received afterwards; zero while unobserved.
static STALL_STARTED_MS: AtomicU64 = AtomicU64::new(0);
static LOWER_LAYER_INPUT_MS: AtomicU64 = AtomicU64::new(0);

struct Watch {
    running: bool,
    /// Set by the main thread whenever the panel starts capturing.
    armed: bool,
}

fn watch_state() -> std::sync::MutexGuard<'static, Watch> {
    WATCH.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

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

pub(crate) fn is_initialized() -> bool {
    HOST.with(|slot| slot.borrow().is_some())
}

/// Tauri asks to exit once its last window closes. The NSH-only trial has no
/// resident `main` window, so a closing tool window must not end the process.
static TOOL_WINDOW_WAS_LAST: AtomicBool = AtomicBool::new(false);

fn is_last_window(labels: impl IntoIterator<Item = String>, destroyed: &str) -> bool {
    !labels.into_iter().any(|label| label != destroyed)
}

pub(crate) fn note_window_destroyed<R: Runtime>(app: &tauri::AppHandle<R>, label: &str) {
    let last = is_last_window(app.webview_windows().into_keys(), label);
    TOOL_WINDOW_WAS_LAST.store(last, Ordering::Release);
}

/// True once, for the exit request that follows the last tool window's destruction.
pub(crate) fn take_last_tool_window_close() -> bool {
    TOOL_WINDOW_WAS_LAST.swap(false, Ordering::AcqRel)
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
    let plan = fault_plan()?;
    let mtm = MainThreadMarker::new().ok_or("NSH host setup must run on the AppKit main thread")?;
    let assets = resolve_assets(
        app.path().resource_dir().ok(),
        &PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(DEV_ASSET_DIRECTORY),
        plan.fault == Fault::AssetsMissing,
    )?;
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
        asset_base: Some(AssetBase::Directory(assets.root().to_path_buf())),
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
        assets.root(),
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

    let mut host = Host {
        panel,
        hit_view,
        surface,
        local_token: None,
        global_token: None,
        timer: None,
        trace,
        root,
        assets,
    };
    host.install_monitors();
    if plan.fault == Fault::ViewInit {
        host.teardown();
        event(serde_json::json!({
            "event": "fault", "fault": "view-init", "outcome": "torn-down",
            "capturing": with_gate(|gate| gate.is_capturing()), "atMs": input_gate::since_start_ms(),
        }));
        return Err("The injected NSH view initialization failure tore the surface down".into());
    }
    let _ = FAULT.set(plan);
    with_gate(InputGate::activate);
    host.show();
    HOST.with(|slot| *slot.borrow_mut() = Some(host));
    if let Some(seconds) = sample_seconds() {
        schedule_sample(seconds, 4.0);
    }
    schedule(UNREADY_CHECK_SECONDS, false, check_view_ready);
    match plan.fault {
        Fault::HitStall { .. } => {
            schedule(plan.delay_ms as f64 / 1000.0, false, inject_hit_stall);
        }
        Fault::LateCallback => install_late_callbacks(app),
        Fault::AssetsMissing | Fault::None | Fault::ViewInit => {}
    }
    spawn_watchdog(app.clone());
    trial_host::print_checkpoint(app, "nsh-ready", None);
    event(serde_json::json!({
        "event": "ready",
        "renderer": "nsh",
        "webviews": trial_host::webview_ledger_snapshot(),
        "assets": host_assets_source(),
        "hitUpdates": !hit_updates_disabled(),
        "frozen": nsh_pet_spike::static_motion(),
        "fault": FAULT.get().map(|plan| plan.fault.name()),
        "atMs": input_gate::since_start_ms(),
    }));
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
    schedule(delay, false, move || {
        if !is_visible() {
            return;
        }
        println!("{}", sample_line("start"));
        let _ = std::io::Write::flush(&mut std::io::stdout());
        schedule(seconds, false, move || {
            if is_visible() {
                println!("{}", sample_line("end"));
                let _ = std::io::Write::flush(&mut std::io::stdout());
            }
        });
    });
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
        "{SAMPLE_PREFIX}{{\"phase\":\"{phase}\",\"mode\":\"{motion}\",\"active\":true,\"renderer\":\"nsh\",\"policy\":{{\"enabled\":true,\"cadence\":\"continuous\",\"targetFps\":60,\"translateYPx\":4,\"rotateDeg\":1.6,\"scaleAmplitude\":0.018,\"breatheCycleMs\":4800,\"swayCycleMs\":5600}},\"callbacks\":0,\"starts\":{},\"styleWrites\":0,\"timestampMs\":{:.3},\"visible\":{visible},\"viewport\":[{:.1},{:.1}],\"stage\":[{:.1},{:.1},{:.1},{:.1}],\"ignoresMouseEvents\":{ignores_mouse_events},\"dpr\":{dpr:.1},\"hitUpdates\":{},\"image\":{{\"src\":\"xiaoz-idle.webp\",\"width\":1529,\"height\":2048}}}}",
        nsh_pet_spike::motion_starts(),
        sample_elapsed_ms(),
        viewport.width,
        viewport.height,
        stage.origin.x,
        stage.origin.y,
        stage.size.width,
        stage.size.height,
        !hit_updates_disabled(),
    )
}

fn sample_elapsed_ms() -> f64 {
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

/// Releases capture, stops the view and closes the window. Later callbacks find
/// no host and a shut-down gate, so they cannot capture again.
pub(crate) fn shutdown() {
    stop_watchdog();
    HOST.with(|slot| {
        if let Some(mut host) = slot.borrow_mut().take() {
            host.teardown();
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
    rx.recv_timeout(Duration::from_secs(3))
        .map_err(|error| format!("Timed out dispatching NSH surface action: {error}"))?
}

fn with_gate<T>(action: impl FnOnce(&mut InputGate) -> T) -> T {
    let mut gate = GATE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    action(&mut gate)
}

fn event(value: serde_json::Value) {
    trial_host::emit(EVENT_PREFIX, value);
}

fn now_ms() -> u64 {
    input_gate::since_start_ms()
}

/// The `-nohit` diagnostic arm keeps the panel click-through and never polls.
fn hit_updates_disabled() -> bool {
    static DISABLED: OnceLock<bool> = OnceLock::new();
    *DISABLED.get_or_init(|| {
        std::env::var("ZPET_IDLE_BREATHING_MODE")
            .is_ok_and(|mode| mode.ends_with(nsh_pet_spike::NO_HIT_SUFFIX))
    })
}

fn stall_active() -> bool {
    let until = STALL_UNTIL_MS.load(Ordering::Acquire);
    until != 0 && now_ms() < until
}

/// Runs `fire` on the main run loop, in every common mode.
fn schedule(interval: f64, repeats: bool, fire: impl Fn() + 'static) -> Retained<NSTimer> {
    let block = RcBlock::new(move |_: NonNull<NSTimer>| fire());
    let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(interval, repeats, &block) };
    unsafe {
        NSRunLoop::mainRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes);
    }
    timer
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Fault {
    None,
    /// The surface is built, then torn down before it is shown.
    ViewInit,
    /// No texture loads, so the view never becomes ready.
    AssetsMissing,
    /// Hit updates stop while the panel captures; `blocked` also stalls the main thread.
    HitStall { blocked: bool },
    /// Timers keep firing after the surface was torn down.
    LateCallback,
}

impl Fault {
    fn name(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::ViewInit => "view-init",
            Self::AssetsMissing => "assets-missing",
            Self::HitStall { blocked: false } => "hit-stall",
            Self::HitStall { blocked: true } => "hit-stall-blocked",
            Self::LateCallback => "late-callback",
        }
    }

    fn parse(value: Option<&str>) -> Result<Self, String> {
        Ok(match value {
            None | Some("") => Self::None,
            Some("view-init") => Self::ViewInit,
            Some("assets-missing") => Self::AssetsMissing,
            Some("hit-stall") => Self::HitStall { blocked: false },
            Some("hit-stall-blocked") => Self::HitStall { blocked: true },
            Some("late-callback") => Self::LateCallback,
            Some(other) => {
                return Err(format!(
                    "Unknown ZPET_NSH_FAULT {other}: expected view-init, assets-missing, hit-stall, hit-stall-blocked or late-callback"
                ));
            }
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct FaultPlan {
    fault: Fault,
    /// Time after the surface is shown before a hit stall is injected.
    delay_ms: u64,
    /// How long injected hit updates stay stopped.
    stall_ms: u64,
}

static FAULT: OnceLock<FaultPlan> = OnceLock::new();

fn fault_plan() -> Result<FaultPlan, String> {
    let bounded = |name: &str, default: u64, range: std::ops::RangeInclusive<u64>| {
        std::env::var(name)
            .ok()
            .and_then(|value| value.parse::<u64>().ok())
            .filter(|value| range.contains(value))
            .unwrap_or(default)
    };
    Ok(FaultPlan {
        fault: Fault::parse(std::env::var("ZPET_NSH_FAULT").ok().as_deref())?,
        delay_ms: bounded("ZPET_NSH_FAULT_DELAY_MS", 3_000, 0..=60_000),
        stall_ms: bounded("ZPET_NSH_FAULT_STALL_MS", 2_000, 100..=60_000),
    })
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
    assets: Assets,
}

impl Host {
    fn install_monitors(&mut self) {
        let overlay = self.hit_view.ivars().overlay;
        let local_panel = self.panel.clone();
        let local_hit = self.hit_view.clone();
        let local_host = self.surface.host();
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
            sync_pointer_passthrough(&local_panel, &local_hit);
            event_ptr
        });
        self.local_token = unsafe {
            NSEvent::addLocalMonitorForEventsMatchingMask_handler(
                NSEventMask::MouseMoved
                    | NSEventMask::LeftMouseDown
                    | NSEventMask::LeftMouseDragged
                    | NSEventMask::LeftMouseUp,
                &local_monitor,
            )
        };
        let global_panel = self.panel.clone();
        let global_hit = self.hit_view.clone();
        let global_monitor = RcBlock::new(move |event: NonNull<NSEvent>| {
            // Global monitors only see events dispatched to other applications.
            if unsafe { event.as_ref() }.r#type() == NSEventType::MouseMoved {
                note_lower_layer_input();
            }
            sync_pointer_passthrough(&global_panel, &global_hit);
        });
        self.global_token = NSEvent::addGlobalMonitorForEventsMatchingMask_handler(
            NSEventMask::MouseMoved | NSEventMask::LeftMouseUp,
            &global_monitor,
        );
    }

    fn hit_timer(&self) -> Retained<NSTimer> {
        let panel = self.panel.clone();
        let hit_view = self.hit_view.clone();
        let trace = self.trace.clone();
        schedule(HIT_INTERVAL_SECONDS, true, move || {
            trace();
            sync_pointer_passthrough(&panel, &hit_view);
        })
    }

    fn show(&mut self) {
        if VISIBLE.swap(true, Ordering::AcqRel) {
            return;
        }
        self.surface.load((self.root)());
        with_gate(InputGate::show);
        // The window is pass-through until a hit sample says otherwise.
        self.panel.setIgnoresMouseEvents(true);
        self.panel.orderFrontRegardless();
        if !hit_updates_disabled() {
            self.timer = Some(self.hit_timer());
        }
        sync_pointer_passthrough(&self.panel, &self.hit_view);
    }

    fn hide(&mut self) {
        if !VISIBLE.swap(false, Ordering::AcqRel) {
            return;
        }
        with_gate(InputGate::hide);
        self.panel.setIgnoresMouseEvents(true);
        self.panel.orderOut(None);
        if let Some(timer) = self.timer.take() {
            timer.invalidate();
        }
        self.surface.stop();
    }

    fn teardown(&mut self) {
        self.hide();
        let outcome = with_gate(InputGate::shutdown);
        self.surface.stop();
        unsafe {
            if let Some(token) = &self.local_token {
                NSEvent::removeMonitor(token);
            }
            if let Some(token) = &self.global_token {
                NSEvent::removeMonitor(token);
            }
        }
        self.panel.close();
        event(serde_json::json!({
            "event": "shutdown",
            "capturing": with_gate(|gate| gate.is_capturing()),
            "released": outcome.transition == Transition::Release,
            "atMs": now_ms(),
        }));
    }

    /// Watchdog recovery on the main thread: drop the stale capture and re-arm the timer.
    fn recover(&mut self) {
        let now = now_ms();
        let (age, outcome) = with_gate(|gate| gate.recover(now));
        if outcome.transition != Transition::Release {
            return;
        }
        self.panel.setIgnoresMouseEvents(true);
        if let Some(timer) = self.timer.take() {
            timer.invalidate();
        }
        if !hit_updates_disabled() {
            self.timer = Some(self.hit_timer());
        }
        event(serde_json::json!({
            "event": "release", "reason": "watchdog-stall", "atMs": now,
        }));
        event(serde_json::json!({
            "event": "recover", "reason": "watchdog-stall", "ageMs": age, "atMs": now,
        }));
    }

    fn check_view_ready(&mut self) {
        let frame = self.hit_view.pose_frame().get();
        if frame.generation != 0 || !frame.blocked || !VISIBLE.load(Ordering::Acquire) {
            return;
        }
        // Nothing loaded: keep the host usable and do not composite an empty overlay.
        self.hide();
        event(serde_json::json!({
            "event": "view-unready", "outcome": "hidden", "atMs": now_ms(),
        }));
    }
}

/// One hit sample. Pointer capture is the gate's decision; AppKit only applies it.
fn sync_pointer_passthrough(panel: &NSPanel, hit_view: &AlphaHitView) {
    if !VISIBLE.load(Ordering::Acquire) || hit_updates_disabled() || stall_active() {
        return;
    }
    let pressed = NSEvent::pressedMouseButtons() != 0;
    let screen = NSEvent::mouseLocation();
    let window = panel.convertPointFromScreen(screen);
    let local = hit_view.convertPoint_fromView(window, None);
    let now = now_ms();
    let (capturing, outcome) = with_gate(|gate| {
        gate.pointer_down(pressed);
        let outcome = gate.hit(!pressed && hit_view.alpha_hit(local), now);
        (gate.is_capturing(), outcome)
    });
    panel.setIgnoresMouseEvents(!capturing);
    match outcome.transition {
        Transition::Capture => {
            arm_watchdog();
            event(serde_json::json!({"event": "capture", "atMs": now}))
        }
        Transition::Release => event(serde_json::json!({
            "event": "release", "reason": outcome.reason.map(release_reason), "atMs": now,
        })),
        Transition::Keep => {}
    }
}

/// First real pointer movement the layer below received after an injected
/// stall: end-to-end evidence that input routing recovered, when a hand moves
/// the mouse. A parked pointer produces none; clicks need a trusted operator.
fn note_lower_layer_input() {
    let started = STALL_STARTED_MS.load(Ordering::Acquire);
    let now = now_ms();
    if started != 0
        && LOWER_LAYER_INPUT_MS
            .compare_exchange(0, now, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    {
        event(serde_json::json!({
            "event": "lower-layer-input", "source": "global-mouse-moved",
            "afterFaultMs": now.saturating_sub(started), "atMs": now,
        }));
    }
}

fn release_reason(reason: ReleaseReason) -> &'static str {
    match reason {
        ReleaseReason::PointerLeft => "pointer-left",
        ReleaseReason::Hidden => "hidden",
        ReleaseReason::Shutdown => "shutdown",
        ReleaseReason::WatchdogStall => "watchdog-stall",
    }
}

fn check_view_ready() {
    HOST.with(|slot| {
        if let Some(host) = slot.borrow_mut().as_mut() {
            host.check_view_ready();
        }
    });
}

fn inject_hit_stall() {
    let Some(plan) = FAULT.get().filter(|plan| matches!(plan.fault, Fault::HitStall { .. })) else {
        return;
    };
    let Fault::HitStall { blocked } = plan.fault else {
        return;
    };
    if !VISIBLE.load(Ordering::Acquire) {
        return;
    }
    let now = now_ms();
    STALL_UNTIL_MS.store(now + plan.stall_ms, Ordering::Release);
    STALL_STARTED_MS.store(now, Ordering::Release);
    LOWER_LAYER_INPUT_MS.store(0, Ordering::Release);
    with_gate(InputGate::inject_capture);
    arm_watchdog();
    let capturing = HOST.with(|slot| {
        slot.borrow_mut().as_mut().map(|host| {
            host.panel.setIgnoresMouseEvents(false);
            true
        })
    });
    event(serde_json::json!({
        "event": "fault", "fault": "hit-stall", "blocked": blocked,
        "stallMs": plan.stall_ms, "capturing": capturing == Some(true), "atMs": now,
    }));
    if blocked {
        std::thread::sleep(Duration::from_millis(plan.stall_ms));
        event(serde_json::json!({"event": "fault", "fault": "main-resumed", "atMs": now_ms()}));
    }
}

/// Timers that outlive the surface keep exercising the hit and show paths.
fn install_late_callbacks<R: Runtime>(app: &tauri::AppHandle<R>) {
    let (panel, hit_view) = HOST.with(|slot| {
        let slot = slot.borrow();
        slot.as_ref()
            .map(|host| (host.panel.clone(), host.hit_view.clone()))
            .expect("the NSH host is installed before late callbacks")
    });
    let app = app.clone();
    schedule(0.5, true, move || {
        if late_surface_tick(&panel, &hit_view) {
            event(serde_json::json!({
                "event": "late-callback", "source": "timer", "ignored": true,
                "capturing": with_gate(|gate| gate.is_capturing()),
                "count": with_gate(|gate| gate.late_callbacks()), "atMs": now_ms(),
            }));
        }
        if let Err(error) = show(&app) {
            event(serde_json::json!({
                "event": "late-callback", "source": "show", "ignored": true, "error": error,
                "atMs": now_ms(),
            }));
        }
    });
}

/// Returns whether the gate was already shut down when this tick arrived.
fn late_surface_tick(panel: &NSPanel, hit_view: &AlphaHitView) -> bool {
    if with_gate(|gate| gate.is_alive()) {
        sync_pointer_passthrough(panel, hit_view);
        return false;
    }
    with_gate(|gate| gate.hit(false, now_ms()));
    true
}

fn arm_watchdog() {
    let mut watch = watch_state();
    watch.armed = true;
    WATCH_CHANGED.notify_all();
}

fn stop_watchdog() {
    let mut watch = watch_state();
    watch.running = false;
    WATCH_CHANGED.notify_all();
}

fn spawn_watchdog<R: Runtime>(app: tauri::AppHandle<R>) {
    if watch_state().running {
        return;
    }
    watch_state().running = true;
    let worker = std::thread::Builder::new()
        .name("nsh-hit-watchdog".into())
        .spawn(move || watch_captures(app));
    if let Err(error) = worker {
        stop_watchdog();
        eprintln!("NSH hit watchdog thread failed: {error}");
    }
}

/// Sleeps until the panel captures, then polls while it does. A pet that only
/// breathes under a parked pointer never wakes this thread.
fn watch_captures<R: Runtime>(app: tauri::AppHandle<R>) {
    loop {
        let mut watch = watch_state();
        while watch.running && !watch.armed {
            watch = WATCH_CHANGED
                .wait(watch)
                .unwrap_or_else(|poisoned| poisoned.into_inner());
        }
        watch.armed = false;
        if !watch.running {
            return;
        }
        drop(watch);
        let mut stale_since_ms: Option<u64> = None;
        let mut release_requested_ms: Option<u64> = None;
        while watch_state().running && with_gate(|gate| gate.is_capturing()) {
            std::thread::sleep(Duration::from_millis(input_gate::WATCHDOG_POLL_MS));
            let now = now_ms();
            let age = with_gate(|gate| gate.stale_capture(now).then(|| gate.update_age_ms(now)))
                .flatten();
            let Some(age) = age else {
                stale_since_ms = None;
                release_requested_ms = None;
                continue;
            };
            let stale_since = *stale_since_ms.get_or_insert(now);
            if release_requested_ms.is_none() {
                release_requested_ms = Some(now);
                event(serde_json::json!({
                    "event": "recover-request", "ageMs": age, "atMs": now,
                }));
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    if let Err(error) = with_host(&handle, |host| host.recover()) {
                        event(serde_json::json!({
                            "event": "recover", "outcome": "unavailable", "error": error,
                            "atMs": now_ms(),
                        }));
                    }
                }) {
                    event(serde_json::json!({
                        "event": "recover", "outcome": "dispatch-failed", "error": error.to_string(),
                        "atMs": now,
                    }));
                }
            } else if now - release_requested_ms.unwrap_or(now) >= input_gate::RELEASE_GRACE_MS
            {
                // The main thread cannot apply the release, so the window has to go.
                event(serde_json::json!({
                    "event": "fail-stop", "reason": "input-release-unconfirmed",
                    "staleSinceMs": stale_since, "atMs": now,
                }));
                std::process::exit(input_gate::INPUT_STALL_EXIT_CODE);
            }
        }
    }
}

#[derive(Debug)]
enum Assets {
    /// `Contents/Resources/nsh/assets`, already laid out as `<scope>/<file>`.
    Bundled(PathBuf),
    /// A scoped copy of the flat development sources, removed with the process.
    Staged {
        root: PathBuf,
        _directory: tempfile::TempDir,
    },
}

impl Assets {
    fn root(&self) -> &Path {
        match self {
            Self::Bundled(root) => root,
            Self::Staged { root, .. } => root,
        }
    }

    fn source(&self) -> &'static str {
        match self {
            Self::Bundled(_) => "bundled",
            Self::Staged { .. } => "staged",
        }
    }
}

fn host_assets_source() -> &'static str {
    HOST.with(|slot| {
        let slot = slot.borrow();
        slot.as_ref().map_or("unavailable", |host| host.assets.source())
    })
}

/// `resources` is Tauri's resource directory, absent for an unpackaged build.
fn resolve_assets(resources: Option<PathBuf>, flat: &Path, empty: bool) -> Result<Assets, String> {
    let bundled = (!empty)
        .then(|| resources.map(|directory| directory.join(BUNDLED_ASSET_DIRECTORY)))
        .flatten()
        .filter(|root| root.is_dir());
    if let Some(root) = bundled {
        return Ok(Assets::Bundled(root));
    }
    let directory = stage_assets(flat, empty)?;
    let root = directory.path().to_path_buf();
    Ok(Assets::Staged { root, _directory: directory })
}

/// The engine reads `asset:/@nsh-pet-spike/<file>` under its asset base, so an
/// unpackaged build needs the scope directory the bundle script would create.
fn stage_assets(flat: &Path, empty: bool) -> Result<tempfile::TempDir, String> {
    let directory = tempfile::Builder::new()
        .prefix("z-pet-nsh-assets-")
        .tempdir()
        .map_err(|error| error.to_string())?;
    let scope = directory.path().join(ASSET_SCOPE);
    std::fs::create_dir_all(&scope).map_err(|error| error.to_string())?;
    if !empty {
        for material in [Material::Idle, Material::HeadPat, Material::Working] {
            std::fs::copy(flat.join(material.file()), scope.join(material.file())).map_err(|_| {
                format!(
                    "NSH pet asset {} is unavailable under {}",
                    material.file(),
                    flat.display()
                )
            })?;
        }
    }
    Ok(directory)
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
            .map(|material| alpha_raster(&asset_path(root, material.file())));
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

/// `asset_path` accepts the bundled `<root>/<scope>/<file>` and a flat `<root>/<file>`.
fn asset_path(root: &Path, name: &str) -> PathBuf {
    let direct = root.join(name);
    if direct.is_file() {
        return direct;
    }
    root.join(ASSET_SCOPE).join(name)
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

    fn write_flat_assets(root: &Path) -> PathBuf {
        let flat = root.join("assets");
        std::fs::create_dir_all(&flat).unwrap();
        for material in [Material::Idle, Material::HeadPat, Material::Working] {
            std::fs::write(flat.join(material.file()), [material as u8; 4]).unwrap();
        }
        flat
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

    #[test]
    fn an_unpackaged_build_stages_the_scope_layout_the_engine_resolves() {
        let root = tempfile::tempdir().unwrap();
        let flat = write_flat_assets(root.path());
        let missing = root.path().join("no-bundle/Resources");

        let assets = resolve_assets(Some(missing.clone()), &flat, false).unwrap();
        // Borrow: the staged copy lives exactly as long as `assets`.
        let staged = match &assets {
            Assets::Staged { root, .. } => root.clone(),
            other => panic!("expected staged assets, got {}", other.source()),
        };
        assert_eq!(staged.parent(), Some(std::env::temp_dir().as_path()));
        assert!(
            staged.file_name().unwrap().to_str().unwrap().starts_with("z-pet-nsh-assets-"),
            "{staged:?}"
        );
        for material in [Material::Idle, Material::HeadPat, Material::Working] {
            let scoped = staged.join(ASSET_SCOPE).join(material.file());
            assert_eq!(asset_path(&staged, material.file()), scoped);
            assert_eq!(std::fs::read(&scoped).unwrap(), [material as u8; 4]);
        }
        assert!(!staged.join(Material::Idle.file()).exists());
        assert!(flat.join(Material::Idle.file()).is_file(), "the flat sources stay untouched");

        let empty_assets = resolve_assets(Some(missing), &flat, true).unwrap();
        let empty = match &empty_assets {
            Assets::Staged { root, .. } => root.clone(),
            other => panic!("expected staged assets, got {}", other.source()),
        };
        assert!(empty.join(ASSET_SCOPE).is_dir());
        assert!(!empty.join(ASSET_SCOPE).join(Material::Idle.file()).exists());
    }

    #[test]
    fn a_bundled_asset_directory_wins_and_missing_sources_fail_closed() {
        let root = tempfile::tempdir().unwrap();
        let flat = write_flat_assets(root.path());
        // The bundle layout: `Resources/nsh/assets/<scope>/<file>`, as the build script maps it.
        let resources = root.path().join("Resources");
        let bundled = resources.join(BUNDLED_ASSET_DIRECTORY);
        std::fs::create_dir_all(bundled.join(ASSET_SCOPE)).unwrap();
        std::fs::write(bundled.join(ASSET_SCOPE).join(Material::Idle.file()), b"bundled").unwrap();
        let assets = resolve_assets(Some(resources.clone()), &flat, false).unwrap();
        assert_eq!(assets.source(), "bundled");
        assert_eq!(assets.root(), bundled.as_path());
        let injected = resolve_assets(Some(resources), &flat, true).unwrap();
        assert_eq!(injected.source(), "staged", "the injection must not load the bundled textures");
        // A resource directory without the mapped layout falls back to staging, never to itself.
        let bare = root.path().join("Bare/Resources");
        std::fs::create_dir_all(&bare).unwrap();
        let fallback = resolve_assets(Some(bare), &flat, false).unwrap();
        assert_eq!(fallback.source(), "staged");
        assert_eq!(
            std::fs::read(asset_path(assets.root(), Material::Idle.file())).unwrap(),
            b"bundled"
        );

        let missing = root.path().join("nowhere");
        let error = resolve_assets(Some(missing), &root.path().join("no-sources"), false).unwrap_err();
        assert!(error.contains("is unavailable under"), "{error}");
        std::fs::remove_file(flat.join(Material::Working.file())).unwrap();
        let error = resolve_assets(None, &flat, false).unwrap_err();
        assert!(error.contains("xiaoz-working.webp"), "{error}");
    }

    #[test]
    fn only_the_last_tool_window_close_holds_the_process() {
        assert!(is_last_window(["pet-console".to_owned()], "pet-console"));
        assert!(is_last_window(Vec::new(), "pet-console"));
        assert!(!is_last_window(
            ["main".to_owned(), "pet-console".to_owned()],
            "pet-console"
        ));
        assert!(!is_last_window(["pet-chat".to_owned(), "pet-console".to_owned()], "pet-chat"));
    }

    #[test]
    fn fault_injection_is_explicit_and_bounded() {
        assert_eq!(Fault::parse(None), Ok(Fault::None));
        assert_eq!(Fault::parse(Some("")), Ok(Fault::None));
        assert_eq!(Fault::parse(Some("hit-stall-blocked")), Ok(Fault::HitStall { blocked: true }));
        assert_eq!(Fault::HitStall { blocked: false }.name(), "hit-stall");
        let error = Fault::parse(Some("explode")).unwrap_err();
        assert!(error.contains("explode"), "{error}");
    }

    #[test]
    fn the_diagnostic_arm_is_a_mode_suffix() {
        let disabled = |mode: &str| mode.ends_with(nsh_pet_spike::NO_HIT_SUFFIX);
        assert!(disabled("nsh-breathing-nohit") && disabled("nsh-static-nohit"));
        assert!(!disabled("nsh-breathing") && !disabled("nsh-static"));
        assert_ne!(nsh_pet_spike::NO_HIT_SUFFIX, "");
    }

    #[test]
    fn the_diagnostic_suffix_does_not_change_the_motion() {
        // Otherwise the static diagnostic arm would breathe and read as a valid pair.
        assert!(nsh_pet_spike::is_static_mode("nsh-static"));
        assert!(nsh_pet_spike::is_static_mode("nsh-static-nohit"));
        assert!(!nsh_pet_spike::is_static_mode("nsh-breathing"));
        assert!(!nsh_pet_spike::is_static_mode("nsh-breathing-nohit"));
    }
}
