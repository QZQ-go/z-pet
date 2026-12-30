use super::super::loopback_tests::{message, serve, sse_headers};
use super::operations::{parse_operation_output, run_operation_worker_at, OPERATION_PROTOCOL_VERSION};
use super::protocol::valid_commit;
use super::tool_protocol::{parse_image_tool_reply, valid_tool_result, ImageToolReply, PendingToolKind};
use super::*;
use crate::commands::assistant::ImagePayload;
use std::path::Path;
use serde_json::Value;

pub(in crate::commands::ai) async fn fixture(mode: &str) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":mode})).unwrap(),
        TurnToolCapabilities::default(),
    )
    .await
    .unwrap()
}

#[cfg(unix)]
pub(in crate::commands::ai) fn child_pid(stream: &TextStream) -> u32 {
    stream.child_id().unwrap()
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
        TurnToolCapabilities {
            file_tools: enabled,
            image_tools: enabled && mode == "view-image",
            image_analysis: enabled && mode.starts_with("analyze-image"),
            ..Default::default()
        },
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
        TurnToolCapabilities {
            app_tools: enabled,
            ..Default::default()
        },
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
        TurnToolCapabilities {
            file_tools: true,
            app_tools: true,
            ..Default::default()
        },
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn skill_guide_fixture(question: &str) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":"skills-list-then-load","question":question})).unwrap(),
        TurnToolCapabilities {
            app_tools: true,
            ..Default::default()
        },
    )
    .await
    .unwrap()
}

pub(in crate::commands::ai) async fn pet_action_fixture(arguments: Value) -> TextStream {
    TextStream::spawn(
        Path::new("node"),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
        &serde_json::to_vec(&json!({"mode":"pet-action","args":arguments})).unwrap(),
        TurnToolCapabilities {
            pet_feedback: true,
            ..Default::default()
        },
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
        .reply_tool(
            "tool-2",
            json!({"ok":false,"code":"invalid-arguments"}),
            None
        )
        .await
        .is_err());
    stream
        .reply_tool(
            "tool-1",
            json!({"ok":false,"code":"invalid-arguments"}),
            None,
        )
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
            .reply_tool("tool-1", json!({"ok":true,"code":"ok"}), None)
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
async fn turn_tool_capabilities_match_worker_declarations_and_reject_unlisted_calls() {
    let full = TurnToolCapabilities::for_chat_turn("pet-chat", true, true, true, true);
    let quick = TurnToolCapabilities::for_chat_turn("pet-quick-input", true, true, true, true);
    let text_only = TurnToolCapabilities::for_chat_turn("pet-chat", true, false, false, false);
    let internal = TurnToolCapabilities::for_chat_turn("pet-chat", false, false, true, true);
    let other = TurnToolCapabilities::for_chat_turn("pet-console", true, true, true, true);

    assert_eq!(quick.names(), full.names());
    assert_eq!(
        full.names(),
        FILE_TOOL_NAMES
            .iter()
            .chain(PROCESS_TOOL_NAMES)
            .chain(IMAGE_MATERIAL_TOOL_NAMES)
            .chain(&[WEB_FETCH_TOOL_NAME, "web_search", "suggest_pet_action"])
            .chain(APP_TOOL_NAMES)
            .copied()
            .collect::<Vec<_>>(),
    );
    assert!(other.names().is_empty());
    assert!(internal.names().is_empty());

    for (capabilities, flags) in [
        (full, [true; 7]),
        (quick, [true; 7]),
        (text_only, [true, true, false, true, false, false, true]),
        (internal, [false; 7]),
    ] {
        let request: Value = serde_json::from_slice(
            &request_with_route(
                "test-model",
                "test-key".into(),
                vec![message("synthetic sentinel")],
                false,
                capabilities,
                Some("http://127.0.0.1:1234/v1"),
                "",
                None,
                None,
                "openai-compatible",
                "openai-chat-completions",
                Default::default(),
            )
            .unwrap(),
        )
        .unwrap();
        for (flag, expected) in [
            "fileTools",
            "webSearch",
            "petFeedback",
            "appTools",
            "imageTools",
            "imageAnalysis",
            "dailyTools",
        ]
        .into_iter()
        .zip(flags)
        {
            assert_eq!(request[flag], expected, "{flag}");
        }
    }

    for (capabilities, name) in [
        (internal, "skills_list"),
        (internal, "exec_start"),
        (internal, "web_fetch"),
        (internal, "image_crop"),
        (quick, "unknown_tool"),
        (text_only, "view_image"),
        (text_only, "analyze_image"),
        (internal, "read"),
        (internal, "suggest_pet_action"),
    ] {
        let mut stream = TextStream::spawn(
            Path::new("node"),
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-tool-worker.mjs"),
            &serde_json::to_vec(&json!({"mode":format!("app-tool:{name}"),"args":{}})).unwrap(),
            capabilities,
        )
        .await
        .unwrap();
        let error = stream.next_item().await.err().expect(name);
        assert_eq!(error.kind, "unsupported-capability", "{name}");
        assert_eq!(error.failure_stage, "worker-protocol", "{name}");
        assert!(!stream.has_pending_tool());
        stream.cancel().await;
    }
}

#[tokio::test]
async fn mixed_read_then_skill_tool_call_stays_on_the_native_protocol() {
    let mut stream = mixed_tool_fixture().await;
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::WorkToolCall { name, .. }) if name == "read"
    ));
    let content = "Host example-host\n";
    stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"read","path":"config","content":content,"hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","bytes":content.len()}),
            None,
        )
        .await
        .unwrap();
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::AppToolCall { name, .. }) if name == "skills_list"
    ));
    stream
        .reply_tool("tool-2", json!({"ok":true,"code":"ok"}), None)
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
            None,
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
        "bash",
        &json!({"ok":false,"code":"command-failed","content":"missing executable","exitCode":127,"timedOut":false,"truncated":false})
    ));
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        "bash",
        &json!({"ok":false,"code":"shell-sandbox-unavailable","content":"sandbox-exec: sandbox_apply: Operation not permitted","exitCode":71,"timedOut":false,"truncated":false})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        "bash",
        &json!({"ok":false,"code":"private-app-data","content":"unexpected body"})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        "bash",
        &json!({"ok":false,"code":"command-failed","content":"missing executable","exitCode":"127","timedOut":false,"truncated":false})
    ));
}

#[test]
fn image_tool_results_bind_success_failure_and_analysis_to_their_payload_shape() {
    let viewed = json!({
        "ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg",
        "hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,
        "sourceWidth":4096,"sourceHeight":32
    });
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        "view_image",
        &viewed
    ));
    for invalid in [
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"A".repeat(64),"bytes":1024,"width":32,"height":32}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":0,"width":32,"height":32}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":0,"height":32}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"sourceWidth":null,"sourceHeight":null}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"sourceWidth":4096}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"sourceWidth":0,"sourceHeight":32}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"recordWarning":null}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"recordWarning":false}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":1024,"width":32,"height":32,"recordWarning":"unexpected"}),
        json!({"ok":true,"code":"viewed","path":"a.png","mimeType":"image/jpeg","hash":"a".repeat(64),"bytes":536870913,"width":32,"height":32}),
    ] {
        assert!(!valid_tool_result(
            &PendingToolKind::Work,
            "view_image",
            &invalid
        ));
    }
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        "analyze_image",
        &viewed
    ));
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        "view_image",
        &json!({"ok":false,"code":"not-found"})
    ));
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        "analyze_image",
        &json!({"ok":false,"code":"unsupported-image-format"})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        "view_image",
        &json!({"ok":false,"code":"cancelled"})
    ));
    assert!(!valid_tool_result(
        &PendingToolKind::Work,
        "view_image",
        &json!({"ok":true,"code":"analyzed","path":"a.png","mimeType":"image/png","hash":"a".repeat(64),"bytes":1,"width":1,"height":1,"analysis":"text"})
    ));
    assert!(valid_tool_result(
        &PendingToolKind::Work,
        "analyze_image",
        &json!({"ok":true,"code":"analyzed","path":"a.png","mimeType":"image/png","hash":"a".repeat(64),"bytes":1,"width":1,"height":1,"analysis":"text"})
    ));
}

