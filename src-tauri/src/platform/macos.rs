#[cfg(target_os = "macos")]
pub fn activate_native_app<R: tauri::Runtime>(
    app_handle: tauri::AppHandle<R>,
) -> Result<(), String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSApplication;

    app_handle
        .run_on_main_thread(|| {
            let mtm = MainThreadMarker::new()
                .expect("run_on_main_thread should execute on the main thread");
            let app = NSApplication::sharedApplication(mtm);
            #[allow(deprecated)]
            app.activateIgnoringOtherApps(true);
        })
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
pub fn activate_native_app<R: tauri::Runtime>(
    _app_handle: tauri::AppHandle<R>,
) -> Result<(), String> {
    Ok(())
}
