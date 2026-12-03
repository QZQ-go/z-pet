use super::*;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use std::{collections::HashMap, fs, path::PathBuf};

static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);
const TEST_IMAGE_DATA_URL: &str = "data:image/png;base64,c2tldGNo";

fn create_test_root() -> PathBuf {
    let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let unique_name = format!(
        "z-pet-test-{}-{}-{}",
        std::process::id(),
        counter,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time should be after unix epoch")
            .as_nanos()
    );
    let root = std::env::temp_dir().join(unique_name);
    fs::create_dir_all(&root).expect("test root should be created");
    root
}

fn test_image_part(index: usize) -> AiChatMessagePart {
    AiChatMessagePart::Image {
        attachment_id: format!("attachment-{}", index),
        media_type: "image/png".to_string(),
        name: format!("sketch-{}.png", index),
        size_bytes: 6,
        width: Some(640),
        height: Some(480),
        data_url: Some(TEST_IMAGE_DATA_URL.to_string()),
    }
}

#[test]
fn native_api_format_resolver_tracks_provider_preset_defaults() {
    // ZP-2026-0129 default switch: the unset/legacy SDK adapter format is gone.
    // OpenAI resolves to Responses, OpenRouter keeps Chat Completions, and
    // legacy adapter-fallback inputs normalize to the provider's own protocol.
    let cases = [
        ("openai", None, "openai-responses"),
        (
            "openai",
            Some("openai-chat-completions"),
            "openai-chat-completions",
        ),
        ("openai", Some("openai-responses"), "openai-responses"),
        ("openrouter", None, "openai-chat-completions"),
        ("openai-compatible", None, "openai-responses"),
        (
            "openai-compatible",
            Some("openai-chat-completions"),
            "openai-chat-completions",
        ),
        (
            "openai-compatible",
            Some("anthropic-messages"),
            "anthropic-messages",
        ),
        (
            "openai-compatible",
            Some("gemini-generate-content"),
            "gemini-generate-content",
        ),
        ("anthropic", None, "anthropic-messages"),
        (
            "anthropic",
            Some("ai-sdk-adapter-fallback"),
            "anthropic-messages",
        ),
        ("gemini", None, "gemini-generate-content"),
        (
            "gemini",
            Some("ai-sdk-adapter-fallback"),
            "gemini-generate-content",
        ),
    ];

    for (provider_id, requested_api_format, expected_api_format) in cases {
        assert_eq!(
            resolve_native_ai_api_format(provider_id, requested_api_format.map(str::to_string),),
            expected_api_format
        );
    }
}

#[test]
fn openai_compatible_base_url_accepts_full_endpoint_urls() {
    assert_eq!(
        normalize_openai_compatible_base_url(Some(
            "https://api.example.com/v1/chat/completions".to_string()
        )),
        Some("https://api.example.com/v1".to_string())
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some(
            "https://api.example.com/v1/responses/".to_string()
        )),
        Some("https://api.example.com/v1".to_string())
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some("https://api.example.com/v1/models".to_string())),
        Some("https://api.example.com/v1".to_string())
    );
}

#[test]
fn openai_compatible_base_url_requires_an_explicit_root() {
    assert_eq!(normalize_openai_compatible_base_url(None), None);
    assert_eq!(
        normalize_openai_compatible_base_url(Some("".to_string())),
        None
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some("   ".to_string())),
        None
    );
    assert_eq!(redact_ai_connection_base_url(None), None);
    assert_eq!(
        resolve_ai_models_base_url("openai", None).as_deref(),
        Some("https://api.openai.com/v1")
    );
    assert_eq!(
        resolve_ai_models_base_url("openrouter", None).as_deref(),
        Some("https://openrouter.ai/api/v1")
    );
    assert_eq!(resolve_ai_models_base_url("openai-compatible", None), None);
}

#[test]
fn openai_compatible_base_url_rejects_embedded_credentials_and_url_suffixes() {
    for value in [
        "https://user:pass@api.example.com/v1",
        "https://api.example.com/v1?api_key=secret",
        "https://api.example.com/v1#responses",
    ] {
        assert_eq!(
            normalize_openai_compatible_base_url(Some(value.to_string())),
            None,
            "unsafe API root must be rejected: {value}"
        );
    }
}

