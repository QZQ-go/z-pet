use super::{
    is_idle_breathing_experiment_identifier, nsh_pet_host_requested, MAIN_WINDOW_LABEL,
    ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER,
};
use serde::Serialize;
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, Runtime, WebviewWindowBuilder, WindowEvent};

const PET_WINDOW_MODE_ENV: &str = "ZPET_PET_WINDOW_MODE";
const SINGLE_DISPLAY_OVERLAY_MODE: &str = "single-display-overlay";
const SMALL_WINDOW_MODE: &str = "small-window";
const PET_OVERLAY_INPUT_LEASE: Duration = Duration::from_millis(1_500);
const PET_OVERLAY_WATCHDOG_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Default)]
struct PetOverlayState {
    state: Mutex<PetOverlayRuntimeState>,
    // 以下三项在窗口事件回调里更新。回调会在 `sync_pet_overlay_work_area` 持锁调用
    // `set_size` / `set_position` 时被同步触发（WM_SIZE / WM_WINDOWPOSCHANGED），
    // 所以绝不能再拿 `state` 这把非重入锁，否则宿主主线程自锁、看门狗随之失效。
    requested: AtomicBool,
    native_moves: AtomicU64,
    native_resizes: AtomicU64,
    scale_changes: AtomicU64,
}

#[derive(Default)]
struct PetOverlayRuntimeState {
    available: bool,
    initial_frame_ready: bool,
    session_id: u64,
    last_renewal: Option<Instant>,
    interactive: bool,
    monitor_position: Option<(i32, i32)>,
    work_area_signature: Option<PetOverlayWorkAreaSignature>,
    lease_expiries: u64,
}

/// 看门狗收回输入那一轮的事实：距最后一次续期的时长，以及累计到期次数。
/// `since_renewal` 为 `None` 表示页面从未续期却持有交互态。
struct OverlayLeaseExpiry {
    since_renewal: Option<Duration>,
    count: u64,
}

impl PetOverlayRuntimeState {
    fn begin_page_session(&mut self) -> u64 {
        self.session_id = self.session_id.wrapping_add(1).max(1);
        self.last_renewal = None;
        self.interactive = false;
        self.session_id
    }

    fn require_session(&self, session_id: u64) -> Result<(), String> {
        if self.session_id == session_id {
            Ok(())
        } else {
            Err("Pet overlay page session has expired".to_string())
        }
    }

