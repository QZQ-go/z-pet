use super::*;
use crate::commands::preferences::{
    CommitOutcome, CommitRequest, InitializeDefaultOutcome, InitializeDefaultRequest, LoadStatus,
    PreferencesMutationIdentity, PreferencesStore,
};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicBool, Ordering},
    thread,
};

struct LifecycleFixture {
    root: std::path::PathBuf,
    preferences_root: std::path::PathBuf,
    guard: Option<super::super::TaskGuard>,
}
impl LifecycleFixture {
    fn new(id: &str) -> Self {
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-search-lifecycle-{id}-{}-{:x}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let preferences_root = root.join("preferences");
        let store = PreferencesStore::new(&preferences_root);
        let initial = json!({
            "dividerPercent": 50,
            "suiteLibrary": {
                "activeSuiteId": "pet-1",
                "suites": [
                    {"id": "pet-1", "name": "测试桌宠"},
                    {"id": "pet-other", "name": "另一只"}
                ]
            }
        });
        assert!(matches!(
            store.initialize_default(&InitializeDefaultRequest {
                install_preferences: &initial,
            }),
            InitializeDefaultOutcome::Ready { .. }
        ));
        let guard = super::super::begin_task_at_with_chat_origin(
            &root,
            "pet-1",
            id,
            "pet-chat",
            "搜索公开资料",
            None,
            None,
            Some(preferences_root.clone()),
            None,
        )
        .unwrap();
        Self {
            root,
            preferences_root,
            guard: Some(guard),
        }
    }
    fn guard(&mut self) -> &mut super::super::TaskGuard {
        self.guard.as_mut().unwrap()
    }
    fn state(&self) -> super::super::Shared {
        self.guard.as_ref().unwrap().state.clone()
    }
    fn remove_suite(&self) {
        let store = PreferencesStore::new(&self.preferences_root);
        let (revision, mut preferences) = match store.load() {
            LoadStatus::Ready {
                revision,
                preferences,
            } => (revision, preferences),
            other => panic!("expected initialized preferences, got {other:?}"),
        };
        preferences["suiteLibrary"]["suites"]
            .as_array_mut()
            .unwrap()
            .retain(|suite| suite["id"] != "pet-1");
        match store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "remove-pet-1-for-search-test",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("pet-1".into()),
                fingerprint: "remove-pet-1-for-search-test".into(),
            },
            next_preferences: &preferences,
        }) {
            CommitOutcome::Committed { .. } => {}
            other => panic!("expected committed suite removal, got {other:?}"),
        }
    }
}
impl Drop for LifecycleFixture {
    fn drop(&mut self) {
        if let Some(mut guard) = self.guard.take() {
            guard.finish("completed");
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

async fn pending_approval(state: &super::super::Shared) -> super::super::Approval {
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            if let Some(approval) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|task| task.approval.clone())
            {
                return approval;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap()
}

#[tokio::test]
async fn deleted_suite_approval_is_rejected_even_if_approved_later() {
    let mut fixture = LifecycleFixture::new("approval-delete");
    let peer = Server::success(Duration::ZERO);
    fixture
        .guard()
        .set_test_search_endpoint(peer.endpoint.clone());
    let state = fixture.state();
    let mut guard = fixture.guard.take().unwrap();
    let job = tokio::spawn(async move {
        let (_send, mut cancel) = watch::channel(false);
        let result = guard
            .authorize_search(&json!({"query":"pending approval"}), &mut cancel)
            .await;
        (guard, result)
    });

    let approval = pending_approval(&state).await;
    fixture.remove_suite();
    super::super::resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();

    let (mut guard, result) = job.await.unwrap();
    let error = match result {
        Err(error) => error,
        Ok(_) => panic!("deleted suite must not produce a prepared search"),
    };
    assert_eq!(error["code"], "suite-removed");
    assert!(peer.requests.lock().unwrap().is_empty());
    let locked = state.lock().unwrap();
    let task = locked
        .tasks
        .iter()
        .find(|task| task.id == approval.task_id)
        .unwrap();
    assert_eq!(task.status, "cancelled");
    assert!(task.approval.is_none());
    drop(locked);
    guard.finish("completed");
}

#[tokio::test]
async fn deleted_suite_prepared_search_never_starts_or_returns_success() {
    let mut fixture = LifecycleFixture::new("prepared-delete");
    let peer = Server::success(Duration::ZERO);
    fixture
        .guard()
        .set_test_search_endpoint(peer.endpoint.clone());
    let state = fixture.state();
    let mut guard = fixture.guard.take().unwrap();
    let (send, cancel) = watch::channel(false);
    let job = tokio::spawn(async move {
        let mut cancel = cancel;
        let result = guard
            .authorize_search(&json!({"query":"prepared operation"}), &mut cancel)
            .await;
        (guard, result, cancel)
    });
    let approval = pending_approval(&state).await;
    super::super::resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (mut guard, result, mut cancel) = job.await.unwrap();
    let prepared = result.unwrap();

    fixture.remove_suite();
    let result = prepared.execute(&mut cancel).await;

    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "suite-removed");
    assert!(peer.requests.lock().unwrap().is_empty());
    let locked = state.lock().unwrap();
    let task = locked
        .tasks
        .iter()
        .find(|task| task.id == approval.task_id)
        .unwrap();
    assert_eq!(task.status, "cancelled");
    assert!(
        task.operations.is_empty(),
        "execution never reached its started boundary"
    );
    drop(locked);
    drop(send);
    guard.finish("completed");
}

#[tokio::test]
async fn deleted_suite_cancels_an_inflight_search_and_records_the_rejection() {
    let mut fixture = LifecycleFixture::new("search-inflight-delete");
    let peer = Server::success(Duration::from_millis(300));
    fixture
        .guard()
        .set_test_search_endpoint(peer.endpoint.clone());
    let state = fixture.state();
    let mut guard = fixture.guard.take().unwrap();
    let job = tokio::spawn(async move {
        let (_send, mut cancel) = watch::channel(false);
        let result = async {
            let prepared = guard
                .authorize_search(&json!({"query":"inflight search"}), &mut cancel)
                .await
                .map_err(|error| error["code"].as_str().unwrap().to_owned())?;
            Ok::<_, String>(prepared.execute(&mut cancel).await)
        }
        .await;
        (guard, result)
    });

    let approval = pending_approval(&state).await;
    super::super::resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    peer.wait_request().await;
    fixture.remove_suite();

    let (mut guard, result) = tokio::time::timeout(Duration::from_secs(2), job)
        .await
        .unwrap()
        .unwrap();
    let result = result.unwrap();
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "suite-removed");
    assert_eq!(peer.requests.lock().unwrap().len(), 1);
    let locked = state.lock().unwrap();
    let task = locked
        .tasks
        .iter()
        .find(|task| task.id == approval.task_id)
        .unwrap();
    assert_eq!(task.status, "cancelled");
    assert_eq!(task.operations.len(), 1);
    assert_eq!(task.operations[0].code, "suite-removed");
    assert!(!task.operations[0].ok);
    drop(locked);
    guard.finish("completed");
}

fn args() -> Arguments {
    arguments(&json!({"query":"Tauri 官方文档","numResults":3})).unwrap()
}
fn envelope(text: &str) -> Value {
    json!({"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":text}]}})
}

