use super::super::genai_transport::tests::message;
use super::*;
use serde_json::Value;

pub(in crate::commands::ai) async fn fixture(mode: &str) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":mode})).unwrap(),
        false,
        false,
        false,
    )
    .await
    .unwrap()
}

#[cfg(unix)]
pub(in crate::commands::ai) fn child_pid(stream: &TextStream) -> u32 {
    stream.child.id().unwrap()
}

#[cfg(unix)]
pub(in crate::commands::ai) async fn assert_process_reaped(pid: u32) {
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if unsafe { libc::kill(pid as i32, 0) } == -1
                && std::io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH)
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("worker must be terminated and reaped");
}

pub(in crate::commands::ai) async fn tool_fixture(
    mode: &str,
    arguments: Value,
    enabled: bool,
) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":mode,"args":arguments})).unwrap(),
        enabled,
        false,
        false,
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn app_tool_fixture(
    name: &str,
    arguments: Value,
    enabled: bool,
) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":format!("app-tool:{name}"),"args":arguments})).unwrap(),
        false,
        false,
        enabled,
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn mixed_tool_fixture() -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({
            "mode":"read-then-skills-list",
            "args":{"read":{"path":"config"}}
        }))
        .unwrap(),
        true,
        false,
        true,
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn skill_guide_fixture(question: &str) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":"skills-list-then-load","question":question})).unwrap(),
        false,
        false,
        true,
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn pet_action_fixture(arguments: Value) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":"pet-action","args":arguments})).unwrap(),
        false,
        true,
        false,
    )
    .await
    .unwrap()
}

#[tokio::test]
async fn tool_protocol_requires_explicit_capability_ids_and_matching_results() {
    for (mode, enabled) in [("ok", false), ("wrong-id", true), ("wrong-tool", true)] {
        assert!(tool_fixture(mode, json!({}), enabled)
            .await
            .next_item()
            .await
            .is_err());
    }
    let mut stream = tool_fixture("replay", json!({}), true).await;
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::WorkToolCall { .. })
    ));
    assert!(stream
        .reply_tool("tool-2", json!({"ok":false,"code":"invalid-arguments"}))
        .await
        .is_err());
    stream
        .reply_tool("tool-1", json!({"ok":false,"code":"invalid-arguments"}))
        .await
        .unwrap();
    assert!(stream.next_item().await.is_err());
}

#[tokio::test]
async fn app_tool_protocol_covers_all_declared_tools_and_capability_gates() {
    let names = [
        "app_list_capabilities",
        "app_explain_workflow",
        "suite_list",
        "ai_connection_list",
        "inbox_status",
        "suite_package_select",
        "suite_package_inspect",
        "suite_package_preview_install",
        "suite_package_install",
        "suite_activate",
        "skills_list",
        "skills_load",
        "skills_set_external_discovery",
        "pet_hatch_start",
        "pet_hatch_status",
        "pet_hatch_cancel",
        "pet_hatch_prepare_install",
    ];
    for name in names {
        let mut stream = app_tool_fixture(name, json!({}), true).await;
        assert!(matches!(
            stream.next_item().await.unwrap(),
            Some(StreamItem::AppToolCall { name: actual, .. }) if actual == name
        ));
        stream
            .reply_tool("tool-1", json!({"ok":true,"code":"ok"}))
            .await
            .unwrap();
        assert!(stream.next_item().await.unwrap().is_some());
        assert!(stream.next_item().await.unwrap().is_none());
    }

    let mut disabled = app_tool_fixture("skills_list", json!({}), false).await;
    assert!(disabled.next_item().await.is_err());
    disabled.cancel().await;

    let mut unknown = app_tool_fixture("unknown_tool", json!({}), true).await;
    assert!(unknown.next_item().await.is_err());
    unknown.cancel().await;
}