    /// 看门狗每轮的唯一裁决：只有持有交互租约、且续期已超过
    /// `PET_OVERLAY_INPUT_LEASE`（或从未续期）的页面才被收回输入。返回
    /// `None` 表示本轮无需处理。
    fn expire_input_lease(&mut self, now: Instant, requested: bool) -> Option<OverlayLeaseExpiry> {
        if !requested || !self.available || !self.interactive {
            return None;
        }
        let since_renewal = self
            .last_renewal
            .map(|last| now.saturating_duration_since(last));
        if since_renewal.is_some_and(|since| since <= PET_OVERLAY_INPUT_LEASE) {
            return None;
        }
        self.interactive = false;
        self.last_renewal = None;
        self.lease_expiries += 1;
        Some(OverlayLeaseExpiry {
            since_renewal,
            count: self.lease_expiries,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct PetOverlayWorkAreaSignature {
    monitor_position: (i32, i32),
    work_area: (i32, i32, u32, u32),
    scale_factor: u64,
}

fn overlay_work_area_signature(monitor: &tauri::Monitor) -> PetOverlayWorkAreaSignature {
    let monitor_position = monitor.position();
    let area = monitor.work_area();
    PetOverlayWorkAreaSignature {
        monitor_position: (monitor_position.x, monitor_position.y),
        work_area: (
            area.position.x,
            area.position.y,
            area.size.width,
            area.size.height,
        ),
        scale_factor: monitor.scale_factor().to_bits(),
    }
}

impl PetOverlayState {
    fn requested(&self) -> bool {
        self.requested.load(Ordering::Acquire)
    }

    fn available(&self) -> bool {
        self.state
            .lock()
            .expect("pet overlay state lock should not be poisoned")
            .available
    }
}

fn single_display_overlay_enabled_for(
    identifier: &str,
    mode: Option<&str>,
    supported_webview: bool,
) -> bool {
    if !supported_webview {
        return false;
    }
    // The benchmark harness clears the variable for its small-window control.
    if is_idle_breathing_experiment_identifier(identifier) {
        return identifier == ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER
            && mode == Some(SINGLE_DISPLAY_OVERLAY_MODE);
    }
    matches!(mode, None | Some("" | SINGLE_DISPLAY_OVERLAY_MODE))
}

pub(super) fn reset_pet_overlay_page_session<R: Runtime>(webview: &tauri::Webview<R>) {
    let app = webview.app_handle();
    let state = app.state::<PetOverlayState>();
    if !state.requested() {
        return;
    }
    let session_id = {
        let mut state = state
            .state
            .lock()
            .expect("pet overlay state lock should not be poisoned");
        let session_id = state.begin_page_session();
        if state.available {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                if window.set_ignore_cursor_events(true).is_err() {
                    state.available = false;
                    let _ = window.hide();
                }
            }
        }
        session_id
    };

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.eval(format!("window.__zpetPetOverlaySessionId = {session_id};"));
    }
}

pub(crate) fn init_pet_overlay_state<R: Runtime>(manager: &impl Manager<R>) {
    let dcomp_trial = cfg!(debug_assertions)
        && std::env::var("VITE_ZPET_NATIVE_SURFACE_SPIKE").as_deref() == Ok("dcomp");
    let supported_webview = cfg!(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64")
    )) && !nsh_pet_host_requested(manager)
        && !dcomp_trial;
    let requested = single_display_overlay_enabled_for(
        &manager.config().identifier,
        std::env::var(PET_WINDOW_MODE_ENV).ok().as_deref(),
        supported_webview,
    );
    manager.manage(PetOverlayState {
        state: Mutex::new(PetOverlayRuntimeState {
            available: false,
            session_id: u64::from(requested),
            ..PetOverlayRuntimeState::default()
        }),
        requested: AtomicBool::new(requested),
        ..PetOverlayState::default()
    });
}

pub(crate) fn initialize_pet_overlay<R: Runtime>(manager: &impl Manager<R>) {
    let state = manager.state::<PetOverlayState>();
    if !state.requested() {
        return;
    }
    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let frame_ready = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned")
        .initial_frame_ready;
    if !frame_ready {
        return;
    }
    if let Err(error) = window.set_ignore_cursor_events(true) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "pet-overlay-initial-click-through",
            "error",
            &error.to_string(),
        );
        let _ = window.hide();
        return;
    }
    state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned")
        .available = true;
    if let Err(error) = window.show() {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "pet-overlay-initial-show",
            "error",
            &error.to_string(),
        );
        let _ = window.hide();
        state
            .state
            .lock()
            .expect("pet overlay state lock should not be poisoned")
            .available = false;
        return;
    }
    let mut overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.available = true;
    overlay.last_renewal = None;
    overlay.interactive = false;
    drop(overlay);
    spawn_pet_overlay_input_watchdog(manager.app_handle().clone());
}

