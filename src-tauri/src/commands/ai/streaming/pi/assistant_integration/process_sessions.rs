use super::{daily_tools::send_model_response, *};
use crate::commands::ai::loopback_tests::{message, serve_requests_with_body};

#[tokio::test]
#[ignore = "acceptance: build bundled Pi runtime first; the model runs on a loopback fixture"]
async fn bundled_worker_foreground_process_round_trip() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let root = tempfile::tempdir().unwrap();
    let app = root.path().canonicalize().unwrap();
    let command = if cfg!(windows) {
        "$value = [Console]::In.ReadToEnd(); [IO.File]::WriteAllText((Join-Path (Get-Location) 'foreground.txt'), $value, (New-Object System.Text.UTF8Encoding($false))); [Console]::WriteLine('received:' + $value); exit 0"
    } else {
        "cat > foreground.txt && printf 'received:' && cat foreground.txt"
    };
    let results = Arc::new(Mutex::new(Vec::<Value>::new()));
    let captures = results.clone();
    let provider = serve_requests_with_body(4, move |turn, request, socket| {
        let declarations = request["tools"].as_array().unwrap();
        assert!(declarations
            .iter()
            .any(|tool| tool["function"]["name"] == "exec_start"));
        assert!(declarations
            .iter()
            .any(|tool| tool["function"]["name"] == "write_stdin"));
        let receipts: Vec<_> = request["messages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["role"] == "tool")
            .map(|item| serde_json::from_str::<Value>(item["content"].as_str().unwrap()).unwrap())
            .collect();
        let call = match turn {
            0 => Some(("exec_start", json!({"command": command, "timeout": 15}))),
            1 => {
                assert_eq!(receipts[0]["status"], "running");
                assert_eq!(receipts[0]["stdinOpen"], true);
                Some((
                    "write_stdin",
                    json!({"sessionId":receipts[0]["sessionId"], "input":"验收文本\n", "closeStdin":true,"waitMs":5000}),
                ))
            }
            2 => Some((
                "write_stdin",
                json!({"sessionId":receipts[0]["sessionId"],"waitMs":5000}),
            )),
            _ => {
                assert_eq!(receipts[2]["status"], "exited");
                assert_eq!(receipts[2]["exitCode"], 0);
                let content = receipts[1..]
                    .iter()
                    .map(|receipt| receipt["content"].as_str().unwrap())
                    .collect::<String>();
                assert!(content.contains("received:验收文本"), "{receipts:?}");
                *captures.lock().unwrap() = receipts;
                None
            }
        };
        send_model_response(socket, turn, call);
    });
    let mut guard = assistant::begin_task_at(
        &app,
        "process-pet",
        "process-task",
        "pet-chat",
        "用命令接收输入并生成文件",
    )
    .unwrap();
    let deliverable = guard.workspace_path().join("foreground.txt");
    let (_cancel, mut stop) = watch::channel(false);
    let (event_tx, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON")
        };
        event_tx.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let done = AtomicBool::new(false);
    let run = async {
        let result = stream_request_with_preset(
            &mut stop,
            &channel,
            "process-task",
            "fixture-model",
            "fixture-key".into(),
            vec![message("用交互命令接收一行输入并保存，确认退出状态。")],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-chat", true, false, false, false),
            Some(&provider.url),
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        )
        .await;
        done.store(true, Ordering::SeqCst);
        result
    };
    let approvals = async {
        let mut approvals = Vec::new();
        while !done.load(Ordering::SeqCst) {
            let snapshot =
                serde_json::to_value(assistant::test_snapshot(&app, "process-pet")).unwrap();
            let approval = &snapshot["tasks"][0]["approval"];
            if approval.is_object() && approvals.last() != Some(approval) {
                assert_eq!(approval["operation"], "execute");
                assert_eq!(approval["command"], command);
                assert!(!deliverable.exists());
                approvals.push(approval.clone());
                assert!(assistant::test_resolve_pending(&app, "process-pet", true));
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        approvals
    };
    let (result, approvals) = tokio::time::timeout(Duration::from_secs(45), async {
        tokio::join!(run, approvals)
    })
    .await
    .unwrap();
    result.unwrap();
    guard.finish("completed");
    assert_eq!(approvals.len(), 1);
    assert_eq!(fs::read_to_string(deliverable).unwrap(), "验收文本\n");
    assert_eq!(results.lock().unwrap().len(), 3);
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "process-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 3);
    assert_eq!(operations[0]["tool"], "exec_start");
    assert_eq!(operations[0]["code"], "executed");
    assert_eq!(operations[0]["exitCode"], 0);
    assert_eq!(operations[2]["tool"], "write_stdin");
    assert_eq!(operations[2]["exitCode"], 0);
    assert!(!snapshot.to_string().contains("验收文本"));
    let events: Vec<_> = std::iter::from_fn(|| events.try_recv().ok()).collect();
    assert_eq!(
        events
            .iter()
            .filter(|event| event["type"] == "chat-execution-started")
            .count(),
        3
    );
    assert_eq!(events.last().unwrap()["type"], "completed");
}
