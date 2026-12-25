use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    Emitter, EventId, Listener, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

const MAIN_WINDOW_LABEL: &str = "main";
pub(crate) const PET_CHAT_WINDOW_LABEL: &str = "pet-chat";
pub(crate) const PET_CONSOLE_WINDOW_LABEL: &str = "pet-console";
const PET_RESIZE_EDITOR_WINDOW_LABEL: &str = "pet-resize-editor";
pub(crate) const PET_QUICK_INPUT_WINDOW_LABEL: &str = "pet-quick-input";
const PET_CONSOLE_NAVIGATE_EVENT: &str = "pet-console:navigate-section";
const PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT: &str = "z-pet://chat/companion-stage-requested";
const PET_CHAT_COMPANION_STAGE_READY_EVENT: &str = "z-pet://chat/companion-stage-ready";
const PET_CHAT_COMPANION_STAGE_FAILED_EVENT: &str = "z-pet://chat/companion-stage-failed";
const PET_CHAT_COMPANION_STAGE_CLOSING_EVENT: &str = "z-pet://chat/companion-stage-closing";
const PET_CHAT_WINDOW_HIDDEN_EVENT: &str = "z-pet://chat/window-hidden";
const PET_CHAT_WINDOW_SHOWN_EVENT: &str = "z-pet://chat/window-shown";
pub(crate) const PET_CHAT_FOCUS_COMPOSER_EVENT: &str = "z-pet://chat/focus-composer";
const PET_CHAT_HANDOFF_ID_QUERY_KEY: &str = "handoffId";
const PET_PRESENCE_COMMAND_EVENT: &str = "z-pet://presence/command";
const PET_VISIBILITY_CHANGED_EVENT: &str = "z-pet://presence/visibility-changed";
pub(crate) const PET_WINDOW_MODE_ENV: &str = "ZPET_PET_WINDOW_MODE";
pub(crate) const SINGLE_DISPLAY_OVERLAY_MODE: &str = "single-display-overlay";
const SMALL_WINDOW_MODE: &str = "small-window";
const ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER: &str = "com.qzq.zpet.zp0213.webview";
const PET_OVERLAY_INPUT_LEASE: Duration = Duration::from_millis(1_500);
const PET_OVERLAY_WATCHDOG_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Default)]
pub(crate) struct PetOverlayState {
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
    /// 看门狗每轮的唯一裁决：只有持有交互租约、且续期已超过
    /// `PET_OVERLAY_INPUT_LEASE`（或从未续期）的页面才被收回输入。返回
    /// `None` 表示本轮无需处理。
    fn expire_input_lease(&mut self, now: Instant, requested: bool) -> Option<OverlayLeaseExpiry> {
        if !requested || !self.available || !self.interactive {
            return None;
        }
        let since_renewal = self.last_renewal.map(|last| now.saturating_duration_since(last));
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

const PET_CHAT_WINDOW_DEFAULT_WIDTH: u32 = 1040;
const PET_CHAT_WINDOW_DEFAULT_HEIGHT: u32 = 640;
const PET_CHAT_WINDOW_MIN_WIDTH: u32 = 760;
const PET_CHAT_WINDOW_MIN_HEIGHT: u32 = 560;
const PET_CHAT_WINDOW_MAX_WIDTH: u32 = 1080;
const PET_CHAT_WINDOW_MAX_HEIGHT: u32 = 780;
const CHAT_HANDOFF_READY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(8);

const PET_CONSOLE_WINDOW_DEFAULT_WIDTH: u32 = 1180;
const PET_CONSOLE_WINDOW_DEFAULT_HEIGHT: u32 = 720;
const PET_CONSOLE_WINDOW_MIN_WIDTH: u32 = 960;
const PET_CONSOLE_WINDOW_MIN_HEIGHT: u32 = 600;
const PET_CONSOLE_WINDOW_MAX_WIDTH: u32 = 1280;
const PET_CONSOLE_WINDOW_MAX_HEIGHT: u32 = 860;

const PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH: u32 = 480;
// 200px 高度承接单行头部 + 两行输入区：180px 时代头部两行堆叠挤压输入框，
// rows=3 的空内容高度超过剩余空间，Windows 上 textarea 常驻滚动条。
const PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT: u32 = 200;

pub(crate) fn handle_page_load<R: Runtime>(
    webview: &tauri::Webview<R>,
    payload: &tauri::webview::PageLoadPayload<'_>,
) {
    if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
        // 页面重载关闭旧页面的流和它已领取的请求。宿主轮次与未领取的请求可由新页面接续。
        crate::commands::ai::cancel_streams_for_window(webview.label());
        crate::commands::assistant::hosted::detach_renderer(webview.label());
        if webview.label() == MAIN_WINDOW_LABEL {
            reset_pet_overlay_page_session(webview);
        }
        #[cfg(target_os = "windows")]
        super::windows_webview::sync_pet_canvas_scale(webview);
    }
}

fn reset_pet_overlay_page_session<R: Runtime>(webview: &tauri::Webview<R>) {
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
        state.session_id = state.session_id.wrapping_add(1).max(1);
        state.last_renewal = None;
        state.interactive = false;
        if state.available {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                if window.set_ignore_cursor_events(true).is_err() {
                    state.available = false;
                    let _ = window.hide();
                }
            }
        }
        state.session_id
    };

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.eval(format!("window.__zpetPetOverlaySessionId = {session_id};"));
    }
}

