//! A foreground process lives within its native chat task, across Pi tool calls.
use super::*;
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, oneshot};

const MAX_INPUT: usize = 16 * 1024;
const STREAM_BYTES: usize = 12 * 1024;

#[derive(Clone, Default)]
pub(in super::super) struct ProcessSessions(Arc<Mutex<Registry>>);

#[derive(Default)]
struct Registry {
    closed: bool,
    session: Option<Arc<Session>>,
}

struct Session {
    id: String,
    path: PathBuf,
    permission_revision: u64,
    snapshot: Mutex<Snapshot>,
    changes: watch::Sender<u64>,
    close: watch::Sender<bool>,
    terminate: watch::Sender<bool>,
    input: mpsc::Sender<Input>,
    call: tokio::sync::Mutex<()>,
}

struct Input {
    bytes: Vec<u8>,
    offset: usize,
    close: bool,
    reply: oneshot::Sender<files::Result<()>>,
    deadline: tokio::time::Instant,
}

#[derive(Clone, Copy)]
struct Terminal {
    status: &'static str,
    code: &'static str,
    exit_code: Option<i32>,
}

struct Snapshot {
    stdin_open: bool,
    terminal: Option<Terminal>,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
    truncated: bool,
}

impl Session {
    fn receipt(&self, snapshot: &mut Snapshot) -> Value {
        let terminal = snapshot.terminal.unwrap_or(Terminal {
            status: "running",
            code: "process-running",
            exit_code: None,
        });
        let final_chunk = snapshot.terminal.is_some();
        let mut content = take_text(&mut snapshot.stdout, final_chunk);
        let stderr = take_text(&mut snapshot.stderr, final_chunk);
        if !stderr.is_empty() {
            content.push_str("\n[stderr]\n");
            content.push_str(&stderr);
        }
        // Preserve the established protocol bounds even for JSON-escaped controls.
        let len = content.len();
        while content.len() > 32 * 1024
            || serde_json::to_vec(&content).map_or(true, |value| value.len() > 48 * 1024)
        {
            let mut end = content.len().saturating_sub(1024);
            while !content.is_char_boundary(end) {
                end -= 1;
            }
            content.truncate(end);
        }
        snapshot.truncated |= content.len() != len;
        json!({
            "ok": matches!(terminal.code, "process-running" | "executed" | "process-terminated"),
            "code": terminal.code, "status": terminal.status, "sessionId": self.id,
            "path": self.path, "stdinOpen": snapshot.stdin_open,
            "content": content, "truncated": snapshot.truncated,
            "exitCode": terminal.exit_code, "timedOut": terminal.status == "timed-out",
        })
    }

    fn notify(&self) {
        self.changes.send_modify(|revision| *revision += 1);
    }
}

// Preserve a UTF-8 code point split across two pipe reads. Invalid bytes are
// still rendered as replacement characters and never interpreted as a command.
fn take_text(bytes: &mut Vec<u8>, final_chunk: bool) -> String {
    let mut end = bytes.len();
    if !final_chunk {
        let prefix = end.saturating_sub(3);
        for split in prefix..end {
            if std::str::from_utf8(&bytes[split..])
                .is_err_and(|error| error.valid_up_to() == 0 && error.error_len().is_none())
            {
                end = split;
                break;
            }
        }
    }
    String::from_utf8_lossy(&bytes.drain(..end).collect::<Vec<_>>()).into_owned()
}

impl ProcessSessions {
    pub(in super::super) fn close(&self) {
        self.close_session();
    }

    fn close_session(&self) -> Option<Arc<Session>> {
        if let Ok(mut registry) = self.0.lock() {
            registry.closed = true;
            if let Some(session) = &registry.session {
                session.close.send_replace(true);
            }
            return registry.session.clone();
        }
        None
    }