#[test]
fn openai_compatible_route_missing_base_url_guard_covers_both_openai_formats() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        assert!(openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            None
        ));
        assert!(openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            Some("   ")
        ));
        assert!(!openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            Some("https://api.example.com/v1")
        ));
    }
    // Other routes keep their own official defaults and are not affected.
    assert!(!openai_compatible_route_missing_base_url(
        "openai-compatible",
        "anthropic-messages",
        None
    ));
    assert!(!openai_compatible_route_missing_base_url(
        "anthropic",
        "anthropic-messages",
        None
    ));
    assert!(!openai_compatible_route_missing_base_url(
        "gemini",
        "gemini-generate-content",
        None
    ));
}

#[test]
fn native_chat_without_openai_base_url_fails_with_missing_base_url() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        let result = tauri::async_runtime::block_on(ai_complete_text_chat(
            "openai-compatible".to_string(),
            "llama3.2".to_string(),
            Some(api_format.to_string()),
            None,
            Some("none".to_string()),
            None,
            Some(false),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        ));

        let error = result.expect_err("missing root should fail before any request");
        assert_eq!(error.kind, "missing-base-url");
        assert_eq!(error.source, "native-runner");
        assert_eq!(
            error.diagnostic_summary.cause_code,
            Some("missing-base-url".to_string())
        );
        assert_eq!(error.diagnostic_summary.base_url_origin, None);
    }
}

#[test]
fn connection_test_without_openai_base_url_reports_missing_base_url() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        let diagnostic = tauri::async_runtime::block_on(connection_tests::ai_test_connection(
            "openai-compatible".to_string(),
            "llama3.2".to_string(),
            Some(api_format.to_string()),
            None,
            Some("none".to_string()),
            None,
            None,
        ))
        .expect("connection test should return a diagnostic");

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.error_kind, Some("missing-base-url".to_string()));
        assert_eq!(diagnostic.status_code, None);
        assert_eq!(diagnostic.base_url, None);
    }
}

#[test]
fn connection_test_diagnostic_summary_keeps_route_facts_without_secret_payload() {
    let diagnostic = AiConnectionDiagnostic {
        ok: false,
        provider_id: "openai-compatible".to_string(),
        model_id: "fixture-model".to_string(),
        base_url: Some("https://api.example.test/v1".to_string()),
        api_format: "openai-chat-completions".to_string(),
        endpoint_kind: "chat-completions".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(401),
        error_kind: Some("invalid-credential".to_string()),
    };
    let payload = super::connection_test_diagnostic_payload(
        &diagnostic,
        serde_json::json!({
            "credentialPolicy": "required",
            "hasCredentialRef": true,
            "hasBaseUrl": true,
            "servicePresetId": "openai",
            "apiKey": "must-not-be-captured",
        }),
        12,
    );

    assert_eq!(payload["result"], "error");
    assert_eq!(payload["statusCode"], 401);
    assert_eq!(payload["errorKind"], "invalid-credential");
    assert_eq!(payload["servicePresetId"], "openai");
    assert!(payload.get("apiKey").is_none());
    assert!(!serde_json::to_string(&payload)
        .unwrap()
        .contains("must-not-be-captured"));
}

