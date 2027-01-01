use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};
use tauri::{Manager, WebviewWindow};

use super::diagnostics;
use super::policy;
use crate::platform::windowing::quick_input::{self, Choice, FirstMeetingRequest};

mod placement;
use placement::WindowState as PetWindowState;
use placement::{MonitorSnapshot, Rect, WindowLayout};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetWindowRestore {
    position: Option<PetWindowPosition>,
    scale_factor: Option<f64>,
}

#[tauri::command]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[derive(Serialize)]
pub(crate) struct CursorPosition {
    x: f64,
    y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    space: Option<&'static str>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PetOverlayPlacement {
    monitor_name: Option<String>,
    monitor_position: PetWindowPosition,
    anchor: PetWindowPosition,
}

#[tauri::command]
pub(crate) fn cursor_position(
    window: WebviewWindow,
    logical: Option<bool>,
) -> Result<CursorPosition, String> {
    policy::require_main_or_tray(&window, "cursor_position")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result: Result<CursorPosition, String> = (|| {
        if logical.unwrap_or(false) && window.label() == "main" {
            #[cfg(target_os = "macos")]
            return read_logical_cursor_position();
        }
        let position = app_handle
            .cursor_position()
            .map_err(|error| error.to_string())?;

        Ok(CursorPosition {
            x: position.x,
            y: position.y,
            space: None,
        })
    })();

    if let Err(error) = &result {
        record_window_command_diagnostic("cursor_position", started_at, error, None);
    }

    result
}

// WebView2 can deadlock if the first quick input window is built in a synchronous IPC handler.
#[tauri::command]
pub(crate) async fn open_pet_quick_input_surface(
    window: WebviewWindow,
    request: Option<FirstMeetingRequest>,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "open_pet_quick_input_surface")?;
    quick_input::open(window.app_handle(), request).await
}

#[tauri::command]
pub(crate) async fn cancel_first_meeting_input(
    window: WebviewWindow,
    request: FirstMeetingRequest,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "cancel_first_meeting_input")?;
    quick_input::cancel(window.app_handle(), request).await
}

#[tauri::command]
pub(crate) async fn read_quick_input_intent(
    window: WebviewWindow,
) -> Result<quick_input::Intent, String> {
    policy::require_window_label(&window, &["pet-quick-input"], "read_quick_input_intent")?;
    Ok(quick_input::read(window.app_handle()).await)
}

#[tauri::command]
pub(crate) async fn close_quick_input_intent(
    window: WebviewWindow,
    revision: u64,
    choice: Option<Choice>,
) -> Result<bool, String> {
    policy::require_window_label(&window, &["pet-quick-input"], "close_quick_input_intent")?;
    quick_input::close(window.app_handle(), revision, choice).await
}

fn require_pet_overlay_command(
    window: &WebviewWindow,
    command: &str,
    session_id: u64,
) -> Result<(), String> {
    policy::require_window_label(window, &["main"], command)?;
    crate::platform::windowing::require_current_overlay_session(window.app_handle(), session_id)
}

#[tauri::command]
pub(crate) fn get_pet_overlay_work_area(
    window: WebviewWindow,
    session_id: u64,
) -> Result<crate::platform::windowing::PetOverlayWorkArea, String> {
    require_pet_overlay_command(&window, "get_pet_overlay_work_area", session_id)?;
    crate::platform::windowing::pet_overlay_work_area(window.app_handle(), session_id)
}

#[tauri::command]
pub(crate) fn sync_pet_overlay_work_area(
    window: WebviewWindow,
    session_id: u64,
    follow_cursor: bool,
) -> Result<crate::platform::windowing::PetOverlayWorkArea, String> {
    require_pet_overlay_command(&window, "sync_pet_overlay_work_area", session_id)?;
    crate::platform::windowing::sync_pet_overlay_work_area(
        window.app_handle(),
        session_id,
        follow_cursor,
    )
}

#[tauri::command]
pub(crate) fn renew_pet_overlay_input_lease(
    window: WebviewWindow,
    session_id: u64,
    interactive: bool,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "renew_pet_overlay_input_lease")?;
    crate::platform::windowing::renew_pet_overlay_input_lease(
        window.app_handle(),
        session_id,
        interactive,
    )
}

