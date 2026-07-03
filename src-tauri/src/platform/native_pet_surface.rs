use crate::commands::native_pet_surface::{
    NativePetSurfaceOpenRequest, NativePetSurfacePlaybackMode, NativePetSurfaceSnapshot,
};

#[cfg(not(target_os = "windows"))]
pub(crate) fn open_native_pet_surface_spike(
    _app_handle: tauri::AppHandle,
    _request: NativePetSurfaceOpenRequest,
) -> Result<NativePetSurfaceSnapshot, String> {
    Err("Windows-only native pet surface spike is not supported on this platform".to_string())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn close_native_pet_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
    Ok(unsupported_snapshot())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn read_native_pet_surface_spike_snapshot() -> Result<NativePetSurfaceSnapshot, String> {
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
    use crate::platform::windowing::{open_or_focus_tool_window, ToolWindowKind};
    use base64::{engine::general_purpose, Engine as _};
    use std::{
        ffi::c_void,
        mem::{size_of, zeroed},
        ptr::{null, null_mut},
        sync::{mpsc, Mutex, OnceLock},
        thread,
        time::Duration,
    };
    use windows_sys::Win32::{
        Foundation::{GetLastError, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::{
            CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
            SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
            BLENDFUNCTION, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
        },
        System::LibraryLoader::GetModuleHandleW,
        UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture},
        UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
            GetWindowLongPtrW, GetWindowRect, KillTimer, PeekMessageW, PostThreadMessageW,
            RegisterClassW, SetTimer, SetWindowLongPtrW, SetWindowPos, SetWindowTextW, ShowWindow,
            TranslateMessage, UpdateLayeredWindow, CREATESTRUCTW, CS_HREDRAW, CS_VREDRAW,
            GWLP_USERDATA, HTCLIENT, HTTRANSPARENT, MSG, PM_NOREMOVE, SWP_NOSIZE, SWP_NOZORDER,
            SW_SHOWNOACTIVATE, ULW_ALPHA, WINDOW_EX_STYLE, WM_APP, WM_CREATE, WM_DESTROY,
            WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE, WM_NCCREATE, WM_NCDESTROY, WM_RBUTTONUP,
            WM_TIMER, WNDCLASSW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
        },
    };

    const CLASS_NAME: &str = "ZPetNativePetSurfaceSpike";
    const TIMER_ID: usize = 1;
    const WAKE_MESSAGE: u32 = WM_APP + 31;
    const MAX_FRAME_COUNT: usize = 72;
    const MAX_FRAME_DIMENSION: u32 = 2048;
    const MAX_FRAME_BYTES: usize = 2048 * 2048 * 4;
    const RIGHT_CLICK_DIAGNOSTIC_CATEGORY: &str = "native-pet-surface-spike-right-click";
    const RIGHT_CLICK_CONSOLE_ERROR_PREFIX: &str = "native pet surface console open failed";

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
        app_handle: tauri::AppHandle,
        x: i32,
        y: i32,
        frames: Vec<NativeFrameSource>,
        playback_mode: NativePetSurfacePlaybackMode,
        alpha_hit_test_threshold: u8,
    }

    #[derive(Debug)]
    struct NativeFrameSource {
        width: u32,
        height: u32,
        duration_ms: u32,
        bgra_premultiplied: Vec<u8>,
    }

    struct NativeFrame {
        width: u32,
        height: u32,
        duration_ms: u32,
        bgra_premultiplied: Vec<u8>,
        memory_dc: HDC,
        bitmap: HBITMAP,
        previous_object: HGDIOBJ,
    }

    struct NativeWindowData {
        frames: Vec<NativeFrame>,
        playback_mode: NativePetSurfacePlaybackMode,
        current_frame_index: usize,
        alpha_hit_test_threshold: u8,
        drag_offset_x: i32,
        drag_offset_y: i32,
        dragging: bool,
        right_click_count: u32,
        app_handle: tauri::AppHandle,
        last_error: Option<String>,
    }

    static CONTROLLER: OnceLock<Mutex<Option<SurfaceController>>> = OnceLock::new();

    pub(crate) fn open_native_pet_surface_spike(
        app_handle: tauri::AppHandle,
        request: NativePetSurfaceOpenRequest,
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let config = sanitize_open_request(app_handle, request)?;
        let controller = ensure_controller()?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Open(config, reply_tx))
            .map_err(|error| format!("native pet surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet surface thread did not reply: {error}"))?
    }

    pub(crate) fn close_native_pet_surface_spike() -> Result<NativePetSurfaceSnapshot, String> {
        let controller = ensure_controller()?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Close(reply_tx))
            .map_err(|error| format!("native pet surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet surface thread did not reply: {error}"))?
    }

    pub(crate) fn read_native_pet_surface_spike_snapshot(
    ) -> Result<NativePetSurfaceSnapshot, String> {
        let controller = ensure_controller()?;
        let (reply_tx, reply_rx) = mpsc::channel();
        controller
            .sender
            .send(SurfaceCommand::Snapshot(reply_tx))
            .map_err(|error| format!("native pet surface channel send failed: {error}"))?;
        wake_surface_thread(controller.thread_id);
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet surface thread did not reply: {error}"))?
    }

    fn ensure_controller() -> Result<SurfaceController, String> {
        let mutex = CONTROLLER.get_or_init(|| Mutex::new(None));
        let mut guard = mutex
            .lock()
            .map_err(|_| "native pet surface controller lock poisoned".to_string())?;

        if let Some(controller) = guard.as_ref() {
            return Ok(controller.clone());
        }

        let (command_tx, command_rx) = mpsc::channel::<SurfaceCommand>();
        let (thread_id_tx, thread_id_rx) = mpsc::channel::<u32>();
        thread::Builder::new()
            .name("z-pet-native-surface-spike".to_string())
            .spawn(move || run_surface_thread(command_rx, thread_id_tx))
            .map_err(|error| format!("native pet surface thread spawn failed: {error}"))?;

        let thread_id = thread_id_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("native pet surface thread id unavailable: {error}"))?;
        let controller = SurfaceController {
            sender: command_tx,
            thread_id,
        };
        *guard = Some(controller.clone());
        Ok(controller)
    }

    fn sanitize_open_request(
        app_handle: tauri::AppHandle,
        request: NativePetSurfaceOpenRequest,
    ) -> Result<SurfaceConfig, String> {
        if request.frames.is_empty() || request.frames.len() > MAX_FRAME_COUNT {
            return Err("Invalid native pet surface frame count".to_string());
        }

        let frames = sanitize_frame_inputs(request.frames)?;

        Ok(SurfaceConfig {
            app_handle,
            x: request.x.clamp(-100_000, 100_000),
            y: request.y.clamp(-100_000, 100_000),
            frames,
            playback_mode: request.playback_mode,
            alpha_hit_test_threshold: request.alpha_hit_test_threshold,
        })
    }

    fn sanitize_frame_inputs(
        frame_inputs: Vec<crate::commands::native_pet_surface::NativePetSurfaceFrameInput>,
    ) -> Result<Vec<NativeFrameSource>, String> {
        if frame_inputs.is_empty() || frame_inputs.len() > MAX_FRAME_COUNT {
            return Err("Invalid native pet surface frame count".to_string());
        }

        let mut frames = Vec::with_capacity(frame_inputs.len());
        let mut expected_size: Option<(u32, u32)> = None;
        for frame in frame_inputs {
            if frame.width == 0
                || frame.height == 0
                || frame.width > MAX_FRAME_DIMENSION
                || frame.height > MAX_FRAME_DIMENSION
            {
                return Err("Invalid native pet surface frame dimensions".to_string());
            }

            if let Some((width, height)) = expected_size {
                if frame.width != width || frame.height != height {
                    return Err("Invalid native pet surface mixed frame dimensions".to_string());
                }
            } else {
                expected_size = Some((frame.width, frame.height));
            }

            let bytes = general_purpose::STANDARD
                .decode(frame.rgba_base64.as_bytes())
                .map_err(|error| format!("Invalid native pet surface frame base64: {error}"))?;
            let expected_len = frame.width as usize * frame.height as usize * 4;
            if expected_len > MAX_FRAME_BYTES || bytes.len() != expected_len {
                return Err("Invalid native pet surface rgba frame length".to_string());
            }

            frames.push(NativeFrameSource {
                width: frame.width,
                height: frame.height,
                duration_ms: frame.duration_ms.clamp(16, 1000),
                bgra_premultiplied: rgba_to_premultiplied_bgra(&bytes),
            });
        }

        Ok(frames)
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

    fn run_surface_thread(
        command_rx: mpsc::Receiver<SurfaceCommand>,
        thread_id_tx: mpsc::Sender<u32>,
    ) {
        unsafe {
            let mut message: MSG = zeroed();
            PeekMessageW(&mut message, null_mut(), 0, 0, PM_NOREMOVE);
            let _ = thread_id_tx.send(windows_sys::Win32::System::Threading::GetCurrentThreadId());

            let mut hwnd: HWND = null_mut();
            loop {
                process_pending_commands(&command_rx, &mut hwnd);
                let result = GetMessageW(&mut message, null_mut(), 0, 0);
                if result <= 0 {
                    break;
                }
                if message.message == WAKE_MESSAGE {
                    continue;
                }
                TranslateMessage(&message);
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
                        if !(*hwnd).is_null() {
                            DestroyWindow(*hwnd);
                            *hwnd = null_mut();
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
            if (*hwnd).is_null() {
                register_window_class()?;
                let frames = create_cached_frames(config.frames)?;
                let data = Box::new(NativeWindowData {
                    frames,
                    playback_mode: config.playback_mode,
                    current_frame_index: 0,
                    alpha_hit_test_threshold: config.alpha_hit_test_threshold,
                    drag_offset_x: 0,
                    drag_offset_y: 0,
                    dragging: false,
                    right_click_count: 0,
                    app_handle: config.app_handle.clone(),
                    last_error: None,
                });
                let first = data
                    .frames
                    .first()
                    .ok_or_else(|| "Invalid native pet surface empty frame list".to_string())?;
                let first_width = first.width;
                let first_height = first.height;
                let data_ptr = Box::into_raw(data);
                *hwnd = CreateWindowExW(
                    (WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW) as WINDOW_EX_STYLE,
                    wide_null(CLASS_NAME).as_ptr(),
                    wide_null("z-pet native pet surface spike").as_ptr(),
                    WS_POPUP,
                    config.x,
                    config.y,
                    first_width as i32,
                    first_height as i32,
                    null_mut(),
                    null_mut(),
                    GetModuleHandleW(null()),
                    data_ptr.cast::<c_void>(),
                );

                if (*hwnd).is_null() {
                    let _ = Box::from_raw(data_ptr);
                    return Err(format!(
                        "native pet surface CreateWindowExW failed: {}",
                        GetLastError()
                    ));
                }
            } else {
                let frames = create_cached_frames(config.frames)?;
                let Some(data) = window_data_mut(*hwnd) else {
                    return Err("native pet surface window data missing".to_string());
                };
                data.frames = frames;
                data.playback_mode = config.playback_mode;
                data.current_frame_index = 0;
                data.alpha_hit_test_threshold = config.alpha_hit_test_threshold;
                let Some(first) = data.frames.first() else {
                    return Err("Invalid native pet surface empty frame list".to_string());
                };
                SetWindowPos(
                    *hwnd,
                    null_mut(),
                    config.x,
                    config.y,
                    first.width as i32,
                    first.height as i32,
                    SWP_NOZORDER,
                );
            }

            ShowWindow(*hwnd, SW_SHOWNOACTIVATE);
            update_layered_frame(*hwnd);
            restart_timer(*hwnd);
            Ok(())
        }
    }

    unsafe fn create_cached_frames(
        sources: Vec<NativeFrameSource>,
    ) -> Result<Vec<NativeFrame>, String> {
        let screen_dc = GetDC(null_mut());
        if screen_dc.is_null() {
            return Err("native pet surface failed to acquire screen device context".to_string());
        }

        let mut frames = Vec::with_capacity(sources.len());
        for source in sources {
            let memory_dc = CreateCompatibleDC(screen_dc);
            if memory_dc.is_null() {
                ReleaseDC(null_mut(), screen_dc);
                return Err("native pet surface failed to create frame device context".to_string());
            }

            let bitmap_info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: source.width as i32,
                    biHeight: -(source.height as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    ..zeroed()
                },
                ..zeroed()
            };
            let mut bits: *mut c_void = null_mut();
            let bitmap = CreateDIBSection(
                memory_dc,
                &bitmap_info,
                DIB_RGB_COLORS,
                &mut bits,
                null_mut(),
                0,
            );

            if bitmap.is_null() || bits.is_null() {
                DeleteDC(memory_dc);
                ReleaseDC(null_mut(), screen_dc);
                return Err("native pet surface failed to create cached frame bitmap".to_string());
            }

            std::ptr::copy_nonoverlapping(
                source.bgra_premultiplied.as_ptr(),
                bits.cast::<u8>(),
                source.bgra_premultiplied.len(),
            );
            let previous_object = SelectObject(memory_dc, bitmap);
            if previous_object.is_null() {
                DeleteObject(bitmap);
                DeleteDC(memory_dc);
                ReleaseDC(null_mut(), screen_dc);
                return Err("native pet surface failed to select cached frame bitmap".to_string());
            }

            frames.push(NativeFrame {
                width: source.width,
                height: source.height,
                duration_ms: source.duration_ms,
                bgra_premultiplied: source.bgra_premultiplied,
                memory_dc,
                bitmap,
                previous_object,
            });
        }

        ReleaseDC(null_mut(), screen_dc);
        Ok(frames)
    }

    unsafe fn register_window_class() -> Result<(), String> {
        static REGISTERED: OnceLock<()> = OnceLock::new();
        if REGISTERED.get().is_some() {
            return Ok(());
        }

        let class_name = wide_null(CLASS_NAME);
        let window_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(native_pet_surface_wnd_proc),
            hInstance: GetModuleHandleW(null()),
            lpszClassName: class_name.as_ptr(),
            ..zeroed()
        };

        if RegisterClassW(&window_class) == 0 {
            return Err(format!(
                "native pet surface RegisterClassW failed: {}",
                GetLastError()
            ));
        }

        let _ = REGISTERED.set(());
        Ok(())
    }

    unsafe extern "system" fn native_pet_surface_wnd_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match message {
            WM_NCCREATE => {
                let create_struct = lparam as *const CREATESTRUCTW;
                if !create_struct.is_null() {
                    let data = (*create_struct).lpCreateParams as *mut NativeWindowData;
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, data as isize);
                }
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            WM_CREATE => {
                update_layered_frame(hwnd);
                restart_timer(hwnd);
                0
            }
            WM_TIMER => {
                if wparam == TIMER_ID {
                    advance_frame(hwnd);
                    restart_timer(hwnd);
                }
                0
            }
            WM_LBUTTONDOWN => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.dragging = true;
                    data.drag_offset_x = low_word_i16(lparam) as i32;
                    data.drag_offset_y = high_word_i16(lparam) as i32;
                    SetCapture(hwnd);
                }
                0
            }
            WM_MOUSEMOVE => {
                if let Some(data) = window_data_mut(hwnd) {
                    if data.dragging {
                        let mut rect: RECT = zeroed();
                        if GetWindowRect(hwnd, &mut rect) != 0 {
                            let screen_x = low_word_i16(lparam) as i32 + rect.left;
                            let screen_y = high_word_i16(lparam) as i32 + rect.top;
                            SetWindowPos(
                                hwnd,
                                null_mut(),
                                screen_x - data.drag_offset_x,
                                screen_y - data.drag_offset_y,
                                0,
                                0,
                                SWP_NOSIZE | SWP_NOZORDER,
                            );
                        }
                    }
                }
                0
            }
            WM_LBUTTONUP => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.dragging = false;
                }
                ReleaseCapture();
                0
            }
            WM_RBUTTONUP => {
                if let Some(data) = window_data_mut(hwnd) {
                    data.right_click_count = data.right_click_count.saturating_add(1);
                    update_window_title(hwnd, data.right_click_count);
                    if let Err(error) = open_or_focus_tool_window(
                        &data.app_handle,
                        native_pet_surface_right_click_tool_window(),
                    ) {
                        data.last_error = Some(native_pet_surface_console_error(&error));
                        crate::commands::diagnostics::append_native_diagnostic_event(
                            RIGHT_CLICK_DIAGNOSTIC_CATEGORY,
                            "warn",
                            &error,
                        );
                    }
                }
                0
            }
            windows_sys::Win32::UI::WindowsAndMessaging::WM_NCHITTEST => {
                if point_hits_opaque_pixel(hwnd, lparam) {
                    HTCLIENT as LRESULT
                } else {
                    HTTRANSPARENT as LRESULT
                }
            }
            WM_DESTROY => {
                KillTimer(hwnd, TIMER_ID);
                0
            }
            WM_NCDESTROY => {
                let data_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut NativeWindowData;
                if !data_ptr.is_null() {
                    let _ = Box::from_raw(data_ptr);
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                }
                DefWindowProcW(hwnd, message, wparam, lparam)
            }
            _ => DefWindowProcW(hwnd, message, wparam, lparam),
        }
    }

    unsafe fn restart_timer(hwnd: HWND) {
        let duration = window_data_mut(hwnd)
            .and_then(|data| data.frames.get(data.current_frame_index))
            .map(|frame| frame.duration_ms)
            .unwrap_or(100);
        KillTimer(hwnd, TIMER_ID);
        SetTimer(hwnd, TIMER_ID, duration, None);
    }

    unsafe fn advance_frame(hwnd: HWND) {
        if let Some(data) = window_data_mut(hwnd) {
            if !data.frames.is_empty() {
                data.current_frame_index = next_frame_index(
                    data.current_frame_index,
                    data.frames.len(),
                    data.playback_mode,
                );
            }
        }
        update_layered_frame(hwnd);
    }

    fn next_frame_index(
        current_frame_index: usize,
        frame_count: usize,
        playback_mode: NativePetSurfacePlaybackMode,
    ) -> usize {
        if frame_count == 0 {
            return 0;
        }

        match playback_mode {
            NativePetSurfacePlaybackMode::Loop => (current_frame_index + 1) % frame_count,
            NativePetSurfacePlaybackMode::OnceHoldLast => {
                (current_frame_index + 1).min(frame_count - 1)
            }
        }
    }

    unsafe fn update_layered_frame(hwnd: HWND) {
        let Some(data) = window_data_mut(hwnd) else {
            return;
        };
        let Some(frame) = data.frames.get(data.current_frame_index) else {
            return;
        };

        let screen_dc = GetDC(null_mut());
        if screen_dc.is_null() {
            data.last_error =
                Some("native pet surface failed to acquire screen device context".to_string());
            return;
        }

        let mut rect: RECT = zeroed();
        GetWindowRect(hwnd, &mut rect);
        let destination = POINT {
            x: rect.left,
            y: rect.top,
        };
        let source = POINT { x: 0, y: 0 };
        let size = windows_sys::Win32::Foundation::SIZE {
            cx: frame.width as i32,
            cy: frame.height as i32,
        };
        let blend = BLENDFUNCTION {
            BlendOp: AC_SRC_OVER as u8,
            BlendFlags: 0,
            SourceConstantAlpha: 255,
            AlphaFormat: AC_SRC_ALPHA as u8,
        };

        if UpdateLayeredWindow(
            hwnd,
            screen_dc,
            &destination,
            &size,
            frame.memory_dc,
            &source,
            0,
            &blend,
            ULW_ALPHA,
        ) == 0
        {
            data.last_error = Some(format!(
                "native pet surface UpdateLayeredWindow failed: {}",
                GetLastError()
            ));
        } else {
            data.last_error = None;
        }

        ReleaseDC(null_mut(), screen_dc);
    }

    unsafe fn update_window_title(hwnd: HWND, right_click_count: u32) {
        let title = format!("z-pet native pet surface spike rc={right_click_count}");
        let wide_title = wide_null(&title);
        SetWindowTextW(hwnd, wide_title.as_ptr());
    }

    unsafe fn point_hits_opaque_pixel(hwnd: HWND, lparam: LPARAM) -> bool {
        let Some(data) = window_data_mut(hwnd) else {
            return false;
        };
        let Some(frame) = data.frames.get(data.current_frame_index) else {
            return false;
        };
        let mut rect: RECT = zeroed();
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return true;
        }

        let screen_x = low_word_i16(lparam) as i32;
        let screen_y = high_word_i16(lparam) as i32;
        let x = screen_x - rect.left;
        let y = screen_y - rect.top;
        if x < 0 || y < 0 || x >= frame.width as i32 || y >= frame.height as i32 {
            return false;
        }

        let index = ((y as u32 * frame.width + x as u32) as usize * 4) + 3;
        frame.bgra_premultiplied.get(index).copied().unwrap_or(0) >= data.alpha_hit_test_threshold
    }

    unsafe fn window_data_mut(hwnd: HWND) -> Option<&'static mut NativeWindowData> {
        let data_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut NativeWindowData;
        if data_ptr.is_null() {
            None
        } else {
            Some(&mut *data_ptr)
        }
    }

    fn snapshot_for(hwnd: HWND) -> NativePetSurfaceSnapshot {
        if hwnd.is_null() {
            return empty_snapshot();
        }

        unsafe {
            let mut rect: RECT = zeroed();
            let (x, y) = if GetWindowRect(hwnd, &mut rect) != 0 {
                (rect.left, rect.top)
            } else {
                (0, 0)
            };
            let Some(data) = window_data_mut(hwnd) else {
                return NativePetSurfaceSnapshot {
                    last_error: Some("native pet surface window data missing".to_string()),
                    ..empty_snapshot()
                };
            };
            let first = data.frames.first();
            NativePetSurfaceSnapshot {
                supported: true,
                visible: true,
                frame_count: data.frames.len(),
                width: first.map(|frame| frame.width).unwrap_or(0),
                height: first.map(|frame| frame.height).unwrap_or(0),
                x,
                y,
                current_frame_index: data.current_frame_index,
                right_click_count: data.right_click_count,
                front_opaque_pixel_count: None,
                back_opaque_pixel_count: None,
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
            let _ = PostThreadMessageW(thread_id, WAKE_MESSAGE, 0, 0);
        }
    }

    fn wide_null(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn low_word_i16(value: LPARAM) -> i16 {
        (value as u32 & 0xffff) as u16 as i16
    }

    fn high_word_i16(value: LPARAM) -> i16 {
        ((value as u32 >> 16) & 0xffff) as u16 as i16
    }

    fn native_pet_surface_right_click_tool_window() -> ToolWindowKind {
        ToolWindowKind::Console
    }

    fn native_pet_surface_console_error(error: &str) -> String {
        format!("{RIGHT_CLICK_CONSOLE_ERROR_PREFIX}: {error}")
    }

    impl Clone for SurfaceController {
        fn clone(&self) -> Self {
            Self {
                sender: self.sender.clone(),
                thread_id: self.thread_id,
            }
        }
    }

    impl Drop for NativeFrame {
        fn drop(&mut self) {
            unsafe {
                if !self.memory_dc.is_null() {
                    if !self.previous_object.is_null() {
                        SelectObject(self.memory_dc, self.previous_object);
                    }
                    if !self.bitmap.is_null() {
                        DeleteObject(self.bitmap);
                    }
                    DeleteDC(self.memory_dc);
                }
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
        fn rejects_mixed_frame_sizes() {
            let one_pixel = general_purpose::STANDARD.encode([255u8, 0, 0, 255].as_slice());
            assert!(sanitize_frame_inputs(vec![
                crate::commands::native_pet_surface::NativePetSurfaceFrameInput {
                    width: 1,
                    height: 1,
                    duration_ms: 30,
                    rgba_base64: one_pixel.clone(),
                },
                crate::commands::native_pet_surface::NativePetSurfaceFrameInput {
                    width: 2,
                    height: 1,
                    duration_ms: 30,
                    rgba_base64: one_pixel,
                },
            ])
            .expect_err("mixed sizes should fail")
            .contains("mixed frame dimensions"));
        }

        #[test]
        fn right_click_entry_targets_console_tool_window() {
            assert_eq!(
                native_pet_surface_right_click_tool_window(),
                ToolWindowKind::Console,
            );
        }

        #[test]
        fn right_click_error_summary_uses_low_sensitive_context() {
            assert_eq!(
                RIGHT_CLICK_DIAGNOSTIC_CATEGORY,
                "native-pet-surface-spike-right-click",
            );
            assert_eq!(
                native_pet_surface_console_error("open failed"),
                "native pet surface console open failed: open failed",
            );
        }

        #[test]
        fn loop_playback_wraps_to_the_first_frame() {
            assert_eq!(next_frame_index(0, 3, NativePetSurfacePlaybackMode::Loop), 1);
            assert_eq!(next_frame_index(2, 3, NativePetSurfacePlaybackMode::Loop), 0);
        }

        #[test]
        fn once_hold_last_playback_stays_on_the_final_frame() {
            assert_eq!(
                next_frame_index(0, 3, NativePetSurfacePlaybackMode::OnceHoldLast),
                1,
            );
            assert_eq!(
                next_frame_index(2, 3, NativePetSurfacePlaybackMode::OnceHoldLast),
                2,
            );
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) use windows_surface::{
    close_native_pet_surface_spike, open_native_pet_surface_spike,
    read_native_pet_surface_spike_snapshot,
};
