//! Host-owned application tools: versioned capability manifest, local
//! read-only execution and host-forwarded app operations (ZP-2026-0073).
//!
//! The native broker owns validation, budgets, audit records and the waiting
//! state; the pet chat window executes the app-facing half through the resolve
//! command after its own checks and any required user confirmation.
use super::inbox;
use super::{fail, valid_id, Suite};
use crate::commands::ai::credentials::MAX_AI_CONNECTION_ID_BYTES;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tokio::sync::oneshot;

pub(crate) mod authoring;
pub(crate) mod authoring_attach;
pub(crate) mod hatch_start;
pub(crate) mod skill_run;

// v15 removes the host confirmation card for suite_activate and
// skills_set_external_discovery (ZP-2026-0183): explicit chat intent executes
// directly, and unknown host tools fail immediately instead of waiting.
// v16 scopes generation plan authorizations (ZP-2026-0183): an approved plan
// covers retries of its tasks and identical starts in the same conversation,
// and bundled skill scripts with a verifiable identity run without a card.
// v17 carries the optional Hatch idle motion style into the persisted task.
pub(crate) const APP_TOOL_CONTRACT_VERSION: u64 = 18;
const MAX_RESULT_BYTES: usize = 64 * 1024;
const MAX_SKILL_BODY_BYTES: usize = 48 * 1024;
const MAX_SKILL_REFERENCE_BYTES: usize = 16 * 1024;
const MAX_SKILL_ENTRY_BYTES: u64 = 256 * 1024;
const MAX_CAPABILITY_ENTRIES: usize = 64;
const MAX_ARRAY_ITEMS: usize = 128;
const MAX_INBOX_TOOL_CALLS: usize = 16;

pub(crate) const APP_TOOL_NAMES: &[&str] = &[
    "app_list_capabilities",
    "app_explain_workflow",
    "suite_list",
    "ai_connection_list",
    "inbox_status",
    "suite_package_select",
    "suite_package_inspect",
    "suite_package_preview_install",
    "suite_package_install",
    "suite_package_upgrade",
    "suite_package_restore",
    "suite_activate",
    "skills_list",
    "skills_load",
    "skills_read_reference",
    "skills_set_external_discovery",
    "pet_hatch_start",
    "pet_hatch_status",
    "pet_hatch_cancel",
    "pet_hatch_retry",
    "pet_hatch_prepare_install",
    "authoring_check",
    "skill_run",
    "suite_package_status",
    "authoring_attach_image",
    "memory",
];

/// Low-sensitive projection of one pending host-executed app tool call.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostRequest {
    pub id: String,
    pub task_id: String,
    pub tool: String,
    /// `auto` begins immediately; `confirm` first renders a host card.
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suite_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_kind: Option<PackagePickerKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pet_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hatch_description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idle_motion_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interaction_profile: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action_plan: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generation_plan: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hatch_task_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hatch_slot_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hatch_retry_kind: Option<String>,
    /// 创作工程（ZP-2026-0181）：续做的工程 ID，或用户指定的工程位置；二者只取其一。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entrypoint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_args: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resources: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_inputs: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_runtime: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_secs: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inbox: Option<InboxFacts>,
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum PackagePickerKind {
    File,
    Directory,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InboxFacts {
    pub source_kind: String,
    pub payload_sha256: String,
    pub payload_bytes: u64,
    pub operation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferences_revision: Option<u64>,
}

/// 已同意生成计划的花费范围记录（ZP-2026-0183）。只保存身份字段与承接任务；
/// 凭据只留标识，界面与记录都不出现凭据内容。记录仅存于内存：重启或移除
/// suite 后回到首次确认，属于保守失效，不会让旧授权命中新会话。
#[derive(Clone, Debug)]
pub(crate) struct ApprovedGenerationPlan {
    /// 花费范围身份哈希；从旧任务续作学到的记录没有计划内容，只有任务身份。
    pub identity: Option<String>,
    pub conversation_id: Option<String>,
    pub task_ids: Vec<String>,
}

/// 生成计划中与费用相关的身份字段：服务、凭据接收方、参考图与额度上限。
/// 换服务、换接收方、换参考图或扩大额度都会得到不同身份，需要重新取得决定。
pub(crate) fn generation_plan_identity(plan: &Value) -> Option<String> {
    let provider = &plan["provider"];
    let references = plan["references"].as_array()?;
    let payload = json!({
        "provider": {
            "id": provider["id"],
            "model": provider["model"],
            "endpoint": provider["endpoint"],
            "credentialRef": provider["credentialRef"],
        },
        "references": references
            .iter()
            .map(|reference| {
                json!({"role": reference["role"], "sourcePath": reference["sourcePath"]})
            })
            .collect::<Vec<_>>(),
        "budget": {
            "maxRequests": plan["budget"]["maxRequests"],
            "maxAttemptsPerOutput": plan["budget"]["maxAttemptsPerOutput"],
        },
    });
    let bytes = serde_json::to_vec(&payload).ok()?;
    Some(super::files::hash(&bytes))
}

/// 同一对话内与已同意计划花费范围完全一致的 start 直接执行；其余回到确认。
fn generation_plan_covered(state: &Suite, task_id: &str, identity: &str) -> bool {
    let Some(conversation_id) = state
        .tasks
        .iter()
        .find(|task| task.id == task_id)
        .and_then(|task| task.conversation_id.clone())
    else {
        return false;
    };
    state.approved_generation_plans.iter().any(|record| {
        record.identity.as_deref() == Some(identity)
            && record.conversation_id.as_deref() == Some(conversation_id.as_str())
    })
}

/// 续作覆盖判定：目标任务由已同意的生成计划创建（或确认过一次续作），
/// 同额度内的重试、补图、复检与重构包直接执行；额度由任务自身预算强制。
fn hatch_retry_covered(state: &Suite, hatch_task_id: Option<&String>) -> bool {
    let Some(hatch_task_id) = hatch_task_id else {
        return false;
    };
    state
        .approved_generation_plans
        .iter()
        .any(|record| record.task_ids.iter().any(|task| task == hatch_task_id))
}

/// 内置组包脚本身份校验（ZP-2026-0183）：随包 Skill 自带 production-sync.json
/// 逐文件 sha256。入口脚本与清单一致时，脚本身份与版本可验证，可免确认执行；
/// 清单缺失、不匹配或目录被改动时保持确认，外部与导入 Skill 一律走确认。
fn builtin_entrypoint_verified(
    env: &crate::commands::skills::SkillsEnv,
    skill_id: &str,
    entrypoint: &str,
) -> bool {
    let Some(builtin_root) = env.builtin_root.as_deref() else {
        return false;
    };
    let Some(name) = skill_id.strip_prefix("builtin/") else {
        return false;
    };
    if name.is_empty() || name.starts_with('.') || name.contains('/') || name.contains('\\') {
        return false;
    }
    let skill_root = builtin_root.join(name);
    let manifest_bytes = match std::fs::read(skill_root.join("production-sync.json")) {
        Ok(bytes) if bytes.len() <= 256 * 1024 => bytes,
        _ => return false,
    };
    let Ok(manifest) = serde_json::from_slice::<Value>(&manifest_bytes) else {
        return false;
    };
    if manifest["format"].as_str() != Some("zpet-production-skill-sync") {
        return false;
    }
    let Some(files) = manifest["files"].as_array() else {
        return false;
    };
    let Ok(entry_bytes) = std::fs::read(skill_root.join(entrypoint)) else {
        return false;
    };
    let digest = super::files::hash(&entry_bytes);
    files.iter().any(|file| {
        file["path"].as_str() == Some(entrypoint)
            && file["sha256"].as_str() == Some(digest.as_str())
    })
}

pub(crate) enum AppToolPlan {
    Local(LocalExecution),
    Host {
        request: HostRequest,
        receiver: oneshot::Receiver<Value>,
    },
}

pub(crate) enum LocalExecution {
    Capabilities,
    Memory(MemoryToolCall),
    Workflow(&'static str),
    SuiteList,
    InboxStatus,
    SkillList,
    SkillLoad {
        skill_id: String,
        offset: Option<usize>,
        expected_fingerprint: Option<String>,
    },
    SkillReadReference {
        skill_id: String,
        path: String,
        offset: usize,
        limit: usize,
        expected_hash: Option<String>,
        expected_fingerprint: Option<String>,
    },
    HatchStatus(String),
    HatchCancel(String),
    HatchPrepareInstall(String),
    AuthoringCheck {
        image_provider: Option<Value>,
    },
    AuthoringAttachImage(authoring_attach::AttachRequest),
    AuthoringHatchImage {
        task_id: String,
        slot_id: String,
    },
    AuthoringExternalImage {
        path: String,
        authorization: Option<Box<super::PreparedFileOperation>>,
    },
    SuitePackageStatus(String),
    #[cfg(test)]
    TestGate {
        started: std::sync::mpsc::Sender<()>,
        release: std::sync::mpsc::Receiver<Value>,
    },
}

/// The model can choose only an operation on the task's suite, never a path
/// or suite identity. All write fields are validated before classifying effects.
#[derive(Clone, Debug)]
pub(crate) struct MemoryToolCall {
    pub operation: String,
    pub expected_revision: Option<u64>,
    pub content: Option<String>,
    pub target: Option<String>,
}
impl MemoryToolCall {
    fn parse(args: &Value) -> Result<Self, &'static str> {
        let fields: &[&str] = match args["operation"].as_str() {
            Some("read") => &["operation"],
            Some("add") => &["operation", "expectedRevision", "content"],
            Some("patch") => &["operation", "expectedRevision", "target", "content"],
            Some("remove") => &["operation", "expectedRevision", "target"],
            _ => return Err("invalid-arguments"),
        };
        let object = args.as_object().ok_or("invalid-arguments")?;
        if object.len() != fields.len() || object.keys().any(|key| !fields.contains(&key.as_str()))
        {
            return Err("invalid-arguments");
        }
        let operation = args["operation"].as_str().unwrap().to_owned();
        let expected_revision = if operation == "read" {
            None
        } else {
            Some(
                args["expectedRevision"]
                    .as_u64()
                    .filter(|revision| *revision <= 9_007_199_254_740_991)
                    .ok_or("invalid-arguments")?,
            )
        };
        let text = |field: &str| -> Result<Option<String>, &'static str> {
            if !fields.contains(&field) {
                return Ok(None);
            }
            let value = args[field].as_str().ok_or("invalid-arguments")?;
            if value.chars().count() > 4000
                || value.chars().any(|character| {
                    character.is_control() && !matches!(character, '\n' | '\r' | '\t')
                })
                || ((field == "target" || operation == "add") && value.trim().is_empty())
            {
                return Err("invalid-arguments");
            }
            Ok(Some(value.to_owned()))
        };
        Ok(Self {
            expected_revision,
            content: text("content")?,
            target: text("target")?,
            operation,
        })
    }
}

pub(crate) struct ParsedAppTool {
    pub name: String,
    pub memory: Option<MemoryToolCall>,
    pub request_id: Option<String>,
    pub suite_id: Option<String>,
    pub payload_path: Option<String>,
    pub source_kind: Option<PackagePickerKind>,
    pub workflow: Option<&'static str>,
    pub skill_id: Option<String>,
    pub enabled: Option<bool>,
    pub pet_name: Option<String>,
    pub hatch_description: Option<String>,
    pub style: Option<String>,
    pub idle_motion_style: Option<String>,
    pub reference_path: Option<String>,
    pub skill_offset: Option<usize>,
    pub reference_limit: Option<usize>,
    pub reference_expected_hash: Option<String>,
    pub skill_expected_fingerprint: Option<String>,
    pub interaction_profile: Option<Value>,
    pub action_plan: Option<Value>,
    pub generation_plan: Option<Value>,
    pub image_provider: Option<Value>,
    pub hatch_task_id: Option<String>,
    pub hatch_slot_id: Option<String>,
    pub hatch_retry_kind: Option<String>,
    pub project_id: Option<String>,
    pub project_path: Option<String>,
    pub skill_revision: Option<String>,
    pub entrypoint: Option<String>,
    pub script_args: Vec<String>,
    pub resources: Vec<String>,
    pub skill_runtime: Option<String>,
    pub timeout_secs: Option<u64>,
    pub inputs: Vec<String>,
    pub attachment_id: Option<String>,
    pub attachment_storage_ref: Option<String>,
}

#[derive(Clone, Default)]
pub(super) struct AppAuditContext {
    pub(super) skill_id: Option<String>,
    pub(super) reference_path: Option<String>,
    pub(super) summary: super::OperationSummary,
}