fn nsh_pet_host_requested<R: Runtime>(manager: &impl Manager<R>) -> bool {
    #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
    {
        return crate::platform::nsh_pet_surface::requested(manager);
    }
    #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
    {
        let _ = manager;
        false
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PetVisibilityReason {
    Visible,
    HiddenByUser,
    HiddenByChatHandoff,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PetPresenceTarget {
    Desktop,
    ChatDocked,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetPresenceSnapshot {
    pub(crate) active_presence: PetPresenceTarget,
    pub(crate) visibility_reason: PetVisibilityReason,
    pub(crate) main_window_visible: Option<bool>,
    pub(crate) chat_window_open: bool,
    pub(crate) chat_presence_folded: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetVisibilityChangedPayload {
    reason: PetVisibilityReason,
    visible: bool,
}

impl Default for PetVisibilityReason {
    fn default() -> Self {
        Self::Visible
    }
}

#[derive(Default)]
pub(crate) struct PetVisibilityState {
    reason: Mutex<PetVisibilityReason>,
    chat_window: Mutex<ChatWindowVisibility>,
    native_chat_handoff: Mutex<Option<NativeChatHandoff>>,
}

#[derive(Default)]
struct ChatWindowVisibility {
    hidden: bool,
    revision: u64,
}

impl ChatWindowVisibility {
    fn transition(&mut self, hidden: bool) -> Option<u64> {
        if self.hidden == hidden {
            return None;
        }
        self.hidden = hidden;
        self.revision += 1;
        Some(self.revision)
    }
}

struct NativeChatHandoff {
    id: String,
    listeners: Vec<EventId>,
    reveal_retained_window: bool,
}

impl PetVisibilityState {
    pub(crate) fn get_reason(&self) -> PetVisibilityReason {
        *self
            .reason
            .lock()
            .expect("pet visibility reason lock should not be poisoned")
    }

    pub(crate) fn set_reason(&self, reason: PetVisibilityReason) {
        *self
            .reason
            .lock()
            .expect("pet visibility reason lock should not be poisoned") = reason;
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ShellPresenceAction {
    ShowPet,
    HidePet,
    OpenChat,
    OpenConsole,
    Quit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ToolWindowKind {
    Chat,
    Console,
    QuickInput,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ToolWindowConfig {
    pub(crate) label: &'static str,
    pub(crate) view: &'static str,
    pub(crate) handoff_id: Option<String>,
    pub(crate) section: Option<&'static str>,
    pub(crate) title: &'static str,
    pub(crate) default_width: u32,
    pub(crate) default_height: u32,
    pub(crate) min_width: u32,
    pub(crate) min_height: u32,
    pub(crate) max_width: u32,
    pub(crate) max_height: u32,
    pub(crate) center: bool,
    pub(crate) resizable: bool,
    pub(crate) decorations: bool,
    pub(crate) title_bar_overlay: bool,
    pub(crate) hidden_title: bool,
    pub(crate) traffic_light_x: f64,
    pub(crate) traffic_light_y: f64,
    pub(crate) transparent: bool,
    pub(crate) shadow: bool,
    pub(crate) focus: bool,
    pub(crate) always_on_top: bool,
    pub(crate) skip_taskbar: bool,
}

impl ToolWindowKind {
    pub(crate) fn config(self) -> ToolWindowConfig {
        match self {
            Self::Chat => ToolWindowConfig {
                label: PET_CHAT_WINDOW_LABEL,
                view: "chat",
                handoff_id: Some(create_chat_handoff_id()),
                section: None,
                title: "z-pet Chat",
                default_width: PET_CHAT_WINDOW_DEFAULT_WIDTH,
                default_height: PET_CHAT_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_CHAT_WINDOW_MIN_WIDTH,
                min_height: PET_CHAT_WINDOW_MIN_HEIGHT,
                max_width: PET_CHAT_WINDOW_MAX_WIDTH,
                max_height: PET_CHAT_WINDOW_MAX_HEIGHT,
                center: true,
                resizable: true,
                decorations: !cfg!(target_os = "windows"),
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                shadow: true,
                focus: true,
                always_on_top: false,
                skip_taskbar: false,
            },
            Self::Console => ToolWindowConfig {
                label: PET_CONSOLE_WINDOW_LABEL,
                view: "console",
                handoff_id: None,
                section: None,
                title: "z-pet Control Console",
                default_width: PET_CONSOLE_WINDOW_DEFAULT_WIDTH,
                default_height: PET_CONSOLE_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_CONSOLE_WINDOW_MIN_WIDTH,
                min_height: PET_CONSOLE_WINDOW_MIN_HEIGHT,
                max_width: PET_CONSOLE_WINDOW_MAX_WIDTH,
                max_height: PET_CONSOLE_WINDOW_MAX_HEIGHT,
                center: true,
                resizable: true,
                decorations: !cfg!(target_os = "windows"),
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                shadow: true,
                focus: true,
                always_on_top: false,
                skip_taskbar: false,
            },
            // Quick input is a lightweight keyboard-first overlay: it must
            // never run the chat companion handoff, so the desktop pet stays
            // visible while the user types (ZP-2026-0076 Wave 2). The window is
            // transparent so the frontend renders a floating rounded card; the
            // native shadow is disabled because it would outline the whole
            // transparent rectangle instead of the card (ZP-2026-0076 视觉收尾).
            Self::QuickInput => ToolWindowConfig {
                label: PET_QUICK_INPUT_WINDOW_LABEL,
                view: "quick-input",
                handoff_id: None,
                section: None,
                title: "z-pet Quick Input",
                default_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                default_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                min_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                max_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                max_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                center: true,
                resizable: false,
                decorations: false,
                title_bar_overlay: false,
                hidden_title: false,
                traffic_light_x: 0.0,
                traffic_light_y: 0.0,
                transparent: true,
                shadow: false,
                focus: true,
                always_on_top: true,
                skip_taskbar: true,
            },
        }
    }
}

pub(crate) fn init_visibility_state<R: Runtime>(manager: &impl Manager<R>) {
    manager.manage(PetVisibilityState::default());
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

pub(crate) fn prepare_deferred_main_window<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    window: &'a tauri::utils::config::WindowConfig,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    if window.label != MAIN_WINDOW_LABEL {
        return builder;
    }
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
    if overlay.session_id != expected_session_id {
        return Err("Pet overlay page session has expired".to_string());
    }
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
    let (session_id, previous_position) = {
        let overlay = state
            .state
            .lock()
            .expect("pet overlay state lock should not be poisoned");
        (overlay.session_id, overlay.monitor_position)
    };
    if session_id != expected_session_id {
        return Err("Pet overlay page session has expired".to_string());
    }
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
    if overlay.session_id != expected_session_id {
        return Err("Pet overlay page session has expired".to_string());
    }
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
    if overlay.session_id != session_id {
        return Err("Pet overlay page session has expired".to_string());
    }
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
    if overlay.session_id == session_id {
        Ok(())
    } else {
        Err("Pet overlay page session has expired".to_string())
    }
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
    if overlay.session_id != session_id {
        return Err("Pet overlay page session has expired".to_string());
    }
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

fn set_main_pet_always_on_top<R: Runtime>(manager: &impl Manager<R>, always_on_top: bool) {
    if let Some(main_window) = manager.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main_window.set_always_on_top(always_on_top);
    }
}

// The pet is always-on-top by default; lower it while the console owns focus
// so WebView popovers can receive clicks in the overlapping area.
fn main_pet_always_on_top_for_console_event(label: &str, event: &WindowEvent) -> Option<bool> {
    if label != PET_CONSOLE_WINDOW_LABEL {
        return None;
    }

    match event {
        WindowEvent::Focused(true) => Some(false),
        WindowEvent::Focused(false) => Some(true),
        WindowEvent::Destroyed => Some(true),
        _ => None,
    }
}

pub(crate) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    #[cfg(all(
    target_os = "macos",
    any(feature = "nsh-pet-host", feature = "idle-breathing-experiment")
))]
    if matches!(event, WindowEvent::Destroyed) {
        // 窗口销毁是 Tauri 层可见的 WebView 生命期终点（ZP-2026-0215）。
        crate::platform::trial_host::record_destroyed(window.label());
    }
    #[cfg(target_os = "windows")]
    if let WindowEvent::ScaleFactorChanged { scale_factor, .. } = event {
        if let Some(webview) = window.get_webview_window(window.label()) {
            super::windows_webview::apply_pet_canvas_scale(webview.as_ref(), *scale_factor);
        }
    }

    if let Some(kind) = overlay_native_geometry_event_kind(window.label(), event) {
        record_overlay_native_geometry_event(window.app_handle(), kind, event);
    }

    if let Some(always_on_top) = main_pet_always_on_top_for_console_event(window.label(), event) {
        set_main_pet_always_on_top(window.app_handle(), always_on_top);
    }

    let app = window.app_handle();
    if window.label() == PET_CHAT_WINDOW_LABEL {
        match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                match window.hide() {
                    Ok(()) => update_chat_window_visibility(app, true),
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "chat-window-hide",
                        "warn",
                        &error.to_string(),
                    ),
                }
            }
            WindowEvent::Focused(true) if window.is_visible().unwrap_or(false) => {
                update_chat_window_visibility(app, false);
            }
            WindowEvent::Destroyed => {
                update_chat_window_visibility(app, true);
            }
            _ => {}
        }
    } else if window.label() == PET_CONSOLE_WINDOW_LABEL && matches!(event, WindowEvent::Destroyed)
    {
        refresh_shell_presence_menu(window.app_handle());
    }
}

fn update_chat_window_visibility<R: Runtime>(manager: &impl Manager<R>, hidden: bool) {
    let state = manager.state::<PetVisibilityState>();
    let revision = state
        .chat_window
        .lock()
        .expect("chat visibility lock should not be poisoned")
        .transition(hidden);
    // A window can dock the pet without ever receiving a focus event.
    if hidden {
        clear_native_chat_handoff(manager, None);
        restore_desktop_from_chat(manager);
    }
    let Some(revision) = revision else { return };

    let event = if hidden {
        PET_CHAT_WINDOW_HIDDEN_EVENT
    } else {
        PET_CHAT_WINDOW_SHOWN_EVENT
    };
    for label in [
        MAIN_WINDOW_LABEL,
        PET_CHAT_WINDOW_LABEL,
        PET_CONSOLE_WINDOW_LABEL,
        PET_QUICK_INPUT_WINDOW_LABEL,
    ] {
        if manager.get_webview_window(label).is_some() {
            if let Err(error) = crate::commands::chat_event_relay::emit_native_event(
                manager,
                label,
                event,
                json!({ "revision": revision }),
            ) {
                crate::commands::diagnostics::append_native_diagnostic_event(
                    "chat-window-visibility-event",
                    "warn",
                    &error,
                );
            }
        }
    }
    refresh_shell_presence_menu(manager);
}

fn restore_desktop_from_chat<R: Runtime>(manager: &impl Manager<R>) {
    if get_pet_visibility_reason(manager) != PetVisibilityReason::HiddenByChatHandoff {
        return;
    }
    if is_pet_overlay_requested(manager)
        && manager
            .try_state::<PetOverlayState>()
            .is_some_and(|state| !state.available())
    {
        return;
    }
    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        if let Err(error) = crate::platform::nsh_pet_surface::show(manager.app_handle()) {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-restore",
                "warn",
                &error,
            );
            return;
        }
        clear_chat_handoff_visibility_reason(manager);
        refresh_shell_presence_menu(manager);
        return;
    }
    if let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) {
        if let Err(error) = release_pet_overlay_input(manager) {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-input-release",
                "error",
                &error,
            );
            return;
        }
        if let Err(error) = window.show() {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-restore",
                "warn",
                &error.to_string(),
            );
            return;
        }
        let _ = window.set_always_on_top(true);
    }
    sync_native_dcomp_surface_with_pet_visibility(true);
    clear_chat_handoff_visibility_reason(manager);
}

