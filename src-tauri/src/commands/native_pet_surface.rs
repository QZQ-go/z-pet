use serde::{Deserialize, Serialize};
use std::time::Instant;

use super::diagnostics;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetSurfaceFrameInput {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) duration_ms: u32,
    pub(crate) rgba_base64: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetSurfaceOpenRequest {
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) frames: Vec<NativePetSurfaceFrameInput>,
    #[serde(default)]
    pub(crate) playback_mode: NativePetSurfacePlaybackMode,
    #[serde(default = "default_alpha_hit_test_threshold")]
    pub(crate) alpha_hit_test_threshold: u8,
}

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum NativePetSurfacePlaybackMode {
    #[default]
    Loop,
    OnceHoldLast,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetDcompSurfaceOpenRequest {
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) front_rgba_base64: String,
    pub(crate) back_rgba_base64: String,
    #[serde(default = "default_flip_duration_ms")]
    pub(crate) flip_duration_ms: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativePetSurfaceSnapshot {
    pub(crate) supported: bool,
    pub(crate) visible: bool,
    pub(crate) frame_count: usize,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) current_frame_index: usize,
    pub(crate) right_click_count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) front_opaque_pixel_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) back_opaque_pixel_count: Option<usize>,
    pub(crate) last_error: Option<String>,
}

pub(crate) fn default_alpha_hit_test_threshold() -> u8 {
    24
}

pub(crate) fn default_flip_duration_ms() -> u32 {
    900
}

#[tauri::command]
pub(crate) fn open_native_pet_surface_spike(
    app_handle: tauri::AppHandle,
    request: NativePetSurfaceOpenRequest,
) -> Result<NativePetSurfaceSnapshot, String> {
    record_native_pet_surface_command("open_native_pet_surface_spike", || {
        crate::platform::native_pet_surface::open_native_pet_surface_spike(app_handle, request)
    })
}

#[tauri::command]
pub(crate) fn close_native_pet_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    record_native_pet_surface_command("close_native_pet_surface_spike", || {
        crate::platform::native_pet_surface::close_native_pet_surface_spike()
    })
}

#[tauri::command]
pub(crate) fn read_native_pet_surface_spike_snapshot() -> Result<NativePetSurfaceSnapshot, String> {
    record_native_pet_surface_command("read_native_pet_surface_spike_snapshot", || {
        crate::platform::native_pet_surface::read_native_pet_surface_spike_snapshot()
    })
}

#[tauri::command]
pub(crate) fn open_native_pet_dcomp_surface_spike(
    app_handle: tauri::AppHandle,
    request: NativePetDcompSurfaceOpenRequest,
) -> Result<NativePetSurfaceSnapshot, String> {
    record_native_pet_surface_command("open_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::open_native_pet_dcomp_surface_spike(
            app_handle, request,
        )
    })
}

#[tauri::command]
pub(crate) fn close_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    record_native_pet_surface_command("close_native_pet_dcomp_surface_spike", || {
        crate::platform::native_pet_dcomp_surface::close_native_pet_dcomp_surface_spike()
    })
}

#[tauri::command]
pub(crate) fn read_native_pet_dcomp_surface_spike_snapshot(
) -> Result<NativePetSurfaceSnapshot, String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_request_defaults_to_loop_playback() {
        let request: NativePetSurfaceOpenRequest = serde_json::from_value(serde_json::json!({
            "x": 10,
            "y": 20,
            "frames": [],
            "alphaHitTestThreshold": 24
        }))
        .expect("request should deserialize");

        assert!(matches!(request.playback_mode, NativePetSurfacePlaybackMode::Loop));
    }

    #[test]
    fn open_request_accepts_once_hold_last_playback() {
        let request: NativePetSurfaceOpenRequest = serde_json::from_value(serde_json::json!({
            "x": 10,
            "y": 20,
            "frames": [],
            "playbackMode": "once-hold-last",
            "alphaHitTestThreshold": 24
        }))
        .expect("request should deserialize");

        assert!(matches!(
            request.playback_mode,
            NativePetSurfacePlaybackMode::OnceHoldLast
        ));
    }
}
