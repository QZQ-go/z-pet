use super::*;
use std::sync::Barrier;

fn host() -> (tempfile::TempDir, Arc<TurnHost>) {
    let dir = tempfile::tempdir().unwrap();
    let host = TurnHost::open(&dir.path().join("turns.sqlite")).unwrap();
    (dir, Arc::new(host))
}

fn submission(suite: &str, conversation: &str, id: &str) -> TurnSubmission {
    TurnSubmission {
        suite_id: suite.into(),
        conversation_id: conversation.into(),
        submission_id: id.into(),
        message: Some(format!("Message {id}")),
        retry_attempt_id: None,
        has_attachments: false,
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
fn simultaneous_different_messages_and_lost_receipt_dispatch_only_once() {
    let (_dir, host) = host();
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
    let (_dir, host) = host();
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
    let (_dir, host) = host();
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
    let (_dir, host) = host();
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

    let (_dir, host) = host();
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

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn hosted_pi_projects_each_turn_and_routes_file_approval_through_the_host() {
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
    let (directory, host) = host();
    let profile = directory.path().join("profile");
    let note = directory.path().join("note.txt");
    fs::write(&note, "approved read content").unwrap();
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
    let resolve = async {
        let approval_id = loop {
            let snapshot = serde_json::to_value(assistant::test_snapshot(&profile, "pet")).unwrap();
            if let Some(approval_id) = snapshot["tasks"][0]["approval"]["id"].as_str() {
                assert_eq!(snapshot["tasks"][0]["status"], "waiting-approval");
                break approval_id.to_owned();
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        };
        let (_, request) = server
            .request
            .try_recv()
            .expect("the worker has called the model");
        assert!(
            server.request.try_recv().is_err(),
            "the model waits for the native approval"
        );
        assert!(assistant::hosted::resolve_approval_for_test(
            &profile,
            "pet-quick-input",
            "pet",
            "a",
            &full.attempt_id,
            &task_id,
            &approval_id,
            true,
        )
        .is_err());
        assistant::hosted::resolve_approval_for_test(
            &profile,
            "pet-chat",
            "pet",
            "a",
            &full.attempt_id,
            &task_id,
            &approval_id,
            true,
        )
        .unwrap();
        request
    };
    let (result, full_request) = tokio::time::timeout(Duration::from_secs(30), async {
        let stream = run_hosted_pi(
            &route,
            &turn,
            full_context,
            "pet-chat",
            &mut cancel,
            Some(&mut task),
            &|_| {},
        );
        tokio::pin!(stream);
        let request = tokio::select! {
            request = resolve => request,
            result = &mut stream => panic!("Pi finished before requesting approval: {result:?}"),
        };
        (stream.await, request)
    })
    .await
    .expect("hosted file approval should finish");
    result.as_ref().unwrap();
    task.finish_hosted("completed").await.unwrap();
    host.complete(&full, result).unwrap();
    let (_, full_followup) = server.request.try_recv().unwrap();
    let full_wire = full_request.to_string();
    assert!(full_wire.contains("FULL_PERSONA_CANARY") && full_wire.contains("FULL_MEMORY_CANARY"));
    assert!(full_wire.contains("FULL_SKILL_CANARY"));
    assert!(full_wire.contains("FULL_ATTACHMENT_CANARY"));
    assert!(full_followup.to_string().contains("approved read content"));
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
        for unavailable in [
            "skills_load",
            "exec_start",
            "web_fetch",
            "suggest_pet_action",
        ] {
            assert!(!tools.iter().any(|tool| tool["name"] == unavailable));
        }
    }
    let image_tool = |request: &serde_json::Value, name: &str| {
        request["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|tool| tool["name"] == name)
    };
    assert!(image_tool(&full_request, "analyze_image"));
    assert!(!image_tool(&full_request, "view_image"));
    assert!(image_tool(&quick_request, "view_image"));
    assert!(!image_tool(&quick_request, "analyze_image"));
    assert!(server.request.try_recv().is_err());
    server.finish().await;
}