#[test]
fn image_tool_reply_has_three_disjoint_variants() {
    let viewed = json!({
        "ok":true,"code":"viewed","path":"a.png","mimeType":"image/png",
        "hash":"a".repeat(64),"bytes":1,"width":1,"height":1
    });
    let image = ImagePayload {
        mime_type: "image/png".into(),
        base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yNH8AAAAASUVORK5CYII=".into(),
    };
    assert!(matches!(
        parse_image_tool_reply("view_image", &viewed, Some(&image)),
        Some(ImageToolReply::ViewSuccess { .. })
    ));
    assert!(parse_image_tool_reply("view_image", &viewed, None).is_none());
    assert!(parse_image_tool_reply(
        "view_image",
        &viewed,
        Some(&ImagePayload {
            mime_type: "image/jpeg".into(),
            base64: image.base64.clone(),
        })
    )
    .is_none());
    assert!(matches!(
        parse_image_tool_reply("view_image", &json!({"ok":false,"code":"not-found"}), None),
        Some(ImageToolReply::Failure { .. })
    ));
    assert!(parse_image_tool_reply(
        "view_image",
        &json!({"ok":false,"code":"not-found"}),
        Some(&image)
    )
    .is_none());
    assert!(matches!(
        parse_image_tool_reply(
            "analyze_image",
            &json!({
                "ok":true,"code":"analyzed","path":"a.png","mimeType":"image/png",
                "hash":"a".repeat(64),"bytes":1,"width":1,"height":1,"analysis":"caption"
            }),
            None
        ),
        Some(ImageToolReply::AnalysisSuccess { .. })
    ));
    assert!(parse_image_tool_reply("analyze_image", &viewed, Some(&image)).is_none());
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
        .reply_tool("tool-1", json!({"ok":true,"code":"accepted"}), None)
        .await
        .unwrap();
    assert!(stream.next_item().await.unwrap().is_some());
    assert!(stream.next_item().await.unwrap().is_none());

    let mut free_activity = pet_action_fixture(json!({"actionToken":"free-activity"})).await;
    assert!(matches!(
        free_activity.next_item().await.unwrap(),
        Some(StreamItem::PetActionToolCall {
            suggestion: Some(_),
            ..
        })
    ));
    free_activity
        .reply_tool("tool-1", json!({"ok":true,"code":"accepted"}), None)
        .await
        .unwrap();

    let mut invalid = pet_action_fixture(json!({"actionToken":"rest-phone"})).await;
    assert!(matches!(
        invalid.next_item().await.unwrap(),
        Some(StreamItem::PetActionToolCall {
            suggestion: None,
            ..
        })
    ));
    assert!(invalid
        .reply_tool("tool-1", json!({"ok":true,"code":"created"}), None)
        .await
        .is_err());
}

