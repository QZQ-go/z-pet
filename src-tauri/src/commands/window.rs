use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Instant,
};
use tauri::Manager;

use super::diagnostics;

#[tauri::command]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[derive(Serialize)]
pub(crate) struct CursorPosition {
    x: f64,
    y: f64,
}

#[tauri::command]
pub(crate) fn cursor_position(app_handle: tauri::AppHandle) -> Result<CursorPosition, String> {
    let started_at = Instant::now();
    let result: Result<CursorPosition, String> = (|| {
        let position = app_handle
            .cursor_position()
            .map_err(|error| error.to_string())?;

        Ok(CursorPosition {
            x: position.x,
            y: position.y,
        })
    })();

    if let Err(error) = &result {
        record_window_command_diagnostic("cursor_position", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn activate_native_app(app_handle: tauri::AppHandle) -> Result<(), String> {
    let started_at = Instant::now();
    let result = crate::platform::macos::activate_native_app(app_handle);

    if let Err(error) = &result {
        record_window_command_diagnostic("activate_native_app", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn exit_app(app_handle: tauri::AppHandle) {
    app_handle.exit(0);
}

#[tauri::command]
pub(crate) fn read_pet_window_state(
    app_handle: tauri::AppHandle,
) -> Result<PetWindowState, String> {
    let started_at = Instant::now();
    let result: Result<PetWindowState, String> = (|| {
        let path = pet_window_state_path(&app_handle)?;
        let state = read_pet_window_state_file(&path)?;
        sanitize_pet_window_state_for_current_desktop(&app_handle, state)
    })();

    if let Err(error) = &result {
        record_window_command_diagnostic("read_pet_window_state", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn write_pet_window_state(
    app_handle: tauri::AppHandle,
    position: Option<PetWindowPosition>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let has_position = position.is_some();
    let result: Result<(), String> = (|| {
        let path = pet_window_state_path(&app_handle)?;
        write_pet_window_state_file(&path, position)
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
    app_handle: tauri::AppHandle,
    position: PetWindowPosition,
    size: PetWindowSize,
) -> Result<(), String> {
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

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetWindowState {
    #[serde(default)]
    position: Option<PetWindowPosition>,
}

#[derive(Clone, Copy, Debug)]
struct DesktopRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Clone, Copy, Debug)]
struct WindowSize {
    width: f64,
    height: f64,
}

fn pet_window_state_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(PET_WINDOW_STATE_FILE))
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
    let mut state: PetWindowState =
        serde_json::from_str(&content).map_err(|error| error.to_string())?;
    state.position = state.position.and_then(sanitize_pet_window_position);

    Ok(state)
}

fn is_pet_window_position_visible(
    position: PetWindowPosition,
    window_size: WindowSize,
    desktop_areas: &[DesktopRect],
) -> bool {
    if window_size.width <= 0.0 || window_size.height <= 0.0 || desktop_areas.is_empty() {
        return true;
    }

    let window_left = position.x;
    let window_top = position.y;
    let window_right = position.x + window_size.width;
    let window_bottom = position.y + window_size.height;

    desktop_areas.iter().any(|area| {
        let area_left = area.x;
        let area_top = area.y;
        let area_right = area.x + area.width;
        let area_bottom = area.y + area.height;

        window_left >= area_left
            && window_top >= area_top
            && window_right <= area_right
            && window_bottom <= area_bottom
    })
}

fn resolve_main_window_size(app_handle: &tauri::AppHandle) -> WindowSize {
    app_handle
        .get_webview_window("main")
        .and_then(|window| window.outer_size().ok())
        .map(|size| WindowSize {
            width: size.width as f64,
            height: size.height as f64,
        })
        .unwrap_or(WindowSize {
            width: 360.0,
            height: 480.0,
        })
}

fn resolve_desktop_work_areas(app_handle: &tauri::AppHandle) -> Result<Vec<DesktopRect>, String> {
    Ok(app_handle
        .available_monitors()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|monitor| {
            let work_area = monitor.work_area();
            DesktopRect {
                x: work_area.position.x as f64,
                y: work_area.position.y as f64,
                width: work_area.size.width as f64,
                height: work_area.size.height as f64,
            }
        })
        .collect())
}

fn sanitize_pet_window_state_for_current_desktop(
    app_handle: &tauri::AppHandle,
    mut state: PetWindowState,
) -> Result<PetWindowState, String> {
    let Some(position) = state.position else {
        return Ok(state);
    };
    let window_size = resolve_main_window_size(app_handle);
    let desktop_areas = resolve_desktop_work_areas(app_handle)?;

    if !is_pet_window_position_visible(position, window_size, &desktop_areas) {
        state.position = None;
    }

    Ok(state)
}

fn write_pet_window_state_file(
    path: &Path,
    position: Option<PetWindowPosition>,
) -> Result<(), String> {
    let state = PetWindowState {
        position: position.and_then(sanitize_pet_window_position),
    };
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid pet window state path".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let json = serde_json::to_string_pretty(&state).map_err(|error| error.to_string())?;
    fs::write(path, json).map_err(|error| error.to_string())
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
    let state = read_pet_window_state(app.handle().clone())?;
    let Some(position) = state.position else {
        return Ok(());
    };
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };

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
    fn pet_window_state_round_trips_sanitized_position() {
        let root = create_test_root();
        let path = root.join(PET_WINDOW_STATE_FILE);

        write_pet_window_state_file(&path, Some(PetWindowPosition { x: 120.6, y: -88.4 }))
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

    #[test]
    fn pet_window_position_requires_full_fit_with_current_desktop() {
        let desktop_areas = [DesktopRect {
            x: 0.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        }];
        let window_size = WindowSize {
            width: 464.0,
            height: 584.0,
        };

        assert!(is_pet_window_position_visible(
            PetWindowPosition { x: 488.0, y: 158.0 },
            window_size,
            &desktop_areas,
        ));
        assert!(!is_pet_window_position_visible(
            PetWindowPosition {
                x: 1184.0,
                y: 256.0
            },
            window_size,
            &desktop_areas,
        ));
        assert!(!is_pet_window_position_visible(
            PetWindowPosition {
                x: 1184.0,
                y: 2566.0
            },
            window_size,
            &desktop_areas,
        ));
    }

    #[test]
    fn pet_window_position_accepts_secondary_display_work_areas() {
        let desktop_areas = [
            DesktopRect {
                x: 0.0,
                y: 0.0,
                width: 1440.0,
                height: 900.0,
            },
            DesktopRect {
                x: -1920.0,
                y: 0.0,
                width: 1920.0,
                height: 1040.0,
            },
        ];
        let window_size = WindowSize {
            width: 464.0,
            height: 584.0,
        };

        assert!(is_pet_window_position_visible(
            PetWindowPosition {
                x: -1720.0,
                y: 96.0
            },
            window_size,
            &desktop_areas,
        ));
        assert!(!is_pet_window_position_visible(
            PetWindowPosition {
                x: -2100.0,
                y: 96.0
            },
            window_size,
            &desktop_areas,
        ));
    }
}