impl ParsedAppTool {
    /// Capture only validated semantic identity before execution, so rejection
    /// and cancellation retain the target without copying arbitrary arguments.
    pub(super) fn audit_context(&self) -> AppAuditContext {
        let skill_id = matches!(
            self.name.as_str(),
            "skills_load" | "skills_read_reference" | "skill_run"
        )
        .then(|| self.skill_id.clone())
        .flatten();
        // The audit target shows the entrypoint's file name only; full
        // relative paths stay out of summary labels.
        let entrypoint_label = (self.name == "skill_run")
            .then(|| {
                self.entrypoint
                    .as_deref()
                    .and_then(|entrypoint| entrypoint.rsplit('/').next())
                    .and_then(audit_label)
            })
            .flatten();
        AppAuditContext {
            skill_id: skill_id.clone(),
            reference_path: (self.name == "skills_read_reference")
                .then(|| self.payload_path.clone())
                .flatten(),
            summary: super::OperationSummary {
                memory_operation: self.memory.as_ref().map(|memory| memory.operation.clone()),
                target: skill_id
                    .or_else(|| self.workflow.map(str::to_owned))
                    .or_else(|| self.suite_id.clone())
                    .or_else(|| self.request_id.clone())
                    .or_else(|| self.pet_name.as_deref().and_then(audit_label))
                    .or_else(|| self.hatch_task_id.clone())
                    .or(entrypoint_label),
                ..Default::default()
            },
        }
    }

    pub(crate) fn is_semantic_side_effect(&self) -> bool {
        self.memory
            .as_ref()
            .is_some_and(|memory| memory.operation != "read")
            || is_semantic_side_effect(&self.name)
    }