fn spawn_pet_overlay_input_watchdog<R: Runtime>(app: tauri::AppHandle<R>) {
    let failure_app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pet-overlay-input-watchdog".to_string())
        .spawn(move || loop {
            std::thread::sleep(PET_OVERLAY_WATCHDOG_INTERVAL);
            let state = app.state::<PetOverlayState>();
            let requested = state.requested();
            let expiry = {
                let mut overlay = state
                    .state
                    .lock()
                    .expect("pet overlay state lock should not be poisoned");
                overlay.expire_input_lease(Instant::now(), requested)
            };
            let Some(expiry) = expiry else {
                continue;
            };
            let mut click_through_restored = true;
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                if window.set_ignore_cursor_events(true).is_err() {
                    click_through_restored = false;
                    let _ = window.hide();
                    if let Ok(mut overlay) = state.state.lock() {
                        overlay.available = false;
                        overlay.interactive = false;
                        overlay.last_renewal = None;
                    }
                }
            }
            // 到期路径必须留证据：恢复时间以宿主时钟为准，记录距最后一次续期
            // 的实际时长，而不是假定恰好等于租约上限。
            crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
                "pet-overlay-lease-expired",
                if click_through_restored { "info" } else { "error" },
                if click_through_restored {
                    "pet overlay input lease expired; click-through restored"
                } else {
                    "pet overlay input lease expired; restoring click-through failed, overlay hidden"
                },
                None,
                Some(json!({
                    "leaseMs": PET_OVERLAY_INPUT_LEASE.as_millis() as u64,
                    "watchdogIntervalMs": PET_OVERLAY_WATCHDOG_INTERVAL.as_millis() as u64,
                    "sinceLastRenewalMs": expiry.since_renewal.map(|since| since.as_millis() as u64),
                    "clickThroughRestored": click_through_restored,
                    "expiries": expiry.count,
                })),
            );
        });
    if let Err(error) = spawned {
        if let Some(window) = failure_app.get_webview_window(MAIN_WINDOW_LABEL) {
            fail_closed_pet_overlay(&failure_app.state::<PetOverlayState>(), &window);
        }
        crate::commands::diagnostics::append_native_diagnostic_event(
            "pet-overlay-input-watchdog",
            "error",
            &error.to_string(),
        );
        return;
    }
}

fn initial_overlay_monitor<R: Runtime>(app: &tauri::AppHandle<R>) -> Option<tauri::Monitor> {
    let saved = crate::commands::window::load_pet_overlay_placement(app);
    let matched = saved.and_then(|placement| {
        app.available_monitors()
            .ok()?
            .into_iter()
            .find(|monitor| placement.matches(monitor))
    });
    matched
        .or_else(|| app.primary_monitor().ok().flatten())
        .filter(|monitor| {
            let size = monitor.work_area().size;
            size.width > 0 && size.height > 0
        })
}

fn ordinary_launch(args: impl IntoIterator<Item = std::ffi::OsString>, open_chat: bool) -> bool {
    // Finder can append a process serial number to an otherwise ordinary launch.
    !open_chat
        && args
            .into_iter()
            .all(|arg| arg.to_string_lossy().starts_with("-psn_"))
}

