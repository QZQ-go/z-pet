use super::*;

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        // Timestamps alone can collide when parallel tests allocate a trace
        // root within the same clock tick; the counter keeps every root
        // unique so one test's cleanup cannot delete another's trace.
        static TEMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let seq = TEMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "zpet-chat-trace-{}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap(),
            seq
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
    fn trace(&self, id: &str) -> ChatTrace {
        ChatTrace::at_root(
            Some(&self.0),
            id,
            DiagnosticContext {
                trace_id: Some(format!("trace-{id}")),
                conversation_id: Some("session-1".into()),
                message_id: Some("message-1".into()),
            },
            Some("suite-1"),
            "openai-compatible",
            "fixture",
        )
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn rows(path: &Path) -> Vec<Value> {
    fs::read_to_string(path)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[test]
fn release_never_enables_body_capture() {
    for mode in [None, Some("detailed"), Some("true"), Some("off")] {
        assert!(!capture_enabled(false, mode));
    }
    assert!(capture_enabled(true, None));
    assert!(capture_enabled(true, Some("detailed")));
    for mode in ["off", " OFF ", "false", "0"] {
        assert!(!capture_enabled(true, Some(mode)));
    }
}

#[tokio::test]
async fn request_evidence_survives_reopen_and_excludes_registered_credentials() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("chat-one");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace.scope(async {
        register_secret("custom-provider-credential");
        record("request-body",json!({"apiKey":"other-secret","body":{"messages":[{"content":"hello custom-provider-credential world"}],"max_tokens":8192},"dataUrl":"data:image/png;base64,AAAA","url":"https://user:pass@example.com/v1?key=private"}));
        record("cancelled",json!({}));
    }).await;
    trace.finish(&Ok(()));
    drop(trace);
    let raw = fs::read_to_string(&file).unwrap();
    assert!(!raw.contains("custom-provider-credential"));
    assert!(!raw.contains("other-secret"));
    assert!(!raw.contains("AAAA"));
    assert!(!raw.contains("user:pass"));
    assert!(!raw.contains("key=private"));
    let events = rows(&file);
    assert_eq!(events.last().unwrap()["data"]["outcome"], "cancelled");
    assert_eq!(events[1]["data"]["body"]["max_tokens"], 8192);
    assert!(events
        .iter()
        .all(|row| row["requestId"] == "chat-one" && row["sessionId"] == "session-1"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(file).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}

#[tokio::test]
async fn concurrent_tasks_keep_their_request_identity_and_secrets() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let a = dir.trace("chat-a");
    let b = dir.trace("chat-b");
    let a_path = a.0.lock().unwrap().file.clone().unwrap();
    let b_path = b.0.lock().unwrap().file.clone().unwrap();
    tokio::join!(
        a.scope(async {
            register_secret("secret-A");
            tokio::task::yield_now().await;
            record("request-body", json!({"body":"secret-A first"}));
        }),
        b.scope(async {
            register_secret("secret-B");
            tokio::task::yield_now().await;
            record("request-body", json!({"body":"secret-B second"}));
        })
    );
    a.finish(&Ok(()));
    b.finish(&Ok(()));
    assert!(rows(&a_path).iter().all(|row| row["requestId"] == "chat-a"));
    assert!(!fs::read_to_string(a_path).unwrap().contains("secret-A"));
    assert!(rows(&b_path).iter().all(|row| row["requestId"] == "chat-b"));
    assert!(!fs::read_to_string(b_path).unwrap().contains("secret-B"));
}

#[test]
fn failed_request_retains_code_stage_and_bounded_capture_marker() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("chat-fail");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    for _ in 0..25 {
        trace.write("request-body", json!({"text":"x".repeat(300_000)}), false);
    }
    let error = super::super::routing::create_ai_chat_command_error(
        "openai-compatible",
        "fixture",
        "openai-chat-completions",
        None,
        super::super::types::AiNativeChatError::with_stage("invalid-task-owner", "request-build"),
    );
    trace.finish(&Err(error));
    let events = rows(&file);
    assert!(events.iter().any(|row| row["stage"] == "capture-limit"));
    let last = events.last().unwrap();
    assert_eq!(last["data"]["causeCode"], "invalid-task-owner");
    assert_eq!(last["data"]["failureStage"], "request-build");
    assert_eq!(last["data"]["errorSource"], "native-runner");
    assert!(fs::metadata(file).unwrap().len() < MAX_REQUEST_BYTES);
}

#[test]
fn retention_removes_old_files_and_io_failure_does_not_break_request() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let old = dir.0.join("run-old");
    fs::create_dir(&old).unwrap();
    fs::write(old.join("request-old.jsonl"), "{}\n").unwrap();
    assert!(prune(
        &dir.0,
        SystemTime::now() + RETENTION + Duration::from_secs(10)
    )
    .unwrap());
    assert!(!old.exists());
    let blocked = dir.0.join("not-a-directory");
    fs::write(&blocked, "file").unwrap();
    let trace = ChatTrace::at_root(
        Some(&blocked),
        "chat-io",
        DiagnosticContext::default(),
        None,
        "p",
        "m",
    );
    assert!(!trace.detailed());
    trace.write("request-body", json!({"text":"private"}), false);
    trace.finish(&Ok(()));
}

