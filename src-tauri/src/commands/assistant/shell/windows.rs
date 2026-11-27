//! Trusted current-user PowerShell. A Job Object owns process lifetime, not file access.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::process::Stdio;
use tokio::{
    io::AsyncWriteExt,
    process::{Child, ChildStdin, Command},
};
use windows_sys::Win32::{
    Foundation::HANDLE,
    System::{
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        Threading::CREATE_NO_WINDOW,
    },
};

// Only this fixed bootstrap is present at spawn. The user script is sent through
// stdin AFTER the child belongs to its kill-on-close job, preventing a spawn/assign
// race even when a command immediately creates descendants. Encoding the bootstrap
// as UTF-16LE and the script as base64 UTF-8 avoids Windows command-line quoting,
// code pages, multiline parsing and the 32K Windows command-line length limit.
const BOOTSTRAP: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$zpetUtf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $zpetUtf8
[Console]::OutputEncoding = $zpetUtf8
$OutputEncoding = $zpetUtf8
$zpetStdin = [Console]::OpenStandardInput(0)
$zpetPayloadBuffer = New-Object System.IO.MemoryStream
while ($zpetPayloadBuffer.Length -le 43692) {
    $zpetByte = $zpetStdin.ReadByte()
    if ($zpetByte -eq 10) { break }
    if ($zpetByte -lt 0) { exit 125 }
    $zpetPayloadBuffer.WriteByte($zpetByte)
}
if ($zpetByte -ne 10) { exit 125 }
$zpetPayload = [Text.Encoding]::ASCII.GetString($zpetPayloadBuffer.ToArray())
$zpetPayloadBuffer.Dispose()
try {
    $zpetCommand = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($zpetPayload))
    $global:LASTEXITCODE = 0
    & ([ScriptBlock]::Create($zpetCommand))
    $zpetSucceeded = $?
    $zpetExitCode = $LASTEXITCODE
    if ($zpetExitCode -ne 0) { exit $zpetExitCode }
    if (-not $zpetSucceeded) { exit 1 }
} catch {
    [Console]::Error.WriteLine($_.ToString())
    exit 1
}
exit 0
"#;

// OwnedHandle is Send, so the async execution future can move between runtime
// threads. The handle is unnamed and non-inheritable; its last close kills all
// job members, including descendants retaining stdout after their parent exits.
pub(super) struct Job(OwnedHandle);
impl Job {
    fn create() -> files::Result<Self> {
        let handle = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if handle.is_null() {
            return Err("shell-supervision-unavailable");
        }
        let job = Self(unsafe { OwnedHandle::from_raw_handle(handle) });
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        // Deliberately omit both BREAKAWAY_OK and SILENT_BREAKAWAY_OK.
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if unsafe {
            SetInformationJobObject(
                job.0.as_raw_handle() as HANDLE,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const _,
                std::mem::size_of_val(&limits) as u32,
            )
        } == 0
        {
            return Err("shell-supervision-unavailable");
        }
        Ok(job)
    }
    fn assign(&self, child: &Child) -> files::Result<()> {
        let process = child.raw_handle().ok_or("shell-spawn-failed")?;
        if unsafe { AssignProcessToJobObject(self.0.as_raw_handle() as HANDLE, process) } == 0 {
            return Err("shell-supervision-unavailable");
        }
        Ok(())
    }
}

fn command(context: &ExecutionContext) -> files::Result<Command> {
    let system_root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("shell-unavailable")?;
    let executable = system_root.join("System32/WindowsPowerShell/v1.0/powershell.exe");
    if !executable.is_file() {
        return Err("shell-unavailable");
    }
    let encoded = STANDARD.encode(
        BOOTSTRAP
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>(),
    );
    let mut command = Command::new(executable);
    command.args([
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        &encoded,
    ]);
    command.env_clear();
    // Keep paths and basic user identity needed by installed CLI tools. Provider
    // secrets, proxy credentials, NODE_OPTIONS, PSModulePath and loader hooks are
    // never inherited. This does not isolate secrets stored on disk: the approved
    // Windows terminal has the current user's actual filesystem/network rights.
    for key in [
        "PATH",
        "PATHEXT",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
        "USERNAME",
        "USERDOMAIN",
        "APPDATA",
        "LOCALAPPDATA",
        "PROGRAMDATA",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramW6432",
        "CommonProgramFiles",
        "CommonProgramFiles(x86)",
        "CommonProgramW6432",
    ] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    // 临时文件落在工作区的隐藏临时目录，与 macOS 的 TMPDIR 是同一约定。
    let temporary = context
        .workspace
        .join(crate::commands::assistant::layout::TEMP_DIRECTORY);
    let _ = std::fs::create_dir(&temporary);
    command
        .env("SystemRoot", &system_root)
        .env("WINDIR", &system_root)
        .env("ComSpec", system_root.join("System32/cmd.exe"))
        .env("TEMP", &temporary)
        .env("TMP", &temporary)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true);
    Ok(command)
}

pub(super) fn spawn(parsed: &Parsed, context: &ExecutionContext) -> files::Result<(Child, Job)> {
    let job = Job::create()?;
    let mut command = command(context)?;
    command.current_dir(&parsed.path);
    let child = command.spawn().map_err(|_| "shell-spawn-failed")?;
    // Failure drops/kills the child without sending any user code to the gate.
    job.assign(&child)?;
    Ok((child, job))
}

pub(super) async fn release(mut stdin: ChildStdin, script: &str) -> files::Result<()> {
    send_script(&mut stdin, script).await?;
    // EOF makes Read-Host / native stdin consumers fail or return, not hang waiting
    // for an interactive session. Cancellation during write drops stdin and Job.
    stdin.shutdown().await.map_err(|_| "shell-spawn-failed")
}

pub(super) async fn send_script(stdin: &mut ChildStdin, script: &str) -> files::Result<()> {
    let mut payload = STANDARD.encode(script.as_bytes());
    payload.push('\n');
    stdin
        .write_all(payload.as_bytes())
        .await
        .map_err(|_| "shell-spawn-failed")
}

#[cfg(test)]
mod tests;