#[tokio::test]
async fn mixed_read_then_skill_tool_call_stays_on_the_native_protocol() {
    let mut stream = mixed_tool_fixture().await;
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::WorkToolCall { name, .. }) if name == "read"
    ));
    stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"read","path":"config","content":"Host mymac\n","hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","bytes":11}),
        )
        .await
        .unwrap();
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::AppToolCall { name, .. }) if name == "skills_list"
    ));
    stream
        .reply_tool("tool-2", json!({"ok":true,"code":"ok"}))
        .await
        .unwrap();
    assert!(stream.next_item().await.unwrap().is_some());
    assert!(stream.next_item().await.unwrap().is_none());
}

#[tokio::test]
async fn tool_frames_can_carry_large_edits_without_widening_text_frames() {
    let text = "\u{0001}".repeat(80 * 1024);
    let mut stream = tool_fixture("ok", json!({"path":"large.txt","content":text}), true).await;
    assert!(
        matches!(stream.next_item().await.unwrap(), Some(StreamItem::WorkToolCall { arguments, .. }) if arguments["content"].as_str().unwrap().len() == 80 * 1024)
    );
    stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"created","bytes":80 * 1024}),
        )
        .await
        .unwrap();
    assert!(stream.next_text().await.unwrap().is_some());
    assert!(stream.next_text().await.unwrap().is_none());
    assert!(fixture("oversized").await.next_text().await.is_err());
}

#[test]
fn command_failure_results_preserve_actionable_output() {
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        &json!({"ok":false,"code":"command-failed","content":"missing executable","exitCode":127,"timedOut":false,"truncated":false})
    ));
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        &json!({"ok":false,"code":"shell-sandbox-unavailable","content":"sandbox-exec: sandbox_apply: Operation not permitted","exitCode":71,"timedOut":false,"truncated":false})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        &json!({"ok":false,"code":"permission-denied","content":"unexpected body"})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        &json!({"ok":false,"code":"command-failed","content":"missing executable","exitCode":"127","timedOut":false,"truncated":false})
    ));
}

#[tokio::test]
async fn pet_action_protocol_sanitizes_allowlisted_arguments_and_result_shape() {
    let mut stream = pet_action_fixture(json!({
        "actionToken":"expression-happy",
        "emotion":"happy",
        "durationHintMs":1000,
        "confidence":0.8
    }))
    .await;
    let item = stream.next_item().await.unwrap().unwrap();
    assert!(matches!(
        item,
        StreamItem::PetActionToolCall {
            suggestion: Some(_),
            ..
        }
    ));
    stream
        .reply_tool("tool-1", json!({"ok":true,"code":"accepted"}))
        .await
        .unwrap();
    assert!(stream.next_item().await.unwrap().is_some());
    assert!(stream.next_item().await.unwrap().is_none());

    let mut invalid = pet_action_fixture(json!({"actionToken":"working","path":"/private"})).await;
    assert!(matches!(
        invalid.next_item().await.unwrap(),
        Some(StreamItem::PetActionToolCall {
            suggestion: None,
            ..
        })
    ));
    assert!(invalid
        .reply_tool("tool-1", json!({"ok":true,"code":"created"}))
        .await
        .is_err());
}

