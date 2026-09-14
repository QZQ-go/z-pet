#[cfg(target_os = "windows")]
use crate::commands::native_pet_surface::{NativePetDcompFlipMode, NativePetDcompFrameStatistics};
use crate::commands::native_pet_surface::{
    NativePetDcompSurfaceOpenRequest, NativePetSurfaceSnapshot,
};

#[cfg(not(target_os = "windows"))]
pub(crate) fn open_native_pet_dcomp_surface_spike(
    _app_handle: tauri::AppHandle,
    _request: NativePetDcompSurfaceOpenRequest,
) -> Result<NativePetSurfaceSnapshot, String> {
    Err(
        "Windows-only native pet DirectComposition surface spike is not supported on this platform"
            .to_string(),
    )
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn close_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn set_native_pet_dcomp_surface_zorder(
    _topmost: bool,
) -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn show_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn hide_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn inject_native_pet_dcomp_surface_device_loss(
) -> Result<NativePetSurfaceSnapshot, String> {
    Err(
        "Windows-only native pet DirectComposition surface spike is not supported on this platform"
            .to_string(),
    )
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn read_native_pet_dcomp_surface_spike_snapshot(
) -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn is_native_pet_dcomp_surface_open() -> bool {
    false
}

#[cfg(not(target_os = "windows"))]
fn unsupported_snapshot() -> NativePetSurfaceSnapshot {
    NativePetSurfaceSnapshot {
        supported: false,
        visible: false,
        frame_count: 0,
        attached_visual_count: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        current_frame_index: 0,
        right_click_count: 0,
        last_applied_generation: 0,
        timer_tick_count: 0,
        commit_count: 0,
        surface_swap_count: 0,
        engine_recovery_count: 0,
        stale_update_drop_count: 0,
        commit_error_count: 0,
        topmost_enforced: false,
        topmost_watchdog_reassert_count: 0,
        measurement_elapsed_ms: 0,
        last_commit_interval_micros: None,
        front_opaque_pixel_count: None,
        back_opaque_pixel_count: None,
        frame_statistics: None,
        last_error: None,
    }
}

#[cfg(target_os = "windows")]
mod windows_surface {
    use super::*;
    use base64::{engine::general_purpose, Engine as _};
    use std::{
        collections::HashMap,
        ffi::c_void,
        ptr::null_mut,
        sync::{mpsc, Arc, Mutex, OnceLock},
        thread,
        time::{Duration, Instant},
    };
    use tauri::{Emitter, Manager};
    use windows::{
        core::{Interface, Result as WindowsResult, PCWSTR},
        Win32::{
            Foundation::{
                CloseHandle, GetLastError, HANDLE, HINSTANCE, HMODULE, HWND, LPARAM, LRESULT,
                POINT, RECT, WAIT_FAILED, WAIT_OBJECT_0, WPARAM,
            },
            Graphics::{
                Direct2D::{
                    Common::{
                        D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT, D2D_RECT_F,
                        D2D_SIZE_U,
                    },
                    D2D1CreateFactory, ID2D1Bitmap1, ID2D1Device, ID2D1DeviceContext,
                    ID2D1Factory1, D2D1_BITMAP_OPTIONS_NONE, D2D1_BITMAP_PROPERTIES1,
                    D2D1_FACTORY_OPTIONS, D2D1_FACTORY_TYPE_SINGLE_THREADED,
                    D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC,
                },
                Direct3D::{
                    D3D_DRIVER_TYPE_HARDWARE, D3D_FEATURE_LEVEL, D3D_FEATURE_LEVEL_10_0,
                    D3D_FEATURE_LEVEL_11_0,
                },
                Direct3D11::{
                    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    D3D11_SDK_VERSION,
                },
                DirectComposition::{
                    DCompositionCreateDevice2, IDCompositionDesktopDevice, IDCompositionDevice2,
                    IDCompositionSurface, IDCompositionTarget, IDCompositionVisual,
                    IDCompositionVisual2, IDCompositionVisual3,
                    DCOMPOSITION_BACKFACE_VISIBILITY_HIDDEN, DCOMPOSITION_FRAME_STATISTICS,
                },
                Dxgi::Common::{DXGI_ALPHA_MODE_PREMULTIPLIED, DXGI_FORMAT_B8G8R8A8_UNORM},
                Dxgi::IDXGIDevice,
            },
            System::{
                Com::{CoInitializeEx, COINIT_APARTMENTTHREADED},
                LibraryLoader::GetModuleHandleW,
                Threading::{
                    CancelWaitableTimer, CreateWaitableTimerExW, GetCurrentThreadId,
                    SetWaitableTimer, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, INFINITE,
                    TIMER_ALL_ACCESS,
                },
            },
            UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture},
            UI::WindowsAndMessaging::GetCursorPos,
            UI::WindowsAndMessaging::GetMessagePos,
            UI::WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW,
                GetWindowLongPtrW, GetWindowRect, IsWindowVisible, LoadCursorW,
                MsgWaitForMultipleObjectsEx, PeekMessageW, PostThreadMessageW, RegisterClassW,
                SetWindowLongPtrW, SetWindowPos, SetWindowTextW, ShowWindow, TranslateMessage,
                CREATESTRUCTW, CS_HREDRAW, CS_VREDRAW, GWLP_USERDATA, HTCLIENT, HTTRANSPARENT,
                HWND_NOTOPMOST, HWND_TOPMOST, IDC_ARROW, MSG, MWMO_INPUTAVAILABLE, PM_NOREMOVE,
                PM_REMOVE, QS_ALLINPUT, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
                SW_HIDE, SW_SHOWNOACTIVATE, WINDOWPOS, WINDOW_EX_STYLE, WM_APP, WM_CANCELMODE,
                WM_CAPTURECHANGED, WM_CREATE, WM_DESTROY, WM_DPICHANGED, WM_LBUTTONDOWN,
                WM_LBUTTONUP, WM_MOUSEMOVE, WM_NCCREATE, WM_NCDESTROY, WM_NCHITTEST, WM_QUIT,
                WM_RBUTTONUP, WM_WINDOWPOSCHANGING, WNDCLASSW, WS_EX_NOREDIRECTIONBITMAP,
                WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
            },
        },
    };
    use windows_numerics::Matrix4x4;

    const CLASS_NAME: &str = "ZPetNativePetDcompSurfaceSpike";
    const WAKE_MESSAGE: u32 = WM_APP + 43;
    const TARGET_FRAME_INTERVAL: Duration = Duration::from_nanos(16_666_667);
    const TOPMOST_WATCHDOG_TICK_INTERVAL: u64 = 30;
    const BREATHING_PERIOD: Duration = Duration::from_millis(3200);
    const BREATHING_AMPLITUDE_PX: f32 = 10.0;
    const DCOMP_ATTACHED_VISUAL_COUNT: usize = 1;
    const MAX_DIMENSION: u32 = 2048;
    const DRAG_THRESHOLD_PX: i32 = 4;
    const ALPHA_HIT_TEST_THRESHOLD: u8 = 12;
    const RIGHT_CLICK_DIAGNOSTIC_CATEGORY: &str = "native-pet-dcomp-surface-right-click";
    const MAIN_THREAD_DIAGNOSTIC_CATEGORY: &str = "native-pet-dcomp-main-thread";
    const MAX_FRAME_BYTES: usize = 2048 * 2048 * 4;
    const SURFACE_CONTENT_CACHE_LIMIT: usize = 8;
    const SURFACE_CONTENT_KEY_MAX_LEN: usize = 256;
    // WebView 依赖该子串识别“native 内容缓存被淘汰，需要携带完整像素重试”。
    const SURFACE_CONTENT_CACHE_MISS_MESSAGE: &str = "native pet DComp surface content cache miss";

    #[derive(Clone)]
    struct CachedSurfaceContent {
        width: u32,
        height: u32,
        front_bgra_premultiplied: Vec<u8>,
        back_bgra_premultiplied: Vec<u8>,
        front_opaque_pixel_count: usize,
        back_opaque_pixel_count: usize,
        last_used: u64,
    }

    #[derive(Default)]
    struct SurfaceContentCache {
        entries: HashMap<String, CachedSurfaceContent>,
        tick: u64,
    }

    static SURFACE_CONTENT_CACHE: OnceLock<Mutex<SurfaceContentCache>> = OnceLock::new();

    fn surface_content_cache() -> &'static Mutex<SurfaceContentCache> {
        SURFACE_CONTENT_CACHE.get_or_init(|| Mutex::new(SurfaceContentCache::default()))
    }

    fn lookup_cached_surface_content(key: &str) -> Option<CachedSurfaceContent> {
        let mut cache = surface_content_cache().lock().ok()?;
        cache.tick = cache.tick.saturating_add(1);
        let tick = cache.tick;
        let entry = cache.entries.get_mut(key)?;
        entry.last_used = tick;
        Some(entry.clone())
    }

    fn store_cached_surface_content(key: String, config: &SurfaceConfig) {
        let Ok(mut cache) = surface_content_cache().lock() else {
            return;
        };
        cache.tick = cache.tick.saturating_add(1);
        let tick = cache.tick;
        if !cache.entries.contains_key(&key) && cache.entries.len() >= SURFACE_CONTENT_CACHE_LIMIT {
            let oldest = cache
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.last_used)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                cache.entries.remove(&oldest);
            }
        }
        cache.entries.insert(
            key,
            CachedSurfaceContent {
                width: config.width,
                height: config.height,
                front_bgra_premultiplied: config.front_bgra_premultiplied.clone(),
                back_bgra_premultiplied: config.back_bgra_premultiplied.clone(),
                front_opaque_pixel_count: config.front_opaque_pixel_count,
                back_opaque_pixel_count: config.back_opaque_pixel_count,
                last_used: tick,
            },
        );
    }

    struct SurfaceController {
        sender: mpsc::Sender<SurfaceCommand>,
        thread_id: u32,
        app_handle: Arc<tauri::AppHandle>,
    }

    enum SurfaceCommand {
        Open(
            SurfaceConfig,
            mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>,
        ),
        Close(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        Show(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        Hide(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        SetZOrder(bool, mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        InjectDeviceLoss(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        Snapshot(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
    }

    #[derive(Clone)]
    struct SurfaceConfig {
        renderer_session_id: String,
        generation: u64,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
        front_bgra_premultiplied: Vec<u8>,
        back_bgra_premultiplied: Vec<u8>,
        front_opaque_pixel_count: usize,
        back_opaque_pixel_count: usize,
        flip_duration_ms: u32,
        flip_mode: NativePetDcompFlipMode,
    }

    #[derive(Default)]
    struct DcompDragState {
        dragging: bool,
        // 按下时刻光标相对窗口原点的抓取偏移（屏幕坐标系）。
        grab_offset_x: i32,
        grab_offset_y: i32,
        // 按下时刻的光标屏幕坐标，仅用于点击/拖动阈值判定。
        anchor_x: i32,
        anchor_y: i32,
        moved: bool,
        window_anchor_x: i32,
        window_anchor_y: i32,
    }

    #[derive(Default)]
    struct HostDragAnchor {
        generation: u64,
        position: Option<(i32, i32)>,
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum DcompContentSide {
        Source,
        Target,
    }

    #[derive(Clone, Copy, Debug)]
    struct DcompPresentation {
        content_side: DcompContentSide,
        angle_degrees: f32,
        completed: bool,
    }

    struct DcompWindowData {
        width: u32,
        height: u32,
        flip_duration_ms: u32,
        flip_mode: NativePetDcompFlipMode,
        active_content_side: DcompContentSide,
        started_at: Instant,
        breathing_started_at: Instant,
        measurement_started_at: Instant,
        last_commit_at: Option<Instant>,
        last_commit_interval_micros: Option<u64>,
        timer_tick_count: u64,
        commit_count: u64,
        surface_swap_count: u64,
        engine_recovery_count: u64,
        stale_update_drop_count: u64,
        commit_error_count: u64,
        topmost_watchdog_reassert_count: u64,
        pending_commit_failure: bool,
        last_applied_generation: u64,
        right_click_count: u32,
        left_click_count: u32,
        drag: DcompDragState,
        front_opaque_pixel_count: usize,
        back_opaque_pixel_count: usize,
        last_error: Option<String>,
        app_handle: Arc<tauri::AppHandle>,
        host_drag_anchor: Arc<Mutex<HostDragAnchor>>,
        config: SurfaceConfig,
        engine: Option<DcompEngine>,
    }

    struct DcompEngine {
        _desktop_device: IDCompositionDesktopDevice,
        _target: IDCompositionTarget,
        _root: IDCompositionVisual2,
        source_surface: IDCompositionSurface,
        target_surface: IDCompositionSurface,
        dcomp_device: IDCompositionDevice2,
        visual: IDCompositionVisual3,
    }

    static CONTROLLER: OnceLock<Mutex<Option<SurfaceController>>> = OnceLock::new();
    static TOPMOST_ENFORCED: std::sync::atomic::AtomicBool =
        std::sync::atomic::AtomicBool::new(true);

    pub(crate) fn is_native_pet_dcomp_surface_open() -> bool {
        CONTROLLER
            .get()
            .and_then(|mutex| mutex.lock().ok())
            .is_some_and(|guard| guard.is_some())
    }

    pub(crate) fn open_native_pet_dcomp_surface_spike(
        app_handle: tauri::AppHandle,
        request: NativePetDcompSurfaceOpenRequest,
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let config = resolve_surface_config(request)?;
        let controller = ensure_controller(Some(app_handle))?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Open(config, reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn set_native_pet_dcomp_surface_zorder(
        topmost: bool,
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::SetZOrder(topmost, reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn show_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String>
    {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Show(reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn hide_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String>
    {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Hide(reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn inject_native_pet_dcomp_surface_device_loss(
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::InjectDeviceLoss(reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn close_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String>
    {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Close(reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    pub(crate) fn read_native_pet_dcomp_surface_spike_snapshot(
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let controller = ensure_controller(None)?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Snapshot(reply_tx))
            .map_err(|error| format!("native pet DComp surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread did not reply: {error}"))?
    }

    fn ensure_controller(
        app_handle: Option<tauri::AppHandle>,
    ) -> Result<SurfaceController, String> {
        let mutex = CONTROLLER.get_or_init(|| Mutex::new(None));
        let mut guard = mutex
            .lock()
            .map_err(|_| "native pet DComp surface controller lock poisoned".to_string())?;

        if let Some(controller) = guard.as_ref() {
            return Ok(controller.clone());
        }

        let app_handle = app_handle
            .ok_or_else(|| "native pet DComp surface controller has not been opened".to_string())?;
        let app_handle = Arc::new(app_handle);
        let thread_app_handle = Arc::clone(&app_handle);
        let (command_tx, command_rx) = mpsc::channel::<SurfaceCommand>();
        let (thread_id_tx, thread_id_rx) = mpsc::channel::<u32>();
        thread::Builder::new()
            .name("z-pet-native-dcomp-surface-spike".to_string())
            .spawn(move || run_surface_thread(command_rx, thread_id_tx, thread_app_handle))
            .map_err(|error| format!("native pet DComp surface thread spawn failed: {error}"))?;

        let thread_id = thread_id_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread id unavailable: {error}"))?;
        let controller = SurfaceController {
            sender: command_tx,
            thread_id,
            app_handle,
        };
        *guard = Some(controller.clone());
        Ok(controller)
    }

    fn sanitize_open_request(
        request: NativePetDcompSurfaceOpenRequest,
    ) -> Result<SurfaceConfig, String> {
        if request.width == 0
            || request.height == 0
            || request.width > MAX_DIMENSION
            || request.height > MAX_DIMENSION
        {
            return Err("Invalid native pet DComp surface dimensions".to_string());
        }

        let expected_len = request.width as usize * request.height as usize * 4;
        if expected_len > MAX_FRAME_BYTES {
            return Err("Invalid native pet DComp surface frame is too large".to_string());
        }

        let front = decode_rgba_frame(&request.front_rgba_base64, expected_len, "front")?;
        let back = decode_rgba_frame(&request.back_rgba_base64, expected_len, "back")?;
        let front_opaque_pixel_count = count_opaque_pixels(&front);
        let back_opaque_pixel_count = count_opaque_pixels(&back);

        let renderer_session_id = sanitize_renderer_session_id(request.renderer_session_id)?;

        Ok(SurfaceConfig {
            renderer_session_id,
            generation: request.generation,
            x: request.x.clamp(-100_000, 100_000),
            y: request.y.clamp(-100_000, 100_000),
            width: request.width,
            height: request.height,
            front_bgra_premultiplied: rgba_to_premultiplied_bgra(&front),
            back_bgra_premultiplied: rgba_to_premultiplied_bgra(&back),
            front_opaque_pixel_count,
            back_opaque_pixel_count,
            flip_duration_ms: sanitize_flip_duration_ms(request.flip_duration_ms),
            flip_mode: request.flip_mode,
        })
    }

    fn sanitize_renderer_session_id(session_id: String) -> Result<String, String> {
        if session_id.is_empty() {
            return Ok("legacy".to_string());
        }
        if session_id.len() <= 128 {
            return Ok(session_id);
        }
        Err("Invalid native pet DComp renderer session id".to_string())
    }

    // 翻牌内容缓存：相同素材对的像素面在一次会话内反复使用（idle↔working、
    // 反馈往返等），但旧实现每次 projection 都把约 6MB 的 base64 像素重新过
    // IPC、重新解码并重建 D3D 纹理，点击到翻牌可见延迟达到数百毫秒。带
    // contentKey 且像素载荷为空的请求改为复用已解码内容；缓存被淘汰时返回
    // 固定 miss 文案，由 WebView 侧携带完整像素重试。
    fn resolve_surface_config(
        request: NativePetDcompSurfaceOpenRequest,
    ) -> Result<SurfaceConfig, String> {
        let content_key = request
            .content_key
            .clone()
            .filter(|key| !key.is_empty() && key.len() <= SURFACE_CONTENT_KEY_MAX_LEN);
        let wants_cached_content =
            request.front_rgba_base64.is_empty() && request.back_rgba_base64.is_empty();

        if wants_cached_content {
            let key = content_key
                .ok_or_else(|| "Missing native pet DComp surface content key".to_string())?;
            let cached = lookup_cached_surface_content(&key)
                .filter(|cached| cached.width == request.width && cached.height == request.height)
                .ok_or_else(|| SURFACE_CONTENT_CACHE_MISS_MESSAGE.to_string())?;
            return Ok(SurfaceConfig {
                renderer_session_id: sanitize_renderer_session_id(request.renderer_session_id)?,
                generation: request.generation,
                x: request.x.clamp(-100_000, 100_000),
                y: request.y.clamp(-100_000, 100_000),
                width: cached.width,
                height: cached.height,
                front_bgra_premultiplied: cached.front_bgra_premultiplied,
                back_bgra_premultiplied: cached.back_bgra_premultiplied,
                front_opaque_pixel_count: cached.front_opaque_pixel_count,
                back_opaque_pixel_count: cached.back_opaque_pixel_count,
                flip_duration_ms: sanitize_flip_duration_ms(request.flip_duration_ms),
                flip_mode: request.flip_mode,
            });
        }

        let config = sanitize_open_request(request)?;
        if let Some(key) = content_key {
            store_cached_surface_content(key, &config);
        }
        Ok(config)
    }

    fn sanitize_flip_duration_ms(duration_ms: u32) -> u32 {
        duration_ms.clamp(240, 3000)
    }

    fn decode_rgba_frame(
        encoded: &str,
        expected_len: usize,
        side: &str,
    ) -> Result<Vec<u8>, String> {
        let bytes = general_purpose::STANDARD
            .decode(encoded.as_bytes())
            .map_err(|error| {
                format!("Invalid native pet DComp surface {side} frame base64: {error}")
            })?;
        if bytes.len() != expected_len {
            return Err(format!(
                "Invalid native pet DComp surface {side} rgba frame length"
            ));
        }
        Ok(bytes)
    }

    fn rgba_to_premultiplied_bgra(rgba: &[u8]) -> Vec<u8> {
        let mut bgra = Vec::with_capacity(rgba.len());
        for pixel in rgba.chunks_exact(4) {
            let alpha = pixel[3] as u16;
            let red = ((pixel[0] as u16 * alpha + 127) / 255) as u8;
            let green = ((pixel[1] as u16 * alpha + 127) / 255) as u8;
            let blue = ((pixel[2] as u16 * alpha + 127) / 255) as u8;
            bgra.extend_from_slice(&[blue, green, red, pixel[3]]);
        }
        bgra
    }

    fn count_opaque_pixels(rgba: &[u8]) -> usize {
        rgba.chunks_exact(4).filter(|pixel| pixel[3] > 12).count()
    }

    fn run_surface_thread(
        command_rx: mpsc::Receiver<SurfaceCommand>,
        thread_id_tx: mpsc::Sender<u32>,
        app_handle: Arc<tauri::AppHandle>,
    ) {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut message: MSG = std::mem::zeroed();
            let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
            let frame_timer = CreateWaitableTimerExW(
                None,
                PCWSTR::null(),
                CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                TIMER_ALL_ACCESS.0,
            )
            .or_else(|_| CreateWaitableTimerExW(None, PCWSTR::null(), 0, TIMER_ALL_ACCESS.0));
            let Ok(frame_timer) = frame_timer else {
                let _ = thread_id_tx.send(GetCurrentThreadId());
                return;
            };
            let _ = thread_id_tx.send(GetCurrentThreadId());

            let mut hwnd = HWND(null_mut());
            let mut next_frame_deadline: Option<Instant> = None;
            let mut running = true;
            while running {
                process_pending_commands(&command_rx, &mut hwnd, &app_handle);
                running = drain_surface_messages(&mut message);
                if !running {
                    break;
                }
                process_pending_commands(&command_rx, &mut hwnd, &app_handle);

                if hwnd.0.is_null() {
                    if next_frame_deadline.take().is_some() {
                        let _ = CancelWaitableTimer(frame_timer);
                    }
                } else if next_frame_deadline.is_none() {
                    let deadline = Instant::now() + TARGET_FRAME_INTERVAL;
                    if arm_frame_timer(frame_timer, deadline).is_err() {
                        break;
                    }
                    next_frame_deadline = Some(deadline);
                }

                let wait_handles = if hwnd.0.is_null() {
                    None
                } else {
                    Some(std::slice::from_ref(&frame_timer))
                };
                let wait_result = MsgWaitForMultipleObjectsEx(
                    wait_handles,
                    INFINITE,
                    QS_ALLINPUT,
                    MWMO_INPUTAVAILABLE,
                );
                if wait_result == WAIT_FAILED {
                    break;
                }
                if !hwnd.0.is_null() && wait_result == WAIT_OBJECT_0 {
                    running = drain_surface_messages(&mut message);
                    if !running {
                        break;
                    }
                    process_pending_commands(&command_rx, &mut hwnd, &app_handle);
                    if hwnd.0.is_null() {
                        next_frame_deadline = None;
                        continue;
                    }
                    if let Some(data) = window_data_mut(hwnd) {
                        data.timer_tick_count = data.timer_tick_count.saturating_add(1);
                        // 置顶看门狗：锁定开启时周期性把 DComp 重新排到置顶层
                        // 顶部。宿主在菜单关闭、窗口移动或拖动同步后可能仍保留
                        // WS_EX_TOPMOST，但顺序已排到 DComp 前面，仅检查样式无法
                        // 发现这种状态；重复 SetWindowPos(HWND_TOPMOST) 可自愈。
                        if data.timer_tick_count % TOPMOST_WATCHDOG_TICK_INTERVAL == 0
                            && TOPMOST_ENFORCED.load(std::sync::atomic::Ordering::SeqCst)
                        {
                            data.topmost_watchdog_reassert_count =
                                data.topmost_watchdog_reassert_count.saturating_add(1);
                            let _ = SetWindowPos(
                                hwnd,
                                Some(HWND_TOPMOST),
                                0,
                                0,
                                0,
                                0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    }
                    update_flip_transform(hwnd);
                    let deadline = advance_frame_deadline(
                        next_frame_deadline.unwrap_or_else(Instant::now),
                        Instant::now(),
                    );
                    if arm_frame_timer(frame_timer, deadline).is_err() {
                        break;
                    }
                    next_frame_deadline = Some(deadline);
                }
            }
            let _ = CancelWaitableTimer(frame_timer);
            let _ = CloseHandle(frame_timer);
        }
    }

    unsafe fn drain_surface_messages(message: &mut MSG) -> bool {
        while PeekMessageW(message, None, 0, 0, PM_REMOVE).as_bool() {
            if message.message == WM_QUIT {
                return false;
            }
            if message.message == WAKE_MESSAGE {
                continue;
            }
            let _ = TranslateMessage(message);
            DispatchMessageW(message);
        }
        true
    }

    fn advance_frame_deadline(previous: Instant, now: Instant) -> Instant {
        let mut next = previous + TARGET_FRAME_INTERVAL;
        while next <= now {
            next += TARGET_FRAME_INTERVAL;
        }
        next
    }

    fn is_stale_update(
        candidate_session: &str,
        candidate_generation: u64,
        applied_session: &str,
        applied_generation: u64,
    ) -> bool {
        candidate_session == applied_session && candidate_generation < applied_generation
    }

    unsafe fn arm_frame_timer(timer: HANDLE, deadline: Instant) -> WindowsResult<()> {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let ticks_100ns = (remaining.as_nanos() / 100).clamp(1, i64::MAX as u128) as i64;
        let due_time = -ticks_100ns;
        SetWaitableTimer(timer, &due_time, 0, None, None, false)
    }

    fn process_pending_commands(
        command_rx: &mpsc::Receiver<SurfaceCommand>,
        hwnd: &mut HWND,
        app_handle: &Arc<tauri::AppHandle>,
    ) {
        while let Ok(command) = command_rx.try_recv() {
            match command {
                SurfaceCommand::Open(config, reply) => {
                    let result = open_or_update_surface(hwnd, config, Arc::clone(app_handle))
                        .map(|()| snapshot_for(*hwnd));
                    let _ = reply.send(result);
                }
                SurfaceCommand::Close(reply) => {
                    unsafe {
                        if !hwnd.0.is_null() {
                            let _ = DestroyWindow(*hwnd);
                            *hwnd = HWND(null_mut());
                        }
                    }
                    let _ = reply.send(Ok(empty_snapshot()));
                }
                SurfaceCommand::Show(reply) => {
                    unsafe {
                        if !hwnd.0.is_null() {
                            let _ = ShowWindow(*hwnd, SW_SHOWNOACTIVATE);
                        }
                    }
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
                }
                SurfaceCommand::Hide(reply) => {
                    unsafe {
                        if !hwnd.0.is_null() {
                            let _ = ShowWindow(*hwnd, SW_HIDE);
                        }
                    }
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
                }
                SurfaceCommand::SetZOrder(enforce, reply) => {
                    unsafe {
                        TOPMOST_ENFORCED.store(enforce, std::sync::atomic::Ordering::SeqCst);
                        // 暂停时必须真的降到 HWND_NOTOPMOST：宿主窗口自配置起就在
                        // 置顶层，setAlwaysOnTop(true) 不会在 band 内重排，只降
                        // DComp 才能让宿主（及其右键菜单）盖到桌宠上方。
                        if !hwnd.0.is_null() {
                            let insert_after = if enforce {
                                HWND_TOPMOST
                            } else {
                                HWND_NOTOPMOST
                            };
                            let _ = SetWindowPos(
                                *hwnd,
                                Some(insert_after),
                                0,
                                0,
                                0,
                                0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    }
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
                }
                SurfaceCommand::InjectDeviceLoss(reply) => {
                    let result = unsafe {
                        if hwnd.0.is_null() {
                            Err("native pet DComp surface window is not open".to_string())
                        } else if let Some(data) = window_data_mut(*hwnd) {
                            data.pending_commit_failure = true;
                            Ok(snapshot_for(*hwnd))
                        } else {
                            Err("native pet DComp surface window data missing".to_string())
                        }
                    };
                    let _ = reply.send(result);
                }
                SurfaceCommand::Snapshot(reply) => {
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
                }
            }
        }
    }

    fn open_or_update_surface(
        hwnd: &mut HWND,
        config: SurfaceConfig,
        app_handle: Arc<tauri::AppHandle>,
    ) -> Result<(), String> {
        unsafe {
            if hwnd.0.is_null() {
                register_window_class()?;
                let now = Instant::now();
                let data = Box::new(DcompWindowData {
                    width: config.width,
                    height: config.height,
                    flip_duration_ms: config.flip_duration_ms,
                    flip_mode: config.flip_mode,
                    active_content_side: DcompContentSide::Source,
                    started_at: now,
                    breathing_started_at: now,
                    measurement_started_at: now,
                    last_commit_at: None,
                    last_commit_interval_micros: None,
                    timer_tick_count: 0,
                    commit_count: 0,
                    surface_swap_count: 0,
                    engine_recovery_count: 0,
                    stale_update_drop_count: 0,
                    commit_error_count: 0,
                    topmost_watchdog_reassert_count: 0,
                    last_applied_generation: config.generation,
                    right_click_count: 0,
                    left_click_count: 0,
                    drag: DcompDragState::default(),
                    front_opaque_pixel_count: config.front_opaque_pixel_count,
                    back_opaque_pixel_count: config.back_opaque_pixel_count,
                    last_error: None,
                    pending_commit_failure: false,
                    app_handle,
                    host_drag_anchor: Arc::new(Mutex::new(HostDragAnchor::default())),
                    config: config.clone(),
                    engine: None,
                });
                let data_ptr = Box::into_raw(data);
                *hwnd = CreateWindowExW(
                    WINDOW_EX_STYLE(
                        WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0 | WS_EX_NOREDIRECTIONBITMAP.0,
                    ),
                    PCWSTR(wide_null(CLASS_NAME).as_ptr()),
                    PCWSTR(wide_null("z-pet native DComp pet surface spike").as_ptr()),
                    WS_POPUP,
                    config.x,
                    config.y,
                    config.width as i32,
                    config.height as i32,
                    None,
                    None,
                    Some(instance_handle()),
                    Some(data_ptr.cast::<c_void>()),
                )
                .map_err(|error| {
                    let _ = Box::from_raw(data_ptr);
                    format!(
                        "native pet DComp surface CreateWindowExW failed: {error}; last_error={:?}",
                        GetLastError()
                    )
                })?;

                let engine = match create_dcomp_engine(
                    *hwnd,
                    &config,
                    initial_presentation(config.flip_mode),
                    0.0,
                ) {
                    Ok(engine) => engine,
                    Err(error) => {
                        let message =
                            format!("native pet DComp surface initialization failed: {error}");
                        if let Some(data) = window_data_mut(*hwnd) {
                            data.last_error = Some(message.clone());
                            data.commit_error_count = data.commit_error_count.saturating_add(1);
                        }
                        return Err(message);
                    }
                };
                if let Some(data) = window_data_mut(*hwnd) {
                    data.engine = Some(engine);
                    record_successful_commit(data);
                    data.last_error = None;
                    update_window_title(*hwnd, data);
                }
                let _ = ShowWindow(*hwnd, SW_SHOWNOACTIVATE);
            } else {
                let Some(data) = window_data_mut(*hwnd) else {
                    return Err("native pet DComp surface window data missing".to_string());
                };
                if is_stale_update(
                    &config.renderer_session_id,
                    config.generation,
                    &data.config.renderer_session_id,
                    data.last_applied_generation,
                ) {
                    data.stale_update_drop_count = data.stale_update_drop_count.saturating_add(1);
                    return Ok(());
                }

                if data.engine.is_none() {
                    let engine = create_dcomp_engine(
                        *hwnd,
                        &config,
                        initial_presentation(config.flip_mode),
                        breathing_offset_at(data.breathing_started_at.elapsed()),
                    )
                    .map_err(|error| {
                        let message =
                            format!("native pet DComp surface recovery open failed: {error}");
                        data.commit_error_count = data.commit_error_count.saturating_add(1);
                        data.last_error = Some(message.clone());
                        message
                    })?;
                    data.engine = Some(engine);
                    data.engine_recovery_count = data.engine_recovery_count.saturating_add(1);
                } else if let Err(error) = replace_dcomp_content_in_place(data, &config) {
                    data.last_error = Some(error.clone());
                    data.commit_error_count = data.commit_error_count.saturating_add(1);
                    recover_engine_from_committed_config(*hwnd, data);
                    return Err(error);
                }

                data.width = config.width;
                data.height = config.height;
                data.flip_duration_ms = config.flip_duration_ms;
                data.flip_mode = config.flip_mode;
                data.active_content_side = DcompContentSide::Source;
                data.started_at = Instant::now();
                data.front_opaque_pixel_count = config.front_opaque_pixel_count;
                data.back_opaque_pixel_count = config.back_opaque_pixel_count;
                data.drag = DcompDragState::default();
                data.last_applied_generation = config.generation;
                data.config = config.clone();
                data.surface_swap_count = data.surface_swap_count.saturating_add(1);
                record_successful_commit(data);
                data.last_error = None;
                update_window_title(*hwnd, data);

                SetWindowPos(
                    *hwnd,
                    None,
                    config.x,
                    config.y,
                    config.width as i32,
                    config.height as i32,
                    SWP_NOZORDER,
                )
                .map_err(|error| {
                    let message = format!("native pet DComp surface SetWindowPos failed: {error}");
                    data.last_error = Some(message.clone());
                    message
                })?;
            }

            Ok(())
        }
    }

    unsafe fn replace_dcomp_content_in_place(
        data: &mut DcompWindowData,
        config: &SurfaceConfig,
    ) -> Result<(), String> {
        let breathing_offset = breathing_offset_at(data.breathing_started_at.elapsed());
        let engine = data
            .engine
            .as_mut()
            .ok_or_else(|| "native pet DComp surface engine missing".to_string())?;
        let (source_surface, target_surface) =
            create_dcomp_surface_pair(&engine.dcomp_device, config)?;

        engine
            .visual
            .SetContent(&source_surface)
            .map_err(|error| format!("visual SetContent(update): {error}"))?;
        set_identity_transform(&engine.visual, breathing_offset)
            .map_err(|error| format!("visual reset transform(update): {error}"))?;
        engine
            .dcomp_device
            .Commit()
            .map_err(|error| format!("DComp content swap Commit failed: {error}"))?;

        engine.source_surface = source_surface;
        engine.target_surface = target_surface;
        Ok(())
    }

    fn initial_presentation(flip_mode: NativePetDcompFlipMode) -> DcompPresentation {
        presentation_for_mode(flip_mode, Duration::ZERO, 1)
    }

    fn presentation_for_mode(
        flip_mode: NativePetDcompFlipMode,
        elapsed: Duration,
        flip_duration_ms: u32,
    ) -> DcompPresentation {
        let duration_ms = flip_duration_ms.max(1) as f32;
        let elapsed_ms = elapsed.as_secs_f32() * 1000.0;
        match flip_mode {
            NativePetDcompFlipMode::Static => DcompPresentation {
                content_side: DcompContentSide::Source,
                angle_degrees: 0.0,
                completed: false,
            },
            NativePetDcompFlipMode::Once => {
                let progress = (elapsed_ms / duration_ms).min(1.0);
                once_presentation_for_angle(webview_flip_easing(progress) * 180.0, progress >= 1.0)
            }
            NativePetDcompFlipMode::Loop => {
                let phase = (elapsed_ms % duration_ms) / duration_ms;
                loop_presentation_for_angle(webview_flip_easing(phase) * 360.0)
            }
        }
    }

    fn once_presentation_for_angle(conceptual_angle: f32, completed: bool) -> DcompPresentation {
        if conceptual_angle < 90.0 {
            DcompPresentation {
                content_side: DcompContentSide::Source,
                angle_degrees: conceptual_angle,
                completed,
            }
        } else {
            DcompPresentation {
                content_side: DcompContentSide::Target,
                angle_degrees: conceptual_angle - 180.0,
                completed,
            }
        }
    }

    fn loop_presentation_for_angle(conceptual_angle: f32) -> DcompPresentation {
        if conceptual_angle < 90.0 {
            DcompPresentation {
                content_side: DcompContentSide::Source,
                angle_degrees: conceptual_angle,
                completed: false,
            }
        } else if conceptual_angle < 270.0 {
            DcompPresentation {
                content_side: DcompContentSide::Target,
                angle_degrees: conceptual_angle - 180.0,
                completed: false,
            }
        } else {
            DcompPresentation {
                content_side: DcompContentSide::Source,
                angle_degrees: conceptual_angle - 360.0,
                completed: false,
            }
        }
    }

    fn surface_for_content_side<'a>(
        content_side: DcompContentSide,
        source_surface: &'a IDCompositionSurface,
        target_surface: &'a IDCompositionSurface,
    ) -> &'a IDCompositionSurface {
        match content_side {
            DcompContentSide::Source => source_surface,
            DcompContentSide::Target => target_surface,
        }
    }

    fn content_for_side(config: &SurfaceConfig, content_side: DcompContentSide) -> &[u8] {
        match content_side {
            DcompContentSide::Source => &config.front_bgra_premultiplied,
            DcompContentSide::Target => &config.back_bgra_premultiplied,
        }
    }

    fn opaque_count_for_side(config: &SurfaceConfig, content_side: DcompContentSide) -> usize {
        match content_side {
            DcompContentSide::Source => config.front_opaque_pixel_count,
            DcompContentSide::Target => config.back_opaque_pixel_count,
        }
    }

    unsafe fn set_identity_transform(
        visual: &IDCompositionVisual3,
        offset_y: f32,
    ) -> WindowsResult<()> {
        let identity = Matrix4x4::translation(0.0, 0.0, 0.0);
        visual.SetTransform2(&identity)?;
        visual.SetOffsetY2(offset_y)
    }

    fn breathing_offset_at(elapsed: Duration) -> f32 {
        let phase = elapsed.as_secs_f32() / BREATHING_PERIOD.as_secs_f32();
        (phase * std::f32::consts::TAU).sin() * BREATHING_AMPLITUDE_PX
    }

    fn record_successful_commit(data: &mut DcompWindowData) {
        let now = Instant::now();
        data.last_commit_interval_micros = data.last_commit_at.map(|previous| {
            now.saturating_duration_since(previous)
                .as_micros()
                .min(u64::MAX as u128) as u64
        });
        data.last_commit_at = Some(now);
        data.commit_count = data.commit_count.saturating_add(1);
    }

    unsafe fn register_window_class() -> Result<(), String> {
        static REGISTERED: OnceLock<()> = OnceLock::new();
        if REGISTERED.get().is_some() {
            return Ok(());
        }

        let class_name = wide_null(CLASS_NAME);
        let window_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(native_pet_dcomp_surface_wnd_proc),
            hInstance: instance_handle(),
            hCursor: LoadCursorW(None, IDC_ARROW).ok().unwrap_or_default(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..std::mem::zeroed()
        };

        let atom = RegisterClassW(&window_class);
        if atom == 0 {
            return Err(format!(
                "native pet DComp surface RegisterClassW failed: {:?}",
                GetLastError()
            ));
        }

        let _ = REGISTERED.set(());
        Ok(())
    }

    fn queue_host_drag_anchor(
        app_handle: &Arc<tauri::AppHandle>,
        host_drag_anchor: &Arc<Mutex<HostDragAnchor>>,
        generation: u64,
    ) -> Result<(), String> {
        let main_app_handle = Arc::clone(app_handle);
        let shared_anchor = Arc::clone(host_drag_anchor);
        app_handle
            .run_on_main_thread(move || {
                let position = main_app_handle
                    .get_webview_window("main")
                    .and_then(|window| window.outer_position().ok())
                    .map(|position| (position.x, position.y));
                if let Ok(mut anchor) = shared_anchor.lock() {
                    if anchor.generation == generation {
                        anchor.position = position;
                    }
                }
            })
            .map_err(|error| format!("failed to queue DComp host position query: {error}"))
    }

    fn dispatch_host_window_position(
        app_handle: &Arc<tauri::AppHandle>,
        x: i32,
        y: i32,
    ) -> Result<(), String> {
        let main_app_handle = Arc::clone(app_handle);
        app_handle
            .run_on_main_thread(move || {
                let result = main_app_handle
                    .get_webview_window("main")
                    .ok_or_else(|| "main WebView window is unavailable".to_string())
                    .and_then(|window| {
                        window
                            .set_position(tauri::PhysicalPosition::new(x, y))
                            .map_err(|error| error.to_string())
                    });
                if let Err(error) = result {
                    report_main_thread_error("move-host-window", &error);
                }
            })
            .map_err(|error| format!("failed to queue DComp host move: {error}"))
    }

    fn dispatch_tauri_event(
        app_handle: &Arc<tauri::AppHandle>,
        event: &'static str,
        payload: serde_json::Value,
    ) -> Result<(), String> {
        let main_app_handle = Arc::clone(app_handle);
        app_handle
            .run_on_main_thread(move || {
                if let Err(error) = main_app_handle.emit(event, payload) {
                    let category = if event == "native-pet-dcomp-surface:menu-action" {
                        RIGHT_CLICK_DIAGNOSTIC_CATEGORY
                    } else {
                        MAIN_THREAD_DIAGNOSTIC_CATEGORY
                    };
                    crate::commands::diagnostics::append_native_diagnostic_event(
                        category,
                        "warn",
                        &format!("failed to emit {event}: {error}"),
                    );
                }
            })
            .map_err(|error| format!("failed to queue DComp event {event}: {error}"))
    }

    fn report_main_thread_error(operation: &str, error: &str) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            MAIN_THREAD_DIAGNOSTIC_CATEGORY,
            "warn",
            &format!("DComp {operation} failed: {error}"),
        );
    }

    unsafe extern "system" fn native_pet_dcomp_surface_wnd_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match message {
            WM_NCCREATE => {
                let create_struct = lparam.0 as *const CREATESTRUCTW;
                if !create_struct.is_null() {
                    let data = (*create_struct).lpCreateParams as *mut DcompWindowData;
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, data as isize);
                }
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            WM_CREATE => LRESULT(0),
            WM_WINDOWPOSCHANGING => {
                // 置顶锁：任何不带 SWP_NOZORDER 的 z 序变更都强制回到 TOPMOST，
                // 防止外部 SetWindowPos(HWND_TOP) 之类调用把窗口逐步降级到普通层。
                // resize 编辑等场景可通过 SetZOrder 命令临时暂停锁定。
                if TOPMOST_ENFORCED.load(std::sync::atomic::Ordering::SeqCst) {
                    let window_pos = lparam.0 as *mut WINDOWPOS;
                    if !window_pos.is_null() && ((*window_pos).flags & SWP_NOZORDER).0 == 0 {
                        (*window_pos).hwndInsertAfter = HWND_TOPMOST;
                    }
                }
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            WM_NCHITTEST => {
                if point_hits_opaque_pixel(hwnd, lparam) {
                    LRESULT(HTCLIENT as isize)
                } else {
                    LRESULT(HTTRANSPARENT as isize)
                }
            }
            WM_LBUTTONDOWN => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.drag.dragging = true;
                    // 拖动定位统一用消息时刻的屏幕绝对坐标：排队中的
                    // WM_MOUSEMOVE 若按 client 坐标 + 当前窗口矩形推算，
                    // 会把中间位移重复累加导致越拖越偏。
                    let press_screen = message_pos_screen(GetMessagePos());
                    data.drag.anchor_x = press_screen.0;
                    data.drag.anchor_y = press_screen.1;
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok() {
                        data.drag.window_anchor_x = rect.left;
                        data.drag.window_anchor_y = rect.top;
                        data.drag.grab_offset_x = press_screen.0 - rect.left;
                        data.drag.grab_offset_y = press_screen.1 - rect.top;
                    } else {
                        // 无边框 popup 的 client 原点等价于窗口原点。
                        data.drag.grab_offset_x = low_word_i16(lparam) as i32;
                        data.drag.grab_offset_y = high_word_i16(lparam) as i32;
                    }
                    data.drag.moved = false;
                    let anchor_generation = if let Ok(mut anchor) = data.host_drag_anchor.lock() {
                        anchor.generation = anchor.generation.wrapping_add(1);
                        anchor.position = None;
                        Some(anchor.generation)
                    } else {
                        None
                    };
                    if let Some(generation) = anchor_generation {
                        if let Err(error) = queue_host_drag_anchor(
                            &data.app_handle,
                            &data.host_drag_anchor,
                            generation,
                        ) {
                            data.last_error = Some(error);
                        }
                    }
                    // 点击自愈：无论此前 z 序如何，重新锚定置顶。
                    let _ = SetWindowPos(
                        hwnd,
                        Some(HWND_TOPMOST),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                    let _ = SetCapture(hwnd);
                }
                LRESULT(0)
            }
            WM_MOUSEMOVE => {
                if let Some(data) = window_data_mut(hwnd) {
                    if data.drag.dragging {
                        let cursor_screen = message_pos_screen(GetMessagePos());
                        // 4px 阈值内不移动窗口，保留为一次单击；超过后判定为拖动。
                        if !data.drag.moved
                            && !drag_exceeds_threshold(
                                cursor_screen.0 - data.drag.anchor_x,
                                cursor_screen.1 - data.drag.anchor_y,
                            )
                        {
                            return LRESULT(0);
                        }
                        data.drag.moved = true;
                        // 幂等定位：新原点只依赖光标绝对位置与按下时抓取偏移，
                        // 连续排队的移动事件不会叠加中间窗口位移。
                        let (new_left, new_top) = drag_window_origin(
                            (data.drag.grab_offset_x, data.drag.grab_offset_y),
                            cursor_screen,
                        );
                        let _ = SetWindowPos(
                            hwnd,
                            None,
                            new_left,
                            new_top,
                            0,
                            0,
                            SWP_NOSIZE | SWP_NOZORDER,
                        );
                        if let Some(host_position) = data
                            .host_drag_anchor
                            .lock()
                            .ok()
                            .and_then(|anchor| anchor.position)
                        {
                            let host_x = host_position.0;
                            let host_y = host_position.1;
                            if let Err(error) = dispatch_host_window_position(
                                &data.app_handle,
                                host_x + new_left - data.drag.window_anchor_x,
                                host_y + new_top - data.drag.window_anchor_y,
                            ) {
                                data.last_error = Some(error);
                            }
                        }
                    }
                }
                LRESULT(0)
            }
            WM_CAPTURECHANGED | WM_CANCELMODE => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.drag = DcompDragState::default();
                }
                LRESULT(0)
            }
            WM_LBUTTONUP => {
                if let Some(data) = window_data_mut(hwnd) {
                    if data.drag.dragging {
                        data.drag.dragging = false;
                        if !data.drag.moved {
                            data.left_click_count = data.left_click_count.saturating_add(1);
                            update_window_title(hwnd, data);
                            // 单击转发给 WebView 运行时（表情/交互等由既有
                            // 逻辑响应），与右键菜单同一事件通道。
                            let mut cursor = POINT::default();
                            if GetCursorPos(&mut cursor).is_ok() {
                                if let Err(error) = dispatch_tauri_event(
                                    &data.app_handle,
                                    "native-pet-dcomp-surface:left-click",
                                    serde_json::json!({ "x": cursor.x, "y": cursor.y }),
                                ) {
                                    data.last_error = Some(error);
                                }
                            }
                        }
                    }
                }
                let _ = ReleaseCapture();
                LRESULT(0)
            }
            WM_RBUTTONUP => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.right_click_count = data.right_click_count.saturating_add(1);
                    update_window_title(hwnd, data);
                    let mut cursor = POINT::default();
                    if GetCursorPos(&mut cursor).is_ok() {
                        if let Err(error) = dispatch_tauri_event(
                            &data.app_handle,
                            "native-pet-dcomp-surface:right-click",
                            serde_json::json!({ "x": cursor.x, "y": cursor.y }),
                        ) {
                            data.last_error = Some(error);
                        }
                    }
                }
                LRESULT(0)
            }
            WM_DPICHANGED => {
                // DPI 变化（跨显示器拖动 / 系统缩放调整）时采用系统建议矩形，
                // 保持视觉尺寸连续；表面像素与窗口 1:1，重光栅化留给正式后端。
                let suggested = lparam.0 as *const RECT;
                if !suggested.is_null() {
                    let rect = *suggested;
                    let _ = SetWindowPos(
                        hwnd,
                        None,
                        rect.left,
                        rect.top,
                        rect.right - rect.left,
                        rect.bottom - rect.top,
                        SWP_NOZORDER,
                    );
                }
                LRESULT(0)
            }
            WM_DESTROY => LRESULT(0),
            WM_NCDESTROY => {
                let data_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut DcompWindowData;
                if !data_ptr.is_null() {
                    let _ = Box::from_raw(data_ptr);
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                }
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            _ => DefWindowProcW(hwnd, message, wparam, lparam),
        }
    }

    unsafe fn create_dcomp_engine(
        hwnd: HWND,
        config: &SurfaceConfig,
        presentation: DcompPresentation,
        breathing_offset: f32,
    ) -> Result<DcompEngine, String> {
        let mut d3d_device: Option<ID3D11Device> = None;
        let feature_levels: [D3D_FEATURE_LEVEL; 2] =
            [D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_0];
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE(null_mut()),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            Some(&feature_levels),
            D3D11_SDK_VERSION,
            Some(&mut d3d_device),
            None,
            None,
        )
        .map_err(|error| format!("D3D11CreateDevice: {error}"))?;
        let d3d_device =
            d3d_device.ok_or_else(|| "D3D11CreateDevice returned no device".to_string())?;
        let dxgi_device: IDXGIDevice = d3d_device
            .cast()
            .map_err(|error| format!("ID3D11Device -> IDXGIDevice: {error}"))?;
        let d2d_device = create_d2d_device(&dxgi_device)
            .map_err(|error| format!("create_d2d_device: {error}"))?;
        let desktop_device: IDCompositionDesktopDevice = DCompositionCreateDevice2(&d2d_device)
            .map_err(|error| {
                format!("DCompositionCreateDevice2(IDCompositionDesktopDevice): {error}")
            })?;
        let dcomp_device: IDCompositionDevice2 = desktop_device.cast().map_err(|error| {
            format!("IDCompositionDesktopDevice -> IDCompositionDevice2: {error}")
        })?;
        let target: IDCompositionTarget = desktop_device
            .CreateTargetForHwnd(hwnd, true)
            .map_err(|error| format!("CreateTargetForHwnd: {error}"))?;
        let root = dcomp_device
            .CreateVisual()
            .map_err(|error| format!("CreateVisual(root): {error}"))?;
        let visual_base = dcomp_device
            .CreateVisual()
            .map_err(|error| format!("CreateVisual(pet): {error}"))?;
        let visual: IDCompositionVisual3 = visual_base
            .cast()
            .map_err(|error| format!("pet visual -> IDCompositionVisual3: {error}"))?;

        let (source_surface, target_surface) = create_dcomp_surface_pair(&dcomp_device, config)?;
        let initial_surface =
            surface_for_content_side(presentation.content_side, &source_surface, &target_surface);
        visual
            .SetContent(initial_surface)
            .map_err(|error| format!("pet SetContent: {error}"))?;
        visual
            .SetBackFaceVisibility(DCOMPOSITION_BACKFACE_VISIBILITY_HIDDEN)
            .map_err(|error| format!("pet SetBackFaceVisibility: {error}"))?;
        let center_x = config.width as f32 / 2.0;
        let center_y = config.height as f32 / 2.0;
        let depth = flip_perspective_depth(config.width, config.height);
        let matrix = flip_matrix(center_x, center_y, presentation.angle_degrees, depth);
        visual
            .SetTransform2(&matrix)
            .map_err(|error| format!("pet SetTransform2: {error}"))?;
        visual
            .SetOffsetY2(breathing_offset)
            .map_err(|error| format!("pet SetOffsetY2: {error}"))?;
        let visual_child: IDCompositionVisual = visual
            .cast()
            .map_err(|error| format!("pet visual3 -> visual: {error}"))?;
        root.AddVisual(&visual_child, false, None)
            .map_err(|error| format!("root AddVisual(pet): {error}"))?;
        target
            .SetRoot(&root)
            .map_err(|error| format!("target SetRoot: {error}"))?;
        dcomp_device
            .Commit()
            .map_err(|error| format!("initial Commit: {error}"))?;

        Ok(DcompEngine {
            _desktop_device: desktop_device,
            _target: target,
            _root: root,
            source_surface,
            target_surface,
            dcomp_device,
            visual,
        })
    }

    unsafe fn create_dcomp_surface_pair(
        dcomp_device: &IDCompositionDevice2,
        config: &SurfaceConfig,
    ) -> Result<(IDCompositionSurface, IDCompositionSurface), String> {
        let front_surface = dcomp_device
            .CreateSurface(
                config.width,
                config.height,
                DXGI_FORMAT_B8G8R8A8_UNORM,
                DXGI_ALPHA_MODE_PREMULTIPLIED,
            )
            .map_err(|error| format!("CreateSurface(front): {error}"))?;
        let back_surface = dcomp_device
            .CreateSurface(
                config.width,
                config.height,
                DXGI_FORMAT_B8G8R8A8_UNORM,
                DXGI_ALPHA_MODE_PREMULTIPLIED,
            )
            .map_err(|error| format!("CreateSurface(back): {error}"))?;
        draw_surface_bitmap(
            &front_surface,
            config.width,
            config.height,
            &config.front_bgra_premultiplied,
        )
        .map_err(|error| format!("draw_surface_bitmap(front): {error}"))?;
        draw_surface_bitmap(
            &back_surface,
            config.width,
            config.height,
            &config.back_bgra_premultiplied,
        )
        .map_err(|error| format!("draw_surface_bitmap(back): {error}"))?;
        Ok((front_surface, back_surface))
    }

    unsafe fn create_d2d_device(dxgi_device: &IDXGIDevice) -> WindowsResult<ID2D1Device> {
        let factory_options = D2D1_FACTORY_OPTIONS::default();
        let factory: ID2D1Factory1 =
            D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, Some(&factory_options))?;
        factory.CreateDevice(dxgi_device)
    }

    unsafe fn draw_surface_bitmap(
        surface: &IDCompositionSurface,
        width: u32,
        height: u32,
        bgra_premultiplied: &[u8],
    ) -> Result<(), String> {
        let update_rect = RECT {
            left: 0,
            top: 0,
            right: width as i32,
            bottom: height as i32,
        };
        let mut update_offset = POINT::default();
        let context = surface
            .BeginDraw::<ID2D1DeviceContext>(Some(&update_rect), &mut update_offset)
            .map_err(|error| format!("BeginDraw(ID2D1DeviceContext): {error}"))?;

        // DComp BeginDraw 返回的 context 已处于打开的 D2D 批次中：不能再对它调用
        // BeginDraw/EndDraw（EndDraw 返回 D2DERR_WRONG_STATE 0x88990001），
        // 绘制命令由 IDCompositionSurface::EndDraw 统一提交。
        if solid_smoke_requested() {
            context.Clear(Some(&D2D1_COLOR_F {
                r: 0.85,
                g: 0.16,
                b: 0.16,
                a: 1.0,
            }));
        } else {
            let source = create_d2d_source_bitmap(&context, width, height, bgra_premultiplied)
                .map_err(|error| format!("CreateBitmap(source): {error}"))?;
            let clear = D2D1_COLOR_F {
                r: 0.0,
                g: 0.0,
                b: 0.0,
                a: 0.0,
            };
            let destination = D2D_RECT_F {
                left: update_offset.x as f32,
                top: update_offset.y as f32,
                right: update_offset.x as f32 + width as f32,
                bottom: update_offset.y as f32 + height as f32,
            };

            context.Clear(Some(&clear));
            context.DrawBitmap(
                &source,
                Some(&destination),
                1.0,
                D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC,
                None,
                None,
            );
        }
        surface
            .EndDraw()
            .map_err(|error| format!("DComp surface EndDraw: {error}"))?;
        Ok(())
    }

    fn solid_smoke_requested() -> bool {
        // dev-only 可见性 smoke：ZPET_DCOMP_SOLID_SMOKE=1 时跳过 bitmap 上传，
        // 直接整面不透明纯色，用于把“批次提交问题”和“位图上传问题”拆开验证。
        std::env::var("ZPET_DCOMP_SOLID_SMOKE").as_deref() == Ok("1")
    }

    unsafe fn create_d2d_source_bitmap(
        context: &ID2D1DeviceContext,
        width: u32,
        height: u32,
        bgra_premultiplied: &[u8],
    ) -> WindowsResult<ID2D1Bitmap1> {
        let source_properties = D2D1_BITMAP_PROPERTIES1 {
            pixelFormat: D2D1_PIXEL_FORMAT {
                format: DXGI_FORMAT_B8G8R8A8_UNORM,
                alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
            },
            dpiX: 96.0,
            dpiY: 96.0,
            bitmapOptions: D2D1_BITMAP_OPTIONS_NONE,
            colorContext: std::mem::ManuallyDrop::new(None),
        };
        context.CreateBitmap(
            D2D_SIZE_U { width, height },
            Some(bgra_premultiplied.as_ptr().cast::<c_void>()),
            width * 4,
            &source_properties,
        )
    }

    unsafe fn update_flip_transform(hwnd: HWND) {
        let Some(data) = window_data_mut(hwnd) else {
            return;
        };
        let elapsed = data.started_at.elapsed();
        let presentation = presentation_for_mode(data.flip_mode, elapsed, data.flip_duration_ms);
        let breathing_offset = breathing_offset_at(data.breathing_started_at.elapsed());
        let content_changed = presentation.content_side != data.active_content_side;
        if let Err(error) = commit_presentation(data, presentation, breathing_offset) {
            data.commit_error_count = data.commit_error_count.saturating_add(1);
            data.last_error = Some(error);
            recover_engine_from_committed_config(hwnd, data);
            return;
        }

        if content_changed {
            apply_committed_content_side(data, presentation.content_side);
            data.surface_swap_count = data.surface_swap_count.saturating_add(1);
            update_window_title(hwnd, data);
        }
        record_successful_commit(data);
        data.last_error = None;

        if matches!(data.flip_mode, NativePetDcompFlipMode::Once) && presentation.completed {
            finalize_once_flip(data);
            update_window_title(hwnd, data);
        }
    }

    fn take_commit_failure_injection(pending: &mut bool) -> bool {
        std::mem::take(pending)
    }

    unsafe fn commit_presentation(
        data: &mut DcompWindowData,
        presentation: DcompPresentation,
        breathing_offset: f32,
    ) -> Result<(), String> {
        let inject_commit_failure = take_commit_failure_injection(&mut data.pending_commit_failure);
        let Some(engine) = data.engine.as_mut() else {
            return Err("DComp presentation engine missing".to_string());
        };
        if presentation.content_side != data.active_content_side {
            let surface = surface_for_content_side(
                presentation.content_side,
                &engine.source_surface,
                &engine.target_surface,
            );
            engine
                .visual
                .SetContent(surface)
                .map_err(|error| format!("DComp visual SetContent failed: {error}"))?;
        }
        let center_x = data.width as f32 / 2.0;
        let center_y = data.height as f32 / 2.0;
        let depth = flip_perspective_depth(data.width, data.height);
        let matrix = flip_matrix(center_x, center_y, presentation.angle_degrees, depth);
        engine
            .visual
            .SetTransform2(&matrix)
            .map_err(|error| format!("DComp visual transform failed: {error}"))?;
        engine
            .visual
            .SetOffsetY2(breathing_offset)
            .map_err(|error| format!("DComp visual breathing offset failed: {error}"))?;
        engine
            .dcomp_device
            .Commit()
            .map_err(|error| format!("DComp presentation Commit failed: {error}"))?;
        if inject_commit_failure {
            return Err(
                "DComp presentation Commit failed: injected device loss (dev smoke)".to_string(),
            );
        }
        Ok(())
    }

    fn apply_committed_content_side(data: &mut DcompWindowData, content_side: DcompContentSide) {
        data.active_content_side = content_side;
        data.front_opaque_pixel_count = opaque_count_for_side(&data.config, content_side);
    }

    fn finalize_once_flip(data: &mut DcompWindowData) {
        if let Some(engine) = data.engine.as_mut() {
            engine.source_surface = engine.target_surface.clone();
        }
        let mut config = data.config.clone();
        config.front_bgra_premultiplied = config.back_bgra_premultiplied.clone();
        config.front_opaque_pixel_count = config.back_opaque_pixel_count;
        config.flip_mode = NativePetDcompFlipMode::Static;
        data.flip_mode = NativePetDcompFlipMode::Static;
        data.active_content_side = DcompContentSide::Source;
        data.started_at = Instant::now();
        data.front_opaque_pixel_count = config.front_opaque_pixel_count;
        data.config = config;
    }

    unsafe fn recover_engine_from_committed_config(hwnd: HWND, data: &mut DcompWindowData) {
        let config = data.config.clone();
        let presentation = presentation_for_mode(
            data.flip_mode,
            data.started_at.elapsed(),
            data.flip_duration_ms,
        );
        let breathing_offset = breathing_offset_at(data.breathing_started_at.elapsed());
        data.engine = None;
        match create_dcomp_engine(hwnd, &config, presentation, breathing_offset) {
            Ok(engine) => {
                let content_changed = presentation.content_side != data.active_content_side;
                data.engine = Some(engine);
                data.engine_recovery_count = data.engine_recovery_count.saturating_add(1);
                if content_changed {
                    apply_committed_content_side(data, presentation.content_side);
                    data.surface_swap_count = data.surface_swap_count.saturating_add(1);
                }
                record_successful_commit(data);
                data.last_error = None;
                if matches!(data.flip_mode, NativePetDcompFlipMode::Once) && presentation.completed
                {
                    finalize_once_flip(data);
                }
                update_window_title(hwnd, data);
            }
            Err(error) => {
                data.commit_error_count = data.commit_error_count.saturating_add(1);
                data.last_error = Some(format!("DComp engine recovery failed: {error}"));
            }
        }
    }

    unsafe fn point_hits_opaque_pixel(hwnd: HWND, lparam: LPARAM) -> bool {
        let Some(data) = window_data_mut(hwnd) else {
            return false;
        };
        let mut rect = RECT::default();
        if !GetWindowRect(hwnd, &mut rect).is_ok() {
            return true;
        }
        let x = low_word_i16(lparam) as i32 - rect.left;
        let y = hit_test_raster_y(
            high_word_i16(lparam) as i32 - rect.top,
            breathing_offset_at(data.breathing_started_at.elapsed()),
        );
        // 透视翻转过程仍使用近似像素坐标，但内容侧与最后一次成功
        // DComp Commit 保持一致，90°换图后立即使用目标图透明度。
        bgra_alpha_at(
            content_for_side(&data.config, data.active_content_side),
            data.width,
            data.height,
            x,
            y,
        )
        .map(|alpha| alpha >= ALPHA_HIT_TEST_THRESHOLD)
        .unwrap_or(false)
    }

    fn hit_test_raster_y(client_y: i32, breathing_offset: f32) -> i32 {
        client_y - breathing_offset.round() as i32
    }

    fn bgra_alpha_at(bgra: &[u8], width: u32, height: u32, x: i32, y: i32) -> Option<u8> {
        if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
            return None;
        }
        bgra.get((y as u32 * width + x as u32) as usize * 4 + 3)
            .copied()
    }

    fn drag_exceeds_threshold(delta_x: i32, delta_y: i32) -> bool {
        delta_x.abs() >= DRAG_THRESHOLD_PX || delta_y.abs() >= DRAG_THRESHOLD_PX
    }

    /// 解包 `GetMessagePos` 的打包屏幕坐标（有符号 16 位 x/y）。
    fn message_pos_screen(value: u32) -> (i32, i32) {
        (
            (value & 0xffff) as u16 as i16 as i32,
            ((value >> 16) & 0xffff) as u16 as i16 as i32,
        )
    }

    /// 由按下时抓取偏移与光标屏幕坐标计算窗口新原点。
    /// 结果只依赖绝对坐标，与窗口当前所处位置无关，因此对连续
    /// 排队的移动事件幂等，不会累计漂移。
    fn drag_window_origin(grab_offset: (i32, i32), cursor_screen: (i32, i32)) -> (i32, i32) {
        (
            cursor_screen.0 - grab_offset.0,
            cursor_screen.1 - grab_offset.1,
        )
    }

    unsafe fn update_window_title(hwnd: HWND, data: &DcompWindowData) {
        let title = format!(
            "z-pet native DComp pet surface spike f={} b={} lc={} rc={}",
            data.front_opaque_pixel_count,
            data.back_opaque_pixel_count,
            data.left_click_count,
            data.right_click_count
        );
        let _ = SetWindowTextW(hwnd, PCWSTR(wide_null(&title).as_ptr()));
    }

    fn low_word_i16(value: LPARAM) -> i16 {
        (value.0 as u32 & 0xffff) as u16 as i16
    }

    fn high_word_i16(value: LPARAM) -> i16 {
        ((value.0 as u32 >> 16) & 0xffff) as u16 as i16
    }

    fn flip_matrix(center_x: f32, center_y: f32, angle: f32, depth: f32) -> Matrix4x4 {
        Matrix4x4::translation(-center_x, -center_y, 0.0)
            * Matrix4x4::rotation_y(angle)
            * Matrix4x4::perspective_projection(depth)
            * Matrix4x4::translation(center_x, center_y, 0.0)
    }

    fn flip_perspective_depth(width: u32, height: u32) -> f32 {
        (width.max(height) as f32 * 4.25).max(320.0)
    }

    fn webview_flip_easing(progress: f32) -> f32 {
        let progress = progress.clamp(0.0, 1.0);
        let mut lower = 0.0;
        let mut upper = 1.0;
        for _ in 0..16 {
            let parameter = (lower + upper) * 0.5;
            let x = cubic_bezier_coordinate(parameter, 0.22, 0.36);
            if x < progress {
                lower = parameter;
            } else {
                upper = parameter;
            }
        }
        cubic_bezier_coordinate((lower + upper) * 0.5, 1.0, 1.0)
    }

    fn cubic_bezier_coordinate(parameter: f32, control_1: f32, control_2: f32) -> f32 {
        let inverse = 1.0 - parameter;
        3.0 * inverse * inverse * parameter * control_1
            + 3.0 * inverse * parameter * parameter * control_2
            + parameter * parameter * parameter
    }

    unsafe fn window_data_mut(hwnd: HWND) -> Option<&'static mut DcompWindowData> {
        let data_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut DcompWindowData;
        if data_ptr.is_null() {
            None
        } else {
            Some(&mut *data_ptr)
        }
    }

    fn frame_statistics_snapshot(
        statistics: &DCOMPOSITION_FRAME_STATISTICS,
    ) -> NativePetDcompFrameStatistics {
        NativePetDcompFrameStatistics {
            last_frame_time: statistics.lastFrameTime,
            composition_rate_numerator: statistics.currentCompositionRate.Numerator,
            composition_rate_denominator: statistics.currentCompositionRate.Denominator,
            current_time: statistics.currentTime,
            time_frequency: statistics.timeFrequency,
            next_estimated_frame_time: statistics.nextEstimatedFrameTime,
        }
    }

    fn snapshot_for(hwnd: HWND) -> NativePetSurfaceSnapshot {
        if hwnd.0.is_null() {
            return empty_snapshot();
        }

        unsafe {
            let mut rect = RECT::default();
            let (x, y) = if GetWindowRect(hwnd, &mut rect).is_ok() {
                (rect.left, rect.top)
            } else {
                (0, 0)
            };
            let Some(data) = window_data_mut(hwnd) else {
                return NativePetSurfaceSnapshot {
                    last_error: Some("native pet DComp surface window data missing".to_string()),
                    ..empty_snapshot()
                };
            };
            let flip_enabled = !matches!(data.flip_mode, NativePetDcompFlipMode::Static);
            let frame_statistics = data.engine.as_ref().and_then(|engine| {
                engine
                    .dcomp_device
                    .GetFrameStatistics()
                    .ok()
                    .map(|statistics| frame_statistics_snapshot(&statistics))
            });
            NativePetSurfaceSnapshot {
                supported: true,
                visible: IsWindowVisible(hwnd).as_bool(),
                frame_count: if flip_enabled { 2 } else { 1 },
                attached_visual_count: DCOMP_ATTACHED_VISUAL_COUNT,
                width: data.width,
                height: data.height,
                x,
                y,
                current_frame_index: usize::from(
                    data.active_content_side == DcompContentSide::Target,
                ),
                right_click_count: data.right_click_count,
                last_applied_generation: data.last_applied_generation,
                timer_tick_count: data.timer_tick_count,
                commit_count: data.commit_count,
                surface_swap_count: data.surface_swap_count,
                engine_recovery_count: data.engine_recovery_count,
                stale_update_drop_count: data.stale_update_drop_count,
                commit_error_count: data.commit_error_count,
                topmost_enforced: TOPMOST_ENFORCED.load(std::sync::atomic::Ordering::SeqCst),
                topmost_watchdog_reassert_count: data.topmost_watchdog_reassert_count,
                measurement_elapsed_ms: data
                    .measurement_started_at
                    .elapsed()
                    .as_millis()
                    .min(u64::MAX as u128) as u64,
                last_commit_interval_micros: data.last_commit_interval_micros,
                front_opaque_pixel_count: Some(data.front_opaque_pixel_count),
                back_opaque_pixel_count: Some(data.back_opaque_pixel_count),
                frame_statistics,
                last_error: data.last_error.clone(),
            }
        }
    }

    fn empty_snapshot() -> NativePetSurfaceSnapshot {
        NativePetSurfaceSnapshot {
            supported: true,
            visible: false,
            frame_count: 0,
            attached_visual_count: 0,
            width: 0,
            height: 0,
            x: 0,
            y: 0,
            current_frame_index: 0,
            right_click_count: 0,
            last_applied_generation: 0,
            timer_tick_count: 0,
            commit_count: 0,
            surface_swap_count: 0,
            engine_recovery_count: 0,
            stale_update_drop_count: 0,
            commit_error_count: 0,
            topmost_enforced: TOPMOST_ENFORCED.load(std::sync::atomic::Ordering::SeqCst),
            topmost_watchdog_reassert_count: 0,
            measurement_elapsed_ms: 0,
            last_commit_interval_micros: None,
            front_opaque_pixel_count: None,
            back_opaque_pixel_count: None,
            frame_statistics: None,
            last_error: None,
        }
    }

    fn wake_surface_thread(thread_id: u32) {
        unsafe {
            let _ = PostThreadMessageW(thread_id, WAKE_MESSAGE, WPARAM(0), LPARAM(0));
        }
    }

    unsafe fn instance_handle() -> HINSTANCE {
        GetModuleHandleW(None).unwrap_or(HMODULE(null_mut())).into()
    }

    fn wide_null(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    impl Clone for SurfaceController {
        fn clone(&self) -> Self {
            Self {
                sender: self.sender.clone(),
                thread_id: self.thread_id,
                app_handle: Arc::clone(&self.app_handle),
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn converts_rgba_to_premultiplied_bgra() {
            assert_eq!(
                rgba_to_premultiplied_bgra(&[255, 128, 64, 128, 10, 20, 30, 255]),
                vec![32, 64, 128, 128, 30, 20, 10, 255],
            );
        }

        #[test]
        fn webview_flip_easing_matches_fast_css_curve() {
            assert!(webview_flip_easing(0.0).abs() < 0.001);
            assert!((webview_flip_easing(1.0) - 1.0).abs() < 0.001);
            assert!(webview_flip_easing(0.1) > 0.3);
            assert!(webview_flip_easing(0.5) > 0.8);

            let samples = [0.0, 0.1, 0.25, 0.5, 0.75, 1.0];
            for pair in samples.windows(2) {
                assert!(webview_flip_easing(pair[0]) <= webview_flip_easing(pair[1]));
            }
        }

        #[test]
        fn flip_duration_keeps_webview_speed_with_safety_bounds() {
            assert_eq!(sanitize_flip_duration_ms(680), 680);
            assert_eq!(sanitize_flip_duration_ms(120), 240);
            assert_eq!(sanitize_flip_duration_ms(4_000), 3_000);
        }

        #[test]
        fn drag_threshold_distinguishes_click_from_drag() {
            assert!(!drag_exceeds_threshold(3, 3));
            assert!(!drag_exceeds_threshold(0, 3));
            assert!(drag_exceeds_threshold(4, 0));
            assert!(drag_exceeds_threshold(-5, 2));
            assert!(drag_exceeds_threshold(2, -4));
        }

        #[test]
        fn message_pos_unpacks_signed_screen_coords() {
            assert_eq!(message_pos_screen(0x0046_002A), (42, 70));
            assert_eq!(message_pos_screen(0xFFFB_FFF6), (-10, -5));
        }

        #[test]
        fn drag_window_origin_is_idempotent_for_queued_moves() {
            // 按下：光标屏幕 (110, 60)，窗口原点 (100, 50) → 抓取偏移 (10, 10)。
            let grab_offset = (110 - 100, 60 - 50);
            assert_eq!(drag_window_origin(grab_offset, (110, 60)), (100, 50));

            // 两条连续排队的移动事件：无论窗口是否已在上一条事件里移动，
            // 新原点都只由光标绝对位置决定，不叠加中间位移。
            assert_eq!(drag_window_origin(grab_offset, (120, 70)), (110, 60));
            assert_eq!(drag_window_origin(grab_offset, (130, 80)), (120, 70));
        }

        #[test]
        fn once_single_visual_swaps_content_at_ninety_degrees() {
            let before = once_presentation_for_angle(89.0, false);
            assert_eq!(before.content_side, DcompContentSide::Source);
            assert!((before.angle_degrees - 89.0).abs() < 0.001);

            let edge = once_presentation_for_angle(90.0, false);
            assert_eq!(edge.content_side, DcompContentSide::Target);
            assert!((edge.angle_degrees + 90.0).abs() < 0.001);

            let after = once_presentation_for_angle(91.0, false);
            assert_eq!(after.content_side, DcompContentSide::Target);
            assert!((after.angle_degrees + 89.0).abs() < 0.001);

            let completed = once_presentation_for_angle(180.0, true);
            assert_eq!(completed.content_side, DcompContentSide::Target);
            assert!(completed.angle_degrees.abs() < 0.001);
            assert!(completed.completed);
        }

        #[test]
        fn once_single_visual_does_not_require_an_exact_midpoint_tick() {
            let before =
                presentation_for_mode(NativePetDcompFlipMode::Once, Duration::from_millis(68), 680);
            let after = presentation_for_mode(
                NativePetDcompFlipMode::Once,
                Duration::from_millis(102),
                680,
            );
            assert_eq!(before.content_side, DcompContentSide::Source);
            assert_eq!(after.content_side, DcompContentSide::Target);
        }

        #[test]
        fn loop_single_visual_swaps_only_at_edge_on_angles() {
            let source_front = loop_presentation_for_angle(89.0);
            assert_eq!(source_front.content_side, DcompContentSide::Source);
            assert!((source_front.angle_degrees - 89.0).abs() < 0.001);

            let target_front = loop_presentation_for_angle(90.0);
            assert_eq!(target_front.content_side, DcompContentSide::Target);
            assert!((target_front.angle_degrees + 90.0).abs() < 0.001);

            let target_back = loop_presentation_for_angle(269.0);
            assert_eq!(target_back.content_side, DcompContentSide::Target);
            assert!((target_back.angle_degrees - 89.0).abs() < 0.001);

            let source_back = loop_presentation_for_angle(270.0);
            assert_eq!(source_back.content_side, DcompContentSide::Source);
            assert!((source_back.angle_degrees + 90.0).abs() < 0.001);
        }

        #[test]
        fn dcomp_engine_attaches_only_one_visual() {
            assert_eq!(DCOMP_ATTACHED_VISUAL_COUNT, 1);
        }

        fn open_request(
            content_key: Option<&str>,
            front_rgba_base64: &str,
            back_rgba_base64: &str,
            width: u32,
            height: u32,
        ) -> NativePetDcompSurfaceOpenRequest {
            NativePetDcompSurfaceOpenRequest {
                renderer_session_id: "session".to_string(),
                generation: 1,
                x: 0,
                y: 0,
                width,
                height,
                front_rgba_base64: front_rgba_base64.to_string(),
                back_rgba_base64: back_rgba_base64.to_string(),
                flip_duration_ms: 680,
                flip_mode: NativePetDcompFlipMode::Once,
                content_key: content_key.map(str::to_string),
            }
        }

        #[test]
        fn surface_config_reuses_cached_content_for_payloadless_open() {
            let key = "test-surface-content-reuse";
            let full = resolve_surface_config(open_request(
                Some(key),
                "AAAAAAAAAAA=",
                "AAAAAAAAAAA=",
                2,
                1,
            ))
            .expect("full open should decode");
            assert_eq!(full.front_bgra_premultiplied, vec![0; 8]);

            let reused = resolve_surface_config(open_request(Some(key), "", "", 2, 1))
                .expect("payloadless open should reuse cached content");
            assert_eq!(reused.width, 2);
            assert_eq!(reused.height, 1);
            assert_eq!(
                reused.front_bgra_premultiplied,
                full.front_bgra_premultiplied
            );
            assert_eq!(reused.back_bgra_premultiplied, full.back_bgra_premultiplied);
        }

        #[test]
        fn surface_config_reports_content_cache_miss_for_unknown_key() {
            let error = resolve_surface_config(open_request(
                Some("test-surface-content-unknown-key"),
                "",
                "",
                2,
                1,
            ))
            .map(|_| ())
            .expect_err("unknown content key must not reuse anything");
            assert!(error.contains(SURFACE_CONTENT_CACHE_MISS_MESSAGE));
        }

        #[test]
        fn surface_config_reports_content_cache_miss_on_dimension_mismatch() {
            let key = "test-surface-content-dimension-mismatch";
            resolve_surface_config(open_request(
                Some(key),
                "AAAAAAAAAAA=",
                "AAAAAAAAAAA=",
                2,
                1,
            ))
            .expect("full open should decode");

            let error = resolve_surface_config(open_request(Some(key), "", "", 4, 1))
                .map(|_| ())
                .expect_err("dimension mismatch must not reuse cached content");
            assert!(error.contains(SURFACE_CONTENT_CACHE_MISS_MESSAGE));
        }

        #[test]
        fn commit_failure_injection_is_consumed_once() {
            let mut pending = false;
            assert!(!take_commit_failure_injection(&mut pending));

            pending = true;
            assert!(take_commit_failure_injection(&mut pending));
            assert!(!pending);
            assert!(!take_commit_failure_injection(&mut pending));
        }

        #[test]
        fn frame_statistics_snapshot_maps_all_fields() {
            let statistics = DCOMPOSITION_FRAME_STATISTICS {
                lastFrameTime: 123_456,
                currentCompositionRate: windows::Win32::Graphics::Dxgi::Common::DXGI_RATIONAL {
                    Numerator: 60_000,
                    Denominator: 1_001,
                },
                currentTime: 234_567,
                timeFrequency: 10_000_000,
                nextEstimatedFrameTime: 345_678,
            };

            let snapshot = frame_statistics_snapshot(&statistics);

            assert_eq!(snapshot.last_frame_time, 123_456);
            assert_eq!(snapshot.composition_rate_numerator, 60_000);
            assert_eq!(snapshot.composition_rate_denominator, 1_001);
            assert_eq!(snapshot.current_time, 234_567);
            assert_eq!(snapshot.time_frequency, 10_000_000);
            assert_eq!(snapshot.next_estimated_frame_time, 345_678);
        }

        #[test]
        fn frame_statistics_serialization_is_atomic_and_optional() {
            let empty = serde_json::to_value(empty_snapshot()).unwrap();
            assert!(empty.get("frameStatistics").is_none());

            let statistics = NativePetDcompFrameStatistics {
                last_frame_time: 123_456,
                composition_rate_numerator: 60,
                composition_rate_denominator: 1,
                current_time: 234_567,
                time_frequency: 10_000_000,
                next_estimated_frame_time: 345_678,
            };
            let snapshot = NativePetSurfaceSnapshot {
                frame_statistics: Some(statistics),
                ..empty_snapshot()
            };
            let serialized = serde_json::to_value(snapshot).unwrap();
            let frame_statistics = serialized.get("frameStatistics").unwrap();
            assert_eq!(frame_statistics["lastFrameTime"], 123_456);
            assert_eq!(frame_statistics["compositionRateNumerator"], 60);
            assert_eq!(frame_statistics["compositionRateDenominator"], 1);
            assert_eq!(frame_statistics["currentTime"], 234_567);
            assert_eq!(frame_statistics["timeFrequency"], 10_000_000);
            assert_eq!(frame_statistics["nextEstimatedFrameTime"], 345_678);
        }

        #[test]
        fn flip_perspective_stays_within_surface_padding() {
            let surface_edge = 1032.0_f32 / 2.0;
            let depth = flip_perspective_depth(1032, 1032);
            let maximum_projected_edge =
                surface_edge / (1.0 - (surface_edge / depth).powi(2)).sqrt();

            assert!(maximum_projected_edge - surface_edge <= 4.0);
        }

        #[test]
        fn frame_deadline_targets_sixty_hertz_without_catch_up_burst() {
            let start = Instant::now();
            assert_eq!(
                advance_frame_deadline(start, start),
                start + TARGET_FRAME_INTERVAL,
            );

            let delayed = start + TARGET_FRAME_INTERVAL * 4 + Duration::from_millis(1);
            let next = advance_frame_deadline(start, delayed);
            assert!(next > delayed);
            assert_eq!(next, start + TARGET_FRAME_INTERVAL * 5);
        }

        #[test]
        fn breathing_offset_uses_one_continuous_cycle() {
            assert!(breathing_offset_at(Duration::ZERO).abs() < 0.001);
            assert!(
                (breathing_offset_at(BREATHING_PERIOD / 4) - BREATHING_AMPLITUDE_PX).abs() < 0.001
            );
            assert!(breathing_offset_at(BREATHING_PERIOD / 2).abs() < 0.001);
            assert!(
                (breathing_offset_at(BREATHING_PERIOD * 3 / 4) + BREATHING_AMPLITUDE_PX).abs()
                    < 0.001
            );
        }

        #[test]
        fn hit_test_tracks_vertical_breathing_offset() {
            assert_eq!(hit_test_raster_y(24, 10.0), 14);
            assert_eq!(hit_test_raster_y(24, -10.0), 34);
            assert_eq!(hit_test_raster_y(24, 0.49), 24);
            assert_eq!(hit_test_raster_y(24, 0.51), 23);
        }

        #[test]
        fn generation_guard_is_scoped_to_renderer_session() {
            assert!(is_stale_update("session-a", 4, "session-a", 5));
            assert!(!is_stale_update("session-a", 5, "session-a", 5));
            assert!(!is_stale_update("session-a", 6, "session-a", 5));
            assert!(!is_stale_update("session-b", 1, "session-a", 5));
        }

        #[test]
        fn alpha_lookup_respects_bounds() {
            let bgra = [10u8, 20, 30, 200, 1, 2, 3, 5];
            assert_eq!(bgra_alpha_at(&bgra, 1, 2, 0, 0), Some(200));
            assert_eq!(bgra_alpha_at(&bgra, 1, 2, 0, 1), Some(5));
            assert_eq!(bgra_alpha_at(&bgra, 1, 2, 1, 0), None);
            assert_eq!(bgra_alpha_at(&bgra, 1, 2, 0, 2), None);
            assert_eq!(bgra_alpha_at(&bgra, 1, 2, -1, 0), None);
        }

        #[test]
        fn content_side_selects_matching_alpha_and_opaque_count() {
            let config = SurfaceConfig {
                renderer_session_id: "test".to_string(),
                generation: 1,
                x: 0,
                y: 0,
                width: 1,
                height: 1,
                front_bgra_premultiplied: vec![0, 0, 0, 40],
                back_bgra_premultiplied: vec![0, 0, 0, 220],
                front_opaque_pixel_count: 3,
                back_opaque_pixel_count: 7,
                flip_duration_ms: 680,
                flip_mode: NativePetDcompFlipMode::Once,
            };

            assert_eq!(
                bgra_alpha_at(
                    content_for_side(&config, DcompContentSide::Source),
                    1,
                    1,
                    0,
                    0,
                ),
                Some(40),
            );
            assert_eq!(
                bgra_alpha_at(
                    content_for_side(&config, DcompContentSide::Target),
                    1,
                    1,
                    0,
                    0,
                ),
                Some(220),
            );
            assert_eq!(opaque_count_for_side(&config, DcompContentSide::Source), 3,);
            assert_eq!(opaque_count_for_side(&config, DcompContentSide::Target), 7,);
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) use windows_surface::{
    close_native_pet_dcomp_surface_spike, hide_native_pet_dcomp_surface_spike,
    inject_native_pet_dcomp_surface_device_loss, is_native_pet_dcomp_surface_open,
    open_native_pet_dcomp_surface_spike, read_native_pet_dcomp_surface_spike_snapshot,
    set_native_pet_dcomp_surface_zorder, show_native_pet_dcomp_surface_spike,
};
