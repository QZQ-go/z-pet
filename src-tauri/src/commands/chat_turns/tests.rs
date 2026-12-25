mod companion;

use super::*;
use crate::commands::{
    ai, assistant,
    chat_database::{
        self,
        hosted::{create_hosted_conversation_for_test, HostedAttachmentRecord},
    },
};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Barrier,
    },
};

/// A host under a real directory: macOS temp directories sit behind a
/// symlink, which the read-only history view refuses.
fn host() -> (tempfile::TempDir, PathBuf, Arc<TurnHost>) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let host = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    (dir, root, Arc::new(host))
}

/// ZP-2026-0195.7: the hosted path has no opt-in switch left to flip. A build
/// that ships the Pi session runtime serves chat this way, and the host is up
/// before any window command can run.
#[test]
fn hosted_chat_has_no_opt_in_switch_and_opens_at_startup() {
    for source in [
        include_str!("ipc.rs"),
        include_str!("fork.rs"),
        include_str!("../chat_turns.rs"),
        include_str!("../ai.rs"),
        include_str!("../../lib.rs"),
    ] {
        assert!(
            !source.contains("\"ZPET_HOSTED_CHAT\""),
            "the hosted chat opt-in switch is retired"
        );
    }
    let setup = include_str!("../../lib.rs");
    assert!(setup.contains("chat_turns::startup(app);"));
    assert_eq!(ai::pi_supported_platform(), cfg!(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64")
    )));
}

fn submission(suite: &str, conversation: &str, id: &str) -> TurnSubmission {
    TurnSubmission {
        suite_id: suite.into(),
        conversation_id: conversation.into(),
        submission_id: id.into(),
        message: Some(format!("Message {id}")),
        retry_attempt_id: None,
        edits_message_id: None,
        has_attachments: false,
        attachment_records: Vec::new(),
        first_model_selection: None,
        companion: None,
    }
}

fn saying(suite: &str, conversation: &str, id: &str, body: &str) -> TurnSubmission {
    TurnSubmission {
        message: Some(body.into()),
        ..submission(suite, conversation, id)
    }
}

fn accept(host: &TurnHost, input: &TurnSubmission) -> (TurnTarget, watch::Receiver<bool>) {
    let (TurnAdmission::Accepted(turn), Some(cancel)) = host.admit(input, || Ok(())).unwrap()
    else {
        panic!("submission was not accepted");
    };
    (turn.target, cancel)
}

fn state(host: &TurnHost, target: &TurnTarget) -> TurnState {
    host.lock()
        .unwrap()
        .store
        .get(target)
        .unwrap()
        .unwrap()
        .state
}

#[test]
fn live_snapshots_version_body_and_work_and_keep_new_attempt_last() {
    let (_directory, _root, host) = host();
    let input = submission("pet", "a", "first");
    let (TurnAdmission::Accepted(first), _) = host
        .admit_from(&input, "pet-quick-input", || Ok(()))
        .unwrap()
    else {
        panic!("submission was not accepted");
    };
    host.start(&first.target).unwrap();
    let snapshot = |label| {
        serde_json::to_value(host.lock().unwrap().snapshot("pet", None, label).unwrap()).unwrap()
    };
    let before = snapshot("pet-chat");
    host.observe(&first.target, "片段".into());
    assert_eq!(snapshot("pet-chat"), before);
    {
        let mut locked = host.lock().unwrap();
        locked.publish(&first.target, None);
        locked.activity(&first.target, ai::HostedActivity::WorkStarted);
        locked.activity(&first.target, ai::HostedActivity::WorkStarted);
    }
    let after = snapshot("pet-chat");
    assert_eq!(
        after["version"].as_u64(),
        before["version"].as_u64().map(|version| version + 2)
    );
    assert_eq!(after["turns"][0]["worked"], true);
    assert_eq!(after["turns"][0]["liveReply"], "片段");
    let desktop = snapshot("main");
    assert_eq!(desktop["turns"][0]["origin"], "pet-quick-input");
    assert!(desktop["turns"][0]["liveReply"].is_null());
    assert_eq!(desktop["turns"][0]["message"], "");

    host.complete(&first.target, Err("failure-before-durable-body".into()))
        .unwrap();
    let (second, _) = accept(&host, &submission("pet", "a", "second"));
    let after = snapshot("pet-chat");
    assert!(after["turns"][0]["completedVersion"].is_number());
    assert_eq!(after["turns"][0]["projectionPending"], true);
    assert!(after["turns"][0]["reply"].is_null());
    assert_eq!(after["turns"][1]["target"]["attemptId"], second.attempt_id);
    assert_eq!(after["turns"][1]["state"], "accepted");
}

#[test]
fn simultaneous_different_messages_and_lost_receipt_dispatch_only_once() {
    let (_dir, _root, host) = host();
    let gate = Barrier::new(2);
    let (left, right) = std::thread::scope(|scope| {
        let submit = |id| {
            gate.wait();
            host.admit(&submission("pet", "a", id), || Ok(())).unwrap()
        };
        let left = scope.spawn(move || submit("one"));
        let right = scope.spawn(move || submit("two"));
        (left.join().unwrap(), right.join().unwrap())
    });
    let accepted = match (left, right) {
        ((TurnAdmission::Accepted(accepted), Some(_)), (TurnAdmission::Busy(busy), None))
        | ((TurnAdmission::Busy(busy), None), (TurnAdmission::Accepted(accepted), Some(_))) => {
            assert_eq!(accepted.target, busy.target);
            accepted
        }
        results => panic!("unexpected admission results: {results:?}"),
    };
    let replay = host
        .admit(&submission("pet", "a", &accepted.submission_id), || {
            panic!("replay must not submit or invoke tool policy again")
        })
        .unwrap();
    assert!(
        matches!(replay, (TurnAdmission::Replay(turn), None) if turn.target == accepted.target)
    );
    assert_eq!(
        host.lock()
            .unwrap()
            .store
            .conversation("pet", "a")
            .unwrap()
            .len(),
        1
    );
    assert_eq!(host.lock().unwrap().live.len(), 1);
}

#[tokio::test]
async fn detached_observer_and_stop_race_preserve_each_turn() {
    let (_dir, _root, host) = host();
    let (first, mut cancel_first) = accept(&host, &submission("pet", "a", "first"));
    let (second, cancel_second) = accept(&host, &submission("pet", "b", "second"));
    assert!(host.start(&first).unwrap());
    assert!(host.start(&second).unwrap());
    host.lock()
        .unwrap()
        .store
        .set_task(&first, "task-a")
        .unwrap();
    host.lock()
        .unwrap()
        .store
        .set_task(&second, "task-b")
        .unwrap();

    // Exercise the existing window-destruction hook against both ownership models.
    let origin = "hosted-turn-destroyed-window-fixture";
    let legacy =
        crate::commands::ai::register_test_stream_for_suite(origin, "legacy", "fixture").unwrap();
    crate::commands::ai::cancel_streams_for_window(origin);
    assert!(*legacy.receiver.borrow());
    assert_eq!(state(&host, &first), TurnState::Running);
    assert!(!*cancel_first.borrow());

    host.request_stop(&first, StopReason::User).unwrap();
    cancel_first.changed().await.unwrap();
    assert_eq!(state(&host, &first), TurnState::Stopping);
    assert!(!*cancel_second.borrow());
    assert_eq!(state(&host, &second), TurnState::Running);

    assert!(matches!(
        host.begin_finishing(&first).unwrap(),
        Some(StopReason::User)
    ));
    host.complete(&first, Ok(())).unwrap();
    assert_eq!(state(&host, &first), TurnState::Cancelled);
    assert_eq!(state(&host, &second), TurnState::Running);

    assert!(host.begin_finishing(&second).unwrap().is_none());
    host.request_stop(&second, StopReason::User).unwrap();
    assert!(!*cancel_second.borrow());
    host.complete(&second, Ok(())).unwrap();
    assert_eq!(state(&host, &second), TurnState::Succeeded);
    let locked = host.lock().unwrap();
    assert!(locked.live.is_empty());
    assert_eq!(
        locked
            .store
            .get(&first)
            .unwrap()
            .unwrap()
            .task_id
            .as_deref(),
        Some("task-a")
    );
    assert_eq!(
        locked
            .store
            .get(&second)
            .unwrap()
            .unwrap()
            .task_id
            .as_deref(),
        Some("task-b")
    );
}

#[tokio::test]
async fn handoff_timeout_keeps_old_suite_active_and_retryable() {
    let (_dir, _root, host) = host();
    let (first, mut cancel_first) = accept(&host, &submission("old", "a", "first"));
    let (second, mut cancel_second) = accept(&host, &submission("old", "b", "second"));
    assert!(host.start(&first).unwrap());
    host.lock()
        .unwrap()
        .store
        .set_task(&first, "task-a")
        .unwrap();

    let result = host.drain_suite("old", Duration::from_millis(5)).await;
    assert_eq!(result.unwrap_err(), "turn-stop-timeout");
    cancel_first.changed().await.unwrap();
    cancel_second.changed().await.unwrap();
    let active = host.lock().unwrap().store.active(Some("old")).unwrap();
    assert_eq!(active.len(), 2);
    assert!(active
        .iter()
        .all(|turn| turn.state == TurnState::StopFailed));
    assert!(!host.lock().unwrap().store.delete("old", "a").unwrap());
    assert!(host
        .lock()
        .unwrap()
        .store
        .active(Some("new"))
        .unwrap()
        .is_empty());

    host.complete(&second, Err("cancelled-before-dispatch".into()))
        .unwrap();
    let (result, ()) = tokio::join!(host.drain_suite("old", Duration::from_secs(1)), async {
        tokio::task::yield_now().await;
        host.complete(&first, Err("worker-aborted".into())).unwrap();
    },);
    result.unwrap();
    assert!(host
        .lock()
        .unwrap()
        .store
        .active(Some("old"))
        .unwrap()
        .is_empty());
    let first = host.lock().unwrap().store.get(&first).unwrap().unwrap();
    assert_eq!(first.state, TurnState::Interrupted);
    assert_eq!(first.detail.as_deref(), Some("suite-switch"));
    assert_eq!(first.task_id.as_deref(), Some("task-a"));
    assert_eq!(state(&host, &second), TurnState::Interrupted);
}