#[test]
fn model_discovery_without_openai_compatible_base_url_reports_missing_base_url() {
    let result = tauri::async_runtime::block_on(discover_openai_models(
        String::new(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        None,
        "/models".to_string(),
    ));

    assert!(!result.ok);
    assert_eq!(result.error_kind, Some("missing-base-url".to_string()));
    assert_eq!(result.status_code, None);
    assert_eq!(result.models.len(), 0);
}

#[test]
fn model_discovery_timestamps_use_iso8601_utc() {
    // ZP-2026-0088：lastSeenAt 使用 ISO 8601 UTC；前端不再需要理解 "unix:" 前缀。
    let stamp = current_timestamp_string();
    assert!(stamp.ends_with(".000Z"));
    assert_eq!(stamp.len(), "yyyy-mm-ddThh:mm:ss.mmmZ".len());
    assert!(stamp.starts_with("20"));
}

#[test]
fn openai_models_response_parser_dedupes_and_keeps_safe_metadata() {
    let body = serde_json::json!({
        "data": [
            {
                "id": "openai/gpt-4o-mini",
                "name": "GPT 4o Mini",
                "context_length": 128000,
                "max_completion_tokens": 16384,
                "supported_parameters": ["tools", "temperature"],
                "architecture": {
                    "input_modalities": ["text", "image"]
                }
            },
            {
                "id": "openai/gpt-4o-mini",
                "name": "Duplicate"
            },
            {
                "id": "  "
            },
            {
                "id": "local-model",
                "display_name": "Local Model",
                "supported_parameters": ["temperature"],
                "architecture": {
                    "input_modalities": ["text"]
                }
            }
        ],
        "secret": "provider body must not be surfaced"
    })
    .to_string();

    let models = parse_openai_models_response(&body).unwrap();

    assert_eq!(models.len(), 2);
    assert_eq!(models[0].id, "openai/gpt-4o-mini");
    assert_eq!(models[0].display_name.as_deref(), Some("GPT 4o Mini"));
    assert_eq!(models[0].context_window_tokens, Some(128000));
    assert_eq!(models[0].max_output_tokens, Some(16384));
    assert_eq!(models[0].supports_tool_calls, Some(true));
    assert_eq!(models[0].supports_vision, Some(true));
    assert_eq!(models[1].id, "local-model");
    assert_eq!(models[1].display_name.as_deref(), Some("Local Model"));
    assert_eq!(models[1].supports_tool_calls, Some(false));
    assert_eq!(models[1].supports_vision, Some(false));
    assert!(!serde_json::to_string(&models)
        .expect("models should serialize")
        .contains("provider body must not be surfaced"));
}

#[test]
fn ai_model_discovery_path_normalizes_relative_paths_and_rejects_urls() {
    assert_eq!(
        normalize_ai_model_discovery_path(Some("models".to_string())).unwrap(),
        "/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/models/".to_string())).unwrap(),
        "/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/v1/models".to_string())).unwrap(),
        "/v1/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("https://api.example.com/models".to_string())),
        Err("unsupported-capability".to_string())
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/models?api_key=secret".to_string())),
        Err("unsupported-capability".to_string())
    );
}

#[test]
fn openai_model_discovery_strips_copied_chat_completions_endpoint() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1/chat/completions",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"deepseek-v4-flash","name":"DeepSeek V4 Flash"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.models[0].id, "deepseek-v4-flash");
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    server.join().expect("test server should finish");
}

#[test]
fn openai_model_discovery_uses_explicit_strategy_path() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1/chat/completions",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"custom-model"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/catalog/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /catalog/models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/catalog/models");
    server.join().expect("test server should finish");
}

#[test]
fn openai_model_discovery_without_key_omits_authorization_header() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"llama3.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        String::new(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.models[0].id, "llama3.2");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}

