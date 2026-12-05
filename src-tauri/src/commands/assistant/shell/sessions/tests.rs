use super::*;

#[cfg(target_os = "macos")]
const INTERACTIVE: &str = "printf 'ready\\n'; IFS= read -r line || exit 8; printf 'received:%s\\n' \"$line\"; cat; exit 7";
#[cfg(windows)]
const INTERACTIVE: &str = "[Console]::WriteLine('ready'); $line = [Console]::ReadLine(); [Console]::WriteLine('received:' + $line); [Console]::Write([Console]::In.ReadToEnd()); exit 7";
#[cfg(target_os = "macos")]
const SLEEP: &str = "sleep 30";
#[cfg(windows)]
const SLEEP: &str = "Start-Sleep -Seconds 30";

fn fixture() -> (tempfile::TempDir, TaskGuard) {
    let root = tempfile::tempdir().unwrap();
    let task = begin_task_at(
        &root.path().canonicalize().unwrap(),
        "test-pet",
        "session-1",
        "pet-chat",
        "run a command",
    )
    .unwrap();

    (root, task)
}

async fn call(
    task: &mut TaskGuard,
    name: &str,
    args: Value,
    cancel: &mut watch::Receiver<bool>,
) -> Value {
    match task.authorize(name, &args, cancel).await {
        Ok(prepared) => prepared.execute_async(cancel).await.result,
        Err(result) => result,
    }
}

#[tokio::test]
async fn foreground_pipes_deliver_unicode_and_exit_status_across_tool_calls() {
    let (root, mut task) = fixture();
    let (_stop, mut cancel) = watch::channel(false);
    let initial = call(
        &mut task,
        "exec_start",
        json!({"command": INTERACTIVE}),
        &mut cancel,
    )
    .await;
    assert!(valid_process_result(&initial), "{initial}");
    assert_eq!(initial["status"], "running");
    assert_eq!(initial["stdinOpen"], true);
    let session = &initial["sessionId"];
    let mut other = begin_task_at(
        root.path(),
        "other-pet",
        "other-task",
        "pet-chat",
        "run another command",
    )
    .unwrap();
    assert_eq!(
        call(
            &mut other,
            "write_stdin",
            json!({"sessionId": session, "input": "cross-task"}),
            &mut cancel,
        )
        .await["code"],
        "process-session-not-found"
    );
    assert_eq!(
        call(
            &mut task,
            "exec_start",
            json!({"command": INTERACTIVE}),
            &mut cancel
        )
        .await["code"],
        "process-session-busy"
    );
    let ready = call(
        &mut task,
        "write_stdin",
        json!({"sessionId": session, "waitMs": 5000}),
        &mut cancel,
    )
    .await;
    assert!(
        ready["content"].as_str().unwrap().contains("ready"),
        "{ready}"
    );
    let sent = call(
        &mut task,
        "write_stdin",
        json!({"sessionId": session, "input": "中文\n尾部", "closeStdin": true, "waitMs": 5000}),
        &mut cancel,
    )
    .await;
    assert_eq!(sent["stdinOpen"], false, "{sent}");
    let mut output = sent["content"].as_str().unwrap().to_owned();
    let mut terminal = sent;
    for _ in 0..5 {
        if terminal["status"] != "running" {
            break;
        }
        terminal = call(
            &mut task,
            "write_stdin",
            json!({"sessionId": session, "waitMs": 5000}),
            &mut cancel,
        )
        .await;
        output.push_str(terminal["content"].as_str().unwrap());
    }
    assert_eq!(terminal["status"], "exited", "{terminal}");
    assert_eq!(terminal["exitCode"], 7);
    assert_eq!(terminal["ok"], false);
    assert!(valid_process_result(&terminal));
    assert!(
        output.contains("received:中文") && output.contains("尾部"),
        "{output}"
    );
    let state = task.state.lock().unwrap();
    let start = &state.tasks[0].operations[0];
    assert_eq!(start.code, "command-failed");
    assert_eq!(start.exit_code, Some(7));
    assert!(state.tasks[0]
        .operations
        .iter()
        .filter(|row| row.tool == "write_stdin")
        .all(|row| row.command.is_none()));
}