fn release_pet_overlay_input<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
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

pub(crate) fn set_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
    reason: PetVisibilityReason,
) {
    manager.state::<PetVisibilityState>().set_reason(reason);
    emit_pet_visibility_changed(manager, reason);
    refresh_shell_presence_menu(manager);
}

pub(crate) fn get_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetVisibilityReason {
    manager.state::<PetVisibilityState>().get_reason()
}

pub(crate) fn is_pet_chat_window_open<R: Runtime>(manager: &impl Manager<R>) -> bool {
    manager
        .get_webview_window(PET_CHAT_WINDOW_LABEL)
        .is_some_and(|window| window.is_visible().unwrap_or(false))
}

pub(crate) fn resolve_pet_presence_snapshot(
    visibility_reason: PetVisibilityReason,
    main_window_visible: Option<bool>,
    chat_window_open: bool,
) -> PetPresenceSnapshot {
    let active_presence = if chat_window_open
        && (matches!(
            visibility_reason,
            PetVisibilityReason::HiddenByChatHandoff | PetVisibilityReason::HiddenByUser
        ) || main_window_visible == Some(false))
    {
        PetPresenceTarget::ChatDocked
    } else {
        PetPresenceTarget::Desktop
    };

    PetPresenceSnapshot {
        active_presence,
        visibility_reason,
        main_window_visible,
        chat_window_open,
        chat_presence_folded: active_presence == PetPresenceTarget::ChatDocked
            && visibility_reason == PetVisibilityReason::HiddenByUser,
    }
}