    pub(crate) fn new(name: &str, args: &Value) -> Result<Self, &'static str> {
        let object = args.as_object().ok_or("invalid-arguments")?;
        if !APP_TOOL_NAMES.contains(&name) {
            return Err("unsupported-tool");
        }
        let memory = (name == "memory")
            .then(|| MemoryToolCall::parse(args))
            .transpose()?;
        let fields: &[&str] = match name {
            "memory" => &["operation", "expectedRevision", "target", "content"],
            "app_list_capabilities"
            | "suite_list"
            | "ai_connection_list"
            | "inbox_status"
            | "skills_list" => &[],
            "authoring_check" => &["imageProvider"],
            "suite_package_status" => &["operationId"],
            "authoring_attach_image" => &[
                "attachmentId",
                "storageRef",
                "path",
                "hatchTaskId",
                "slotId",
            ],
            "app_explain_workflow" => &["workflow"],
            "suite_package_select" => &["path", "sourceKind"],
            "suite_package_inspect" | "suite_package_preview_install" => &["requestId"],
            "suite_package_install" => &["requestId", "path"],
            "suite_package_upgrade" => &["requestId", "path", "suiteId"],
            "suite_package_restore" => &["suiteId"],
            "suite_activate" => &["suiteId"],
            "skills_load" => &["skillId", "offset", "expectedFingerprint"],
            "skills_read_reference" => &[
                "skillId",
                "path",
                "offset",
                "limit",
                "expectedHash",
                "expectedFingerprint",
            ],
            "skills_set_external_discovery" => &["enabled"],
            "pet_hatch_start" => &[
                "petName",
                "description",
                "style",
                "idleMotionStyle",
                "referencePath",
                "interactionProfile",
                "actionPlan",
                "generationPlan",
                "projectId",
                "projectPath",
            ],
            "pet_hatch_status" | "pet_hatch_cancel" | "pet_hatch_prepare_install" => &["taskId"],
            "pet_hatch_retry" => &["taskId", "slotId", "retryKind"],
            "skill_run" => &[
                "skillId",
                "revision",
                "entrypoint",
                "args",
                "resources",
                "runtime",
                "timeout",
                "inputs",
                "project",
            ],
            _ => return Err("unsupported-tool"),
        };
        if object.keys().any(|key| !fields.contains(&key.as_str())) {
            return Err("invalid-arguments");
        }
        let valid_id_arg = |value: Option<&Value>| -> Result<Option<String>, &'static str> {
            match value {
                None | Some(Value::Null) => Ok(None),
                Some(Value::String(value)) if valid_id(value) => Ok(Some(value.clone())),
                _ => Err("invalid-arguments"),
            }
        };
        // Skill ids carry a source prefix (`builtin/`, `import/`, `global:<eco>/`)
        // so they need their own bounded charset instead of the shared id rule.
        let valid_skill_id_arg = |value: Option<&Value>| -> Result<Option<String>, &'static str> {
            match value {
                None | Some(Value::Null) => Ok(None),
                Some(Value::String(value)) if crate::commands::skills::valid_skill_id(value) => {
                    Ok(Some(value.clone()))
                }
                _ => Err("invalid-arguments"),
            }
        };
        // Hatch task ids are opaque `hatch-<hex>` tokens from the facade.
        let valid_hatch_task_id_arg =
            |value: Option<&Value>| -> Result<Option<String>, &'static str> {
                match value {
                    None | Some(Value::Null) => Ok(None),
                    Some(Value::String(value)) if valid_hatch_task_id(value) => {
                        Ok(Some(value.clone()))
                    }
                    _ => Err("invalid-arguments"),
                }
            };
        let bounded_hatch_text =
            |value: Option<&Value>, max: usize| -> Result<Option<String>, &'static str> {
                match value {
                    None | Some(Value::Null) => Ok(None),
                    Some(Value::String(value)) => {
                        let trimmed = value.trim();
                        if trimmed.chars().any(|c| c.is_control()) || trimmed.len() > max {
                            Err("invalid-arguments")
                        } else if trimmed.is_empty() {
                            // Optional hatch texts collapse to absent; required
                            // fields reject absence at the required-argument gate.
                            Ok(None)
                        } else {
                            Ok(Some(value.clone()))
                        }
                    }
                    _ => Err("invalid-arguments"),
                }
            };
        let request_id = valid_id_arg(args.get("requestId"))?;
        // suite_package_status carries the install job identity as
        // `operationId`; it flows through the shared request-id field.
        let request_id = match name {
            "suite_package_status" => valid_id_arg(args.get("operationId"))?.or(request_id),
            _ => request_id,
        };
        let suite_id = valid_id_arg(args.get("suiteId"))?;
        let attachment_id = valid_id_arg(args.get("attachmentId"))?;
        let attachment_storage_ref = match args.get("storageRef") {
            None | Some(Value::Null) => None,
            Some(Value::String(value))
                if !value.is_empty()
                    && value.len() <= 512
                    && !value.contains('\0')
                    && !value.chars().any(char::is_control) =>
            {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let skill_id = valid_skill_id_arg(args.get("skillId"))?;
        let skill_offset_bounds = if name == "skills_load" {
            0..=MAX_SKILL_ENTRY_BYTES
        } else {
            1..=100_000_000
        };
        let skill_offset = match args.get("offset") {
            None => None,
            Some(Value::Null) => return Err("invalid-arguments"),
            Some(Value::Number(value)) => value
                .as_u64()
                .filter(|value| skill_offset_bounds.contains(value))
                .and_then(|value| usize::try_from(value).ok())
                .ok_or("invalid-arguments")
                .map(Some)?,
            _ => return Err("invalid-arguments"),
        };
        let reference_limit = match args.get("limit") {
            None => None,
            Some(Value::Null) => return Err("invalid-arguments"),
            Some(Value::Number(value)) => value
                .as_u64()
                .and_then(|value| usize::try_from(value).ok())
                .filter(|value| (1..=100_000).contains(value))
                .ok_or("invalid-arguments")
                .map(Some)?,
            _ => return Err("invalid-arguments"),
        };
        let hash_arg = |field| match args.get(field) {
            None => Ok(None),
            Some(Value::String(value)) if valid_skill_hash(value) => Ok(Some(value.clone())),
            _ => Err("invalid-arguments"),
        };
        let reference_expected_hash = hash_arg("expectedHash")?;
        let skill_expected_fingerprint = hash_arg("expectedFingerprint")?;
        let pet_name = bounded_hatch_text(args.get("petName"), 80)?;
        let project_id = match args.get("projectId") {
            None | Some(Value::Null) => None,
            Some(Value::String(value)) if super::projects::is_safe_component(value) => {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let project_path = match args.get("projectPath") {
            None | Some(Value::Null) => None,
            Some(Value::String(value))
                if !value.is_empty()
                    && value.len() <= 4096
                    && !value.contains('\0')
                    && !value.chars().any(char::is_control) =>
            {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let hatch_description = bounded_hatch_text(args.get("description"), 500)?;
        let style = bounded_hatch_text(args.get("style"), 240)?;
        let idle_motion_style = match args.get("idleMotionStyle") {
            None => None,
            Some(Value::String(value)) if matches!(value.as_str(), "sway" | "vertical") => {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let hatch_task_id =
            valid_hatch_task_id_arg(args.get(if name == "authoring_attach_image" {
                "hatchTaskId"
            } else {
                "taskId"
            }))?;
        let hatch_slot_id = match args.get("slotId") {
            None => None,
            Some(Value::String(slot)) if valid_hatch_slot_id(slot) => Some(slot.clone()),
            _ => return Err("invalid-arguments"),
        };
        let hatch_retry_kind = match args.get("retryKind") {
            None => None,
            Some(Value::String(kind))
                if matches!(
                    kind.as_str(),
                    "retry-slot" | "resume-submission" | "rerun-qa" | "repackage"
                ) =>
            {
                Some(kind.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let skill_revision = match args.get("revision") {
            None | Some(Value::Null) => None,
            Some(Value::String(value))
                if value.len() == 64
                    && value
                        .chars()
                        .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f')) =>
            {
                Some(value.to_ascii_lowercase())
            }
            _ => return Err("invalid-arguments"),
        };
        let entrypoint = match args.get("entrypoint") {
            None | Some(Value::Null) => None,
            Some(Value::String(value)) if skill_run::valid_entrypoint(value) => Some(value.clone()),
            _ => return Err("invalid-arguments"),
        };
        let script_args = match args.get("args") {
            None | Some(Value::Null) => Vec::new(),
            Some(Value::Array(items)) if items.len() <= skill_run::MAX_SCRIPT_ARGS => {
                let mut parsed = Vec::with_capacity(items.len());
                for item in items {
                    let Some(value) = item.as_str() else {
                        return Err("invalid-arguments");
                    };
                    if value.len() > 4096 || value.contains('\0') {
                        return Err("invalid-arguments");
                    }
                    parsed.push(value.to_owned());
                }
                parsed
            }
            _ => return Err("invalid-arguments"),
        };
        let resources = match args.get("resources") {
            None | Some(Value::Null) => Vec::new(),
            Some(Value::Array(items)) if items.len() <= skill_run::MAX_RESOURCE_ARGS => {
                let mut parsed = Vec::with_capacity(items.len());
                for item in items {
                    let Some(value) = item.as_str() else {
                        return Err("invalid-arguments");
                    };
                    if !skill_run::valid_relative_path(value) {
                        return Err("invalid-arguments");
                    }
                    parsed.push(value.to_owned());
                }
                parsed
            }
            _ => return Err("invalid-arguments"),
        };
        // 工程模式（ZP-2026-0181）：skill_run 的 `project` 指向创作工程；pet_hatch_start
        // 用 `projectId` / `projectPath`（二者互斥）。
        let project_path = match name {
            "skill_run" => match args.get("project") {
                None | Some(Value::Null) => None,
                Some(Value::String(value)) if skill_run::valid_project_reference(value) => {
                    Some(value.clone())
                }
                _ => return Err("invalid-arguments"),
            },
            _ => project_path,
        };
        // Workspace inputs handed to the script: artifacts under the pet's own
        // authoring/inputs handoff directory (ZP-2026-0158 D) or, in project
        // mode, regular files inside the target project.
        let inputs = match args.get("inputs") {
            None | Some(Value::Null) => Vec::new(),
            Some(Value::Array(items)) if items.len() <= skill_run::MAX_INPUT_ARGS => {
                let mut parsed = Vec::with_capacity(items.len());
                for item in items {
                    let Some(value) = item.as_str() else {
                        return Err("invalid-arguments");
                    };
                    let inside_external_project = project_path
                        .as_deref()
                        .filter(|project| Path::new(project).is_absolute())
                        .is_some_and(|project| {
                            value
                                .strip_prefix(project)
                                .is_some_and(|rest| rest.starts_with('/'))
                        });
                    if !(skill_run::valid_input_path(value)
                        || skill_run::valid_project_input_path(value)
                        || inside_external_project)
                    {
                        return Err("invalid-arguments");
                    }
                    parsed.push(value.to_owned());
                }
                parsed
            }
            _ => return Err("invalid-arguments"),
        };
        let skill_runtime = match args.get("runtime") {
            None | Some(Value::Null) => None,
            Some(Value::String(value)) if matches!(value.as_str(), "node" | "python") => {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let timeout_secs = match args.get("timeout") {
            None | Some(Value::Null) => None,
            Some(Value::Number(value)) => value
                .as_u64()
                .filter(|value| (1..=skill_run::MAX_TIMEOUT_SECS).contains(value))
                .map(Some)
                .ok_or("invalid-arguments")?,
            _ => return Err("invalid-arguments"),
        };
        let payload_path = match args.get("path") {
            None | Some(Value::Null) => None,
            Some(Value::String(value))
                if !value.trim().is_empty() && !value.contains('\0') && value.len() <= 4096 =>
            {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        let source_kind = if name == "suite_package_select" {
            match (args.get("path"), args.get("sourceKind")) {
                (None, None) => Some(PackagePickerKind::File),
                (None, Some(value)) => {
                    Some(serde_json::from_value(value.clone()).map_err(|_| "invalid-arguments")?)
                }
                (Some(Value::String(_)), None) => None,
                _ => return Err("invalid-arguments"),
            }
        } else {
            None
        };
        let reference_path = match args.get("referencePath") {
            None | Some(Value::Null) => None,
            Some(Value::String(value))
                if !value.trim().is_empty() && !value.contains('\0') && value.len() <= 4096 =>
            {
                Some(value.clone())
            }
            _ => return Err("invalid-arguments"),
        };
        if name == "skills_read_reference"
            && (skill_id.is_none()
                || payload_path.is_none()
                || !payload_path.as_deref().is_some_and(valid_reference_path)
                || skill_offset.is_some_and(|offset| offset > 1)
                    && reference_expected_hash.is_none())
        {
            return Err("invalid-arguments");
        }
        let interaction_profile = match args.get("interactionProfile") {
            None | Some(Value::Null) => None,
            Some(profile) => Some(
                crate::commands::hatch_tasks::interaction::validate_interaction_profile(profile)
                    .map_err(|_| "invalid-arguments")?,
            ),
        };
        let action_plan = match args.get("actionPlan") {
            None | Some(Value::Null) => None,
            Some(plan) => {
                let normalized =
                    crate::commands::hatch_tasks::action_plan::validate_action_plan(plan)
                        .map_err(|_| "invalid-arguments")?;
                if let Some(profile) = interaction_profile.as_ref() {
                    crate::commands::hatch_tasks::action_plan::validate_plan_interaction(
                        profile,
                        &normalized,
                    )
                    .map_err(|_| "invalid-arguments")?;
                }
                Some(normalized)
            }
        };
        let image_provider = match args.get("imageProvider") {
            None => None,
            Some(provider) => Some(
                authoring::validate_image_provider(provider).map_err(|_| "invalid-arguments")?,
            ),
        };
        let generation_plan = match args.get("generationPlan") {
            None | Some(Value::Null) => None,
            Some(plan) => Some(
                crate::commands::hatch_tasks::generation_plan::validate(
                    plan,
                    action_plan.as_ref().ok_or("invalid-arguments")?,
                    false,
                )
                .map_err(|_| "invalid-arguments")?,
            ),
        };
        if action_plan.is_none()
            && interaction_profile
                .as_ref()
                .and_then(|profile| profile.get("freeActivity"))
                .and_then(Value::as_array)
                .is_some_and(|groups| !groups.is_empty())
        {
            return Err("invalid-arguments");
        }
        let enabled = match args.get("enabled") {
            None | Some(Value::Null) => None,
            Some(Value::Bool(value)) => Some(*value),
            _ => return Err("invalid-arguments"),
        };
        let workflow = match name {
            "app_explain_workflow" => match args.get("workflow").and_then(Value::as_str) {
                Some("import-pet-package") => Some("import-pet-package"),
                Some("upgrade-pet-package") => Some("upgrade-pet-package"),
                Some("activate-suite") => Some("activate-suite"),
                _ => return Err("invalid-arguments"),
            },
            _ => None,
        };
        // Required arguments are enforced here so the plan stage only sees
        // structurally complete calls, mirroring the worker contract.
        match name {
            "suite_package_inspect" | "suite_package_preview_install" => {
                if request_id.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "suite_package_install" => {
                // A known package path uses the same inbox handoff as a staged request.
                if request_id.is_none() && payload_path.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "suite_package_upgrade" => {
                if suite_id.is_none() || (request_id.is_none() && payload_path.is_none()) {
                    return Err("invalid-arguments");
                }
            }
            "suite_package_restore" => {
                if suite_id.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "suite_activate" => {
                if suite_id.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "skills_load" => {
                if skill_id.is_none()
                    || skill_offset.is_some() != skill_expected_fingerprint.is_some()
                {
                    return Err("invalid-arguments");
                }
            }
            "skills_read_reference" => {
                if skill_id.is_none() || payload_path.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "skills_set_external_discovery" => {
                if enabled.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "pet_hatch_start" => {
                if pet_name.is_none()
                    || (reference_path.is_none() && generation_plan.is_none())
                    || (project_id.is_some() && project_path.is_some())
                {
                    return Err("invalid-arguments");
                }
            }
            "pet_hatch_status" | "pet_hatch_cancel" | "pet_hatch_prepare_install" => {
                if hatch_task_id.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "pet_hatch_retry" => {
                if hatch_task_id.is_none()
                    || hatch_retry_kind.is_none()
                    || matches!(
                        hatch_retry_kind.as_deref(),
                        Some("retry-slot" | "resume-submission")
                    ) != hatch_slot_id.is_some()
                {
                    return Err("invalid-arguments");
                }
            }
            "skill_run" => {
                if skill_id.is_none() || skill_revision.is_none() || entrypoint.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "suite_package_status" => {
                if request_id.is_none() {
                    return Err("invalid-arguments");
                }
            }
            "authoring_attach_image" => {
                if object.values().any(Value::is_null) {
                    return Err("invalid-arguments");
                }
                let attachment = attachment_id.is_some()
                    && attachment_storage_ref.is_some()
                    && payload_path.is_none()
                    && hatch_task_id.is_none()
                    && hatch_slot_id.is_none();
                let external = attachment_id.is_none()
                    && attachment_storage_ref.is_none()
                    && hatch_task_id.is_none()
                    && hatch_slot_id.is_none()
                    && payload_path
                        .as_ref()
                        .is_some_and(|path| !path.chars().any(char::is_control));
                let hatch = hatch_task_id.is_some()
                    && hatch_slot_id.is_some()
                    && attachment_id.is_none()
                    && attachment_storage_ref.is_none()
                    && payload_path.is_none();
                if !attachment && !external && !hatch {
                    return Err("invalid-arguments");
                }
            }
            _ => {}
        }
        Ok(Self {
            name: name.to_owned(),
            memory,
            request_id,
            suite_id,
            payload_path,
            source_kind,
            workflow,
            skill_id,
            enabled,
            pet_name,
            hatch_description,
            style,
            idle_motion_style,
            reference_path,
            skill_offset,
            reference_limit,
            reference_expected_hash,
            skill_expected_fingerprint,
            interaction_profile,
            action_plan,
            generation_plan,
            image_provider,
            hatch_task_id,
            hatch_slot_id,
            hatch_retry_kind,
            project_id,
            project_path,
            skill_revision,
            entrypoint,
            script_args,
            resources,
            skill_runtime,
            timeout_secs,
            inputs,
            attachment_id,
            attachment_storage_ref,
        })
    }
}

fn valid_skill_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
}

/// Hatch task ids are opaque `hatch-<hex>` tokens shared by the parser and
/// the result validator.
fn valid_hatch_task_id(task_id: &str) -> bool {
    task_id.len() > 6
        && task_id.len() <= 96
        && task_id.starts_with("hatch-")
        && task_id[6..].chars().all(|c| c.is_ascii_hexdigit())
}

/// 工程位置：工作区相对路径（`/` 分隔，不含 `..` 或空段）或绝对路径。
fn valid_project_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 4096
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && !path
            .strip_prefix('/')
            .unwrap_or(path)
            .split('/')
            .any(|segment| segment.is_empty() || segment == "..")
        && (Path::new(path).is_absolute() || skill_run::valid_relative_path(path))
}

/// 工程结果字段成对出现：ID 是目录名，位置是工作区相对路径或绝对路径，并以同一个
/// 目录名结尾。
fn valid_project_location(id: &Value, path: &Value) -> bool {
    let (Some(id), Some(path)) = (id.as_str(), path.as_str()) else {
        return false;
    };
    super::projects::is_safe_component(id)
        && path.len() <= 4096
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && !path
            .strip_prefix('/')
            .unwrap_or(path)
            .split('/')
            .any(|segment| segment.is_empty() || segment == "..")
        && path.rsplit('/').next() == Some(id)
}

fn valid_hatch_slot_id(slot_id: &str) -> bool {
    !slot_id.is_empty()
        && slot_id.len() <= 161
        && slot_id.as_bytes()[0].is_ascii_alphanumeric()
        && slot_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~' | ':'))
}

fn valid_available_hatch_images(value: &Value) -> bool {
    value.as_array().is_some_and(|images| {
        images.len() <= 16
            && images.iter().all(|image| {
                image.as_object().is_some_and(|entry| {
                    entry.len() == 5
                        && entry.keys().all(|key| {
                            matches!(
                                key.as_str(),
                                "slotId" | "stage" | "bytes" | "sha256" | "mediaType"
                            )
                        })
                }) && image["slotId"].as_str().is_some_and(valid_hatch_slot_id)
                    && matches!(image["stage"].as_str(), Some("raw" | "final"))
                    && image["bytes"]
                        .as_u64()
                        .is_some_and(|n| n > 0 && n <= 8 * 1024 * 1024)
                    && image["sha256"].as_str().is_some_and(|hash| {
                        hash.len() == 64
                            && hash
                                .chars()
                                .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                    })
                    && matches!(
                        image["mediaType"].as_str(),
                        Some("image/png" | "image/jpeg" | "image/webp")
                    )
            })
    })
}

fn valid_hatch_retry_actions(value: &Value) -> bool {
    value.as_array().is_some_and(|actions| {
        actions.len() <= 16
            && actions.iter().all(|action| {
                action.as_object().is_some_and(|action| {
                    let kind = action.get("kind").and_then(Value::as_str);
                    let slot_id = action.get("slotId").and_then(Value::as_str);
                    let id = action.get("id").and_then(Value::as_str);
                    let has_slot = matches!(kind, Some("retry-slot" | "resume-submission"));
                    let id_matches_target = match kind {
                        Some("retry-slot") => {
                            slot_id.map(|slot| format!("retry-slot:{slot}")).as_deref() == id
                        }
                        Some("resume-submission") => {
                            slot_id
                                .map(|slot| format!("resume-submission:{slot}"))
                                .as_deref()
                                == id
                        }
                        Some("rerun-qa" | "repackage") => id == kind,
                        _ => false,
                    };
                    action.len() == if has_slot { 3 } else { 2 }
                        && id.is_some_and(|id| {
                            !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control)
                        })
                        && id_matches_target
                        && if has_slot {
                            slot_id.is_some_and(valid_hatch_slot_id)
                        } else {
                            slot_id.is_none() && matches!(kind, Some("rerun-qa" | "repackage"))
                        }
                })
            })
    })
}

fn valid_reference_path(path: &str) -> bool {
    let mut parts = path.split('/');
    matches!(parts.next(), Some("references"))
        && parts.clone().next().is_some()
        && !path.contains('\\')
        && !path.contains(':')
        && !path.chars().any(char::is_control)
        && !parts
            .clone()
            .any(|part| part.is_empty() || part == "." || part == "..")
        && matches!(
            Path::new(path)
                .extension()
                .and_then(|extension| extension.to_str())
                .map(str::to_ascii_lowercase)
                .as_deref(),
            Some("md" | "markdown" | "txt")
        )
}

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Which tools are read-only versus semantic side effects inside a task.
pub(crate) fn is_semantic_side_effect(name: &str) -> bool {
    matches!(
        name,
        "suite_package_install"
            | "suite_package_upgrade"
            | "suite_package_restore"
            | "suite_activate"
            | "skills_set_external_discovery"
            | "pet_hatch_start"
            | "pet_hatch_retry"
            | "skill_run"
            | "authoring_attach_image"
    )
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn is_host_tool(name: &str) -> bool {
    matches!(
        name,
        "ai_connection_list"
            | "suite_package_select"
            | "suite_package_inspect"
            | "suite_package_preview_install"
            | "suite_package_install"
            | "suite_package_upgrade"
            | "suite_package_restore"
            | "suite_activate"
            | "skills_set_external_discovery"
            | "pet_hatch_start"
            | "pet_hatch_retry"
            | "skill_run"
    )
}

/// 静态默认 kind（ZP-2026-0183）：切换与 Skill 源按明确指令直接执行，未知
/// 工具即时失败；三个花费工具的安全默认是确认，`plan` 在已同意计划覆盖或
/// 内置脚本身份可验证时才降级为 auto。
pub(crate) fn host_kind(name: &str) -> &'static str {
    match name {
        "pet_hatch_start" | "pet_hatch_retry" | "skill_run" => "confirm",
        _ => "auto",
    }
}

/// Facts the host needs to execute an inbox-backed tool. Verifies the request
/// exists; `verify` additionally re-hashes the payload against request.json.
fn inbox_facts(
    state: &Suite,
    request_id: &str,
    verify: bool,
    preferences_root: Option<&std::path::Path>,
) -> Result<InboxFacts, Value> {
    let request = inbox::read_request(&state.workspace, request_id).map_err(|code| fail(&code))?;
    if verify {
        inbox::verify_payload(&state.workspace, &request).map_err(|code| fail(&code))?;
    }
    let preferences_revision = preferences_root
        .and_then(|root| crate::commands::preferences::store_revision(root))
        .or(Some(0));
    Ok(InboxFacts {
        source_kind: request.source_kind,
        payload_sha256: request.payload_sha256,
        payload_bytes: request.payload_bytes,
        operation_id: request.operation_id,
        preferences_revision,
    })
}

fn host_request(
    state: &mut Suite,
    task_id: &str,
    attempt: usize,
    parsed: &ParsedAppTool,
    inbox: Option<InboxFacts>,
    kind: &str,
) -> (HostRequest, oneshot::Receiver<Value>) {
    let id = format!("host-{}-{}", task_id, attempt);
    let (sender, receiver) = oneshot::channel();
    let request = HostRequest {
        id: id.clone(),
        task_id: task_id.to_owned(),
        tool: parsed.name.clone(),
        kind: kind.to_owned(),
        request_id: parsed.request_id.clone(),
        suite_id: parsed.suite_id.clone(),
        payload_path: parsed.payload_path.clone(),
        source_kind: parsed.source_kind,
        skill_id: parsed.skill_id.clone(),
        enabled: parsed.enabled,
        pet_name: parsed.pet_name.clone(),
        hatch_description: parsed.hatch_description.clone(),
        style: parsed.style.clone(),
        idle_motion_style: parsed.idle_motion_style.clone(),
        reference_path: parsed.reference_path.clone(),
        interaction_profile: parsed.interaction_profile.clone(),
        action_plan: parsed.action_plan.clone(),
        generation_plan: parsed.generation_plan.clone(),
        hatch_task_id: parsed.hatch_task_id.clone(),
        hatch_slot_id: parsed.hatch_slot_id.clone(),
        hatch_retry_kind: parsed.hatch_retry_kind.clone(),
        project_id: parsed.project_id.clone(),
        project_path: parsed.project_path.clone(),
        skill_revision: parsed.skill_revision.clone(),
        entrypoint: parsed.entrypoint.clone(),
        skill_args: (!parsed.script_args.is_empty()).then(|| parsed.script_args.clone()),
        resources: (!parsed.resources.is_empty()).then(|| parsed.resources.clone()),
        skill_inputs: (!parsed.inputs.is_empty()).then(|| parsed.inputs.clone()),
        skill_runtime: parsed.skill_runtime.clone(),
        timeout_secs: parsed.timeout_secs,
        inbox,
        created_at: now_ms(),
    };
    if let Some(active) = state.active.get_mut(task_id) {
        active.pending_host = Some((id, sender));
        active.renderer_claimed_host_request = false;
    }
    (request, receiver)
}

/// Builds the execution plan after argument validation. Host tools leave the
/// task in `waiting-host` until the chat window resolves the request. The
/// three spend-bearing tools decide their kind dynamically (ZP-2026-0183):
/// an approved generation plan covers identical starts in the same
/// conversation and retries of its tasks; a bundled script with a verifiable
/// identity runs directly.
pub(super) fn plan(
    state: &mut Suite,
    task_id: &str,
    attempt: usize,
    parsed: &ParsedAppTool,
    preferences_root: Option<&std::path::Path>,
    skills_env: Option<&crate::commands::skills::SkillsEnv>,
) -> Result<AppToolPlan, Value> {
    match parsed.name.as_str() {
        "memory" => Ok(AppToolPlan::Local(LocalExecution::Memory(
            parsed
                .memory
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
        ))),
        "app_list_capabilities" => Ok(AppToolPlan::Local(LocalExecution::Capabilities)),
        "app_explain_workflow" => Ok(AppToolPlan::Local(LocalExecution::Workflow(
            parsed.workflow.unwrap_or("import-pet-package"),
        ))),
        "suite_list" => Ok(AppToolPlan::Local(LocalExecution::SuiteList)),
        "inbox_status" => Ok(AppToolPlan::Local(LocalExecution::InboxStatus)),
        "skills_list" => Ok(AppToolPlan::Local(LocalExecution::SkillList)),
        "skills_load" => Ok(AppToolPlan::Local(LocalExecution::SkillLoad {
            skill_id: parsed
                .skill_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
            offset: parsed.skill_offset,
            expected_fingerprint: parsed.skill_expected_fingerprint.clone(),
        })),
        "skills_read_reference" => Ok(AppToolPlan::Local(LocalExecution::SkillReadReference {
            skill_id: parsed
                .skill_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
            path: parsed
                .payload_path
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
            offset: parsed.skill_offset.unwrap_or(1),
            limit: parsed.reference_limit.unwrap_or(2000),
            expected_hash: parsed.reference_expected_hash.clone(),
            expected_fingerprint: parsed.skill_expected_fingerprint.clone(),
        })),
        "ai_connection_list" | "suite_package_select" => {
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                None,
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "suite_package_inspect" | "suite_package_preview_install" => {
            let request_id = parsed
                .request_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?;
            // Previews bind the preferences revision so an install can detect
            // that the library changed between preview and confirmation.
            let revision_root = if parsed.name == "suite_package_preview_install" {
                preferences_root
            } else {
                None
            };
            let facts = inbox_facts(state, &request_id, false, revision_root)?;
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                Some(facts),
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "suite_package_install" | "suite_package_upgrade" => {
            // Verifies the delivered payload before the host submits the job;
            // a bare path is delivered by the host through the same inbox.
            let facts = match parsed.request_id.as_deref() {
                Some(request_id) => Some(inbox_facts(
                    state,
                    request_id,
                    true,
                    (parsed.name == "suite_package_upgrade")
                        .then_some(preferences_root)
                        .flatten(),
                )?),
                None => None,
            };
            if parsed.name == "suite_package_upgrade" {
                let suite_id = parsed
                    .suite_id
                    .as_deref()
                    .ok_or_else(|| fail("invalid-arguments"))?;
                if let Some(root) = preferences_root {
                    if !crate::commands::preferences::suite_exists(root, suite_id) {
                        return Err(fail("suite-not-found"));
                    }
                }
            }
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                facts,
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "suite_package_restore" => {
            let suite_id = parsed
                .suite_id
                .as_deref()
                .ok_or_else(|| fail("invalid-arguments"))?;
            if let Some(root) = preferences_root {
                if !crate::commands::preferences::suite_exists(root, suite_id) {
                    return Err(fail("suite-not-found"));
                }
            }
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                None,
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "suite_activate" => {
            let suite_id = parsed
                .suite_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?;
            if let Some(root) = preferences_root {
                if !crate::commands::preferences::suite_exists(root, &suite_id) {
                    return Err(fail("suite-not-found"));
                }
            }
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                None,
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "skills_set_external_discovery" => {
            if parsed.enabled.is_none() {
                return Err(fail("invalid-arguments"));
            }
            let (request, receiver) = host_request(
                state,
                task_id,
                attempt,
                parsed,
                None,
                host_kind(&parsed.name),
            );
            Ok(AppToolPlan::Host { request, receiver })
        }
        "pet_hatch_start" => {
            if parsed.pet_name.is_none()
                || (parsed.reference_path.is_none() && parsed.generation_plan.is_none())
            {
                return Err(fail("invalid-arguments"));
            }
            // 已同意计划覆盖范围内的 start 直接执行；新计划、换了花费范围或
            // 没有对话锚点的请求回到确认。
            let kind = match parsed
                .generation_plan
                .as_ref()
                .and_then(generation_plan_identity)
            {
                Some(identity) if generation_plan_covered(state, task_id, &identity) => "auto",
                _ => "confirm",
            };
            let (request, receiver) = host_request(state, task_id, attempt, parsed, None, kind);
            Ok(AppToolPlan::Host { request, receiver })
        }
        "pet_hatch_retry" => {
            let kind = if hatch_retry_covered(state, parsed.hatch_task_id.as_ref()) {
                "auto"
            } else {
                "confirm"
            };
            let (request, receiver) = host_request(state, task_id, attempt, parsed, None, kind);
            Ok(AppToolPlan::Host { request, receiver })
        }
        "skill_run" => {
            if parsed.skill_id.is_none()
                || parsed.skill_revision.is_none()
                || parsed.entrypoint.is_none()
            {
                return Err(fail("invalid-arguments"));
            }
            let kind = match (
                skills_env,
                parsed.skill_id.as_deref(),
                parsed.entrypoint.as_deref(),
            ) {
                (Some(env), Some(skill_id), Some(entrypoint))
                    if builtin_entrypoint_verified(env, skill_id, entrypoint) =>
                {
                    "auto"
                }
                _ => "confirm",
            };
            let (request, receiver) = host_request(state, task_id, attempt, parsed, None, kind);
            Ok(AppToolPlan::Host { request, receiver })
        }
        "pet_hatch_status" => Ok(AppToolPlan::Local(LocalExecution::HatchStatus(
            parsed
                .hatch_task_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
        ))),
        "pet_hatch_cancel" => Ok(AppToolPlan::Local(LocalExecution::HatchCancel(
            parsed
                .hatch_task_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
        ))),
        "pet_hatch_prepare_install" => Ok(AppToolPlan::Local(LocalExecution::HatchPrepareInstall(
            parsed
                .hatch_task_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
        ))),
        "authoring_check" => Ok(AppToolPlan::Local(LocalExecution::AuthoringCheck {
            image_provider: parsed.image_provider.clone(),
        })),
        "authoring_attach_image" if parsed.hatch_task_id.is_some() => {
            Ok(AppToolPlan::Local(LocalExecution::AuthoringHatchImage {
                task_id: parsed
                    .hatch_task_id
                    .clone()
                    .ok_or_else(|| fail("invalid-arguments"))?,
                slot_id: parsed
                    .hatch_slot_id
                    .clone()
                    .ok_or_else(|| fail("invalid-arguments"))?,
            }))
        }
        "authoring_attach_image" if parsed.payload_path.is_some() => {
            Ok(AppToolPlan::Local(LocalExecution::AuthoringExternalImage {
                path: parsed
                    .payload_path
                    .clone()
                    .ok_or_else(|| fail("invalid-arguments"))?,
                authorization: None,
            }))
        }
        "authoring_attach_image" => Ok(AppToolPlan::Local(LocalExecution::AuthoringAttachImage(
            authoring_attach::AttachRequest {
                attachment_id: parsed
                    .attachment_id
                    .clone()
                    .ok_or_else(|| fail("invalid-arguments"))?,
                storage_ref: parsed
                    .attachment_storage_ref
                    .clone()
                    .ok_or_else(|| fail("invalid-arguments"))?,
            },
        ))),
        "suite_package_status" => Ok(AppToolPlan::Local(LocalExecution::SuitePackageStatus(
            parsed
                .request_id
                .clone()
                .ok_or_else(|| fail("invalid-arguments"))?,
        ))),
        _ => Err(fail("unsupported-tool")),
    }
}

#[derive(Clone)]
pub(crate) struct LocalContext {
    pub workspace: std::path::PathBuf,
    /// 用户 profile 的 data 根（canonical preferences）。
    pub preferences_root: Option<PathBuf>,
    /// 用户 profile 根：助理私有目录（含私人记忆）从这里派生，不从工作区路径反推。
    pub profile_home: Option<PathBuf>,
    /// 用户 profile 的 conversations 根：受控的聊天附件交接读取。
    pub chat_root: Option<PathBuf>,
    pub skills_env: Option<crate::commands::skills::SkillsEnv>,
    pub skills_snapshot: Option<std::sync::Arc<crate::commands::skills::ChatSkillSnapshot>>,
    pub suite_id: Option<String>,
    pub hatch_root: Option<PathBuf>,
    pub install_root: Option<PathBuf>,
    pub platform: &'static str,
    pub app_version: &'static str,
    pub authoring: authoring::AuthoringProbes,
}

/// Bounded projection of a hatch task snapshot for model-facing tool
/// results: opaque ids, status machine facts and low-sensitive summaries
/// only — never run paths, prompts or provider payloads.
fn project_hatch_snapshot(snapshot: &Value) -> Value {
    json!({
        "taskId": snapshot["taskId"],
        "status": snapshot["status"],
        "phase": snapshot["phase"],
        "petName": snapshot["petName"],
        "interaction": snapshot["interaction"],
        "progress": snapshot["progress"],
        "failure": snapshot["failure"],
        "artifact": snapshot["artifact"],
        "availableImages": snapshot.get("availableImages").cloned().unwrap_or_else(|| json!([])),
        "availableImagesTruncated": snapshot["availableImagesTruncated"].as_bool().unwrap_or(false),
        "retryActions": snapshot.get("retryActions").cloned().unwrap_or_else(|| json!([])),
    })
}

/// 生成任务所在的任务根：先看 application support 里由控制台启动的任务，再看当前
/// 工作区里承接它的创作工程（ZP-2026-0181）。两处都没有时沿用 application support
/// 的根，让门面报出统一的“任务不存在”。
fn hatch_task_root(context: &LocalContext, task_id: &str) -> Result<PathBuf, &'static str> {
    if let Some(root) = context
        .hatch_root
        .as_deref()
        .filter(|root| crate::commands::hatch_tasks::hatch_task_exists(root, task_id))
    {
        return Ok(root.to_path_buf());
    }
    if !context.workspace.as_os_str().is_empty() {
        if let Some(root) = super::projects::hatch_root_for_task(&context.workspace, task_id) {
            return Ok(root);
        }
    }
    context.hatch_root.clone().ok_or("hatch-unavailable")
}

fn execute_hatch_local(execution: &LocalExecution, context: &LocalContext) -> Value {
    let task_id = match execution {
        LocalExecution::HatchStatus(task_id)
        | LocalExecution::HatchCancel(task_id)
        | LocalExecution::HatchPrepareInstall(task_id) => task_id,
        _ => return fail("invalid-arguments"),
    };
    let hatch_root = match hatch_task_root(context, task_id) {
        Ok(root) => root,
        Err(code) => return fail(code),
    };
    // 状态变化写回工程记录与索引；纯尽力而为，不影响工具结果。
    let observe = |snapshot: &Value| {
        super::projects::observe_hatch_status(&context.workspace, task_id, snapshot);
    };
    match execution {
        LocalExecution::HatchStatus(_) => {
            match crate::commands::hatch_tasks::app_tool_hatch_status(&hatch_root, task_id) {
                Ok(snapshot) => {
                    observe(&snapshot);
                    json!({
                        "ok": true, "code": "ok",
                        "task": project_hatch_snapshot(&snapshot),
                    })
                }
                Err(error) => fail(&hatch_error_code(&error)),
            }
        }
        LocalExecution::HatchCancel(_) => {
            match crate::commands::hatch_tasks::app_tool_hatch_cancel(&hatch_root, task_id) {
                Ok(snapshot) => {
                    observe(&snapshot);
                    json!({
                        "ok": true, "code": "ok",
                        "task": project_hatch_snapshot(&snapshot),
                    })
                }
                Err(error) => fail(&hatch_error_code(&error)),
            }
        }
        LocalExecution::HatchPrepareInstall(_) => {
            let package = match crate::commands::hatch_tasks::app_tool_hatch_package_path(
                &hatch_root,
                task_id,
            ) {
                Ok(package) => package,
                Err(error) => return fail(&hatch_error_code(&error)),
            };
            match inbox::deliver(&context.workspace, &package) {
                Ok(request) => json!({
                    "ok": true, "code": "ok",
                    "requestId": request.request_id,
                    "sourceKind": request.source_kind,
                    "payloadBytes": request.payload_bytes,
                    "payloadSha256": request.payload_sha256,
                }),
                Err(code) => fail(&code),
            }
        }
        _ => fail("invalid-arguments"),
    }
}

/// Maps facade error sentences onto kebab-case tool codes.
fn hatch_error_code(error: &str) -> String {
    let lowered = error.to_lowercase();
    if lowered.contains("not found") {
        "hatch-task-not-found".to_owned()
    } else if lowered.contains("package is not ready") {
        "hatch-package-not-ready".to_owned()
    } else if lowered.contains("invalid hatch task id") {
        "invalid-arguments".to_owned()
    } else {
        "hatch-command-failed".to_owned()
    }
}

fn execute_memory(
    request: &MemoryToolCall,
    context: &LocalContext,
    still_valid: impl Fn() -> bool,
) -> Value {
    let Some(local_root) = context.preferences_root.as_deref() else {
        return fail("preferences-unavailable");
    };
    let Some(suite_id) = context.suite_id.as_deref() else {
        return fail("suite-not-found");
    };
    // profile home is captured by the native suite resolver, not model input;
    // private memory lives under data/assistant-private/<suite-hash>/context.
    let Some(root) = context.profile_home.as_deref() else {
        return fail("memory-unavailable");
    };
    let result = if request.operation == "read" {
        super::memory::read_for_suite(root, local_root, suite_id)
    } else {
        use super::memory::MemoryOperation;
        let operation = match request.operation.as_str() {
            "add" => MemoryOperation::Add {
                content: request.content.clone().unwrap_or_default(),
            },
            "patch" => MemoryOperation::Patch {
                target: request.target.clone().unwrap_or_default(),
                content: request.content.clone().unwrap_or_default(),
            },
            "remove" => MemoryOperation::Remove {
                target: request.target.clone().unwrap_or_default(),
            },
            _ => return fail("invalid-arguments"),
        };
        super::memory::apply_for_suite(
            root,
            local_root,
            suite_id,
            request.expected_revision.unwrap_or(0),
            operation,
            || {
                still_valid()
                    && matches!(
                        crate::commands::preferences::PreferencesStore::new(local_root).load(),
                        crate::commands::preferences::LoadStatus::Ready { preferences, .. }
                            if preferences["suiteLibrary"]["activeSuiteId"].as_str() == Some(suite_id)
                    )
            },
        )
    };
    match result {
        Ok(snapshot) => {
            json!({"ok": true, "code": "ok", "content": snapshot.content, "revision": snapshot.revision, "used": snapshot.used, "limit": snapshot.limit})
        }
        Err(code) => fail(&code),
    }
}

pub(crate) fn execute_local(execution: &LocalExecution, context: &LocalContext) -> Value {
    match execution {
        #[cfg(test)]
        LocalExecution::TestGate { started, release } => {
            let _ = started.send(());
            release.recv().unwrap_or_else(|_| fail("test-gate-closed"))
        }
        LocalExecution::Memory(request) => execute_memory(request, context, || false),
        LocalExecution::Capabilities => json!({
            "ok": true, "code": "ok",
            "toolVersion": APP_TOOL_CONTRACT_VERSION,
            "appVersion": context.app_version,
            "platform": context.platform,
            "capabilities": capability_manifest(),
        }),
        LocalExecution::Workflow(workflow) => json!({
            "ok": true, "code": "ok",
            "workflow": workflow,
            "steps": workflow_steps(workflow),
        }),
        LocalExecution::SuiteList => match context
            .preferences_root
            .as_deref()
            .and_then(crate::commands::preferences::suite_library)
        {
            Some(library) => json!({"ok": true, "code": "ok", "suites": library}),
            None => fail("preferences-unavailable"),
        },
        LocalExecution::InboxStatus => json!({
            "ok": true, "code": "ok",
            "requests": inbox::status(&context.workspace),
        }),
        LocalExecution::SkillList => match &context.skills_env {
            Some(env) => crate::commands::skills::project_turn_skill_list(
                env,
                context.suite_id.as_deref(),
                context.skills_snapshot.as_deref(),
            ),
            None => fail("skills-unavailable"),
        },
        LocalExecution::SkillLoad {
            skill_id,
            offset,
            expected_fingerprint,
        } => match &context.skills_env {
            Some(env) => crate::commands::skills::project_turn_skill_load(
                env,
                context.suite_id.as_deref(),
                context.skills_snapshot.as_deref(),
                skill_id,
                *offset,
                expected_fingerprint.as_deref(),
            ),
            None => fail("skills-unavailable"),
        },
        LocalExecution::SkillReadReference {
            skill_id,
            path,
            offset,
            limit,
            expected_hash,
            expected_fingerprint,
        } => match &context.skills_env {
            Some(env) => crate::commands::skills::project_turn_skill_read_reference(
                env,
                context.suite_id.as_deref(),
                context.skills_snapshot.as_deref(),
                skill_id,
                path,
                *offset,
                *limit,
                expected_hash.as_deref(),
                expected_fingerprint.as_deref(),
            ),
            None => fail("skills-unavailable"),
        },
        LocalExecution::HatchStatus(_)
        | LocalExecution::HatchCancel(_)
        | LocalExecution::HatchPrepareInstall(_) => execute_hatch_local(execution, context),
        LocalExecution::AuthoringCheck { image_provider } => {
            authoring::check_with_provider(context, image_provider.as_ref())
        }
        LocalExecution::AuthoringAttachImage(request) => {
            authoring_attach::attach(context.chat_root.as_deref(), &context.workspace, request)
        }
        LocalExecution::AuthoringHatchImage { task_id, slot_id } => {
            match hatch_task_root(context, task_id) {
                Ok(root) => authoring_attach::attach_hatch_image(
                    &context.workspace,
                    Some(root.as_path()),
                    task_id,
                    slot_id,
                ),
                Err(code) => fail(code),
            }
        }
        // Only TaskGuard can attach the scoped native read authorization.
        LocalExecution::AuthoringExternalImage {
            authorization: Some(operation),
            ..
        } => operation.copy_authoring_image(),
        LocalExecution::AuthoringExternalImage { .. } => fail("permission-denied"),
        LocalExecution::SuitePackageStatus(operation_id) => {
            let Some(install_root) = context.install_root.as_deref() else {
                return fail("install-jobs-unavailable");
            };
            match crate::commands::install_jobs::status(install_root, operation_id) {
                Ok(job) => {
                    let result = job.result.as_ref();
                    json!({
                        "ok": true, "code": "ok",
                        "operationId": job.operation_id,
                        "operationKind": job.operation_kind,
                        "status": job.status,
                        "suiteId": result.map(|result| result.suite_id.clone()),
                        "suiteName": result.map(|result| result.suite_name.clone()),
                        "assetCount": result.map(|result| result.asset_count),
                        "errorCode": job.error_code.clone(),
                        "updatedAt": job.updated_at,
                    })
                }
                Err(_) => fail("install-job-not-found"),
            }
        }
    }
}

fn capability_entry(
    name: &str,
    permissions: &str,
    side_effects: &str,
    user_choice: bool,
    reversible: bool,
) -> Value {
    json!({
        "name": name, "available": true, "reason": null,
        "permissions": permissions, "sideEffects": side_effects,
        "userChoice": user_choice, "reversible": reversible,
    })
}

fn capability_manifest() -> Vec<Value> {
    vec![
        capability_entry("file-tools", "approval", "workspace-write", true, true),
        capability_entry("web_search", "approval", "none", true, true),
        capability_entry("web_fetch", "approval", "none", true, true),
        capability_entry("exec_start", "approval", "foreground-process", true, false),
        capability_entry(
            "write_stdin",
            "task-process-session",
            "foreground-process",
            false,
            false,
        ),
        capability_entry("image_import", "approval", "workspace-write", true, true),
        capability_entry("image_crop", "approval", "workspace-write", true, true),
        capability_entry("app_list_capabilities", "none", "none", false, true),
        capability_entry("app_explain_workflow", "none", "none", false, true),
        capability_entry("suite_list", "none", "none", false, true),
        capability_entry("ai_connection_list", "none", "none", false, true),
        capability_entry("inbox_status", "none", "none", false, true),
        capability_entry("memory", "current-suite", "memory-read-write", false, true),
        capability_entry("suite_package_select", "none", "inbox-write", false, true),
        capability_entry("suite_package_inspect", "none", "none", false, true),
        capability_entry("suite_package_preview_install", "none", "none", false, true),
        capability_entry(
            "suite_package_install",
            "none",
            "install-new-suite",
            false,
            true,
        ),
        capability_entry(
            "suite_package_upgrade",
            "none",
            "replace-suite-package",
            false,
            true,
        ),
        capability_entry(
            "suite_package_restore",
            "none",
            "restore-suite-package",
            false,
            true,
        ),
        capability_entry("suite_activate", "none", "switch-active-suite", false, true),
        capability_entry("skills_list", "none", "none", false, true),
        capability_entry("skills_load", "none", "none", false, true),
        capability_entry("skills_read_reference", "none", "none", false, true),
        capability_entry(
            "skills_set_external_discovery",
            "none",
            "change-skill-setting",
            false,
            true,
        ),
        capability_entry(
            "pet_hatch_start",
            "approval",
            "start-generation-task",
            true,
            false,
        ),
        capability_entry("pet_hatch_status", "none", "none", false, true),
        capability_entry(
            "pet_hatch_retry",
            "approval",
            "retry-generation-task",
            true,
            false,
        ),
        capability_entry(
            "pet_hatch_cancel",
            "none",
            "cancel-generation-task",
            false,
            true,
        ),
        capability_entry(
            "pet_hatch_prepare_install",
            "none",
            "inbox-write",
            false,
            true,
        ),
        capability_entry("authoring_check", "none", "none", false, true),
        // Local tool: the write lands inside this pet's own authoring
        // workspace without a host card, so the manifest must not claim
        // approval or a user choice that never happens.
        capability_entry(
            "authoring_attach_image",
            "none",
            "workspace-write",
            false,
            true,
        ),
        capability_entry("suite_package_status", "none", "none", false, true),
        capability_entry("skill_run", "approval", "run-skill-script", true, false),
    ]
}

fn workflow_steps(workflow: &str) -> Vec<Value> {
    match workflow {
        "activate-suite" => vec![
            json!({"name": "list", "description": "Call suite_list to show installed suites and identify the target suiteId. When several suites share the requested name or the target is unclear, ask in ordinary chat instead of activating.", "userAction": null}),
            json!({"name": "activate", "description": "Call suite_activate with that suiteId when the request unambiguously names one installed suite; the host switches directly and the tool result reports the outcome.", "userAction": null}),
            json!({"name": "report", "description": "Report the new active suite from the tool result; an activation failure carries its reason.", "userAction": null}),
        ],
        "upgrade-pet-package" => vec![
            json!({"name": "target", "description": "Call suite_list, then choose an explicit suiteId. Package metadata and names never choose a target.", "userAction": null}),
            json!({"name": "select", "description": "Use the known replacement package path or requestId. For inspection, stage a known path with suite_package_select. Without a source, open the system package picker.", "userAction": "Choose a replacement package only when its source is missing."}),
            json!({"name": "upgrade", "description": "Call suite_package_upgrade with the requestId and explicit suiteId. It replaces all package-managed fields and keeps the suite identity and active selection.", "userAction": null}),
            json!({"name": "status", "description": "If pending, query suite_package_status with the returned operationId. Restore the previous package with suite_package_restore if the new version is not usable.", "userAction": null}),
        ],
        _ => vec![
            json!({"name": "intent", "description": "An explicit request to install or create and install authorizes this install. If intent is unclear, ask in ordinary chat. A request only to make, inspect or preview a package ends without installing it.", "userAction": null}),
            json!({"name": "source", "description": "Use the known package path or requestId directly. With no source, call suite_package_select to open the system file picker, or pass sourceKind=directory for a package directory. Stop if the picker is canceled.", "userAction": "Choose a package only when its source is missing."}),
            json!({"name": "inspect", "description": "For an optional summary or preview, stage a known path with suite_package_select if needed, then use suite_package_inspect or suite_package_preview_install with its requestId.", "userAction": null}),
            json!({"name": "install", "description": "Call suite_package_install directly with the path or requestId. The host validates and adds a new suite. For pending results, use suite_package_status with the same operationId. Report success on committed.", "userAction": null}),
        ],
    }
}

fn valid_connection_list(connections: &Value) -> bool {
    let bounded = |value: &Value, max_bytes| {
        value.as_str().is_some_and(|text| {
            !text.is_empty()
                && text.len() <= max_bytes
                && !text
                    .bytes()
                    .any(|byte| matches!(byte, 0..=8 | 11..=12 | 14..=31))
        })
    };
    connections.as_array().is_some_and(|entries| {
        entries.len() <= 32
            && entries.iter().all(|entry| {
                entry.as_object().is_some_and(|fields| {
                    fields.len() == 7
                        && bounded(&entry["connectionId"], MAX_AI_CONNECTION_ID_BYTES)
                        && bounded(&entry["name"], 200)
                        && bounded(&entry["provider"], 64)
                        && fields
                            .get("defaultModel")
                            .is_some_and(|value| value.is_null() || bounded(value, 256))
                        && entry["credentialPresent"].is_boolean()
                        && entry["available"].is_boolean()
                        && fields
                            .get("reason")
                            .is_some_and(|value| value.is_null() || bounded(value, 64))
                })
            })
    })
}

/// Strict result validation mirrored from the worker contract. The resolve
/// boundary rejects anything the model must not read back.
pub(crate) fn valid_result(name: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let ok = value["ok"].as_bool();
    let code = value["code"].as_str().unwrap_or_default();
    let valid_code = !code.is_empty()
        && code.len() <= 64
        && code.chars().enumerate().all(|(index, c)| {
            c.is_ascii_lowercase() || c.is_ascii_digit() || (index > 0 && c == '-')
        })
        && code.starts_with(|c: char| c.is_ascii_lowercase());
    if !valid_code || ok.is_none() {
        return false;
    }
    if serde_json::to_vec(value).map_or(true, |bytes| bytes.len() > MAX_RESULT_BYTES) {
        return false;
    }
    let keys: Vec<&str> = object
        .keys()
        .map(|key| key.as_str())
        .filter(|key| *key != "recordWarning")
        .collect();
    if object
        .get("recordWarning")
        .is_some_and(|warning| warning != &json!("state-write-failed"))
    {
        return false;
    }
    if ok == Some(false) {
        if name == "skills_load" && code == "skill-too-large" {
            return keys.len() == 4
                && value["entryBytes"].as_u64().is_some_and(|bytes| {
                    bytes > MAX_SKILL_ENTRY_BYTES && bytes <= 9_007_199_254_740_991
                })
                && value["maxEntryBytes"].as_u64() == Some(MAX_SKILL_ENTRY_BYTES);
        }
        return keys.len() == 2;
    }
    let allowed: &[&str] = match name {
        "app_list_capabilities" => &[
            "ok",
            "code",
            "toolVersion",
            "appVersion",
            "platform",
            "capabilities",
        ],
        "app_explain_workflow" => &["ok", "code", "workflow", "steps"],
        "suite_list" => &["ok", "code", "suites"],
        "ai_connection_list" => &["ok", "code", "connections"],
        "inbox_status" => &["ok", "code", "requests"],
        "suite_package_select" => &[
            "ok",
            "code",
            "requestId",
            "sourceKind",
            "payloadBytes",
            "payloadSha256",
        ],
        "suite_package_inspect" => &[
            "ok",
            "code",
            "requestId",
            "packageName",
            "packageId",
            "author",
            "version",
            "assetCount",
            "routeCount",
            "personaSummary",
            "interactionOrigin",
            "interactionRoutes",
            "warnings",
        ],
        "suite_package_preview_install" => &[
            "ok",
            "code",
            "requestId",
            "suiteId",
            "suiteName",
            "assetCount",
            "routeCount",
            "personaImported",
            "knowledgeSkillImported",
            "interactionOrigin",
            "interactionRoutes",
            "risks",
        ],
        "suite_package_install" => &[
            "ok",
            "code",
            "operationId",
            "requestId",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
        ],
        "suite_package_upgrade" | "suite_package_restore" => &[
            "ok",
            "code",
            "operationId",
            "operationKind",
            "requestId",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
        ],
        "suite_activate" => &["ok", "code", "suiteId", "previousSuiteId"],
        "memory" => &["ok", "code", "content", "revision", "used", "limit"],
        "skills_list" => &[
            "ok",
            "code",
            "externalDiscovery",
            "skills",
            "sources",
            "omittedCount",
        ],
        "skills_load" => &[
            "ok",
            "code",
            "skillId",
            "name",
            "description",
            "sourceKind",
            "diagnostic",
            "fingerprint",
            "body",
            "bodyTruncated",
            "nextOffset",
        ],
        "skills_read_reference" => &[
            "ok",
            "code",
            "skillId",
            "path",
            "fingerprint",
            "hash",
            "content",
            "totalLines",
            "nextOffset",
            "truncated",
        ],
        "skills_set_external_discovery" => &["ok", "code", "externalDiscovery"],
        "pet_hatch_start" => &[
            "ok",
            "code",
            "taskId",
            "status",
            "phase",
            "petName",
            "projectId",
            "projectPath",
        ],
        "pet_hatch_retry" => &["ok", "code", "taskId", "status", "phase", "petName"],
        "pet_hatch_status" | "pet_hatch_cancel" => &["ok", "code", "task"],
        "pet_hatch_prepare_install" => &[
            "ok",
            "code",
            "requestId",
            "sourceKind",
            "payloadBytes",
            "payloadSha256",
        ],
        "authoring_check" => &["ok", "code", "readinessVersion", "phases"],
        "authoring_attach_image" => &[
            "ok",
            "code",
            "attachmentId",
            "artifactPath",
            "sha256",
            "bytes",
            "mediaType",
            "slotId",
            "stage",
        ],
        "suite_package_status" => &[
            "ok",
            "code",
            "operationId",
            "operationKind",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
            "errorCode",
            "updatedAt",
        ],
        "skill_run" => &[
            "ok",
            "code",
            "skillId",
            "revision",
            "runtime",
            "entrypoint",
            "runDirectory",
            "exitCode",
            "durationMs",
            "content",
            "truncated",
            "resourceCount",
            "projectPath",
        ],
        _ => return false,
    };
    let optional_operation_kind = allowed.contains(&"operationKind")
        && matches!(name, "suite_package_install" | "suite_package_status")
        && value.get("operationKind").is_none();
    // 经由旧版宿主路线启动的生成任务没有工程字段；有工程时两个字段成对出现。
    let optional_project = name == "pet_hatch_start"
        && value.get("projectId").is_none()
        && value.get("projectPath").is_none();
    // 工程模式下的 skill_run 带工程位置；旧路线没有。
    let optional_run_project = name == "skill_run" && value.get("projectPath").is_none();
    let optional_skill_omissions = name == "skills_list" && value.get("omittedCount").is_none();
    let expected_fields = if name == "authoring_attach_image"
        && value.get("slotId").is_none()
        && value.get("stage").is_none()
    {
        allowed.len() - 2
    } else if optional_run_project || optional_skill_omissions {
        allowed.len() - 1
    } else if optional_project {
        allowed.len() - 2
    } else if optional_operation_kind {
        allowed.len() - 1
    } else {
        allowed.len()
    };
    if keys.len() != expected_fields || keys.iter().any(|key| !allowed.contains(key)) {
        return false;
    }
    // Success payloads always use the shared ok code and bounded scalars.
    if value["code"] != "ok" {
        return false;
    }
    let bounded = |field: &str, max: usize| -> bool {
        value[field].is_null()
            || value[field]
                .as_str()
                .is_some_and(|text| !text.is_empty() && text.len() <= max)
    };
    let count =
        |field: &str| -> bool { value[field].as_u64().is_some_and(|count| count <= 100_000) };
    let array = |field: &str, max: usize| -> bool {
        value[field]
            .as_array()
            .is_some_and(|items| items.len() <= max)
    };
    match name {
        "memory" => {
            value["content"].as_str().is_some_and(|content| {
                content.chars().count() <= 4000
                    && !content.chars().any(|character| {
                        character.is_control() && !matches!(character, '\n' | '\r' | '\t')
                    })
                    && value["used"].as_u64() == Some(content.chars().count() as u64)
            }) && value["revision"]
                .as_u64()
                .is_some_and(|revision| revision <= 9_007_199_254_740_991)
                && value["limit"] == 4000
        }
        "app_list_capabilities" => {
            value["toolVersion"].as_u64().is_some_and(|v| v > 0)
                && value["capabilities"].as_array().is_some_and(|items| {
                    items.len() <= MAX_CAPABILITY_ENTRIES
                        && items.iter().all(|entry| {
                            entry["name"].is_string()
                                && entry["available"].is_boolean()
                                && entry["permissions"].is_string()
                                && entry["sideEffects"].is_string()
                                && entry["userChoice"].is_boolean()
                                && entry["reversible"].is_boolean()
                                && (entry["reason"].is_null() || entry["reason"].is_string())
                        })
                })
        }
        "app_explain_workflow" => value["workflow"].is_string() && array("steps", 16),
        "suite_list" => array("suites", MAX_ARRAY_ITEMS),
        "ai_connection_list" => valid_connection_list(&value["connections"]),
        "inbox_status" => array("requests", 16),
        "suite_package_select" => {
            value["requestId"].is_string()
                && value["sourceKind"]
                    .as_str()
                    .is_some_and(|kind| matches!(kind, "zpet" | "zip" | "directory"))
                && value["payloadBytes"].as_u64().is_some_and(|v| v > 0)
                && value["payloadSha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
                })
        }
        "suite_package_inspect" => {
            value["requestId"].is_string()
                && value["packageId"].is_string()
                && bounded("packageName", 200)
                && bounded("author", 200)
                && bounded("version", 64)
                && bounded("personaSummary", 1000)
                && count("assetCount")
                && count("routeCount")
                && valid_interaction_routes_result(
                    &value["interactionOrigin"],
                    &value["interactionRoutes"],
                )
                && array("warnings", 16)
        }
        "suite_package_preview_install" => {
            value["requestId"].is_string()
                && (value["suiteId"].is_null() || value["suiteId"].is_string())
                && value["suiteName"].is_string()
                && value["personaImported"].is_boolean()
                && value["knowledgeSkillImported"].is_boolean()
                && count("assetCount")
                && count("routeCount")
                && valid_interaction_routes_result(
                    &value["interactionOrigin"],
                    &value["interactionRoutes"],
                )
                && array("risks", 16)
        }
        "suite_package_install" | "suite_package_upgrade" | "suite_package_restore" => {
            // `committed` carries the real suite facts; `pending` only carries
            // the accepted operation identity and must never be reported as a
            // finished install.
            value["operationId"].as_str().is_some_and(valid_id)
                && (value["requestId"].is_null() || value["requestId"].is_string())
                && (value.get("operationKind").is_none()
                    || value["operationKind"].as_str()
                        == Some(match name {
                            "suite_package_install" => "install",
                            "suite_package_upgrade" => "upgrade",
                            _ => "restore",
                        }))
                && match value["status"].as_str() {
                    Some("committed") => {
                        value["suiteId"].as_str().is_some_and(valid_id)
                            && bounded("suiteName", 200)
                            && count("assetCount")
                    }
                    Some("pending") => {
                        value["suiteId"].is_null()
                            && value["suiteName"].is_null()
                            && value["assetCount"].is_null()
                    }
                    _ => false,
                }
        }
        "suite_activate" => value["suiteId"].is_string() && value["previousSuiteId"].is_string(),
        "skills_list" => {
            value["externalDiscovery"].is_boolean()
                && value.get("omittedCount").is_none_or(|count| {
                    count
                        .as_u64()
                        .is_some_and(|count| (1..=9_007_199_254_740_991).contains(&count))
                })
                && value["skills"].as_array().is_some_and(|items| {
                    items.len() <= 512
                        && items.iter().all(|entry| {
                            entry["skillId"].is_string()
                                && entry["name"].is_string()
                                && entry["description"].is_string()
                                && entry["sourceKind"].is_string()
                                && entry["diagnostic"].is_string()
                                && entry["hasScripts"].is_boolean()
                        })
                })
                && array("sources", 32)
        }
        "skills_load" => {
            let text = |field: &str, max: usize| {
                value[field].as_str().is_some_and(|value| {
                    !value.is_empty() && value.len() <= max && !value.chars().any(|c| {
                        matches!(c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}')
                    })
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && text("name", 96)
                && text("description", 1024)
                && value["sourceKind"]
                    .as_str()
                    .is_some_and(|kind| matches!(kind, "builtin" | "import" | "global"))
                && value["diagnostic"] == "ready"
                && value["fingerprint"].as_str().is_some_and(valid_skill_hash)
                && value["body"].as_str().is_some_and(|body| {
                    body.len() <= MAX_SKILL_BODY_BYTES
                        && !body
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && match value["bodyTruncated"].as_bool() {
                    Some(true) => value["nextOffset"].as_u64().is_some_and(|offset| {
                        offset >= value["body"].as_str().unwrap_or_default().len() as u64
                            && (1..=MAX_SKILL_ENTRY_BYTES).contains(&offset)
                            && value["body"].as_str().is_some_and(|body| !body.is_empty())
                    }),
                    Some(false) => value.get("nextOffset") == Some(&Value::Null),
                    None => false,
                }
        }
        "skills_read_reference" => {
            let text = |field: &str, max: usize| {
                value[field].as_str().is_some_and(|value| {
                    !value.is_empty()
                        && value.len() <= max
                        && !value.chars().any(|c| {
                            matches!(c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}')
                        })
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && text("path", 4096)
                && value["path"].as_str().is_some_and(valid_reference_path)
                && text("fingerprint", 64)
                && value["fingerprint"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["hash"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["content"].as_str().is_some_and(|content| {
                    content.len() <= MAX_SKILL_REFERENCE_BYTES
                        && !content
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && value["totalLines"]
                    .as_u64()
                    .is_some_and(|lines| lines <= 100_000_000)
                && value["truncated"].is_boolean()
                && if value["truncated"] == true {
                    value["nextOffset"].as_u64().is_some_and(|offset| {
                        offset >= 1
                            && value["totalLines"]
                                .as_u64()
                                .is_some_and(|lines| offset <= lines)
                    })
                } else {
                    value["nextOffset"].is_null()
                }
        }
        "skills_set_external_discovery" => value["externalDiscovery"].is_boolean(),
        "pet_hatch_start" | "pet_hatch_retry" => {
            value["taskId"]
                .as_str()
                .is_some_and(|task_id| valid_hatch_task_id(task_id))
                && bounded("status", 32)
                && bounded("phase", 64)
                && bounded("petName", 80)
                && (name != "pet_hatch_start"
                    || (value["projectId"].is_null() && value["projectPath"].is_null())
                    || valid_project_location(&value["projectId"], &value["projectPath"]))
        }
        "pet_hatch_status" | "pet_hatch_cancel" => value["task"].as_object().is_some_and(|task| {
            task.len() <= 11
                && task.keys().all(|key| {
                    matches!(
                        key.as_str(),
                        "taskId"
                            | "status"
                            | "phase"
                            | "petName"
                            | "interaction"
                            | "progress"
                            | "failure"
                            | "artifact"
                            | "availableImages"
                            | "availableImagesTruncated"
                            | "retryActions"
                    )
                })
                && task.get("taskId").is_some_and(Value::is_string)
                && task.get("status").is_some_and(Value::is_string)
                && task.get("phase").is_some_and(Value::is_string)
                && task
                    .get("availableImages")
                    .map_or(true, valid_available_hatch_images)
                && task
                    .get("availableImagesTruncated")
                    .map_or(true, Value::is_boolean)
                && task
                    .get("retryActions")
                    .map_or(true, valid_hatch_retry_actions)
                && (task.get("petName").is_none() || task["petName"].is_string())
                && (task.get("interaction").map_or(true, |interaction| {
                    interaction.is_null()
                        || interaction.as_object().is_some_and(|interaction| {
                            interaction.len() <= 7
                                && interaction
                                    .get("origin")
                                    .and_then(Value::as_str)
                                    .is_some_and(|origin| {
                                        origin == "hatch-profile" || origin == "hatch-default"
                                    })
                                && interaction.values().all(|field| {
                                    field.is_string()
                                        || field.is_null()
                                        || field.as_array().is_some_and(|items| items.len() <= 20)
                                })
                        })
                }))
                && (task
                    .get("progress")
                    .map_or(true, |v| v.is_null() || v.is_object()))
                && (task
                    .get("failure")
                    .map_or(true, |v| v.is_null() || v.is_object()))
                && (task
                    .get("artifact")
                    .map_or(true, |v| v.is_null() || v.is_object()))
        }),
        "pet_hatch_prepare_install" => {
            value["requestId"].is_string()
                && value["sourceKind"].as_str() == Some("zpet")
                && value["payloadBytes"]
                    .as_u64()
                    .is_some_and(|bytes| bytes > 0)
                && value["payloadSha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
                })
        }
        "authoring_check" => {
            value["readinessVersion"].as_u64() == Some(authoring::AUTHORING_READINESS_VERSION)
                && value["phases"].as_array().is_some_and(|phases| {
                    phases.len() == authoring::AUTHORING_PHASES.len()
                        && phases
                            .iter()
                            .zip(authoring::AUTHORING_PHASES)
                            .all(|(phase, expected)| authoring::valid_phase(expected, phase))
                })
        }
        "authoring_attach_image" => {
            value["attachmentId"].as_str().is_some_and(valid_id)
                && match (value.get("slotId"), value.get("stage")) {
                    (None, None) => true,
                    (Some(slot), Some(stage)) => {
                        slot.as_str().is_some_and(valid_hatch_slot_id)
                            && matches!(stage.as_str(), Some("raw" | "final"))
                    }
                    _ => false,
                }
                && value["artifactPath"].as_str().is_some_and(|path| {
                    path.starts_with("authoring/inputs/")
                        && path.len() <= 512
                        && !path.contains('\\')
                        && !path.contains("..")
                })
                && value["sha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["bytes"]
                    .as_u64()
                    .is_some_and(|n| n > 0 && n <= 8 * 1024 * 1024)
                && matches!(
                    value["mediaType"].as_str(),
                    Some("image/png" | "image/jpeg" | "image/webp")
                )
        }
        "suite_package_status" => {
            let status = value["status"].as_str();
            value["operationId"].as_str().is_some_and(valid_id)
                && (value.get("operationKind").is_none()
                    || matches!(
                        value["operationKind"].as_str(),
                        Some("install" | "upgrade" | "restore")
                    ))
                && matches!(
                    status,
                    Some(
                        "received"
                            | "validating"
                            | "queued"
                            | "installing"
                            | "committed"
                            | "failed"
                    )
                )
                && match status {
                    Some("committed") => {
                        value["suiteId"].as_str().is_some_and(valid_id)
                            && bounded("suiteName", 200)
                            && count("assetCount")
                    }
                    _ => {
                        value["suiteId"].is_null()
                            && value["suiteName"].is_null()
                            && value["assetCount"].is_null()
                    }
                }
                && (value["errorCode"].is_null()
                    || value["errorCode"].as_str().is_some_and(|code| {
                        !code.is_empty()
                            && code.len() <= 64
                            && code.chars().enumerate().all(|(index, c)| {
                                c.is_ascii_lowercase()
                                    || c.is_ascii_digit()
                                    || (index > 0 && c == '-')
                            })
                    }))
                && value["updatedAt"].as_u64().is_some()
        }
        "skill_run" => {
            let hex64 = |field: &str| {
                value[field].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && hex64("revision")
                && matches!(value["runtime"].as_str(), Some("node" | "python"))
                && value["entrypoint"]
                    .as_str()
                    .is_some_and(skill_run::valid_entrypoint)
                && value["runDirectory"].as_str().is_some_and(|directory| {
                    directory.starts_with("authoring/")
                        && directory.len() <= 512
                        && !directory.contains('\\')
                        && !directory.chars().any(char::is_control)
                })
                && (value["projectPath"].is_null()
                    || value["projectPath"]
                        .as_str()
                        .is_some_and(valid_project_path))
                && (value["exitCode"].is_null()
                    || value["exitCode"]
                        .as_i64()
                        .is_some_and(|code| (0..=255).contains(&code)))
                && value["durationMs"]
                    .as_u64()
                    .is_some_and(|ms| ms <= skill_run::MAX_TIMEOUT_SECS * 1000)
                && value["content"].as_str().is_some_and(|content| {
                    content.len() <= 32 * 1024 + 16 * 1024
                        && !content
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && value["truncated"].is_boolean()
                && value["resourceCount"]
                    .as_u64()
                    .is_some_and(|count| count <= 1024)
        }
        _ => false,
    }
}

pub(crate) fn max_app_tool_calls() -> usize {
    MAX_INBOX_TOOL_CALLS
}

/// Names are descriptive UI labels, not a channel for paths, prompts, or raw
/// errors. Keep the already schema-selected field single-line and bounded;
/// invalid labels fall back to the validated call identity.
fn audit_label(value: &str) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()
        && value.len() <= 200
        && !value.chars().any(|character| {
            character.is_control()
                || matches!(character as u32, 0x2f | 0x5c | 0x200b..=0x200f | 0x2028..=0x202e | 0x2066..=0x2069)
        }))
    .then(|| value.to_owned())
}

pub(super) fn nonempty_summary(
    summary: super::OperationSummary,
) -> Option<super::OperationSummary> {
    (summary != super::OperationSummary::default()).then_some(summary)
}

/// Each tool opts into explicit semantic facts. Array sizes describe the
/// returned page, never an inferred total. Nested objects, tool text and
/// arbitrary result fields cannot enter persisted operation summaries.
fn app_operation_summary(
    tool: &str,
    context: &AppAuditContext,
    result: &Value,
) -> Option<super::OperationSummary> {
    let mut summary = context.summary.clone();
    if result["ok"] != true || !valid_result(tool, result) {
        return nonempty_summary(summary);
    }
    let count = |field: &str| result[field].as_array().map(|items| items.len() as u64);
    let label = |field: &str| result[field].as_str().and_then(audit_label);
    let identifier = |field: &str| {
        result[field]
            .as_str()
            .filter(|value| valid_id(value))
            .map(str::to_owned)
    };
    let source = |allowed: &[&str]| {
        result["sourceKind"]
            .as_str()
            .filter(|value| allowed.contains(value))
            .map(str::to_owned)
    };
    let hatch_status = |value: &Value| {
        value
            .as_str()
            .filter(|value| {
                matches!(
                    *value,
                    "queued" | "running" | "needs-review" | "completed" | "failed" | "cancelled"
                )
            })
            .map(str::to_owned)
    };
    match tool {
        "memory" => {
            summary.item_count = result["used"].as_u64();
            summary.memory_revision = result["revision"].as_u64();
        }
        "app_list_capabilities" => summary.item_count = count("capabilities"),
        "app_explain_workflow" => summary.item_count = count("steps"),
        "suite_list" => summary.item_count = count("suites"),
        "ai_connection_list" => summary.item_count = count("connections"),
        "inbox_status" => summary.item_count = count("requests"),
        "suite_package_select" | "pet_hatch_prepare_install" => {
            summary.target = summary.target.or_else(|| identifier("requestId"));
            summary.source_kind = source(&["zpet", "zip", "directory"]);
        }
        "suite_package_inspect" => {
            summary.target = label("packageName").or(summary.target);
            summary.asset_count = result["assetCount"].as_u64();
            summary.route_count = result["routeCount"].as_u64();
        }
        "suite_package_preview_install"
        | "suite_package_install"
        | "suite_package_upgrade"
        | "suite_package_restore" => {
            summary.target = label("suiteName")
                .or_else(|| identifier("suiteId"))
                .or_else(|| identifier("operationId"))
                .or(summary.target);
            summary.asset_count = result["assetCount"].as_u64();
            if tool == "suite_package_preview_install" {
                summary.route_count = result["routeCount"].as_u64();
            }
            if matches!(
                tool,
                "suite_package_install" | "suite_package_upgrade" | "suite_package_restore"
            ) {
                summary.status = result["status"]
                    .as_str()
                    .filter(|status| matches!(*status, "committed" | "pending"))
                    .map(str::to_owned);
            }
        }
        "suite_activate" => {} // The validated requested suite identity is authoritative.
        "skills_list" => {
            summary.item_count = count("skills");
            summary.external_discovery = result["externalDiscovery"].as_bool();
        }
        "skills_load" => {
            summary.target = label("name").or(summary.target);
            summary.source_kind = source(&["builtin", "import", "global"]);
            summary.truncated = result["bodyTruncated"].as_bool();
        }
        "skills_read_reference" => summary.truncated = result["truncated"].as_bool(),
        "skills_set_external_discovery" => {
            summary.external_discovery = result["externalDiscovery"].as_bool();
        }
        "pet_hatch_start" | "pet_hatch_retry" => {
            summary.target = label("petName").or(summary.target);
            summary.status = hatch_status(&result["status"]);
        }
        "pet_hatch_status" | "pet_hatch_cancel" => {
            summary.target = result["task"]["petName"]
                .as_str()
                .and_then(audit_label)
                .or(summary.target);
            summary.status = hatch_status(&result["task"]["status"]);
        }
        "authoring_check" => summary.item_count = count("phases"),
        "suite_package_status" => {
            summary.target = summary.target.or_else(|| identifier("operationId"));
            summary.status = result["status"].as_str().map(str::to_owned);
        }
        "authoring_attach_image" => {
            summary.target = summary.target.or_else(|| identifier("attachmentId"));
            summary.item_count = result["bytes"].as_u64();
        }
        "skill_run" => {
            summary.item_count = result["resourceCount"].as_u64();
            summary.truncated = result["truncated"].as_bool();
            summary.status = result["exitCode"].as_i64().map(|code| code.to_string());
        }
        _ => return None,
    }
    nonempty_summary(summary)
}

/// Bounded check for the interaction summary fields host executors attach to
/// package inspect/preview results (ZP-2026-0083).
fn valid_interaction_routes_result(origin: &Value, routes: &Value) -> bool {
    let origin_ok = origin.is_null()
        || origin
            .as_str()
            .is_some_and(|origin| origin == "hatch-profile" || origin == "hatch-default");
    let routes_ok = routes.as_array().is_some_and(|entries| {
        entries.len() <= 16
            && entries.iter().all(|entry| {
                let object = entry.as_object();
                object.is_some_and(|object| {
                    object.len() == 2
                        && object
                            .get("token")
                            .and_then(Value::as_str)
                            .is_some_and(|token| !token.is_empty() && token.len() <= 32)
                        && match object.get("actionGroupId") {
                            Some(Value::Null) => true,
                            Some(Value::String(action_group_id)) => {
                                !action_group_id.is_empty() && action_group_id.len() <= 128
                            }
                            _ => false,
                        }
                })
            })
    });
    origin_ok && routes_ok
}

/// One authorized application tool execution. Local tools run inline; host
/// tools await the chat window's resolve result while the task shows
/// `waiting-host`.
pub(crate) struct PreparedAppOperation {
    pub(super) state: super::Shared,
    pub(super) task_id: String,
    pub(super) tool: String,
    pub(super) operation_id: String,
    pub(super) plan: AppToolPlan,
    pub(super) local: Option<LocalContext>,
    pub(super) audit_context: AppAuditContext,
}

impl PreparedAppOperation {
    pub(crate) fn waits_for_host(&self) -> bool {
        matches!(&self.plan, AppToolPlan::Host { .. })
    }

    pub(crate) async fn execute_async(
        self,
        cancel: &mut tokio::sync::watch::Receiver<bool>,
    ) -> Value {
        let Self {
            state,
            task_id,
            tool,
            operation_id,
            plan,
            local,
            audit_context,
        } = self;
        // ZP-2026-0154：已提交移除的套组不能在下一个应用工具边界继续执行。
        // 只处理目标 suite，保留已发生操作；canonical 不可读时不做猜测。
        if let Some(context) = local.as_ref() {
            if let (Some(suite_id), Some(root)) = (
                context.suite_id.as_deref(),
                context.preferences_root.as_deref(),
            ) {
                let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
                if super::suite_removed_after_commit(root, suite_id, &state, &task_id) {
                    return record_app_result(
                        &state,
                        &task_id,
                        &tool,
                        &operation_id,
                        &audit_context,
                        fail("suite-removed"),
                    );
                }
            }
        }
        match plan {
            AppToolPlan::Local(execution) => {
                let context = local.unwrap_or(LocalContext {
                    workspace: std::path::PathBuf::new(),
                    preferences_root: None,
                    profile_home: None,
                    chat_root: None,
                    skills_env: None,
                    skills_snapshot: None,
                    suite_id: None,
                    hatch_root: None,
                    install_root: None,
                    platform: "unknown",
                    app_version: env!("CARGO_PKG_VERSION"),
                    authoring: authoring::AuthoringProbes::undetermined(),
                });
                let stopped = || {
                    *cancel.borrow() || state.lock().map_or(true, |locked| !locked.live(&task_id))
                };
                if stopped() {
                    return record_app_result(
                        &state,
                        &task_id,
                        &tool,
                        &operation_id,
                        &audit_context,
                        fail("cancelled"),
                    );
                }
                let actual_result = match &execution {
                    LocalExecution::Memory(request) => {
                        execute_memory(request, &context, || !stopped())
                    }
                    _ => execute_local(&execution, &context),
                };
                let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
                let removed = context
                    .preferences_root
                    .as_deref()
                    .zip(context.suite_id.as_deref())
                    .is_some_and(|(root, suite_id)| {
                        super::suite_removed_after_commit(root, suite_id, &state, &task_id)
                    });
                if removed {
                    let _ = record_app_result(
                        &state,
                        &task_id,
                        &tool,
                        &operation_id,
                        &audit_context,
                        actual_result,
                    );
                    return fail("suite-removed");
                }
                return record_local_completion(
                    &state,
                    &task_id,
                    &tool,
                    &operation_id,
                    &audit_context,
                    actual_result,
                    stopped(),
                );
            }
            AppToolPlan::Host { receiver, .. } => {
                let result = tokio::select! {
                    biased;
                    _ = cancel.changed() => fail("cancelled"),
                    value = receiver => value.unwrap_or_else(|_| fail("host-unavailable")),
                };
                let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
                // Whatever the outcome, the task no longer waits on the host.
                if let Ok(mut locked) = state.lock() {
                    if let Some(active) = locked.active.get_mut(&task_id) {
                        active.pending_host = None;
                        active.pending_skill_run = None;
                        active.pending_hatch_start = None;
                    }
                    if let Ok(task) = locked.task_mut(&task_id) {
                        task.host_request = None;
                    }
                    let _ = locked.persist();
                }
                let result = record_app_result(
                    &state,
                    &task_id,
                    &tool,
                    &operation_id,
                    &audit_context,
                    result,
                );
                let removed = local.as_ref().is_some_and(|context| {
                    context
                        .preferences_root
                        .as_deref()
                        .zip(context.suite_id.as_deref())
                        .is_some_and(|(root, suite_id)| {
                            super::suite_removed_after_commit(root, suite_id, &state, &task_id)
                        })
                });
                if removed {
                    return fail("suite-removed");
                }
                if let Ok(mut locked) = state.lock() {
                    if let Ok(task) = locked.task_mut(&task_id) {
                        if task.status == "waiting-host" {
                            task.status = "running".into();
                        }
                    }
                    let _ = locked.persist();
                }
                result
            }
        }
    }
}

/// Cancellation after the durable memory commit cannot undo that write. Keep
/// the actual success in the private audit, while refusing further model work.
fn record_local_completion(
    state: &super::Shared,
    task_id: &str,
    tool: &str,
    operation_id: &str,
    audit_context: &AppAuditContext,
    actual_result: Value,
    stopped: bool,
) -> Value {
    if stopped && tool == "memory" && actual_result["ok"] == true {
        let _ = record_app_result(
            state,
            task_id,
            tool,
            operation_id,
            audit_context,
            actual_result,
        );
        return fail("cancelled");
    }
    record_app_result(
        state,
        task_id,
        tool,
        operation_id,
        audit_context,
        if stopped {
            fail("cancelled")
        } else {
            actual_result
        },
    )
}

fn record_app_result(
    state: &super::Shared,
    task_id: &str,
    tool: &str,
    operation_id: &str,
    audit_context: &AppAuditContext,
    mut result: Value,
) -> Value {
    if serde_json::to_vec(&result).map_or(true, |bytes| bytes.len() > MAX_RESULT_BYTES) {
        result = fail("result-too-large");
    }
    let Ok(mut locked) = state.lock() else {
        return fail("state-unavailable");
    };
    let successful = result["ok"] == true && valid_result(tool, &result);
    let successful_reference = audit_context.reference_path.is_some() && successful;
    let operation = super::Operation {
        id: operation_id.to_owned(),
        tool: tool.to_owned(),
        path: audit_context.reference_path.clone().unwrap_or_default(),
        code: result["code"].as_str().unwrap_or("io-error").into(),
        ok: result["ok"] == true,
        at: now_ms(),
        bytes: if !successful {
            None
        } else {
            match tool {
                "skills_load" => result["body"].as_str().map(|body| body.len() as u64),
                "skills_read_reference" => result["content"]
                    .as_str()
                    .map(|content| content.len() as u64),
                "skill_run" => result["content"]
                    .as_str()
                    .map(|content| content.len() as u64),
                "suite_package_select" | "pet_hatch_prepare_install" => {
                    result["payloadBytes"].as_u64()
                }
                _ => None,
            }
        },
        backup_path: None,
        command: None,
        query: None,
        exit_code: None,
        output_path: None,
        skill_id: audit_context.skill_id.clone(),
        reference_path: audit_context.reference_path.clone(),
        fingerprint: successful_reference
            .then(|| result["fingerprint"].as_str().map(str::to_owned))
            .flatten(),
        hash: successful_reference
            .then(|| result["hash"].as_str().map(str::to_owned))
            .flatten(),
        summary: app_operation_summary(tool, audit_context, &result),
    };
    if let Ok(task) = locked.task_mut(task_id) {
        if task.operations.len() < super::MAX_OPERATIONS {
            task.operations.push(operation);
        }
    }
    if locked.persist().is_err() {
        result["recordWarning"] = json!("state-write-failed");
        if serde_json::to_vec(&result).is_ok_and(|bytes| bytes.len() > MAX_RESULT_BYTES) {
            result
                .as_object_mut()
                .expect("structured tool result")
                .remove("recordWarning");
        }
    }
    result
}

#[cfg(test)]
mod tests;