#[cfg(unix)]
#[test]
fn refuses_symlink_log_directory() {
    let dir = Temp::new();
    let link = dir.0.join("link");
    std::os::unix::fs::symlink(&dir.0, &link).unwrap();
    assert!(prepare_file(&link, "chat-link").is_err());
}

#[tokio::test]
async fn reply_capture_masks_split_credentials_and_truncated_prefixes() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("chat-reply");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace
        .scope(async {
            register_secret("credential-abcdef");
            reply_delta("hello credential-");
            reply_delta("abcdef world ");
            reply_delta(&"x".repeat(
                MAX_REPLY_BYTES - "hello credential-abcdef world ".len() - "credential-".len(),
            ));
            reply_delta("credential-abcdef beyond");
            record("cancelled", json!({}));
        })
        .await;
    trace.finish(&Ok(()));
    let raw = fs::read_to_string(&file).unwrap();
    assert!(!raw.contains("credential-"));
    let events = rows(&file);
    assert_eq!(
        events
            .iter()
            .filter(|e| e["stage"] == "first-output")
            .count(),
        1
    );
    let reply = events
        .iter()
        .find(|e| e["stage"] == "response-text")
        .unwrap();
    assert_eq!(reply["data"]["omitted"], true);
    assert!(reply["data"]["text"]
        .as_str()
        .unwrap()
        .contains("hello [redacted] world"));
}

#[test]
fn dynamic_json_keys_are_also_redacted() {
    let input = json!({"custom-provider-value":"invalid","safe":"custom-provider-value"});
    let result = sanitize(input, &["custom-provider-value".into()], 0).to_string();
    assert!(!result.contains("custom-provider-value"));
    assert!(result.contains("invalid"));
}

#[test]
fn retention_protects_active_files_and_prunes_to_count_and_total_budgets() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("chat-active");
    let active_path = trace.0.lock().unwrap().file.clone().unwrap();
    let old = dir.0.join("run-full");
    fs::create_dir(&old).unwrap();
    for i in 0..MAX_FILES {
        let file = File::create(old.join(format!("request-{i}.jsonl"))).unwrap();
        file.set_len(512 * 1024).unwrap();
    }
    assert!(prune(&dir.0, SystemTime::now()).unwrap());
    assert!(active_path.exists());
    let mut count = 1;
    let mut budget = MAX_REQUEST_BYTES;
    for file in fs::read_dir(old).unwrap() {
        count += 1;
        budget += file.unwrap().metadata().unwrap().len();
    }
    assert!(count < MAX_FILES);
    assert!(budget + MAX_REQUEST_BYTES <= MAX_TOTAL_BYTES);
    trace.finish(&Ok(()));
}

#[tokio::test]
async fn ordinary_diagnostics_keep_identity_and_cause_without_request_bodies() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let trace = ChatTrace::at_root(
        None,
        "chat-metadata-only",
        DiagnosticContext::default(),
        None,
        "p",
        "m",
    );
    trace
        .scope(async {
            record(
                "http-error",
                json!({"body":"PRIVATE_PROVIDER_BODY","outcome":"failed","statusCode":400}),
            );
            reply_delta("PRIVATE_REPLY");
        })
        .await;
    let error = super::super::routing::create_ai_chat_command_error(
        "p",
        "m",
        "openai-chat-completions",
        None,
        super::super::types::AiNativeChatError::with_stage("invalid-task-owner", "request-build"),
    );
    trace.finish(&Err(error));
    let events = crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(500));
    let json = serde_json::to_string(&events).unwrap();
    assert!(json.contains("chat-metadata-only"));
    assert!(json.contains("invalid-task-owner"));
    assert!(!json.contains("PRIVATE_PROVIDER_BODY"));
    assert!(!json.contains("PRIVATE_REPLY"));
    assert!(trace.0.lock().unwrap().reply.is_empty());
}