pub(crate) fn read_pet_presence_snapshot<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetPresenceSnapshot {
    let main_window_visible = if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        {
            Some(crate::platform::nsh_pet_surface::is_visible())
        }
        #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
        {
            None
        }
    } else {
        manager
            .get_webview_window(MAIN_WINDOW_LABEL)
            .map(|window| window.is_visible().unwrap_or(false))
    };

    resolve_pet_presence_snapshot(
        get_pet_visibility_reason(manager),
        main_window_visible,
        is_pet_chat_window_open(manager),
    )
}

pub(crate) fn dispatch_shell_presence_action<R: Runtime>(
    manager: &impl Manager<R>,
    action: ShellPresenceAction,
) -> Result<(), String> {
    match action {
        ShellPresenceAction::ShowPet => show_main_pet_window(manager),
        ShellPresenceAction::HidePet => hide_main_pet_window(manager),
        ShellPresenceAction::OpenChat => open_or_focus_tool_window(manager, ToolWindowKind::Chat),
        ShellPresenceAction::OpenConsole => {
            open_or_focus_tool_window(manager, ToolWindowKind::Console)
        }
        ShellPresenceAction::Quit => {
            close_resize_editor_window(manager);
            manager.app_handle().exit(0);
            Ok(())
        }
    }
}

fn close_resize_editor_window<R: Runtime>(manager: &impl Manager<R>) {
    let Some(window) = manager.get_webview_window(PET_RESIZE_EDITOR_WINDOW_LABEL) else {
        return;
    };

    let _ = window.set_ignore_cursor_events(true);
    let _ = window.close();
}

/// 主桌宠窗口显隐切换时同步独立 DComp 原生窗口的可见性，
/// 避免托盘/快捷键只隐藏 WebView 而桌宠原生前端仍然可见。
/// DComp spike 未开启时（含非 Windows 平台）是空操作。
fn sync_native_dcomp_surface_with_pet_visibility(visible: bool) {
    if !crate::platform::native_pet_dcomp_surface::is_native_pet_dcomp_surface_open() {
        return;
    }

    let result = if visible {
        crate::platform::native_pet_dcomp_surface::show_native_pet_dcomp_surface_spike()
    } else {
        crate::platform::native_pet_dcomp_surface::hide_native_pet_dcomp_surface_spike()
    };
    if let Err(error) = result {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-dcomp-visibility",
            "warn",
            &error,
        );
    }
}

pub(crate) fn show_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    if is_pet_overlay_requested(manager)
        && manager
            .try_state::<PetOverlayState>()
            .is_some_and(|state| !state.available())
    {
        return Err(
            "The pet overlay is unavailable. Restart with ZPET_PET_WINDOW_MODE=small-window to recover."
                .to_string(),
        );
    }
    let snapshot = read_pet_presence_snapshot(manager);
    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            emit_chat_presence_command(manager, &chat_window, "show")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByChatHandoff);
            record_user_visibility_action(
                "show-chat-presence",
                PetVisibilityReason::HiddenByChatHandoff,
            );
            return Ok(());
        }
    }

    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        crate::platform::nsh_pet_surface::show(manager.app_handle())?;
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
        record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
        sync_native_dcomp_surface_with_pet_visibility(true);
        record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
        return Ok(());
    };

    release_pet_overlay_input(manager)?;
    show_and_focus_webview_window(manager, &window)?;
    let _ = window.set_always_on_top(true);
    set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    sync_native_dcomp_surface_with_pet_visibility(true);
    record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
    Ok(())
}

pub(crate) fn hide_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    let snapshot = read_pet_presence_snapshot(manager);

    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            emit_chat_presence_command(manager, &chat_window, "hide")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
            record_user_visibility_action("hide-chat-presence", PetVisibilityReason::HiddenByUser);
            return Ok(());
        }
    }

    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        crate::platform::nsh_pet_surface::hide(manager.app_handle())?;
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        sync_native_dcomp_surface_with_pet_visibility(false);
        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
        return Ok(());
    };

    release_pet_overlay_input(manager)?;
    window.hide().map_err(|error| error.to_string())?;
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
    sync_native_dcomp_surface_with_pet_visibility(false);
    record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
    Ok(())
}

fn emit_chat_presence_command<R: Runtime>(
    manager: &impl Manager<R>,
    chat_window: &tauri::WebviewWindow<R>,
    command: &'static str,
) -> Result<(), String> {
    show_and_focus_webview_window(manager, chat_window)?;
    chat_window
        .emit(
            PET_PRESENCE_COMMAND_EVENT,
            ChatPresenceCommandPayload {
                command,
                target_presence: "chatDocked",
                source: "system-presence",
                reason: "system-presence-menu",
            },
        )
        .map_err(|error| error.to_string())
}

fn emit_pet_visibility_changed<R: Runtime>(manager: &impl Manager<R>, reason: PetVisibilityReason) {
    let payload = PetVisibilityChangedPayload {
        reason,
        visible: reason == PetVisibilityReason::Visible,
    };

    if let Err(error) = manager
        .app_handle()
        .emit(PET_VISIBILITY_CHANGED_EVENT, payload)
    {
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "system-presence-visibility-event",
            "warn",
            "failed to emit pet visibility changed event",
            Some(&error.to_string()),
            None,
        );
    }
}

pub(crate) fn mark_main_pet_hidden_by_chat_handoff<R: Runtime>(manager: &impl Manager<R>) {
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByChatHandoff);
}

pub(crate) fn clear_chat_handoff_visibility_reason<R: Runtime>(manager: &impl Manager<R>) {
    if get_pet_visibility_reason(manager) == PetVisibilityReason::HiddenByChatHandoff {
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    }
}

/// ZP-2026-0076 Wave 2: the global quick input entry focuses the full chat
/// composer when the chat window is already open (single input focus),
/// otherwise it opens or focuses the lightweight quick input overlay. It
/// never runs the chat companion handoff, so the desktop pet stays visible.
pub(crate) fn open_quick_input_surface<R: Runtime>(
    manager: &impl Manager<R>,
) -> Result<(), String> {
    if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
        if chat_window.is_visible().unwrap_or(false) {
            show_and_focus_webview_window(manager, &chat_window)?;
            chat_window
                .emit(PET_CHAT_FOCUS_COMPOSER_EVENT, ())
                .map_err(|error| error.to_string())?;
            return Ok(());
        }
    }

    open_or_focus_tool_window(manager, ToolWindowKind::QuickInput)
}

