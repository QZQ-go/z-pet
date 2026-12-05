//! Task-authorized commands: macOS sandbox or trusted Windows PowerShell.
use super::*;
#[cfg(target_os = "macos")]
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncReadExt;
#[cfg(target_os = "macos")]
use tokio::process::Command;

mod sessions;
#[cfg(windows)]
mod windows;
pub(crate) use sessions::PreparedStdin;
pub(super) use sessions::ProcessSessions;

pub(crate) fn valid_process_result(value: &Value) -> bool {
    let Some(fields) = value.as_object() else {
        return false;
    };
    let Some(ok) = value["ok"].as_bool() else {
        return false;
    };
    let Some(code) = value["code"].as_str().filter(|code| {
        code.len() <= 64
            && code.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
            && code
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    }) else {
        return false;
    };
    if fields
        .get("recordWarning")
        .is_some_and(|warning| warning != "state-write-failed")
        || serde_json::to_vec(value).map_or(true, |bytes| bytes.len() > 64 * 1024)
    {
        return false;
    }
    if fields
        .keys()
        .all(|field| matches!(field.as_str(), "ok" | "code" | "recordWarning"))
    {
        return !ok;
    }
    if fields.keys().any(|field| {
        !matches!(
            field.as_str(),
            "ok" | "code"
                | "recordWarning"
                | "sessionId"
                | "status"
                | "path"
                | "content"
                | "exitCode"
                | "timedOut"
                | "stdinOpen"
                | "truncated"
        )
    }) {
        return false;
    }
    let Some(status) = value["status"].as_str() else {
        return false;
    };
    let Some(stdin_open) = value["stdinOpen"].as_bool() else {
        return false;
    };
    let exit_code = fields.get("exitCode");
    exit_code.is_some_and(|exit| {
        exit.is_null()
            || exit
                .as_i64()
                .is_some_and(|code| i32::try_from(code).is_ok())
    }) && value["sessionId"]
        .as_str()
        .is_some_and(sessions::valid_session_id)
        && value["path"].is_string()
        && value["content"]
            .as_str()
            .is_some_and(|content| content.len() <= 32 * 1024)
        && value["truncated"].is_boolean()
        && value["timedOut"].as_bool() == Some(status == "timed-out")
        && (!stdin_open || status == "running")
        && match (status, code, ok) {
            ("running", "process-running", true) => value["exitCode"].is_null(),
            ("exited", "executed", true) => value["exitCode"] == 0,
            ("exited", "command-failed", false) => value["exitCode"] != 0,
            ("timed-out", "command-timeout", false)
            | ("terminated", "process-terminated", true)
            | ("cancelled", "cancelled", false)
            | ("permission-changed", "permission-changed", false)
            | ("failed", "command-failed" | "shell-sandbox-unavailable", false) => true,
            _ => false,
        }
}

const CAPTURE_BYTES: usize = 4 * 1024 * 1024;
#[cfg(target_os = "macos")]
struct ProcessGroup(u32);
#[cfg(target_os = "macos")]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        #[cfg(unix)]
        unsafe {
            libc::kill(-(self.0 as i32), libc::SIGKILL);
        }
    }
}
#[cfg(target_os = "macos")]
fn quoted(path: &Path) -> files::Result<String> {
    let path = path.to_str().ok_or("invalid-path")?;
    if path.chars().any(char::is_control) {
        return Err("invalid-path");
    }
    Ok(format!(
        "\"{}\"",
        path.replace('\\', "\\\\").replace('"', "\\\"")
    ))
}
#[cfg(target_os = "macos")]
fn profile(context: &ExecutionContext) -> files::Result<String> {
    let private = quoted(&context.home)?;
    let workspace = quoted(&context.workspace)?;
    let mut profile = format!("(version 1)\n(allow default)\n(deny file-read* file-write* (require-all (subpath {private}) (require-not (subpath {workspace}))))\n(deny appleevent-send)\n");
    for root in &context.private_roots {
        let private = quoted(&root.path)?;
        if root.workspace_exception && root.contains(&context.workspace) {
            profile.push_str(&format!(
                "(deny file-read* file-write* (require-all (subpath {private}) (require-not (subpath {workspace}))))\n"
            ));
        } else {
            profile.push_str(&format!(
                "(deny file-read* file-write* (subpath {private}))\n"
            ));
        }
    }
    // Read-only shell cannot distinguish a new report from destructive redirection;
    // all filesystem writes are denied. Structured write may still create a report.
    if context.read_only {
        profile.push_str("(deny file-write* (require-not (literal \"/dev/null\")))\n");
    }
    for denied in &context.denials {
        profile.push_str(&format!(
            "(deny file-read* file-write* (subpath {}))\n",
            quoted(&denied.path)?
        ));
    }
    // `ls -la .` 这类惯用命令会 stat `..`：只放行工作区父目录自身的元数据，列出或读取
    // 其中的内容仍然拒绝。Seatbelt 里后出现的规则优先，所以放在最后。
    if let Some(parent) = context.workspace.parent() {
        profile.push_str(&format!(
            "(allow file-read-metadata (literal {}))\n",
            quoted(parent)?
        ));
    }
    Ok(profile)
}

