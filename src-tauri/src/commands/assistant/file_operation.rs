//! File tool authorization, pinned execution and operation records.
use super::{
    app_tools, fail, files, history, image_material, images, native, now, shell,
    suite_execution_error_after_commit, within, Identity, Operation, PrivateRoot, Shared, Suite,
    TaskGuard, ToolOutcome, MAX_OPERATIONS,
};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tokio::sync::watch;

/// ZP-2026-0159 D: parse a controlled chat-attachment reference
/// (`zpet-attachment:<sessionId>/<attachmentId>`) from an image tool call.
/// The host resolves ownership; the reference never widens into arbitrary
/// file access.
fn attachment_target(name: &str, args: &Value) -> Option<(String, String)> {
    if !images::is_image_tool(name) && name != "image_crop" {
        return None;
    }
    let path = args["path"].as_str()?;
    let mut segments = path.splitn(2, ':');
    let scheme = segments.next()?;
    if !scheme.trim().eq_ignore_ascii_case("zpet-attachment") {
        return None;
    }
    let mut parts = segments.next()?.splitn(2, '/');
    let valid = |value: &str| {
        (1..=128).contains(&value.len())
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    };
    let session = parts.next()?;
    let attachment = parts.next()?;
    if parts.next().is_some() || !valid(session) || !valid(attachment) {
        return None;
    }
    Some((session.into(), attachment.into()))
}