pub(crate) fn open_or_focus_tool_window<R: Runtime>(
    manager: &impl Manager<R>,
    kind: ToolWindowKind,
) -> Result<(), String> {
    let config = kind.config();
    // 所有工具窗（聊天、控制台、快捷输入）的请求都经过这里：在此记录请求时刻的 WebView 数。
    #[cfg(all(
    target_os = "macos",
    any(feature = "nsh-pet-host", feature = "idle-breathing-experiment")
))]
    crate::platform::trial_host::note_tool_window_request(manager);

    if let Some(window) = manager.get_webview_window(config.label) {
        if let Some(handoff_id) = config.handoff_id.as_deref() {
            // An explicit tray/menu open returns to companion chat. An OS
            // activation only focuses the existing window and does not enter here.
            window
                .emit(
                    PET_CHAT_FOCUS_COMPOSER_EVENT,
                    serde_json::json!({ "requestId": handoff_id, "focus": false }),
                )
                .map_err(|error| error.to_string())?;
            let hidden = !window.is_visible().unwrap_or(false);
            let reason = get_pet_visibility_reason(manager);
            if reason == PetVisibilityReason::Visible
                && register_native_chat_handoff(manager, handoff_id, hidden)
            {
                if crate::commands::chat_event_relay::emit_native_event(
                    manager,
                    PET_CHAT_WINDOW_LABEL,
                    PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
                    ChatHandoffRequestPayload::new(handoff_id),
                )
                .is_ok()
                    && hidden
                {
                    return Ok(());
                }
                if hidden {
                    clear_native_chat_handoff(manager, Some(handoff_id));
                }
            }
        }
        let is_console = matches!(kind, ToolWindowKind::Console);
        if is_console {
            set_main_pet_always_on_top(manager, false);
        }
        if let Err(error) = show_and_focus_webview_window(manager, &window) {
            if is_console {
                set_main_pet_always_on_top(manager, true);
            }
            return Err(error);
        }
        if let Some(section) = config.section {
            window
                .emit(
                    PET_CONSOLE_NAVIGATE_EVENT,
                    ConsoleNavigatePayload { section },
                )
                .map_err(|error| error.to_string())?;
        }
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    if let Some(handoff_id) = config.handoff_id.as_deref() {
        register_native_chat_handoff(manager, handoff_id, false);
    }

    let window = match build_tool_window(manager, &config).build() {
        Ok(window) => window,
        Err(error) => {
            if let Some(handoff_id) = config.handoff_id.as_deref() {
                clear_native_chat_handoff(manager, Some(handoff_id));
            }
            return Err(error.to_string());
        }
    };
    let is_console = matches!(kind, ToolWindowKind::Console);
    if is_console {
        set_main_pet_always_on_top(manager, false);
    }
    if let Err(error) = show_and_focus_webview_window(manager, &window) {
        if is_console {
            set_main_pet_always_on_top(manager, true);
        }
        return Err(error);
    }
    refresh_shell_presence_menu(manager);
    Ok(())
}

fn show_and_focus_webview_window<R: Runtime>(
    manager: &impl Manager<R>,
    window: &tauri::WebviewWindow<R>,
) -> Result<(), String> {
    crate::platform::macos::activate_native_app(manager.app_handle().clone())?;
    if window.is_minimized().unwrap_or(false) {
        window.unminimize().map_err(|error| error.to_string())?;
    }
    window.show().map_err(|error| error.to_string())?;
    if window.label() == PET_CHAT_WINDOW_LABEL {
        update_chat_window_visibility(manager, false);
    }
    window.set_focus().map_err(|error| error.to_string())
}

#[derive(Clone, Serialize)]
struct ConsoleNavigatePayload<'a> {
    section: &'a str,
}

fn tool_window_url(config: &ToolWindowConfig) -> WebviewUrl {
    let mut query = format!("?view={}", config.view);
    if let Some(handoff_id) = config.handoff_id.as_deref() {
        query.push('&');
        query.push_str(PET_CHAT_HANDOFF_ID_QUERY_KEY);
        query.push('=');
        query.push_str(handoff_id);
    }
    if let Some(section) = config.section {
        query.push_str("&section=");
        query.push_str(section);
    }
    WebviewUrl::App(format!("index.html{query}").into())
}

fn create_chat_handoff_id() -> String {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut bytes = [0u8; 24];
    SystemRandom::new()
        .fill(&mut bytes)
        .expect("secure random source for handoff id");
    format!(
        "tray-chat-handoff-{}",
        bytes
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    )
}

#[derive(Clone, Deserialize)]
struct ChatHandoffEventPayload {
    #[serde(rename = "handoffId")]
    handoff_id: String,
    reason: Option<String>,
}

#[derive(Clone, Serialize)]
struct ChatHandoffRequestPayload<'a> {
    #[serde(rename = "handoffId")]
    handoff_id: &'a str,
    #[serde(rename = "sourceWindow")]
    source_window: &'static str,
    #[serde(rename = "targetWindow")]
    target_window: &'static str,
    #[serde(rename = "createdAt")]
    created_at: String,
}

#[derive(Clone, Serialize)]
struct ChatPresenceCommandPayload {
    command: &'static str,
    #[serde(rename = "targetPresence")]
    target_presence: &'static str,
    source: &'static str,
    reason: &'static str,
}

impl<'a> ChatHandoffRequestPayload<'a> {
    fn new(handoff_id: &'a str) -> Self {
        Self {
            handoff_id,
            source_window: MAIN_WINDOW_LABEL,
            target_window: PET_CHAT_WINDOW_LABEL,
            created_at: current_unix_millis_label(),
        }
    }
}

fn current_unix_millis_label() -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();

    format!("unix-ms:{millis}")
}

fn parse_chat_handoff_payload(payload: &str, expected_handoff_id: &str) -> Option<String> {
    let payload: ChatHandoffEventPayload = serde_json::from_str(payload).ok()?;
    (payload.handoff_id == expected_handoff_id).then_some(payload.reason.unwrap_or_default())
}