#[test]
fn route_supports_configured_completions_and_request_preserves_text_priority() {
    assert!(supports_request(false, &[message("hello")]));
    assert!(!supports_request(true, &[message("hello")]));
    let mut image = message("image");
    image.parts.push(AiChatMessagePart::Image {
        attachment_id: "image-1".into(),
        media_type: "image/png".into(),
        name: "image.png".into(),
        size_bytes: 1,
        width: Some(1),
        height: Some(1),
        data_url: None,
    });
    assert!(!supports_request(false, &[image]));
    // Without an explicit root there is no implicit default endpoint to send to.
    assert!(!supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-chat-completions",
        None
    ));
    assert!(!supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-chat-completions",
        Some("   ")
    ));
    assert!(supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-chat-completions",
        Some("https://opencode.ai/zen/go/v1/chat/completions")
    ));
    assert!(supports_route(
        "openai-compatible",
        "other",
        "openai-chat-completions",
        Some("https://opencode.ai/zen/go/v1")
    ));
    assert!(!supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-responses",
        Some("https://opencode.ai/zen/go/v1")
    ));
    assert!(supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-chat-completions",
        Some("https://example.com")
    ));
    let mut msg = message(" preferred ");
    msg.parts = vec![AiChatMessagePart::Text {
        text: "parts".into(),
    }];
    let value: Value = serde_json::from_slice(
        &request(
            "kimi-k3",
            "test-key".into(),
            vec![msg],
            false,
            false,
            false,
            false,
            Some("https://opencode.ai/zen/go/v1"),
            "",
            None,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(value["messages"][0]["content"], "preferred");
    let policy_value: Value = serde_json::from_slice(
        &request_with_policy(
            "kimi-k3",
            "test-key".into(),
            vec![message("policy")],
            false,
            false,
            false,
            false,
            Some("https://opencode.ai/zen/go/v1"),
            "",
            Some("custom-openai-compatible"),
            Some("none"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(policy_value["credentialPolicy"], "none");
    assert!(request_with_policy(
        "kimi-k3",
        "test-key".into(),
        vec![message("invalid policy")],
        false,
        false,
        false,
        false,
        Some("https://opencode.ai/zen/go/v1"),
        "",
        None,
        Some("invalid"),
    )
    .is_err());
    assert!(request(
        "kimi-k3",
        "test-key".into(),
        vec![message("hi")],
        true,
        false,
        false,
        false,
        None,
        "",
        None
    )
    .is_err());
    assert!(request(
        "kimi-k3",
        "test-key".into(),
        vec![message(&"x".repeat(MAX_REQUEST_BYTES))],
        false,
        false,
        false,
        false,
        None,
        "",
        None
    )
    .is_err());
}

#[test]
fn operation_frames_require_v7_ready_and_matching_result_identity() {
    let output = format!(
        "{}\n{}\n",
        serde_json::json!({
            "version": OPERATION_PROTOCOL_VERSION,
            "event": { "type": "ready", "sdk": super::super::pi_runtime::SDK_VERSION, "node": "24.21.0" }
        }),
        serde_json::json!({
            "version": OPERATION_PROTOCOL_VERSION,
            "event": { "type": "operation-result", "requestId": "auth-status-test", "operation": "auth-status", "result": { "status": "configured" } }
        }),
    );
    let result = parse_operation_output(output.as_bytes(), "auth-status-test", "auth-status")
        .unwrap();
    assert_eq!(result["status"], "configured");

    for (request_id, operation) in [("other-request", "auth-status"), ("auth-status-test", "probe")] {
        assert_eq!(
            parse_operation_output(output.as_bytes(), request_id, operation)
                .err()
                .unwrap()
                .kind,
            "pi-frame-invalid"
        );
    }
}

#[test]
fn operation_frames_reject_extra_fields_terminal_data_and_tool_calls() {
    let ready = json!({
        "version": OPERATION_PROTOCOL_VERSION,
        "event": { "type": "ready", "sdk": super::super::pi_runtime::SDK_VERSION, "node": "24.21.0" }
    });
    let result = json!({
        "version": OPERATION_PROTOCOL_VERSION,
        "event": { "type": "operation-result", "requestId": "op-test", "operation": "auth-status", "result": { "status": "configured" } }
    });
    let valid = format!("{ready}\n{result}\n");
    for output in [
        format!("{valid}{result}\n"),
        format!("{ready}\n{result}"),
        format!("{ready}\n\n{result}\n"),
        format!("{ready}\n{}\n", json!({"version":7,"event":{"type":"tool-call","id":"tool-1","name":"read","arguments":{}}})),
        format!("{}\n{result}\n", json!({"version":7,"event":{"type":"ready","sdk":super::super::pi_runtime::SDK_VERSION,"node":"24.21.0","requestId":"op-test"}})),
        format!("{ready}\n{}\n", json!({"version":7,"event":{"type":"operation-result","requestId":"op-test","operation":"auth-status","result":{},"apiKey":"unexpected"}})),
    ] {
        assert!(
            parse_operation_output(output.as_bytes(), "op-test", "auth-status").is_err(),
            "unexpected operation output accepted"
        );
    }
}

#[test]
fn operation_error_terminal_is_allowlisted_and_identity_bound() {
    let output = format!(
        "{}\n{}\n",
        json!({
            "version": OPERATION_PROTOCOL_VERSION,
            "event": { "type": "ready", "sdk": super::super::pi_runtime::SDK_VERSION, "node": "24.21.0" }
        }),
        json!({
            "version": OPERATION_PROTOCOL_VERSION,
            "event": { "type": "error", "requestId": "op-error", "operation": "auth-status", "kind": "provider-unavailable" }
        }),
    );
    let error = parse_operation_output(output.as_bytes(), "op-error", "auth-status")
        .err()
        .unwrap();
    assert_eq!(error.kind, "provider-unavailable");
    assert_eq!(error.failure_stage, "worker-execution");

    let with_status = output.replace(
        "\"kind\":\"provider-unavailable\"",
        "\"kind\":\"provider-unavailable\",\"status\":429",
    );
    let error = parse_operation_output(with_status.as_bytes(), "op-error", "auth-status")
        .err()
        .unwrap();
    assert_eq!(error.kind, "provider-unavailable");
    assert_eq!(error.status_code, Some(429));

    let invalid_status = output.replace(
        "\"kind\":\"provider-unavailable\"",
        "\"kind\":\"provider-unavailable\",\"status\":700",
    );
    assert_eq!(
        parse_operation_output(invalid_status.as_bytes(), "op-error", "auth-status")
            .err()
            .unwrap()
            .kind,
        "pi-frame-invalid"
    );

    let unknown = output.replace("provider-unavailable", "private-provider-body");
    assert_eq!(
        parse_operation_output(unknown.as_bytes(), "op-error", "auth-status")
            .err()
            .unwrap()
            .kind,
        "pi-frame-invalid"
    );
}

#[tokio::test]
async fn auth_operation_launch_reads_ready_before_sending_one_request() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let result = auth_status(
        "auth-direct-test",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("openai-chat-completions"),
        Some("https://provider.example/v1"),
        None,
        "required",
        "missing",
        None,
    )
    .await
    .unwrap();
    assert_eq!(result["status"], "missing");
    assert_eq!(result["source"], "connection");
}

#[tokio::test]
async fn bundled_catalog_receives_request_eof_and_returns_models() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let result = model_catalog(
        "catalog-eof-test",
        "openai",
        Some("openai"),
        Some("openai-responses"),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    assert_eq!(result["sdkVersion"], super::super::pi_runtime::SDK_VERSION);
    assert_eq!(result["binding"]["upstreamProviderId"], "openai");
    assert!(!result["models"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn bundled_probe_uses_fixed_budget_without_tools_or_credentials() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use super::super::genai_transport::tests::{delta, end, serve, sse_headers};
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let server = serve(|socket| {
        sse_headers(socket);
        socket.write_all(delta("OK").as_bytes()).unwrap();
        socket.write_all(end().as_bytes()).unwrap();
    });
    let result = probe(
        "probe-loopback-test",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("openai-chat-completions"),
        Some("none"),
        &server.url,
        "fixture-model",
        "must-not-be-forwarded",
    )
    .await
    .unwrap();
    assert_eq!(result, json!({"status":"completed","hasAssistantText":true}));
    let (headers, body) = server.request.recv().unwrap();
    assert!(!headers.contains("authorization:"));
    assert!(!headers.contains("must-not-be-forwarded"));
    assert_eq!(body["max_tokens"], 16);
    assert_eq!(body["model"], "fixture-model");
    assert_eq!(body["messages"], json!([{
        "role":"user", "content":"Reply with a short confirmation."
    }]));
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[test]
fn auth_status_request_rejects_invalid_host_state_without_starting_a_worker() {
    let result = tauri::async_runtime::block_on(auth_status(
        "auth-status-test",
        "openai-compatible",
        None,
        None,
        None,
        None,
        "required",
        "secret",
        None,
    ));
    let error = result.err().expect("invalid status should fail before resolve");
    assert_eq!(error.kind, "unsupported-capability");
    assert_eq!(error.failure_stage, "request-build");
}

#[test]
fn probe_request_rejects_invalid_credential_policy_before_starting_a_worker() {
    let result = tauri::async_runtime::block_on(probe(
        "probe-test",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("openai-chat-completions"),
        Some("invalid"),
        "https://provider.example/v1",
        "fixture-model",
        "",
    ));
    let error = result.err().expect("invalid probe policy should fail before resolve");
    assert_eq!(error.kind, "unsupported-capability");
    assert_eq!(error.failure_stage, "request-build");
}

#[tokio::test]
async fn protocol_streams_and_requires_clean_exit() {
    let mut stream = fixture("ok").await;
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert_eq!(stream.next_text().await.unwrap(), None);
    assert_eq!(stream.next_text().await.unwrap(), None);
    for mode in ["truncated", "extra", "crash"] {
        let mut stream = fixture(mode).await;
        assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
        assert!(stream.next_text().await.is_err(), "{mode}");
    }
}

#[tokio::test]
async fn rejects_an_old_sdk_ready_handshake_before_sending_a_request() {
    let directory =
        std::env::temp_dir().join(format!("zpet-pi-old-sdk-ready-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let script = directory.join("worker.mjs");
    std::fs::write(
        &script,
        r#"process.stdout.write('{"version":6,"event":{"type":"ready","sdk":"0.85.1","node":"24.0.0"}}\n');"#,
    )
    .unwrap();
    let error = TextStream::spawn(Path::new("node"), &script, b"{}", false, false, false)
        .await
        .err()
        .expect("old SDK workers must fail before a request is sent");
    assert_eq!(error.kind, "pi-ready-invalid");
    assert_eq!(error.failure_stage, "worker-start");
    std::fs::remove_dir_all(directory).unwrap();
}

#[tokio::test]
async fn rejects_untrusted_frames_and_maps_sanitized_error() {
    for mode in [
        "oversized",
        "wrong-version",
        "invalid-kind",
        "extra-field",
        "empty",
    ] {
        assert!(fixture(mode).await.next_text().await.is_err(), "{mode}");
    }
    let error = fixture("error").await.next_text().await.unwrap_err();
    assert_eq!(error.kind, "rate-limited");
    assert_eq!(error.status_code, Some(429));
}

#[tokio::test]
async fn cancellation_kills_and_reaps_a_silent_child() {
    let mut stream = fixture("stall").await;
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    tokio::time::timeout(Duration::from_secs(2), stream.cancel())
        .await
        .unwrap();
    assert!(stream.child.id().is_none());
    assert!(!stream.child.try_wait().unwrap().unwrap().success());
    assert!(stream.next_item().await.unwrap().is_none());
    assert!(stream
        .reply_tool("tool-1", json!({"ok":true,"code":"created","bytes":1}))
        .await
        .is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn dropped_request_timeout_reaps_silent_and_post_completion_children() {
    for mode in ["stall", "complete-stall"] {
        let mut stream = fixture(mode).await;
        let pid = child_pid(&stream);
        assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
        let result = tokio::time::timeout(Duration::from_millis(30), async move {
            stream.next_text().await
        })
        .await;
        assert!(result.is_err(), "{mode}");
        assert_process_reaped(pid).await;
    }
}

#[tokio::test]
#[ignore = "uses the saved OpenCode Go subscription; requires ZPET_PI_NODE and ZPET_PI_LIVE_CREDENTIAL_REF"]
async fn live_pi_opencode_go_chat() {
    if let Some(directory) = std::env::var_os("ZPET_PI_LIVE_RESOURCE_DIR") {
        super::super::pi_runtime::use_test_resources(directory.into());
    }
    let credential_ref =
        std::env::var("ZPET_PI_LIVE_CREDENTIAL_REF").expect("credential reference required");
    assert!(
        selected(
            "openai-compatible",
            "kimi-k3",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1")
        ),
        "enable ZPET_AI_BACKEND=pi"
    );
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref.clone()),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("saved credential required");
    for model in ["deepseek-flash", "kimi-k3"] {
        let started = std::time::Instant::now();
        let mut stream = start_text_stream(
            model,
            key.clone(),
            vec![message("Reply with exactly OK.")],
            false,
            Some("https://opencode.ai/zen/go/v1"),
        )
        .await
        .unwrap();
        let ready_ms = started.elapsed().as_millis();
        #[cfg(target_os = "macos")]
        {
            let output = std::process::Command::new("ps")
                .args(["-o", "rss=", "-p", &stream.child.id().unwrap().to_string()])
                .output()
                .unwrap();
            let rss = String::from_utf8_lossy(&output.stdout)
                .trim()
                .parse::<usize>()
                .unwrap();
            println!("Pi {model}: ready_rss_kib={rss}");
        }
        let mut text = String::new();
        let mut first_ms = None;
        tokio::time::timeout(Duration::from_secs(120), async {
            while let Some(delta) = stream.next_text().await.unwrap() {
                first_ms.get_or_insert(started.elapsed().as_millis());
                text.push_str(&delta);
            }
        })
        .await
        .unwrap();
        assert!(text.contains("OK"));
        println!(
            "Pi {model}: ready_ms={ready_ms}, first_ms={}, total_ms={}",
            first_ms.unwrap(),
            started.elapsed().as_millis()
        );
    }
    let result = super::super::chat::ai_complete_text_chat(
        "openai-compatible".into(),
        "deepseek-flash".into(),
        Some("openai-chat-completions".into()),
        Some(credential_ref),
        Some("required".into()),
        Some("https://opencode.ai/zen/go/v1".into()),
        Some(false),
        vec![message("Reply with exactly OK.")],
    )
    .await
    .unwrap();
    assert!(result.text.contains("OK"));
    assert!(result.pet_action_suggestions.is_empty());
}

#[tokio::test]
#[ignore = "acceptance: prepare bundled Pi resources; loopback only"]
async fn development_journal_captures_real_worker_http_failure_and_survives_process_read() {
    use super::super::{
        chat_diagnostics::{self, ChatTrace, DiagnosticContext},
        genai_transport::tests::serve,
    };
    use std::io::Write;
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let root = std::env::temp_dir().join(format!(
        "zpet-worker-journal-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap()
    ));
    let server = serve(|socket| {
        let body = r#"{"error":{"message":"fixture invalid key credential-fixture-value","type":"invalid_request_error"}}"#;
        write!(socket,"HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap();
    });
    let trace = ChatTrace::at_root(
        Some(&root),
        "chat-worker-http",
        DiagnosticContext::default(),
        None,
        "openai-compatible",
        "fixture-model",
    );
    let node = std::env::var_os("ZPET_PI_NODE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries/zpet-node-aarch64-apple-darwin")
        });
    let bytes = request(
        "fixture-model",
        "credential-fixture-value".into(),
        vec![message("fixture prompt")],
        false,
        false,
        false,
        false,
        Some(&server.url),
        "",
        None,
    )
    .unwrap();
    let error = trace
        .scope(async {
            chat_diagnostics::register_secret("credential-fixture-value");
            let mut stream = TextStream::spawn(
                &node,
                &Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi/worker.mjs"),
                &bytes,
                false,
                false,
                false,
            )
            .await
            .unwrap();
            loop {
                match stream.next_item().await {
                    Err(error) => break error,
                    Ok(Some(_)) => {}
                    Ok(None) => panic!("HTTP failure cannot complete successfully"),
                }
            }
        })
        .await;
    let command_error = super::super::routing::create_ai_chat_command_error(
        "openai-compatible",
        "fixture-model",
        "openai-chat-completions",
        Some(&server.url),
        error,
    );
    trace.finish(&Err(command_error));
    drop(trace);
    let (_, sent) = server.request.recv().unwrap();
    assert!(sent.to_string().contains("fixture prompt"));
    server.finish().await;
    let output = std::process::Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/read-chat-diagnostics.mjs"))
        .args([
            "--dir",
            root.to_str().unwrap(),
            "--request",
            "chat-worker-http",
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
    let evidence = String::from_utf8(output.stdout).unwrap();
    assert!(evidence.contains("provider.request"));
    assert!(evidence.contains("provider.response.error_body"));
    assert!(evidence.contains("fixture prompt"));
    assert!(evidence.contains("fixture invalid key"));
    assert!(evidence.contains("failed"));
    assert!(!evidence.contains("credential-fixture-value"));
    std::fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn worker_spawn_error_has_native_cause_and_stage() {
    let error = TextStream::spawn(
        Path::new("/nonexistent/zpet-node-test"),
        Path::new("/nonexistent/worker.mjs"),
        b"{}",
        false,
        false,
        false,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error.kind, "pi-spawn-failed");
    assert_eq!(error.failure_stage, "worker-start");
}

async fn search_fixture(arguments: Value, enabled: bool) -> (TextStream, std::path::PathBuf) {
    let directory = std::env::temp_dir().join(format!(
        "zpet-search-wire-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&directory).unwrap();
    let script = directory.join("search.mjs");
    std::fs::write(
        &script,
        r#"
import {createInterface} from 'node:readline';
const lines=createInterface({input:process.stdin})[Symbol.asyncIterator]();
const emit=event=>process.stdout.write(JSON.stringify({version:6,event})+'\n');
emit({type:'ready',sdk:'1.3.0',node:'24.0.0'});
const args=JSON.parse((await lines.next()).value);
for(let i=1;i<=9;i++){
  emit({type:'tool-call',id:`tool-${i}`,name:'web_search',arguments:args});
  const result=await lines.next(); if(result.done) process.exit(0);
}
emit({type:'text-delta',delta:'done'});emit({type:'completed'});process.stdin.destroy();
"#,
    )
    .unwrap();
    let stream = TextStream::spawn(
        Path::new("node"),
        &script,
        &serde_json::to_vec(&arguments).unwrap(),
        enabled,
        false,
        false,
    )
    .await
    .unwrap();
    (stream, directory)
}
#[tokio::test]
async fn search_protocol_rejects_unsolicited_invalid_and_over_budget_calls() {
    for (arguments, enabled) in [
        (json!({"query":"hello"}), false),
        (json!({"query":"hello","url":"https://evil.example"}), true),
        (json!({"query":"hello","numResults":6}), true),
    ] {
        let (mut stream, directory) = search_fixture(arguments, enabled).await;
        assert!(stream.next_item().await.is_err());
        stream.cancel().await;
        std::fs::remove_dir_all(directory).unwrap();
    }
    let (mut stream, directory) = search_fixture(json!({"query":"hello"}), true).await;
    for index in 1..=8 {
        assert!(matches!(
            stream.next_item().await.unwrap(),
            Some(StreamItem::SearchToolCall { .. })
        ));
        stream
            .reply_tool(
                &format!("tool-{index}"),
                json!({"ok":false,"code":"search-unavailable"}),
            )
            .await
            .unwrap();
    }
    assert!(stream.next_item().await.is_err());
    stream.cancel().await;
    std::fs::remove_dir_all(directory).unwrap();
    let (mut stream, directory) = search_fixture(json!({"query":"hello"}), true).await;
    stream.file_tool_count = MAX_WORK_CALLS - 1;
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::SearchToolCall { .. })
    ));
    assert!(stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"ok","content":"fake success"})
        )
        .await
        .is_err());
    stream
        .reply_tool("tool-1", json!({"ok":false,"code":"search-unavailable"}))
        .await
        .unwrap();
    assert!(stream.next_item().await.is_err());
    stream.cancel().await;
    std::fs::remove_dir_all(directory).unwrap();
}
#[test]
fn request_v6_advertises_tool_families_for_owned_assistant_tasks() {
    for enabled in [false, true] {
        let parsed: Value = serde_json::from_slice(
            &request(
                "model",
                "key".into(),
                vec![message("hi")],
                false,
                enabled,
                false,
                false,
                Some("https://api.example.com/v1"),
                "",
                None,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(parsed["version"], 6);
        assert_eq!(parsed["webSearch"], enabled);
        assert_eq!(parsed["fileTools"], enabled);
        assert_eq!(parsed["appTools"], false);
        let app: Value = serde_json::from_slice(
            &request(
                "model",
                "key".into(),
                vec![message("hi")],
                false,
                enabled,
                false,
                true,
                Some("https://api.example.com/v1"),
                "",
                None,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(app["appTools"], true);
        assert_eq!(app["petFeedback"], false);
    }
}