#[tokio::test]
async fn foreground_timeout_terminate_and_task_shutdown_persist_real_terminal_state() {
    for mode in ["timed-out", "terminated", "cancelled", "task-stop", "drop"] {
        let (_root, mut task) = fixture();
        let (stop, mut cancel) = watch::channel(false);
        let initial = call(
            &mut task,
            "exec_start",
            json!({"command": SLEEP, "timeout": if mode == "timed-out" { 1 } else { 30 }}),
            &mut cancel,
        )
        .await;
        assert_eq!(initial["status"], "running", "{initial}");
        let state = task.state.clone();
        if mode == "drop" {
            let wait = task.process_sessions.clone();
            drop(task);
            tokio::time::timeout(Duration::from_secs(5), wait.close_and_wait())
                .await
                .unwrap();
        } else {
            match mode {
                "terminated" | "timed-out" => {
                    let result = call(&mut task, "write_stdin", json!({"sessionId":initial["sessionId"],"terminate":mode == "terminated","waitMs":5000}), &mut cancel).await;
                    assert_eq!(result["status"], mode, "{result}");
                }
                "task-stop" => {
                    state
                        .lock()
                        .unwrap()
                        .active
                        .get_mut(&task.id)
                        .unwrap()
                        .cancelled = true;
                    loop {
                        let code = state.lock().unwrap().tasks[0].operations[0].code.clone();
                        if code == "cancelled" {
                            break;
                        }
                        assert_eq!(code, "started");
                        tokio::time::timeout(Duration::from_secs(5), async {
                            while state.lock().unwrap().tasks[0].operations[0].code == "started" {
                                tokio::time::sleep(Duration::from_millis(10)).await;
                            }
                        })
                        .await
                        .unwrap();
                    }
                }
                _ => {
                    stop.send_replace(true);
                    tokio::time::timeout(
                        Duration::from_secs(5),
                        task.process_sessions.close_and_wait(),
                    )
                    .await
                    .unwrap();
                }
            }
        }
        let state = state.lock().unwrap();
        let status = state.tasks[0].operations[0]
            .summary
            .as_ref()
            .unwrap()
            .status
            .as_deref();
        assert_eq!(
            status,
            Some(if matches!(mode, "drop" | "task-stop") {
                "cancelled"
            } else {
                mode
            })
        );
    }
}

#[tokio::test]
async fn foreground_captures_bounded_output_and_reuses_the_slot_after_exit() {
    let (_root, mut task) = fixture();
    let (_stop, mut cancel) = watch::channel(false);
    let output_command = if cfg!(windows) {
        "[Console]::Write('x' * 100000); exit 0"
    } else {
        "head -c 100000 /dev/zero | tr '\\0' x"
    };
    let initial = call(
        &mut task,
        "exec_start",
        json!({"command":output_command}),
        &mut cancel,
    )
    .await;
    assert_eq!(initial["status"], "running", "{initial}");
    let first = {
        let registry = task.process_sessions.0.lock().unwrap();
        registry.session.as_ref().unwrap().clone()
    };
    let mut changes = first.changes.subscribe();
    tokio::time::timeout(Duration::from_secs(5), async {
        while first.snapshot.lock().unwrap().terminal.is_none() {
            changes.changed().await.unwrap();
        }
    })
    .await
    .unwrap();
    let result = call(
        &mut task,
        "write_stdin",
        json!({"sessionId":initial["sessionId"]}),
        &mut cancel,
    )
    .await;
    assert_eq!(result["status"], "exited", "{result}");
    assert_eq!(result["exitCode"], 0);
    assert_eq!(result["truncated"], true);
    assert_eq!(result["content"].as_str().unwrap().len(), STREAM_BYTES);
    let fresh = call(
        &mut task,
        "exec_start",
        json!({"command":SLEEP}),
        &mut cancel,
    )
    .await;
    assert_eq!(fresh["status"], "running", "{fresh}");
    assert_ne!(initial["sessionId"], fresh["sessionId"]);
    task.process_sessions.close_and_wait().await;
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn dropping_the_task_reclaims_a_child_that_retains_the_pipes() {
    let (root, mut task) = fixture();
    let (_stop, mut cancel) = watch::channel(false);
    let source = "sleep 30 & child=$!; printf '%s\\n' \"$child\"; wait";
    let initial = call(
        &mut task,
        "exec_start",
        json!({"command":source}),
        &mut cancel,
    )
    .await;
    assert_eq!(initial["status"], "running", "{initial}");
    let ready = call(
        &mut task,
        "write_stdin",
        json!({"sessionId":initial["sessionId"],"waitMs":5000}),
        &mut cancel,
    )
    .await;
    let pid = ready["content"]
        .as_str()
        .unwrap()
        .trim()
        .parse::<i32>()
        .unwrap();
    assert_eq!(unsafe { libc::kill(pid, 0) }, 0);
    let wait = task.process_sessions.clone();
    drop(task);
    wait.close_and_wait().await;
    tokio::time::timeout(Duration::from_secs(5), async {
        while unsafe { libc::kill(pid, 0) } == 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("child must be reaped");
    drop(root);
}