fn clear_native_chat_handoff<R: Runtime>(
    manager: &impl Manager<R>,
    expected_id: Option<&str>,
) -> Option<NativeChatHandoff> {
    let state = manager.state::<PetVisibilityState>();
    let mut current = state
        .native_chat_handoff
        .lock()
        .expect("native chat handoff lock should not be poisoned");
    if expected_id.is_some_and(|expected| {
        current.as_ref().map(|handoff| handoff.id.as_str()) != Some(expected)
    }) {
        return None;
    }
    let mut handoff = current.take()?;
    drop(current);
    for listener in handoff.listeners.drain(..) {
        manager.app_handle().unlisten(listener);
    }
    crate::commands::chat_event_relay::cancel_native_handoff(&handoff.id);
    Some(handoff)
}

fn register_native_chat_handoff<R: Runtime>(
    manager: &impl Manager<R>,
    handoff_id: &str,
    reveal_retained_window: bool,
) -> bool {
    clear_native_chat_handoff(manager, None);
    if let Err(error) = crate::commands::chat_event_relay::register_native_handoff(handoff_id) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-chat-handoff-register",
            "warn",
            &error,
        );
        return false;
    }
    let handle = manager.app_handle();
    let ready_handle = handle.clone();
    let ready_handoff_id = handoff_id.to_owned();
    let ready_id = handle.listen_any(PET_CHAT_COMPANION_STAGE_READY_EVENT, move |event| {
        if !crate::commands::chat_event_relay::is_authenticated_payload(
            event.payload(),
            PET_CHAT_COMPANION_STAGE_READY_EVENT,
            MAIN_WINDOW_LABEL,
        ) || parse_chat_handoff_payload(event.payload(), &ready_handoff_id).is_none()
        {
            return;
        }

        schedule_native_chat_handoff_completion(&ready_handle, ready_handoff_id.clone(), true);
    });

    let listeners = [
        PET_CHAT_COMPANION_STAGE_FAILED_EVENT,
        PET_CHAT_COMPANION_STAGE_CLOSING_EVENT,
    ]
    .into_iter()
    .map(|event_name| {
        let handle = handle.clone();
        let handoff_id = handoff_id.to_owned();
        manager.app_handle().listen_any(event_name, move |event| {
            if crate::commands::chat_event_relay::is_authenticated_payload(
                event.payload(),
                event_name,
                MAIN_WINDOW_LABEL,
            ) && parse_chat_handoff_payload(event.payload(), &handoff_id).is_some()
            {
                schedule_native_chat_handoff_completion(&handle, handoff_id.clone(), false);
            }
        })
    });

    *manager
        .state::<PetVisibilityState>()
        .native_chat_handoff
        .lock()
        .expect("native chat handoff lock should not be poisoned") = Some(NativeChatHandoff {
        id: handoff_id.to_owned(),
        listeners: std::iter::once(ready_id).chain(listeners).collect(),
        reveal_retained_window,
    });
    let handle = handle.clone();
    let handoff_id = handoff_id.to_owned();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(CHAT_HANDOFF_READY_TIMEOUT).await;
        schedule_native_chat_handoff_completion(&handle, handoff_id, false);
    });
    true
}

fn schedule_native_chat_handoff_completion<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    handoff_id: String,
    stage_ready: bool,
) {
    let app = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        let Some(handoff) = clear_native_chat_handoff(&app, Some(&handoff_id)) else {
            return;
        };
        if stage_ready
            && get_pet_visibility_reason(&app) == PetVisibilityReason::Visible
            && (handoff.reveal_retained_window || is_pet_chat_window_open(&app))
        {
            if nsh_pet_host_requested(&app) {
                #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
                let hide_result = crate::platform::nsh_pet_surface::hide(&app);
                #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
                let hide_result: Result<(), String> = Ok(());
                match hide_result {
                    Ok(()) => mark_main_pet_hidden_by_chat_handoff(&app),
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-hide",
                        "warn",
                        &format!("{handoff_id}:{error}"),
                    ),
                }
            } else if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let hide_result = match release_pet_overlay_input(&app) {
                    Ok(()) => window.hide(),
                    Err(error) => {
                        crate::commands::diagnostics::append_native_diagnostic_event(
                            "system-presence-chat-handoff-input-release",
                            "error",
                            &error,
                        );
                        Ok(())
                    }
                };
                match hide_result {
                    Ok(()) => {
                        mark_main_pet_hidden_by_chat_handoff(&app);
                        sync_native_dcomp_surface_with_pet_visibility(false);
                    }
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-hide",
                        "warn",
                        &format!("{handoff_id}:{error}"),
                    ),
                }
            }
        }
        if handoff.reveal_retained_window {
            if let Some(window) = app.get_webview_window(PET_CHAT_WINDOW_LABEL) {
                if let Err(error) = show_and_focus_webview_window(&app, &window) {
                    restore_desktop_from_chat(&app);
                    crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-reveal",
                        "warn",
                        &error,
                    );
                }
            }
        }
    });
}

fn refresh_shell_presence_menu<R: Runtime>(manager: &impl Manager<R>) {
    if let Err(error) = crate::platform::tray::refresh_system_presence_tray_menu(manager) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-menu-refresh",
            "warn",
            &error.to_string(),
        );
    }
}

fn visibility_reason_label(reason: PetVisibilityReason) -> &'static str {
    match reason {
        PetVisibilityReason::Visible => "visible",
        PetVisibilityReason::HiddenByUser => "hidden-by-user",
        PetVisibilityReason::HiddenByChatHandoff => "hidden-by-chat-handoff",
    }
}

fn record_user_visibility_action(action: &str, reason: PetVisibilityReason) {
    let reason_label = visibility_reason_label(reason);

    crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
        "system-presence-visibility",
        "info",
        "user visibility action",
        Some(reason_label),
        Some(json!({
            "action": action,
            "reason": reason_label,
        })),
    );
}