#[tauri::command]
pub(crate) fn read_pet_overlay_placement(
    window: WebviewWindow,
    session_id: u64,
) -> Result<Option<PetOverlayPlacement>, String> {
    policy::require_window_label(&window, &["main"], "read_pet_overlay_placement")?;
    crate::platform::windowing::with_current_overlay_session(
        window.app_handle(),
        session_id,
        || Ok(load_pet_overlay_placement(window.app_handle())),
    )
}

impl PetOverlayPlacement {
    pub(crate) fn matches(&self, monitor: &tauri::Monitor) -> bool {
        self.monitor_name.as_ref() == monitor.name()
            && self.monitor_position.x == f64::from(monitor.position().x)
            && self.monitor_position.y == f64::from(monitor.position().y)
    }
}

pub(crate) fn load_pet_overlay_placement<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Option<PetOverlayPlacement> {
    let started = Instant::now();
    let result = crate::profile::app_support::local_data_dir(app)
        .and_then(|root| read_overlay_placement_from(&root));
    match result {
        Ok(placement) => placement,
        Err(error) => {
            record_window_command_diagnostic("read_pet_overlay_placement", started, &error, None);
            None
        }
    }
}

fn read_overlay_placement_from(root: &Path) -> Result<Option<PetOverlayPlacement>, String> {
    let path = root.join(PET_OVERLAY_PLACEMENT_FILE);
    if path.exists() {
        let content = fs::read_to_string(path).map_err(|error| error.to_string())?;
        let placement = serde_json::from_str(&content).map_err(|error| error.to_string())?;
        return sanitize_overlay_placement(placement).map(Some);
    }
    // On first use only, translate the previous small window's subject origin
    // into work-area logical pixels. Never rewrite either file during restore.
    let state = read_pet_window_state_file(&root.join(PET_WINDOW_STATE_FILE))?;
    let (Some(position), Some(saved)) = (state.position, state.placement) else {
        return Ok(None);
    };
    let monitor = saved.monitor;
    let offset = saved.layout.subject_frame_offset;
    sanitize_overlay_placement(PetOverlayPlacement {
        monitor_name: monitor.name,
        monitor_position: PetWindowPosition {
            x: monitor.bounds.x,
            y: monitor.bounds.y,
        },
        anchor: PetWindowPosition {
            x: (position.x - monitor.work_area.x) / monitor.scale_factor + offset.x,
            y: (position.y - monitor.work_area.y) / monitor.scale_factor + offset.y,
        },
    })
    .map(Some)
}

#[tauri::command]
pub(crate) fn write_pet_overlay_placement(
    window: WebviewWindow,
    session_id: u64,
    monitor_name: Option<String>,
    monitor_position: PetWindowPosition,
    anchor: PetWindowPosition,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "write_pet_overlay_placement")?;
    let placement = sanitize_overlay_placement(PetOverlayPlacement {
        monitor_name,
        monitor_position,
        anchor,
    })?;
    crate::platform::windowing::with_current_overlay_session(
        window.app_handle(),
        session_id,
        || {
            let path = pet_overlay_placement_path(&window.app_handle())?;
            let parent = path
                .parent()
                .ok_or_else(|| "Invalid pet overlay placement path".to_string())?;
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            let json =
                serde_json::to_string_pretty(&placement).map_err(|error| error.to_string())?;
            let _guard = PET_OVERLAY_PLACEMENT_WRITE_LOCK
                .lock()
                .map_err(|error| error.to_string())?;
            let temporary_path = path.with_extension("json.tmp");
            fs::write(&temporary_path, json).map_err(|error| error.to_string())?;
            fs::rename(&temporary_path, path).map_err(|error| error.to_string())
        },
    )
}

fn sanitize_overlay_placement(
    mut placement: PetOverlayPlacement,
) -> Result<PetOverlayPlacement, String> {
    let Some(anchor) = sanitize_pet_window_position(placement.anchor) else {
        return Err("Invalid pet overlay anchor".to_string());
    };
    let Some(monitor_position) = sanitize_pet_window_position(placement.monitor_position) else {
        return Err("Invalid pet overlay monitor position".to_string());
    };
    if placement
        .monitor_name
        .as_ref()
        .is_some_and(|name| name.len() > 256)
    {
        return Err("Invalid pet overlay monitor name".to_string());
    }
    placement.anchor = anchor;
    placement.monitor_position = monitor_position;
    Ok(placement)
}

