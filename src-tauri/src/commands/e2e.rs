use tauri::AppHandle;

/// ZP-2026-0069：隔离 E2E 的结果通道。
///
/// E2E view（`?view=e2e-preferences`，由 `ZPET_PREFERENCES_E2E=1` 激活导航）
/// 完成断言采集后调用本命令：以固定前缀打印到 stdout 供编排脚本捕获；
/// `ZPET_E2E_EXIT=1` 时随后退出进程，使脚本无需强杀。
///
/// 输出只含 E2E view 自己采集的低敏摘要（revision、套组数、activeSuiteId、
/// 提交结果状态），不打印绝对路径、正文或凭据。
#[tauri::command]
pub(crate) fn e2e_report_result(
    app_handle: AppHandle,
    payload: String,
) {
    println!("ZPET_E2E_RESULT:{}", payload);

    if std::env::var("ZPET_E2E_EXIT").as_deref() == Ok("1") {
        app_handle.exit(0);
    }
}