fn build_tool_window<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    // Tauri 默认启用的原生 drag-drop handler 会接管 WebView 的整段拖放会话（其回调无条件返回
    // true，wry 因此不再回退到 WKWebView / WebView2 的原生处理），页内 HTML5 拖放只剩下
    // dragstart 而收不到 drop，模型池排序等交互在桌面壳里失效。前端不消费 tauri://drag-*
    // 事件，外部文件拖入改由 `src/shell/external-file-drop-guard.ts` 兜底；主窗口的同一事实
    // 写在 `tauri.conf.json` 的 `dragDropEnabled: false`，两处必须同时保持。
    let builder = WebviewWindowBuilder::new(manager, config.label, tool_window_url(config))
        .title(config.title)
        .inner_size(config.default_width as f64, config.default_height as f64)
        .min_inner_size(config.min_width as f64, config.min_height as f64)
        .center()
        .resizable(config.resizable)
        .decorations(config.decorations)
        .transparent(config.transparent)
        .shadow(config.shadow)
        .always_on_top(config.always_on_top)
        .skip_taskbar(config.skip_taskbar)
        .focused(config.focus)
        .disable_drag_drop_handler();

    let builder = if config.label == PET_CHAT_WINDOW_LABEL {
        builder.background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
    } else {
        builder
    };

    // Windows custom chrome keeps the native resize, maximize and Snap paths.
    // The compact launch size must not cap a maximized/snapped tool window;
    // the frontend window helpers likewise set no maximum size constraint.
    let builder = if uses_tool_window_max_size(config) {
        builder.max_inner_size(config.max_width as f64, config.max_height as f64)
    } else {
        builder
    };

    let builder = apply_platform_tool_window_style(builder, config);
    // 隔离实例的 WebView 数据按 identifier 分库（见 `profile::webview_data_store_identifier`）。
    match crate::profile::isolated_webview_data_store(&manager.config().identifier) {
        Some(store) => builder.data_store_identifier(store),
        None => builder,
    }
}

/// `create: false` 的配置窗口由壳层在这里建立：窗口属性仍以 `tauri.conf.json` 为事实来源，
/// 但未打包时 WebView 数据按可执行文件名存放，非默认 identifier 的实例需要按 identifier
/// 分库，这个运行时值写不进配置。必须在其余 setup 逻辑之前调用，后续逻辑按标签取窗口。
pub(crate) fn create_deferred_windows<R: Runtime, M: Manager<R>>(manager: &M) -> tauri::Result<()> {
    let config = manager.config();
    let store = crate::profile::isolated_webview_data_store(&config.identifier);
    let deferred: Vec<tauri::utils::config::WindowConfig> = config
        .app
        .windows
        .iter()
        .filter(|window| !window.create)
        .cloned()
        .collect();
    for window in &deferred {
        if window.label == MAIN_WINDOW_LABEL && nsh_pet_host_requested(manager) {
            continue;
        }
        let builder = match store {
            Some(store) => {
                WebviewWindowBuilder::from_config(manager, window)?.data_store_identifier(store)
            }
            None => WebviewWindowBuilder::from_config(manager, window)?,
        };
        let builder = prepare_deferred_main_window(manager, window, builder);
        #[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
        let builder = if window.label == MAIN_WINDOW_LABEL {
            configure_idle_breathing_experiment(manager, builder)
        } else {
            builder
        };
        builder.build()?;
    }
    Ok(())
}

const IDLE_BREATHING_EXPERIMENT_IDENTIFIER: &str = "com.qzq.zpet.idle-breathing-experiment";

#[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
fn configure_idle_breathing_experiment<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    if !is_idle_breathing_experiment_identifier(&manager.config().identifier) {
        return builder;
    }
    let Ok(mode) = std::env::var("ZPET_IDLE_BREATHING_MODE") else {
        return builder;
    };
    if !matches!(mode.as_str(), "raf" | "raf30" | "waapi" | "frozen") {
        return builder;
    }
    let sample_ms = std::env::var("ZPET_IDLE_BREATHING_SAMPLE_MS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|ms| (1_000..=300_000).contains(ms));
    manager
        .app_handle()
        .listen("idle-breathing-experiment-sample", |event| {
            println!("ZPET_IDLE_BREATHING {}", event.payload());
            let _ = std::io::Write::flush(&mut std::io::stdout());
        });
    let target_fps = std::env::var("ZPET_IDLE_BREATHING_FPS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|fps| matches!(fps, 30 | 60))
        .or_else(|| (mode == "raf30").then_some(30));
    let settings = json!({ "mode": mode, "sampleMs": sample_ms, "targetFps": target_fps });
    builder.initialization_script(format!(
        "window.__zpetIdleBreathingExperiment = {settings};"
    ))
}

fn is_idle_breathing_experiment_identifier(identifier: &str) -> bool {
    identifier == IDLE_BREATHING_EXPERIMENT_IDENTIFIER
        || identifier == ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER
}

#[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
pub(crate) fn spawn_idle_breathing_host_control<R: Runtime>(app: &tauri::AppHandle<R>) {
    use std::io::BufRead;

    if !is_idle_breathing_experiment_identifier(&app.config().identifier)
        || std::env::var("ZPET_IDLE_BREATHING_HOST_CONTROL").as_deref() != Ok("1")
        || std::env::var_os("ZPET_IDLE_BREATHING_SAMPLE_MS").is_some()
    {
        return;
    }

    let app = app.clone();
    let worker = std::thread::Builder::new()
        .name("idle-breathing-host-control".into())
        .spawn(move || {
            for line in std::io::stdin().lock().lines() {
                let line = match line {
                    Ok(line) => line,
                    Err(error) => {
                        eprintln!("Idle breathing host control stdin failed: {error}");
                        break;
                    }
                };
                let action = match line.as_str() {
                    "hide" => ShellPresenceAction::HidePet,
                    "show" => ShellPresenceAction::ShowPet,
                    _ => {
                        eprintln!("Idle breathing host control expected hide or show");
                        continue;
                    }
                };
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    if let Err(error) = dispatch_shell_presence_action(&handle, action) {
                        eprintln!("Idle breathing host control action failed: {error}");
                    }
                }) {
                    eprintln!("Idle breathing host control dispatch failed: {error}");
                    break;
                }
            }
        });
    if let Err(error) = worker {
        eprintln!("Idle breathing host control thread failed: {error}");
    }
}

fn uses_tool_window_max_size(config: &ToolWindowConfig) -> bool {
    !cfg!(target_os = "windows") || !config.resizable
}