impl TaskGuard {
    pub(crate) async fn authorize(
        &mut self,
        name: &str,
        args: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedOperation, Value> {
        let result = self.authorize_inner(name, args, cancel).await;
        if let Err(error) = &result {
            if error["code"] == "suite-inactive" {
                return result;
            }
            if let Ok(mut state) = self.state.lock() {
                let attempt = state.active.get(&self.id).map_or(0, |a| a.attempts);
                let path = if history::is_target(args) {
                    history::audit_path(args)
                } else {
                    args["path"]
                        .as_str()
                        .and_then(|p| files::absolute(p, &self.workspace).ok())
                        .map(|p| p.to_string_lossy().into_owned())
                        .unwrap_or_default()
                };
                if let Ok(task) = state.task_mut(&self.id) {
                    if task.operations.len() < MAX_OPERATIONS {
                        task.operations.push(Operation {
                            id: format!("rejected-{}-{attempt}", self.id),
                            tool: name.chars().take(80).collect(),
                            path,
                            code: error["code"].as_str().unwrap_or("invalid-arguments").into(),
                            ok: false,
                            at: now(),
                            bytes: None,
                            backup_path: None,
                            command: args["command"]
                                .as_str()
                                .map(|v| v.chars().take(32768).collect()),
                            query: None,
                            exit_code: None,
                            output_path: None,
                            skill_id: None,
                            reference_path: None,
                            fingerprint: None,
                            hash: None,
                            summary: None,
                        });
                    }
                }
                let _ = state.persist();
            }
        }
        result
    }
    pub(super) async fn authorize_inner(
        &mut self,
        name: &str,
        args: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedOperation, Value> {
        if *cancel.borrow() {
            self.observed_cancellation();
            return Err(fail("cancelled"));
        }
        enum ParsedOrAttachment {
            Attachment((String, String)),
            File(Parsed),
        }
        let parsed = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if let Some(error) = self.preferences_root.as_deref().and_then(|root| {
                suite_execution_error_after_commit(root, &self.suite_id, &self.state, &self.id)
            }) {
                return Err(fail(error));
            }
            let mut state = self.state.lock().map_err(|_| fail("state-unavailable"))?;
            let active = state
                .active
                .get_mut(&self.id)
                .filter(|a| a.live())
                .ok_or_else(|| fail("cancelled"))?;
            let history_target = history::is_target(args);
            if name == "image_crop" {
                if history_target {
                    return Err(fail("unsupported-capability"));
                }
                if active.read_only {
                    return Err(fail("user-read-only"));
                }
                if !image_material::arguments(name, args) {
                    return Err(fail("invalid-arguments"));
                }
            }
            if cfg!(windows)
                && active.read_only
                && matches!(name, "bash" | "exec_start")
                && !history_target
            {
                return Err(fail("user-read-only"));
            }
            active.attempts += 1;
            if active.attempts > MAX_OPERATIONS {
                return Err(fail("tool-budget-exceeded"));
            }
            if name == "write_stdin" {
                drop(state);
                return self
                    .process_sessions
                    .prepare_write(self.state.clone(), &self.id, args)
                    .map(PreparedOperation::Stdin)
                    .map_err(fail);
            }
            if history_target {
                drop(state);
                return history::authorize(self, name, args);
            }
            // ZP-2026-0159 D: the attachment branch resolves outside this
            // block so the state guard never crosses its await.
            match attachment_target(name, args) {
                Some(attachment) => ParsedOrAttachment::Attachment(attachment),
                None => ParsedOrAttachment::File(
                    Parsed::new(name, args, &state.workspace).map_err(fail)?,
                ),
            }
        };
        let parsed = match parsed {
            ParsedOrAttachment::Attachment((session_id, attachment_id)) => {
                let reference = args["path"].as_str().unwrap_or_default().to_owned();
                return self
                    .authorize_attachment(
                        name,
                        args,
                        cancel,
                        &session_id,
                        &attachment_id,
                        &reference,
                    )
                    .await;
            }
            ParsedOrAttachment::File(parsed) => parsed,
        };
        let (anchor_identity, target_identity) = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if let Some(error) = self.preferences_root.as_deref().and_then(|root| {
                suite_execution_error_after_commit(root, &self.suite_id, &self.state, &self.id)
            }) {
                return Err(fail(error));
            }
            let state = self.state.lock().map_err(|_| fail("state-unavailable"))?;
            state.permitted_path(&parsed.path).map_err(fail)?;
            state.permitted_path(&parsed.anchor).map_err(fail)?;
            let identity = files::inspect(&parsed.anchor).map_err(fail)?;
            let target_identity = if parsed.operation == "create" {
                match files::inspect(&parsed.path) {
                    Err("not-found") => None,
                    Ok(_) => return Err(fail("already-exists")),
                    Err(e) => return Err(fail(e)),
                }
            } else {
                Some(files::inspect(&parsed.path).map_err(fail)?)
            };
            let own = within(&parsed.path, &state.workspace, &state.workspace_identity);
            let active = state
                .active
                .get(&self.id)
                .filter(|a| a.live())
                .ok_or_else(|| fail("cancelled"))?;
            if active.read_only
                && parsed.operation != "read"
                && parsed.operation != "execute"
                && (!own || parsed.operation == "update")
            {
                return Err(fail("user-read-only"));
            }
            (identity, target_identity)
        };
        if *cancel.borrow() {
            self.observed_cancellation();
            return Err(fail("cancelled"));
        }
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        if let Some(error) = self.preferences_root.as_deref().and_then(|root| {
            suite_execution_error_after_commit(root, &self.suite_id, &self.state, &self.id)
        }) {
            return Err(fail(error));
        }
        Ok(PreparedOperation::File(PreparedFileOperation {
            process_sessions: self.process_sessions.clone(),
            state: self.state.clone(),
            task_id: self.id.clone(),
            parsed,
            anchor_identity,
            target_identity,
            suite_id: self.suite_id.clone(),
            preferences_root: self.preferences_root.clone(),
            image_analysis: self.image_analysis.clone(),
            controlled: false,
        }))
    }

    /// ZP-2026-0159 D: authorize a controlled chat-attachment read. Ownership
    /// (session belongs to this suite, attachment still bound in the chat
    /// database) allows a read of the resolved file, which keeps byte-identity
    /// re-verification like every other read.
    async fn authorize_attachment(
        &mut self,
        name: &str,
        args: &Value,
        cancel: &mut watch::Receiver<bool>,
        session_id: &str,
        attachment_id: &str,
        reference: &str,
    ) -> Result<PreparedOperation, Value> {
        if *cancel.borrow() {
            self.observed_cancellation();
            return Err(fail("cancelled"));
        }
        let database = self
            .history_database
            .clone()
            .ok_or_else(|| fail("attachment-unavailable"))?;
        let resolved = crate::commands::chat_database::resolve_chat_attachment_for_task(
            &database,
            session_id,
            attachment_id,
            &self.suite_id,
        )
        .map_err(fail)?;
        let identity = files::inspect(&resolved).map_err(|_| fail("attachment-not-found"))?;
        if identity.directory {
            return Err(fail("attachment-invalid"));
        }
        let parsed = Parsed::attachment(name, args, reference, resolved).map_err(fail)?;
        if *cancel.borrow() {
            self.observed_cancellation();
            return Err(fail("cancelled"));
        }
        Ok(PreparedOperation::File(PreparedFileOperation {
            process_sessions: self.process_sessions.clone(),
            state: self.state.clone(),
            task_id: self.id.clone(),
            parsed,
            anchor_identity: identity.clone(),
            target_identity: Some(identity),
            suite_id: self.suite_id.clone(),
            preferences_root: self.preferences_root.clone(),
            image_analysis: self.image_analysis.clone(),
            controlled: true,
        }))
    }
}

