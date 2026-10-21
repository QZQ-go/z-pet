use tauri::AppHandle;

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
pub(crate) fn e2e_report_result(
    app_handle: AppHandle,
    window: tauri::Window,
    payload: String,
) {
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
}
