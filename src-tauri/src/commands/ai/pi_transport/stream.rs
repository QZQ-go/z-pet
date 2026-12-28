use super::protocol::{
    decode_event, decode_worker_error, valid_commit, Event, FrameBudget, MAX_TOOL_FRAME_BYTES,
};
use super::tool_protocol::{
    encode_tool_reply, parse_pet_action_suggestion, PendingTool, PendingToolKind,
};
use super::{
    unavailable, SessionCommit, StreamItem, TurnToolCapabilities, APP_TOOL_NAMES, FILE_TOOL_NAMES,
    IMAGE_MATERIAL_TOOL_NAMES, MAX_APP_CALLS, MAX_WORK_CALLS, PROCESS_TOOL_NAMES,
    WEB_FETCH_TOOL_NAME,
};
use crate::commands::ai::types::AiNativeChatError;
use crate::commands::ai::{chat_diagnostics, pi_runtime};
use crate::commands::assistant::ImagePayload;
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout};

pub(in crate::commands::ai) struct TextStream {
    stderr_task: Option<tokio::task::JoinHandle<()>>,
    child: Child,
    stdout: BufReader<ChildStdout>,
    stdin: Option<ChildStdin>,
    capabilities: TurnToolCapabilities,
    tool_count: usize,
    file_tool_count: usize,
    pet_action_tool_count: usize,
    search_tool_count: usize,
    web_fetch_count: usize,
    app_tool_count: usize,
    pending_tool: Option<PendingTool>,
    has_text: bool,
    session_turn: bool,
    frame_budget: FrameBudget,
    finished: bool,
}

impl TextStream {
    pub(super) async fn spawn(
        node: &Path,
        script: &Path,
        request: &[u8],
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut stream = Self::launch(node, script, capabilities).await?;
        stream.write_request(request).await?;
        Ok(stream)
    }