pub(super) fn prepare_deferred_main_window<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    window: &'a tauri::utils::config::WindowConfig,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    if window.label != MAIN_WINDOW_LABEL {
        return builder;
    }
    // Only expose the launch classification. Paths and arguments stay native.
    let ordinary = ordinary_launch(
        std::env::args_os().skip(1),
        cfg!(debug_assertions) && std::env::var("ZPET_DEV_OPEN_CHAT").as_deref() == Ok("1"),
    ) && crate::profile::Profile::detect()
        .is_ok_and(|profile| crate::commands::profile_backup::no_prior_restore(&profile));
    let builder =
        builder.initialization_script(format!("window.__zpetOrdinaryLaunch = {ordinary};"));
    let state = manager.state::<PetOverlayState>();
    let monitor = if state.requested() {
        initial_overlay_monitor(manager.app_handle())
    } else {
        None
    };
    // Without a usable work area, leave the normal small-window reveal path intact.
    let Some(monitor) = monitor else {
        state.requested.store(false, Ordering::Release);
        return builder.initialization_script(format!(
            "window.__zpetPetWindowMode = {SMALL_WINDOW_MODE:?};"
        ));
    };
    let mut builder = builder.initialization_script(format!(
        "window.__zpetPetWindowMode = {SINGLE_DISPLAY_OVERLAY_MODE:?};"
    ));
    if cfg!(debug_assertions) && manager.config().identifier != crate::profile::DEFAULT_IDENTIFIER {
        builder = builder.initialization_script("window.__zpetPetOverlayDevFixtures = true;");
    }
    let work_area = monitor.work_area();
    let scale = monitor.scale_factor().max(0.01);
    let (x, y, width, height) = crate::commands::window::pet_overlay_logical_work_area(
        work_area.position,
        work_area.size,
        scale,
    );
    {
        let mut overlay = state
            .state
            .lock()
            .expect("pet overlay state lock should not be poisoned");
        overlay.monitor_position = Some((monitor.position().x, monitor.position().y));
        overlay.work_area_signature = Some(overlay_work_area_signature(&monitor));
        overlay.initial_frame_ready = true;
    }
    builder
        .resizable(false)
        .position(x, y)
        .inner_size(width, height)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetOverlayWorkArea {
    pub(crate) session_id: u64,
    pub(crate) monitor_name: Option<String>,
    pub(crate) monitor_position: PetOverlayPoint,
    pub(crate) origin: PetOverlayPoint,
    pub(crate) size: PetOverlaySize,
    pub(crate) scale_factor: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub(crate) struct PetOverlayPoint {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub(crate) struct PetOverlaySize {
    pub(crate) width: f64,
    pub(crate) height: f64,
}

fn require_overlay_state<R: Runtime>(
    manager: &impl Manager<R>,
) -> Result<tauri::State<'_, PetOverlayState>, String> {
    let state = manager
        .try_state::<PetOverlayState>()
        .ok_or_else(|| "Single-display pet overlay is not enabled".to_string())?;
    if !state.requested() || !state.available() {
        return Err("Single-display pet overlay is unavailable".to_string());
    }
    Ok(state)
}

fn overlay_work_area_for_monitor(session_id: u64, monitor: tauri::Monitor) -> PetOverlayWorkArea {
    let scale = monitor.scale_factor().max(0.01);
    let area = monitor.work_area();
    let position = monitor.position();
    let (x, y, width, height) =
        crate::commands::window::pet_overlay_logical_work_area(area.position, area.size, scale);
    PetOverlayWorkArea {
        session_id,
        monitor_name: monitor.name().cloned(),
        monitor_position: PetOverlayPoint {
            x: position.x as f64,
            y: position.y as f64,
        },
        origin: PetOverlayPoint { x, y },
        size: PetOverlaySize { width, height },
        scale_factor: scale,
    }
}

pub(crate) fn pet_overlay_work_area<R: Runtime>(
    manager: &impl Manager<R>,
    expected_session_id: u64,
) -> Result<PetOverlayWorkArea, String> {
    let state = require_overlay_state(manager)?;
    let overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.require_session(expected_session_id)?;
    let monitor_position = overlay.monitor_position;
    Ok(overlay_work_area_for_monitor(
        overlay.session_id,
        find_overlay_monitor(manager, monitor_position)?,
    ))
}

pub(crate) fn sync_pet_overlay_work_area<R: Runtime>(
    manager: &impl Manager<R>,
    expected_session_id: u64,
    follow_cursor: bool,
) -> Result<PetOverlayWorkArea, String> {
    let state = require_overlay_state(manager)?;
    let app = manager.app_handle();
    let previous_position = {
        let overlay = state
            .state
            .lock()
            .expect("pet overlay state lock should not be poisoned");
        overlay.require_session(expected_session_id)?;
        overlay.monitor_position
    };
    let window = manager
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main pet window is unavailable".to_string())?;
    let monitors = match app.available_monitors() {
        Ok(monitors) => monitors,
        Err(error) => {
            fail_closed_pet_overlay(&state, &window);
            return Err(error.to_string());
        }
    };
    let monitor = if follow_cursor {
        let cursor = match crate::commands::window::pet_overlay_cursor_position(app) {
            Ok(cursor) => cursor,
            Err(error) => {
                fail_closed_pet_overlay(&state, &window);
                return Err(error);
            }
        };
        monitors
            .iter()
            .find(|monitor| {
                let (x, y, width, height) =
                    crate::commands::window::pet_overlay_monitor_bounds(monitor);
                cursor.0 >= x && cursor.0 < x + width && cursor.1 >= y && cursor.1 < y + height
            })
            .cloned()
    } else {
        None
    }
    .or_else(|| {
        previous_position.and_then(|position| {
            monitors
                .iter()
                .find(|monitor| {
                    monitor.position().x == position.0 && monitor.position().y == position.1
                })
                .cloned()
        })
    })
    .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        fail_closed_pet_overlay(&state, &window);
        return Err("No display is available for the pet overlay".to_string());
    };
    let work_area = monitor.work_area();
    let position = monitor.position();
    let scale = monitor.scale_factor().max(0.01);
    let (x, y, width, height) = crate::commands::window::pet_overlay_logical_work_area(
        work_area.position,
        work_area.size,
        scale,
    );
    let signature = overlay_work_area_signature(&monitor);
    let mut overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.require_session(expected_session_id)?;
    let monitor_changed = overlay.monitor_position != Some((position.x, position.y));
    let work_area_changed = overlay.work_area_signature != Some(signature);
    if monitor_changed || work_area_changed {
        if let Err(error) = (|| {
            window.set_size(tauri::LogicalSize::new(width, height))?;
            window.set_position(tauri::LogicalPosition::new(x, y))?;
            Ok::<(), tauri::Error>(())
        })() {
            overlay.available = false;
            overlay.interactive = false;
            overlay.last_renewal = None;
            drop(overlay);
            fail_closed_pet_overlay(&state, &window);
            return Err(error.to_string());
        }
    }
    overlay.monitor_position = Some((position.x, position.y));
    overlay.work_area_signature = Some(signature);
    drop(overlay);
    if monitor_changed || work_area_changed {
        // 只在换屏或工作区 / DPI 变化时写原生几何。每次写入都留证据，用来核对
        // 同屏稳定操作期间的写入次数应为零。
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "pet-overlay-geometry-write",
            "info",
            "pet overlay native geometry rewritten",
            Some(match (monitor_changed, work_area_changed) {
                (true, true) => "monitor-and-work-area",
                (true, false) => "monitor",
                _ => "work-area",
            }),
            Some(json!({
                "sessionId": expected_session_id,
                "monitorPosition": { "x": position.x, "y": position.y },
                "origin": { "x": x, "y": y },
                "size": { "width": width, "height": height },
                "scaleFactor": scale,
            })),
        );
    }
    Ok(overlay_work_area_for_monitor(expected_session_id, monitor))
}