#[test]
fn model_discovery_distinguishes_invalid_http_200_from_an_empty_catalog() {
    for (body, valid) in [
        ("<html>Sign in</html>", false),
        (r#"{"error":{"message":"sign in"}}"#, false),
        (r#"{"data":[{"name":"missing ID"}]}"#, false),
        (r#"{"data":[]}"#, true),
    ] {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let (sender, _receiver) = mpsc::channel();
        let server = thread::spawn(move || respond_to_get_request(&listener, 200, body, &sender));
        let result = tauri::async_runtime::block_on(discover_openai_models(
            String::new(),
            "openai-compatible".to_string(),
            "openai-chat-completions".to_string(),
            Some(base_url),
            "/models".to_string(),
        ));
        server.join().unwrap();
        assert_eq!(result.ok, valid);
        assert_eq!(result.last_seen_at.is_some(), valid);
        assert_eq!(result.status_code, Some(200));
        assert_eq!(
            result.error_kind.as_deref(),
            (!valid).then_some("unsupported-capability")
        );
        assert!(result.models.is_empty());
    }
}

#[test]
fn official_openrouter_chat_and_probe_share_the_discovery_root() {
    for format in [
        None,
        Some("openai-chat-completions"),
        Some("openai-responses"),
    ] {
        let (provider, requested, base, _) = normalize_legacy_ai_provider_input(
            "openrouter".to_string(),
            format.map(str::to_string),
            None,
        );
        assert_eq!(base.as_deref(), Some("https://openrouter.ai/api/v1"));
        let wire_format = resolve_native_ai_api_format(&provider, requested);
        assert_eq!(wire_format, format.unwrap_or("openai-chat-completions"));
        assert!(pi_transport::supports_route(
            &provider,
            "example/model",
            &wire_format,
            base.as_deref()
        ));
    }
}

#[test]
fn unsupported_model_discovery_strategy_returns_before_credentials() {
    let result = tauri::async_runtime::block_on(ai_discover_models(
        "anthropic".to_string(),
        Some("anthropic-messages".to_string()),
        Some("ai-connection:missing".to_string()),
        None,
        None,
        Some("https://api.anthropic.com/v1".to_string()),
        Some(AiModelDiscoveryConfig::None {
            reason: Some("manual".to_string()),
        }),
        None,
    ))
    .expect("discovery command should return a result");

    assert!(!result.ok);
    assert_eq!(
        result.error_kind,
        Some("unsupported-capability".to_string())
    );
    assert_eq!(result.status_code, None);
    assert_eq!(result.endpoint_path, None);
}

#[test]
fn local_model_discovery_allows_missing_credentials_when_policy_is_none() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"llama3.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(ai_discover_models(
        "openai-compatible".to_string(),
        Some("openai-chat-completions".to_string()),
        Some("ai-connection:local".to_string()),
        None,
        Some("none".to_string()),
        Some(base_url),
        Some(AiModelDiscoveryConfig::OpenAiModels { path: None }),
        None,
    ))
    .expect("local discovery should return a result");

    assert!(result.ok);
    assert_eq!(result.models[0].id, "llama3.2");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}
#[test]
fn local_credentials_file_round_trips_sanitized_provider_keys() {
    let root = create_test_root();
    let credential_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);
    fs::create_dir_all(&credential_root).expect("credential root should be created");
    let path = credential_root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert("openai".to_string(), " stored-openai-key ".to_string());
    credentials.insert("anthropic".to_string(), "   ".to_string());

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    let stored = fs::read_to_string(&path).expect("credentials file should exist");
    assert!(stored.contains("\"version\": 1"));
    assert!(stored.contains("\"providers\""));
    assert!(stored.contains("stored-openai-key"));
    assert!(!stored.contains(" stored-openai-key "));
    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_round_trips_opencode_go_provider_keys() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert(
        "opencode-go".to_string(),
        " stored-opencode-go-key ".to_string(),
    );

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([(
            "opencode-go".to_string(),
            "stored-opencode-go-key".to_string()
        )])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_round_trips_connection_refs_and_legacy_provider_fallback() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert(
        "ai-connection:icu".to_string(),
        " stored-icu-key ".to_string(),
    );
    credentials.insert(
        "openai-compatible".to_string(),
        " stored-compatible-key ".to_string(),
    );

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([
            (
                "ai-connection:icu".to_string(),
                "stored-icu-key".to_string()
            ),
            (
                "openai-compatible".to_string(),
                "stored-compatible-key".to_string()
            ),
        ])
    );

    let mut read_credentials =
        read_local_credentials_file(&path).expect("credentials should be read");
    assert_eq!(
        read_credentials.remove("ai-connection:icu"),
        Some("stored-icu-key".to_string())
    );
    assert_eq!(
        read_credentials.remove("openai-compatible"),
        Some("stored-compatible-key".to_string())
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_ignores_unknown_blank_and_non_api_key_entries() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        &path,
        r#"{
  "version": 1,
  "providers": {
    "openai": { "type": "apiKey", "value": " stored-openai-key " },
    "anthropic": { "type": "apiKey", "value": "   " },
    "gemini": { "type": "oauth", "value": "ignored-token" },
    "unknown": { "type": "apiKey", "value": "ignored-key" }
  }
}
"#,
    )
    .expect("credentials fixture should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_read_rejects_symlinked_parent_directory() {
    let root = create_test_root();
    let real_credentials_root = root.join("real-zpet");
    fs::create_dir_all(&real_credentials_root).expect("real credentials dir should exist");
    let symlink_credentials_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);

    #[cfg(unix)]
    std::os::unix::fs::symlink(&real_credentials_root, &symlink_credentials_root)
        .expect("credentials dir symlink should be created");
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(&real_credentials_root, &symlink_credentials_root)
        .expect("credentials dir symlink should be created");

    let path = symlink_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        real_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE),
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
    )
    .expect("credentials fixture should be written through real directory");

    assert!(read_local_credentials_file(&path).is_err());

    let _ = fs::remove_dir_all(root);
}