#[test]
fn fallback_reasons_are_fixed_routing_facts_in_both_diagnostic_channels() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("chat-fallback-facts");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    let reasons = [
        "pet-action-tools",
        "model-namespace",
        "opencode-go-minimax",
        "model-reasoning-suffix",
        "format-unsupported",
        "missing-base-url",
    ];
    for reason in reasons {
        trace.write(
            "backend-selected",
            json!({"backend":"native-http","fallbackReason":reason,"body":"PRIVATE_REQUEST_BODY"}),
            false,
        );
    }
    for (stage, backend, reason) in [
        (
            "backend-selected",
            "native-http",
            json!("private-provider-error"),
        ),
        (
            "backend-selected",
            "native-http",
            json!({"message":"PRIVATE_ERROR_BODY"}),
        ),
        ("backend-selected", "native-http", json!(true)),
        ("backend-selected", "genai", json!("model-namespace")),
        ("http-error", "native-http", json!("model-namespace")),
    ] {
        trace.write(
            stage,
            json!({"backend":backend,"fallbackReason":reason}),
            false,
        );
    }
    trace.finish(&Ok(()));
    let journal = rows(&file);
    let ordinary = crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(200))
        .into_iter()
        .filter_map(|event| event.payload)
        .filter(|payload| payload["requestId"] == "chat-fallback-facts")
        .collect::<Vec<_>>();
    assert_eq!(ordinary.len(), journal.len());
    for (index, reason) in reasons.iter().enumerate() {
        assert_eq!(journal[index + 1]["data"]["fallbackReason"], *reason);
        assert_eq!(ordinary[index + 1]["fallbackReason"], *reason);
    }
    for index in reasons.len() + 1..journal.len() {
        assert!(journal[index]["data"].get("fallbackReason").is_none());
        assert!(ordinary[index].get("fallbackReason").is_none());
    }
    let summary = serde_json::to_string(&ordinary).unwrap();
    assert!(!summary.contains("PRIVATE_REQUEST_BODY"));
    assert!(!summary.contains("PRIVATE_ERROR_BODY"));
    assert!(!summary.contains("private-provider-error"));
    assert!(!fs::read_to_string(file)
        .unwrap()
        .contains("private-provider-error"));
}

/// A hosted attempt keeps the same evidence shape as the window path: one
/// journal, attempt identity, lifecycle stages, exactly one terminal, and no
/// registered credential anywhere.
#[tokio::test]
async fn hosted_turn_trace_keeps_attempt_identity_and_bounded_terminal() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = ChatTrace::at_root(
        Some(&dir.0),
        "turn-hosted-attempt-1",
        DiagnosticContext {
            trace_id: None,
            conversation_id: Some("session-hosted".into()),
            message_id: Some("user-9".into()),
        },
        Some("suite-1"),
        "openai-compatible",
        "fixture-model",
    );
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace
        .scope(async {
            register_secret("hosted-credential-value");
            record_hosted_dispatch("pet-chat");
            record("backend-selected", json!({"backend":"pi"}));
            record("worker-started", json!({"childPid": 4242}));
            record("worker-ready", json!({"sdk":"fixture-sdk","node":"v24"}));
            reply_delta("hosted reply ");
            reply_delta("hosted-credential-value tail");
            record("completed", json!({}));
        })
        .await;
    trace.finish_turn("completed", None);
    // A second settlement attempt cannot reopen or re-terminate the journal.
    trace.finish_turn("failed", Some("hosted-turn-failed"));
    drop(trace);
    let events = rows(&file);
    assert_eq!(
        events
            .iter()
            .filter(|event| event["stage"] == "request-end")
            .count(),
        1
    );
    let terminal = events.last().unwrap();
    assert_eq!(terminal["data"]["outcome"], "completed");
    assert!(terminal.get("causeCode").is_none() && terminal["data"].get("causeCode").is_none());
    for (key, expected) in [
        ("requestId", "turn-hosted-attempt-1"),
        ("sessionId", "session-hosted"),
        ("messageId", "user-9"),
        ("providerId", "openai-compatible"),
        ("modelId", "fixture-model"),
        ("suiteId", "suite-1"),
    ] {
        assert_eq!(terminal[key], expected, "terminal metadata {key}");
    }
    let stages: Vec<&str> = events
        .iter()
        .filter_map(|event| event["stage"].as_str())
        .collect();
    for stage in [
        "request-start",
        "hosted-dispatch",
        "backend-selected",
        "worker-started",
        "worker-ready",
        "completed",
        "request-end",
    ] {
        assert!(stages.contains(&stage), "missing stage {stage}: {stages:?}");
    }
    let raw = fs::read_to_string(&file).unwrap();
    assert!(!raw.contains("hosted-credential-value"));
    assert!(raw.contains("hosted reply"));
    let ordinary = crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(500));
    let json = serde_json::to_string(&ordinary).unwrap();
    assert!(json.contains("turn-hosted-attempt-1"));
    assert!(json.contains("hosted-dispatch"));
    assert!(!json.contains("hosted-credential-value"));
}