fn fail_closed_pet_overlay<R: Runtime>(state: &PetOverlayState, window: &tauri::WebviewWindow<R>) {
    if let Ok(mut overlay) = state.state.lock() {
        overlay.available = false;
        overlay.interactive = false;
        overlay.last_renewal = None;
    }
    let _ = window.set_ignore_cursor_events(true);
    let _ = window.hide();
}

fn find_overlay_monitor<R: Runtime>(
    manager: &impl Manager<R>,
    position: Option<(i32, i32)>,
) -> Result<tauri::Monitor, String> {
    let app = manager.app_handle();
    let monitors = app
        .available_monitors()
        .map_err(|error| error.to_string())?;
    let matched = position.and_then(|position| {
        monitors
            .iter()
            .find(|monitor| {
                monitor.position().x == position.0 && monitor.position().y == position.1
            })
            .cloned()
    });
    matched
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| "No display is available for the pet overlay".to_string())
}

pub(crate) fn renew_pet_overlay_input_lease<R: Runtime>(
    manager: &impl Manager<R>,
    session_id: u64,
    interactive: bool,
) -> Result<(), String> {
    let state = require_overlay_state(manager)?;
    let window = manager
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main pet window is unavailable".to_string())?;
    let mut overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.require_session(session_id)?;
    let interactive = interactive && window.is_visible().unwrap_or(false);
    if let Err(error) = window.set_ignore_cursor_events(!interactive) {
        {
            overlay.interactive = false;
            overlay.last_renewal = None;
            overlay.available = false;
        }
        let _ = window.hide();
        return Err(error.to_string());
    }
    let became_interactive = interactive && !overlay.interactive;
    overlay.last_renewal = Some(Instant::now());
    overlay.interactive = interactive;
    drop(overlay);
    if became_interactive {
        // 只在切入交互态时记录，给到期事件配一个"页面何时开始持有输入"的宿主时间点。
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "pet-overlay-lease-acquired",
            "info",
            "pet overlay input lease acquired",
            None,
            Some(json!({ "sessionId": session_id })),
        );
    }
    Ok(())
}

