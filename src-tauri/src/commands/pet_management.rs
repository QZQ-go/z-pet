//! 外部桌宠管理通道（ZP-2026-0155）。
//!
//! 与安装投递（`install_jobs`）同构的窄管理通道：外部 CLI 只向本实例发布的
//! 管理投递区写入版本化 request；运行中的应用有界扫描、校验后受理为 pending，
//! 由 main WebView 的管理执行器认领执行；查询结果写 responses（有界保留），
//! 写操作终态写 receipts（首版不淘汰）。客户端不写 canonical、回执或成功证据。
//!
//! 目录事件唤醒运行中的 main 执行器，启动对账和低频补扫覆盖漏通知。
//! 投递绑定运行代次（runEpoch）：重启后旧代次投递一律拒绝受理。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use super::install_jobs::{is_valid_id, job_root, read_instance_id};
use super::{diagnostics, policy};

mod inbox_watcher;

const MANAGEMENT_SCHEMA_VERSION: u8 = 1;
const MANAGEMENT_PROTOCOL_VERSION: u64 = 1;

/// 磁盘布局（AppLocalData 下）：
/// `<management>/run.json`、`executor.json`、`inbox/<id>/request.json`、
/// `pending/<id>.json`、`responses/<id>.json`、`receipts/<operationId>.json`。
const MANAGEMENT_DIRECTORY: &str = "management";

const MAX_REQUEST_BYTES: usize = 16 * 1024;
const MAX_RESULT_BYTES: usize = 64 * 1024;
const MAX_PENDING_WRITES: usize = 16;
const MAX_PENDING_QUERIES: usize = 16;
const RESPONSES_RETAINED: usize = 32;

/// 当前受理的命令白名单（阶段 C 起包含写命令；写命令必须携带 operationId，
/// 删除和恢复还需 expectedRevision，详见 `validate_inbox_request`）。
const SUPPORTED_COMMANDS: [&str; 6] = [
    "suite-list",
    "suite-show",
    "suite-delete-preview",
    "suite-activate",
    "suite-delete",
    "suite-restore",
];
const WRITE_COMMANDS: [&str; 3] = ["suite-activate", "suite-delete", "suite-restore"];

const MANAGEMENT_PENDING_EVENT: &str = "management-pending";

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn management_root(app: &AppHandle) -> Result<PathBuf, String> {
    crate::profile::app_support::local_data_dir(app)
        .map(|path| path.join(MANAGEMENT_DIRECTORY))
        .map_err(|_| "management-root-unavailable".to_owned())
}

fn inbox_directory(root: &Path) -> PathBuf {
    root.join("inbox")
}

fn pending_directory(root: &Path) -> PathBuf {
    root.join("pending")
}

fn responses_directory(root: &Path) -> PathBuf {
    root.join("responses")
}

fn receipts_directory(root: &Path) -> PathBuf {
    root.join("receipts")
}

fn valid_suite_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 160
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-')
        })
}

fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "io-error".to_owned())?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|_| "io-error".to_owned())?;
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&temporary, &bytes).map_err(|_| "io-error".to_owned())?;
    fs::rename(&temporary, path).map_err(|_| {
        let _ = fs::remove_file(&temporary);
        "io-error".to_owned()
    })
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct RunEpoch {
    schema_version: u8,
    run_epoch: u64,
    updated_at: u64,
}

