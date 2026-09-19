use tauri::Runtime;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller3;
use windows::core::Interface;

fn is_pet_canvas(label: &str) -> bool {
    matches!(label, "main" | "pet-resize-editor")
}

fn report_scale_failure(error: impl std::fmt::Display) {
    crate::commands::diagnostics::append_native_diagnostic_event(
        "pet-canvas-scale-sync-failed",
        "warn",
        &error.to_string(),
    );
}

pub(super) fn sync_pet_canvas_scale<R: Runtime>(webview: &tauri::Webview<R>) {
    if !is_pet_canvas(webview.label()) {
        return;
    }
    match webview.window().scale_factor() {
        Ok(scale) => apply_pet_canvas_scale(webview, scale),
        Err(error) => report_scale_failure(error),
    }
}

pub(super) fn apply_pet_canvas_scale<R: Runtime>(webview: &tauri::Webview<R>, scale: f64) {
    if !is_pet_canvas(webview.label()) {
        return;
    }
    // The pet and resize canvases use CSS pixels as native logical coordinates.
    // WebView2's automatic rasterization also multiplies Windows text scaling
    // (e.g. 150% display * 110% text = 165%), breaking hit tests and menu resize
    // acknowledgement. Own this scale for these canvases and follow Tauri's DPI
    // events. Text-oriented tool windows retain WebView2's accessibility scaling.
    let result = webview.with_webview(move |platform_webview| {
        let apply = || -> windows::core::Result<()> {
            let controller = platform_webview.controller();
            let controller3 = controller.cast::<ICoreWebView2Controller3>()?;
            // SAFETY: with_webview runs on the UI thread that owns the controller.
            unsafe {
                controller3.SetShouldDetectMonitorScaleChanges(false)?;
                controller3.SetRasterizationScale(scale)?;
                controller.SetZoomFactor(1.0)?;
            }
            Ok(())
        };
        if let Err(error) = apply() {
            report_scale_failure(error);
        }
    });
    if let Err(error) = result {
        report_scale_failure(error);
    }
}