pub(super) struct Parsed {
    pub(super) tool: String,
    pub(super) operation: &'static str,
    pub(super) path: PathBuf,
    /// ZP-2026-0159 D: the path shown in results and the audit
    /// journal. Controlled attachment references keep their logical
    /// `zpet-attachment:` identity here while `path` carries the resolved file.
    pub(super) audit_path: String,
    anchor: PathBuf,
    pub(super) recursive: bool,
    pub(super) query: String,
    pub(super) content: String,
    pub(super) expected: String,
    pub(super) args: Value,
}
/// 工作区之外的绝对路径按真实路径使用（ZP-2026-0181 切片 8）：macOS 的 `/tmp`、`/var`
/// 等常见位置带符号链接祖先，而固定描述符不跟随链接，先把别名解析掉。工作区内的路径
/// 保持原样，符号链接仍被拒绝；别名若落进 profile 私有区域，由 `permitted_path` 拒绝。
fn resolve_external(path: PathBuf, workspace: &Path) -> PathBuf {
    // Windows 在规范化前拒绝 reparse point（含 junction），不做别名解析。
    if !cfg!(windows) && path.is_absolute() && !path.starts_with(workspace) {
        crate::profile::resolve_aliases(path)
    } else {
        path
    }
}

impl Parsed {
    pub(super) fn new(name: &str, args: &Value, workspace: &Path) -> Result<Self, &'static str> {
        let object = args.as_object().ok_or("invalid-arguments")?;
        let fields = match name {
            "read" => &["path", "offset", "limit"][..],
            "write" => &["path", "content"][..],
            "edit" => &["path", "edits"][..],
            "bash" | "exec_start" => &["command", "cwd", "timeout"][..],
            "grep" => &[
                "pattern",
                "path",
                "glob",
                "ignoreCase",
                "literal",
                "context",
                "limit",
            ][..],
            "find" => &["pattern", "path", "limit"][..],
            "ls" => &["path", "limit"][..],
            "list_directory" | "search_text" | "read_text_file" | "create_text_file"
            | "update_text_file" => &["path", "recursive", "query", "content", "expectedHash"][..],
            "view_image" => &["path"][..],
            "analyze_image" => &["path", "prompt"][..],
            "image_crop" => image_material::CROP_FIELDS,
            _ => return Err("unsupported-tool"),
        };
        if object.keys().any(|k| !fields.contains(&k.as_str())) {
            return Err("invalid-arguments");
        }
        let path_value = if matches!(name, "bash" | "exec_start") {
            args.get("cwd")
        } else {
            args.get("path")
        };
        let path_str = match path_value {
            Some(Value::String(v)) => v.as_str(),
            None if matches!(name, "bash" | "exec_start" | "grep" | "find" | "ls") => ".",
            _ => return Err("invalid-arguments"),
        };
        let path = resolve_external(files::absolute(path_str, workspace)?, workspace);
        let operation = match name {
            "write" => match files::inspect(&path) {
                Ok(_) => "update",
                Err("not-found") => "create",
                Err(e) => return Err(e),
            },
            "create_text_file" => "create",
            "edit" | "update_text_file" => "update",
            "bash" | "exec_start" => "execute",
            _ => "read",
        };
        if matches!(
            name,
            "read_text_file" | "create_text_file" | "update_text_file"
        ) && !files::text_path(&path)
        {
            return Err("unsupported-file-type");
        }
        let anchor = if operation == "create" {
            files::existing_ancestor(path.parent().ok_or("invalid-path")?)?
        } else {
            path.clone()
        };
        let content = if matches!(name, "write" | "create_text_file" | "update_text_file") {
            args["content"]
                .as_str()
                .ok_or("invalid-arguments")?
                .to_owned()
        } else {
            String::new()
        };
        let max = if name == "write" {
            files::MAX_WRITE
        } else {
            files::MAX_TEXT
        };
        if content.len() > max {
            return Err("content-too-large");
        }
        if content.contains('\0') {
            return Err("not-utf8-text");
        }
        let query = if name == "search_text" {
            let q = args["query"].as_str().ok_or("invalid-arguments")?;
            if q.is_empty() || q.len() > 200 {
                return Err("invalid-arguments");
            }
            q.to_owned()
        } else {
            String::new()
        };
        let expected = if name == "update_text_file" {
            let h = args["expectedHash"]
                .as_str()
                .ok_or("expected-hash-required")?;
            if h.len() != 64 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err("invalid-arguments");
            }
            h.to_ascii_lowercase()
        } else {
            String::new()
        };
        let recursive = match args.get("recursive") {
            None => false,
            Some(Value::Bool(b)) => *b,
            _ => return Err("invalid-arguments"),
        };
        if name == "analyze_image" {
            let prompt = args["prompt"].as_str().ok_or("invalid-arguments")?;
            if prompt.trim().is_empty() || prompt.len() > 2000 || prompt.contains('\0') {
                return Err("invalid-arguments");
            }
        }
        native::validate(name, args)?;
        Ok(Self {
            tool: name.into(),
            operation,
            audit_path: path.to_string_lossy().into_owned(),
            path,
            anchor,
            recursive,
            query,
            content,
            expected,
            args: args.clone(),
        })
    }

    /// ZP-2026-0159 D: a controlled chat-attachment reference. The path is the
    /// host-resolved attachment file (already validated for suite ownership);
    /// the audit identity keeps the logical reference the model used.
    fn attachment(
        name: &str,
        args: &Value,
        reference: &str,
        path: PathBuf,
    ) -> Result<Self, &'static str> {
        if !matches!(name, "view_image" | "analyze_image" | "image_crop") {
            return Err("invalid-arguments");
        }
        native::validate(name, args)?;
        if name == "analyze_image" {
            let prompt = args["prompt"].as_str().ok_or("invalid-arguments")?;
            if prompt.trim().is_empty() || prompt.len() > 2000 || prompt.contains('\0') {
                return Err("invalid-arguments");
            }
        }
        Ok(Self {
            tool: name.into(),
            operation: "read",
            audit_path: reference.chars().take(1024).collect(),
            path,
            anchor: PathBuf::new(),
            recursive: false,
            query: String::new(),
            content: String::new(),
            expected: String::new(),
            args: args.clone(),
        })
    }
}
pub(crate) enum PreparedOperation {
    File(PreparedFileOperation),
    History(history::PreparedHistoryOperation),
    Stdin(shell::PreparedStdin),
}
impl PreparedOperation {
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn execute(self, cancelled: impl Fn() -> bool) -> ToolOutcome {
        match self {
            Self::File(operation) => operation.execute(cancelled),
            Self::History(operation) => ToolOutcome::plain(operation.execute(cancelled)),
            Self::Stdin(_) => ToolOutcome::plain(fail("async-execution-required")),
        }
    }
    pub(crate) async fn execute_async(self, cancel: &mut watch::Receiver<bool>) -> ToolOutcome {
        match self {
            Self::File(operation) => operation.execute_async(cancel).await,
            Self::History(operation) => ToolOutcome::plain(operation.execute(|| *cancel.borrow())),
            Self::Stdin(operation) => ToolOutcome::plain(operation.execute(cancel).await),
        }
    }
}
pub(crate) struct PreparedFileOperation {
    process_sessions: shell::ProcessSessions,
    pub(super) state: Shared,
    pub(super) task_id: String,
    pub(super) parsed: Parsed,
    anchor_identity: Identity,
    pub(super) target_identity: Option<Identity>,
    suite_id: String,
    preferences_root: Option<PathBuf>,
    image_analysis: Option<crate::commands::ai::FrozenImageAnalysisRoute>,
    /// ZP-2026-0159 D: a suite-owned chat attachment resolved by the host.
    /// Authorization already happened at reference resolution; prepare only
    /// re-verifies liveness and the pinned file identity.
    pub(super) controlled: bool,
}
pub(super) struct ExecutionContext {
    pub(super) operation_id: String,
    pub(super) backup: PathBuf,
    pub(super) workspace: PathBuf,
    pub(super) home: PathBuf,
    pub(super) home_identity: Identity,
    pub(super) workspace_identity: Identity,
    pub(super) private_roots: Vec<PrivateRoot>,
    pub(super) read_only: bool,
}
impl PreparedFileOperation {
    pub(super) fn copy_authoring_image(&self) -> Value {
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        if let Err(code) = self.ensure_suite_current() {
            return fail(code);
        }
        let context = match self.prepare(&|| false) {
            Ok(context) => context,
            Err(code) => return fail(code),
        };
        let result = match files::read_expected_bytes(
            &self.parsed.path,
            self.target_identity.as_ref(),
            8 * 1024 * 1024,
        ) {
            Ok((bytes, _)) => app_tools::authoring_attach::attach_external_bytes(
                &context.workspace,
                &self.parsed.path,
                &bytes,
            ),
            Err(code) => fail(code),
        };
        // Record only identity/bytes, never binary data or a base64 payload.
        drop(_lifecycle_guard);
        self.record(&context, result)
    }
    /// 已提交的套组移除必须在下一个工具边界生效：保留已产生成果，但不让
    /// 迟到结果继续作为活动宠写文件或启动命令。
    pub(super) fn ensure_suite_current(&self) -> Result<(), &'static str> {
        let Some(root) = self.preferences_root.as_deref() else {
            return Ok(());
        };
        match suite_execution_error_after_commit(root, &self.suite_id, &self.state, &self.task_id) {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }
    pub(super) fn prepare(
        &self,
        cancelled: &impl Fn() -> bool,
    ) -> Result<ExecutionContext, &'static str> {
        let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
        if cancelled() || !state.live(&self.task_id) {
            return Err("cancelled");
        }
        if self.controlled {
            return self.prepare_controlled(&mut state);
        }
        state.permitted_path(&self.parsed.path)?;
        if !files::inspect(&self.parsed.anchor)?.same_object(&self.anchor_identity) {
            return Err("resource-changed");
        }
        let active = state.active.get(&self.task_id).ok_or("cancelled")?;
        let shell = self.parsed.operation == "execute";
        if cfg!(windows) && active.read_only && shell {
            return Err("user-read-only");
        }
        let own = within(
            &self.parsed.path,
            &state.workspace,
            &state.workspace_identity,
        );
        if active.read_only
            && !matches!(self.parsed.operation, "read" | "execute")
            && (!own || self.parsed.operation == "update")
        {
            return Err("user-read-only");
        }
        if let Some(expected) = &self.target_identity {
            let actual = files::inspect(&self.parsed.path)?;
            if (expected.directory && !actual.same_object(expected))
                || (!expected.directory && &actual != expected)
            {
                return Err("resource-changed");
            }
        } else if files::inspect(&self.parsed.path).is_ok() {
            return Err("resource-changed");
        }
        let operation_id = format!("operation-{}-{}", self.task_id, active.attempts);
        let backup = state
            .directory
            .join("backups")
            .join(format!("{}.txt", files::hash(operation_id.as_bytes())));
        let context = ExecutionContext {
            operation_id: operation_id.clone(),
            backup: backup.clone(),
            workspace: state.workspace.clone(),
            home: state.home.clone(),
            home_identity: state.home_identity.clone(),
            workspace_identity: state.workspace_identity.clone(),
            private_roots: state.private_roots.clone(),
            read_only: active.read_only,
        };
        state.task_mut(&self.task_id)?.operations.push(Operation {
            id: operation_id,
            tool: self.parsed.tool.clone(),
            path: self.parsed.path.to_string_lossy().into_owned(),
            code: "started".into(),
            ok: false,
            at: now(),
            bytes: None,
            backup_path: (self.parsed.operation == "update")
                .then(|| backup.to_string_lossy().into_owned()),
            command: self.parsed.args["command"].as_str().map(str::to_owned),
            query: None,
            exit_code: None,
            output_path: None,
            skill_id: None,
            reference_path: None,
            fingerprint: None,
            hash: None,
            summary: None,
        });
        state.persist().map_err(|_| "state-write-failed")?;
        Ok(context)
    }
    /// Controlled attachments skip the external-path rules entirely: the
    /// reference resolution already proved suite ownership. The pinned file
    /// identity is re-verified here so a swapped file fails closed.
    fn prepare_controlled(&self, state: &mut Suite) -> Result<ExecutionContext, &'static str> {
        let expected = self.target_identity.as_ref().ok_or("attachment-invalid")?;
        let actual = files::inspect(&self.parsed.path)?;
        if actual.directory || !actual.same_object(expected) || &actual != expected {
            return Err("resource-changed");
        }
        let operation_id = format!(
            "operation-{}-{}",
            self.task_id,
            state
                .active
                .get(&self.task_id)
                .map_or(0, |active| active.attempts)
        );
        let backup = state
            .directory
            .join("backups")
            .join(format!("{}.txt", files::hash(operation_id.as_bytes())));
        let context = ExecutionContext {
            operation_id: operation_id.clone(),
            backup: backup.clone(),
            workspace: state.workspace.clone(),
            home: state.home.clone(),
            home_identity: state.home_identity.clone(),
            workspace_identity: state.workspace_identity.clone(),
            private_roots: state.private_roots.clone(),
            read_only: false,
        };
        state.task_mut(&self.task_id)?.operations.push(Operation {
            id: operation_id,
            tool: self.parsed.tool.clone(),
            path: self.parsed.audit_path.clone(),
            code: "started".into(),
            ok: false,
            at: now(),
            bytes: None,
            backup_path: None,
            command: None,
            query: None,
            exit_code: None,
            output_path: None,
            skill_id: None,
            reference_path: None,
            fingerprint: None,
            hash: None,
            summary: None,
        });
        state.persist().map_err(|_| "state-write-failed")?;
        Ok(context)
    }

    pub(super) fn record(&self, context: &ExecutionContext, mut result: Value) -> Value {
        if serde_json::to_vec(&result).map_or(true, |v| v.len() > 64 * 1024) {
            result = fail("result-too-large");
        }
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        let suite_error = self.preferences_root.as_deref().and_then(|root| {
            suite_execution_error_after_commit(root, &self.suite_id, &self.state, &self.task_id)
        });
        let Ok(mut state) = self.state.lock() else {
            return fail("state-unavailable");
        };
        if let Some(content) = result["content"].as_str() {
            if self.parsed.operation == "read" {
                if let Some(active) = state.active.get_mut(&self.task_id) {
                    active.read_bytes += content.len();
                    if active.read_bytes > files::MAX_SCAN_BYTES {
                        result = fail("read-budget-exceeded");
                    }
                }
            }
        }
        let operation = Operation {
            id: context.operation_id.clone(),
            tool: self.parsed.tool.clone(),
            path: self.parsed.audit_path.clone(),
            code: result["code"].as_str().unwrap_or("io-error").into(),
            ok: result["ok"] == true,
            at: now(),
            bytes: result["bytes"].as_u64(),
            backup_path: context
                .backup
                .exists()
                .then(|| context.backup.to_string_lossy().into_owned()),
            command: self.parsed.args["command"].as_str().map(str::to_owned),
            query: None,
            exit_code: result["exitCode"].as_i64().map(|v| v as i32),
            output_path: if self.parsed.tool == "image_crop" {
                result["artifactPath"]
                    .as_str()
                    .map(|path| context.workspace.join(path).to_string_lossy().into_owned())
            } else {
                result["outputPath"].as_str().map(str::to_owned)
            },
            skill_id: None,
            reference_path: None,
            fingerprint: None,
            hash: result["sha256"].as_str().map(str::to_owned),
            summary: (self.parsed.tool == "image_crop" && result["ok"] == true)
                .then(|| image_material::audit_summary(&result)),
        };
        if let Ok(task) = state.task_mut(&self.task_id) {
            if let Some(pending) = task.operations.iter_mut().find(|o| o.id == operation.id) {
                *pending = operation;
            } else {
                task.operations.push(operation);
            }
        }
        if state.persist().is_err() {
            result["recordWarning"] = json!("state-write-failed");
        }
        suite_error.map_or(result, fail)
    }
    /// Controlled attachment reads report the logical reference, never the
    /// AppLocalData file path. Plain file reads keep their real path.
    fn rewrite_image_result_path(&self, outcome: ToolOutcome) -> ToolOutcome {
        if !self.controlled {
            return outcome;
        }
        let mut result = outcome.result;
        if result["ok"] == true {
            result["path"] = json!(self.parsed.audit_path);
        }
        ToolOutcome {
            result,
            image: outcome.image,
        }
    }

    pub(crate) fn execute(self, cancelled: impl Fn() -> bool) -> ToolOutcome {
        let context = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if let Err(code) = self.ensure_suite_current() {
                return ToolOutcome::plain(fail(code));
            }
            match self.prepare(&cancelled) {
                Ok(c) => c,
                Err(e) => return ToolOutcome::plain(fail(e)),
            }
        };
        let outcome = if images::is_image_tool(&self.parsed.tool) {
            native::execute_image(&self.parsed, self.target_identity.as_ref(), &cancelled)
                .map(|outcome| self.rewrite_image_result_path(outcome))
        } else {
            native::execute(
                &self.parsed,
                self.target_identity.as_ref(),
                &context,
                &cancelled,
            )
            .map(ToolOutcome::plain)
        }
        .unwrap_or_else(|code| ToolOutcome::plain(fail(code)));
        ToolOutcome {
            result: self.record(&context, outcome.result),
            image: outcome.image,
        }
    }
    pub(crate) async fn execute_async(self, cancel: &mut watch::Receiver<bool>) -> ToolOutcome {
        if self.parsed.tool == "image_crop" {
            return ToolOutcome::plain(image_material::execute_crop(self, cancel));
        }
        if self.parsed.tool == "analyze_image" {
            return self.execute_analysis(cancel).await;
        }
        if !matches!(self.parsed.tool.as_str(), "bash" | "exec_start") {
            return self.execute(|| *cancel.borrow());
        }
        let context = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if let Err(code) = self.ensure_suite_current() {
                return ToolOutcome::plain(fail(code));
            }
            match self.prepare(&|| *cancel.borrow()) {
                Ok(c) => c,
                Err(e) => return ToolOutcome::plain(fail(e)),
            }
        };
        if self.parsed.tool == "exec_start" {
            let result = self.process_sessions.start(
                &self.parsed,
                &context,
                self.state.clone(),
                &self.task_id,
                self.preferences_root.clone(),
                &self.suite_id,
                cancel,
            );
            return ToolOutcome::plain(match result {
                Ok(value) => value,
                Err(code) => self.record(&context, fail(code)),
            });
        }
        let result = shell::execute(
            &self.parsed,
            &context,
            self.state.clone(),
            &self.task_id,
            cancel,
        )
        .await
        .unwrap_or_else(fail);
        ToolOutcome {
            result: self.record(&context, result),
            image: None,
        }
    }

    /// ZP-2026-0159 C：委托分析。读取与 view_image 共用同一授权边界和有界
    /// 解码，然后由原生侧用任务开始时固定的分析路线发起一次无工具子请求。
    /// 子调用共享父任务的取消信号与等待预算，取消或超时后不产生迟到成功；
    /// 只有元数据与分析文本进入操作记录，图片字节不落账。
    async fn execute_analysis(self, cancel: &mut watch::Receiver<bool>) -> ToolOutcome {
        let context = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if let Err(code) = self.ensure_suite_current() {
                return ToolOutcome::plain(fail(code));
            }
            match self.prepare(&|| *cancel.borrow()) {
                Ok(c) => c,
                Err(e) => return ToolOutcome::plain(fail(e)),
            }
        };
        let record =
            |result: Value| -> ToolOutcome { ToolOutcome::plain(self.record(&context, result)) };
        // 路线在任务开始时已固定；没有配置时模型侧根本看不到该工具，
        // 这里兜住越权/迟到调用，给出唯一的可修复终态。
        let Some(route) = self.image_analysis.clone() else {
            return record(fail("image-analysis-unconfigured"));
        };
        let prompt = self.parsed.args["prompt"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let read = match images::read_image(&self.parsed.path, self.target_identity.as_ref()) {
            Ok(read) => read,
            Err(code) => return record(fail(code)),
        };
        if *cancel.borrow() {
            return record(fail("cancelled"));
        }
        let payload = images::payload(&read);
        let delivered_bytes = read.delivered.bytes.len() as u64;
        let analysis = crate::commands::ai::run_image_analysis(
            &route,
            &self.task_id,
            &prompt,
            &payload,
            delivered_bytes,
            cancel,
        )
        .await;
        match analysis {
            Ok(text) if !text.trim().is_empty() => ToolOutcome {
                result: self.record(
                    &context,
                    images::analysis_value(Path::new(&self.parsed.audit_path), &read, &text),
                ),
                image: None,
            },
            Ok(_) => record(fail("image-analysis-empty")),
            Err(code) => record(fail(code)),
        }
    }
}

#[cfg(test)]
mod tests;
