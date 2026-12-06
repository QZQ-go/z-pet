use super::policy;
use tauri::AppHandle;

/// ZP-2026-0195.7：隔离聊天历史 E2E 的合成历史播种通道。
///
/// WebView 写历史命令已退役，宿主（turn host）是聊天消息历史的唯一写者；
/// 本命令只服务于 `ZPET_E2E_HISTORY_SEED=1` 的隔离 E2E 运行：载荷只允许
/// 合成的 legacy 风格会话（无 Pi 绑定），普通运行一律拒绝，保持惰性。
#[tauri::command]
pub(crate) fn e2e_seed_chat_history(
    window: tauri::WebviewWindow,
    payload: String,
) -> Result<(), String> {
    policy::require_command_window(&window, "e2e_seed_chat_history")?;
    if !history_seed_enabled(std::env::var("ZPET_E2E_HISTORY_SEED")) {
        return Err("e2e-history-seed-disabled".to_owned());
    }
    if payload.len() > 1_048_576 {
        return Err("e2e-history-seed-too-large".to_owned());
    }
    let sessions: Vec<crate::commands::chat_database::E2eSeedChatSession> =
        serde_json::from_str(&payload).map_err(|_| "e2e-history-seed-invalid".to_owned())?;
    crate::commands::chat_database::seed_legacy_chat_history(&sessions)
}

/// The gate is a pure predicate on the env read so tests never mutate process
/// environment; only the literal "1" enables seeding.
fn history_seed_enabled(value: Result<String, std::env::VarError>) -> bool {
    value.as_deref() == Ok("1")
}

#[cfg(test)]
mod e2e_seed_tests {
    use super::*;

    #[test]
    fn history_seed_gate_stays_closed_by_default() {
        assert!(!history_seed_enabled(Err(std::env::VarError::NotPresent)));
        assert!(!history_seed_enabled(Ok(String::new())));
        assert!(!history_seed_enabled(Ok("true".to_string())));
        assert!(!history_seed_enabled(Ok("0".to_string())));
        assert!(history_seed_enabled(Ok("1".to_string())));
    }
}

/// ZP-2026-0069：隔离 E2E 的结果通道。
///
/// E2E view（`?view=e2e-preferences`，由 `ZPET_PREFERENCES_E2E=1` 激活导航）
/// 完成断言采集后调用本命令：以固定前缀打印到 stdout 供编排脚本捕获；
/// `ZPET_E2E_EXIT=1` 时随后退出进程，使脚本无需强杀。
///
/// ZP-2026-0093：只有主窗口的上报会触发退出；发行 E2E 的二级窗口
/// （pet-chat / pet-console 标签的 observe 角色）也经此通道打印诊断行，
/// 但不得在主窗口聚合完成前终止进程。
///
/// 输出只含 E2E view 自己采集的低敏摘要（revision、套组数、activeSuiteId、
/// 提交结果状态），不打印绝对路径、正文或凭据。
#[tauri::command]
pub(crate) async fn e2e_report_result(
    app_handle: AppHandle,
    window: tauri::WebviewWindow,
    payload: String,
) -> Result<(), String> {
    if payload.len() <= 4096 {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) {
            if value["captureOnly"] == true {
                #[cfg(all(debug_assertions, target_os = "macos"))]
                return capture_own_view(&window, &value).await;
                #[cfg(not(all(debug_assertions, target_os = "macos")))]
                return Err("e2e-own-view-capture-unavailable".to_owned());
            }
        }
    }
    println!("ZPET_E2E_RESULT:{}", payload);

    // Windows GUI binaries do not provide a reliable stdout pipe to the
    // parent process. The Windows WebView acceptance runner opts into this
    // explicit, low-sensitivity result file; normal application runs leave it
    // unset and retain the stdout behavior above.
    if let Ok(path) = std::env::var("ZPET_E2E_RESULT_FILE") {
        if let Err(error) = std::fs::write(path, &payload) {
            eprintln!("Failed to write E2E result file: {error}");
        }
    }

    if std::env::var("ZPET_E2E_EXIT").as_deref() == Ok("1") && window.label() == "main" {
        app_handle.exit(0);
    }
    Ok(())
}