/// A bounded loopback-only test peer. Production endpoints cannot be set through tool arguments.
pub(crate) struct Server {
    pub(crate) endpoint: String,
    pub(crate) requests: Arc<Mutex<Vec<Value>>>,
    stopped: Arc<AtomicBool>,
    thread: Option<thread::JoinHandle<()>>,
}
impl Server {
    pub(crate) fn new(status: u16, body: String, delay: Duration) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://{}/mcp", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let captured = requests.clone();
        let stopped = Arc::new(AtomicBool::new(false));
        let stop = stopped.clone();
        let thread = thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                let (mut socket, _) = match listener.accept() {
                    Ok(socket) => socket,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                        continue;
                    }
                    Err(error) => panic!("search fixture accept: {error}"),
                };
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut bytes = Vec::new();
                let start = loop {
                    let mut chunk = [0; 4096];
                    let count = socket.read(&mut chunk).unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&chunk[..count]);
                    if let Some(at) = bytes.windows(4).position(|value| value == b"\r\n\r\n") {
                        break at + 4;
                    }
                };
                let headers = String::from_utf8_lossy(&bytes[..start]).to_lowercase();
                assert!(headers.starts_with("post /mcp "));
                assert!(
                    !headers.contains("authorization:"),
                    "search must never inherit model credentials"
                );
                let length: usize = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length:"))
                    .unwrap()
                    .trim()
                    .parse()
                    .unwrap();
                while bytes.len() < start + length {
                    let mut chunk = [0; 4096];
                    let count = socket.read(&mut chunk).unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&chunk[..count]);
                }
                let request: Value = serde_json::from_slice(&bytes[start..start + length]).unwrap();
                assert_eq!(request["method"], "tools/call");
                assert_eq!(request["params"]["name"], "web_search_exa");
                captured.lock().unwrap().push(request);
                let until = std::time::Instant::now() + delay;
                while std::time::Instant::now() < until && !stop.load(Ordering::SeqCst) {
                    thread::sleep(Duration::from_millis(5));
                }
                let response = format!("HTTP/1.1 {status} Fixture\r\nContent-Type: text/event-stream\r\nLocation: http://127.0.0.1:1/unreachable\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
                let _ = socket.write_all(response.as_bytes());
            }
        });
        Self {
            endpoint,
            requests,
            stopped,
            thread: Some(thread),
        }
    }
    pub(crate) fn success(delay: Duration) -> Self {
        Self::new(200, format!("event: message\r\ndata: {}\r\n\r\n", envelope("Title: Tauri Docs\nURL: https://v2.tauri.app/start/\nPublished: N/A\nHighlights:\nBuild desktop apps.")), delay)
    }
    pub(crate) async fn wait_request(&self) {
        tokio::time::timeout(Duration::from_secs(3), async {
            while self.requests.lock().unwrap().is_empty() {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap();
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        let result = self.thread.take().unwrap().join();
        if !thread::panicking() {
            result.unwrap();
        }
    }
}

#[test]
fn query_contract_rejects_endpoint_injection_and_invalid_bounds() {
    for value in [
        json!({"query":" "}),
        json!({"query":"x","url":"https://other.example"}),
        json!({"query":"x","numResults":0}),
        json!({"query":"x","numResults":6}),
        json!({"query":"x","numResults":1.5}),
        json!({"query":"汉".repeat(342)}),
    ] {
        assert!(arguments(&value).is_err(), "{value}");
    }
    assert_eq!(arguments(&json!({"query":"x"})).unwrap().num_results, 5);
}
#[test]
fn parses_json_and_sse_highlights_with_sources_and_honest_empty_results() {
    let input = envelope("Title: Tauri 官方\nURL: https://v2.tauri.app/start/\nPublished: N/A\nHighlights:\n原文摘录。\n\n---\n\nTitle: Next\nURL: https://example.com/next\nText: another");
    for body in [
        input.to_string(),
        format!("event: message\ndata: {input}\n\n"),
    ] {
        let result = parse_response(body.as_bytes(), &args()).unwrap();
        assert!(valid_result(&result));
        assert_eq!(result["sources"].as_array().unwrap().len(), 2);
        assert!(result["content"].as_str().unwrap().contains("原文摘录"));
        assert_eq!(result["truncated"], false);
    }
    let empty = parse_response(envelope("").to_string().as_bytes(), &args()).unwrap();
    assert_eq!(empty["sources"], json!([]));
    assert_eq!(empty["content"], "");
    assert!(parse_response(
        envelope("upstream changed layout").to_string().as_bytes(),
        &args()
    )
    .is_err());
}
#[test]
fn rpc_and_tool_failures_are_not_empty_success_and_urls_are_validated() {
    for value in [
        json!({"jsonrpc":"2.0","id":1,"error":{"code":-1}}),
        json!({"jsonrpc":"2.0","id":1,"result":{"isError":true,"content":[]}}),
        json!({"jsonrpc":"2.0","id":2,"result":{"content":[]}}),
    ] {
        assert!(parse_response(value.to_string().as_bytes(), &args()).is_err());
    }
    for url in [
        "javascript:alert(1)",
        "file:///tmp/secret",
        "https://user:secret@example.com/",
        "https:///",
        "http://",
    ] {
        assert!(parse_response(
            envelope(&format!("Title: Unsafe\nURL: {url}\nHighlights:\ntext"))
                .to_string()
                .as_bytes(),
            &args()
        )
        .is_err());
    }
    let duplicate = format!("data: {}\n\ndata: {}\n\n", envelope(""), envelope(""));
    assert!(parse_response(duplicate.as_bytes(), &args()).is_err());
}
#[test]
fn byte_and_serialized_budgets_mark_truncation_and_preserve_unicode() {
    let input = envelope(&format!(
        "Title: {}\nURL: https://example.com/\nHighlights:\n{}",
        "标题".repeat(200),
        "\u{0001}汉字".repeat(20000)
    ));
    let result = parse_response(input.to_string().as_bytes(), &args()).unwrap();
    assert!(valid_result(&result));
    assert_eq!(result["truncated"], true);
    assert!(result["content"].as_str().unwrap().len() <= MAX_CONTENT_BYTES);
    assert!(serde_json::to_vec(&result).unwrap().len() <= MAX_RESULT_BYTES);
}
#[tokio::test]
async fn http_request_is_bounded_and_never_redirects_or_inherits_credentials() {
    let peer = Server::success(Duration::ZERO);
    let result = request(&peer.endpoint, &args()).await.unwrap();
    assert!(valid_result(&result));
    assert_eq!(
        peer.requests.lock().unwrap()[0]["params"]["arguments"]["query"],
        args().query
    );
    for (status, body, code) in [
        (429, "rate limit".into(), "search-rate-limited"),
        (500, "error".into(), "search-unavailable"),
        (302, "".into(), "search-unavailable"),
        (
            200,
            "x".repeat(MAX_RESPONSE_BYTES + 1),
            "search-response-too-large",
        ),
        (200, "not json".into(), "search-invalid-response"),
    ] {
        let peer = Server::new(status, body, Duration::ZERO);
        assert_eq!(request(&peer.endpoint, &args()).await.unwrap_err(), code);
    }
}

#[tokio::test]
async fn stalled_http_search_has_a_classified_timeout() {
    let peer = Server::success(Duration::from_secs(3));
    assert_eq!(
        request_with_timeout(&peer.endpoint, &args(), Duration::from_millis(50))
            .await
            .unwrap_err(),
        "search-timeout"
    );
}

#[tokio::test]
#[ignore = "live keyless Exa smoke: public query only, no local files or provider credentials"]
async fn live_keyless_exa_search_returns_verified_sources() {
    let result = request(ENDPOINT, &args()).await.unwrap();
    assert!(valid_result(&result));
    assert!(!result["sources"].as_array().unwrap().is_empty());
    println!(
        "{}",
        json!({"provider":result["provider"],"sources":result["sources"],"truncated":result["truncated"],"retrievedAt":result["retrievedAt"]})
    );
}

#[test]
fn http_success_with_exa_free_tier_limit_remains_a_rate_limit_failure() {
    for value in [
        json!({"jsonrpc":"2.0","id":1,"result":{"isError":true,"content":[{"type":"text","text":"You have hit Exa's free MCP rate limit. Visit your dashboard."}]}}),
        json!({"jsonrpc":"2.0","id":1,"error":{"code":429,"message":"Request limit"}}),
    ] {
        assert_eq!(
            parse_response(value.to_string().as_bytes(), &args()).unwrap_err(),
            "search-rate-limited"
        );
    }
}
