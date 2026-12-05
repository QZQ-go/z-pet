use super::*;
use std::process::ExitStatus;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::process::{Child, ChildStdin};
use tokio::time::{sleep_until, Instant};

pub(super) struct Supervisor {
    pub(super) session: Arc<Session>,
    pub(super) state: Shared,
    pub(super) task_id: String,
    pub(super) operation_id: String,
    pub(super) preferences_root: Option<PathBuf>,
    pub(super) suite_id: String,
    pub(super) deadline: Instant,
    pub(super) child: Child,
    #[cfg(target_os = "macos")]
    pub(super) group: ProcessGroup,
    #[cfg(windows)]
    pub(super) group: windows::Job,
    pub(super) cancel: watch::Receiver<bool>,
    pub(super) closed: watch::Receiver<bool>,
    pub(super) terminated: watch::Receiver<bool>,
    pub(super) incoming: mpsc::Receiver<Input>,
    #[cfg(windows)]
    pub(super) script: String,
}

enum End {
    Exited(ExitStatus),
    Failed,
    SandboxFailed,
    Cancelled,
    PolicyChanged,
    Terminated,
    TimedOut,
}

impl End {
    fn result(self, observed_exit: Option<i32>) -> Terminal {
        let (status, code, exit_code) = match self {
            Self::Exited(status) if status.success() => ("exited", "executed", status.code()),
            // 被信号终止时按 shell 惯例报 128 + 信号。
            Self::Exited(status) => (
                "exited",
                "command-failed",
                super::super::exit_code(Some(&status)),
            ),
            Self::Failed => ("failed", "command-failed", observed_exit),
            Self::SandboxFailed => ("failed", "shell-sandbox-unavailable", observed_exit),
            Self::Cancelled => ("cancelled", "cancelled", observed_exit),
            Self::PolicyChanged => ("permission-changed", "permission-changed", observed_exit),
            Self::Terminated => ("terminated", "process-terminated", observed_exit),
            Self::TimedOut => ("timed-out", "command-timeout", observed_exit),
        };
        Terminal {
            status,
            code,
            exit_code,
        }
    }
}