/// A stopped or crash-settled hosted attempt carries its outcome and a fixed
/// cause code; the interrupted terminal is as addressable as a completed one.
#[test]
fn hosted_turn_terminal_covers_cancelled_and_interrupted_outcomes() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("turn-hosted-stopped");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace.finish_turn("cancelled", Some("user-stop"));
    let events = rows(&file);
    let terminal = events.last().unwrap();
    assert_eq!(terminal["stage"], "request-end");
    assert_eq!(terminal["data"]["outcome"], "cancelled");
    assert_eq!(terminal["data"]["causeCode"], "user-stop");

    let trace = dir.trace("turn-hosted-crash");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace.finish_turn("interrupted", Some("app-exit"));
    let terminal = rows(&file).last().unwrap().clone();
    assert_eq!(terminal["data"]["outcome"], "interrupted");
    assert_eq!(terminal["data"]["causeCode"], "app-exit");
}

/// The startup settlement closes a journal the previous host left open under
/// its original run identity, after a torn final line, and stays idempotent.
#[tokio::test]
async fn recovered_attempt_settlement_closes_the_open_journal_once() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    let dir = Temp::new();
    let trace = dir.trace("turn-crash-attempt");
    let file = trace.0.lock().unwrap().file.clone().unwrap();
    trace
        .scope(async {
            record("worker-started", json!({"childPid": 7}));
        })
        .await;
    drop(trace);
    // A forced exit can tear the final write; the settlement keeps one event
    // per line instead of repairing the torn evidence.
    {
        use std::io::Write as _;
        let mut torn = fs::OpenOptions::new().append(true).open(&file).unwrap();
        torn.write_all(b"{\"stage\":\"wor").unwrap();
    }
    let settled = settle_journal(&dir.0, "turn-crash-attempt", "interrupted", Some("host-exited"));
    let JournalSettlement::Settled(identity) = settled else {
        panic!("an open journal must settle");
    };
    assert_eq!(identity.provider_id.as_deref(), Some("openai-compatible"));
    assert_eq!(identity.model_id.as_deref(), Some("fixture"));
    assert_eq!(identity.session_id.as_deref(), Some("session-1"));
    // The torn line stays torn (the CLI reports it); three events remain valid.
    let events: Vec<Value> = fs::read_to_string(&file)
        .unwrap()
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect();
    let first = events.first().unwrap();
    let last = events.last().unwrap();
    assert_eq!(events.len(), 3);
    assert_eq!(last["stage"], "request-end");
    assert_eq!(last["data"]["outcome"], "interrupted");
    assert_eq!(last["data"]["causeCode"], "host-exited");
    assert_eq!(last["runId"], first["runId"]);
    assert_eq!(last["sequence"], 3);
    // The settlement is idempotent: an already-terminal journal reports back.
    assert!(matches!(
        settle_journal(&dir.0, "turn-crash-attempt", "interrupted", None),
        JournalSettlement::Terminal
    ));
    // No journal for the attempt: nothing to settle.
    assert!(matches!(
        settle_journal(&dir.0, "turn-unknown-attempt", "interrupted", None),
        JournalSettlement::Absent
    ));
    // The diagnostics CLI must see the settled terminal as a real event, not a
    // partial final line.
    let output = std::process::Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/read-chat-diagnostics.mjs"))
        .args([
            "--dir",
            dir.0.to_str().unwrap(),
            "--request",
            "turn-crash-attempt",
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
    assert_eq!(request["outcome"], "interrupted");
    assert_eq!(request["causeCode"], "host-exited");
    assert_eq!(request["sessionId"], "session-1");
}

/// The settlement the database receives keeps the request identity and never
/// the journal body; a completed recovery reads like any completed request.
#[tokio::test]
async fn recovered_settlement_row_keeps_identity_without_bodies() {
    let _guard = crate::commands::diagnostics::lock_diagnostic_tests();
    settle_recovered_turn(
        None,
        "turn-recovered-attempt",
        DiagnosticContext {
            trace_id: None,
            conversation_id: Some("session-recovered".into()),
            message_id: Some("user-3".into()),
        },
        Some("suite-1"),
        "completed",
        Some("recovered-committed"),
    );
    let events = crate::commands::diagnostics::diagnostics_list_recent_buffer_events(Some(200))
        .into_iter()
        .filter_map(|event| event.payload)
        .filter(|payload| payload["requestId"] == "turn-recovered-attempt")
        .collect::<Vec<_>>();
    assert_eq!(events.len(), 1);
    let row = &events[0];
    assert_eq!(row["stage"], "request-end");
    assert_eq!(row["outcome"], "completed");
    assert_eq!(row["causeCode"], "recovered-committed");
    assert_eq!(row["sessionId"], "session-recovered");
    assert_eq!(row["messageId"], "user-3");
    assert_eq!(row["suiteId"], "suite-1");
    assert!(row.get("providerId").is_none() || row["providerId"].is_null());
}