#[test]
#[cfg(unix)]
fn local_credentials_read_tightens_existing_file_and_directory_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        &path,
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
    )
    .expect("credentials fixture should be written");
    fs::set_permissions(&root, fs::Permissions::from_mode(0o755))
        .expect("wide directory permissions should be set");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644))
        .expect("wide file permissions should be set");

    let credentials = read_local_credentials_file(&path).expect("credentials should be read");

    assert_eq!(
        credentials,
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );
    assert_eq!(
        fs::metadata(&root)
            .expect("directory metadata should be readable")
            .permissions()
            .mode()
            & 0o777,
        0o700,
    );
    assert_eq!(
        fs::metadata(&path)
            .expect("file metadata should be readable")
            .permissions()
            .mode()
            & 0o777,
        0o600,
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_save_writes_single_entry_and_blank_value_deletes() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([("openai".to_string(), "existing-key".to_string())]),
    )
    .expect("credentials should be written");

    ai_save_local_credential_to_file(&path, "ai-connection:icu", " icu-key ")
        .expect("single credential should be saved");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([
            ("openai".to_string(), "existing-key".to_string()),
            ("ai-connection:icu".to_string(), "icu-key".to_string()),
        ])
    );

    ai_save_local_credential_to_file(&path, "ai-connection:icu", "   ")
        .expect("blank credential should delete the ref");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "existing-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_delete_removes_connection_ref_and_legacy_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("ai-connection:icu".to_string(), "icu-key".to_string()),
            ("openai-compatible".to_string(), "legacy-key".to_string()),
            ("openai".to_string(), "unrelated-key".to_string()),
        ]),
    )
    .expect("credentials should be written");

    ai_delete_local_credential_from_file(&path, "ai-connection:icu", Some("openai-compatible"))
        .expect("credential deletion should succeed");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "unrelated-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_list_refs_returns_sorted_refs_without_values() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("openai".to_string(), "openai-key".to_string()),
            ("ai-connection:work".to_string(), "work-key".to_string()),
            ("anthropic".to_string(), "anthropic-key".to_string()),
        ]),
    )
    .expect("credentials should be written");

    let refs =
        ai_list_local_credential_refs_from_file(&path, false).expect("refs should be listed");

    assert_eq!(
        serde_json::to_value(refs).unwrap(),
        serde_json::json!(["ai-connection:work", "anthropic", "openai"])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn explicitly_cleared_connection_remains_missing_while_others_use_shared_key() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(AI_LOCAL_CREDENTIALS_FILE);
    let reference = "ai-connection:account-a";
    let provider = "openai-compatible";
    let lookup = |reference: &str| {
        ai_get_local_credential_for_ref_from_file(
            &path,
            Some(reference.into()),
            provider.into(),
            None,
        )
        .unwrap()
    };
    ai_save_local_credential_to_file(&path, provider, "shared-fixture").unwrap();
    ai_save_local_credential_to_file(&path, reference, "old-fixture").unwrap();
    ai_clear_connection_credential_from_file(&path, reference).unwrap();
    ai_save_local_credential_to_file(&path, "anthropic", "unrelated-fixture").unwrap();
    assert_eq!(lookup(reference), None);
    assert_eq!(
        lookup("ai-connection:account-b").as_deref(),
        Some("shared-fixture")
    );
    assert_eq!(
        ai_get_local_credential_by_ref_from_file(&path, reference).unwrap(),
        None
    );
    assert_eq!(
        serde_json::to_value(ai_list_local_credential_refs_from_file(&path, true).unwrap())
            .unwrap(),
        serde_json::json!([{ "cleared": reference }, "anthropic", provider])
    );
    assert_eq!(
        serde_json::to_value(ai_list_local_credential_refs_from_file(&path, false).unwrap())
            .unwrap(),
        serde_json::json!(["anthropic", provider])
    );
    ai_save_local_credential_to_file(&path, reference, "replacement").unwrap();
    assert_eq!(lookup(reference).as_deref(), Some("replacement"));
    ai_clear_connection_credential_from_file(&path, reference).unwrap();
    ai_delete_local_credential_from_file(&path, reference, None).unwrap();
    assert!(!read_local_credentials_file(&path)
        .unwrap()
        .contains_key(reference));
}