pub(crate) fn is_pet_overlay_requested<R: Runtime>(manager: &impl Manager<R>) -> bool {
    manager
        .try_state::<PetOverlayState>()
        .is_some_and(|state| state.requested())
}

pub(crate) fn require_current_overlay_session<R: Runtime>(
    manager: &impl Manager<R>,
    session_id: u64,
) -> Result<(), String> {
    let state = require_overlay_state(manager)?;
    let overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.require_session(session_id)
}

pub(crate) fn with_current_overlay_session<R: Runtime, T>(
    manager: &impl Manager<R>,
    session_id: u64,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let state = require_overlay_state(manager)?;
    let overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    overlay.require_session(session_id)?;
    operation()
}

/// 覆盖层主窗口的原生几何事件种类；小窗模式与工具窗不产生。
#[derive(Clone, Copy, Debug, PartialEq)]
enum OverlayNativeGeometryEvent {
    Moved,
    Resized,
    ScaleChanged,
}

impl OverlayNativeGeometryEvent {
    fn as_str(self) -> &'static str {
        match self {
            Self::Moved => "moved",
            Self::Resized => "resized",
            Self::ScaleChanged => "scale-changed",
        }
    }
}

fn overlay_native_geometry_event_kind(
    label: &str,
    event: &WindowEvent,
) -> Option<OverlayNativeGeometryEvent> {
    if label != MAIN_WINDOW_LABEL {
        return None;
    }
    match event {
        WindowEvent::Moved(_) => Some(OverlayNativeGeometryEvent::Moved),
        WindowEvent::Resized(_) => Some(OverlayNativeGeometryEvent::Resized),
        WindowEvent::ScaleFactorChanged { .. } => Some(OverlayNativeGeometryEvent::ScaleChanged),
        _ => None,
    }
}

/// 覆盖层模式下主窗口每一次原生几何变化都计数并落盘：同屏拖动、缩放、菜单和
/// 气泡期间这些计数不应增长，增长即说明有非预期的原生写入。
///
/// 这里会在 `sync_pet_overlay_work_area` 持锁写几何时被同步触发，所以只能碰
/// `PetOverlayState` 上的原子量，不能拿 `state` 互斥锁（非重入，会自锁主线程）。
fn record_overlay_native_geometry_event<R: Runtime>(
    manager: &impl Manager<R>,
    kind: OverlayNativeGeometryEvent,
    event: &WindowEvent,
) {
    let Some(state) = manager.try_state::<PetOverlayState>() else {
        return;
    };
    if !state.requested() {
        return;
    }
    let mut physical = serde_json::Map::new();
    let counter = match event {
        WindowEvent::Moved(position) => {
            physical.insert("x".to_string(), json!(position.x));
            physical.insert("y".to_string(), json!(position.y));
            &state.native_moves
        }
        WindowEvent::Resized(size) => {
            physical.insert("width".to_string(), json!(size.width));
            physical.insert("height".to_string(), json!(size.height));
            &state.native_resizes
        }
        WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
            physical.insert("scaleFactor".to_string(), json!(scale_factor));
            &state.scale_changes
        }
        _ => return,
    };
    let index = counter.fetch_add(1, Ordering::AcqRel) + 1;
    crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
        "pet-overlay-native-geometry",
        "info",
        "pet overlay main window geometry changed natively",
        None,
        Some(json!({
            "kind": kind.as_str(),
            "index": index,
            "moves": state.native_moves.load(Ordering::Acquire),
            "resizes": state.native_resizes.load(Ordering::Acquire),
            "scaleChanges": state.scale_changes.load(Ordering::Acquire),
            "physical": physical,
        })),
    );
}

