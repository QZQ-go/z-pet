use super::*;
use std::sync::atomic::{AtomicU64, Ordering};
use windows_sys::Win32::{
    Foundation::WAIT_OBJECT_0,
    System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
};

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let path = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-windows-shell-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        fs::create_dir(path.join("app")).unwrap();
        Self(path)
    }
    fn task(&self, title: &str) -> TaskGuard {
        begin_task_at(
            &self.0.join("app"),
            "pet-shell",
            "windows-shell",
            "pet-chat",
            title,
        )
        .unwrap()
    }
    fn full_task(&self) -> TaskGuard {
        let task = self.task("执行 Windows 任务");
        task.state.lock().unwrap().permission = "full".into();
        task
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
async fn run(task: &mut TaskGuard, script: &str, timeout: u64) -> Value {
    let (_send, mut cancel) = watch::channel(false);
    match task
        .authorize(
            "bash",
            &json!({"command":script, "timeout":timeout}),
            &mut cancel,
        )
        .await
    {
        Ok(op) => op.execute_async(&mut cancel).await.result,
        Err(error) => error,
    }
}
async fn pending(state: &Shared) -> Approval {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            if let Some(approval) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|t| t.approval.clone())
            {
                return approval;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap()
}
fn ps_quote(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', "''"))
}

#[tokio::test]
async fn windows_shell_approval_is_reused_and_renames_chinese_space_filename() {
    let f = Fixture::new();
    let mut task = f.task("重命名文件");
    let source = f.0.join("原始 文档.txt");
    let target = f.0.join("已整理 文档.txt");
    fs::write(&source, "中文原文").unwrap();
    let state = task.state.clone();
    let script = format!(
        "Rename-Item -LiteralPath {} -NewName '已整理 文档.txt'; [Console]::Write('完成 中文')",
        ps_quote(&source)
    );
    let running = tokio::spawn(async move {
        let result = run(&mut task, &script, 15).await;
        (task, result)
    });
    let approval = pending(&state).await;
    assert_eq!(approval.operation, "execute");
    assert!(approval.command.as_ref().unwrap().contains("原始 文档"));
    resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (mut task, result) = running.await.unwrap();
    assert_eq!(result["code"], "executed", "{result}");
    assert_eq!(result["content"], "完成 中文");
    assert_eq!(fs::read_to_string(target).unwrap(), "中文原文");
    assert!(!source.exists());
    let next = run(&mut task, "[Console]::Error.Write('错误 中文'); exit 7", 15).await;
    assert_eq!(next["code"], "command-failed", "{next}");
    assert_eq!(next["exitCode"], 7);
    assert!(next["content"].as_str().unwrap().contains("错误 中文"));
    let native = run(&mut task, "& $env:ComSpec /d /c 'exit 7'", 15).await;
    assert_eq!(native["exitCode"], 7, "{native}");
}

#[tokio::test]
async fn windows_shell_rejects_readonly_and_every_denial_kind() {
    let f = Fixture::new();
    let mut task = f.task("只读检查资料");
    task.state.lock().unwrap().permission = "full".into();
    assert_eq!(
        run(&mut task, "[Console]::Write('blocked')", 15).await["code"],
        "user-read-only"
    );
    task.finish("completed");
    for kind in ["resource", "terminal", "search"] {
        let mut task =
            begin_task_at(&f.0.join("app"), "pet-shell", kind, "pet-chat", "运行任务").unwrap();
        let state = task.state.clone();
        {
            let mut state = state.lock().unwrap();
            let active = state.active.get_mut(kind).unwrap();
            match kind {
                "terminal" => active.shell_denied = true,
                "search" => active.search_denied = true,
                _ => active.denials.push(Scope {
                    path: f.0.clone(),
                    identity: files::inspect(&f.0).unwrap(),
                    operation: "read".into(),
                }),
            }
        }
        assert_eq!(
            run(&mut task, "[Console]::Write('blocked')", 15).await["code"],
            "permission-denied"
        );
        task.finish("completed");
    }
}

#[tokio::test]
async fn windows_shell_has_utf8_pipes_long_multiline_commands_and_clean_environment() {
    let f = Fixture::new();
    let mut task = f.full_task();
    const CANARY: &str = "ZPET_SHELL_TEST_PROVIDER_TOKEN";
    // A unique canary avoids touching env names used by other tests/worker launches.
    struct EnvGuard;
    impl Drop for EnvGuard {
        fn drop(&mut self) {
            std::env::remove_var(CANARY);
        }
    }
    std::env::set_var(CANARY, "must-not-inherit");
    let _guard = EnvGuard;
    let script = format!("#{}\n[Console]::Write('多行 中文'); [Console]::Write([bool]$env:SystemRoot); [Console]::Write([bool]$env:USERPROFILE); [Console]::Write([bool]$env:PATH); if ($env:{CANARY} -or $env:NODE_OPTIONS -or $env:OPENAI_API_KEY -or $env:ANTHROPIC_API_KEY) {{ exit 9 }}", "long command ".repeat(2200));
    let result = run(&mut task, &script, 15).await;
    assert_eq!(result["code"], "executed", "{result}");
    assert_eq!(result["content"], "多行 中文TrueTrueTrue");
    let result = run(&mut task, "[Console]::Write('x' * 5000000)", 15).await;
    assert_eq!(result["code"], "executed", "{result}");
    assert_eq!(result["truncated"], true);
    assert!(serde_json::to_vec(&result).unwrap().len() < 64 * 1024);
    let saved = fs::read(result["outputPath"].as_str().unwrap()).unwrap();
    assert_eq!(saved.len(), CAPTURE_BYTES);
}

fn descendants_script(wait: bool) -> String {
    // -NoNewWindow uses CreateProcess and inherits redirected handles. Successful
    // parent exit must close the job before waiting on those inherited pipes.
    format!(
        r#"$child = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -ArgumentList '-NoProfile -NonInteractive -Command "Start-Sleep -Seconds 60"' -NoNewWindow -PassThru
[IO.File]::WriteAllText((Join-Path $pwd 'child.pid'), [string]$child.Id)
[IO.File]::WriteAllText((Join-Path $pwd 'parent.pid'), [string]$PID)
{}"#,
        if wait {
            "Start-Sleep -Seconds 60"
        } else {
            "[Console]::Write($child.Id)"
        }
    )
}
async fn process_handle(path: &Path) -> OwnedHandle {
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            if let Some(pid) = fs::read_to_string(path)
                .ok()
                .and_then(|s| s.parse::<u32>().ok())
            {
                let raw = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
                assert!(!raw.is_null(), "process must be alive before cancellation");
                return unsafe { OwnedHandle::from_raw_handle(raw) };
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap()
}
async fn assert_exited(handle: &OwnedHandle) {
    tokio::time::timeout(Duration::from_secs(3), async {
        while unsafe { WaitForSingleObject(handle.as_raw_handle(), 0) } != WAIT_OBJECT_0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("Job Object must reclaim process");
}

#[tokio::test]
async fn windows_shell_cancellation_abort_and_policy_change_reclaim_descendants() {
    for ending in ["cancel", "abort", "policy"] {
        let f = Fixture::new();
        let mut task = f.full_task();
        let (send, mut cancel) = watch::channel(false);
        let op = task
            .authorize(
                "bash",
                &json!({"command":descendants_script(true), "timeout":30}),
                &mut cancel,
            )
            .await
            .unwrap();
        let running = tokio::spawn(async move { op.execute_async(&mut cancel).await });
        let child = process_handle(&task.workspace_path().join("child.pid")).await;
        let parent = process_handle(&task.workspace_path().join("parent.pid")).await;
        assert!(
            task.state.try_lock().is_ok(),
            "running shell must not hold suite lock"
        );
        match ending {
            "abort" => running.abort(),
            "policy" => {
                task.state
                    .lock()
                    .unwrap()
                    .active
                    .get_mut("windows-shell")
                    .unwrap()
                    .search_denied = true;
            }
            _ => {
                send.send_replace(true);
            }
        }
        let result = tokio::time::timeout(Duration::from_secs(5), running)
            .await
            .unwrap();
        if ending == "abort" {
            match result {
                Ok(outcome) => panic!("expected cancellation, got {}", outcome.result),
                Err(error) => assert!(error.is_cancelled()),
            }
        } else {
            assert_eq!(
                result.unwrap().result["code"],
                if ending == "cancel" {
                    "cancelled"
                } else {
                    "permission-changed"
                }
            );
        }
        assert_exited(&child).await;
        assert_exited(&parent).await;
    }
}

#[tokio::test]
async fn windows_shell_timeout_and_success_reclaim_background_descendants() {
    for wait in [true, false] {
        let f = Fixture::new();
        let mut task = f.full_task();
        let result = tokio::time::timeout(
            Duration::from_secs(10),
            run(&mut task, &descendants_script(wait), 3),
        )
        .await
        .unwrap();
        assert_eq!(
            result["code"],
            if wait { "command-timeout" } else { "executed" },
            "{result}"
        );
        let child: u32 = fs::read_to_string(task.workspace_path().join("child.pid"))
            .unwrap()
            .parse()
            .unwrap();
        let raw = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, child) };
        if !raw.is_null() {
            assert_exited(&unsafe { OwnedHandle::from_raw_handle(raw) }).await;
        }
    }
}

#[tokio::test]
async fn windows_shell_does_not_execute_user_command_before_job_assignment() {
    let f = Fixture::new();
    let mut task = f.full_task();
    let (_send, mut cancel) = watch::channel(false);
    let op = task
        .authorize(
            "bash",
            &json!({"command":"[IO.File]::WriteAllText((Join-Path $pwd 'ran.txt'), 'ran')"}),
            &mut cancel,
        )
        .await
        .unwrap();
    let PreparedOperation::File(op) = op else {
        panic!("bash should prepare a file operation");
    };
    let context = op.prepare(&|| false).unwrap();
    let (mut child, job) = spawn(&op.parsed, &context).unwrap();
    tokio::time::sleep(Duration::from_millis(750)).await;
    assert!(!task.workspace_path().join("ran.txt").exists());
    assert!(
        child.try_wait().unwrap().is_none(),
        "fixed bootstrap should await stdin gate"
    );
    drop(job);
    tokio::time::timeout(Duration::from_secs(3), child.wait())
        .await
        .unwrap()
        .unwrap();
    assert!(!task.workspace_path().join("ran.txt").exists());
}