fn read_run_epoch(root: &Path) -> u64 {
    fs::read(root.join("run.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<RunEpoch>(&bytes).ok())
        .map(|record| record.run_epoch)
        .unwrap_or(0)
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ExecutorRegistration {
    executor_id: String,
    epoch: u64,
    updated_at: u64,
}

fn read_executor(root: &Path) -> Option<ExecutorRegistration> {
    fs::read(root.join("executor.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
struct RequestCore {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    suite_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    expected_revision: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    created_at: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ManagementPending {
    schema_version: u8,
    request_id: String,
    kind: String,
    command: String,
    instance_id: String,
    request: RequestCore,
    status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    executor_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    execution_epoch: Option<u64>,
    received_at: u64,
    updated_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ManagementClaimed {
    request_id: String,
    kind: String,
    command: String,
    operation_id: Option<String>,
    suite_id: Option<String>,
    expected_revision: Option<u64>,
    execution_epoch: u64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ManagementInboxRequest {
    schema_version: u8,
    command: String,
    instance_id: String,
    run_epoch: u64,
    #[serde(default)]
    operation_id: Option<String>,
    #[serde(default)]
    suite_id: Option<String>,
    #[serde(default)]
    expected_revision: Option<u64>,
    #[serde(default)]
    created_at: Option<u64>,
}

/// 受理前的请求校验结果（不含实例与代次，这两项由调用方持有事实）。
#[derive(Clone, Debug, PartialEq)]
enum ValidatedRequest {
    Query {
        command: String,
        suite_id: Option<String>,
    },
    Write {
        command: String,
        operation_id: String,
        suite_id: String,
        expected_revision: Option<u64>,
    },
}

/// 纯校验：命令白名单、字段形状与 per-command 参数约束。
fn validate_inbox_request(request: &ManagementInboxRequest) -> Result<ValidatedRequest, String> {
    if request.schema_version != MANAGEMENT_SCHEMA_VERSION {
        return Err("unsupported-protocol".to_owned());
    }

    let is_query = SUPPORTED_COMMANDS.contains(&request.command.as_str())
        && !WRITE_COMMANDS.contains(&request.command.as_str());
    let is_write = WRITE_COMMANDS.contains(&request.command.as_str());
    if !is_query && !is_write {
        return Err("unsupported-command".to_owned());
    }

    if let Some(suite_id) = request.suite_id.as_deref() {
        if !valid_suite_id(suite_id) {
            return Err("invalid-arguments".to_owned());
        }
    }
    if let Some(operation_id) = request.operation_id.as_deref() {
        if !is_valid_id(operation_id) {
            return Err("invalid-arguments".to_owned());
        }
    }

    match request.command.as_str() {
        "suite-list" => {
            if request.suite_id.is_some() || request.operation_id.is_some() {
                return Err("invalid-arguments".to_owned());
            }
            Ok(ValidatedRequest::Query {
                command: request.command.clone(),
                suite_id: None,
            })
        }
        "suite-show" | "suite-delete-preview" => {
            let suite_id = request
                .suite_id
                .clone()
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            if request.operation_id.is_some() {
                return Err("invalid-arguments".to_owned());
            }
            Ok(ValidatedRequest::Query {
                command: request.command.clone(),
                suite_id: Some(suite_id),
            })
        }
        "suite-activate" => {
            let operation_id = request
                .operation_id
                .clone()
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            let suite_id = request
                .suite_id
                .clone()
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            if request.expected_revision.is_some() {
                return Err("invalid-arguments".to_owned());
            }
            Ok(ValidatedRequest::Write {
                command: request.command.clone(),
                operation_id,
                suite_id,
                expected_revision: None,
            })
        }
        "suite-delete" | "suite-restore" => {
            let operation_id = request
                .operation_id
                .clone()
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            let suite_id = request
                .suite_id
                .clone()
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            let expected_revision = request
                .expected_revision
                .ok_or_else(|| "invalid-arguments".to_owned())?;
            Ok(ValidatedRequest::Write {
                command: request.command.clone(),
                operation_id,
                suite_id,
                expected_revision: Some(expected_revision),
            })
        }
        _ => Err("unsupported-command".to_owned()),
    }
}

fn all_pending(root: &Path) -> Vec<ManagementPending> {
    let Ok(entries) = fs::read_dir(pending_directory(root)) else {
        return Vec::new();
    };
    let mut pending: Vec<ManagementPending> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let request_id = name.strip_suffix(".json")?;
            if !is_valid_id(request_id) {
                return None;
            }
            fs::read(pending_directory(root).join(format!("{request_id}.json")))
                .ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        })
        .collect();
    pending.sort_by(|left, right| {
        left.received_at
            .cmp(&right.received_at)
            .then_with(|| left.request_id.cmp(&right.request_id))
    });
    pending
}

fn write_pending(root: &Path, record: &ManagementPending) -> Result<(), String> {
    if !is_valid_id(&record.request_id) {
        return Err("invalid-request-id".to_owned());
    }
    write_json_atomic(
        &pending_directory(root).join(format!("{}.json", record.request_id)),
        record,
    )
}

fn remove_pending(root: &Path, request_id: &str) {
    if is_valid_id(request_id) {
        let _ = fs::remove_file(pending_directory(root).join(format!("{request_id}.json")));
    }
}

fn write_response_file(root: &Path, request_id: &str, response: &Value) -> Result<(), String> {
    if !is_valid_id(request_id) {
        return Err("invalid-request-id".to_owned());
    }
    let bytes = serde_json::to_vec(response).map_err(|_| "io-error".to_owned())?;
    if bytes.len() > MAX_RESULT_BYTES {
        return Err("result-too-large".to_owned());
    }
    write_json_atomic(
        &responses_directory(root).join(format!("{request_id}.json")),
        &response,
    )?;
    prune_responses(root);
    Ok(())
}

/// responses 有界保留：按修改时间保留最近 N 份，超出的最旧响应删除。
fn prune_responses(root: &Path) {
    let Ok(entries) = fs::read_dir(responses_directory(root)) else {
        return;
    };
    let mut files: Vec<(std::time::SystemTime, String, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let modified = fs::metadata(&path).ok()?.modified().ok()?;
            let name = entry.file_name().to_string_lossy().into_owned();
            Some((modified, name, path))
        })
        .collect();
    if files.len() <= RESPONSES_RETAINED {
        return;
    }
    files.sort_by(|left, right| left.0.cmp(&right.0).then_with(|| left.1.cmp(&right.1)));
    let overflow = files.len() - RESPONSES_RETAINED;
    for (_, _, path) in files.into_iter().take(overflow) {
        let _ = fs::remove_file(path);
    }
}

fn write_receipt_file(root: &Path, operation_id: &str, receipt: &Value) -> Result<(), String> {
    if !is_valid_id(operation_id) {
        return Err("invalid-operation-id".to_owned());
    }
    let bytes = serde_json::to_vec(receipt).map_err(|_| "io-error".to_owned())?;
    if bytes.len() > MAX_RESULT_BYTES {
        return Err("result-too-large".to_owned());
    }
    write_json_atomic(
        &receipts_directory(root).join(format!("{operation_id}.json")),
        receipt,
    )
}

fn read_receipt(root: &Path, operation_id: &str) -> Option<Value> {
    if !is_valid_id(operation_id) {
        return None;
    }
    fs::read(receipts_directory(root).join(format!("{operation_id}.json")))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
}

fn error_response(instance_id: &str, command: &str, code: &str) -> Value {
    json!({
        "schemaVersion": MANAGEMENT_SCHEMA_VERSION,
        "instanceId": instance_id,
        "command": command,
        "status": "failed",
        "code": code,
    })
}

/// 校验并受理一个 inbox 投递。返回是否产生了新的 pending（需要唤醒执行器）。
/// instance/epoch 事实由调用方提供，便于内核在无 AppHandle 的测试中复用。
fn accept_inbox_entry(
    root: &Path,
    directory: &Path,
    instance_id: &str,
    current_epoch: u64,
) -> Result<bool, String> {
    let request_id = directory
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();

    let marker = directory.join("request.json");
    let metadata = match fs::metadata(&marker) {
        Ok(metadata) => metadata,
        Err(_) => return Ok(false),
    };
    let raw_bytes = fs::read(&marker).map_err(|_| "io-error".to_owned())?;
    // 宽松解析出 command 用于错误响应；严格结构随后校验。
    let loose: Value =
        serde_json::from_slice(&raw_bytes).map_err(|_| "invalid-request".to_owned())?;
    let reported_command = loose
        .get("command")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_owned();

    let reject = |code: &str| -> Result<bool, String> {
        let response = error_response(instance_id, &reported_command, code);
        write_response_file(root, &request_id, &response)?;
        let _ = fs::remove_dir_all(directory);
        Ok(false)
    };

    if metadata.len() == 0 || raw_bytes.len() > MAX_REQUEST_BYTES {
        return reject("invalid-request");
    }
    let request: ManagementInboxRequest =
        serde_json::from_slice(&raw_bytes).map_err(|_| "invalid-request".to_owned())?;

    if request.instance_id != instance_id {
        return reject("instance-identity-mismatch");
    }
    if request.run_epoch != current_epoch {
        return reject("stale-generation");
    }
    let validated = match validate_inbox_request(&request) {
        Ok(validated) => validated,
        Err(code) => return reject(&code),
    };

    let is_write = matches!(validated, ValidatedRequest::Write { .. });

    // 查询幂等：已应答或已受理的投递直接清掉，客户端重读响应 / 回执文件。
    if !is_write
        && (responses_directory(root)
            .join(format!("{request_id}.json"))
            .is_file()
            || pending_directory(root)
                .join(format!("{request_id}.json"))
                .is_file())
    {
        let _ = fs::remove_dir_all(directory);
        return Ok(false);
    }

    let (kind, request_core, capacity, command) = match &validated {
        ValidatedRequest::Query { command, suite_id } => (
            "query",
            RequestCore {
                suite_id: suite_id.clone(),
                expected_revision: None,
                created_at: request.created_at,
            },
            MAX_PENDING_QUERIES,
            command.clone(),
        ),
        ValidatedRequest::Write {
            command,
            suite_id,
            expected_revision,
            ..
        } => (
            "write",
            RequestCore {
                suite_id: Some(suite_id.clone()),
                expected_revision: *expected_revision,
                created_at: request.created_at,
            },
            MAX_PENDING_WRITES,
            command.clone(),
        ),
    };

    let kind_count = all_pending(root)
        .iter()
        .filter(|record| record.kind == kind)
        .count();
    if kind_count >= capacity {
        return reject("management-unavailable");
    }

    // 写命令身份对账：既有回执或既有受理记录必须与本次请求完全一致，
    // 不一致按 operation-identity-mismatch 拒绝，不覆盖原始记录。
    if let ValidatedRequest::Write { operation_id, .. } = &validated {
        let identity_matches = |core: &RequestCore| {
            core.suite_id == request_core.suite_id
                && core.expected_revision == request_core.expected_revision
        };

        if let Some(receipt) = read_receipt(root, operation_id) {
            let receipt_request = receipt.get("request").cloned().unwrap_or(Value::Null);
            let matches = receipt_request.get("suiteId").and_then(Value::as_str)
                == request_core.suite_id.as_deref()
                && receipt_request
                    .get("expectedRevision")
                    .and_then(Value::as_u64)
                    == request_core.expected_revision;
            if !matches {
                return reject("operation-identity-mismatch");
            }
            let response = json!({
                "schemaVersion": MANAGEMENT_SCHEMA_VERSION,
                "instanceId": instance_id,
                "command": command,
                "status": "ok",
                "code": "receipt-available",
                "operationId": operation_id,
            });
            write_response_file(root, &request_id, &response)?;
            let _ = fs::remove_dir_all(directory);
            return Ok(false);
        }

        if is_valid_id(operation_id) {
            if let Ok(bytes) =
                fs::read(pending_directory(root).join(format!("{operation_id}.json")))
            {
                if let Ok(existing) = serde_json::from_slice::<ManagementPending>(&bytes) {
                    if existing.kind == "write"
                        && existing.command == command
                        && identity_matches(&existing.request)
                    {
                        let response = json!({
                            "schemaVersion": MANAGEMENT_SCHEMA_VERSION,
                            "instanceId": instance_id,
                            "command": command,
                            "status": "ok",
                            "code": "already-accepted",
                            "operationId": operation_id,
                        });
                        write_response_file(root, &request_id, &response)?;
                        let _ = fs::remove_dir_all(directory);
                        return Ok(false);
                    }
                    return reject("operation-identity-mismatch");
                }
            }
        }
    }

    let pending = ManagementPending {
        schema_version: MANAGEMENT_SCHEMA_VERSION,
        request_id: request_id.clone(),
        kind: kind.to_owned(),
        command,
        instance_id: instance_id.to_owned(),
        request: request_core,
        status: "received".to_owned(),
        executor_id: None,
        execution_epoch: None,
        received_at: now_ms(),
        updated_at: now_ms(),
    };
    write_pending(root, &pending)?;
    let _ = fs::remove_dir_all(directory);
    Ok(true)
}

/// 扫描 inbox 并受理投递；返回本次新增 pending 数。
fn scan_inbox(root: &Path, instance_id: &str, current_epoch: u64) -> usize {
    let Ok(entries) = fs::read_dir(inbox_directory(root)) else {
        return 0;
    };
    let mut directories: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_dir()
                && path
                    .file_name()
                    .map(|name| is_valid_id(&name.to_string_lossy()))
                    .unwrap_or(false)
        })
        .collect();
    directories.sort();

    let mut accepted = 0;
    let mut first_error = None;
    for directory in directories {
        match accept_inbox_entry(root, &directory, instance_id, current_epoch) {
            Ok(true) => accepted += 1,
            Ok(false) => {}
            Err(error) => {
                first_error.get_or_insert(error);
            }
        }
    }
    if let Some(error) = first_error {
        diagnostics::append_native_diagnostic_event("management-inbox-scan", "warn", &error);
    }
    accepted
}

/// 启动准备：建立目录、递增运行代次，并把管理能力并入实例描述。
/// 必须在 `install_jobs::startup_scan`（发布描述）之前调用。
pub(crate) fn startup_prepare(app: &AppHandle) -> Result<(), String> {
    let root = management_root(app)?;
    for directory in [
        inbox_directory(&root),
        pending_directory(&root),
        responses_directory(&root),
        receipts_directory(&root),
    ] {
        fs::create_dir_all(directory).map_err(|_| "io-error".to_owned())?;
    }
    let next_epoch = read_run_epoch(&root) + 1;
    write_json_atomic(
        &root.join("run.json"),
        &RunEpoch {
            schema_version: MANAGEMENT_SCHEMA_VERSION,
            run_epoch: next_epoch,
            updated_at: now_ms(),
        },
    )?;

    let instance_id = read_instance_id(&job_root(
        &crate::profile::app_support::local_data_dir(app)
            .map_err(|_| "management-root-unavailable".to_owned())?,
    ));
    let extension = json!({
        "protocolVersion": MANAGEMENT_PROTOCOL_VERSION,
        "runEpoch": next_epoch,
        "commands": SUPPORTED_COMMANDS,
        "inboxDirectory": inbox_directory(&root).to_string_lossy(),
        "responsesDirectory": responses_directory(&root).to_string_lossy(),
        "receiptsDirectory": receipts_directory(&root).to_string_lossy(),
        "instanceId": instance_id,
    });
    super::install_jobs::set_descriptor_management_extension(Some(extension));
    Ok(())
}

/// 启动对账：把上一进程遗留的 running 受理记录复位为 received，并监听 inbox。
/// main 执行器订阅事件后扫描，领取恢复的记录与已经到达的投递。
pub(crate) fn startup_scan(app: &AppHandle) -> Result<(), String> {
    let root = management_root(app)?;
    let mut pending_records = all_pending(&root);
    for record in pending_records.iter_mut() {
        if record.status == "running" {
            record.status = "received".to_owned();
            record.executor_id = None;
            record.execution_epoch = None;
            record.updated_at = now_ms();
            write_pending(&root, record)?;
        }
    }
    let event_app = app.clone();
    match inbox_watcher::watch(&inbox_directory(&root), move || {
        let _ = event_app.emit_to("main", MANAGEMENT_PENDING_EVENT, ());
    }) {
        Ok(watcher) => {
            app.manage(std::sync::Mutex::new(Some(watcher)));
        }
        Err(error) => diagnostics::append_native_diagnostic_event(
            "management-inbox-watch",
            "warn",
            &error.to_string(),
        ),
    }
    Ok(())
}

pub(crate) fn stop_inbox_watcher(app: &AppHandle) {
    if let Some(watcher) = app.try_state::<std::sync::Mutex<Option<notify::RecommendedWatcher>>>() {
        let _ = watcher
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .take();
    }
}

fn reconcile_queue(root: &Path, instance_id: &str, current_epoch: u64) -> Value {
    // Recovered requests may already occupy every queue slot. Finish them before
    // applying the normal inbox capacity limits to newly delivered work.
    if all_pending(root)
        .iter()
        .any(|record| record.status == "received")
    {
        return json!({ "accepted": 0, "hasPending": true, "inboxScanDeferred": true });
    }
    let accepted = scan_inbox(root, instance_id, current_epoch);
    json!({ "accepted": accepted, "hasPending": accepted > 0, "inboxScanDeferred": false })
}

#[tauri::command]
pub(crate) fn management_scan(app: AppHandle, window: WebviewWindow) -> Result<Value, String> {
    policy::require_window_label(&window, &["main"], "management_scan")?;
    let root = management_root(&app)?;
    let local_data = crate::profile::app_support::local_data_dir(&app)
        .map_err(|_| "management-root-unavailable".to_owned())?;
    let instance_id = read_instance_id(&job_root(&local_data));
    Ok(reconcile_queue(&root, &instance_id, read_run_epoch(&root)))
}

#[tauri::command]
pub(crate) fn management_info(app: AppHandle, window: WebviewWindow) -> Result<Value, String> {
    policy::require_window_label(&window, &["main"], "management_info")?;
    let root = management_root(&app)?;
    let instance_id = read_instance_id(&job_root(
        &crate::profile::app_support::local_data_dir(&app)
            .map_err(|_| "management-root-unavailable".to_owned())?,
    ));
    Ok(json!({
        "schemaVersion": MANAGEMENT_SCHEMA_VERSION,
        "protocolVersion": MANAGEMENT_PROTOCOL_VERSION,
        "instanceId": instance_id,
        "runEpoch": read_run_epoch(&root),
        "commands": SUPPORTED_COMMANDS,
    }))
}

/// 只读探测目标 suite 绑定的工作区（ZP-2026-0155 删除保留范围与预览用）。
/// `binding` 为 `shared` 时该 suite 使用共享工作区：删除桌宠不影响其中的文件，也不产生
/// 保留项；`dedicated` 时专属目录在删除后保留。只读目录事实与可选 `space.json` 身份
/// 摘要，不创建目录、不读取 state.json 的权限 / 任务正文。
#[tauri::command]
pub(crate) fn management_space_probe(
    window: WebviewWindow,
    suite_id: String,
) -> Result<Value, String> {
    policy::require_window_label(&window, &["main"], "management_space_probe")?;
    if !valid_suite_id(&suite_id) {
        return Err("invalid-arguments".to_owned());
    }
    let profile =
        crate::profile::Profile::detect().map_err(|_| "management-root-unavailable".to_owned())?;
    let probe = crate::commands::assistant::spaces::probe_suite_space(profile.home(), &suite_id)
        .map_err(|code| format!("management-space-probe-failed:{code}"))?;

    let mut result = json!({
        "status": probe.status,
        "binding": probe.binding,
        "spaceId": probe.space_id,
    });
    if let Some(location) = probe.location {
        result["location"] = json!(location);
    }
    if probe.binding == "dedicated" && probe.status == "exists" {
        let space_id = crate::profile::suite_directory_id(&suite_id);
        let directory =
            crate::profile::assistant_private_directory(&profile.data_root()).join(&space_id);
        if let Some(archive) = read_space_archive_summary(&directory) {
            result["archived"] = archive;
        }
    }
    Ok(result)
}

/// 读取既有 `space.json` 的身份摘要；损坏时返回 None（探测仍为 exists，
/// 归属细节交由 0154 的空间目录模块处置）。
fn read_space_archive_summary(directory: &Path) -> Option<Value> {
    let raw = fs::read_to_string(directory.join("space.json")).ok()?;
    let value: Value = serde_json::from_str(&raw).ok()?;
    let original_suite_id = value.get("originalSuiteId")?.as_str()?.to_owned();
    Some(json!({
        "schemaVersion": value.get("schemaVersion").and_then(Value::as_u64),
        "originalSuiteId": original_suite_id,
        "lastKnownName": value.get("lastKnownName").and_then(Value::as_str),
        "registeredAt": value.get("registeredAt").and_then(Value::as_str),
    }))
}

#[tauri::command]
pub(crate) fn management_register_executor(
    app: AppHandle,
    window: WebviewWindow,
    executor_id: String,
) -> Result<Value, String> {
    policy::require_window_label(&window, &["main"], "management_register_executor")?;
    if !is_valid_id(&executor_id) {
        return Err("invalid-arguments".to_owned());
    }
    let root = management_root(&app)?;
    let previous = read_executor(&root);
    let epoch = previous
        .as_ref()
        .map(|registration| registration.epoch + 1)
        .unwrap_or(1);
    write_json_atomic(
        &root.join("executor.json"),
        &ExecutorRegistration {
            executor_id: executor_id.clone(),
            epoch,
            updated_at: now_ms(),
        },
    )?;
    // 新执行器注册：复位上一执行器遗留的 running 记录，重新排队。
    let mut pending_records = all_pending(&root);
    for record in pending_records.iter_mut() {
        if record.status == "running" {
            record.status = "received".to_owned();
            record.executor_id = None;
            record.execution_epoch = None;
            record.updated_at = now_ms();
            write_pending(&root, record)?;
        }
    }
    Ok(json!({ "executorId": executor_id, "epoch": epoch }))
}

fn current_registration(root: &Path) -> Result<ExecutorRegistration, String> {
    read_executor(root).ok_or_else(|| "executor-not-registered".to_owned())
}

#[tauri::command]
pub(crate) fn management_claim(
    app: AppHandle,
    window: WebviewWindow,
    executor_id: String,
) -> Result<Option<ManagementClaimed>, String> {
    policy::require_window_label(&window, &["main"], "management_claim")?;
    let root = management_root(&app)?;
    let registration = current_registration(&root)?;
    if registration.executor_id != executor_id {
        return Err("executor-not-registered".to_owned());
    }
    let mut pending_records = all_pending(&root);
    let Some(candidate) = pending_records
        .iter_mut()
        .find(|record| record.status == "received")
    else {
        return Ok(None);
    };
    candidate.status = "running".to_owned();
    candidate.executor_id = Some(executor_id.clone());
    candidate.execution_epoch = Some(registration.epoch);
    candidate.updated_at = now_ms();
    write_pending(&root, candidate)?;
    let claimed = ManagementClaimed {
        request_id: candidate.request_id.clone(),
        kind: candidate.kind.clone(),
        command: candidate.command.clone(),
        operation_id: (candidate.kind == "write").then(|| candidate.request_id.clone()),
        suite_id: candidate.request.suite_id.clone(),
        expected_revision: candidate.request.expected_revision,
        execution_epoch: registration.epoch,
    };
    Ok(Some(claimed))
}

fn require_owned_pending(
    root: &Path,
    request_id: &str,
    executor_id: &str,
) -> Result<ManagementPending, String> {
    if !is_valid_id(request_id) {
        return Err("invalid-request-id".to_owned());
    }
    let registration = current_registration(root)?;
    let path = pending_directory(root).join(format!("{request_id}.json"));
    let bytes = fs::read(&path).map_err(|_| "management-request-not-found".to_owned())?;
    let pending: ManagementPending =
        serde_json::from_slice(&bytes).map_err(|_| "io-error".to_owned())?;
    if pending.status != "running"
        || pending.executor_id.as_deref() != Some(executor_id)
        || pending.execution_epoch != Some(registration.epoch)
    {
        return Err("execution-ownership-lost".to_owned());
    }
    Ok(pending)
}

#[tauri::command]
pub(crate) fn management_write_response(
    app: AppHandle,
    window: WebviewWindow,
    request_id: String,
    executor_id: String,
    response: Value,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "management_write_response")?;
    let root = management_root(&app)?;
    let pending = require_owned_pending(&root, &request_id, &executor_id)?;
    if pending.kind != "query" {
        return Err("invalid-arguments".to_owned());
    }
    write_response_file(&root, &request_id, &response)?;
    remove_pending(&root, &request_id);
    Ok(())
}

#[tauri::command]
pub(crate) fn management_complete(
    app: AppHandle,
    window: WebviewWindow,
    operation_id: String,
    executor_id: String,
    receipt: Value,
) -> Result<(), String> {
    policy::require_window_label(&window, &["main"], "management_complete")?;
    let root = management_root(&app)?;
    let pending = require_owned_pending(&root, &operation_id, &executor_id)?;
    if pending.kind != "write" {
        return Err("invalid-arguments".to_owned());
    }
    write_receipt_file(&root, &operation_id, &receipt)?;
    remove_pending(&root, &operation_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempRoot(PathBuf);

    impl TempRoot {
        fn new(tag: &str) -> Self {
            let directory = std::env::temp_dir().join(format!(
                "zpet-mgmt-{tag}-{}-{}",
                std::process::id(),
                now_ms()
            ));
            let _ = fs::remove_dir_all(&directory);
            fs::create_dir_all(&directory).unwrap();
            TempRoot(directory)
        }

        fn root(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn write_inbox_request(root: &Path, request_id: &str, body: &Value) {
        let directory = inbox_directory(root).join(request_id);
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("request.json"),
            serde_json::to_vec_pretty(body).unwrap(),
        )
        .unwrap();
    }

    fn suite_list_request() -> Value {
        json!({
            "schemaVersion": 1,
            "command": "suite-list",
            "instanceId": "instance-test",
            "runEpoch": 3,
        })
    }

    fn read_response(root: &Path, request_id: &str) -> Value {
        let bytes = fs::read(responses_directory(root).join(format!("{request_id}.json"))).unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[test]
    fn reconciliation_defers_the_inbox_while_recovered_requests_fill_the_queue() {
        let temp = TempRoot::new("reconcile-full-queue");
        let root = temp.root();
        for index in 0..MAX_PENDING_QUERIES {
            let request_id = format!("recovered-{index}");
            write_inbox_request(root, &request_id, &suite_list_request());
        }
        assert_eq!(scan_inbox(root, "instance-test", 3), MAX_PENDING_QUERIES);
        write_inbox_request(root, "arrived", &suite_list_request());

        assert_eq!(
            reconcile_queue(root, "instance-test", 3),
            json!({"accepted": 0, "hasPending": true, "inboxScanDeferred": true})
        );
        assert!(inbox_directory(root).join("arrived/request.json").is_file());
        assert!(!responses_directory(root).join("arrived.json").exists());

        for record in all_pending(root) {
            remove_pending(root, &record.request_id);
        }
        assert_eq!(
            reconcile_queue(root, "instance-test", 3),
            json!({"accepted": 1, "hasPending": true, "inboxScanDeferred": false})
        );
    }

    #[test]
    fn scan_keeps_accepting_requests_after_an_unreadable_marker() {
        let root = TempRoot::new("scan-unreadable-marker");
        let invalid = inbox_directory(root.root()).join("a-invalid");
        fs::create_dir_all(&invalid).unwrap();
        fs::write(invalid.join("request.json"), b"{").unwrap();
        write_inbox_request(root.root(), "b-ready", &suite_list_request());

        assert_eq!(scan_inbox(root.root(), "instance-test", 3), 1);
        assert_eq!(scan_inbox(root.root(), "instance-test", 3), 0);
        let pending = all_pending(root.root());
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].request_id, "b-ready");
    }

    #[test]
    fn validates_command_shapes_and_rejects_unknown_commands() {
        let base = ManagementInboxRequest {
            schema_version: 1,
            command: "suite-list".to_owned(),
            instance_id: "instance-test".to_owned(),
            run_epoch: 3,
            operation_id: None,
            suite_id: None,
            expected_revision: None,
            created_at: Some(1),
        };

        assert_eq!(
            validate_inbox_request(&base).unwrap(),
            ValidatedRequest::Query {
                command: "suite-list".to_owned(),
                suite_id: None
            }
        );

        let with_suite = ManagementInboxRequest {
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&with_suite).unwrap_err(),
            "invalid-arguments"
        );

        let show = ManagementInboxRequest {
            command: "suite-show".to_owned(),
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&show).unwrap(),
            ValidatedRequest::Query {
                command: "suite-show".to_owned(),
                suite_id: Some("suite-x".to_owned())
            }
        );

        let show_missing_suite = ManagementInboxRequest {
            command: "suite-show".to_owned(),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&show_missing_suite).unwrap_err(),
            "invalid-arguments"
        );

        let unknown = ManagementInboxRequest {
            command: "suite-rename".to_owned(),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&unknown).unwrap_err(),
            "unsupported-command"
        );

        // 写命令的严格参数形状（阶段 C 开放后）。
        let activate = ManagementInboxRequest {
            command: "suite-activate".to_owned(),
            operation_id: Some("op-1".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&activate).unwrap(),
            ValidatedRequest::Write {
                command: "suite-activate".to_owned(),
                operation_id: "op-1".to_owned(),
                suite_id: "suite-x".to_owned(),
                expected_revision: None,
            }
        );

        let activate_without_operation_id = ManagementInboxRequest {
            command: "suite-activate".to_owned(),
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&activate_without_operation_id).unwrap_err(),
            "invalid-arguments"
        );

        let activate_with_revision = ManagementInboxRequest {
            command: "suite-activate".to_owned(),
            operation_id: Some("op-1".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            expected_revision: Some(3),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&activate_with_revision).unwrap_err(),
            "invalid-arguments"
        );

        let delete_without_revision = ManagementInboxRequest {
            command: "suite-delete".to_owned(),
            operation_id: Some("op-2".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&delete_without_revision).unwrap_err(),
            "invalid-arguments"
        );

        let delete = ManagementInboxRequest {
            command: "suite-delete".to_owned(),
            operation_id: Some("op-2".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            expected_revision: Some(7),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&delete).unwrap(),
            ValidatedRequest::Write {
                command: "suite-delete".to_owned(),
                operation_id: "op-2".to_owned(),
                suite_id: "suite-x".to_owned(),
                expected_revision: Some(7),
            }
        );

        let restore_without_revision = ManagementInboxRequest {
            command: "suite-restore".to_owned(),
            operation_id: Some("op-restore".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            ..base.clone()
        };
        assert_eq!(
            validate_inbox_request(&restore_without_revision).unwrap_err(),
            "invalid-arguments"
        );
        let restore = ManagementInboxRequest {
            command: "suite-restore".to_owned(),
            operation_id: Some("op-restore".to_owned()),
            suite_id: Some("suite-x".to_owned()),
            expected_revision: Some(9),
            ..base
        };
        assert_eq!(
            validate_inbox_request(&restore).unwrap(),
            ValidatedRequest::Write {
                command: "suite-restore".to_owned(),
                operation_id: "op-restore".to_owned(),
                suite_id: "suite-x".to_owned(),
                expected_revision: Some(9),
            }
        );
    }

    #[test]
    fn accepts_valid_queries_and_rejects_stale_generation() {
        let temp = TempRoot::new("accept");
        let root = temp.root();

        write_inbox_request(root, "q-1", &suite_list_request());
        let accepted =
            accept_inbox_entry(root, &inbox_directory(root).join("q-1"), "instance-test", 3)
                .unwrap();
        assert!(accepted);
        assert!(pending_directory(root).join("q-1.json").is_file());
        assert!(!inbox_directory(root).join("q-1").exists());

        // 同请求重复投递：pending 已存在，静默清理 inbox。
        write_inbox_request(root, "q-1", &suite_list_request());
        let duplicate =
            accept_inbox_entry(root, &inbox_directory(root).join("q-1"), "instance-test", 3)
                .unwrap();
        assert!(!duplicate);
        assert!(!inbox_directory(root).join("q-1").exists());

        // 旧代次投递：拒绝受理并返回 stale-generation。
        write_inbox_request(root, "q-2", &suite_list_request());
        let stale =
            accept_inbox_entry(root, &inbox_directory(root).join("q-2"), "instance-test", 4)
                .unwrap();
        assert!(!stale);
        assert_eq!(read_response(root, "q-2")["code"], "stale-generation");

        // 跨实例投递：拒绝并返回 instance-identity-mismatch。
        write_inbox_request(root, "q-3", &suite_list_request());
        let foreign = accept_inbox_entry(
            root,
            &inbox_directory(root).join("q-3"),
            "instance-other",
            3,
        )
        .unwrap();
        assert!(!foreign);
        assert_eq!(
            read_response(root, "q-3")["code"],
            "instance-identity-mismatch"
        );
    }

    #[test]
    fn reuses_answered_responses_for_redelivered_queries() {
        let temp = TempRoot::new("redeliver");
        let root = temp.root();

        write_inbox_request(root, "q-1", &suite_list_request());
        assert!(
            accept_inbox_entry(root, &inbox_directory(root).join("q-1"), "instance-test", 3)
                .unwrap()
        );
        // 模拟执行器完成：pending 移除、响应写入。
        remove_pending(root, "q-1");
        write_response_file(
            root,
            "q-1",
            &json!({"schemaVersion": 1, "status": "ok", "code": "ok"}),
        )
        .unwrap();

        // 同 id 再次投递：响应仍在保留窗口内，直接清理，不重复受理。
        write_inbox_request(root, "q-1", &suite_list_request());
        let redelivered =
            accept_inbox_entry(root, &inbox_directory(root).join("q-1"), "instance-test", 3)
                .unwrap();
        assert!(!redelivered);
        assert!(!pending_directory(root).join("q-1.json").is_file());
        assert!(responses_directory(root).join("q-1.json").is_file());
    }

    #[test]
    fn caps_pending_queries_with_management_unavailable() {
        let temp = TempRoot::new("cap");
        let root = temp.root();
        for index in 0..MAX_PENDING_QUERIES {
            let request_id = format!("q-{index}");
            write_inbox_request(root, &request_id, &suite_list_request());
            assert!(accept_inbox_entry(
                root,
                &inbox_directory(root).join(&request_id),
                "instance-test",
                3
            )
            .unwrap());
        }
        write_inbox_request(root, "q-overflow", &suite_list_request());
        let overflow = accept_inbox_entry(
            root,
            &inbox_directory(root).join("q-overflow"),
            "instance-test",
            3,
        )
        .unwrap();
        assert!(!overflow);
        assert_eq!(
            read_response(root, "q-overflow")["code"],
            "management-unavailable"
        );
    }

    #[test]
    fn accepts_write_deliveries_and_enforces_identity() {
        let temp = TempRoot::new("write-open");
        let root = temp.root();

        // suite-activate 受理为 write pending。
        let activate = json!({
            "schemaVersion": 1,
            "command": "suite-activate",
            "instanceId": "instance-test",
            "runEpoch": 3,
            "operationId": "op-1",
            "suiteId": "suite-x",
        });
        write_inbox_request(root, "op-1", &activate);
        let accepted = accept_inbox_entry(
            root,
            &inbox_directory(root).join("op-1"),
            "instance-test",
            3,
        )
        .unwrap();
        assert!(accepted);
        let pending_bytes = fs::read(pending_directory(root).join("op-1.json")).unwrap();
        let pending: Value = serde_json::from_slice(&pending_bytes).unwrap();
        assert_eq!(pending["kind"], "write");
        assert_eq!(pending["command"], "suite-activate");
        assert_eq!(pending["request"]["suiteId"], "suite-x");

        // 同 opId 同身份的重复投递：already-accepted，不重复受理。
        write_inbox_request(root, "op-1", &activate);
        let duplicate = accept_inbox_entry(
            root,
            &inbox_directory(root).join("op-1"),
            "instance-test",
            3,
        )
        .unwrap();
        assert!(!duplicate);
        assert_eq!(read_response(root, "op-1")["code"], "already-accepted");

        // 同 opId 不同身份：operation-identity-mismatch，不覆盖原受理。
        let conflicting = json!({
            "schemaVersion": 1,
            "command": "suite-activate",
            "instanceId": "instance-test",
            "runEpoch": 3,
            "operationId": "op-1",
            "suiteId": "suite-y",
        });
        write_inbox_request(root, "op-1", &conflicting);
        let mismatch = accept_inbox_entry(
            root,
            &inbox_directory(root).join("op-1"),
            "instance-test",
            3,
        )
        .unwrap();
        assert!(!mismatch);
        assert_eq!(
            read_response(root, "op-1")["code"],
            "operation-identity-mismatch"
        );

        // 既有回执：身份一致 → receipt-available，客户端直接读回执。
        write_receipt_file(
            root,
            "op-9",
            &json!({
                "schemaVersion": 1,
                "operationId": "op-9",
                "status": "committed",
                "request": { "suiteId": "suite-z", "expectedRevision": 4 },
            }),
        )
        .unwrap();
        let matching = json!({
            "schemaVersion": 1,
            "command": "suite-delete",
            "instanceId": "instance-test",
            "runEpoch": 3,
            "operationId": "op-9",
            "suiteId": "suite-z",
            "expectedRevision": 4,
        });
        write_inbox_request(root, "op-9", &matching);
        let reuse = accept_inbox_entry(
            root,
            &inbox_directory(root).join("op-9"),
            "instance-test",
            3,
        )
        .unwrap();
        assert!(!reuse);
        assert_eq!(read_response(root, "op-9")["code"], "receipt-available");
    }

    #[test]
    fn pending_records_roundtrip_and_claim_order() {
        let temp = TempRoot::new("claim");
        let root = temp.root();
        let first = ManagementPending {
            schema_version: MANAGEMENT_SCHEMA_VERSION,
            request_id: "q-1".to_owned(),
            kind: "query".to_owned(),
            command: "suite-list".to_owned(),
            instance_id: "instance-test".to_owned(),
            request: RequestCore::default(),
            status: "received".to_owned(),
            executor_id: None,
            execution_epoch: None,
            received_at: 10,
            updated_at: 10,
        };
        let mut second = first.clone();
        second.request_id = "q-2".to_owned();
        second.received_at = 5;
        write_pending(root, &first).unwrap();
        write_pending(root, &second).unwrap();

        let sorted = all_pending(root);
        assert_eq!(
            sorted
                .iter()
                .map(|record| record.request_id.clone())
                .collect::<Vec<_>>(),
            vec!["q-2".to_owned(), "q-1".to_owned()]
        );
    }

    #[test]
    fn responses_are_pruned_to_retained_window() {
        let temp = TempRoot::new("prune");
        let root = temp.root();
        fs::create_dir_all(responses_directory(root)).unwrap();
        for index in 0..(RESPONSES_RETAINED + 5) {
            let path = responses_directory(root).join(format!("resp-{index:03}.json"));
            fs::write(&path, b"{}").unwrap();
            // 顺序写入产生递增 mtime；同刻写入时按文件名稳定排序。
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        prune_responses(root);
        let remaining = fs::read_dir(responses_directory(root)).unwrap().count();
        assert_eq!(remaining, RESPONSES_RETAINED);
        assert!(!responses_directory(root).join("resp-000.json").is_file());
        assert!(responses_directory(root)
            .join(format!("resp-{:03}.json", RESPONSES_RETAINED + 4))
            .is_file());
    }

    #[test]
    fn receipts_roundtrip_and_reject_unsafe_ids() {
        let temp = TempRoot::new("receipts");
        let root = temp.root();
        let receipt = json!({
            "schemaVersion": 1,
            "operationId": "op-1",
            "status": "committed",
            "request": { "suiteId": "suite-x" },
        });
        write_receipt_file(root, "op-1", &receipt).unwrap();
        assert_eq!(read_receipt(root, "op-1").unwrap()["status"], "committed");
        assert!(read_receipt(root, "../escape").is_none());
        assert!(write_receipt_file(root, "../escape", &receipt).is_err());
        assert!(read_receipt(root, "missing").is_none());
    }
}