#[test]
fn route_supports_configured_completions_and_request_preserves_text_priority() {
    assert!(supports_request(
        "openai-compatible",
        "openai-chat-completions",
        false,
        &[message("hello")]
    ));
    assert!(!supports_request(
        "openai-compatible",
        "openai-chat-completions",
        true,
        &[message("hello")]
    ));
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
    // ZP-2026-0158 D: image turns join assistant tasks on image-capable
    // routes instead of falling back to the plain chat route.
    assert!(supports_request(
        "openai-compatible",
        "openai-chat-completions",
        false,
        &[image]
    ));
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
        Some("https://opencode.ai/inference/go/openai/v1/chat/completions")
    ));
    assert!(supports_route(
        "openai-compatible",
        "other",
        "openai-chat-completions",
        Some("https://opencode.ai/inference/go/openai/v1")
    ));
    assert!(supports_route(
        "openai-compatible",
        "kimi-k3",
        "openai-responses",
        Some("https://opencode.ai/inference/go/openai/v1")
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
            Some("https://opencode.ai/inference/go/openai/v1"),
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
            Some("https://opencode.ai/inference/go/openai/v1"),
            "",
            Some("custom-openai-compatible"),
            Some("none"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(policy_value["credentialPolicy"], "none");
    let reasoning_value: Value = serde_json::from_slice(
        &request_with_route(
            "deepseek-flash",
            "test-key".into(),
            vec![message("reasoning")],
            false,
            TurnToolCapabilities::default(),
            Some("https://api.deepseek.com"),
            "",
            Some("deepseek"),
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            AiModelRequestOptions {
                reasoning: Some("low".into()),
                reasoning_profile: Some(json!({
                    "source": "manual",
                    "capability": "supported",
                    "control": "effort",
                    "modelId": "deepseek-flash",
                    "apiFormat": "openai-chat-completions",
                    "servicePresetId": "deepseek",
                    "endpointProfile": "deepseek-api",
                    "baseURL": "https://api.deepseek.com",
                    "thinkingLevelMap": { "low": "low" },
                    "requestMapping": { "intensity": { "path": "reasoning.custom", "values": { "light": "balanced" } } }
                })),
                ..AiModelRequestOptions::default()
            },
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(reasoning_value["reasoning"], "low");
    assert_eq!(
        reasoning_value["reasoningProfile"]["requestMapping"]["intensity"]["path"],
        "reasoning.custom"
    );
    assert!(request_with_route(
        "deepseek-flash",
        "test-key".into(),
        vec![message("invalid reasoning")],
        false,
        TurnToolCapabilities::default(),
        Some("https://api.deepseek.com"),
        "",
        Some("deepseek"),
        Some("required"),
        "openai-compatible",
        "openai-chat-completions",
        AiModelRequestOptions {
            reasoning: Some("auto".into()),
            ..AiModelRequestOptions::default()
        },
    )
    .is_err());
    assert!(request_with_policy(
        "kimi-k3",
        "test-key".into(),
        vec![message("invalid policy")],
        false,
        false,
        false,
        false,
        Some("https://opencode.ai/inference/go/openai/v1"),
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

fn image_part(data_url: &str) -> AiChatMessagePart {
    AiChatMessagePart::Image {
        attachment_id: "image-1".into(),
        media_type: "image/png".into(),
        name: "image.png".into(),
        size_bytes: 3,
        width: Some(1),
        height: Some(1),
        data_url: Some(data_url.into()),
    }
}

fn image_user_message(parts: Vec<AiChatMessagePart>) -> AiTextOnlyChatMessage {
    AiTextOnlyChatMessage {
        role: "user".into(),
        content: String::new(),
        parts,
    }
}

fn anthropic_request_with_messages(
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<Vec<u8>, AiNativeChatError> {
    request_with_route(
        "claude-fixture",
        "test-key".into(),
        messages,
        false,
        TurnToolCapabilities::default(),
        Some("https://api.anthropic.com/v1"),
        "",
        Some("anthropic"),
        None,
        "anthropic",
        "anthropic-messages",
        Default::default(),
    )
}

#[test]
fn chat_image_requests_route_only_on_migrated_ag_presets() {
    let image = image_user_message(vec![image_part("data:image/png;base64,YWJj")]);
    assert!(supports_chat_request(
        "anthropic",
        "anthropic-messages",
        false,
        &[image.clone()]
    ));
    assert!(supports_chat_request(
        "gemini",
        "gemini-generate-content",
        false,
        &[image.clone()]
    ));
    // ZP-2026-0129 default switch: every supported wire format carries images
    // through the worker's protocol-neutral image projection.
    assert!(supports_chat_request(
        "openai-compatible",
        "openai-chat-completions",
        false,
        &[image.clone()]
    ));
    assert!(supports_chat_request(
        "openai-compatible",
        "anthropic-messages",
        false,
        &[image.clone()]
    ));
    assert!(supports_chat_request(
        "openai-compatible",
        "gemini-generate-content",
        false,
        &[image.clone()]
    ));
    assert!(!supports_chat_request(
        "anthropic",
        "anthropic-messages",
        true,
        &[image.clone()]
    ));
    // ZP-2026-0158 D: the assistant workspace gate now follows the same
    // route image support instead of rejecting image turns outright.
    assert!(supports_request(
        "openai-compatible",
        "anthropic-messages",
        false,
        &[image]
    ));
}

#[test]
fn request_keeps_each_frontend_system_block_in_order() {
    // ZP-2026-0149.1: the WebView sends one system message per retained block
    // (persona, lore, Skill index, explicit guide). Native projection must keep
    // every block in order instead of collapsing them.
    let value: Value = serde_json::from_slice(
        &anthropic_request_with_messages(vec![
            AiTextOnlyChatMessage {
                role: "system".into(),
                content: "persona block".into(),
                parts: Vec::new(),
            },
            AiTextOnlyChatMessage {
                role: "system".into(),
                content: "lore block".into(),
                parts: Vec::new(),
            },
            AiTextOnlyChatMessage {
                role: "system".into(),
                content: "skill guide block".into(),
                parts: Vec::new(),
            },
            message("你好"),
        ])
        .unwrap(),
    )
    .unwrap();

    assert_eq!(
        value["messages"],
        json!([
            {"role": "system", "content": "persona block"},
            {"role": "system", "content": "lore block"},
            {"role": "system", "content": "skill guide block"},
            {"role": "user", "content": "你好"}
        ])
    );
}

#[test]
fn request_projects_image_parts_into_the_worker_contract() {
    let mut captioned = image_user_message(vec![
        AiChatMessagePart::Text {
            text: "  What is this? ".into(),
        },
        image_part("data:image/png;base64,YWJj"),
    ]);
    // The frontend sends content as the text projection of parts; an empty
    // content defers to the parts text like any native transport projection.
    captioned.content = String::new();
    let image_only = image_user_message(vec![
        image_part("data:image/png;base64,ZGVm"),
        AiChatMessagePart::Text { text: "   ".into() },
    ]);
    let value: Value = serde_json::from_slice(
        &anthropic_request_with_messages(vec![
            AiTextOnlyChatMessage {
                role: "system".into(),
                content: "system persona".into(),
                parts: Vec::new(),
            },
            message("earlier"),
            captioned,
            image_only,
        ])
        .unwrap(),
    )
    .unwrap();
    // The payload keeps z-pet's saved /v1 form; the worker applies the
    // endpoint-profile conversion before the SDK sees the root.
    assert_eq!(value["baseUrl"], "https://api.anthropic.com/v1");
    assert_eq!(value["messages"].as_array().unwrap().len(), 4);
    assert_eq!(
        value["messages"][0],
        json!({"role": "system", "content": "system persona"})
    );
    // A multimodal user turn keeps its ordered parts projection while content
    // stays the plain text projection; the worker turns parts into Pi content.
    assert_eq!(value["messages"][2]["content"], "What is this?");
    assert_eq!(
        value["messages"][2]["parts"],
        json!([
            {"type": "text", "text": "What is this?"},
            {"type": "image", "mimeType": "image/png", "data": "YWJj"}
        ])
    );
    // Image-only turns survive with empty content and whitespace text dropped.
    assert_eq!(value["messages"][3]["content"], "");
    assert_eq!(
        value["messages"][3]["parts"],
        json!([{"type": "image", "mimeType": "image/png", "data": "ZGVm"}])
    );
    assert_eq!(value["messages"][3]["role"], "user");
}

#[test]
fn request_rejects_invalid_image_shapes_before_the_worker() {
    let assistant_image = AiTextOnlyChatMessage {
        role: "assistant".into(),
        content: "history".into(),
        parts: vec![image_part("data:image/png;base64,YWJj")],
    };
    let error = anthropic_request_with_messages(vec![message("hi"), assistant_image]).unwrap_err();
    assert_eq!(error.kind, "unsupported-capability");

    // Missing data URL, wrong prefix and unsupported media type all fail early.
    for data_url in [
        None,
        Some("https://example.com/image.png"),
        Some("data:image/gif;base64,YWJj"),
    ] {
        let part = AiChatMessagePart::Image {
            attachment_id: "image-1".into(),
            media_type: "image/png".into(),
            name: "image.png".into(),
            size_bytes: 3,
            width: None,
            height: None,
            data_url: data_url.map(str::to_string),
        };
        assert!(anthropic_request_with_messages(vec![image_user_message(vec![part])]).is_err());
    }

    // Valid image parts now project onto every wire format through the worker.
    assert!(request_with_route(
        "kimi-k3",
        "test-key".into(),
        vec![image_user_message(vec![image_part(
            "data:image/png;base64,YWJj"
        )])],
        false,
        TurnToolCapabilities::default(),
        Some("https://opencode.ai/inference/go/openai/v1"),
        "",
        None,
        None,
        "openai-compatible",
        "openai-chat-completions",
        Default::default(),
    )
    .is_ok());
}

#[test]
fn request_budget_excludes_bounded_image_data() {
    // A bounded image payload larger than the whole text budget is admitted.
    let data = "A".repeat(600 * 1024);
    let big_image = AiChatMessagePart::Image {
        attachment_id: "image-1".into(),
        media_type: "image/png".into(),
        name: "image.png".into(),
        size_bytes: 600 * 1024,
        width: None,
        height: None,
        data_url: Some(format!("data:image/png;base64,{data}")),
    };
    let bytes = anthropic_request_with_messages(vec![image_user_message(vec![
        AiChatMessagePart::Text {
            text: "describe".into(),
        },
        big_image,
    ])])
    .unwrap();
    assert!(bytes.len() > MAX_REQUEST_BYTES);

    // The same text volume without images still fails the 512 KiB frame budget.
    assert!(
        anthropic_request_with_messages(vec![message(&"x".repeat(MAX_REQUEST_BYTES))]).is_err()
    );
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
    let result =
        parse_operation_output(output.as_bytes(), "auth-status-test", "auth-status").unwrap();
    assert_eq!(result["status"], "configured");

    for (request_id, operation) in [
        ("other-request", "auth-status"),
        ("auth-status-test", "probe"),
    ] {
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
        format!(
            "{ready}\n{}\n",
            json!({"version":7,"event":{"type":"tool-call","id":"tool-1","name":"read","arguments":{}}})
        ),
        format!(
            "{}\n{result}\n",
            json!({"version":7,"event":{"type":"ready","sdk":super::super::pi_runtime::SDK_VERSION,"node":"24.21.0","requestId":"op-test"}})
        ),
        format!(
            "{ready}\n{}\n",
            json!({"version":7,"event":{"type":"operation-result","requestId":"op-test","operation":"auth-status","result":{},"apiKey":"unexpected"}})
        ),
    ] {
        assert!(
            parse_operation_output(output.as_bytes(), "op-test", "auth-status").is_err(),
            "unexpected operation output accepted"
        );
    }
}

#[test]
fn hosted_session_commit_accepts_only_a_minimal_compaction_checkpoint() {
    let commit: SessionCommit = serde_json::from_value(json!({
        "file": "session_0123456789abcdef0123456789abcdef.jsonl",
        "entry": { "id": "12345678", "parentId": "87654321", "type": "compaction" }
    })).unwrap();
    assert!(valid_commit(&commit));

    let extra = serde_json::from_value::<SessionCommit>(json!({
        "file": "session_0123456789abcdef0123456789abcdef.jsonl",
        "entry": { "id": "12345678", "parentId": "87654321", "type": "compaction", "customType": "secret" }
    })).unwrap();
    assert!(!valid_commit(&extra));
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
    use super::super::loopback_tests::{delta, end, serve, sse_headers};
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
    assert_eq!(
        result,
        json!({"status":"completed","hasAssistantText":true})
    );
    let (headers, body) = server.request.recv().unwrap();
    assert!(!headers.contains("authorization:"));
    assert!(!headers.contains("must-not-be-forwarded"));
    assert_eq!(body["max_tokens"], 16);
    assert_eq!(body["model"], "fixture-model");
    assert_eq!(
        body["messages"],
        json!([{
            "role":"user", "content":"Reply with a short confirmation."
        }])
    );
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[test]
fn anthropic_and_gemini_text_routes_reach_pi_with_profile_default_roots() {
    // Official profiles resolve without an explicit base URL; z-pet's saved
    // /v1-style official roots and proxies stay on the same final endpoint.
    assert!(supports_route(
        "anthropic",
        "claude-fable-5",
        "anthropic-messages",
        None
    ));
    assert!(supports_route(
        "anthropic",
        "claude-fable-5",
        "anthropic-messages",
        Some("https://api.anthropic.com/v1")
    ));
    assert!(supports_route(
        "anthropic",
        "claude-fable-5",
        "anthropic-messages",
        Some("https://proxy.example.com/v1")
    ));
    assert!(supports_route(
        "gemini",
        "gemini-2.5-flash",
        "gemini-generate-content",
        None
    ));
    assert!(supports_route(
        "gemini",
        "gemini-2.5-flash",
        "gemini-generate-content",
        Some("https://generativelanguage.googleapis.com/v1beta")
    ));
    // Provider and protocol never cross for the branded presets, while the
    // single-model A/G overrides on compatible connections now ride Pi too.
    assert!(!supports_route(
        "anthropic",
        "claude-fable-5",
        "openai-chat-completions",
        Some("https://api.anthropic.com/v1")
    ));
    assert!(!supports_route(
        "gemini",
        "gemini-2.5-flash",
        "anthropic-messages",
        None
    ));
    assert!(supports_route(
        "openai-compatible",
        "claude-fable-5",
        "anthropic-messages",
        Some("https://proxy.example.com")
    ));
    assert!(supports_route(
        "openai-compatible",
        "gemini-2.5-flash",
        "gemini-generate-content",
        Some("https://proxy.example.com")
    ));
    // Compatible A/G overrides still require an explicit root.
    assert!(!supports_route(
        "openai-compatible",
        "claude-fable-5",
        "anthropic-messages",
        None
    ));
    assert!(!supports_route(
        "anthropic",
        "   ",
        "anthropic-messages",
        None
    ));

    let anthropic: Value = serde_json::from_slice(
        &request_with_route(
            "claude-fable-5",
            "test-key".into(),
            vec![message("hello")],
            false,
            TurnToolCapabilities::default(),
            Some("https://api.anthropic.com/v1"),
            "",
            Some("anthropic"),
            None,
            "anthropic",
            "anthropic-messages",
            Default::default(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(anthropic["providerId"], "anthropic");
    assert_eq!(anthropic["apiFormat"], "anthropic-messages");
    // The wire keeps z-pet's saved root; the worker applies the SDK conversion.
    assert_eq!(anthropic["baseUrl"], "https://api.anthropic.com/v1");

    let gemini: Value = serde_json::from_slice(
        &request_with_route(
            "gemini-2.5-flash",
            "test-key".into(),
            vec![message("hello")],
            false,
            TurnToolCapabilities::default(),
            None,
            "",
            Some("gemini"),
            None,
            "gemini",
            "gemini-generate-content",
            Default::default(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(gemini["providerId"], "gemini");
    assert_eq!(gemini["apiFormat"], "gemini-generate-content");
    assert_eq!(
        gemini["baseUrl"],
        "https://generativelanguage.googleapis.com/v1beta"
    );
}

#[tokio::test]
async fn bundled_probe_reaches_anthropic_messages_with_profile_conversion() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let server = serve(|socket| {
        sse_headers(socket);
        socket
            .write_all(
                concat!(
                    "event: message_start\r\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1\",\"role\":\"assistant\",\"usage\":{\"input_tokens\":1,\"output_tokens\":1}}}\r\n\r\n",
                    "event: content_block_start\r\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\r\n\r\n",
                    "event: content_block_delta\r\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"OK\"}}\r\n\r\n",
                    "event: content_block_stop\r\ndata: {\"type\":\"content_block_stop\",\"index\":0}\r\n\r\n",
                    "event: message_delta\r\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\",\"stop_sequence\":null},\"usage\":{\"output_tokens\":1}}\r\n\r\n",
                    "event: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n",
                )
                .as_bytes(),
            )
            .unwrap();
    });
    let result = probe(
        "probe-anthropic-loopback",
        "anthropic",
        Some("anthropic"),
        Some("anthropic-messages"),
        Some("required"),
        // The loopback URL already mirrors z-pet's saved /v1-style profile.
        &server.url,
        "claude-fixture",
        "anthropic-test-key",
    )
    .await
    .unwrap();
    assert_eq!(
        result,
        json!({"status":"completed","hasAssistantText":true})
    );
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.contains("x-api-key: anthropic-test-key"));
    assert!(!headers.contains("authorization:"));
    assert_eq!(body["max_tokens"], 16);
    // An explicit reasoning "off" would become a NaN thinking budget in the
    // Anthropic adapter; the probe must leave the field absent.
    assert!(body.get("thinking").is_none());
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[tokio::test]
async fn bundled_probe_reaches_gemini_generate_content() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let server = serve(|socket| {
        sse_headers(socket);
        socket
            .write_all(
                concat!(
                    "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"OK\"}],\"role\":\"model\"},\"index\":0}],\"usageMetadata\":{\"promptTokenCount\":1,\"candidatesTokenCount\":1,\"totalTokenCount\":2}}\r\n\r\n",
                    "data: {\"candidates\":[{\"content\":{\"parts\":[],\"role\":\"model\"},\"finishReason\":\"STOP\",\"index\":0}],\"usageMetadata\":{\"promptTokenCount\":1,\"candidatesTokenCount\":1,\"totalTokenCount\":2}}\r\n\r\n",
                )
                .as_bytes(),
            )
            .unwrap();
    });
    let result = probe(
        "probe-gemini-loopback",
        "gemini",
        Some("gemini"),
        Some("gemini-generate-content"),
        Some("required"),
        // The loopback URL carries a version path like the Gemini default root.
        &server.url,
        "gemini-fixture",
        "gemini-test-key",
    )
    .await
    .unwrap();
    assert_eq!(
        result,
        json!({"status":"completed","hasAssistantText":true})
    );
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.contains("x-goog-api-key: gemini-test-key"));
    assert!(!headers.contains("authorization:"));
    assert_eq!(body["generationConfig"]["maxOutputTokens"], 16);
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
    let error = result
        .err()
        .expect("invalid status should fail before resolve");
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
    let error = result
        .err()
        .expect("invalid probe policy should fail before resolve");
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

/// Windows 在子进程退出后会短暂保留文件句柄，删除刚启动过 worker 的临时目录
/// 需要重试，避免清理竞态把已通过的断言变成 sharing violation。
fn remove_temp_dir_with_retry(path: &std::path::Path) {
    for attempt in 0..20 {
        match std::fs::remove_dir_all(path) {
            Ok(()) => return,
            Err(error) if attempt == 19 => {
                panic!("failed to remove {}: {error}", path.display());
            }
            Err(_) => std::thread::sleep(std::time::Duration::from_millis(100)),
        }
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
        format!(
            r#"process.stdout.write('{{"version":{},"event":{{"type":"ready","sdk":"0.85.1","node":"24.0.0"}}}}\n');"#,
            WORKER_PROTOCOL_VERSION
        ),
    )
    .unwrap();
    let error = TextStream::spawn(
        Path::new("node"),
        &script,
        b"{}",
        TurnToolCapabilities::default(),
    )
    .await
    .err()
    .expect("old SDK workers must fail before a request is sent");
    assert_eq!(error.kind, "pi-ready-invalid");
    assert_eq!(error.failure_stage, "worker-start");
    remove_temp_dir_with_retry(&directory);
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
    assert!(stream.child_id().is_none());
    assert!(!stream.child_exit_status().unwrap().unwrap().success());
    assert!(stream.next_item().await.unwrap().is_none());
    assert!(stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"created","bytes":1}),
            None
        )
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
            Some("https://opencode.ai/inference/go/openai/v1")
        ),
        "Pi is the default executor on supported platforms"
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
        let mut stream = start_stream_with_route(
            model,
            key.clone(),
            vec![message("Reply with exactly OK.")],
            false,
            TurnToolCapabilities::default(),
            Some("https://opencode.ai/inference/go/openai/v1"),
            "",
            None,
            None,
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
            None,
        )
        .await
        .unwrap();
        let ready_ms = started.elapsed().as_millis();
        #[cfg(target_os = "macos")]
        {
            let output = std::process::Command::new("ps")
                .args(["-o", "rss=", "-p", &stream.child_id().unwrap().to_string()])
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
    let result = super::super::chat::ai_complete_text_chat_with_preset(
        "openai-compatible".into(),
        "deepseek-flash".into(),
        Some("openai-chat-completions".into()),
        Some(credential_ref),
        Some("required".into()),
        Some("https://opencode.ai/inference/go/openai/v1".into()),
        Some(false),
        vec![message("Reply with exactly OK.")],
        None,
        AiModelRequestOptions::default(),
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
        loopback_tests::serve,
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
                TurnToolCapabilities::default(),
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
        TurnToolCapabilities::default(),
    )
    .await
    .err()
    .unwrap();
    assert_eq!(error.kind, "pi-spawn-failed");
    assert_eq!(error.failure_stage, "worker-start");
}

/// The private Node of this checkout. The bundled file name differs per platform, so
/// a fixed macOS name would make the session worker unspawnable on Windows.
fn checkout_private_node() -> std::path::PathBuf {
    std::env::var_os("ZPET_PI_NODE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("binaries")
                .join(format!(
                    "zpet-node-{target}{extension}",
                    target = if cfg!(windows) {
                        "x86_64-pc-windows-msvc"
                    } else {
                        "aarch64-apple-darwin"
                    },
                    extension = if cfg!(windows) { ".exe" } else { "" },
                ))
        })
}

/// A hosted session turn (session worker + session binding) records the same
/// private evidence as the window path: provider request/response frames from
/// the session worker feed the trace under the attempt's request id, and the
/// turn terminal stays credential-free and readable by the diagnostics CLI.
#[tokio::test]
async fn hosted_session_turn_journal_captures_provider_frames_and_hides_the_credential() {
    use super::super::{
        chat_diagnostics::{self, ChatTrace, DiagnosticContext},
        loopback_tests::serve,
        types::AiModelRequestOptions,
    };
    use std::io::Write;
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let root = std::env::temp_dir().join(format!(
        "zpet-session-journal-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap()
    ));
    let sessions = tempfile::tempdir().unwrap();
    let server = serve(|socket| {
        let body = r#"{"error":{"message":"fixture invalid key credential-fixture-value","type":"invalid_request_error"}}"#;
        write!(socket,"HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap();
    });
    let trace = ChatTrace::at_root(
        Some(&root),
        "turn-journal-attempt",
        DiagnosticContext {
            trace_id: None,
            conversation_id: Some("session-journal".into()),
            message_id: Some("user-journal".into()),
        },
        Some("suite-journal"),
        "openai-compatible",
        "fixture-model",
    );
    let node = checkout_private_node();
    let bytes = request_with_route(
        "fixture-model",
        "credential-fixture-value".into(),
        vec![message("hosted fixture prompt")],
        false,
        TurnToolCapabilities::default(),
        Some(&server.url),
        "",
        None,
        Some("required"),
        "openai-compatible",
        "openai-chat-completions",
        AiModelRequestOptions {
            pi_session_id: Some("session-journal-fixture".into()),
            session: Some(PiSessionBinding {
                directory: sessions.path().to_path_buf(),
                file: None,
                cwd: sessions.path().to_path_buf(),
                branch_from: None,
                attempt_id: "turn-journal-attempt".into(),
                submission_id: "submission-journal".into(),
                message_id: "user-journal".into(),
                retry_of: None,
                companion: false,
            }),
            ..AiModelRequestOptions::default()
        },
    )
    .unwrap();
    let error = trace
        .scope(async {
            chat_diagnostics::register_secret("credential-fixture-value");
            let mut stream = TextStream::spawn(
                &node,
                &Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi/session-worker.mjs"),
                &bytes,
                TurnToolCapabilities::default(),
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
    assert!(!error.kind.is_empty());
    trace.finish_turn("failed", Some(&error.kind));
    drop(trace);
    let (_, sent) = server.request.recv().unwrap();
    assert!(sent.to_string().contains("hosted fixture prompt"));
    server.finish().await;
    // The session binding was honored: the session worker opened the session.
    let opened = std::fs::read_dir(sessions.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "jsonl"))
        .count();
    assert_eq!(opened, 1);
    let output = std::process::Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/read-chat-diagnostics.mjs"))
        .args([
            "--dir",
            root.to_str().unwrap(),
            "--request",
            "turn-journal-attempt",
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
    let report: Value = serde_json::from_str(&evidence).unwrap();
    let request = report["requests"][0].clone();
    assert_eq!(request["requestId"], "turn-journal-attempt");
    assert_eq!(request["sessionId"], "session-journal");
    assert_eq!(request["messageId"], "user-journal");
    assert_eq!(request["providerId"], "openai-compatible");
    assert_eq!(request["outcome"], "failed");
    for stage in ["request-start", "worker-started", "worker-ready", "request-end"] {
        assert!(
            request["stages"].as_array().unwrap().iter().any(|stage_value| stage_value == stage),
            "missing stage {stage}: {}",
            request["stages"]
        );
    }
    assert!(evidence.contains("provider.request"));
    assert!(evidence.contains("provider.response.error_body"));
    assert!(evidence.contains("modelTurn"));
    assert!(evidence.contains("hosted fixture prompt"));
    assert!(!evidence.contains("credential-fixture-value"));
    std::fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn hosted_stop_during_handshake_confirms_worker_exit() {
    let directory = tempfile::tempdir().unwrap();
    let script = directory.path().join("stall-ready.mjs");
    let pid_path = directory.path().join("worker.pid");
    std::fs::write(
        &script,
        r#"
import {writeFileSync} from 'node:fs';
writeFileSync('worker.pid', String(process.pid));
setInterval(() => {}, 1000);
"#,
    )
    .unwrap();
    let (sender, mut cancel) = tokio::sync::watch::channel(false);
    let (result, pid) = tokio::time::timeout(Duration::from_secs(5), async {
        tokio::join!(
            start_observed_stream(
                Path::new("node"),
                &script,
                b"{}",
                TurnToolCapabilities::default(),
                &mut cancel
            ),
            async {
                let pid = loop {
                    if let Ok(contents) = std::fs::read_to_string(&pid_path) {
                        if let Ok(pid) = contents.parse::<i32>() {
                            break pid;
                        }
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                };
                sender.send(true).unwrap();
                pid
            },
        )
    })
    .await
    .expect("stop should settle a stalled handshake");
    assert_eq!(result.err().unwrap().kind, "cancelled");
    assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
    assert_eq!(
        std::io::Error::last_os_error().raw_os_error(),
        Some(libc::ESRCH)
    );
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
const emit=event=>process.stdout.write(JSON.stringify({version:__WPV__,event})+'\n');
emit({type:'ready',sdk:'1.5.2',node:'24.0.0'});
const args=JSON.parse((await lines.next()).value);
for(let i=1;i<=9;i++){
  emit({type:'tool-call',id:`tool-${i}`,name:'web_search',arguments:args});
  const result=await lines.next(); if(result.done) process.exit(0);
}
emit({type:'text-delta',delta:'done'});emit({type:'completed'});process.stdin.destroy();
"#
        .replace("__WPV__", &WORKER_PROTOCOL_VERSION.to_string()),
    )
    .unwrap();
    let stream = TextStream::spawn(
        Path::new("node"),
        &script,
        &serde_json::to_vec(&arguments).unwrap(),
        TurnToolCapabilities {
            file_tools: enabled,
            ..Default::default()
        },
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
                None,
            )
            .await
            .unwrap();
    }
    assert!(stream.next_item().await.is_err());
    stream.cancel().await;
    std::fs::remove_dir_all(directory).unwrap();
    let (mut stream, directory) = search_fixture(json!({"query":"hello"}), true).await;
    stream.set_file_tool_count(MAX_WORK_CALLS - 1);
    assert!(matches!(
        stream.next_item().await.unwrap(),
        Some(StreamItem::SearchToolCall { .. })
    ));
    assert!(stream
        .reply_tool(
            "tool-1",
            json!({"ok":true,"code":"ok","content":"fake success"}),
            None,
        )
        .await
        .is_err());
    stream
        .reply_tool(
            "tool-1",
            json!({"ok":false,"code":"search-unavailable"}),
            None,
        )
        .await
        .unwrap();
    assert!(stream.next_item().await.is_err());
    stream.cancel().await;
    std::fs::remove_dir_all(directory).unwrap();
}
#[test]
fn request_advertises_tool_families_for_owned_assistant_tasks() {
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
        assert_eq!(parsed["version"], WORKER_PROTOCOL_VERSION);
        assert_eq!(parsed["webSearch"], enabled);
        assert_eq!(parsed["fileTools"], enabled);
        assert_eq!(parsed["appTools"], false);
        assert_eq!(parsed["imageTools"], false);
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

#[test]
fn route_request_preserves_explicit_responses_and_no_tool_title_boundary() {
    for (provider, preset, format) in [
        (
            "openai-compatible",
            "custom-openai-compatible",
            "openai-responses",
        ),
        ("openai", "openai", "openai-responses"),
        ("openai", "openai", "openai-chat-completions"),
        ("openrouter", "openrouter", "openai-chat-completions"),
    ] {
        let payload: Value = serde_json::from_slice(
            &request_with_route(
                "exact-model-id",
                "connection-key".into(),
                vec![message("Generate a title")],
                false,
                TurnToolCapabilities::default(),
                Some("https://example.test/v1/responses"),
                "",
                Some(preset),
                Some("required"),
                provider,
                format,
                Default::default(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(payload["providerId"], provider);
        assert_eq!(payload["apiFormat"], format);
        assert_eq!(payload["servicePresetId"], preset);
        assert_eq!(payload["baseUrl"], "https://example.test/v1");
        assert_eq!(payload["model"], "exact-model-id");
        assert_eq!(payload["assistantContext"], "");
        for capability in ["fileTools", "webSearch", "petFeedback", "appTools"] {
            assert_eq!(payload[capability], false);
        }
    }
    // The retired SDK adapter format no longer routes; A/G single-model
    // overrides on compatible connections now ride Pi as well.
    assert!(!supports_route(
        "openai-compatible",
        "fixture",
        "ai-sdk-adapter-fallback",
        Some("https://example.test/v1")
    ));
    for format in ["anthropic-messages", "gemini-generate-content"] {
        assert!(supports_route(
            "openai-compatible",
            "fixture",
            format,
            Some("https://example.test/v1")
        ));
    }
}

/// The session binding marks the suite's main chat with `companion: true` and
/// nothing else (ZP-2026-0226): an independent conversation carries no key,
/// which the worker reads as compaction by model window. Both ride v14.
#[test]
fn session_binding_marks_only_the_main_chat_for_capacity_based_compaction() {
    use super::super::types::AiModelRequestOptions;
    let sessions = tempfile::tempdir().unwrap();
    let binding = |companion: bool| PiSessionBinding {
        directory: sessions.path().to_path_buf(),
        file: None,
        cwd: sessions.path().to_path_buf(),
        branch_from: None,
        attempt_id: "turn-companion-attempt".into(),
        submission_id: "submission-companion".into(),
        message_id: "user-companion".into(),
        retry_of: None,
        companion,
    };
    let payload = |session: PiSessionBinding, question: &str| {
        let bytes = request_with_route(
            "fixture-model",
            "credential-fixture-value".into(),
            vec![message(question)],
            false,
            TurnToolCapabilities::default(),
            Some("https://api.example.com/v1"),
            "",
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            AiModelRequestOptions {
                pi_session_id: Some("session-companion-fixture".into()),
                session: Some(session),
                desktop_observation: Some("追蝴蝶".into()),
                ..AiModelRequestOptions::default()
            },
        )
        .unwrap();
        serde_json::from_slice::<Value>(&bytes).unwrap()
    };
    let main_chat = payload(binding(true), "怎么啦？");
    assert_eq!(main_chat["desktopObservation"], "追蝴蝶");
    assert_eq!(
        main_chat["messages"],
        json!([{"role":"user","content":"怎么啦？"}])
    );
    let overhead = serde_json::to_vec(&main_chat).unwrap().len() - "怎么啦？".len();
    let large_question = "a".repeat(MAX_REQUEST_BYTES + 1 - overhead);
    let tight = payload(binding(true), &large_question);
    assert!(tight.get("desktopObservation").is_none());
    assert_eq!(tight["messages"][0]["content"], large_question);
    let mut retry = binding(true);
    retry.retry_of = Some("previous-attempt".into());
    assert!(payload(retry, "怎么啦？")
        .get("desktopObservation")
        .is_none());
    for field in ["desktopObservation", "touchReply"] {
        assert!(serde_json::from_value::<AiModelRequestOptions>(json!({(field): true})).is_err());
    }
    assert_eq!(main_chat["version"], 14);
    assert_eq!(main_chat["piSessionId"], "session-companion-fixture");
    assert_eq!(main_chat["session"]["companion"], true);
    // The mark leaves every other binding field as it was.
    assert_eq!(main_chat["session"]["id"], "session-companion-fixture");
    assert_eq!(
        main_chat["session"]["dir"],
        sessions.path().to_str().unwrap()
    );
    assert!(main_chat["session"]["branchFrom"].is_null());
    assert!(main_chat["session"].get("file").is_none());
    assert_eq!(
        main_chat["session"]["attempt"]["attemptId"],
        "turn-companion-attempt"
    );
    let independent = payload(binding(false), "怎么啦？");
    assert!(independent.get("desktopObservation").is_none());
    assert_eq!(independent["version"], 14);
    let session = independent["session"].as_object().unwrap();
    assert!(session.get("companion").is_none());
    // dir, cwd, id, branchFrom and attempt: no sixth key stands in for the mark.
    assert_eq!(session.len(), 5);
}

fn operation_fixture(mode: &str) -> (tempfile::TempDir, std::path::PathBuf) {
    let directory = tempfile::tempdir().unwrap();
    let script = directory.path().join("operation.mjs");
    let source = r#"
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./pid', import.meta.url), String(process.pid));
const mode = MODE;
const ready = { version: 7, event: { type:'ready', sdk:'1.5.2', node:'24.21.0' } };
const emit = value => process.stdout.write(JSON.stringify(value)+'\n');
if (mode === 'no-ready') { setInterval(()=>{},1000); }
else {
  if (mode === 'bad-ready') ready.version = 6;
  emit(ready);
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  writeFileSync(new URL('./received', import.meta.url), input);
  const request = JSON.parse(input);
  if (process.env.ZPET_CHAT_DIAGNOSTICS === 'detailed') {
    process.stderr.write(JSON.stringify({stage:'provider.request',detail:{apiKey:request.apiKey,body:{input:'private-operation-context '+request.apiKey,max_output_tokens:16}}})+'\n');
    process.stderr.write(JSON.stringify({stage:'provider.response',detail:{status:401,body:'private failure '+request.apiKey}})+'\n');
  }
  const result = {version:7,event:{type:'operation-result',requestId:request.requestId,operation:request.operation,result:{status:'completed',hasAssistantText:true}}};
  if (mode === 'stall') { setInterval(()=>{},1000); }
  else if (mode === 'oversized') { process.stdout.write('X'.repeat(140000)); setInterval(()=>{},1000); }
  else if (mode === 'eof') { process.exitCode = 0; }
  else if (mode === 'wrong-request') { result.event.requestId='foreign'; emit(result); }
  else if (mode === 'extra-terminal') { emit(result); emit(result); }
  else if (mode === 'wrong-exit') { emit(result); process.exitCode=1; }
  else if (mode === 'unauthorized') { emit({version:7,event:{type:'error',requestId:request.requestId,operation:request.operation,kind:'invalid-credential',status:401}}); process.exitCode=1; }
  else { emit(result); }
}
"#;
    std::fs::write(
        &script,
        source.replace("MODE", &serde_json::to_string(mode).unwrap()),
    )
    .unwrap();
    (directory, script)
}

fn journal_rows(root: &Path) -> (String, Vec<Value>) {
    let run = std::fs::read_dir(root)
        .unwrap()
        .filter_map(Result::ok)
        .find(|entry| entry.file_name().to_string_lossy().starts_with("run-"))
        .unwrap();
    let file = std::fs::read_dir(run.path())
        .unwrap()
        .filter_map(Result::ok)
        .find(|entry| {
            entry
                .path()
                .extension()
                .is_some_and(|value| value == "jsonl")
        })
        .unwrap();
    let raw = std::fs::read_to_string(file.path()).unwrap();
    let rows = raw
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    (raw, rows)
}

#[tokio::test]
async fn operation_diagnostics_capture_private_evidence_and_redact_key_before_terminal() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let (directory, script) = operation_fixture("unauthorized");
    let trace_root = directory.path().join("diagnostics");
    let trace = chat_diagnostics::ChatTrace::at_root(
        Some(&trace_root),
        "probe-diagnostic",
        Default::default(),
        None,
        "openai-compatible",
        "fixture",
    );
    let result = trace.scope(run_operation_worker_at(
        Path::new("node"), &script, "probe-diagnostic", "probe",
        json!({"requestId":"probe-diagnostic","operation":"probe","apiKey":"arbitrary-private-key"}),
    )).await;
    trace.finish_operation(&result);
    let error = result.unwrap_err();
    assert_eq!(error.kind, "invalid-credential");
    assert_eq!(error.status_code, Some(401));
    let (raw, rows) = journal_rows(&trace_root);
    assert!(!raw.contains("arbitrary-private-key"));
    assert!(raw.contains("private-operation-context"));
    assert!(rows
        .iter()
        .any(|row| row["stage"] == "worker-diagnostic"
            && row["data"]["stage"] == "provider.response"));
    assert!(rows
        .iter()
        .all(|row| row["requestId"] == "probe-diagnostic"));
    assert_eq!(rows.last().unwrap()["stage"], "request-end");
    assert_eq!(rows.last().unwrap()["data"]["statusCode"], 401);
    assert_eq!(rows.last().unwrap()["data"]["outcome"], "failed");
    let public = serde_json::to_string(
        &crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(500)),
    )
    .unwrap();
    for private in [
        "arbitrary-private-key",
        "private-operation-context",
        "private failure",
    ] {
        assert!(!public.contains(private));
    }
}

#[tokio::test]
async fn operation_lifecycle_rejects_invalid_ready_identity_terminal_exit_and_eof() {
    for mode in [
        "bad-ready",
        "wrong-request",
        "extra-terminal",
        "wrong-exit",
        "eof",
        "oversized",
    ] {
        let (directory, script) = operation_fixture(mode);
        let result = tokio::time::timeout(
            Duration::from_secs(3),
            run_operation_worker_at(
                Path::new("node"),
                &script,
                "operation-test",
                "probe",
                json!({"requestId":"operation-test","operation":"probe","apiKey":"private-key"}),
            ),
        )
        .await
        .expect("invalid output must fail without waiting for the operation timeout");
        assert_eq!(result.unwrap_err().kind, "pi-frame-invalid", "{mode}");
        if mode == "bad-ready" {
            assert!(!directory.path().join("received").exists());
        }
        #[cfg(unix)]
        {
            let pid: u32 = std::fs::read_to_string(directory.path().join("pid"))
                .unwrap()
                .parse()
                .unwrap();
            assert_process_reaped(pid).await;
        }
    }
}

#[cfg(unix)]
#[tokio::test]
async fn dropped_operation_kills_and_reaps_worker_before_and_after_ready() {
    for mode in ["no-ready", "stall"] {
        let (directory, script) = operation_fixture(mode);
        let pending = tokio::spawn(async move {
            run_operation_worker_at(
                Path::new("node"),
                &script,
                "cancel-test",
                "probe",
                json!({"requestId":"cancel-test","operation":"probe"}),
            )
            .await
        });
        let pid_path = directory.path().join("pid");
        let pid = tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                if let Ok(pid) = std::fs::read_to_string(&pid_path) {
                    break pid.parse::<u32>().unwrap();
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        pending.abort();
        let _ = pending.await;
        assert_process_reaped(pid).await;
    }
}

pub(crate) fn responses_stream(text: &str, terminal: bool) -> String {
    let item = json!({"type":"message","id":"msg_host","role":"assistant","status":"completed",
        "content":[{"type":"output_text","text":text,"annotations":[]}]});
    let mut events = vec![
        json!({"type":"response.created","response":{"id":"resp_host","status":"in_progress"}}),
        json!({"type":"response.output_item.added","output_index":0,"item":{"type":"message","id":"msg_host","role":"assistant","status":"in_progress","content":[]}}),
        json!({"type":"response.output_text.delta","output_index":0,"content_index":0,"delta":text}),
        json!({"type":"response.output_item.done","output_index":0,"item":item}),
    ];
    if terminal {
        events.push(json!({"type":"response.completed","response":{"id":"resp_host","status":"completed","output":[item]}}));
    }
    events
        .into_iter()
        .map(|event| format!("data: {event}\n\n"))
        .collect()
}

#[tokio::test]
async fn analyze_image_sub_request_sends_bounded_pixels_and_returns_text() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use super::super::loopback_tests::{delta, end, serve, sse_headers};
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let server = serve(|socket| {
        sse_headers(socket);
        socket
            .write_all(format!("{}{}", delta("图中是一只猫。"), end()).as_bytes())
            .unwrap();
    });
    // A tiny real PNG so the payload mirrors the broker-delivered bytes.
    let png = image::RgbImage::from_fn(4, 4, |x, _| image::Rgb([(x * 60) as u8, 128, 200]));
    let mut png_bytes = Vec::new();
    image::DynamicImage::ImageRgb8(png)
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    let payload = crate::commands::assistant::ImagePayload {
        mime_type: "image/png".into(),
        base64: {
            use base64::Engine as _;
            base64::engine::general_purpose::STANDARD.encode(&png_bytes)
        },
    };
    let route = ImageAnalysisRoute {
        provider_id: "openai-compatible".into(),
        model_id: "vision-fixture".into(),
        api_format: "openai-chat-completions".into(),
        base_url: Some(server.url.clone()),
        service_preset_id: None,
        credential_policy: Some("none".into()),
        credential_ref: None,
    };
    let (_sender, mut cancel) = tokio::sync::watch::channel(false);
    let analysis = analyze_image_with_route(
        &route.freeze(),
        "analysis-request",
        "图里是什么",
        &payload,
        png_bytes.len() as u64,
        &mut cancel,
    )
    .await
    .unwrap();
    assert_eq!(analysis, "图中是一只猫。");
    let (headers, body) = server.request.recv().unwrap();
    assert!(
        headers.starts_with("post /v1/chat/completions "),
        "{headers}"
    );
    assert!(!headers.contains("authorization:"));
    assert_eq!(body["model"], "vision-fixture");
    assert!(
        body.to_string().contains("data:image/png;base64,"),
        "the sub-request must carry the bounded image"
    );
    server.finish().await;
}

#[tokio::test]
async fn bundled_responses_stream_title_probe_and_auth_share_explicit_route() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use super::super::loopback_tests::{serve_requests, sse_headers};
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    let server = serve_requests(3, |_, socket| {
        sse_headers(socket);
        socket
            .write_all(responses_stream("你好 😊", true).as_bytes())
            .unwrap();
    });
    let base = format!("{}/responses", server.url);
    let mut stream = start_stream_with_route(
        "model/exact-id",
        "private-responses-key".into(),
        vec![message("你好")],
        false,
        TurnToolCapabilities::default(),
        Some(&base),
        "",
        Some("custom-openai-compatible"),
        Some("required"),
        "openai-compatible",
        "openai-responses",
        AiModelRequestOptions {
            context_window: Some(400_000),
            max_output_tokens: Some(48_000),
            ..AiModelRequestOptions::default()
        },
        None,
    )
    .await
    .unwrap();
    let mut text = String::new();
    while let Some(delta) = stream.next_text().await.unwrap() {
        text.push_str(&delta);
    }
    assert_eq!(text, "你好 😊");
    let title = complete_text_chat_with_route(
        vec!["private-responses-key".into()],
        "model/exact-id",
        vec![message("Generate a title")],
        false,
        Some(&base),
        Some("custom-openai-compatible"),
        Some("required"),
        "openai-compatible",
        "openai-responses",
        AiModelRequestOptions {
            reasoning_toggle: Some(false),
            reasoning_profile: Some(json!({
                "source": "manual",
                "capability": "supported",
                "control": "toggle",
                "modelId": "model/exact-id",
                "apiFormat": "openai-responses",
                "servicePresetId": "custom-openai-compatible",
                "endpointProfile": "custom-compatible",
                "baseURL": server.url,
                "requestMapping": { "toggle": { "path": "reasoning.enabled", "values": { "off": false } } }
            })),
            ..AiModelRequestOptions::default()
        },
    )
    .await
    .unwrap();
    assert_eq!(title.text, "你好 😊");
    assert!(title.pet_action_suggestions.is_empty());
    let probe_result = probe(
        "responses-probe",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("openai-responses"),
        Some("none"),
        &base,
        "model/exact-id",
        "not-forwarded",
    )
    .await
    .unwrap();
    assert_eq!(
        probe_result,
        json!({"status":"completed","hasAssistantText":true})
    );
    for index in 0..3 {
        let (headers, body) = server.request.recv().unwrap();
        assert!(headers.starts_with("post /v1/responses "), "{headers}");
        assert!(!headers.contains("not-forwarded"));
        assert_eq!(
            headers.contains("authorization: bearer private-responses-key"),
            index < 2
        );
        assert_eq!(body["model"], "model/exact-id");
        assert_eq!(
            body["max_output_tokens"],
            match index {
                0 => 48_000,
                1 => 32_000,
                _ => 16,
            }
        );
        assert!(body["tools"].as_array().map_or(true, Vec::is_empty));
        assert!(!body.to_string().contains("suggest_pet_action"));
        if index == 1 {
            assert_eq!(body["reasoning"], json!({"enabled": false}));
        } else {
            assert!(body.get("reasoning").is_none());
        }
        if index == 2 {
            assert!(body
                .to_string()
                .contains("Reply with a short confirmation."));
            assert!(!body.to_string().contains("Generate a title"));
        }
    }
    server.finish().await;
    let auth = auth_status(
        "responses-auth",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("openai-responses"),
        Some(&base),
        Some("model/exact-id"),
        "required",
        "configured",
        Some("private-responses-key"),
    )
    .await
    .unwrap();
    assert_eq!(auth["status"], "configured");
    assert_eq!(auth["binding"]["api"], "openai-responses");
    assert!(!auth.to_string().contains("private-responses-key"));
}

#[tokio::test]
async fn bundled_single_model_ag_overrides_share_the_compatible_connection_route() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use super::super::loopback_tests::{serve_requests, sse_headers};
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    // A compatible connection keeps its identity and credentials while a single
    // model overrides the wire protocol; chat and probe share that one route.
    let anthropic = serve_requests(2, |_, socket| {
        sse_headers(socket);
        socket
            .write_all(
                concat!(
                    "event: message_start\r\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1\",\"role\":\"assistant\",\"usage\":{\"input_tokens\":1,\"output_tokens\":1}}}\r\n\r\n",
                    "event: content_block_start\r\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\r\n\r\n",
                    "event: content_block_delta\r\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"OK\"}}\r\n\r\n",
                    "event: content_block_stop\r\ndata: {\"type\":\"content_block_stop\",\"index\":0}\r\n\r\n",
                    "event: message_delta\r\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\",\"stop_sequence\":null},\"usage\":{\"output_tokens\":1}}\r\n\r\n",
                    "event: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n",
                )
                .as_bytes(),
            )
            .unwrap();
    });
    let mut stream = start_stream_with_route(
        "claude-fixture",
        "private-ag-key".into(),
        vec![message("hello")],
        false,
        TurnToolCapabilities::default(),
        // The loopback URL mirrors z-pet's saved /v1-style profile root.
        Some(&anthropic.url),
        "",
        Some("custom-openai-compatible"),
        Some("required"),
        "openai-compatible",
        "anthropic-messages",
        Default::default(),
        None,
    )
    .await
    .unwrap();
    let mut text = String::new();
    while let Some(delta) = stream.next_text().await.unwrap() {
        text.push_str(&delta);
    }
    assert_eq!(text, "OK");
    let probe_result = probe(
        "ag-anthropic-probe",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("anthropic-messages"),
        Some("required"),
        &anthropic.url,
        "claude-fixture",
        "private-ag-key",
    )
    .await
    .unwrap();
    assert_eq!(
        probe_result,
        json!({"status":"completed","hasAssistantText":true})
    );
    for index in 0..2 {
        let (headers, body) = anthropic.request.recv().unwrap();
        assert!(headers.starts_with("post /v1/messages"), "{headers}");
        assert!(headers.contains("x-api-key: private-ag-key"));
        assert!(!headers.contains("authorization:"));
        assert_eq!(body["model"], "claude-fixture");
        assert_eq!(body["max_tokens"], if index == 1 { 16 } else { 32_000 });
        if index == 1 {
            // An explicit reasoning "off" would become a NaN thinking budget.
            assert!(body.get("thinking").is_none());
        }
    }
    anthropic.finish().await;

    let gemini = serve_requests(2, |_, socket| {
        sse_headers(socket);
        socket
            .write_all(
                concat!(
                    "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"OK\"}],\"role\":\"model\"},\"index\":0}],\"usageMetadata\":{\"promptTokenCount\":1,\"candidatesTokenCount\":1,\"totalTokenCount\":2}}\r\n\r\n",
                    "data: {\"candidates\":[{\"content\":{\"parts\":[],\"role\":\"model\"},\"finishReason\":\"STOP\",\"index\":0}],\"usageMetadata\":{\"promptTokenCount\":1,\"candidatesTokenCount\":1,\"totalTokenCount\":2}}\r\n\r\n",
                )
                .as_bytes(),
            )
            .unwrap();
    });
    let mut stream = start_stream_with_route(
        "gemini-fixture",
        "private-ag-key".into(),
        vec![message("hello")],
        false,
        TurnToolCapabilities::default(),
        Some(&gemini.url),
        "",
        Some("custom-openai-compatible"),
        Some("required"),
        "openai-compatible",
        "gemini-generate-content",
        Default::default(),
        None,
    )
    .await
    .unwrap();
    let mut text = String::new();
    while let Some(delta) = stream.next_text().await.unwrap() {
        text.push_str(&delta);
    }
    assert_eq!(text, "OK");
    let probe_result = probe(
        "ag-gemini-probe",
        "openai-compatible",
        Some("custom-openai-compatible"),
        Some("gemini-generate-content"),
        Some("required"),
        &gemini.url,
        "gemini-fixture",
        "private-ag-key",
    )
    .await
    .unwrap();
    assert_eq!(
        probe_result,
        json!({"status":"completed","hasAssistantText":true})
    );
    for index in 0..2 {
        let (headers, body) = gemini.request.recv().unwrap();
        assert!(
            headers.starts_with("post /v1/models/gemini-fixture:streamgeneratecontent"),
            "{headers}"
        );
        assert!(headers.contains("x-goog-api-key: private-ag-key"));
        assert!(!headers.contains("authorization:"));
        assert_eq!(
            body["generationConfig"]["maxOutputTokens"],
            if index == 1 { 16 } else { 32_000 }
        );
    }
    gemini.finish().await;
}

#[tokio::test]
async fn bundled_responses_probe_rejects_missing_terminal_and_preserves_401() {
    if !super::super::pi_runtime::supported_platform() {
        return;
    }
    use super::super::loopback_tests::{serve, sse_headers};
    use std::io::Write;
    super::super::pi_runtime::use_test_resources(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    for unauthorized in [false, true] {
        let server = serve(move |socket| {
            if unauthorized {
                let body = r#"{"error":{"message":"private provider error"}}"#;
                write!(socket, "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
            } else {
                sse_headers(socket);
                socket
                    .write_all(responses_stream("partial", false).as_bytes())
                    .unwrap();
            }
        });
        let error = probe(
            "responses-failed",
            "openai-compatible",
            Some("custom-openai-compatible"),
            Some("openai-responses"),
            Some("required"),
            &server.url,
            "model/exact-id",
            "private-key",
        )
        .await
        .unwrap_err();
        assert_eq!(
            error.kind,
            if unauthorized {
                "invalid-credential"
            } else {
                "provider-unavailable"
            }
        );
        assert_eq!(
            error.status_code,
            if unauthorized { Some(401) } else { None }
        );
        assert!(!error.kind.contains("private"));
        let (_, body) = server.request.recv().unwrap();
        assert_eq!(body["max_output_tokens"], 16);
        server.finish().await;
    }
}

#[cfg(unix)]
#[tokio::test]
async fn operation_ready_and_execution_deadlines_reap_worker() {
    for (mode, operation, stage) in [
        ("no-ready", "auth-status", "worker-start"),
        ("stall", "auth-status", "worker-execution"),
    ] {
        let (directory, script) = operation_fixture(mode);
        let result = tokio::time::timeout(
            Duration::from_secs(7),
            run_operation_worker_at(
                Path::new("node"),
                &script,
                "deadline-test",
                operation,
                json!({"requestId":"deadline-test","operation":operation}),
            ),
        )
        .await
        .unwrap();
        let error = result.unwrap_err();
        assert_eq!(error.kind, "request-timeout");
        assert_eq!(error.failure_stage, stage);
        let pid = std::fs::read_to_string(directory.path().join("pid"))
            .unwrap()
            .parse()
            .unwrap();
        assert_process_reaped(pid).await;
    }
}

#[tokio::test]
async fn metadata_only_operation_does_not_enable_worker_body_capture() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let (_directory, script) = operation_fixture("unauthorized");
    let trace = chat_diagnostics::ChatTrace::at_root(
        None,
        "operation-no-body",
        Default::default(),
        None,
        "p",
        "m",
    );
    let result = trace.scope(run_operation_worker_at(Path::new("node"), &script, "operation-no-body", "probe",
        json!({"requestId":"operation-no-body","operation":"probe","apiKey":"never-public-key"}))).await;
    trace.finish_operation(&result);
    assert_eq!(result.unwrap_err().status_code, Some(401));
    let public = serde_json::to_string(
        &crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(500)),
    )
    .unwrap();
    assert!(public.contains("operation-no-body"));
    assert!(!public.contains("never-public-key"));
    assert!(!public.contains("private-operation-context"));
    assert!(!public.contains("private failure"));
}
