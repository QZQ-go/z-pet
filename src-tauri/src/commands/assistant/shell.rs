//! Task-authorized commands: macOS sandbox or trusted Windows PowerShell.
use super::*;
#[cfg(target_os = "macos")]
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncReadExt;
#[cfg(target_os = "macos")]
use tokio::process::Command;

#[cfg(windows)]
mod windows;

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
    let private = quoted(&context.app_root)?;
    let workspace = quoted(&context.workspace)?;
    let mut profile = format!("(version 1)\n(allow default)\n(deny file-read* file-write* (require-all (subpath {private}) (require-not (subpath {workspace}))))\n(deny appleevent-send)\n");
    for root in &context.private_roots {
        profile.push_str(&format!(
            "(deny file-read* file-write* (subpath {}))\n",
            quoted(&root.path)?
        ));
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
    Ok(profile)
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
        #[cfg(target_os = "macos")]
        if !Path::new("/usr/bin/sandbox-exec").is_file() {
            return Err("shell-sandbox-unavailable");
        }
        if *cancel.borrow() {
            return Err("cancelled");
        }
        // A denied resource cannot be retried through another tool, including shell.
        if !context.denials.is_empty() {
            return Err("permission-denied");
        }
        #[cfg(windows)]
        if context.read_only {
            // A Job Object supervises processes; it does not restrict filesystem writes.
            return Err("user-read-only");
        }
        #[cfg(target_os = "macos")]
        let (mut child, group) = {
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
            // Never inherit provider tokens, API keys, proxy credentials, BASH_ENV or loader hooks.
            command
                .env(
                    "PATH",
                    "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
                )
                .env("LANG", "en_US.UTF-8")
                .env("LC_ALL", "en_US.UTF-8");
            if let Some(home) = std::env::var_os("HOME") {
                command.env("HOME", home);
            }
            if let Some(user) = std::env::var_os("USER") {
                command.env("USER", user);
            }
            command
                .env("TMPDIR", &context.workspace)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .kill_on_drop(true);
            command.process_group(0);
            let child = command.spawn().map_err(|_| "shell-spawn-failed")?;
            let group = ProcessGroup(child.id().ok_or("shell-spawn-failed")?);
            (child, group)
        };
        #[cfg(windows)]
        let (mut child, group) = windows::spawn(parsed, context)?;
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
                    let permitted = state.lock().ok().is_some_and(|s| s.live(task_id) && s.active.get(task_id).is_some_and(|a| !a.shell_denied && !a.search_denied && a.denials.is_empty() && (s.permission == "full" || super::is_quick_input_owner(&a.owner) || a.shell_granted)));
                    if !permitted { policy_changed = true; break None; }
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
        let mut result = json!({"ok":code == "executed","code":code,"path":parsed.path,"content":content,"exitCode":status.and_then(|s| s.code()),"timedOut":timed_out,"truncated":truncated});
        if let Some(path) = output_path {
            result["outputPath"] = json!(path);
        }
        Ok(result)
    }
}