/// 进程的退出码：正常退出用真实退出码，被信号终止时按 shell 惯例报 `128 + 信号`，
/// 让“没启动起来”“非零退出”“被杀掉”在结果里可区分。
pub(super) fn exit_code(status: Option<&std::process::ExitStatus>) -> Option<i32> {
    status.and_then(|status| {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            return status
                .code()
                .or_else(|| status.signal().map(|signal| 128 + signal));
        }
        #[cfg(not(unix))]
        {
            status.code()
        }
    })
}
#[cfg(target_os = "macos")]
fn spawn_mac(
    parsed: &Parsed,
    context: &ExecutionContext,
    stdin: Stdio,
) -> files::Result<(tokio::process::Child, ProcessGroup)> {
    if !Path::new("/usr/bin/sandbox-exec").is_file() {
        return Err("shell-sandbox-unavailable");
    }
    let mut command = Command::new("/usr/bin/sandbox-exec");
    command
        .arg("-p")
        .arg(profile(context)?)
        .arg("/bin/bash")
        .arg("--noprofile")
        .arg("--norc")
        .arg("-c")
        .arg(parsed.args["command"].as_str().ok_or("invalid-arguments")?);
    command.current_dir(&parsed.path).env_clear();
    // Keep provider tokens, shell initialization hooks and loader variables out of the child.
    // PATH 只来自筛选过的真实目录（ZP-2026-0181 切片 8）。
    command
        .env("PATH", &super::environment::current().path)
        .env("LANG", "en_US.UTF-8")
        .env("LC_ALL", "en_US.UTF-8");
    if let Some(home) = std::env::var_os("HOME") {
        command.env("HOME", home);
    }
    if let Some(user) = std::env::var_os("USER") {
        command.env("USER", user);
    }
    // 临时文件落在工作区自己的隐藏目录：既在工作区约定内，也不再把临时文件直接
    // 混进工作区根；共享工作区与其他桌宠共用这一个临时目录。
    let temporary = context.workspace.join(super::layout::TEMP_DIRECTORY);
    let _ = std::fs::create_dir(&temporary);
    command
        .env("TMPDIR", &temporary)
        .stdin(stdin)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    command.process_group(0);
    let child = command.spawn().map_err(|_| "shell-spawn-failed")?;
    let group = ProcessGroup(child.id().ok_or("shell-spawn-failed")?);
    Ok((child, group))
}
fn permitted(state: &Suite, task_id: &str) -> bool {
    state.active.get(task_id).is_some_and(|active| {
        active.live()
            && !active.shell_denied
            && !active.search_denied
            && active.public_request_denials.is_empty()
            && active.denials.is_empty()
            && (state.permission == "full"
                || is_quick_input_owner(&active.owner)
                || active.shell_granted)
    })
}
async fn capture(mut stream: impl tokio::io::AsyncRead + Unpin) -> (Vec<u8>, bool) {
    let mut output = Vec::new();
    let mut truncated = false;
    let mut buffer = [0u8; 8192];
    loop {
        let count = match stream.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let keep = count.min(CAPTURE_BYTES.saturating_sub(output.len()));
        output.extend_from_slice(&buffer[..keep]);
        truncated |= keep < count;
    }
    (output, truncated)
}
pub(super) async fn execute(
    parsed: &Parsed,
    context: &ExecutionContext,
    state: Shared,
    task_id: &str,
    cancel: &mut watch::Receiver<bool>,
) -> files::Result<Value> {
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (parsed, context, state, task_id, cancel);
        return Err("shell-sandbox-unavailable");
    }
    #[cfg(any(target_os = "macos", windows))]
    {
        if *cancel.borrow() {
            return Err("cancelled");
        }
        // A denied resource cannot be retried through another tool, including shell.
        if !context.denials.is_empty() {
            return Err("permission-denied");
        }
        let (mut child, group) = {
            let locked = state.lock().map_err(|_| "state-unavailable")?;
            if !permitted(&locked, task_id) {
                return Err("permission-changed");
            }
            #[cfg(windows)]
            if context.read_only {
                // A Job Object supervises processes; it does not restrict filesystem writes.
                return Err("user-read-only");
            }
            #[cfg(target_os = "macos")]
            let supervised = spawn_mac(parsed, context, Stdio::null())?;
            #[cfg(windows)]
            let supervised = windows::spawn(parsed, context)?;
            supervised
        };
        #[cfg(windows)]
        let startup = windows::release(
            child.stdin.take().ok_or("shell-spawn-failed")?,
            parsed.args["command"].as_str().ok_or("invalid-arguments")?,
        );
        #[cfg(target_os = "macos")]
        let startup = async { Ok::<(), &'static str>(()) };
        tokio::pin!(startup);
        let mut starting = true;
        let mut stdout = tokio::spawn(capture(child.stdout.take().ok_or("shell-spawn-failed")?));
        let mut stderr = tokio::spawn(capture(child.stderr.take().ok_or("shell-spawn-failed")?));
        let timeout = Duration::from_secs(parsed.args["timeout"].as_u64().unwrap_or(120));
        let deadline = tokio::time::sleep(timeout);
        tokio::pin!(deadline);
        let mut policy_tick = tokio::time::interval(Duration::from_millis(100));
        let mut timed_out = false;
        let mut cancelled = false;
        let mut policy_changed = false;
        let status = loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => { cancelled = true; break None; }
                _ = &mut deadline => { timed_out = true; break None; }
                _ = policy_tick.tick() => {
                    if !state.lock().is_ok_and(|state| permitted(&state, task_id)) {
                        policy_changed = true;
                        break None;
                    }
                }
                result = &mut startup, if starting => {
                    starting = false;
                    if result.is_err() { break None; }
                }
                status = child.wait() => break status.ok(),
            }
        };
        // Foreground commands terminate their process group / Job Object on every exit path, including
        // successful shell exit while a background child still owns an output pipe.
        // macOS cannot supervise deliberate setsid/POSIX_SPAWN_SETSID escapes.
        // Windows disallows Job Object breakaway, but external brokers (e.g. WMI/services)
        // can create processes outside the job. Persistent services are not supported.
        drop(group);
        let _ = child.kill().await;
        let _ = child.wait().await;
        let (stdout_result, stderr_result) = tokio::join!(
            tokio::time::timeout(Duration::from_secs(1), &mut stdout),
            tokio::time::timeout(Duration::from_secs(1), &mut stderr)
        );
        if stdout_result.is_err() {
            stdout.abort();
        }
        if stderr_result.is_err() {
            stderr.abort();
        }
        let (stdout, stdout_truncated) = stdout_result
            .ok()
            .and_then(Result::ok)
            .unwrap_or((Vec::new(), true));
        let (stderr, stderr_truncated) = stderr_result
            .ok()
            .and_then(Result::ok)
            .unwrap_or((Vec::new(), true));
        let mut content = String::from_utf8_lossy(&stdout).into_owned();
        if !stderr.is_empty() {
            content.push_str("\n[stderr]\n");
            content.push_str(&String::from_utf8_lossy(&stderr));
        }
        let captured = content.clone();
        while content.len() > 32 * 1024
            || serde_json::to_vec(&content).map_or(true, |v| v.len() > 48 * 1024)
        {
            let mut end = content.len().saturating_sub(1024);
            while !content.is_char_boundary(end) {
                end -= 1;
            }
            content.truncate(end);
        }
        let truncated = stdout_truncated || stderr_truncated || content.len() != captured.len();
        let output_path = if truncated {
            let path = context.workspace.join(format!(
                "command-output-{}.txt",
                files::hash(context.operation_id.as_bytes())
            ));
            let directory = Directory::open(&context.workspace)?;
            if directory
                .identity()
                .same_object(&context.workspace_identity)
                && directory
                    .create(
                        path.file_name()
                            .and_then(|n| n.to_str())
                            .ok_or("invalid-path")?,
                        captured.as_bytes(),
                        || false,
                    )
                    .is_ok()
            {
                Some(path)
            } else {
                None
            }
        } else {
            None
        };
        let sandbox_failed = cfg!(target_os = "macos")
            && status.and_then(|s| s.code()) == Some(71)
            && String::from_utf8_lossy(&stderr).contains("sandbox-exec: sandbox_apply:");
        let code = if sandbox_failed {
            "shell-sandbox-unavailable"
        } else if cancelled {
            "cancelled"
        } else if timed_out {
            "command-timeout"
        } else if policy_changed {
            "permission-changed"
        } else if status.is_some_and(|s| s.success()) {
            "executed"
        } else {
            "command-failed"
        };
        let mut result = json!({"ok":code == "executed","code":code,"path":parsed.path,"content":content,"exitCode":exit_code(status.as_ref()),"timedOut":timed_out,"truncated":truncated});
        if let Some(path) = output_path {
            result["outputPath"] = json!(path);
        }
        Ok(result)
    }
}
