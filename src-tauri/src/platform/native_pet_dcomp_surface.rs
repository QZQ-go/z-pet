use crate::commands::native_pet_surface::{
    NativePetDcompSurfaceOpenRequest, NativePetSurfaceSnapshot,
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
    use base64::{engine::general_purpose, Engine as _};
    use std::{
        ffi::c_void,
        ptr::null_mut,
        sync::{mpsc, Mutex, OnceLock},
        thread,
        time::{Duration, Instant},
    };
    use windows::{
        core::{Interface, Result as WindowsResult, PCWSTR},
        Win32::{
            Foundation::{
                GetLastError, HINSTANCE, HMODULE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM,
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
            UI::WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
                GetWindowLongPtrW, GetWindowRect, LoadCursorW, PeekMessageW, PostThreadMessageW,
                RegisterClassW, SetWindowLongPtrW, SetWindowPos, SetWindowTextW, ShowWindow,
                TranslateMessage, CREATESTRUCTW, CS_HREDRAW, CS_VREDRAW, GWLP_USERDATA, IDC_ARROW,
                MSG, PM_NOREMOVE, SWP_NOZORDER, SW_SHOWNOACTIVATE, WINDOW_EX_STYLE, WM_APP,
                WM_CREATE, WM_DESTROY, WM_NCCREATE, WM_NCDESTROY, WM_TIMER, WNDCLASSW,
                WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
            },
        },
    };
    use windows_numerics::Matrix4x4;

    const CLASS_NAME: &str = "ZPetNativePetDcompSurfaceSpike";
    const WAKE_MESSAGE: u32 = WM_APP + 43;
    const TIMER_ID: usize = 1;
    const TIMER_MS: u32 = 16;
    const MAX_DIMENSION: u32 = 2048;
    const MAX_FRAME_BYTES: usize = 2048 * 2048 * 4;
    const DEFAULT_FLIP_DURATION_MS: u32 = 900;

    struct SurfaceController {
        sender: mpsc::Sender<SurfaceCommand>,
        thread_id: u32,
    }

    enum SurfaceCommand {
        Open(
            SurfaceConfig,
            mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>,
        ),
        Close(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
        Snapshot(mpsc::Sender<Result<NativePetSurfaceSnapshot, String>>),
    }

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
    }

    struct DcompWindowData {
        width: u32,
        height: u32,
        flip_duration_ms: u32,
        started_at: Instant,
        right_click_count: u32,
        front_opaque_pixel_count: usize,
        back_opaque_pixel_count: usize,
        last_error: Option<String>,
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
        flip_enabled: bool,
    }

    static CONTROLLER: OnceLock<Mutex<Option<SurfaceController>>> = OnceLock::new();

    pub(crate) fn open_native_pet_dcomp_surface_spike(
        request: NativePetDcompSurfaceOpenRequest,
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let config = sanitize_open_request(request)?;
        let controller = ensure_controller()?;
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

    pub(crate) fn close_native_pet_dcomp_surface_spike() -> Result<NativePetSurfaceSnapshot, String>
    {
        let controller = ensure_controller()?;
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
        let controller = ensure_controller()?;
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

    fn ensure_controller() -> Result<SurfaceController, String> {
        let mutex = CONTROLLER.get_or_init(|| Mutex::new(None));
        let mut guard = mutex
            .lock()
            .map_err(|_| "native pet DComp surface controller lock poisoned".to_string())?;

        if let Some(controller) = guard.as_ref() {
            return Ok(controller.clone());
        }

        let (command_tx, command_rx) = mpsc::channel::<SurfaceCommand>();
        let (thread_id_tx, thread_id_rx) = mpsc::channel::<u32>();
        thread::Builder::new()
            .name("z-pet-native-dcomp-surface-spike".to_string())
            .spawn(move || run_surface_thread(command_rx, thread_id_tx))
            .map_err(|error| format!("native pet DComp surface thread spawn failed: {error}"))?;

        let thread_id = thread_id_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet DComp surface thread id unavailable: {error}"))?;
        let controller = SurfaceController {
            sender: command_tx,
            thread_id,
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
    ) {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut message: MSG = std::mem::zeroed();
            let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
            let _ = thread_id_tx.send(GetCurrentThreadId());

            let mut hwnd = HWND(null_mut());
            loop {
                process_pending_commands(&command_rx, &mut hwnd);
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

    fn process_pending_commands(command_rx: &mpsc::Receiver<SurfaceCommand>, hwnd: &mut HWND) {
        while let Ok(command) = command_rx.try_recv() {
            match command {
                SurfaceCommand::Open(config, reply) => {
                    let result = open_or_update_surface(hwnd, config).map(|()| snapshot_for(*hwnd));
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
                SurfaceCommand::Snapshot(reply) => {
                    let _ = reply.send(Ok(snapshot_for(*hwnd)));
                }
            }
        }
    }

    fn open_or_update_surface(hwnd: &mut HWND, config: SurfaceConfig) -> Result<(), String> {
        unsafe {
            if hwnd.0.is_null() {
                register_window_class()?;
                let data = Box::new(DcompWindowData {
                    width: config.width,
                    height: config.height,
                    flip_duration_ms: config.flip_duration_ms,
                    started_at: Instant::now(),
                    right_click_count: 0,
                    front_opaque_pixel_count: config.front_opaque_pixel_count,
                    back_opaque_pixel_count: config.back_opaque_pixel_count,
                    last_error: None,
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
                data.started_at = Instant::now();
                data.front_opaque_pixel_count = config.front_opaque_pixel_count;
                data.back_opaque_pixel_count = config.back_opaque_pixel_count;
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
            }
            let title = format!(
                "z-pet native DComp pet surface spike f={} b={}",
                config.front_opaque_pixel_count, config.back_opaque_pixel_count
            );
            let _ = SetWindowTextW(*hwnd, PCWSTR(wide_null(&title).as_ptr()));
            let _ = ShowWindow(*hwnd, SW_SHOWNOACTIVATE);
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
        root.AddVisual(&back_child, true, Some(&front_reference))
            .map_err(|error| format!("root AddVisual(back): {error}"))?;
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
            flip_enabled: false,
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
        surface
            .EndDraw()
            .map_err(|error| format!("DComp surface EndDraw: {error}"))?;
        Ok(())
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
        let Some(engine) = data.engine.as_ref() else {
            return;
        };
        if !engine.flip_enabled {
            if let Err(error) = engine.dcomp_device.Commit() {
                data.last_error = Some(format!("DComp static commit failed: {error}"));
            }
            return;
        }

        let elapsed_ms = data.started_at.elapsed().as_millis() as f32;
        let duration_ms = data.flip_duration_ms.max(1) as f32;
        let phase = (elapsed_ms % duration_ms) / duration_ms;
        let angle = ease_in_out_sine(phase) * 180.0;
        let center_x = data.width as f32 / 2.0;
        let center_y = data.height as f32 / 2.0;
        let depth = (data.width.max(data.height) as f32 * 2.35).max(320.0);

        let front_matrix = flip_matrix(center_x, center_y, angle, depth);
        let back_matrix = flip_matrix(center_x, center_y, angle + 180.0, depth);
        if let Err(error) = engine.front_visual.SetTransform2(&front_matrix) {
            data.last_error = Some(format!("DComp front transform failed: {error}"));
            return;
        }
        if let Err(error) = engine.back_visual.SetTransform2(&back_matrix) {
            data.last_error = Some(format!("DComp back transform failed: {error}"));
            return;
        }
        if let Err(error) = engine.dcomp_device.Commit() {
            data.last_error = Some(format!("DComp commit failed: {error}"));
        } else {
            data.last_error = None;
        }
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
            NativePetSurfaceSnapshot {
                supported: true,
                visible: true,
                frame_count: 2,
                width: data.width,
                height: data.height,
                x,
                y,
                current_frame_index: if data.started_at.elapsed().as_millis()
                    % (data.flip_duration_ms.max(1) as u128)
                    < (data.flip_duration_ms.max(1) as u128 / 2)
                {
                    0
                } else {
                    1
                },
                right_click_count: data.right_click_count,
                front_opaque_pixel_count: Some(data.front_opaque_pixel_count),
                back_opaque_pixel_count: Some(data.back_opaque_pixel_count),
                last_error: data.last_error.clone(),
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
    }
}

#[cfg(target_os = "windows")]
pub(crate) use windows_surface::{
    close_native_pet_dcomp_surface_spike, open_native_pet_dcomp_surface_spike,
    read_native_pet_dcomp_surface_spike_snapshot,
};