    pub(in super::super) async fn close_and_wait(&self) {
        if let Some(session) = self.close_session() {
            let mut changes = session.changes.subscribe();
            while session
                .snapshot
                .lock()
                .is_ok_and(|snapshot| snapshot.terminal.is_none())
            {
                if changes.changed().await.is_err() {
                    break;
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(in super::super) fn start(
        &self,
        parsed: &Parsed,
        context: &ExecutionContext,
        state: Shared,
        task_id: &str,
        preferences_root: Option<PathBuf>,
        suite_id: &str,
        cancel: &watch::Receiver<bool>,
    ) -> files::Result<Value> {
        #[cfg(not(any(target_os = "macos", windows)))]
        {
            let _ = (
                parsed,
                context,
                state,
                task_id,
                preferences_root,
                suite_id,
                cancel,
            );
            Err("shell-sandbox-unavailable")
        }
        #[cfg(any(target_os = "macos", windows))]
        {
            let mut registry = self.0.lock().map_err(|_| "state-unavailable")?;
            if registry.closed || *cancel.borrow() {
                return Err("cancelled");
            }
            if registry.session.as_ref().is_some_and(|session| {
                session
                    .snapshot
                    .lock()
                    .map_or(true, |snapshot| snapshot.terminal.is_none())
            }) {
                return Err("process-session-busy");
            }
            let _lifecycle = crate::commands::suite_lifecycle::read_guard();
            if preferences_root
                .as_deref()
                .is_some_and(|root| suite_removed_after_commit(root, suite_id, &state, task_id))
            {
                return Err("suite-removed");
            }
            let locked = state.lock().map_err(|_| "state-unavailable")?;
            if !locked.live(task_id) || *cancel.borrow() {
                return Err("cancelled");
            }
            if !permitted(&locked, task_id) {
                return Err("permission-changed");
            }
            let permission_revision = locked.active[task_id].search_permission_revision;
            if context.permission_revision != permission_revision {
                return Err("permission-changed");
            }
            #[cfg(windows)]
            if context.read_only {
                return Err("user-read-only");
            }
            use ring::rand::{SecureRandom, SystemRandom};
            let mut nonce = [0u8; 32];
            SystemRandom::new()
                .fill(&mut nonce)
                .map_err(|_| "io-error")?;
            #[cfg(target_os = "macos")]
            let (child, group) = spawn_mac(parsed, context, Stdio::piped())?;
            #[cfg(windows)]
            let (child, group) = windows::spawn(parsed, context)?;
            drop(locked);

            let (input, incoming) = mpsc::channel(1);
            let (close, closed) = watch::channel(false);
            let (terminate, terminated) = watch::channel(false);
            let (changes, _) = watch::channel(0);
            let session = Arc::new(Session {
                id: nonce.iter().map(|byte| format!("{byte:02x}")).collect(),
                path: parsed.path.clone(),
                permission_revision,
                snapshot: Mutex::new(Snapshot {
                    stdin_open: true,
                    terminal: None,
                    stdout: Vec::new(),
                    stderr: Vec::new(),
                    truncated: false,
                }),
                changes,
                close,
                terminate,
                input,
                call: tokio::sync::Mutex::new(()),
            });
            let result = {
                let mut snapshot = session.snapshot.lock().map_err(|_| "state-unavailable")?;
                session.receipt(&mut snapshot)
            };
            registry.session = Some(session.clone());
            let supervisor = Supervisor {
                session,
                state,
                task_id: task_id.into(),
                operation_id: context.operation_id.clone(),
                preferences_root,
                suite_id: suite_id.into(),
                deadline: tokio::time::Instant::now()
                    + Duration::from_secs(parsed.args["timeout"].as_u64().unwrap_or(120)),
                child,
                group,
                cancel: cancel.clone(),
                closed,
                terminated,
                incoming,
                #[cfg(windows)]
                script: parsed.args["command"]
                    .as_str()
                    .ok_or("invalid-arguments")?
                    .into(),
            };
            tokio::spawn(supervisor.run());
            Ok(result)
        }
    }

    pub(in super::super) fn prepare_write(
        &self,
        state: Shared,
        task_id: &str,
        args: &Value,
    ) -> files::Result<PreparedStdin> {
        let parsed = StdinArgs::new(args)?;
        let sessions = self.0.lock().map_err(|_| "state-unavailable")?;
        if sessions.closed {
            return Err("cancelled");
        }
        let session = sessions
            .session
            .clone()
            .filter(|session| session.id == parsed.session_id)
            .ok_or("process-session-not-found")?;
        let mut locked = state.lock().map_err(|_| "state-unavailable")?;
        let active = locked
            .active
            .get(task_id)
            .filter(|active| !active.cancelled)
            .ok_or("cancelled")?;
        let operation_id = format!("operation-{task_id}-{}", active.attempts);
        locked.task_mut(task_id)?.operations.push(Operation {
            id: operation_id.clone(),
            tool: "write_stdin".into(),
            path: session.path.to_string_lossy().into_owned(),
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
        locked.persist().map_err(|_| "state-write-failed")?;
        drop(locked);
        Ok(PreparedStdin {
            session,
            state,
            task_id: task_id.into(),
            operation_id,
            parsed,
        })
    }
}

struct StdinArgs {
    session_id: String,
    input: Vec<u8>,
    close: bool,
    terminate: bool,
    wait: Duration,
}

pub(super) fn valid_session_id(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

impl StdinArgs {
    fn new(args: &Value) -> files::Result<Self> {
        let fields = args.as_object().ok_or("invalid-arguments")?;
        if fields.keys().any(|field| {
            !matches!(
                field.as_str(),
                "sessionId" | "input" | "closeStdin" | "terminate" | "waitMs"
            )
        }) {
            return Err("invalid-arguments");
        }
        let session_id = args["sessionId"]
            .as_str()
            .filter(|id| valid_session_id(id))
            .ok_or("invalid-arguments")?;
        let boolean = |field: &str| match args.get(field) {
            None => Ok(false),
            Some(value) => value.as_bool().ok_or("invalid-arguments"),
        };
        let input = match args.get("input") {
            None => "",
            Some(value) => value
                .as_str()
                .filter(|input| input.len() <= MAX_INPUT)
                .ok_or("invalid-arguments")?,
        };
        let close = boolean("closeStdin")?;
        let terminate = boolean("terminate")?;
        if terminate && (args.get("input").is_some() || close) {
            return Err("invalid-arguments");
        }
        let wait = match args.get("waitMs") {
            None => 200,
            Some(value) => value
                .as_u64()
                .filter(|wait| *wait <= 5000)
                .ok_or("invalid-arguments")?,
        };
        Ok(Self {
            session_id: session_id.into(),
            input: input.as_bytes().to_vec(),
            close,
            terminate,
            wait: Duration::from_millis(wait),
        })
    }
}

pub(crate) struct PreparedStdin {
    session: Arc<Session>,
    state: Shared,
    task_id: String,
    operation_id: String,
    parsed: StdinArgs,
}

impl PreparedStdin {
    pub(in super::super) async fn execute(mut self, cancel: &mut watch::Receiver<bool>) -> Value {
        let mut result = if *cancel.borrow() {
            fail("cancelled")
        } else {
            let session = self.session.clone();
            tokio::select! {
                biased;
                _ = cancel.changed() => fail("cancelled"),
                result = async {
                    let _operation = session.call.lock().await;
                    self.interact().await
                } => result.unwrap_or_else(fail),
            }
        };
        if let Ok(mut state) = self.state.lock() {
            update_audit(&mut state, &self.task_id, &self.operation_id, &result);
            if state.persist().is_err() {
                result["recordWarning"] = json!("state-write-failed");
            }
        }
        result
    }

    async fn interact(&mut self) -> files::Result<Value> {
        let session = &self.session;
        let mut changes = session.changes.subscribe();
        {
            let mut snapshot = session.snapshot.lock().map_err(|_| "state-unavailable")?;
            if snapshot.terminal.is_some() {
                return Ok(session.receipt(&mut snapshot));
            }
        }
        {
            let state = self.state.lock().map_err(|_| "state-unavailable")?;
            if !state.live(&self.task_id) || *session.close.borrow() {
                return Err("cancelled");
            }
            if !permitted(&state, &self.task_id)
                || state.active[&self.task_id].search_permission_revision
                    != session.permission_revision
            {
                return Err("permission-changed");
            }
        }
        if self.parsed.terminate {
            session.terminate.send_replace(true);
        } else if !self.parsed.input.is_empty() || self.parsed.close {
            let (reply, accepted) = oneshot::channel();
            session
                .input
                .try_send(Input {
                    bytes: std::mem::take(&mut self.parsed.input),
                    offset: 0,
                    close: self.parsed.close,
                    reply,
                    deadline: tokio::time::Instant::now() + Duration::from_secs(2),
                })
                .map_err(|_| "process-stdin-closed")?;
            if !accepted.await.is_ok_and(|result| result.is_ok()) {
                let mut snapshot = session.snapshot.lock().map_err(|_| "state-unavailable")?;
                return if snapshot.terminal.is_some() {
                    Ok(session.receipt(&mut snapshot))
                } else {
                    Err("process-stdin-closed")
                };
            }
        }

        let wait = tokio::time::sleep(self.parsed.wait);
        tokio::pin!(wait);
        loop {
            {
                let mut snapshot = session.snapshot.lock().map_err(|_| "state-unavailable")?;
                if snapshot.terminal.is_some()
                    || (!self.parsed.terminate
                        && (!snapshot.stdout.is_empty() || !snapshot.stderr.is_empty()))
                {
                    return Ok(session.receipt(&mut snapshot));
                }
            }
            tokio::select! {
                _ = &mut wait => {
                    let mut snapshot = session.snapshot.lock().map_err(|_| "state-unavailable")?;
                    return Ok(session.receipt(&mut snapshot));
                }
                _ = changes.changed() => {}
            }
        }
    }
}

fn update_audit(state: &mut Suite, task_id: &str, operation_id: &str, result: &Value) {
    if let Ok(task) = state.task_mut(task_id) {
        if let Some(operation) = task
            .operations
            .iter_mut()
            .find(|operation| operation.id == operation_id)
        {
            operation.code = result["code"].as_str().unwrap_or("command-failed").into();
            operation.ok = result["ok"] == true;
            operation.at = now();
            operation.exit_code = result["exitCode"].as_i64().map(|code| code as i32);
            operation.summary = Some(OperationSummary {
                status: result["status"].as_str().map(str::to_owned),
                truncated: result["truncated"].as_bool(),
                ..Default::default()
            });
        }
    }
}

#[cfg(any(target_os = "macos", windows))]
mod supervisor;
#[cfg(any(target_os = "macos", windows))]
use supervisor::Supervisor;

#[cfg(all(test, any(target_os = "macos", windows)))]
mod tests;
