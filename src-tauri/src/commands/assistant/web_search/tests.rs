use super::*;
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicBool, Ordering},
    thread,
};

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