#[cfg(target_os = "macos")]
fn read_logical_cursor_position() -> Result<CursorPosition, String> {
    use core_graphics::{
        event::CGEvent,
        event_source::{CGEventSource, CGEventSourceStateID},
    };

    // Quartz's global top-down point space also underlies Tao's outerPosition.
    // Tao's cursorPosition applies the primary display's scale instead of the
    // pet window's scale, so its physical coordinates cannot be mixed in.
    let source = CGEventSource::new(CGEventSourceStateID::CombinedSessionState)
        .map_err(|_| "Unable to initialize cursor event source".to_owned())?;
    let event = CGEvent::new(source).map_err(|_| "Unable to query cursor location".to_owned())?;
    let point = event.location();
    Ok(CursorPosition {
        x: point.x,
        y: point.y,
        space: Some("logical"),
    })
}

pub(crate) fn pet_overlay_cursor_position<R: tauri::Runtime>(
    app_handle: &tauri::AppHandle<R>,
) -> Result<(f64, f64), String> {
    #[cfg(target_os = "macos")]
    let position = read_logical_cursor_position()?;
    #[cfg(not(target_os = "macos"))]
    let position = {
        let position = app_handle
            .cursor_position()
            .map_err(|error| error.to_string())?;
        CursorPosition {
            x: position.x,
            y: position.y,
            space: None,
        }
    };
    let _ = app_handle;
    Ok((position.x, position.y))
}

pub(crate) fn pet_overlay_monitor_bounds(monitor: &tauri::Monitor) -> (f64, f64, f64, f64) {
    let position = monitor.position();
    let size = monitor.size();
    let bounds = Rect {
        x: position.x as f64,
        y: position.y as f64,
        width: size.width as f64,
        height: size.height as f64,
    };
    #[cfg(target_os = "macos")]
    let bounds = placement::logical_rect(bounds, monitor.scale_factor());
    (bounds.x, bounds.y, bounds.width, bounds.height)
}

pub(crate) fn pet_overlay_logical_work_area(
    position: tauri::PhysicalPosition<i32>,
    size: tauri::PhysicalSize<u32>,
    scale_factor: f64,
) -> (f64, f64, f64, f64) {
    let rect = placement::logical_rect(
        Rect {
            x: position.x as f64,
            y: position.y as f64,
            width: size.width as f64,
            height: size.height as f64,
        },
        scale_factor.max(0.01),
    );
    (rect.x, rect.y, rect.width, rect.height)
}

