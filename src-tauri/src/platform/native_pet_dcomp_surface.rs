use crate::commands::native_pet_surface::{
    NativePetDcompFlipMode, NativePetDcompSurfaceOpenRequest, NativePetSurfaceSnapshot,
};

#[cfg(not(target_os = "windows"))]
pub(crate) fn open_native_pet_dcomp_surface_spike(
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
pub(crate) fn read_native_pet_dcomp_surface_spike_snapshot(
) -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
fn unsupported_snapshot() -> NativePetSurfaceSnapshot {
    NativePetSurfaceSnapshot {
        supported: false,
        visible: false,
        frame_count: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        current_frame_index: 0,
        right_click_count: 0,
        front_opaque_pixel_count: None,
        back_opaque_pixel_count: None,
        last_error: None,
    }
}

#[cfg(target_os = "windows")]
mod windows_surface {
    use super::*;
    use tauri::{Emitter, Manager};
    use base64::{engine::general_purpose, Engine as _};
    use std::{
        ffi::c_void,
        ptr::null_mut,
        sync::{mpsc, Arc, Mutex, OnceLock},
        thread,
        time::{Duration, Instant},
    };
    use windows::{
        core::{Interface, Result as WindowsResult, PCWSTR},
        Win32::{
            Foundation::{
                GetLastError, HINSTANCE, HMODULE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM,
            },
            UI::WindowsAndMessaging::GetCursorPos,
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
                    DCOMPOSITION_BACKFACE_VISIBILITY_HIDDEN,
                },
                Dxgi::Common::{DXGI_ALPHA_MODE_PREMULTIPLIED, DXGI_FORMAT_B8G8R8A8_UNORM},
                Dxgi::IDXGIDevice,
            },
            System::{
                Com::{CoInitializeEx, COINIT_APARTMENTTHREADED},
                LibraryLoader::GetModuleHandleW,
                Threading::GetCurrentThreadId,
            },
            UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture},
            UI::WindowsAndMessaging::{
                AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu,
                DestroyWindow, DispatchMessageW, GetMessageW, GetWindowLongPtrW, GetWindowRect,
                HWND_TOPMOST, LoadCursorW, MF_SEPARATOR, MF_STRING, PeekMessageW,
                PostThreadMessageW, RegisterClassW, SetWindowLongPtrW, SetWindowPos,
                SetWindowTextW, ShowWindow, TPM_NONOTIFY, TPM_RETURNCMD, TPM_RIGHTBUTTON,
                TrackPopupMenu, TranslateMessage, CREATESTRUCTW, CS_HREDRAW, CS_VREDRAW,
                GWLP_USERDATA, HTCLIENT, HTTRANSPARENT, IDC_ARROW, MSG, PM_NOREMOVE,
                SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
                SW_SHOWNOACTIVATE, WINDOWPOS, WINDOW_EX_STYLE, WM_APP, WM_CREATE, WM_DESTROY,
                WM_DPICHANGED, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE, WM_NCCREATE,
                WM_NCDESTROY, WM_NCHITTEST, WM_RBUTTONUP, WM_TIMER, WM_WINDOWPOSCHANGING,
                WNDCLASSW, WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
            },
        },
    };
    use windows_numerics::Matrix4x4;

    const CLASS_NAME: &str = "ZPetNativePetDcompSurfaceSpike";
    const WAKE_MESSAGE: u32 = WM_APP + 43;
    const TIMER_ID: usize = 1;
    const TIMER_MS: u32 = 16;
    const MAX_DIMENSION: u32 = 2048;
    const DRAG_THRESHOLD_PX: i32 = 4;
    const ALPHA_HIT_TEST_THRESHOLD: u8 = 12;
    const RIGHT_CLICK_DIAGNOSTIC_CATEGORY: &str = "native-pet-dcomp-surface-right-click";
    const MAIN_THREAD_DIAGNOSTIC_CATEGORY: &str = "native-pet-dcomp-main-thread";
    const MAX_FRAME_BYTES: usize = 2048 * 2048 * 4;
    const DEFAULT_FLIP_DURATION_MS: u32 = 900;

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
        SetZOrder(
            bool,
            mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>,
        ),
        Snapshot(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
    }

    #[derive(Clone)]
    struct SurfaceConfig {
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
        offset_x: i32,
        offset_y: i32,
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

    struct DcompWindowData {
        width: u32,
        height: u32,
        flip_duration_ms: u32,
        flip_mode: NativePetDcompFlipMode,
        started_at: Instant,
        right_click_count: u32,
        left_click_count: u32,
        front_bgra_premultiplied: Vec<u8>,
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
        _front_surface: IDCompositionSurface,
        _back_surface: IDCompositionSurface,
        dcomp_device: IDCompositionDevice2,
        front_visual: IDCompositionVisual3,
        back_visual: IDCompositionVisual3,
        flip_mode: NativePetDcompFlipMode,
    }

    static CONTROLLER: OnceLock<Mutex<Option<SurfaceController>>> = OnceLock::new();
    static NATIVE_MENU_OPEN: std::sync::atomic::AtomicBool =
        std::sync::atomic::AtomicBool::new(false);
    static TOPMOST_ENFORCED: std::sync::atomic::AtomicBool =
        std::sync::atomic::AtomicBool::new(true);

    pub(crate) fn open_native_pet_dcomp_surface_spike(
        app_handle: tauri::AppHandle,
        request: NativePetDcompSurfaceOpenRequest,
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let config = sanitize_open_request(request)?;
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

    pub(crate) fn show_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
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

        let app_handle = app_handle.ok_or_else(|| {
            "native pet DComp surface controller has not been opened".to_string()
        })?;
        let app_handle = Arc::new(app_handle);
        let thread_app_handle = Arc::clone(&app_handle);
        let (command_tx, command_rx) = mpsc::channel::<SurfaceCommand>();
        let (thread_id_tx, thread_id_rx) = mpsc::channel::<u32>();
        thread::Builder::new()
            .name("z-pet-native-dcomp-surface-spike".to_string())
            .spawn(move || {
                run_surface_thread(command_rx, thread_id_tx, thread_app_handle)
            })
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

        Ok(SurfaceConfig {
            x: request.x.clamp(-100_000, 100_000),
            y: request.y.clamp(-100_000, 100_000),
            width: request.width,
            height: request.height,
            front_bgra_premultiplied: rgba_to_premultiplied_bgra(&front),
            back_bgra_premultiplied: rgba_to_premultiplied_bgra(&back),
            front_opaque_pixel_count,
            back_opaque_pixel_count,
            flip_duration_ms: request
                .flip_duration_ms
                .clamp(240, 3000)
                .max(DEFAULT_FLIP_DURATION_MS.min(3000)),
            flip_mode: request.flip_mode,
        })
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
            let _ = thread_id_tx.send(GetCurrentThreadId());

            let mut hwnd = HWND(null_mut());
            loop {
                process_pending_commands(&command_rx, &mut hwnd, &app_handle);
                let result = GetMessageW(&mut message, None, 0, 0);
                if result.0 <= 0 {
                    break;
                }
                if message.message == WAKE_MESSAGE {
                    continue;
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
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
                SurfaceCommand::SetZOrder(enforce, reply) => {
                    unsafe {
                        TOPMOST_ENFORCED.store(enforce, std::sync::atomic::Ordering::SeqCst);
                        // 恢复时推到置顶层最前；暂停时不降级——主窗口通过
                        // setAlwaysOnTop(true) 在置顶层内排到 DComp 前面即可。
                        if enforce && !hwnd.0.is_null() {
                            let _ = SetWindowPos(
                                *hwnd,
                                Some(HWND_TOPMOST),
                                0, 0, 0, 0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    }
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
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
                let data = Box::new(DcompWindowData {
                    width: config.width,
                    height: config.height,
                    flip_duration_ms: config.flip_duration_ms,
                    flip_mode: config.flip_mode,
                    started_at: Instant::now(),
                    right_click_count: 0,
                    left_click_count: 0,
                    front_bgra_premultiplied: config.front_bgra_premultiplied.clone(),
                    drag: DcompDragState::default(),
                    front_opaque_pixel_count: config.front_opaque_pixel_count,
                    back_opaque_pixel_count: config.back_opaque_pixel_count,
                    last_error: None,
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
            } else {
                let Some(data) = window_data_mut(*hwnd) else {
                    return Err("native pet DComp surface window data missing".to_string());
                };
                data.width = config.width;
                data.height = config.height;
                data.flip_duration_ms = config.flip_duration_ms;
                data.flip_mode = config.flip_mode;
                data.started_at = Instant::now();
                data.front_opaque_pixel_count = config.front_opaque_pixel_count;
                data.back_opaque_pixel_count = config.back_opaque_pixel_count;
                data.front_bgra_premultiplied = config.front_bgra_premultiplied.clone();
                data.drag = DcompDragState::default();
                data.config = config.clone();
                data.engine = None;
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
                    format!("native pet DComp surface SetWindowPos failed: {error}")
                })?;
            }

            let engine = match create_dcomp_engine(*hwnd, &config) {
                Ok(engine) => engine,
                Err(error) => {
                    let message =
                        format!("native pet DComp surface initialization failed: {error}");
                    if let Some(data) = window_data_mut(*hwnd) {
                        data.last_error = Some(message.clone());
                    }
                    return Err(message);
                }
            };
            if let Some(data) = window_data_mut(*hwnd) {
                data.engine = Some(engine);
                data.last_error = None;
                update_window_title(*hwnd, data);
            }
            let _ = ShowWindow(*hwnd, SW_SHOWNOACTIVATE);
            // 静态模式不启动 16ms timer：内容只需 create_dcomp_engine 末尾的初始
            // Commit，DComp 按保留模式持续合成，空闲期零再提交、零 timer 唤醒。
            // 呼吸与翻面共用 16ms 定时器（flip_smoke 时翻面+呼吸，否则仅呼吸）。
            let _ = windows::Win32::UI::WindowsAndMessaging::SetTimer(
                Some(*hwnd),
                TIMER_ID,
                TIMER_MS,
                None,
            );
            update_flip_transform(*hwnd);
            Ok(())
        }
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

    fn dispatch_host_window_topmost(
        app_handle: &Arc<tauri::AppHandle>,
    ) -> Result<(), String> {
        let main_app_handle = Arc::clone(app_handle);
        app_handle
            .run_on_main_thread(move || {
                let result = main_app_handle
                    .get_webview_window("main")
                    .ok_or_else(|| "main WebView window is unavailable".to_string())
                    .and_then(|window| {
                        window
                            .set_always_on_top(true)
                            .map_err(|error| error.to_string())
                    });
                if let Err(error) = result {
                    report_main_thread_error("restore-host-topmost", &error);
                }
            })
            .map_err(|error| format!("failed to queue DComp host topmost restore: {error}"))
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
            WM_TIMER => {
                if wparam.0 == TIMER_ID {
                    update_flip_transform(hwnd);
                }
                LRESULT(0)
            }
            WM_WINDOWPOSCHANGING => {
                // 置顶锁：任何不带 SWP_NOZORDER 的 z 序变更都强制回到 TOPMOST，
                // 防止外部 SetWindowPos(HWND_TOP) 之类调用把窗口逐步降级到普通层。
                // resize 编辑等场景可通过 SetZOrder 命令临时暂停锁定。
                if TOPMOST_ENFORCED.load(std::sync::atomic::Ordering::SeqCst) {
                    let window_pos = lparam.0 as *mut WINDOWPOS;
                    if !window_pos.is_null()
                        && ((*window_pos).flags & SWP_NOZORDER).0 == 0
                    {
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
                    data.drag.offset_x = low_word_i16(lparam) as i32;
                    data.drag.offset_y = high_word_i16(lparam) as i32;
                    data.drag.anchor_x = data.drag.offset_x;
                    data.drag.anchor_y = data.drag.offset_y;
                    data.drag.moved = false;
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok() {
                        data.drag.window_anchor_x = rect.left;
                        data.drag.window_anchor_y = rect.top;
                    }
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
                        let client_x = low_word_i16(lparam) as i32;
                        let client_y = high_word_i16(lparam) as i32;
                        // 4px 阈值内不移动窗口，保留为一次单击；超过后判定为拖动。
                        if !data.drag.moved
                            && !drag_exceeds_threshold(
                                client_x - data.drag.anchor_x,
                                client_y - data.drag.anchor_y,
                            )
                        {
                            return LRESULT(0);
                        }
                        data.drag.moved = true;
                        let mut rect = RECT::default();
                        if GetWindowRect(hwnd, &mut rect).is_ok() {
                            let new_left = rect.left + client_x - data.drag.offset_x;
                            let new_top = rect.top + client_y - data.drag.offset_y;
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
                // Tauri 的 set_position 在 Win32 层等效 HWND_TOP 且不带
                // SWP_NOZORDER，会逐步降级置顶宿主；拖动结束时重置。
                if let Some(data) = window_data_mut(hwnd) {
                    if let Err(error) = dispatch_host_window_topmost(&data.app_handle) {
                        data.last_error = Some(error);
                    }
                }
                let _ = ReleaseCapture();
                LRESULT(0)
            }
            WM_RBUTTONUP => {
                // TrackPopupMenu 是模态循环，期间 wnd_proc 仍会收到新的
                // WM_RBUTTONUP；不加护栏会嵌套弹多层菜单直至输入卡死。
                if NATIVE_MENU_OPEN.load(std::sync::atomic::Ordering::SeqCst) {
                    return LRESULT(0);
                }
                if let Some(data) = window_data_mut(hwnd) {
                    data.right_click_count = data.right_click_count.saturating_add(1);
                    update_window_title(hwnd, data);
                    // 原生菜单（TrackPopupMenu）：定位天然精确在光标处、独立置顶，
                    // 不与 WebView 宿主窗口的布局管理互相拉扯；选中后把动作 id 发给
                    // 前端，由前端点击 WebView 菜单里的对应按钮复用全部既有逻辑。
                    let mut cursor = POINT::default();
                    let _ = GetCursorPos(&mut cursor);
                    if let Some(action_id) = show_native_context_menu(hwnd, cursor) {
                        if let Err(error) = dispatch_tauri_event(
                            &data.app_handle,
                            "native-pet-dcomp-surface:menu-action",
                            serde_json::json!({ "id": action_id }),
                        ) {
                            data.last_error = Some(error);
                        } else if action_id == "hide-pet" || action_id == "close-window" {
                            // 隐藏/关闭动作会隐藏 WebView 宿主，伴随窗随之下场；
                            // spike 语义下恢复需重启实例（正式接线随 Wave 4 后端）。
                            let _ = ShowWindow(hwnd, SW_HIDE);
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
            WM_DESTROY => {
                let _ = windows::Win32::UI::WindowsAndMessaging::KillTimer(Some(hwnd), TIMER_ID);
                LRESULT(0)
            }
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
        let front_visual_base = dcomp_device
            .CreateVisual()
            .map_err(|error| format!("CreateVisual(front): {error}"))?;
        let back_visual_base = dcomp_device
            .CreateVisual()
            .map_err(|error| format!("CreateVisual(back): {error}"))?;
        let front_visual: IDCompositionVisual3 = front_visual_base
            .cast()
            .map_err(|error| format!("front visual -> IDCompositionVisual3: {error}"))?;
        let back_visual: IDCompositionVisual3 = back_visual_base
            .cast()
            .map_err(|error| format!("back visual -> IDCompositionVisual3: {error}"))?;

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

        front_visual
            .SetContent(&front_surface)
            .map_err(|error| format!("front SetContent: {error}"))?;
        back_visual
            .SetContent(&back_surface)
            .map_err(|error| format!("back SetContent: {error}"))?;
        front_visual
            .SetBackFaceVisibility(DCOMPOSITION_BACKFACE_VISIBILITY_HIDDEN)
            .map_err(|error| format!("front SetBackFaceVisibility: {error}"))?;
        back_visual
            .SetBackFaceVisibility(DCOMPOSITION_BACKFACE_VISIBILITY_HIDDEN)
            .map_err(|error| format!("back SetBackFaceVisibility: {error}"))?;
        let front_child: IDCompositionVisual = front_visual
            .cast()
            .map_err(|error| format!("front visual3 -> visual: {error}"))?;
        let back_child: IDCompositionVisual = back_visual
            .cast()
            .map_err(|error| format!("back visual3 -> visual: {error}"))?;
        root.AddVisual(&front_child, false, None)
            .map_err(|error| format!("root AddVisual(front): {error}"))?;
        let front_reference: IDCompositionVisual = front_visual
            .cast()
            .map_err(|error| format!("front reference visual3 -> visual: {error}"))?;
        let flip_mode = config.flip_mode;
        let flip_enabled = !matches!(flip_mode, NativePetDcompFlipMode::Static);
        if flip_enabled {
            root.AddVisual(&back_child, false, Some(&front_reference))
                .map_err(|error| format!("root AddVisual(back): {error}"))?;
        }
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
            _front_surface: front_surface,
            _back_surface: back_surface,
            dcomp_device,
            front_visual,
            back_visual,
            flip_mode,
        })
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
        if matches!(data.flip_mode, NativePetDcompFlipMode::Once)
            && data.started_at.elapsed().as_millis()
                >= data.flip_duration_ms.max(1) as u128
        {
            settle_once_flip(hwnd, data);
            return;
        }
        let Some(engine) = data.engine.as_ref() else {
            return;
        };
        if matches!(engine.flip_mode, NativePetDcompFlipMode::Static) {
            // 静态 idle 呼吸：只调 Y 位移，不启动翻面定时器之外的提交。
            // idle 呼吸：约 3.2s 周期、±10px 平滑正弦浮动（不取整避免顿感）。
            let elapsed_ms = data.started_at.elapsed().as_millis() as f32;
            let breathe = (elapsed_ms / 3200.0 * std::f32::consts::TAU).sin() * 10.0;
            let _ = engine.front_visual.SetOffsetY2(breathe);
            if let Err(error) = engine.dcomp_device.Commit() {
                data.last_error = Some(format!("DComp static commit failed: {error}"));
                attempt_engine_recovery(hwnd);
            }
            return;
        }

        let elapsed_ms = data.started_at.elapsed().as_millis() as f32;
        let duration_ms = data.flip_duration_ms.max(1) as f32;
        let angle = match engine.flip_mode {
            NativePetDcompFlipMode::Once => {
                let progress = (elapsed_ms / duration_ms).min(1.0);
                ease_in_out_sine(progress) * 180.0
            }
            NativePetDcompFlipMode::Loop => {
                let phase = (elapsed_ms % duration_ms) / duration_ms;
                // 整圈 0..360 旋转，回绕点 360≡0 矩阵一致，正反面无缝接续。
                ease_in_out_sine(phase) * 360.0
            }
            NativePetDcompFlipMode::Static => unreachable!(),
        };
        let center_x = data.width as f32 / 2.0;
        let center_y = data.height as f32 / 2.0;
        let depth = (data.width.max(data.height) as f32 * 2.35).max(320.0);

        let front_matrix = flip_matrix(center_x, center_y, angle, depth);
        let back_matrix = flip_matrix(center_x, center_y, angle + 180.0, depth);
        // 呼吸：在翻面之上叠加周期性 Y 位移（约 1.6s 周期、±8px），把
        // 连续翻面升级为 idle 微动画；两个面共用同一浮动。
        let breathe = ((elapsed_ms / 1600.0).sin() * 8.0).round() as i32;
        if let Err(error) = engine.front_visual.SetTransform2(&front_matrix) {
            data.last_error = Some(format!("DComp front transform failed: {error}"));
            return;
        }
        if let Err(error) = engine.back_visual.SetTransform2(&back_matrix) {
            data.last_error = Some(format!("DComp back transform failed: {error}"));
            return;
        }
        let _ = engine.front_visual.SetOffsetY2(breathe as f32);
        let _ = engine.back_visual.SetOffsetY2(breathe as f32);
        match engine.dcomp_device.Commit() {
            Ok(()) => {
                data.last_error = None;
            }
            Err(error) => {
                data.last_error = Some(format!("DComp commit failed: {error}"));
                // Commit 失败常见于设备丢失（驱动重置 / 睡眠恢复），用留存的
                // config 重建整条 D3D/D2D/DComp 链；失败则记录并等下次 open。
                attempt_engine_recovery(hwnd);
            }
        }
    }

    unsafe fn settle_once_flip(hwnd: HWND, data: &mut DcompWindowData) {
        let mut config = data.config.clone();
        config.front_bgra_premultiplied = config.back_bgra_premultiplied.clone();
        config.front_opaque_pixel_count = config.back_opaque_pixel_count;
        config.flip_mode = NativePetDcompFlipMode::Static;

        data.flip_mode = NativePetDcompFlipMode::Static;
        data.started_at = Instant::now();
        data.front_bgra_premultiplied = config.front_bgra_premultiplied.clone();
        data.front_opaque_pixel_count = config.front_opaque_pixel_count;
        data.config = config.clone();
        data.engine = None;

        match create_dcomp_engine(hwnd, &config) {
            Ok(engine) => {
                data.engine = Some(engine);
                data.last_error = None;
                update_window_title(hwnd, data);
            }
            Err(error) => {
                data.last_error = Some(format!("DComp once-flip settle failed: {error}"));
            }
        }
    }

    unsafe fn attempt_engine_recovery(hwnd: HWND) {
        let Some(data) = window_data_mut(hwnd) else {
            return;
        };
        let config = data.config.clone();
        data.engine = None;
        match create_dcomp_engine(hwnd, &config) {
            Ok(engine) => {
                data.engine = Some(engine);
                data.last_error = None;
            }
            Err(error) => {
                data.last_error = Some(format!("DComp engine recovery failed: {error}"));
            }
        }
    }

    unsafe fn show_native_context_menu(hwnd: HWND, cursor: POINT) -> Option<&'static str> {
        // 条目与顺序镜像 pet-context-menu-actions.ts 的 desktop 分组。
        let Ok(menu) = CreatePopupMenu() else {
            return None;
        };
        let entries: &[(usize, &str)] = &[
            (1, "打开聊天窗口"),
            (2, "打开控制台"),
            (3, "省电模式"),
            (4, "调整大小"),
            (5, "隐藏桌宠"),
            (6, "关闭桌宠"),
        ];
        for (index, (id, label)) in entries.iter().enumerate() {
            if index == 1 || index == 4 {
                let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            }
            let _ = AppendMenuW(menu, MF_STRING, *id, PCWSTR(wide_null(label).as_ptr()));
        }
        // 模态循环：护栏防止菜单期间的再次右键嵌套弹层（层层堆叠会输入卡死）。
        NATIVE_MENU_OPEN.store(true, std::sync::atomic::Ordering::SeqCst);
        let command = TrackPopupMenu(
            menu,
            TPM_RIGHTBUTTON | TPM_RETURNCMD | TPM_NONOTIFY,
            cursor.x,
            cursor.y,
            None,
            hwnd,
            None,
        );
        NATIVE_MENU_OPEN.store(false, std::sync::atomic::Ordering::SeqCst);
        let _ = DestroyMenu(menu);
        match command.0 {
            1 => Some("open-chat"),
            2 => Some("open-settings"),
            3 => Some("toggle-low-power"),
            4 => Some("resize"),
            5 => Some("hide-pet"),
            6 => Some("close-window"),
            _ => None,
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
        let y = high_word_i16(lparam) as i32 - rect.top;
        // 命中按正面图判定（静态显示正面）；翻面过程中为近似值，spike 可接受。
        bgra_alpha_at(&data.front_bgra_premultiplied, data.width, data.height, x, y)
            .map(|alpha| alpha >= ALPHA_HIT_TEST_THRESHOLD)
            .unwrap_or(false)
    }

    fn bgra_alpha_at(bgra: &[u8], width: u32, height: u32, x: i32, y: i32) -> Option<u8> {
        if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
            return None;
        }
        bgra.get((y as u32 * width + x as u32) as usize * 4 + 3).copied()
    }

    fn drag_exceeds_threshold(delta_x: i32, delta_y: i32) -> bool {
        delta_x.abs() >= DRAG_THRESHOLD_PX || delta_y.abs() >= DRAG_THRESHOLD_PX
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

    fn ease_in_out_sine(progress: f32) -> f32 {
        -(((progress * std::f32::consts::PI).cos() - 1.0) / 2.0)
    }

    unsafe fn window_data_mut(hwnd: HWND) -> Option<&'static mut DcompWindowData> {
        let data_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut DcompWindowData;
        if data_ptr.is_null() {
            None
        } else {
            Some(&mut *data_ptr)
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
            let flip_enabled =
                !matches!(data.flip_mode, NativePetDcompFlipMode::Static);
            NativePetSurfaceSnapshot {
                supported: true,
                visible: true,
                frame_count: if flip_enabled { 2 } else { 1 },
                width: data.width,
                height: data.height,
                x,
                y,
                current_frame_index: current_frame_index_for_mode(
                    data.flip_mode,
                    data.started_at.elapsed(),
                    data.flip_duration_ms,
                ),
                right_click_count: data.right_click_count,
                front_opaque_pixel_count: Some(data.front_opaque_pixel_count),
                back_opaque_pixel_count: Some(data.back_opaque_pixel_count),
                last_error: data.last_error.clone(),
            }
        }
    }

    fn current_frame_index_for_mode(
        flip_mode: NativePetDcompFlipMode,
        elapsed: Duration,
        flip_duration_ms: u32,
    ) -> usize {
        let duration_ms = flip_duration_ms.max(1) as u128;
        match flip_mode {
            NativePetDcompFlipMode::Static => 0,
            NativePetDcompFlipMode::Once => usize::from(elapsed.as_millis() >= duration_ms / 2),
            NativePetDcompFlipMode::Loop => {
                usize::from(elapsed.as_millis() % duration_ms >= duration_ms / 2)
            }
        }
    }

    fn empty_snapshot() -> NativePetSurfaceSnapshot {
        NativePetSurfaceSnapshot {
            supported: true,
            visible: false,
            frame_count: 0,
            width: 0,
            height: 0,
            x: 0,
            y: 0,
            current_frame_index: 0,
            right_click_count: 0,
            front_opaque_pixel_count: None,
            back_opaque_pixel_count: None,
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
        fn flip_ease_reaches_midpoint() {
            assert!((ease_in_out_sine(0.5) - 0.5).abs() < 0.001);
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
        fn finite_flip_snapshot_stays_on_back_face_after_completion() {
            assert_eq!(
                current_frame_index_for_mode(
                    NativePetDcompFlipMode::Once,
                    Duration::from_millis(449),
                    900,
                ),
                0,
            );
            assert_eq!(
                current_frame_index_for_mode(
                    NativePetDcompFlipMode::Once,
                    Duration::from_secs(10),
                    900,
                ),
                1,
            );
        }

        #[test]
        fn loop_snapshot_wraps_while_static_stays_on_front() {
            assert_eq!(
                current_frame_index_for_mode(
                    NativePetDcompFlipMode::Static,
                    Duration::from_secs(10),
                    900,
                ),
                0,
            );
            assert_eq!(
                current_frame_index_for_mode(
                    NativePetDcompFlipMode::Loop,
                    Duration::from_millis(450),
                    900,
                ),
                1,
            );
            assert_eq!(
                current_frame_index_for_mode(
                    NativePetDcompFlipMode::Loop,
                    Duration::from_millis(900),
                    900,
                ),
                0,
            );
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

    }
}

#[cfg(target_os = "windows")]
pub(crate) use windows_surface::{
    close_native_pet_dcomp_surface_spike, open_native_pet_dcomp_surface_spike,
    read_native_pet_dcomp_surface_spike_snapshot, set_native_pet_dcomp_surface_zorder,
    show_native_pet_dcomp_surface_spike,
};