pub(super) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    if let Some(kind) = overlay_native_geometry_event_kind(window.label(), event) {
        record_overlay_native_geometry_event(window.app_handle(), kind, event);
    }
}

pub(super) fn is_requested_but_unavailable<R: Runtime>(manager: &impl Manager<R>) -> bool {
    manager
        .try_state::<PetOverlayState>()
        .is_some_and(|state| state.requested() && !state.available())
}

pub(super) fn release_pet_overlay_input<R: Runtime>(
    manager: &impl Manager<R>,
) -> Result<(), String> {
    let Some(state) = manager.try_state::<PetOverlayState>() else {
        return Ok(());
    };
    if !state.requested() {
        return Ok(());
    }
    let mut overlay = state
        .state
        .lock()
        .expect("pet overlay state lock should not be poisoned");
    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        overlay.interactive = false;
        overlay.last_renewal = None;
        return Ok(());
    };
    overlay.interactive = false;
    overlay.last_renewal = None;
    if !overlay.available {
        let _ = window.hide();
        return Err("Pet overlay is unavailable".to_string());
    }
    if let Err(error) = window.set_ignore_cursor_events(true) {
        overlay.available = false;
        let _ = window.hide();
        return Err(error.to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{IDLE_BREATHING_EXPERIMENT_IDENTIFIER, PET_CHAT_WINDOW_LABEL};
    use super::*;

    #[test]
    fn first_meeting_skips_explicit_launch_intents() {
        assert!(ordinary_launch(std::iter::empty(), false));
        assert!(ordinary_launch(std::iter::once("-psn_0_123".into()), false));
        assert!(!ordinary_launch(std::iter::empty(), true));
        assert!(!ordinary_launch(
            std::iter::once("--open-chat".into()),
            false
        ));
        assert!(!ordinary_launch(
            std::iter::once("指定文件.zpet".into()),
            false
        ));
    }

    #[test]
    fn daily_and_isolated_webviews_default_to_overlay_and_allow_small_window_recovery() {
        for id in [
            crate::profile::DEFAULT_IDENTIFIER,
            "com.qzq.zpet.agent.test",
        ] {
            for mode in [None, Some(""), Some(SINGLE_DISPLAY_OVERLAY_MODE)] {
                assert!(single_display_overlay_enabled_for(id, mode, true));
                assert!(!single_display_overlay_enabled_for(id, mode, false));
            }
            for mode in [SMALL_WINDOW_MODE, "unknown"] {
                assert!(!single_display_overlay_enabled_for(id, Some(mode), true));
            }
        }
    }

    #[test]
    fn benchmark_control_only_uses_overlay_in_the_explicit_comparison_arm() {
        for id in [
            IDLE_BREATHING_EXPERIMENT_IDENTIFIER,
            ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER,
        ] {
            assert!(!single_display_overlay_enabled_for(id, None, true));
            assert!(!single_display_overlay_enabled_for(id, Some(""), true));
            assert_eq!(
                single_display_overlay_enabled_for(id, Some(SINGLE_DISPLAY_OVERLAY_MODE), true),
                id == ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER,
            );
        }
    }

    #[test]
    fn watchdog_expires_only_an_interactive_lease_that_stopped_renewing() {
        let now = Instant::now();
        let mut state = PetOverlayRuntimeState {
            available: true,
            interactive: true,
            last_renewal: Some(now - Duration::from_millis(1_400)),
            ..PetOverlayRuntimeState::default()
        };
        // 仍在租约内：不收回。
        assert!(state.expire_input_lease(now, true).is_none());
        assert!(state.interactive);
        // 超过租约：收回，并报告距最后一次续期的实际时长与累计次数。
        let expiry = state
            .expire_input_lease(now + Duration::from_millis(200), true)
            .expect("lease should expire once the page stopped renewing");
        assert_eq!(expiry.since_renewal, Some(Duration::from_millis(1_600)));
        assert_eq!(expiry.count, 1);
        assert!(!state.interactive);
        assert!(state.last_renewal.is_none());
        // 已收回后不会重复到期。
        assert!(state
            .expire_input_lease(now + Duration::from_secs(5), true)
            .is_none());
    }

    #[test]
    fn watchdog_ignores_pages_without_an_interactive_lease() {
        let now = Instant::now();
        let mut state = PetOverlayRuntimeState {
            available: true,
            interactive: false,
            last_renewal: Some(now - Duration::from_secs(10)),
            ..PetOverlayRuntimeState::default()
        };
        assert!(state.expire_input_lease(now, true).is_none());
        state.interactive = true;
        state.available = false;
        assert!(state.expire_input_lease(now, true).is_none());
        state.available = true;
        assert!(state.expire_input_lease(now, false).is_none());
        // 从未续期却持有交互态：同样收回，只是没有可报告的时长。
        state.last_renewal = None;
        let expiry = state
            .expire_input_lease(now, true)
            .expect("an interactive lease without any renewal must still expire");
        assert_eq!(expiry.since_renewal, None);
        assert_eq!(expiry.count, 1);
    }

    #[test]
    fn overlay_native_geometry_events_only_come_from_the_main_window() {
        use OverlayNativeGeometryEvent::{Moved, Resized};
        // `ScaleFactorChanged` 是 non_exhaustive 变体，crate 外不能构造；
        // 这里只覆盖可构造的两种几何事件与两种反例。
        let moved = WindowEvent::Moved(tauri::PhysicalPosition::new(1, 2));
        let resized = WindowEvent::Resized(tauri::PhysicalSize::new(3, 4));
        assert_eq!(
            overlay_native_geometry_event_kind(MAIN_WINDOW_LABEL, &moved),
            Some(Moved)
        );
        assert_eq!(
            overlay_native_geometry_event_kind(MAIN_WINDOW_LABEL, &resized),
            Some(Resized)
        );
        assert_eq!(
            overlay_native_geometry_event_kind(PET_CHAT_WINDOW_LABEL, &moved),
            None
        );
        assert_eq!(
            overlay_native_geometry_event_kind(MAIN_WINDOW_LABEL, &WindowEvent::Focused(true)),
            None
        );
    }

    #[test]
    fn native_geometry_counters_do_not_depend_on_the_runtime_lock() {
        // 回归（2026-12-24 实机）：几何事件回调在 `sync_pet_overlay_work_area`
        // 持锁写几何时被 WM_SIZE 同步触发，计数若再拿同一把非重入锁会自锁主线程，
        // 看门狗的 `set_ignore_cursor_events` 随之永远排不上。这里锁住运行时状态，
        // 验证 `requested` 与计数器仍可独立读写。
        let state = PetOverlayState::default();
        let _held = state.state.lock().expect("runtime lock should be free");
        assert!(!state.requested());
        assert_eq!(state.native_moves.fetch_add(1, Ordering::AcqRel), 0);
        assert_eq!(state.native_moves.load(Ordering::Acquire), 1);
        assert_eq!(state.native_resizes.load(Ordering::Acquire), 0);
    }
    #[test]
    fn beginning_a_page_session_invalidates_prior_commands_and_clears_the_lease() {
        let mut state = PetOverlayRuntimeState {
            available: true,
            session_id: 1,
            interactive: true,
            last_renewal: Some(Instant::now()),
            ..PetOverlayRuntimeState::default()
        };
        assert_eq!(state.begin_page_session(), 2);
        assert_eq!(
            state.require_session(1).unwrap_err(),
            "Pet overlay page session has expired"
        );
        assert!(state.require_session(2).is_ok());
        assert!(!state.interactive);
        assert!(state.last_renewal.is_none());
        assert!(state.available);
    }
}