    async fn write_request(&mut self, request: &[u8]) -> Result<(), AiNativeChatError> {
        let stdin = self.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(request).await.map_err(|_| unavailable())?;
        stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())
    }

    pub(super) async fn launch(
        node: &Path,
        script: &Path,
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut stream = Self::spawn_child(node, script, capabilities)?;
        stream.await_ready().await?;
        Ok(stream)
    }

    fn spawn_child(
        node: &Path,
        script: &Path,
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut command = pi_runtime::clean_command(node);
        command
            .arg(script)
            .current_dir(script.parent().ok_or_else(unavailable)?)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(if chat_diagnostics::is_detailed() {
                Stdio::piped()
            } else {
                Stdio::null()
            });
        if chat_diagnostics::is_detailed() {
            command.env("ZPET_CHAT_DIAGNOSTICS", "detailed");
        }
        let mut child = command.spawn().map_err(|error| {
            chat_diagnostics::record(
                "worker-start-error",
                json!({"outcome":"failed","detail":error.to_string()}),
            );
            AiNativeChatError::with_stage("pi-spawn-failed", "worker-start")
        })?;
        chat_diagnostics::record("worker-started", json!({"childPid":child.id()}));
        let stderr_task = child.stderr.take().map(|stderr| {
            tokio::spawn(chat_diagnostics::read_worker_stderr(
                stderr,
                chat_diagnostics::current(),
            ))
        });
        let stdout = child.stdout.take().ok_or_else(unavailable)?;
        let stdin = child.stdin.take().ok_or_else(unavailable)?;
        Ok(Self {
            stderr_task,
            child,
            stdout: BufReader::new(stdout),
            stdin: Some(stdin),
            capabilities,
            tool_count: 0,
            file_tool_count: 0,
            pet_action_tool_count: 0,
            search_tool_count: 0,
            web_fetch_count: 0,
            app_tool_count: 0,
            pending_tool: None,
            has_text: false,
            // Only the session worker may report durable session entries.
            session_turn: script
                .file_name()
                .is_some_and(|name| name == pi_runtime::SESSION_WORKER),
            frame_budget: FrameBudget::default(),
            finished: false,
        })
    }

    async fn await_ready(&mut self) -> Result<(), AiNativeChatError> {
        let ready = self.read_event().await.map_err(|mut e| {
            e.failure_stage = "worker-start".into();
            e
        });
        if ready.is_err() {
            self.drain_stderr().await;
        }
        match ready? {
            Event::Ready { sdk, node }
                if sdk == pi_runtime::SDK_VERSION
                    && pi_runtime::supported_version(&format!("v{node}")) =>
            {
                // Session turns and operations share this handshake record; the
                // hosted turn host relies on it for the worker lifecycle evidence.
                chat_diagnostics::record("worker-ready", json!({"sdk": sdk, "node": node}));
            }
            _ => {
                return Err(AiNativeChatError::with_stage(
                    "pi-ready-invalid",
                    "worker-start",
                ))
            }
        }
        Ok(())
    }

    async fn read_event(&mut self) -> Result<Event, AiNativeChatError> {
        let mut bytes = Vec::new();
        // take() bounds an unterminated JSONL frame before allocation can grow without limit.
        (&mut self.stdout)
            .take(MAX_TOOL_FRAME_BYTES + 1)
            .read_until(b'\n', &mut bytes)
            .await
            .map_err(|_| AiNativeChatError::with_stage("pi-pipe-read-failed", "worker-protocol"))?;
        if let Err(error) = self.frame_budget.record(&bytes) {
            self.drain_stderr().await;
            return Err(error);
        }
        decode_event(&bytes)
    }

    pub(in crate::commands::ai) async fn next_text(
        &mut self,
    ) -> Result<Option<String>, AiNativeChatError> {
        match self.next_item().await? {
            Some(StreamItem::Text(text)) => Ok(Some(text)),
            None => Ok(None),
            _ => Err(unavailable()),
        }
    }

    pub(in crate::commands::ai) async fn next_item(
        &mut self,
    ) -> Result<Option<StreamItem>, AiNativeChatError> {
        if self.finished {
            return Ok(None);
        }
        if self.pending_tool.is_some() {
            return Err(unavailable());
        }
        match self.read_event().await? {
            Event::TextDelta { delta } if !delta.is_empty() => {
                self.has_text |= !delta.trim().is_empty();
                Ok(Some(StreamItem::Text(delta)))
            }
            Event::ToolCall { name, .. } if !self.capabilities.allows_tool(&name) => Err(
                AiNativeChatError::with_stage("unsupported-capability", "worker-protocol"),
            ),
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && (FILE_TOOL_NAMES.contains(&name.as_str())
                    || PROCESS_TOOL_NAMES.contains(&name.as_str()))
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS =>
            {
                self.tool_count += 1;
                self.file_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Work,
                });
                Ok(Some(StreamItem::WorkToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS
                && (IMAGE_MATERIAL_TOOL_NAMES.contains(&name.as_str())
                    || (name == WEB_FETCH_TOOL_NAME
                        && self.web_fetch_count
                            < crate::commands::assistant::web_fetch::MAX_WEB_FETCH_CALLS)) =>
            {
                self.tool_count += 1;
                self.file_tool_count += 1;
                self.web_fetch_count += usize::from(name == WEB_FETCH_TOOL_NAME);
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Work,
                });
                Ok(Some(StreamItem::DailyToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && name == "web_search"
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS
                && self.search_tool_count
                    < crate::commands::assistant::web_search::MAX_SEARCH_CALLS =>
            {
                crate::commands::assistant::web_search::arguments(&arguments)
                    .map_err(|_| unavailable())?;
                self.tool_count += 1;
                self.search_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Search,
                });
                Ok(Some(StreamItem::SearchToolCall { id, arguments }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && name == "suggest_pet_action"
                && self.pet_action_tool_count < 1 =>
            {
                self.tool_count += 1;
                self.pet_action_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::PetAction,
                });
                Ok(Some(StreamItem::PetActionToolCall {
                    id,
                    suggestion: parse_pet_action_suggestion(arguments),
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && APP_TOOL_NAMES.contains(&name.as_str())
                && self.app_tool_count < MAX_APP_CALLS =>
            {
                self.tool_count += 1;
                self.app_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::App,
                });
                Ok(Some(StreamItem::AppToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::SessionCommit { file, entry } if self.session_turn => {
                let commit = SessionCommit { file, entry };
                if !valid_commit(&commit) {
                    return Err(unavailable());
                }
                Ok(Some(StreamItem::SessionCommit(commit)))
            }
            Event::Completed if self.has_text => {
                self.stdin.take();
                // Completion requires a clean process exit and no extra protocol output.
                let mut extra = [0u8; 1];
                if self
                    .stdout
                    .read(&mut extra)
                    .await
                    .map_err(|_| unavailable())?
                    != 0
                    || !self
                        .child
                        .wait()
                        .await
                        .map_err(|_| unavailable())?
                        .success()
                {
                    self.drain_stderr().await;
                    return Err(unavailable());
                }
                self.drain_stderr().await;
                self.finished = true;
                Ok(None)
            }
            Event::Error { kind, status } => Err(decode_worker_error(kind, status)),
            _ => Err(unavailable()),
        }
    }

    pub(in crate::commands::ai) async fn reply_tool(
        &mut self,
        id: &str,
        result: Value,
        image: Option<&ImagePayload>,
    ) -> Result<(), AiNativeChatError> {
        let pending = self
            .pending_tool
            .as_ref()
            .filter(|pending| pending.id == id)
            .ok_or_else(unavailable)?;
        let bytes = encode_tool_reply(pending, &result, image)?;
        let stdin = self.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(&bytes).await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())?;
        self.pending_tool = None;
        Ok(())
    }

    pub(in crate::commands::ai) async fn cancel(&mut self) {
        self.pending_tool = None;
        self.stdin.take();
        while !self.finished {
            if self.child.try_wait().is_ok_and(|status| status.is_some())
                || self.child.kill().await.is_ok()
            {
                self.finished = true;
                break;
            }
            // An unconfirmed exit must keep ownership of the child. The host can
            // time out waiting without releasing the turn's active slot.
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        self.drain_stderr().await;
    }

    #[cfg(test)]
    pub(super) fn has_pending_tool(&self) -> bool {
        self.pending_tool.is_some()
    }

    #[cfg(test)]
    pub(super) fn set_file_tool_count(&mut self, count: usize) {
        self.file_tool_count = count;
    }

    #[cfg(test)]
    pub(super) fn child_id(&self) -> Option<u32> {
        self.child.id()
    }

    #[cfg(test)]
    pub(super) fn child_exit_status(
        &mut self,
    ) -> std::io::Result<Option<std::process::ExitStatus>> {
        self.child.try_wait()
    }

    async fn drain_stderr(&mut self) {
        if let Some(mut task) = self.stderr_task.take() {
            if tokio::time::timeout(Duration::from_millis(100), &mut task)
                .await
                .is_err()
            {
                task.abort();
            }
        }
    }
}

impl Drop for TextStream {
    fn drop(&mut self) {
        if let Some(task) = self.stderr_task.take() {
            task.abort();
        }
    }
}

pub(super) async fn start_observed_stream(
    node: &Path,
    script: &Path,
    bytes: &[u8],
    capabilities: TurnToolCapabilities,
    cancel: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<TextStream, AiNativeChatError> {
    let cancelled = || AiNativeChatError::with_stage("cancelled", "worker-start");
    if *cancel.borrow() {
        return Err(cancelled());
    }
    let mut stream = TextStream::spawn_child(node, script, capabilities)?;
    // Keep ownership outside the timed/cancellable future so startup failure
    // and stop both wait for a worker that was already spawned.
    let ready = tokio::select! {
        biased;
        _ = cancel.changed() => Err(cancelled()),
        result = tokio::time::timeout(Duration::from_secs(120), async {
            stream.await_ready().await?;
            stream.write_request(bytes).await
        }) => result.unwrap_or_else(|_| Err(AiNativeChatError::with_stage("request-timeout", "worker-start"))),
    };
    if let Err(error) = ready {
        stream.cancel().await;
        return Err(error);
    }
    Ok(stream)
}