#[test]
fn credential_intent_save_rejects_unsupported_refs() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);

    assert!(ai_save_local_credential_to_file(&path, "ai-connection:", "key").is_err());
    assert!(ai_save_local_credential_to_file(&path, "not a ref!", "key").is_err());
    assert!(read_local_credentials_file(&path)
        .expect("credentials file")
        .is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_commands_authorize_only_intended_windows() {
    // 保存 / 删除 / 列出只属于设置表面（控制台）、主窗口 E2E 视图与
    // pet-lab（hatch provider 账号凭据维护，只写不读）。
    assert!(authorize_ai_credential_mutation("pet-console").is_ok());
    assert!(authorize_ai_credential_mutation("main").is_ok());
    assert!(authorize_ai_credential_mutation("pet-lab").is_ok());
    for label in [
        "pet-chat",
        "pet-story",
        "pet-quick-input",
        "pet-gallery-preview",
        "pet-resize-editor",
        "pet-assistant-space",
        "remote",
    ] {
        assert!(authorize_ai_credential_mutation(label).is_err(), "{label}");
    }
}

#[test]
fn credential_storage_health_reports_platform_policy_and_unix_permissions() {
    let root = create_test_root();
    let credential_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);
    fs::create_dir_all(&credential_root).expect("credential root should be created");
    fs::write(
        credential_root.join(AI_LOCAL_CREDENTIALS_FILE),
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"k"}}}"#,
    )
    .expect("credentials fixture should be written");

    let credential_file = credential_root.join(AI_LOCAL_CREDENTIALS_FILE);
    let health =
        credential_storage_health_at(&credential_file).expect("storage health should be readable");

    assert_eq!(health.platform, std::env::consts::OS);
    assert_eq!(health.policy, credential_storage_policy());
    assert_eq!(health.risk_notice, credential_storage_risk_notice());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        // 健康检查必须如实报告实测权限（fixture 未经过应用收紧路径），
        // 而不是静默乐观。
        let actual_directory_mode = fs::metadata(&credential_root)
            .expect("credential root metadata")
            .permissions()
            .mode()
            & 0o777;
        let actual_file_mode = fs::metadata(credential_root.join(AI_LOCAL_CREDENTIALS_FILE))
            .expect("credentials file metadata")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(
            health.directory_private,
            Some(actual_directory_mode == 0o700)
        );
        assert_eq!(health.file_private, Some(actual_file_mode == 0o600));

        // 经过应用写路径后权限被强制收紧为 0700/0600。
        write_local_credentials_file(
            &credential_root.join(AI_LOCAL_CREDENTIALS_FILE),
            HashMap::from([("openai".to_string(), "k".to_string())]),
        )
        .expect("credentials should be written through the app path");
        let tightened = credential_storage_health_at(&credential_file).unwrap();
        assert_eq!(tightened.directory_private, Some(true));
        assert_eq!(tightened.file_private, Some(true));
    }
    #[cfg(windows)]
    {
        assert_eq!(health.directory_private, None);
        assert_eq!(health.file_private, None);
        assert_eq!(health.policy, "windows-user-profile-acl");
        assert_eq!(
            health.risk_notice,
            "windows-user-profile-acl-plaintext-risk"
        );
    }

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_migration_prefers_connection_ref_and_falls_back_to_legacy_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            (
                "ai-connection:icu".to_string(),
                "connection-key".to_string(),
            ),
            (
                "openai-compatible".to_string(),
                "legacy-provider-key".to_string(),
            ),
        ]),
    )
    .expect("credentials should be written");

    // 连接级 ref 优先于旧 provider id key。
    let resolved = ai_get_local_credential_for_ref_from_file(
        &path,
        Some("ai-connection:icu".to_string()),
        "openai-compatible".to_string(),
        None,
    )
    .expect("credential should resolve");
    assert_eq!(resolved.as_deref(), Some("connection-key"));

    // 未保存连接级 key 时回退到旧 provider id key（迁移期语义）。
    let fallback = ai_get_local_credential_for_ref_from_file(
        &path,
        Some("ai-connection:work".to_string()),
        "openai-compatible".to_string(),
        None,
    )
    .expect("credential should resolve via fallback");
    assert_eq!(fallback.as_deref(), Some("legacy-provider-key"));

    // 显式删除连接级 ref + legacy key 后，两者都不再可用。
    ai_delete_local_credential_from_file(&path, "ai-connection:icu", Some("openai-compatible"))
        .expect("credential deletion should succeed");
    let after_delete = read_local_credentials_file(&path).expect("credentials should be read");
    assert!(after_delete.is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_lookup_rejects_non_provider_legacy_fallback_refs() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([(
            "ai-connection:other".to_string(),
            "other-connection-key".to_string(),
        )]),
    )
    .expect("credentials should be written");

    let result = ai_get_local_credential_for_ref_from_file(
        &path,
        None,
        "openai-compatible".to_string(),
        Some("ai-connection:other".to_string()),
    );

    assert_eq!(result, Err("Unsupported AI provider".to_string()));
    let _ = fs::remove_dir_all(root);
}
#[test]
fn native_chat_rejects_too_many_image_parts_before_provider_request() {
    let message = AiTextOnlyChatMessage {
        role: "user".to_string(),
        content: "看看这些图".to_string(),
        parts: vec![
            AiChatMessagePart::Text {
                text: "看看这些图".to_string(),
            },
            test_image_part(1),
            test_image_part(2),
            test_image_part(3),
            test_image_part(4),
            test_image_part(5),
        ],
    };

    let result = tauri::async_runtime::block_on(ai_complete_text_chat(
        "openai-compatible".to_string(),
        "vision-model".to_string(),
        None,
        None,
        None,
        Some("https://api.example.com/v1".to_string()),
        Some(false),
        vec![message],
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
    ));

    assert_eq!(
        result.expect_err("too many image parts should fail").kind,
        "unsupported-capability"
    );
}
#[test]
fn local_credential_lookup_falls_back_to_legacy_opencode_go_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert("opencode-go".to_string(), "test-key".to_string());
    write_local_credentials_file(&path, credentials).expect("legacy credential should be written");

    let credential = ai_get_local_credential_for_ref_from_file(
        &path,
        None,
        "openai-compatible".to_string(),
        Some("opencode-go".to_string()),
    )
    .expect("legacy credential should be read");

    assert_eq!(credential, Some("test-key".to_string()));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn imported_connection_never_borrows_legacy_credentials() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("openai-compatible".into(), "provider-fixture".into()),
            ("opencode-go".into(), "legacy-fixture".into()),
            (
                "ai-connection:backup-saved".into(),
                "explicit-fixture".into(),
            ),
        ]),
    )
    .unwrap();
    for (reference, expected) in [
        ("ai-connection:backup-missing", None),
        (
            "ai-connection:backup-saved",
            Some("explicit-fixture".to_string()),
        ),
    ] {
        assert_eq!(
            ai_get_local_credential_for_ref_from_file(
                &path,
                Some(reference.into()),
                "openai-compatible".into(),
                Some("opencode-go".into()),
            )
            .unwrap(),
            expected
        );
    }
    let _ = fs::remove_dir_all(root);
}
#[test]
fn zhipu_coding_endpoint_discovery_lists_models_under_coding_root() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/coding/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"glm-5.3"},{"id":"glm-5.3-flash"},{"id":"glm-5.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "zhipu-coding-fixture-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    let model_ids: Vec<&str> = result
        .models
        .iter()
        .map(|model| model.id.as_str())
        .collect();
    assert_eq!(model_ids, vec!["glm-5.3", "glm-5.3-flash", "glm-5.2"]);
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/api/coding/paas/v4/models");
    assert!(request
        .headers
        .contains("authorization: bearer zhipu-coding-fixture-key"));
    server.join().expect("test server should finish");
}
struct CapturedRequest {
    path: String,
    headers: String,
}

