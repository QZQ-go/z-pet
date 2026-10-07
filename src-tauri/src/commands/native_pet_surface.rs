use serde::{Deserialize, Serialize};
use std::time::Instant;
use tauri::{Manager, WebviewWindow};

use super::diagnostics;
use super::policy;

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum NativePetDcompFlipMode {
    #[default]
    Static,
    Once,
    Loop,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
// 字段仅由 `#[cfg(target_os = "windows")]` 的 DComp 实现读取；
// 非 Windows 平台的 stub 不读字段，避免 dead_code 噪音。
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) struct NativePetDcompSurfaceOpenRequest {
    #[serde(default)]
    pub(crate) renderer_session_id: String,
    #[serde(default)]
    pub(crate) generation: u64,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: u32,
    pub(crate) height: u32,
    #[serde(default)]
    pub(crate) front_rgba_base64: String,
    #[serde(default)]
    pub(crate) back_rgba_base64: String,
    #[serde(default)]
    pub(crate) content_key: Option<String>,
    #[serde(default = "default_flip_duration_ms")]
    pub(crate) flip_duration_ms: u32,
    #[serde(default)]
    pub(crate) flip_mode: NativePetDcompFlipMode,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetDcompFrameStatistics {
    pub(crate) last_frame_time: i64,
    pub(crate) composition_rate_numerator: u32,
    pub(crate) composition_rate_denominator: u32,
    pub(crate) current_time: i64,
    pub(crate) time_frequency: i64,
    pub(crate) next_estimated_frame_time: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetSurfaceSnapshot {
    pub(crate) supported: bool,
    pub(crate) visible: bool,
    pub(crate) frame_count: usize,
    pub(crate) attached_visual_count: usize,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) current_frame_index: usize,
    pub(crate) right_click_count: u32,
    pub(crate) last_applied_generation: u64,
    pub(crate) timer_tick_count: u64,
    pub(crate) commit_count: u64,
    pub(crate) surface_swap_count: u64,
    pub(crate) engine_recovery_count: u64,
    pub(crate) stale_update_drop_count: u64,
    pub(crate) commit_error_count: u64,
    pub(crate) topmost_enforced: bool,
    pub(crate) topmost_watchdog_reassert_count: u64,
    pub(crate) measurement_elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) last_commit_interval_micros: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) front_opaque_pixel_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) back_opaque_pixel_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) frame_statistics: Option<NativePetDcompFrameStatistics>,
    pub(crate) last_error: Option<String>,
}

pub(crate) fn default_flip_duration_ms() -> u32 {
    680
}

#[tauri::command]
pub(crate) fn open_native_pet_dcomp_surface_spike(
    window: WebviewWindow,
    request: NativePetDcompSurfaceOpenRequest,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "open_native_pet_dcomp_surface_spike")?;
    let app_handle = window.app_handle().clone();
    record_native_pet_surface_command("open_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::open_native_pet_dcomp_surface_spike(
            app_handle, request,
        )
    })
}

#[tauri::command]
pub(crate) fn close_native_pet_dcomp_surface_spike(
    window: WebviewWindow,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "close_native_pet_dcomp_surface_spike")?;
    record_native_pet_surface_command("close_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::close_native_pet_dcomp_surface_spike()
    })
}

#[tauri::command]
pub(crate) fn set_native_pet_dcomp_surface_zorder(
    window: WebviewWindow,
    topmost: bool,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "set_native_pet_dcomp_surface_zorder")?;
    record_native_pet_surface_command("set_native_pet_dcomp_surface_zorder", || {
        crate::platform::native_pet_dcomp_surface::set_native_pet_dcomp_surface_zorder(topmost)
    })
}

#[tauri::command]
pub(crate) fn show_native_pet_dcomp_surface_spike(
    window: WebviewWindow,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "show_native_pet_dcomp_surface_spike")?;
    record_native_pet_surface_command("show_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::show_native_pet_dcomp_surface_spike()
    })
}

#[tauri::command]
pub(crate) fn hide_native_pet_dcomp_surface_spike(
    window: WebviewWindow,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "hide_native_pet_dcomp_surface_spike")?;
    record_native_pet_surface_command("hide_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::hide_native_pet_dcomp_surface_spike()
    })
}

#[tauri::command]
pub(crate) fn inject_native_pet_dcomp_surface_device_loss(
    window: WebviewWindow,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "inject_native_pet_dcomp_surface_device_loss")?;
    record_native_pet_surface_command("inject_native_pet_dcomp_surface_device_loss", || {
        if !cfg!(debug_assertions)
            || std::env::var("ZPET_DCOMP_DEVICE_LOSS_SMOKE").as_deref() != Ok("1")
        {
            return Err(
                "native pet DComp device-loss injection disabled (debug build with ZPET_DCOMP_DEVICE_LOSS_SMOKE=1 required)"
                    .to_string(),
            );
        }
        crate::platform::native_pet_dcomp_surface::inject_native_pet_dcomp_surface_device_loss()
    })
}

#[tauri::command]
pub(crate) fn read_native_pet_dcomp_surface_spike_snapshot(
    window: WebviewWindow,
) -> Result<NativePetSurfaceSnapshot, String> {
    policy::require_main_or_tray(&window, "read_native_pet_dcomp_surface_spike_snapshot")?;
    record_native_pet_surface_command("read_native_pet_dcomp_surface_spike_snapshot", || {
        crate::platform::native_pet_dcomp_surface::read_native_pet_dcomp_surface_spike_snapshot()
    })
}

fn record_native_pet_surface_command<F>(
    command: &'static str,
    run: F,
) -> Result<NativePetSurfaceSnapshot, String>
where
    F: FnOnce() -> Result<NativePetSurfaceSnapshot, String>,
{
    let started_at = Instant::now();
    let result = run();

    if let Err(error) = &result {
        diagnostics::append_native_command_failure_diagnostic(
            "native-pet-surface-spike",
            "native pet surface spike command failed",
            command,
            started_at,
            error,
            classify_native_pet_surface_error(error),
            None,
        );
    }

    result
}

fn classify_native_pet_surface_error(error: &str) -> &'static str {
    if error.contains("Windows-only") {
        "unsupported-platform"
    } else if error.contains("Invalid native pet surface") {
        "invalid-input"
    } else if error.contains("base64") || error.contains("rgba") {
        "invalid-frame"
    } else if error.contains("thread") || error.contains("channel") {
        "surface-thread"
    } else {
        "native-window"
    }
}