#[test]
fn invalid_admission_and_start_failure_do_not_hold_the_session() {
    let (_dir, _root, host) = host();
    let input = submission("pet", "a", "first");
    assert!(host.admit(&input, || Err("invalid-input".into())).is_err());
    assert!(host
        .lock()
        .unwrap()
        .store
        .conversation("pet", "a")
        .unwrap()
        .is_empty());
    let (first, _) = accept(&host, &input);
    assert!(host.start(&first).unwrap());
    host.complete(&first, Err("pi-spawn-failed".into()))
        .unwrap();
    assert_eq!(state(&host, &first), TurnState::Failed);
    let (next, _) = accept(&host, &submission("pet", "a", "next"));
    assert_ne!(first, next);
}

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn hosted_pi_keeps_its_session_binding_across_window_cleanup_and_turns() {
    use crate::commands::ai::{
        loopback_tests::{serve_requests, sse_headers},
        responses_stream, run_hosted_pi, HostedPiRoute, HostedPiTurnContext,
    };
    use std::io::Write;

    let (_dir, _root, host) = host();
    let (release, gated) = std::sync::mpsc::channel();
    let server = serve_requests(2, move |index, socket| {
        sse_headers(socket);
        let response = responses_stream("from bundled Pi", true);
        let complete = response.rfind("data: ").unwrap();
        socket.write_all(response[..complete].as_bytes()).unwrap();
        if index == 0 {
            gated.recv_timeout(Duration::from_secs(30)).unwrap();
        }
        socket.write_all(response[complete..].as_bytes()).unwrap();
    });
    let route: HostedPiRoute = serde_json::from_value(serde_json::json!({
        "providerId": "openai-compatible",
        "modelId": "fixture-model",
        "apiFormat": "openai-responses",
        "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    route.validate().unwrap();

    let (first, mut cancel) = accept(&host, &submission("pet", "a", "first"));
    let turn = host.lock().unwrap().store.get(&first).unwrap().unwrap();
    assert!(host.start(&first).unwrap());
    let (send_delta, mut deltas) = tokio::sync::mpsc::unbounded_channel();
    let observe = |delta| send_delta.send(delta).unwrap();
    let (result, ()) = tokio::time::timeout(Duration::from_secs(30), async {
        tokio::join!(
            run_hosted_pi(
                &route,
                &turn,
                HostedPiTurnContext::default(),
                "pet-quick-input",
                &mut cancel,
                None,
                &observe,
                None,
            ),
            async {
                assert_eq!(deltas.recv().await.as_deref(), Some("from bundled Pi"));
                // Exercise the same registry cleanup that WindowEvent::Destroyed uses.
                crate::commands::ai::cancel_streams_for_window("pet-quick-input");
                assert_eq!(state(&host, &first), TurnState::Running);
                release.send(()).unwrap();
            }
        )
    })
    .await
    .unwrap();
    result.as_ref().unwrap();
    host.complete(&first, result).unwrap();
    assert_eq!(state(&host, &first), TurnState::Succeeded);

    let (second, mut cancel) = accept(&host, &submission("pet", "a", "second"));
    let second_turn = host.lock().unwrap().store.get(&second).unwrap().unwrap();
    assert!(host.start(&second).unwrap());
    let result = run_hosted_pi(
        &route,
        &second_turn,
        HostedPiTurnContext::default(),
        "pet-chat",
        &mut cancel,
        None,
        &observe,
        None,
    )
    .await;
    result.as_ref().unwrap();
    host.complete(&second, result).unwrap();
    assert_eq!(state(&host, &second), TurnState::Succeeded);
    assert_ne!(first, second);
    assert_eq!(turn.pi_session_id, second_turn.pi_session_id);
    assert_eq!(deltas.try_recv().unwrap(), "from bundled Pi");
    for input in ["Message first", "Message second"] {
        let (headers, body) = server.request.try_recv().unwrap();
        assert!(headers.starts_with("post /v1/responses "));
        assert!(!headers.contains("authorization:"));
        assert_eq!(body["prompt_cache_key"], turn.pi_session_id);
        assert_eq!(body["input"][0]["content"][0]["text"], input);
    }
    assert!(server.request.try_recv().is_err());
    server.finish().await;
}

/// A dispatched hosted attempt records the same chat diagnostics evidence the
/// window path produced: dispatch and worker lifecycle stages, backend pi,
/// captured reply, exactly one terminal, and identity the CLI can address.
#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn hosted_turn_attempt_records_chat_diagnostics_evidence() {
    use crate::commands::ai::{
        chat_diagnostics::{self, ChatTrace, DiagnosticContext},
        loopback_tests::{serve, sse_headers},
        responses_stream, run_hosted_pi, HostedPiRoute, HostedPiTurnContext, HostedSession,
    };
    use serde_json::Value;
    use std::io::Write;

    let (_dir, _root, host) = host();
    let server = serve(move |socket| {
        sse_headers(socket);
        socket
            .write_all(responses_stream("from bundled Pi", true).as_bytes())
            .unwrap();
    });
    let route: HostedPiRoute = serde_json::from_value(serde_json::json!({
        "providerId": "openai-compatible",
        "modelId": "fixture-model",
        "apiFormat": "openai-responses",
        "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    route.validate().unwrap();

    let journal = std::env::temp_dir().join(format!(
        "zpet-hosted-turn-trace-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap()
    ));
    let (first, mut cancel) = accept(&host, &submission("pet", "a", "diagnostics"));
    let turn = host.lock().unwrap().store.get(&first).unwrap().unwrap();
    assert!(host.start(&first).unwrap());
    let trace = ChatTrace::at_root(
        Some(&journal),
        &first.attempt_id,
        DiagnosticContext {
            trace_id: None,
            conversation_id: Some(first.conversation_id.clone()),
            message_id: Some(turn.message_id.clone()),
        },
        Some(&first.suite_id),
        route.identity().0,
        route.identity().1,
    );
    let binding = host
        .session_binding(&turn, &_dir.path().join("workspace"))
        .unwrap();
    let result = tokio::time::timeout(Duration::from_secs(30), async {
        trace
            .scope(async {
                chat_diagnostics::record_hosted_dispatch("pet-chat");
                run_hosted_pi(
                    &route,
                    &turn,
                    HostedPiTurnContext::default(),
                    "pet-chat",
                    &mut cancel,
                    None,
                    &|_| {},
                    Some(HostedSession {
                        binding,
                        commit: &|_: TurnCommit| Ok(()),
                        activity: None,
                        tool_call: None,
                    }),
                )
                .await
            })
            .await
    })
    .await
    .expect("hosted diagnostics turn should finish");
    result.as_ref().unwrap();
    trace.finish_turn("completed", None);
    drop(trace);
    host.complete(&first, result).unwrap();
    assert_eq!(state(&host, &first), TurnState::Succeeded);
    server.finish().await;

    let output = std::process::Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/read-chat-diagnostics.mjs"))
        .args([
            "--dir",
            journal.to_str().unwrap(),
            "--request",
            &first.attempt_id,
            "--details",
            "--json",
        ])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let report: Value = serde_json::from_str(&String::from_utf8(output.stdout).unwrap()).unwrap();
    let request = &report["requests"][0];
    assert_eq!(request["requestId"], first.attempt_id.as_str());
    assert_eq!(request["sessionId"], first.conversation_id.as_str());
    assert_eq!(request["messageId"], turn.message_id.as_str());
    assert_eq!(request["providerId"], "openai-compatible");
    assert_eq!(request["modelId"], "fixture-model");
    assert_eq!(request["outcome"], "completed");
    assert_eq!(request["backend"], "pi");
    assert_eq!(
        request["coverage"]["warnings"],
        serde_json::Value::Array(Vec::new())
    );
    let stages = request["stages"].as_array().unwrap();
    for stage in [
        "request-start",
        "hosted-dispatch",
        "backend-selected",
        "request-assembled",
        "turn-tool-capabilities",
        "worker-started",
        "worker-ready",
        "first-output",
        "completed",
        "response-text",
        "request-end",
    ] {
        assert!(
            stages.iter().any(|value| value == stage),
            "missing stage {stage}: {stages:?}"
        );
    }
    let events = request["events"].as_array().unwrap();
    assert_eq!(events[0]["suiteId"], first.suite_id.as_str());
    assert_eq!(
        events
            .iter()
            .filter(|event| event["stage"] == "request-end")
            .count(),
        1
    );
    assert!(serde_json::to_string(&events)
        .unwrap()
        .contains("provider.request"));
    let reply = events
        .iter()
        .find(|event| event["stage"] == "response-text")
        .unwrap();
    assert_eq!(reply["data"]["text"], "from bundled Pi");
    // The low-sensitivity database rows behind these stages are covered by the
    // serialized chat_diagnostics tests; this journal is private to this run.
    let _ = std::fs::remove_dir_all(&journal);
}

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn hosted_pi_projects_each_turn_and_reads_external_files_directly() {
    use crate::commands::{
        ai::{
            loopback_tests::{serve_requests, sse_headers},
            responses_stream, run_hosted_pi, HostedPiRoute, HostedPiTurnContext,
        },
        assistant,
    };
    use serde_json::json;
    use std::{fs, io::Write};

    const PNG_DATA_URL: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yNH8AAAAASUVORK5CYII=";
    let (directory, _root, host) = host();
    let profile = directory.path().join("profile");
    let note = directory.path().join("note.txt");
    fs::write(&note, "external read content").unwrap();
    let server = serve_requests(3, move |index, socket| {
        sse_headers(socket);
        if index != 0 {
            socket
                .write_all(responses_stream("from bundled Pi", true).as_bytes())
                .unwrap();
            return;
        }
        let arguments = json!({"path": note}).to_string();
        let item = json!({
            "type": "function_call", "id": "fc_read", "call_id": "call_read", "name": "read",
            "arguments": arguments, "status": "completed",
        });
        let mut started_item = item.clone();
        started_item["arguments"] = json!("");
        for event in [
            json!({"type": "response.created", "response": {"id": "resp_tool", "status": "in_progress"}}),
            json!({"type": "response.output_item.added", "output_index": 0, "item": started_item}),
            json!({"type": "response.function_call_arguments.delta", "output_index": 0, "delta": arguments}),
            json!({"type": "response.output_item.done", "output_index": 0, "item": item}),
            json!({"type": "response.completed", "response": {"id": "resp_tool", "status": "completed", "output": [item]}}),
        ] {
            write!(socket, "data: {event}\n\n").unwrap();
        }
    });
    let route: HostedPiRoute = serde_json::from_value(json!({
        "providerId": "openai-compatible",
        "modelId": "fixture-model",
        "apiFormat": "openai-responses",
        "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    route.validate().unwrap();

    let mut full_submission = submission("pet", "a", "full");
    full_submission.has_attachments = true;
    let (full, mut cancel) = accept(&host, &full_submission);
    let turn = host.lock().unwrap().store.get(&full).unwrap().unwrap();
    assert!(host.start(&full).unwrap());
    let mut task = assistant::hosted::begin_task_for_test(
        &profile,
        "pet",
        "a",
        &turn.message_id,
        &full.attempt_id,
        "pet-chat",
        &turn.message,
        cancel.clone(),
    )
    .unwrap();
    let task_id = task.hosted_id().to_owned();
    host.lock()
        .unwrap()
        .store
        .set_task(&full, &task_id)
        .unwrap();
    let full_context: HostedPiTurnContext = serde_json::from_value(json!({
        "systemBlocks": ["FULL_PERSONA_CANARY", "FULL_MEMORY_CANARY", "FULL_SKILL_CANARY"],
        "attachmentText": "FULL_ATTACHMENT_CANARY: zpet-attachment:a/fixture-text-ref",
        "modelRequestOptions": {"modelContextWindow": 65536, "modelMaxOutputTokens": 384},
        "imageAnalysis": {
            "providerId": "openai-compatible",
            "modelId": "fixture-analysis-model",
            "apiFormat": "openai-responses",
            "credentialPolicy": "none",
            "baseUrl": server.url,
        },
    }))
    .unwrap();
    full_context.validate().unwrap();
    let result = tokio::time::timeout(
        Duration::from_secs(30),
        run_hosted_pi(
            &route,
            &turn,
            full_context,
            "pet-chat",
            &mut cancel,
            Some(&mut task),
            &|_| {},
            None,
        ),
    )
    .await
    .expect("hosted file read should finish directly");
    let (_, full_request) = server.request.try_recv().unwrap();
    let snapshot = serde_json::to_value(assistant::test_snapshot(&profile, "pet")).unwrap();
    assert!(snapshot["tasks"][0]["hostRequest"].is_null());
    assert_eq!(snapshot["tasks"][0]["operations"][0]["ok"], true);
    result.as_ref().unwrap();
    task.finish_hosted("completed").await.unwrap();
    host.complete(&full, result).unwrap();
    let (_, full_followup) = server.request.try_recv().unwrap();
    let full_wire = full_request.to_string();
    assert!(full_wire.contains("FULL_PERSONA_CANARY") && full_wire.contains("FULL_MEMORY_CANARY"));
    assert!(full_wire.contains("FULL_SKILL_CANARY"));
    assert!(full_wire.contains("FULL_ATTACHMENT_CANARY"));
    assert!(full_followup.to_string().contains("external read content"));
    assert_eq!(full_request["max_output_tokens"], 384);

    let mut quick_submission = submission("pet", "a", "quick");
    quick_submission.message = Some(String::new());
    quick_submission.has_attachments = true;
    let (quick, mut cancel) = accept(&host, &quick_submission);
    let quick_turn = host.lock().unwrap().store.get(&quick).unwrap().unwrap();
    assert!(host.start(&quick).unwrap());
    let mut task = assistant::hosted::begin_task_for_test(
        &profile,
        "pet",
        "a",
        &quick_turn.message_id,
        &quick.attempt_id,
        "pet-quick-input",
        &quick_turn.message,
        cancel.clone(),
    )
    .unwrap();
    host.lock()
        .unwrap()
        .store
        .set_task(&quick, task.hosted_id())
        .unwrap();
    let quick_context: HostedPiTurnContext = serde_json::from_value(json!({
        "systemBlocks": ["QUICK_PERSONA_CANARY", "QUICK_LORE_CANARY"],
        "modelRequestOptions": {"modelContextWindow": 65536, "modelMaxOutputTokens": 768},
        "modelSupportsImages": true,
        "attachments": [{
            "type": "image", "attachmentId": "fixture-image", "mediaType": "image/png",
            "name": "fixture.png", "sizeBytes": 68, "width": 1, "height": 1, "dataUrl": PNG_DATA_URL,
        }],
    }))
    .unwrap();
    quick_context.validate().unwrap();
    let result = run_hosted_pi(
        &route,
        &quick_turn,
        quick_context,
        "pet-quick-input",
        &mut cancel,
        Some(&mut task),
        &|_| {},
        None,
    )
    .await;
    result.as_ref().unwrap();
    task.finish_hosted("completed").await.unwrap();
    host.complete(&quick, result).unwrap();
    assert_eq!(state(&host, &full), TurnState::Succeeded);
    assert_eq!(state(&host, &quick), TurnState::Succeeded);
    let (_, quick_request) = server.request.try_recv().unwrap();
    let quick_wire = quick_request.to_string();
    assert!(
        quick_wire.contains("QUICK_PERSONA_CANARY") && quick_wire.contains("QUICK_LORE_CANARY")
    );
    assert!(!quick_wire.contains("FULL_PERSONA_CANARY"));
    assert!(!quick_wire.contains("FULL_MEMORY_CANARY"));
    assert!(!quick_wire.contains("FULL_SKILL_CANARY"));
    let user_input = quick_request["input"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["role"] == "user")
        .unwrap();
    let parts = user_input["content"].as_array().unwrap();
    assert_eq!(parts.len(), 1);
    assert_eq!(parts[0]["type"], "input_image");
    assert_eq!(parts[0]["image_url"], PNG_DATA_URL);
    assert_eq!(quick_request["max_output_tokens"], 768);
    for request in [&full_request, &quick_request] {
        assert_eq!(request["prompt_cache_key"], turn.pi_session_id);
        let tools = request["tools"].as_array().unwrap();
        assert!(tools.iter().any(|tool| tool["name"] == "read"));
        assert!(tools.iter().any(|tool| tool["name"] == "web_search"));
        assert!(!tools
            .iter()
            .any(|tool| tool["name"] == "suggest_pet_action"));
    }
    let tool_names = |request: &serde_json::Value| {
        request["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_owned())
            .collect::<std::collections::BTreeSet<_>>()
    };
    let mut full_tools = tool_names(&full_request);
    let mut quick_tools = tool_names(&quick_request);
    assert!(full_tools.remove("analyze_image"));
    assert!(quick_tools.remove("view_image"));
    assert_eq!(full_tools, quick_tools);
    for expected in ["skills_load", "exec_start", "web_fetch"] {
        assert!(full_tools.contains(expected));
    }
    assert!(server.request.try_recv().is_err());
    server.finish().await;
}

// --- Pi history, recovery and the display index (ZP-2026-0195.4) ---

static NEXT_ENTRY: AtomicU64 = AtomicU64::new(0x1000);

/// Admit, show and start a turn the way a running host does.
fn open_turn(host: &TurnHost, input: &TurnSubmission) -> TurnSnapshot {
    let (target, _cancel) = accept(host, input);
    let turn = host.lock().unwrap().store.get(&target).unwrap().unwrap();
    assert!(host.start(&target).unwrap());
    host.project_opening(&turn).unwrap();
    turn
}

// Messages the worker writes for an attempt.
fn user(text: &str) -> Option<Value> {
    Some(json!({"role": "user", "content": text}))
}

fn reply(text: &str) -> Option<Value> {
    Some(json!({
        "role": "assistant",
        "content": [{"type": "text", "text": text}],
        "stopReason": "stop",
    }))
}

fn call(id: &str) -> Option<Value> {
    Some(json!({
        "role": "assistant",
        "content": [{
            "type": "toolCall", "id": id, "name": "write",
            "arguments": {"path": "note.txt", "content": "x"},
        }],
        "stopReason": "toolUse",
    }))
}

fn result(id: &str) -> Option<Value> {
    Some(json!({
        "role": "toolResult",
        "toolCallId": id,
        "content": [{"type": "text", "text": "wrote 1 byte"}],
    }))
}

/// Append entries to the attempt's Pi session file as the worker does, then
/// report them to the host. `None` is the attempt marker. Returns the file.
fn commit_to_session(
    host: &TurnHost,
    root: &Path,
    turn: &TurnSnapshot,
    entries: &[Option<Value>],
) -> String {
    let directory = root.join(super::store::SESSION_DIRECTORY);
    std::fs::create_dir_all(&directory).unwrap();
    let file = format!("2026-12-05T00-00-00-000Z_{}.jsonl", turn.pi_session_id);
    let mut lines = String::new();
    if !directory.join(&file).exists() {
        lines.push_str(&format!(
            "{}\n",
            json!({
                "type": "session", "version": 3, "id": turn.pi_session_id,
                "timestamp": "2026-12-05T00:00:00.000Z", "cwd": "/tmp",
            })
        ));
    }
    let mut parent = turn.pi_branch_from.clone();
    for message in entries {
        let id = format!("{:08x}", NEXT_ENTRY.fetch_add(1, Ordering::Relaxed));
        let mut entry =
            json!({"id": id, "parentId": parent, "timestamp": "2026-12-05T00:00:00.000Z"});
        match message {
            None => {
                entry["type"] = json!("custom");
                entry["customType"] = json!(super::pi_history::ATTEMPT_ENTRY);
                entry["data"] = json!({
                    "attemptId": turn.target.attempt_id,
                    "submissionId": turn.submission_id,
                    "messageId": turn.message_id,
                    "retryOf": null,
                });
            }
            Some(message) => {
                entry["type"] = json!("message");
                entry["message"] = message.clone();
            }
        }
        lines.push_str(&format!("{entry}\n"));
        parent = Some(id);
    }
    let mut file_handle = std::fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(directory.join(&file))
        .unwrap();
    std::io::Write::write_all(&mut file_handle, lines.as_bytes()).unwrap();
    drop(file_handle);

    let history = pi_history::PiHistory::read(&directory, &file)
        .unwrap()
        .unwrap();
    let mut parent = turn.pi_branch_from.clone();
    for entry in history
        .segment(
            &turn.target.attempt_id,
            &turn.submission_id,
            &turn.message_id,
        )
        .unwrap()
    {
        host.record_commit(
            &turn.target,
            &TurnCommit {
                file: file.clone(),
                kind: match &entry.kind {
                    pi_history::EntryKind::Marker(_) => "custom",
                    pi_history::EntryKind::Message(_) => "message",
                    pi_history::EntryKind::Compaction => "compaction",
                    pi_history::EntryKind::Other => "custom",
                }
                .into(),
                id: entry.id.clone(),
                parent_id: parent.clone(),
                role: matches!(&entry.kind, pi_history::EntryKind::Message(_))
                    .then(|| "message".into()),
                custom_type: matches!(&entry.kind, pi_history::EntryKind::Marker(_))
                    .then(|| pi_history::ATTEMPT_ENTRY.to_owned()),
                ..TurnCommit::default()
            },
        )
        .unwrap();
        parent = Some(entry.id.clone());
    }
    file
}

fn row(
    id: &str,
    role: &str,
    content: &str,
    status: Option<&str>,
    reason: Option<&str>,
    code: Option<&str>,
    include: bool,
) -> chat_database::hosted::HostedRowSummary {
    row_with_context_budget(id, role, content, status, reason, code, include, None)
}

fn row_with_context_budget(
    id: &str,
    role: &str,
    content: &str,
    status: Option<&str>,
    reason: Option<&str>,
    code: Option<&str>,
    include: bool,
    context_budget: Option<&str>,
) -> chat_database::hosted::HostedRowSummary {
    chat_database::hosted::HostedRowSummary {
        id: id.into(),
        role: role.into(),
        content: content.into(),
        status: status.map(str::to_owned),
        interruption_reason: reason.map(str::to_owned),
        error_code: code.map(str::to_owned),
        context_budget: context_budget.map(str::to_owned),
        include_in_ai_history: include,
        attachment_refs: Vec::new(),
    }
}

fn rows(root: &Path, conversation: &str) -> Vec<chat_database::hosted::HostedRowSummary> {
    let connection = rusqlite::Connection::open(root.join("chat.sqlite")).unwrap();
    chat_database::hosted::hosted_rows_for_test(&connection, conversation).unwrap()
}

/// The reply row of one attempt, wherever the conversation shows it.
fn reply_row(root: &Path, attempt_id: &str) -> chat_database::hosted::HostedRowSummary {
    rows(root, "a")
        .into_iter()
        .find(|row| row.id == attempt_id)
        .expect("the attempt's reply row")
}

fn attempt(host: &TurnHost, suite: &str, conversation: &str, index: usize) -> TurnSnapshot {
    host.lock()
        .unwrap()
        .store
        .conversation(suite, conversation)
        .unwrap()
        .remove(index)
}

#[test]
fn recovers_the_admitted_first_model_and_keeps_a_later_manual_choice() {
    let (_dir, root, host) = host();
    let chat = root.join("chat.sqlite");
    create_hosted_conversation_for_test(&chat, "a", "pet").unwrap();
    let initial = ChatModelSelection {
        configuration_id: "deepseek-account".into(),
        model_id: "deepseek-flash".into(),
    };
    let competing = ChatModelSelection {
        configuration_id: "glm-account".into(),
        model_id: "glm".into(),
    };
    let first = TurnSubmission {
        first_model_selection: Some(initial.clone()),
        ..submission("pet", "a", "first")
    };
    let later = TurnSubmission {
        first_model_selection: Some(competing.clone()),
        ..submission("pet", "a", "later")
    };
    let (target, _) = accept(&host, &first);
    assert!(matches!(
        host.admit(&later, || Ok(())).unwrap().0,
        TurnAdmission::Busy(turn) if turn.first_model_selection.as_ref() == Some(&initial)
    ));
    let conn = rusqlite::Connection::open(&chat).unwrap();
    let read_selection = || {
        conn.query_row(
            "SELECT selected_configuration_id, selected_model_id FROM chat_sessions WHERE id = 'a'",
            [],
            |row| Ok((row.get::<_, Option<String>>(0)?, row.get::<_, Option<String>>(1)?)),
        ).unwrap()
    };
    assert_eq!(read_selection(), (None, None));
    drop(host);
    // Recover directly after the admission commit, before dispatch or the index write.
    let reopened = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    assert_eq!(read_selection(), (Some(initial.configuration_id), Some(initial.model_id)));
    assert!(reopened.admit(&later, || Ok(())).is_err());

    conn.execute(
        "UPDATE chat_sessions SET selected_configuration_id = ?1, selected_model_id = ?2 WHERE id = 'a'",
        rusqlite::params![competing.configuration_id, competing.model_id],
    ).unwrap();
    reopened.lock().unwrap().store.set_projection_pending(&target, true).unwrap();
    assert_eq!(reopened.repair(Some("pet"), Some("a")).unwrap(), 1);
    assert_eq!(read_selection(), (Some(competing.configuration_id), Some(competing.model_id)));
}

#[test]
fn validates_the_local_selection_and_credential_ref_for_a_wire_model_alias() {
    let route: ai::HostedPiRoute = serde_json::from_value(json!({
        "providerId": "openai",
        "modelId": "upstream-model",
        "selectedModelId": "local-model",
        "credentialRef": "ai-connection:first-account",
    })).unwrap();
    let selection = ChatModelSelection {
        configuration_id: "first-account".into(),
        model_id: "local-model".into(),
    };
    assert!(route.validates_first_selection(&selection));
    assert!(!route.validates_first_selection(&ChatModelSelection {
        configuration_id: "second-account".into(),
        ..selection.clone()
    }));
    assert!(!route.validates_first_selection(&ChatModelSelection {
        model_id: "different-model".into(),
        ..selection
    }));
}

#[test]
fn cold_start_settles_open_attempts_from_what_pi_committed() {
    let (_dir, root, host) = host();
    let chat = root.join("chat.sqlite");
    for conversation in [
        "committed",
        "unconfirmed",
        "resolved",
        "partial",
        "unsent",
        "foreign",
    ] {
        create_hosted_conversation_for_test(&chat, conversation, "pet").unwrap();
    }
    // Pi holds the finished reply; the host exited before recording it.
    let committed = open_turn(&host, &saying("pet", "committed", "one", "First"));
    let file = commit_to_session(
        &host,
        &root,
        &committed,
        &[None, user("First"), reply("Committed reply")],
    );
    // A tool was asked for and the file holds no result for it.
    let unconfirmed = open_turn(&host, &saying("pet", "unconfirmed", "two", "Second"));
    let unconfirmed_file = commit_to_session(
        &host,
        &root,
        &unconfirmed,
        &[None, user("Second"), call("call_w")],
    );
    // The tool ran and its result was committed; the reply never finished.
    let resolved = open_turn(&host, &saying("pet", "resolved", "three", "Third"));
    commit_to_session(
        &host,
        &root,
        &resolved,
        &[None, user("Third"), call("call_r"), result("call_r")],
    );
    // Text reached the display index; no reply finished.
    let partial = open_turn(&host, &saying("pet", "partial", "four", "Fourth"));
    let partial_file = commit_to_session(&host, &root, &partial, &[None, user("Third")]);
    // Pi durably wrote its native checkpoint, then the host exited before the
    // matching session-commit receipt reached hosted-turns.sqlite.
    let partial_path = root.join(super::store::SESSION_DIRECTORY).join(&partial_file);
    let mut entries: Vec<Value> = std::fs::read_to_string(&partial_path)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let parent = entries.last().unwrap()["id"].as_str().unwrap().to_owned();
    let kept = entries
        .iter()
        .find(|entry| entry["message"]["role"] == "user")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    entries.push(json!({
        "id": "cccccccc", "parentId": parent, "type": "compaction",
        "summary": "[Session context summary]", "firstKeptEntryId": kept, "tokensBefore": 9_000,
    }));
    std::fs::write(
        &partial_path,
        entries.iter().map(Value::to_string).collect::<Vec<_>>().join("\n") + "\n",
    )
    .unwrap();
    host.observe(&partial.target, "Half a rep".into());
    assert!(host.flush(&partial.target).unwrap());
    // Admitted and shown, never dispatched.
    let unsent = open_turn(&host, &saying("pet", "unsent", "five", "Fifth"));
    // A finished reply only counts when the marker names this attempt's
    // own submission and message.
    let foreign = open_turn(&host, &saying("pet", "foreign", "six", "Sixth"));
    {
        let directory = root.join(super::store::SESSION_DIRECTORY);
        std::fs::create_dir_all(&directory).unwrap();
        let mut lines = format!(
            "{}\n",
            json!({"type": "session", "version": 3, "id": foreign.pi_session_id,
                   "timestamp": "2026-12-05T00:00:00.000Z", "cwd": "/tmp"})
        );
        for entry in [
            json!({
                "id": "bbbb0001", "parentId": null, "type": "custom",
                "customType": super::pi_history::ATTEMPT_ENTRY,
                "data": {"attemptId": foreign.target.attempt_id, "submissionId": "another",
                         "messageId": foreign.message_id, "retryOf": null},
            }),
            json!({"id": "bbbb0002", "parentId": "bbbb0001", "type": "message",
                   "message": user("Sixth").unwrap()}),
            json!({"id": "bbbb0003", "parentId": "bbbb0002", "type": "message",
                   "message": reply("Not this attempt's reply").unwrap()}),
        ] {
            lines.push_str(&format!("{entry}\n"));
        }
        std::fs::write(
            directory.join(format!(
                "2026-12-05T00-00-00-000Z_{}.jsonl",
                foreign.pi_session_id
            )),
            lines,
        )
        .unwrap();
    }
    // The host is gone without settling any attempt.
    drop(host);

    let reopened = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    let receipt = serde_json::to_value(&reopened.lock().unwrap().recovery).unwrap();
    assert_eq!(
        receipt,
        json!({"settled": 6, "committed": 1, "interrupted": 4, "resultUnconfirmed": 1})
    );
    assert!(reopened.lock().unwrap().live.is_empty());
    let settled = |conversation: &str| {
        let turn = attempt(&reopened, "pet", conversation, 0);
        assert!(!turn.projection_pending, "{conversation}");
        (turn.state, turn.detail)
    };
    assert_eq!(
        settled("committed"),
        (TurnState::Succeeded, Some("recovered-committed".into()))
    );
    assert_eq!(
        settled("unconfirmed"),
        (TurnState::Interrupted, Some("result-unconfirmed".into()))
    );
    // A committed tool result is not an unknown outcome: nothing is left open.
    for conversation in ["resolved", "partial", "unsent", "foreign"] {
        assert_eq!(
            settled(conversation),
            (TurnState::Interrupted, Some("host-exited".into()))
        );
    }
    let compacted_turn = attempt(&reopened, "pet", "partial", 0);
    assert!(compacted_turn.context_compaction);
    let compacted_user = rows(&root, "partial")
        .into_iter()
        .find(|row| row.id == compacted_turn.message_id)
        .unwrap();
    assert_eq!(compacted_user.context_budget.as_deref(), Some("summarized"));

    // Rebuild the display index from the durable hosted-turn snapshot. The Pi
    // file remains the source of recovery and raw history, while the compacted
    // marker itself is persisted with the attempt so rebuilding does not erase it.
    rusqlite::Connection::open(root.join("chat.sqlite"))
        .unwrap()
        .execute(
            "UPDATE chat_messages SET context_budget = NULL WHERE id = ?1",
            [&compacted_turn.message_id],
        )
        .unwrap();
    reopened
        .lock()
        .unwrap()
        .store
        .set_projection_pending(&compacted_turn.target, true)
        .unwrap();
    assert_eq!(reopened.repair(Some("pet"), Some("partial")).unwrap(), 1);
    assert_eq!(
        rows(&root, "partial")
            .into_iter()
            .find(|row| row.id == compacted_turn.message_id)
            .unwrap()
            .context_budget
            .as_deref(),
        Some("summarized")
    );

    // The display index shows what each attempt really holds.
    let (none, unknown) = (None::<&str>, Some("unknown"));
    assert_eq!(
        rows(&root, "committed"),
        vec![
            row(
                &committed.message_id,
                "user",
                "First",
                None,
                none,
                none,
                true
            ),
            row(
                &committed.target.attempt_id,
                "assistant",
                "Committed reply",
                Some("completed"),
                none,
                none,
                true
            ),
        ]
    );
    assert_eq!(
        rows(&root, "unconfirmed"),
        vec![
            row(
                &unconfirmed.message_id,
                "user",
                "Second",
                None,
                none,
                none,
                true
            ),
            row(
                &unconfirmed.target.attempt_id,
                "assistant",
                "",
                Some("interrupted"),
                unknown,
                Some("result-unconfirmed"),
                false
            ),
        ]
    );
    assert_eq!(
        rows(&root, "resolved"),
        vec![
            row(
                &resolved.message_id,
                "user",
                "Third",
                None,
                none,
                none,
                true
            ),
            row(
                &resolved.target.attempt_id,
                "assistant",
                "",
                Some("interrupted"),
                unknown,
                none,
                false
            ),
        ]
    );
    assert_eq!(
        rows(&root, "partial"),
        vec![
            row_with_context_budget(
                &partial.message_id,
                "user",
                "Fourth",
                None,
                none,
                none,
                true,
                Some("summarized")
            ),
            row(
                &partial.target.attempt_id,
                "assistant",
                "Half a rep",
                Some("interrupted"),
                unknown,
                none,
                false
            ),
        ]
    );
    for (message, conversation, body) in
        [(unsent, "unsent", "Fifth"), (foreign, "foreign", "Sixth")]
    {
        assert_eq!(
            rows(&root, conversation),
            vec![
                row(&message.message_id, "user", body, None, none, none, true),
                row(
                    &message.target.attempt_id,
                    "assistant",
                    "",
                    Some("interrupted"),
                    unknown,
                    none,
                    false
                ),
            ]
        );
    }

    // Nothing is redone. The next message continues from the recovered reply,
    // and a retry is an explicit new attempt at the stopped one's own boundary.
    let recovered = attempt(&reopened, "pet", "committed", 0);
    let (next_target, _cancel) = accept(&reopened, &saying("pet", "committed", "next", "And then"));
    let next = reopened
        .lock()
        .unwrap()
        .store
        .get(&next_target)
        .unwrap()
        .unwrap();
    assert_eq!(next.pi_branch_from, recovered.pi_leaf);
    let mut retry = saying("pet", "unconfirmed", "retry", "");
    retry.message = None;
    retry.retry_attempt_id = Some(unconfirmed.target.attempt_id.clone());
    let (retry_target, _cancel) = accept(&reopened, &retry);
    let retry = reopened
        .lock()
        .unwrap()
        .store
        .get(&retry_target)
        .unwrap()
        .unwrap();
    assert_eq!(retry.message_id, unconfirmed.message_id);
    assert_eq!(
        retry.retry_of.as_deref(),
        Some(unconfirmed.target.attempt_id.as_str())
    );
    assert_eq!(retry.pi_branch_from, unconfirmed.pi_branch_from);
    // The retry branches inside the same file, at the root the stopped attempt began from.
    let retry_binding = reopened.session_binding(&retry, Path::new("/tmp")).unwrap();
    assert_eq!(
        retry_binding.file.as_deref(),
        Some(unconfirmed_file.as_str())
    );
    assert_eq!(retry_binding.branch_from, None);
    let binding = reopened.session_binding(&next, Path::new("/tmp")).unwrap();
    assert_eq!(binding.file.as_deref(), Some(file.as_str()));
    assert_eq!(binding.branch_from, recovered.pi_leaf);
    assert_eq!(binding.cwd, Path::new("/tmp"));

    // A boundary the session file no longer holds fails here, before any
    // worker starts: the next turn must not continue from a missing entry.
    let next = reopened
        .lock()
        .unwrap()
        .store
        .get(&next_target)
        .unwrap()
        .unwrap();
    std::fs::remove_file(root.join(super::store::SESSION_DIRECTORY).join(&file)).unwrap();
    assert_eq!(
        reopened
            .session_binding(&next, Path::new("/tmp"))
            .unwrap_err(),
        "session-boundary-missing"
    );
}

/// Pi can name a call differently in its tool result than in the assistant
/// message that declared it. The live host pairs them by the order it saw the
/// worker ask; a cold start only has the file, so it pairs them the same way
/// the live store does: by id, else the earliest call still without a result.
/// An aliased result is not an unknown result.
#[test]
fn cold_start_pairs_an_aliased_tool_result_with_the_call_it_answers() {
    let (_dir, root, host) = host();
    let chat = root.join("chat.sqlite");
    for conversation in ["aliased-stopped", "aliased-finished"] {
        create_hosted_conversation_for_test(&chat, conversation, "pet").unwrap();
    }
    // Pi declared `tool-1` and answered it as `call_read|fc_read`.
    let stopped = open_turn(&host, &saying("pet", "aliased-stopped", "one", "First"));
    commit_to_session(
        &host,
        &root,
        &stopped,
        &[None, user("First"), call("tool-1"), result("call_read|fc_read")],
    );
    let finished = open_turn(&host, &saying("pet", "aliased-finished", "two", "Second"));
    commit_to_session(
        &host,
        &root,
        &finished,
        &[
            None,
            user("Second"),
            call("tool-1"),
            result("call_read|fc_read"),
            reply("Done"),
        ],
    );
    // The host is gone without settling either attempt.
    drop(host);

    let reopened = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    let receipt = serde_json::to_value(&reopened.lock().unwrap().recovery).unwrap();
    assert_eq!(
        receipt,
        json!({"settled": 2, "committed": 1, "interrupted": 1, "resultUnconfirmed": 0})
    );
    let settled = |conversation: &str| {
        let turn = attempt(&reopened, "pet", conversation, 0);
        (turn.state, turn.detail)
    };
    assert_eq!(
        settled("aliased-stopped"),
        (TurnState::Interrupted, Some("host-exited".into()))
    );
    assert_eq!(
        settled("aliased-finished"),
        (TurnState::Succeeded, Some("recovered-committed".into()))
    );
    let reply = rows(&root, "aliased-finished")
        .into_iter()
        .find(|row| row.id == finished.target.attempt_id)
        .expect("the attempt's reply row");
    assert_eq!(reply.content, "Done");
}

#[tokio::test]
async fn display_index_follows_the_turns_and_is_rebuilt_from_the_records() {
    use chat_database::history_view::{execute, Context, Request, PREFIX};
    let (_dir, root, host) = host();
    let chat = root.join("chat.sqlite");
    create_hosted_conversation_for_test(&chat, "a", "pet").unwrap();
    create_hosted_conversation_for_test(&chat, "b", "other").unwrap();
    let none = None::<&str>;

    // Two finished turns; the second continues from the first reply.
    let first = open_turn(&host, &saying("pet", "a", "one", "First"));
    commit_to_session(
        &host,
        &root,
        &first,
        &[None, user("First"), reply("First reply")],
    );
    host.observe(&first.target, "First re".into());
    host.finish(&first, Ok(())).await.unwrap();
    assert_eq!(state(&host, &first.target), TurnState::Succeeded);
    let first = attempt(&host, "pet", "a", 0);
    let second = open_turn(&host, &saying("pet", "a", "two", "Second"));
    assert_eq!(second.pi_branch_from, first.pi_leaf);
    commit_to_session(
        &host,
        &root,
        &second,
        &[None, user("Second"), reply("Second reply")],
    );
    host.finish(&second, Ok(())).await.unwrap();

    // The worker's word is not enough: with no committed reply the attempt fails.
    let unverified = open_turn(&host, &saying("pet", "a", "three", "Third"));
    host.finish(&unverified, Ok(())).await.unwrap();
    let unverified = attempt(&host, "pet", "a", 2);
    assert_eq!(unverified.state, TurnState::Failed);
    assert_eq!(unverified.detail.as_deref(), Some("session-unverified"));

    // A failed turn in another suite's conversation carries an attachment.
    let mut input = saying("other", "b", "one", "");
    input.has_attachments = true;
    input.attachment_records = vec![HostedAttachmentRecord {
        id: "note".into(),
        kind: "image".into(),
        media_type: "image/png".into(),
        display_name: "note.png".into(),
        size_bytes: 68,
        width: None,
        height: None,
        storage_ref: "chat/attachments/b/note.png".into(),
    }];
    let failed = open_turn(&host, &input);
    host.observe(&failed.target, "Partial ans".into());
    host.finish(&failed, Err("worker-crashed".into()))
        .await
        .unwrap();

    let mut attached = row(
        &failed.message_id,
        "user",
        "note.png",
        None,
        none,
        none,
        true,
    );
    attached.attachment_refs = vec!["chat/attachments/b/note.png".into()];
    let lost_partial = row(
        &failed.target.attempt_id,
        "assistant",
        "",
        Some("failed"),
        none,
        none,
        false,
    );
    let history = vec![
        row(&first.message_id, "user", "First", None, none, none, true),
        row(
            &first.target.attempt_id,
            "assistant",
            "First reply",
            Some("completed"),
            none,
            none,
            true,
        ),
        row(&second.message_id, "user", "Second", None, none, none, true),
        row(
            &second.target.attempt_id,
            "assistant",
            "Second reply",
            Some("completed"),
            none,
            none,
            true,
        ),
        row(
            &unverified.message_id,
            "user",
            "Third",
            None,
            none,
            none,
            true,
        ),
        row(
            &unverified.target.attempt_id,
            "assistant",
            "",
            Some("failed"),
            none,
            none,
            false,
        ),
    ];
    assert_eq!(rows(&root, "a"), history);
    assert_eq!(
        rows(&root, "b"),
        vec![
            attached.clone(),
            row(
                &failed.target.attempt_id,
                "assistant",
                "Partial ans",
                Some("failed"),
                none,
                none,
                false
            ),
        ]
    );

    // Only a conversation with admitted turns belongs to the host.
    let owned = |suite: &str, conversation: &str| {
        !host
            .lock()
            .unwrap()
            .store
            .conversation(suite, conversation)
            .unwrap()
            .is_empty()
    };
    assert!(owned("pet", "a"));
    assert!(!owned("pet", "b"));
    assert!(!owned("other", "a"));

    // A stale index is rebuilt: a finished reply returns from Pi and a saved
    // partial body stays as it was.
    let connection = rusqlite::Connection::open(&chat).unwrap();
    connection
        .execute(
            "UPDATE chat_messages SET content = 'Stale', status = 'streaming' WHERE id = ?1",
            [&second.target.attempt_id],
        )
        .unwrap();
    connection
        .execute(
            "UPDATE chat_messages SET content = 'Saved partial' WHERE id = ?1",
            [&failed.target.attempt_id],
        )
        .unwrap();
    for target in [&second.target, &failed.target] {
        host.lock()
            .unwrap()
            .store
            .set_projection_pending(target, true)
            .unwrap();
    }
    assert_eq!(host.repair(Some("pet"), None).unwrap(), 1);
    assert_eq!(host.repair(None, None).unwrap(), 1);
    assert_eq!(host.repair(None, None).unwrap(), 0);
    assert_eq!(rows(&root, "a"), history);
    assert_eq!(
        rows(&root, "b"),
        vec![
            attached.clone(),
            row(
                &failed.target.attempt_id,
                "assistant",
                "Saved partial",
                Some("failed"),
                none,
                none,
                false
            ),
        ]
    );

    // Losing the rows costs nothing the store and Pi hold, attachments included.
    // A body that only the index held is not recoverable.
    connection
        .execute("DELETE FROM chat_messages WHERE session_id = 'a'", [])
        .unwrap();
    connection
        .execute("DELETE FROM chat_messages WHERE session_id = 'b'", [])
        .unwrap();
    assert!(rows(&root, "a").is_empty());
    for (suite, conversation, count) in [("pet", "a", 3), ("other", "b", 1)] {
        for index in 0..count {
            let turn = attempt(&host, suite, conversation, index);
            host.lock()
                .unwrap()
                .store
                .set_projection_pending(&turn.target, true)
                .unwrap();
        }
        assert_eq!(host.repair(Some(suite), Some(conversation)).unwrap(), count);
    }
    assert_eq!(rows(&root, "a"), history);
    assert_eq!(rows(&root, "b"), vec![attached, lost_partial]);

    // The read-only history tool sees each suite's own finished rows only.
    let call = |suite: &str, name: &str, path: &str| {
        execute(
            &chat,
            suite,
            &Request::parse(name, &json!({"path": path})).unwrap(),
            &Context::capture(),
            &|| false,
        )
    };
    let pet = call("pet", "ls", PREFIX);
    assert_eq!(pet["ok"], true, "{pet}");
    let entries = pet["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 1, "{pet}");
    assert_eq!(entries[0]["sessionId"], "a");
    // Three user messages and the two finished replies; the failed one is left out.
    assert_eq!(entries[0]["messageCount"], 5);
    let other = call("other", "ls", PREFIX);
    let other_entries = other["entries"].as_array().unwrap();
    assert_eq!(other_entries.len(), 1, "{other}");
    assert_eq!(other_entries[0]["sessionId"], "b");
    assert_eq!(other_entries[0]["messageCount"], 1);
    let messages = call("pet", "read", entries[0]["path"].as_str().unwrap());
    let content = messages["content"].as_str().unwrap();
    for text in ["First", "First reply", "Second", "Second reply", "Third"] {
        assert!(content.contains(text), "{messages}");
    }
    let crossed = call("pet", "read", other_entries[0]["path"].as_str().unwrap());
    assert_eq!(crossed["ok"], false, "{crossed}");
}

/// Where a test loses the host while an attempt runs.
#[derive(Clone, Copy)]
enum Cut {
    /// After reply text started streaming, before the reply was committed.
    Text,
    /// While the model's app tool waits for a renderer receipt.
    HostRequest,
}

/// Run one attempt the way the host does, against the bundled session worker.
/// `cut` loses the host at that point without settling the attempt; `settle`
/// false ends the attempt's Pi segment normally but loses the host first.
#[allow(clippy::too_many_arguments)]
async fn drive(
    host: &Arc<TurnHost>,
    profile: &Path,
    route: &ai::HostedPiRoute,
    input: &TurnSubmission,
    cut: Option<Cut>,
    settle: bool,
) -> (TurnSnapshot, String, Option<Result<(), String>>) {
    drive_from(host, profile, route, input, cut, settle, "pet-chat", ai::HostedPiTurnContext::default()).await
}

#[allow(clippy::too_many_arguments)]
async fn drive_from(
    host: &Arc<TurnHost>,
    profile: &Path,
    route: &ai::HostedPiRoute,
    input: &TurnSubmission,
    cut: Option<Cut>,
    settle: bool,
    owner: &str,
    context: ai::HostedPiTurnContext,
) -> (TurnSnapshot, String, Option<Result<(), String>>) {
    ipc::validate_window_submission(owner, input).unwrap();
    let (TurnAdmission::Accepted(accepted), Some(mut cancel)) =
        host.admit_from(input, owner, || Ok(())).unwrap() else {
            panic!("unexpected busy or replay");
        };
    let target = accepted.target;
    assert!(host.start(&target).unwrap());
    let turn = host.lock().unwrap().store.get(&target).unwrap().unwrap();
    host.project_opening(&turn).unwrap();
    let mut task = assistant::hosted::begin_task_for_test(
        profile,
        &input.suite_id,
        &input.conversation_id,
        &turn.message_id,
        &turn.target.attempt_id,
        owner,
        &turn.message,
        cancel.clone(),
    )
    .unwrap();
    let task_id = task.hosted_id().to_owned();
    host.lock()
        .unwrap()
        .store
        .set_task(&target, &task_id)
        .unwrap();
    let binding = host.session_binding(&turn, task.workspace_path()).unwrap();

    let refused = Arc::new(std::sync::Mutex::new(None));
    let commit = {
        let (host, refused) = (Arc::clone(host), Arc::clone(&refused));
        let target = target.clone();
        move |frame: TurnCommit| match host.record_commit(&target, &frame) {
            Ok(()) => Ok(()),
            Err(error) => {
                *refused.lock().unwrap() = Some(error.clone());
                Err(error)
            }
        }
    };
    let (sent, mut seen) = tokio::sync::mpsc::unbounded_channel::<String>();
    let observe = {
        let host = Arc::clone(host);
        let target = target.clone();
        move |delta: String| {
            host.observe(&target, delta.clone());
            let _ = sent.send(delta);
        }
    };
    let watched = task_id.clone();
    let request_visible = async move {
        loop {
            let snapshot = serde_json::to_value(assistant::test_snapshot(profile, "pet")).unwrap();
            if snapshot["tasks"].as_array().unwrap().iter().any(|task| {
                task["id"] == watched && task["hostRequest"]["tool"] == "ai_connection_list"
            }) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    };

    // The stream only lives inside this block: losing it is how a test takes
    // the host away, together with its worker.
    let outcome = {
        let stream = ai::run_hosted_pi(
            route,
            &turn,
            context,
            owner,
            &mut cancel,
            Some(&mut task),
            &observe,
            Some(ai::HostedSession {
                binding,
                commit: &commit,
                activity: None,
                tool_call: None,
            }),
        );
        tokio::pin!(stream);
        match cut {
            None => Some(
                tokio::time::timeout(Duration::from_secs(60), &mut stream)
                    .await
                    .expect("the turn should finish"),
            ),
            Some(Cut::Text) => tokio::time::timeout(Duration::from_secs(60), async {
                tokio::select! {
                    result = &mut stream => Some(result),
                    _ = seen.recv() => None,
                }
            })
            .await
            .expect("reply text should start streaming"),
            Some(Cut::HostRequest) => tokio::time::timeout(Duration::from_secs(60), async {
                tokio::select! {
                    result = &mut stream => Some(result),
                    _ = request_visible => None,
                }
            })
            .await
            .expect("the tool should wait for its renderer receipt"),
        }
    };
    if let Some(error) = refused.lock().unwrap().clone() {
        panic!("a committed frame was refused: {error}");
    }
    if let Some(result) = &outcome {
        assert!(host.begin_finishing(&target).unwrap().is_none());
        task.finish_hosted(if result.is_ok() {
            "completed"
        } else {
            "failed"
        })
        .await
        .unwrap();
        if settle {
            host.finish(&turn, result.clone()).await.unwrap();
        }
    }
    drop(task);
    (turn, task_id, outcome)
}

fn task_record(profile: &Path, task_id: &str) -> Value {
    let snapshot = serde_json::to_value(assistant::test_snapshot(profile, "pet")).unwrap();
    snapshot["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|task| task["id"] == task_id)
        .cloned()
        .unwrap_or(Value::Null)
}

fn retry_of(previous: &TurnSnapshot) -> TurnSubmission {
    let mut input = saying(
        "pet",
        "a",
        &format!("retry-{}", previous.target.attempt_id),
        "",
    );
    input.message = None;
    input.retry_attempt_id = Some(previous.target.attempt_id.clone());
    input
}

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn hosted_turns_survive_a_lost_host_without_replaying_a_tool_or_a_half_reply() {
    use crate::commands::ai::{
        loopback_tests::{serve_requests, sse_headers},
        responses_stream, HostedPiRoute,
    };
    use std::io::Write;

    let (_dir, root, first_host) = host();
    let chat = root.join("chat.sqlite");
    create_hosted_conversation_for_test(&chat, "a", "pet").unwrap();
    let profile = root.join("profile");
    let note = root.join("note.txt");
    fs::write(&note, "external read content").unwrap();
    let unchecked = note.clone();
    let (release, gated) = std::sync::mpsc::channel();
    let server = serve_requests(8, move |index, socket| {
        sse_headers(socket);
        let mut answer = |text: &str| {
            socket
                .write_all(responses_stream(text, true).as_bytes())
                .unwrap();
        };
        let tool_call = |tool: &str, arguments: Value| {
            let arguments = arguments.to_string();
            let item = json!({
                "type": "function_call", "id": "fc_fixture", "call_id": "call_fixture",
                "name": tool, "arguments": arguments, "status": "completed",
            });
            let mut started = item.clone();
            started["arguments"] = json!("");
            [
                json!({"type": "response.created", "response": {"id": "resp_tool", "status": "in_progress"}}),
                json!({"type": "response.output_item.added", "output_index": 0, "item": started}),
                json!({"type": "response.function_call_arguments.delta", "output_index": 0, "delta": arguments}),
                json!({"type": "response.output_item.done", "output_index": 0, "item": item.clone()}),
                json!({"type": "response.completed", "response": {"id": "resp_tool", "status": "completed", "output": [item]}}),
            ]
        };
        match index {
            // Turn one finishes.
            0 => answer("First reply"),
            // Turn two reads the file directly.
            1 => {
                for event in tool_call("read", json!({"path": note})) {
                    let _ = write!(socket, "data: {event}\n\n");
                }
            }
            // Its follow-up starts answering, then the host is lost.
            2 => {
                let response = responses_stream("Second reply", true);
                let complete = response.rfind("data: ").unwrap();
                socket.write_all(response[..complete].as_bytes()).unwrap();
                gated.recv_timeout(Duration::from_secs(60)).unwrap();
            }
            3 => answer("Second reply"),
            // Turn three reaches an automatic host tool before the renderer receives it.
            4 => {
                for event in tool_call("ai_connection_list", json!({})) {
                    let _ = write!(socket, "data: {event}\n\n");
                }
            }
            5 => answer("Third reply"),
            6 => answer("Fourth reply"),
            _ => answer("Fifth reply"),
        }
    });
    let route: HostedPiRoute = serde_json::from_value(json!({
        "providerId": "openai-compatible",
        "modelId": "fixture-model",
        "apiFormat": "openai-responses",
        "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    route.validate().unwrap();
    let receipt = |host: &TurnHost| serde_json::to_value(&host.lock().unwrap().recovery).unwrap();
    let request = || server.request.try_recv().expect("a model request").1;
    // The system guidance that leads every request is not part of a turn.
    let turn_items = |request: &Value| -> Vec<Value> {
        request["input"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["role"] != "system")
            .cloned()
            .collect()
    };
    // Model input items of these kinds only exist for a committed tool exchange.
    let holds_no_tool_exchange = |request: &Value| {
        request["input"].as_array().unwrap().iter().all(|item| {
            !matches!(
                item["type"].as_str(),
                Some("function_call" | "function_call_output")
            )
        })
    };

    // Turn one finishes and is committed to the session file.
    let (first, _, outcome) = drive(
        &first_host,
        &profile,
        &route,
        &saying("pet", "a", "one", "First"),
        None,
        true,
    )
    .await;
    outcome.unwrap().unwrap();
    assert_eq!(state(&first_host, &first.target), TurnState::Succeeded);
    let sent = request();
    let items = turn_items(&sent);
    assert_eq!(items.len(), 1, "{sent}");
    assert_eq!(items[0]["role"], "user");
    assert_eq!(items[0]["content"][0]["text"], "First");
    let session_file = attempt(&first_host, "pet", "a", 0).pi_session_file.unwrap();

    // Turn two reads a file directly. The host is then lost while its
    // answer streams, after text had reached the display index.
    let (second, second_task, outcome) = drive(
        &first_host,
        &profile,
        &route,
        &saying("pet", "a", "two", "Second"),
        Some(Cut::Text),
        false,
    )
    .await;
    assert!(outcome.is_none());
    assert!(request()["tools"]
        .as_array()
        .unwrap()
        .iter()
        .any(|tool| tool["name"] == "read"));
    assert!(request().to_string().contains("external read content"));
    assert_eq!(
        task_record(&profile, &second_task)["operations"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(first_host.flush(&second.target).unwrap());
    drop(first_host);
    release.send(()).unwrap();

    // Cold start: the attempt is interrupted. The read it ran is not replayed
    // and the text that was saved is still shown.
    let host = Arc::new(TurnHost::open(&root.join("turns.sqlite")).unwrap());
    assert_eq!(
        receipt(&host),
        json!({"settled": 1, "committed": 0, "interrupted": 1, "resultUnconfirmed": 0})
    );
    assert!(
        server.request.try_recv().is_err(),
        "reconnecting must not ask the model"
    );
    assert_eq!(
        fs::read_to_string(&unchecked).unwrap(),
        "external read content"
    );
    let second = attempt(&host, "pet", "a", 1);
    assert_eq!(second.state, TurnState::Interrupted);
    assert_eq!(second.detail.as_deref(), Some("host-exited"));
    assert_eq!(task_record(&profile, &second_task)["status"], "interrupted");
    let interrupted = row(
        &second.target.attempt_id,
        "assistant",
        "Second reply",
        Some("interrupted"),
        Some("unknown"),
        None,
        false,
    );
    assert_eq!(
        rows(&root, "a"),
        vec![
            row(&first.message_id, "user", "First", None, None, None, true),
            row(
                &first.target.attempt_id,
                "assistant",
                "First reply",
                Some("completed"),
                None,
                None,
                true
            ),
            row(&second.message_id, "user", "Second", None, None, None, true),
            interrupted.clone(),
        ]
    );

    // An explicit retry continues from the first reply. Its input holds neither
    // the interrupted attempt's tool exchange nor the tool's result.
    let (retry, retry_task, outcome) =
        drive(&host, &profile, &route, &retry_of(&second), None, true).await;
    outcome.unwrap().unwrap();
    assert_eq!(state(&host, &retry.target), TurnState::Succeeded);
    let sent = request();
    let wire = sent.to_string();
    assert!(
        wire.contains("First reply") && wire.contains("Second"),
        "{wire}"
    );
    assert_eq!(wire.matches("Second").count(), 1, "{wire}");
    assert!(!wire.contains("external read content"), "{wire}");
    assert!(holds_no_tool_exchange(&sent));
    assert_eq!(task_record(&profile, &retry_task)["operations"], json!([]));
    // The interrupted attempt stays on record, above the retry's reply.
    let retried = attempt(&host, "pet", "a", 2);
    assert_eq!(
        retried.retry_of.as_deref(),
        Some(second.target.attempt_id.as_str())
    );
    assert_eq!(retried.pi_branch_from, second.pi_branch_from);
    let shown = rows(&root, "a");
    assert_eq!(shown[3], interrupted);
    assert_eq!(
        shown[4],
        row(
            &retried.target.attempt_id,
            "assistant",
            "Second reply",
            Some("completed"),
            None,
            None,
            true
        )
    );

    // Turn three is lost before its host tool gets a renderer receipt.
    let (_, third_task, outcome) = drive(
        &host,
        &profile,
        &route,
        &saying("pet", "a", "three", "Third"),
        Some(Cut::HostRequest),
        false,
    )
    .await;
    assert!(outcome.is_none());
    assert!(request()["tools"]
        .as_array()
        .unwrap()
        .iter()
        .any(|tool| tool["name"] == "ai_connection_list"));
    assert_eq!(task_record(&profile, &third_task)["operations"], json!([]));
    assert!(task_record(&profile, &third_task)["hostRequest"].is_null());
    drop(host);

    // The model asked for a tool whose result was never committed. The outcome
    // is reported as unknown, and nothing is redone on reconnect.
    let host = Arc::new(TurnHost::open(&root.join("turns.sqlite")).unwrap());
    assert_eq!(
        receipt(&host),
        json!({"settled": 1, "committed": 0, "interrupted": 0, "resultUnconfirmed": 1})
    );
    assert!(
        server.request.try_recv().is_err(),
        "reconnecting must not ask the model"
    );
    let third = attempt(&host, "pet", "a", 3);
    assert_eq!(third.state, TurnState::Interrupted);
    assert_eq!(third.detail.as_deref(), Some("result-unconfirmed"));
    assert_eq!(
        reply_row(&root, &third.target.attempt_id),
        row(
            &third.target.attempt_id,
            "assistant",
            "",
            Some("interrupted"),
            Some("unknown"),
            Some("result-unconfirmed"),
            false
        )
    );
    let (_retry, retry_task, outcome) =
        drive(&host, &profile, &route, &retry_of(&third), None, true).await;
    outcome.unwrap().unwrap();
    let sent = request();
    let wire = sent.to_string();
    for text in ["First reply", "Second reply", "Third"] {
        assert!(wire.contains(text), "{wire}");
    }
    assert_eq!(wire.matches("Third").count(), 1, "{wire}");
    assert!(!wire.contains("external read content"), "{wire}");
    assert!(holds_no_tool_exchange(&sent));
    assert_eq!(task_record(&profile, &retry_task)["operations"], json!([]));

    // Turn four is committed to the session file, then the host is lost before
    // it records the outcome. It comes back as finished and the model is not
    // asked again: only the display index is owed a write.
    let (_fourth, _, outcome) = drive(
        &host,
        &profile,
        &route,
        &saying("pet", "a", "four", "Fourth"),
        None,
        false,
    )
    .await;
    outcome.unwrap().unwrap();
    // The model input after three restarts is exactly the finished turns, in order.
    let sent = request();
    let items = turn_items(&sent);
    let spoken: Vec<(&str, &str)> = items
        .iter()
        .map(|item| {
            (
                item["role"].as_str().unwrap(),
                item["content"][0]["text"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        spoken,
        [
            ("user", "First"),
            ("assistant", "First reply"),
            ("user", "Second"),
            ("assistant", "Second reply"),
            ("user", "Third"),
            ("assistant", "Third reply"),
            ("user", "Fourth"),
        ]
    );
    // No interrupted attempt and no tool exchange is part of it.
    assert!(holds_no_tool_exchange(&sent));
    drop(host);
    let host = Arc::new(TurnHost::open(&root.join("turns.sqlite")).unwrap());
    assert_eq!(
        receipt(&host),
        json!({"settled": 1, "committed": 1, "interrupted": 0, "resultUnconfirmed": 0})
    );
    assert!(
        server.request.try_recv().is_err(),
        "a committed reply must not be requested again"
    );
    let fourth = attempt(&host, "pet", "a", 5);
    assert_eq!(fourth.state, TurnState::Succeeded);
    assert_eq!(fourth.detail.as_deref(), Some("recovered-committed"));
    assert_eq!(
        reply_row(&root, &fourth.target.attempt_id),
        row(
            &fourth.target.attempt_id,
            "assistant",
            "Fourth reply",
            Some("completed"),
            None,
            None,
            true
        )
    );

    // A later turn continues down the effective path, across every restart.
    let (_fifth, _, outcome) = drive(
        &host,
        &profile,
        &route,
        &saying("pet", "a", "five", "Fifth"),
        None,
        true,
    )
    .await;
    outcome.unwrap().unwrap();
    let sent = request();
    let wire = sent.to_string();
    let mut position = 0;
    for text in [
        "First",
        "First reply",
        "Second",
        "Second reply",
        "Third",
        "Third reply",
        "Fourth",
        "Fourth reply",
        "Fifth",
    ] {
        let found = wire[position..]
            .find(text)
            .unwrap_or_else(|| panic!("{text} missing: {wire}"));
        position += found + text.len();
    }
    assert!(holds_no_tool_exchange(&sent));
    assert!(
        server.request.try_recv().is_err(),
        "no request may follow a finished turn"
    );

    // Interrupted segments stay in the one session file, off the effective path
    // the next turn continues from.
    assert_eq!(
        host.lock()
            .unwrap()
            .store
            .conversation("pet", "a")
            .unwrap()
            .len(),
        7
    );
    assert!(host
        .lock()
        .unwrap()
        .store
        .conversation("pet", "a")
        .unwrap()
        .iter()
        .all(|turn| turn.pi_session_file.as_deref() == Some(session_file.as_str())));
    let history =
        pi_history::PiHistory::read(&root.join(super::store::SESSION_DIRECTORY), &session_file)
            .unwrap()
            .unwrap();
    let effective = history.effective_ids();
    let on_path = |index: usize| {
        let turn = attempt(&host, "pet", "a", index);
        history
            .segment(
                &turn.target.attempt_id,
                &turn.submission_id,
                &turn.message_id,
            )
            .unwrap()
            .iter()
            .all(|entry| effective.contains(entry.id.as_str()))
    };
    for (index, expected) in [
        (0, true),
        (1, false),
        (2, true),
        (3, false),
        (4, true),
        (5, true),
        (6, true),
    ] {
        assert_eq!(on_path(index), expected, "attempt {index}");
    }

    // Across every attempt, the read ran exactly once.
    let snapshot = serde_json::to_value(assistant::test_snapshot(&profile, "pet")).unwrap();
    let executed: usize = snapshot["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|task| task["operations"].as_array().map_or(0, Vec::len))
        .sum();
    assert_eq!(executed, 1);
    server.finish().await;
}

#[tokio::test]
async fn hosted_fork_validates_target_and_replays_identity_after_reopen() {
    let (_directory, root, host) = host();
    create_hosted_conversation_for_test(&root.join("chat.sqlite"), "a", "pet").unwrap();
    let turn = open_turn(&host, &saying("pet", "a", "once", "Original"));
    let file = commit_to_session(
        &host,
        &root,
        &turn,
        &[None, user("Original"), reply("Chosen answer")],
    );
    let task_id = "hosted-task-1234567890abcdef1234567890abcdef";
    host.lock()
        .unwrap()
        .store
        .set_task(&turn.target, task_id)
        .unwrap();
    // The fork carries the attempt's work process as it arrived.
    host.note_tool(
        &turn.target,
        ai::HostedToolNote::Call {
            id: "call-1".into(),
            name: Some("read".into()),
        },
    );
    host.note_tool(
        &turn.target,
        ai::HostedToolNote::Operation {
            id: "call-1".into(),
            operation: Some("operation-1".into()),
        },
    );
    let input = |suite: &str, request_id: &str| {
        serde_json::from_value::<fork::ForkRequest>(json!({
            "suiteId": suite, "sessionId": "a",
            "attemptId": turn.target.attempt_id, "requestId": request_id,
        }))
        .unwrap()
    };
    let no_worker = |_| panic!("request must not reach worker");
    let reject = |result: Result<chat_database::ChatSession, String>| result.err().unwrap();
    assert_eq!(
        reject(host.create_fork(input("pet", "req-1"), no_worker)),
        "hosted-fork-source-active"
    );
    host.finish(&turn, Ok(())).await.unwrap();
    assert_eq!(
        reject(host.create_fork(input("foreign", "req-1"), no_worker)),
        "hosted-fork-reply-unavailable"
    );
    assert_eq!(
        reject(host.create_fork(input("pet", "req-1"), |_| Err("worker unavailable".into()))),
        "worker unavailable"
    );

    let persisted = |host: &TurnHost| {
        let state = host.lock().unwrap();
        state
            .store
            .fork_intent("req-1")
            .unwrap()
            .unwrap()
            .0
            .session
            .id
    };
    let target_id = persisted(&host);
    let source_path = root.join(store::SESSION_DIRECTORY).join(&file);
    let source_bytes = fs::read(&source_path).unwrap();
    let write_worker = |payload: Value| {
        let field = |value: &Value, property: &str| value[property].as_str().unwrap().to_owned();
        let attempt = &payload["attempts"][0];
        let target = &payload["target"];
        let mut lines: Vec<Value> = source_bytes
            .split(|byte| *byte == b'\n')
            .filter(|line| !line.is_empty())
            .map(|line| serde_json::from_slice(line).unwrap())
            .collect();
        lines[0]["id"] = target["id"].clone();
        lines[1]["data"] = json!({
            "attemptId": attempt["attemptId"], "submissionId": attempt["submissionId"],
            "messageId": attempt["messageId"],
        });
        let staging = root
            .join(store::SESSION_DIRECTORY)
            .join(field(target, "stage"));
        fs::write(
            staging,
            lines
                .iter()
                .map(|line| format!("{line}\n"))
                .collect::<String>(),
        )
        .unwrap();
        Ok(serde_json::from_value(json!({
            "file": target["file"],
            "attempts": [{
                "sourceAttemptId": attempt["sourceAttemptId"],
                "marker": lines[1]["id"], "leaf": lines[3]["id"], "branchFrom": null,
            }],
        }))
        .unwrap())
    };
    let created = host
        .create_fork(input("pet", "req-1"), write_worker)
        .unwrap();
    let created = serde_json::to_value(created).unwrap();
    assert_eq!(created["id"], target_id);
    assert_eq!(created["messages"][1]["content"], "Chosen answer");
    assert_eq!(created["messages"][1]["metadata"]["workRequestId"], task_id);
    assert_eq!(
        created["messages"][1]["origin"]["messageId"],
        turn.target.attempt_id
    );
    assert_eq!(fs::read(&source_path).unwrap(), source_bytes);
    {
        let state = host.lock().unwrap();
        let events = state.store.events("pet", &target_id).unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].name.as_deref(), Some("read"));
        assert_eq!(events[0].operation_id.as_deref(), Some("operation-1"));
        assert_eq!(state.store.events("pet", "a").unwrap().len(), 1);
    }
    drop(host);
    let restarted = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    let replay = restarted
        .create_fork(input("pet", "req-1"), no_worker)
        .unwrap();
    assert_eq!(serde_json::to_value(replay).unwrap(), created);
    let second = restarted
        .create_fork(input("pet", "req-2"), write_worker)
        .unwrap();
    assert_ne!(serde_json::to_value(second).unwrap()["id"], target_id);
}