#[test]
fn response_budget_fails_before_reading_oversized_content_length() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let response = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1048576\r\nConnection: close\r\n\r\n{}";
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 16))
        .expect_err("oversized content-length should fail the bounded read");
    assert_eq!(error.kind, "response-byte-limit");
    assert_eq!(error.failure_stage, "response-read");
    server.join().expect("test server should finish");
}

#[test]
fn response_budget_fails_when_streamed_body_exceeds_limit() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let header =
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n";
        stream
            .write_all(header.as_bytes())
            .expect("response header should be written");
        stream
            .write_all(&[b'x'; 64])
            .expect("response body should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 16))
        .expect_err("streamed body over the limit should fail the bounded read");
    assert_eq!(error.kind, "response-byte-limit");
    assert_eq!(error.failure_stage, "response-read");
    server.join().expect("test server should finish");
}

#[test]
fn response_budget_returns_normal_utf8_bodies_unmodified() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let body = r#"{"content":"你好，桌宠"}"#;
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let read =
        tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 1024))
            .expect("normal response body should be readable");
    assert_eq!(read, body);
    server.join().expect("test server should finish");
}

fn respond_to_get_request(
    listener: &TcpListener,
    status: u16,
    body: &str,
    request_sender: &mpsc::Sender<CapturedRequest>,
) {
    let (mut stream, _) = listener
        .accept()
        .expect("test server should accept request");
    let request = read_http_request_without_body(&mut stream);
    request_sender
        .send(CapturedRequest {
            path: request.path,
            headers: request.headers,
        })
        .expect("request should send to test");
    let status_text = if status == 200 { "OK" } else { "Not Found" };
    let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
    stream
        .write_all(response.as_bytes())
        .expect("response should be written");
}