/// Asynchronously snapshots only the invoking main WKWebView's page content.
/// This is neither a desktop capture nor proof of window-server composition.
#[cfg(all(debug_assertions, target_os = "macos"))]
async fn capture_own_view(
    window: &tauri::WebviewWindow,
    request: &serde_json::Value,
) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::AnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};
    use objc2_web_kit::WKWebView;
    use std::{cell::RefCell, io::Write};

    if window.label() != "main"
        || std::env::var("ZPET_E2E_OWN_VIEW_CAPTURE").as_deref() != Ok("1")
        || request.as_object().is_none_or(|object| object.len() != 2)
    {
        return Err("e2e-own-view-capture-disabled".to_owned());
    }
    let filename = match request["ownView"].as_str() {
        Some("activated-pet") => "activated-pet.png",
        Some("generated-pet") => "generated-pet.png",
        _ => return Err("e2e-own-view-capture-invalid".to_owned()),
    };
    // The native runner selects the report directory via its existing result
    // file environment. The caller cannot name paths or select other windows.
    let report = std::env::var_os("ZPET_E2E_RESULT_FILE")
        .map(std::path::PathBuf::from)
        .filter(|path| path.is_absolute())
        .ok_or_else(|| "e2e-report-directory-missing".to_owned())?;
    let directory = report
        .parent()
        .and_then(|path| path.canonicalize().ok())
        .filter(|path| path.is_dir())
        .ok_or_else(|| "e2e-report-directory-missing".to_owned())?;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |platform| {
            let pointer = platform.inner();
            if pointer.is_null() {
                let _ = sender.send(Err("e2e-own-view-missing".to_owned()));
                return;
            }
            // SAFETY: with_webview executes on its owning UI thread and the
            // macOS inner handle is this invoking window's WKWebView.
            let view: &WKWebView = unsafe { &*pointer.cast() };
            let rect = view.bounds();
            if !rect.size.width.is_finite()
                || !rect.size.height.is_finite()
                || rect.size.width <= 0.0
                || rect.size.height <= 0.0
                || rect.size.width > 4096.0
                || rect.size.height > 4096.0
            {
                let _ = sender.send(Err("e2e-own-view-invalid-size".to_owned()));
                return;
            }
            let sender = RefCell::new(Some(sender));
            let completion = RcBlock::new(move |image: *mut NSImage, failure: *mut NSError| {
                let Some(sender) = sender.borrow_mut().take() else {
                    return;
                };
                if sender.is_closed() {
                    return;
                }
                let result = (|| {
                    if !failure.is_null() || image.is_null() {
                        return Err("e2e-own-view-snapshot-failed".to_owned());
                    }
                    // SAFETY: WebKit supplies a valid NSImage for the duration of
                    // its completion block; TIFFRepresentation returns owned data.
                    let snapshot = unsafe { &*image };
                    let tiff = snapshot
                        .TIFFRepresentation()
                        .ok_or_else(|| "e2e-own-view-bitmap-unavailable".to_owned())?;
                    let bitmap = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &tiff)
                        .ok_or_else(|| "e2e-own-view-bitmap-unavailable".to_owned())?;
                    // SAFETY: the empty dictionary contains no mistyped encoding
                    // properties; AppKit retains the resulting immutable NSData.
                    let data = unsafe {
                        bitmap.representationUsingType_properties(
                            NSBitmapImageFileType::PNG,
                            &NSDictionary::new(),
                        )
                    }
                    .ok_or_else(|| "e2e-own-view-png-unavailable".to_owned())?;
                    if data.is_empty() || data.len() > 32 * 1024 * 1024 {
                        return Err("e2e-own-view-invalid-png".to_owned());
                    }
                    let png = data.to_vec();
                    let decoded =
                        image::load_from_memory_with_format(&png, image::ImageFormat::Png)
                            .map_err(|_| "e2e-own-view-invalid-png".to_owned())?;
                    if !decoded.to_rgba8().pixels().any(|pixel| pixel[3] > 8) {
                        // WebKit may return an empty compositing frame just
                        // after presenting/resizing. Do not publish it as proof.
                        return Err("e2e-own-view-empty-snapshot".to_owned());
                    }
                    let mut file = std::fs::OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(directory.join(filename))
                        .map_err(|_| "e2e-own-view-write-failed".to_owned())?;
                    file.write_all(&png)
                        .and_then(|_| file.sync_all())
                        .map_err(|_| "e2e-own-view-write-failed".to_owned())
                })();
                let _ = sender.send(result);
            });
            // SAFETY: typed block has WebKit's exact callback signature and is
            // heap allocated. WebKit copies this escaping block. None captures
            // only this web view's bounds with its default screen-update wait.
            unsafe {
                view.takeSnapshotWithConfiguration_completionHandler(None, &completion);
            }
        })
        .map_err(|_| "e2e-own-view-dispatch-failed".to_owned())?;
    tokio::time::timeout(std::time::Duration::from_secs(10), receiver)
        .await
        .map_err(|_| "e2e-own-view-timeout".to_owned())?
        .map_err(|_| "e2e-own-view-dispatch-failed".to_owned())?
}