impl Supervisor {
    pub(super) async fn run(self) {
        let Self {
            session,
            state,
            task_id,
            operation_id,
            preferences_root,
            suite_id,
            deadline,
            mut child,
            group,
            mut cancel,
            mut closed,
            mut terminated,
            mut incoming,
            #[cfg(windows)]
            script,
        } = self;
        let mut stdin = child.stdin.take();
        let stdout = child
            .stdout
            .take()
            .map(|pipe| tokio::spawn(drain(pipe, session.clone(), false)));
        let stderr = child
            .stderr
            .take()
            .map(|pipe| tokio::spawn(drain(pipe, session.clone(), true)));
        let policy_end = || {
            let _guard = crate::commands::suite_lifecycle::read_guard();
            if preferences_root
                .as_deref()
                .is_some_and(|root| suite_removed_after_commit(root, &suite_id, &state, &task_id))
            {
                return Some(End::Cancelled);
            }
            match state.lock() {
                Ok(locked) if !locked.live(&task_id) => Some(End::Cancelled),
                Ok(locked)
                    if permitted(&locked, &task_id)
                        && locked.active[&task_id].search_permission_revision
                            == session.permission_revision =>
                {
                    None
                }
                _ => Some(End::PolicyChanged),
            }
        };

        let mut policy_tick = tokio::time::interval(Duration::from_millis(100));
        let mut active_input: Option<Input> = None;
        let end = 'supervise: {
            if *cancel.borrow() || *closed.borrow() {
                break 'supervise End::Cancelled;
            }
            #[cfg(windows)]
            if let Some(pipe) = stdin.as_mut() {
                // The fixed PowerShell bootstrap waits for its script until the job is assigned.
                let send = windows::send_script(pipe, &script);
                tokio::pin!(send);
                loop {
                    tokio::select! {
                        biased;
                        _ = cancel.changed() => break 'supervise End::Cancelled,
                        _ = closed.changed() => break 'supervise End::Cancelled,
                        _ = sleep_until(deadline) => break 'supervise End::TimedOut,
                        _ = terminated.changed() => break 'supervise End::Terminated,
                        _ = policy_tick.tick() => if let Some(end) = policy_end() { break 'supervise end; },
                        result = &mut send => {
                            if result.is_err() { break 'supervise End::Failed; }
                            break;
                        }
                    }
                }
            }
            loop {
                tokio::select! {
                    biased;
                    _ = cancel.changed() => break End::Cancelled,
                    _ = closed.changed() => break End::Cancelled,
                    _ = sleep_until(deadline) => break End::TimedOut,
                    _ = terminated.changed() => break End::Terminated,
                    _ = policy_tick.tick() => if let Some(end) = policy_end() { break end; },
                    result = child.wait() => break result.map_or(End::Failed, End::Exited),
                    input = incoming.recv(), if active_input.is_none() => {
                        if let Some(input) = input {
                            active_input = Some(input);
                        }
                    }
                    result = write_pending(&mut stdin, active_input.as_mut(), &policy_end), if active_input.is_some() => {
                        let result = match result {
                            Ok(result) => result,
                            Err(end) => break end,
                        };
                        cleanup_stdin_if_closed(&session, stdin.is_some());
                        if let Some(input) = active_input.take() {
                            let _ = input.reply.send(result);
                        }
                    }
                }
            }
        };
        cleanup_stdin_if_closed(&session, false);
        // Closing the process group / job kills managed descendants even when
        // the original shell already exited and children still own output pipes.
        drop(group);
        drop(stdin);
        let _ = child.start_kill();
        let observed_exit = child
            .wait()
            .await
            .ok()
            .and_then(|status| super::super::exit_code(Some(&status)));
        let (stdout_drained, stderr_drained) = tokio::join!(join_drain(stdout), join_drain(stderr));
        let end = if cfg!(target_os = "macos")
            && observed_exit == Some(71)
            && session.snapshot.lock().is_ok_and(|snapshot| {
                String::from_utf8_lossy(&snapshot.stderr).contains("sandbox-exec: sandbox_apply:")
            }) {
            End::SandboxFailed
        } else {
            end
        };
        let terminal = end.result(observed_exit);
        let truncated = if let Ok(mut snapshot) = session.snapshot.lock() {
            snapshot.truncated |= !stdout_drained || !stderr_drained;
            snapshot.truncated
        } else {
            true
        };
        if let Ok(mut locked) = state.lock() {
            let result = json!({"ok": matches!(terminal.code, "executed" | "process-terminated"), "code": terminal.code,
                "status": terminal.status, "exitCode": terminal.exit_code, "truncated": truncated});
            update_audit(&mut locked, &task_id, &operation_id, &result);
            let _ = locked.persist();
        }
        if let Ok(mut snapshot) = session.snapshot.lock() {
            snapshot.terminal = Some(terminal);
        }
        session.notify();
    }
}

fn cleanup_stdin_if_closed(session: &Session, open: bool) {
    if !open {
        if let Ok(mut snapshot) = session.snapshot.lock() {
            snapshot.stdin_open = false;
        }
    }
}

async fn write_pending(
    stdin: &mut Option<ChildStdin>,
    input: Option<&mut Input>,
    policy_end: &impl Fn() -> Option<End>,
) -> Result<files::Result<()>, End> {
    let Some(input) = input else {
        return Ok(Err("process-stdin-closed"));
    };
    if input.reply.is_closed() {
        // A cancelled tool call can have delivered a partial input. Drop its
        // process so it cannot resume from an ambiguous interactive state.
        return Err(End::Cancelled);
    }
    if let Some(end) = policy_end() {
        return Err(end);
    }
    let Some(pipe) = stdin.as_mut() else {
        return Ok(Err("process-stdin-closed"));
    };
    while input.offset < input.bytes.len() {
        let write = std::future::poll_fn(|cx| {
            if let Some(end) = policy_end() {
                return std::task::Poll::Ready(Err(end));
            }
            std::pin::Pin::new(&mut *pipe)
                .poll_write(cx, &input.bytes[input.offset..])
                .map(|result| result.map_err(|_| End::Failed))
        });
        match tokio::time::timeout_at(input.deadline, write).await {
            Ok(Ok(0)) | Ok(Err(End::Failed)) => {
                stdin.take();
                return Ok(Err("process-stdin-closed"));
            }
            Ok(Ok(count)) => input.offset += count,
            Ok(Err(end)) => return Err(end),
            Err(_) => return Err(End::Failed),
        }
    }
    if input.close {
        stdin.take();
    }
    Ok(Ok(()))
}

async fn drain(mut pipe: impl AsyncRead + Unpin, session: Arc<Session>, stderr: bool) -> bool {
    let mut buffer = [0u8; 8192];
    loop {
        let count = match pipe.read(&mut buffer).await {
            Ok(0) => return true,
            Ok(count) => count,
            Err(_) => return false,
        };
        if let Ok(mut snapshot) = session.snapshot.lock() {
            let captured = if stderr {
                &mut snapshot.stderr
            } else {
                &mut snapshot.stdout
            };
            let keep = count.min(STREAM_BYTES.saturating_sub(captured.len()));
            captured.extend_from_slice(&buffer[..keep]);
            snapshot.truncated |= keep < count;
        }
        session.notify();
    }
}

async fn join_drain(handle: Option<tokio::task::JoinHandle<bool>>) -> bool {
    let Some(mut handle) = handle else {
        return false;
    };
    match tokio::time::timeout(Duration::from_secs(1), &mut handle).await {
        Ok(Ok(drained)) => drained,
        Ok(Err(_)) => false,
        Err(_) => {
            handle.abort();
            false
        }
    }
}