struct RawHttpRequest {
    path: String,
    headers: String,
}

fn read_http_request_without_body(stream: &mut TcpStream) -> RawHttpRequest {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 1024];

    loop {
        let bytes_read = stream.read(&mut chunk).expect("request should be readable");
        if bytes_read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..bytes_read]);

        if let Some(header_end) = find_header_end(&buffer) {
            let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
            let path = headers
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .expect("request path should exist")
                .to_string();

            return RawHttpRequest {
                path,
                headers: headers.to_ascii_lowercase(),
            };
        }
    }

    panic!("request was not found")
}

fn find_header_end(buffer: &[u8]) -> Option<usize> {
    buffer.windows(4).position(|window| window == b"\r\n\r\n")
}

#[test]
fn official_openai_explicit_protocol_keeps_sdk_root_with_responses_default() {
    for format in ["openai-responses", "openai-chat-completions"] {
        let (provider, requested, base, legacy) = normalize_legacy_ai_provider_input(
            "openai".to_string(),
            Some(format.to_string()),
            None,
        );
        assert_eq!(provider, "openai");
        assert_eq!(resolve_native_ai_api_format(&provider, requested), format);
        assert_eq!(base.as_deref(), Some("https://api.openai.com/v1"));
        assert!(legacy.is_none());
        let (_, _, custom_base, _) = normalize_legacy_ai_provider_input(
            "openai".to_string(),
            Some(format.to_string()),
            Some("https://custom.test/v1".to_string()),
        );
        assert_eq!(custom_base.as_deref(), Some("https://custom.test/v1"));
    }
    // ZP-2026-0129 default switch: the unset protocol resolves to the
    // official Responses default instead of the retired SDK adapter format.
    let (provider, requested, base, _) =
        normalize_legacy_ai_provider_input("openai".to_string(), None, None);
    assert_eq!(
        resolve_native_ai_api_format(&provider, requested),
        "openai-responses"
    );
    assert!(base.is_none());
    let (_, _, custom_base, _) = normalize_legacy_ai_provider_input(
        "openai-compatible".to_string(),
        Some("openai-responses".to_string()),
        None,
    );
    assert!(custom_base.is_none());
}