#[tauri::command]
pub(crate) fn activate_native_app(window: WebviewWindow) -> Result<(), String> {
    policy::require_main_or_tray(&window, "activate_native_app")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result = crate::platform::macos::activate_native_app(app_handle);

    if let Err(error) = &result {
        record_window_command_diagnostic("activate_native_app", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn exit_app(window: WebviewWindow) -> Result<(), String> {
    policy::require_main_or_tray(&window, "exit_app")?;
    let app_handle = window.app_handle().clone();
    app_handle.exit(0);
    Ok(())
}

/// Relaunch the installed bundle after a macOS updater install. Windows NSIS
/// exits and relaunches through the installer itself, so this command is only
/// reached by platforms whose updater install returns to the app.
#[tauri::command]
pub(crate) fn restart_app(window: WebviewWindow) -> Result<(), String> {
    policy::require_command_window(&window, "restart_app")?;
    window.app_handle().request_restart();
    Ok(())
}

#[tauri::command]
pub(crate) fn read_pet_window_state(
    window: WebviewWindow,
    layout: Option<WindowLayout>,
    legacy_position: Option<PetWindowPosition>,
) -> Result<PetWindowRestore, String> {
    policy::require_main_or_tray(&window, "read_pet_window_state")?;
    let app_handle = window.app_handle().clone();
    read_pet_window_state_for_app(&app_handle, layout, legacy_position)
}

fn read_pet_window_state_for_app(
    app_handle: &tauri::AppHandle,
    layout: Option<WindowLayout>,
    legacy_position: Option<PetWindowPosition>,
) -> Result<PetWindowRestore, String> {
    let started_at = Instant::now();
    let result: Result<PetWindowRestore, String> = (|| {
        let path = pet_window_state_path(&app_handle)?;
        let mut state = read_pet_window_state_file(&path)?;
        if state.position.is_none() && state.placement.is_none() {
            state.position = legacy_position.and_then(sanitize_pet_window_position);
        }
        let (monitors, primary_index) = resolve_desktop_monitors(&app_handle)?;
        let resolved = placement::resolve_placement(&state, layout, &monitors, primary_index);
        Ok(PetWindowRestore {
            position: resolved.map(|placement| placement.position),
            scale_factor: resolved.and_then(|placement| placement.scale_factor),
        })
    })();

    if let Err(error) = &result {
        record_window_command_diagnostic("read_pet_window_state", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn write_pet_window_state(
    window: WebviewWindow,
    position: Option<PetWindowPosition>,
    layout: Option<WindowLayout>,
) -> Result<(), String> {
    policy::require_main_or_tray(&window, "write_pet_window_state")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let has_position = position.is_some();
    let result: Result<(), String> = (|| {
        let path = pet_window_state_path(&app_handle)?;
        let (monitors, _) = resolve_desktop_monitors(&app_handle)?;
        let window_scale = app_handle
            .get_webview_window("main")
            .and_then(|window| window.scale_factor().ok())
            .unwrap_or(1.0);
        let state = position
            .and_then(sanitize_pet_window_position)
            .map(|position| {
                // Sample the actual frame after applying a restore. On macOS
                // the requested point may use the target display's DPI while
                // a straddling window still reports its previous display DPI.
                #[cfg(target_os = "macos")]
                let position = app_handle
                    .get_webview_window("main")
                    .and_then(|window| window.outer_position().ok())
                    .map(|point| PetWindowPosition {
                        x: point.x as f64,
                        y: point.y as f64,
                    })
                    .unwrap_or(position);
                #[cfg(target_os = "macos")]
                let state =
                    placement::capture_state_macos(position, layout, &monitors, window_scale);
                #[cfg(not(target_os = "macos"))]
                let state = placement::capture_state(position, layout, &monitors, window_scale);
                state
            })
            .unwrap_or_default();
        write_pet_window_state_file(&path, &state)
    })();

    if let Err(error) = &result {
        record_window_command_diagnostic(
            "write_pet_window_state",
            started_at,
            error,
            Some(serde_json::json!({ "hasPosition": has_position })),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn sync_pet_window_frame(
    window: WebviewWindow,
    position: PetWindowPosition,
    size: PetWindowSize,
) -> Result<(), String> {
    policy::require_main_or_tray(&window, "sync_pet_window_frame")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result = sync_main_window_frame(app_handle, position, size);

    if let Err(error) = &result {
        record_window_command_diagnostic(
            "sync_pet_window_frame",
            started_at,
            error,
            Some(serde_json::json!({
                "width": size.width,
                "height": size.height
            })),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn read_performance_power_mode_override() -> Option<String> {
    match std::env::var("Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE") {
        Ok(value) if value == "low-power" => Some(value),
        _ => None,
    }
}

const PET_WINDOW_STATE_FILE: &str = "pet-window-state.json";
const PET_OVERLAY_PLACEMENT_FILE: &str = "pet-overlay-placement.json";
static PET_OVERLAY_PLACEMENT_WRITE_LOCK: Mutex<()> = Mutex::new(());
static WINDOW_STATE_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub(crate) struct PetWindowPosition {
    x: f64,
    y: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub(crate) struct PetWindowSize {
    width: f64,
    height: f64,
}

fn pet_window_state_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::profile::app_support::local_data_dir(app_handle)
        .map_err(|error| error.to_string())?
        .join(PET_WINDOW_STATE_FILE))
}

fn pet_overlay_placement_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::profile::app_support::local_data_dir(app_handle)
        .map_err(|error| error.to_string())?
        .join(PET_OVERLAY_PLACEMENT_FILE))
}

fn sanitize_pet_window_position(position: PetWindowPosition) -> Option<PetWindowPosition> {
    if !position.x.is_finite()
        || !position.y.is_finite()
        || position.x.abs() > 100_000.0
        || position.y.abs() > 100_000.0
    {
        return None;
    }

    Some(PetWindowPosition {
        x: position.x.round(),
        y: position.y.round(),
    })
}

fn read_pet_window_state_file(path: &Path) -> Result<PetWindowState, String> {
    if !path.exists() {
        return Ok(PetWindowState::default());
    }

    let content = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let state: PetWindowState =
        serde_json::from_str(&content).map_err(|error| error.to_string())?;
    Ok(placement::sanitize_state(state))
}

fn resolve_desktop_monitors(
    app_handle: &tauri::AppHandle,
) -> Result<(Vec<MonitorSnapshot>, usize), String> {
    let primary = app_handle
        .primary_monitor()
        .map_err(|error| error.to_string())?;
    let monitors = app_handle
        .available_monitors()
        .map_err(|error| error.to_string())?;
    let primary_index = primary
        .as_ref()
        .and_then(|primary| {
            monitors.iter().position(|monitor| {
                monitor.name() == primary.name() && monitor.position() == primary.position()
            })
        })
        .unwrap_or(0);
    let snapshots = monitors
        .into_iter()
        .map(|monitor| {
            let bounds = monitor.position();
            let size = monitor.size();
            let work_area = monitor.work_area();
            MonitorSnapshot {
                name: monitor.name().cloned(),
                bounds: Rect {
                    x: bounds.x as f64,
                    y: bounds.y as f64,
                    width: size.width as f64,
                    height: size.height as f64,
                },
                work_area: Rect {
                    x: work_area.position.x as f64,
                    y: work_area.position.y as f64,
                    width: work_area.size.width as f64,
                    height: work_area.size.height as f64,
                },
                scale_factor: monitor.scale_factor(),
            }
        })
        .collect();
    Ok((snapshots, primary_index))
}

fn write_pet_window_state_file(path: &Path, state: &PetWindowState) -> Result<(), String> {
    let _guard = WINDOW_STATE_WRITE_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid pet window state path".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let json = serde_json::to_string_pretty(&state).map_err(|error| error.to_string())?;
    let temporary_path = path.with_extension("json.tmp");
    fs::write(&temporary_path, json).map_err(|error| error.to_string())?;
    fs::rename(&temporary_path, path).map_err(|error| error.to_string())
}

fn record_window_command_diagnostic(
    command: &str,
    started_at: Instant,
    error: &str,
    payload: Option<serde_json::Value>,
) {
    diagnostics::append_native_command_failure_diagnostic(
        "window-command",
        "window command failed",
        command,
        started_at,
        error,
        classify_window_command_error(error),
        payload,
    );
}

fn classify_window_command_error(error: &str) -> &'static str {
    if error.starts_with("Invalid pet window") || error.contains("Invalid pet window") {
        "invalid-input"
    } else if error.contains("not found") {
        "not-found"
    } else if error.contains("monitor") || error.contains("desktop") {
        "desktop-query"
    } else {
        "native-window"
    }
}

fn sanitize_pet_window_size(size: PetWindowSize) -> Result<PetWindowSize, String> {
    if !size.width.is_finite()
        || !size.height.is_finite()
        || size.width <= 0.0
        || size.height <= 0.0
        || size.width > 100_000.0
        || size.height > 100_000.0
    {
        return Err("Invalid pet window size".to_string());
    }

    Ok(PetWindowSize {
        width: size.width.round().max(1.0),
        height: size.height.round().max(1.0),
    })
}

#[cfg(target_os = "macos")]
fn sync_main_window_frame(
    app_handle: tauri::AppHandle,
    position: PetWindowPosition,
    size: PetWindowSize,
) -> Result<(), String> {
    use core_graphics::display::CGDisplay;
    use objc2_app_kit::NSWindow;
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    let position = sanitize_pet_window_position(position)
        .ok_or_else(|| "Invalid pet window position".to_string())?;
    let size = sanitize_pet_window_size(size)?;
    let window = app_handle
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let ns_window = window.ns_window().map_err(|error| error.to_string())?;
    let ns_window: &NSWindow = unsafe { &*ns_window.cast() };
    let screen_height = CGDisplay::main().pixels_high() as f64;
    let frame = NSRect::new(
        NSPoint::new(position.x, screen_height - position.y - size.height),
        NSSize::new(size.width, size.height),
    );

    ns_window.setFrame_display(frame, true);
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn sync_main_window_frame(
    app_handle: tauri::AppHandle,
    position: PetWindowPosition,
    size: PetWindowSize,
) -> Result<(), String> {
    let position = sanitize_pet_window_position(position)
        .ok_or_else(|| "Invalid pet window position".to_string())?;
    let size = sanitize_pet_window_size(size)?;
    let window = app_handle
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    window
        .set_size(tauri::LogicalSize::new(size.width, size.height))
        .map_err(|error| error.to_string())?;
    window
        .set_position(tauri::LogicalPosition::new(position.x, position.y))
        .map_err(|error| error.to_string())
}

pub(crate) fn restore_main_window_position(app: &mut tauri::App) -> Result<(), String> {
    let state = read_pet_window_state_for_app(&app.handle().clone(), None, None)?;
    let Some(position) = state.position else {
        return Ok(());
    };
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };

    // On macOS, Tauri converts PhysicalPosition using the window's current
    // display scale, which can differ from the saved target display at startup.
    #[cfg(target_os = "macos")]
    if let Some(scale) = state.scale_factor {
        return window
            .set_position(tauri::LogicalPosition::new(
                position.x / scale,
                position.y / scale,
            ))
            .map_err(|error| error.to_string());
    }
    window
        .set_position(tauri::PhysicalPosition::new(
            position.x as i32,
            position.y as i32,
        ))
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);
    fn create_test_root() -> PathBuf {
        let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
        let unique_name = format!(
            "z-pet-test-{}-{}-{}",
            std::process::id(),
            counter,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system time should be after unix epoch")
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique_name);
        fs::create_dir_all(&root).expect("test root should be created");
        root
    }

    #[test]
    fn overlay_prefers_its_own_anchor_and_only_reads_the_small_window_as_a_fallback() {
        let root = create_test_root();
        assert!(read_overlay_placement_from(&root).unwrap().is_none());
        let small = root.join(PET_WINDOW_STATE_FILE);
        let overlay = root.join(PET_OVERLAY_PLACEMENT_FILE);
        let original = r#"{
            "position":{"x":-1400,"y":240},
            "placement":{
                "version":1,
                "monitor":{"name":"Left","bounds":{"x":-2000,"y":0,"width":2000,"height":1600},
                    "workArea":{"x":-2000,"y":40,"width":2000,"height":1560},"scaleFactor":2},
                "relativeAnchor":{"x":0.496,"y":0.738},
                "layout":{"windowSize":{"width":392,"height":512},
                    "subjectFrameOffset":{"x":36,"y":36},"subjectFrameSize":{"width":320,"height":440}}
            }
        }"#;
        fs::write(&small, original).unwrap();
        let mut saved = read_overlay_placement_from(&root).unwrap().unwrap();
        assert_eq!(saved.monitor_name.as_deref(), Some("Left"));
        assert_eq!(saved.monitor_position.x, -2000.0);
        assert_eq!(saved.anchor, PetWindowPosition { x: 336.0, y: 136.0 });
        assert!(!overlay.exists());
        saved.anchor.x = 80.0;
        fs::write(&overlay, serde_json::to_string(&saved).unwrap()).unwrap();
        assert_eq!(
            read_overlay_placement_from(&root).unwrap().unwrap().anchor,
            saved.anchor
        );
        fs::write(&overlay, "broken").unwrap();
        assert!(read_overlay_placement_from(&root).is_err());
        assert_eq!(fs::read_to_string(small).unwrap(), original);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn pet_window_state_round_trips_sanitized_position() {
        let root = create_test_root();
        let path = root.join(PET_WINDOW_STATE_FILE);

        write_pet_window_state_file(
            &path,
            &PetWindowState {
                position: Some(PetWindowPosition { x: 120.6, y: -88.4 }),
                ..Default::default()
            },
        )
        .expect("window state should be written");
        let state = read_pet_window_state_file(&path).expect("window state should be read");

        assert_eq!(
            state.position,
            Some(PetWindowPosition { x: 121.0, y: -88.0 })
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn pet_window_state_ignores_invalid_positions() {
        let root = create_test_root();
        let path = root.join(PET_WINDOW_STATE_FILE);
        fs::write(&path, r#"{"position":{"x":999999,"y":10}}"#)
            .expect("invalid state should be written");

        let state = read_pet_window_state_file(&path).expect("window state should be read");

        assert_eq!(state.position, None);

        let _ = fs::remove_dir_all(root);
    }
}
