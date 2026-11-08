use super::*;
use crate::commands::chat_database::history_view::{self, Context, Request};

pub(super) fn is_target(args: &Value) -> bool {
    ["path", "scope", "cwd"].iter().any(|key| {
        args[*key].as_str().is_some_and(|path| {
            path.trim_start()
                .to_ascii_lowercase()
                .starts_with("zpet-history:")
        })
    })
}

pub(super) fn audit_path(args: &Value) -> String {
    ["path", "scope", "cwd"]
        .iter()
        .filter_map(|key| args[*key].as_str())
        .find(|path| {
            path.trim_start()
                .to_ascii_lowercase()
                .starts_with("zpet-history:")
        })
        .unwrap_or("zpet-history:/")
        .split('?')
        .next()
        .unwrap_or_default()
        .chars()
        .take(1024)
        .collect()
}

pub(super) fn authorize(
    task: &TaskGuard,
    name: &str,
    args: &Value,
) -> Result<PreparedOperation, Value> {
    let mut state = task.state.lock().map_err(|_| fail("state-unavailable"))?;
    let active = state
        .active
        .get_mut(&task.id)
        .filter(|active| !active.cancelled)
        .ok_or_else(|| fail("cancelled"))?;
    if active.owner != "pet-chat" {
        return Err(fail("history-route-unavailable"));
    }
    active.history_queries += 1;
    if active.history_queries > history_view::MAX_TASK_QUERIES
        || active.history_chars >= history_view::MAX_TASK_CHARS
    {
        return Err(fail("history-budget-exceeded"));
    }
    let request = Request::parse(name, args).map_err(|code| fail(&code))?;
    let database = task
        .history_database
        .clone()
        .ok_or_else(|| fail("history-unavailable"))?;
    Ok(PreparedOperation::History(PreparedHistoryOperation {
        state: task.state.clone(),
        task_id: task.id.clone(),
        suite_id: task.suite_id.clone(),
        database,
        context: task.history_context.clone(),
        request,
        tool: name.to_owned(),
        path: audit_path(args),
        operation_id: format!("operation-{}-{}", task.id, active.attempts),
    }))
}

pub(crate) struct PreparedHistoryOperation {
    state: Shared,
    task_id: String,
    suite_id: String,
    database: PathBuf,
    context: Context,
    request: Request,
    tool: String,
    path: String,
    operation_id: String,
}

impl PreparedHistoryOperation {
    pub(crate) fn execute(self, cancelled: impl Fn() -> bool) -> Value {
        let stopped = || {
            cancelled()
                || self.state.lock().map_or(true, |state| {
                    state.id != self.suite_id
                        || !state.live(&self.task_id)
                        || state
                            .active
                            .get(&self.task_id)
                            .is_none_or(|active| active.owner != "pet-chat")
                })
        };
        if stopped() {
            return fail("cancelled");
        }
        let mut result = history_view::execute(
            &self.database,
            &self.suite_id,
            &self.request,
            &self.context,
            &stopped,
        );
        let bytes = serde_json::to_vec(&result).map_or(usize::MAX, |bytes| bytes.len());
        let chars = history_view::visible_chars(&result);
        let Ok(mut state) = self.state.lock() else {
            return fail("state-unavailable");
        };
        if cancelled() || state.id != self.suite_id || !state.live(&self.task_id) {
            return fail("cancelled");
        }
        let Some(active) = state.active.get_mut(&self.task_id) else {
            return fail("cancelled");
        };
        let mut charged_chars = 0;
        if bytes > history_view::MAX_RESULT_BYTES || chars > history_view::MAX_RESULT_CHARS {
            result = fail("history-result-too-large");
        } else if active.history_chars + chars > history_view::MAX_TASK_CHARS {
            result = fail("history-budget-exceeded");
        } else {
            active.history_chars += chars;
            charged_chars = chars;
            active.read_bytes += bytes;
            if active.read_bytes > files::MAX_SCAN_BYTES {
                result = fail("read-budget-exceeded");
            }
        }
        if let Ok(task) = state.task_mut(&self.task_id) {
            task.operations.push(Operation {
                id: self.operation_id,
                tool: self.tool,
                path: self.path,
                code: result["code"]
                    .as_str()
                    .unwrap_or("history-unavailable")
                    .into(),
                ok: result["ok"] == true,
                at: now(),
                bytes: Some(bytes as u64),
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
        }
        if state.persist().is_err() {
            result["recordWarning"] = json!("state-write-failed");
            let final_chars = history_view::visible_chars(&result);
            if let Some(active) = state.active.get_mut(&self.task_id) {
                let previous = active.history_chars.saturating_sub(charged_chars);
                if final_chars > history_view::MAX_RESULT_CHARS
                    || serde_json::to_vec(&result)
                        .map_or(true, |bytes| bytes.len() > history_view::MAX_RESULT_BYTES)
                    || previous + final_chars > history_view::MAX_TASK_CHARS
                {
                    result = fail("history-result-limit");
                    result["recordWarning"] = json!("state-write-failed");
                }
                // Constant failure envelopes contain no history material. Keep them
                // available even when the retrieval budget is exhausted.
                active.history_chars = previous
                    + if result["ok"] == true {
                        history_view::visible_chars(&result)
                    } else {
                        0
                    };
            }
        }
        result
    }
}