#[cfg(target_os = "macos")]
fn apply_platform_tool_window_style<'a, R: Runtime, M: Manager<R>>(
    mut builder: WebviewWindowBuilder<'a, R, M>,
    config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    builder = builder
        .hidden_title(config.hidden_title)
        .traffic_light_position(tauri::LogicalPosition::new(
            config.traffic_light_x,
            config.traffic_light_y,
        ));

    if config.title_bar_overlay {
        builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay);
    }

    builder
}

#[cfg(not(target_os = "macos"))]
fn apply_platform_tool_window_style<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
    _config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::diagnostics::{
        diagnostics_list_recent_buffer_events, lock_diagnostic_tests,
    };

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
    fn chat_visibility_revision_changes_only_on_hide_or_reopen() {
        let mut visibility = ChatWindowVisibility::default();
        assert_eq!(visibility.transition(false), None);
        assert_eq!(visibility.transition(true), Some(1));
        assert_eq!(visibility.transition(true), None);
        assert_eq!(visibility.transition(false), Some(2));
        assert_eq!(visibility.transition(false), None);
        assert_eq!(visibility.transition(true), Some(3));
    }

    #[test]
    fn chat_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::Chat.config();

        assert_eq!(config.label, "pet-chat");
        assert_eq!(config.view, "chat");
        assert!(config
            .handoff_id
            .as_deref()
            .is_some_and(|handoff_id| handoff_id.starts_with("tray-chat-handoff-")));
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Chat");
        assert_eq!(config.default_width, 1040);
        assert_eq!(config.default_height, 640);
        assert_eq!(config.min_width, 760);
        assert_eq!(config.min_height, 560);
        assert_eq!(config.max_width, 1080);
        assert_eq!(config.max_height, 780);
        assert!(config.center);
        assert!(config.resizable);
        assert_eq!(config.decorations, !cfg!(target_os = "windows"));
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.shadow);
        assert!(config.focus);
        assert_eq!(
            uses_tool_window_max_size(&config),
            !cfg!(target_os = "windows")
        );
    }

    #[test]
    fn console_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::Console.config();

        assert_eq!(config.label, "pet-console");
        assert_eq!(config.view, "console");
        assert_eq!(config.handoff_id, None);
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Control Console");
        assert_eq!(config.default_width, 1180);
        assert_eq!(config.default_height, 720);
        assert_eq!(config.min_width, 960);
        assert_eq!(config.min_height, 600);
        assert_eq!(config.max_width, 1280);
        assert_eq!(config.max_height, 860);
        assert!(config.center);
        assert!(config.resizable);
        assert_eq!(config.decorations, !cfg!(target_os = "windows"));
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.shadow);
        assert!(config.focus);
        assert!(!config.always_on_top);
        assert!(!config.skip_taskbar);
        assert_eq!(
            uses_tool_window_max_size(&config),
            !cfg!(target_os = "windows")
        );
    }

    #[test]
    fn console_layer_events_lower_and_restore_the_main_pet() {
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Focused(true),
            ),
            Some(false)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Destroyed,
            ),
            Some(true)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Focused(false),
            ),
            Some(true)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CHAT_WINDOW_LABEL,
                &WindowEvent::Focused(true),
            ),
            None
        );
    }

    #[test]
    fn quick_input_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::QuickInput.config();

        assert_eq!(config.label, "pet-quick-input");
        assert_eq!(config.view, "quick-input");
        assert_eq!(config.handoff_id, None);
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Quick Input");
        assert_eq!(config.default_width, 480);
        assert_eq!(config.default_height, 200);
        assert_eq!(config.min_width, 480);
        assert_eq!(config.min_height, 200);
        assert_eq!(config.max_width, 480);
        assert_eq!(config.max_height, 200);
        assert!(config.center);
        assert!(!config.resizable);
        assert!(!config.decorations);
        assert!(!config.title_bar_overlay);
        assert!(config.transparent);
        assert!(!config.shadow);
        assert!(config.focus);
        assert!(uses_tool_window_max_size(&config));
        assert!(config.always_on_top);
        assert!(config.skip_taskbar);
    }

    #[test]
    fn quick_input_tool_window_url_uses_quick_input_view_query() {
        let config = ToolWindowKind::QuickInput.config();

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=quick-input".into()),
        );
    }

    #[test]
    fn user_visibility_actions_record_low_sensitivity_diagnostics() {
        let _guard = lock_diagnostic_tests();

        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);

        let event = diagnostics_list_recent_buffer_events(Some(1))
            .pop()
            .expect("visibility action should record a diagnostic event");
        let serialized = serde_json::to_string(&event).expect("event should serialize");

        assert_eq!(event.source, "tauri");
        assert_eq!(event.category, "system-presence-visibility");
        assert_eq!(event.severity, "info");
        assert_eq!(event.message, "user visibility action");
        assert_eq!(event.reason.as_deref(), Some("hidden-by-user"));
        assert!(serialized.contains("\"action\":\"hide-pet\""));
        assert!(serialized.contains("\"reason\":\"hidden-by-user\""));
    }

    #[test]
    fn chat_tool_window_url_includes_handoff_id() {
        let mut config = ToolWindowKind::Chat.config();
        config.handoff_id = Some("handoff-test".to_string());

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=chat&handoffId=handoff-test".into()),
        );
    }

    #[test]
    fn console_tool_window_url_uses_console_view_query() {
        let config = ToolWindowKind::Console.config();

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=console".into()),
        );
    }

    #[test]
    fn parses_matching_chat_handoff_payload_reason() {
        assert_eq!(
            parse_chat_handoff_payload(
                r#"{"handoffId":"handoff-1","reason":"stage-closing"}"#,
                "handoff-1",
            ),
            Some("stage-closing".to_string()),
        );
        assert_eq!(
            parse_chat_handoff_payload(
                r#"{"handoffId":"handoff-2","reason":"stage-closing"}"#,
                "handoff-1",
            ),
            None,
        );
    }

    #[test]
    fn presence_snapshot_promotes_chat_handoff_to_active_presence() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                true,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByChatHandoff,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_treats_open_chat_with_hidden_main_as_chat_docked() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::Visible, Some(false), true,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::Visible,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_marks_user_hidden_chat_as_folded() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::HiddenByUser, Some(false), true,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: true,
            },
        );
    }

    #[test]
    fn presence_snapshot_keeps_desktop_active_without_chat() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::HiddenByUser, Some(false), false,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::Desktop,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: false,
                chat_presence_folded: false,
            },
        );
    }
}
