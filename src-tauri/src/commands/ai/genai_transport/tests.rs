use super::*;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::thread;

pub(crate) fn message(text: &str) -> AiTextOnlyChatMessage {
    AiTextOnlyChatMessage {
        role: "user".into(),
        content: text.into(),
        parts: Vec::new(),
    }
}

pub(crate) struct Server {
    pub url: String,
    pub request: mpsc::Receiver<(String, Value)>,
    worker: thread::JoinHandle<()>,
}

impl Server {
    pub async fn finish(self) {
        tokio::task::spawn_blocking(move || self.worker.join().expect("mock server should finish"))
            .await
            .expect("mock server join should finish");
    }
}

pub(crate) fn serve(handler: impl FnOnce(&mut TcpStream) + Send + 'static) -> Server {
    let (listener, sender, request) = bind_test_server();
    let url = test_server_url(&listener);
    let worker = thread::spawn(move || {
        let mut socket = accept_request(&listener);
        let (headers, body) = read_json_request(&mut socket);
        sender.send((headers, body)).unwrap();
        handler(&mut socket);
    });
    Server {
        url,
        request,
        worker,
    }
}

/// Serves `count` sequential requests (one connection each; responses should
/// send `Connection: close` so the client opens a fresh connection per request).
pub(crate) fn serve_requests(
    count: usize,
    handler: impl Fn(usize, &mut TcpStream) + Send + 'static,
) -> Server {
    let (listener, sender, request) = bind_test_server();
    let url = test_server_url(&listener);
    let worker = thread::spawn(move || {
        for index in 0..count {
            let mut socket = accept_request(&listener);
            let (headers, body) = read_json_request(&mut socket);
            sender.send((headers, body)).unwrap();
            handler(index, &mut socket);
        }
    });
    Server {
        url,
        request,
        worker,
    }
}

fn bind_test_server() -> (
    TcpListener,
    mpsc::Sender<(String, Value)>,
    mpsc::Receiver<(String, Value)>,
) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let (sender, request) = mpsc::channel();
    (listener, sender, request)
}

fn test_server_url(listener: &TcpListener) -> String {
    format!("http://{}/v1", listener.local_addr().unwrap())
}

fn accept_request(listener: &TcpListener) -> TcpStream {
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        match listener.accept() {
            Ok((socket, _)) => {
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                socket
                    .set_write_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                return socket;
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                assert!(
                    std::time::Instant::now() < deadline,
                    "client should connect"
                );
                thread::sleep(Duration::from_millis(5));
            }
            Err(error) => panic!("accept failed: {error}"),
        }
    }
}

fn read_json_request(socket: &mut TcpStream) -> (String, Value) {
    let mut bytes = Vec::new();
    let mut chunk = [0; 4096];
    loop {
        let count = socket.read(&mut chunk).unwrap();
        assert!(count > 0, "request should not be truncated");
        bytes.extend_from_slice(&chunk[..count]);
        if let Some(end) = bytes.windows(4).position(|part| part == b"\r\n\r\n") {
            let headers = String::from_utf8(bytes[..end].to_vec()).unwrap();
            let length = headers
                .lines()
                .filter_map(|line| line.split_once(':'))
                .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                .unwrap()
                .1
                .trim()
                .parse::<usize>()
                .unwrap();
            if bytes.len() >= end + 4 + length {
                let body = serde_json::from_slice(&bytes[end + 4..end + 4 + length]).unwrap();
                return (headers.to_ascii_lowercase(), body);
            }
        }
    }
}

pub(crate) fn sse_headers(socket: &mut TcpStream) {
    socket
        .write_all(
            b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
        )
        .unwrap();
}

pub(crate) fn delta(text: &str) -> String {
    format!(
        "data: {}\r\n\r\n",
        json!({"choices":[{"delta":{"content":text},"finish_reason":null}]})
    )
}

pub(crate) fn end() -> &'static str {
    "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\r\n\r\ndata: [DONE]\r\n\r\n"
}

#[test]
fn route_preserves_explicit_protocol_and_non_go_connections() {
    let eligible =
        |provider, model, format, base, tools| supports_route(provider, model, format, base, tools);
    for (provider, model, format, base) in [
        (
            "openai-compatible",
            "deepseek-flash",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1"),
        ),
        (
            "openai-compatible",
            "kimi-k3",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1/chat/completions/"),
        ),
        (
            "openai-compatible",
            "llama-3.2",
            "openai-chat-completions",
            Some("http://127.0.0.1:11434/v1"),
        ),
        (
            "openai-compatible",
            "glm-5.1",
            "openai-chat-completions",
            Some("https://api.example.com/v1/chat/completions"),
        ),
    ] {
        assert!(eligible(provider, model, format, base, false));
    }
    for (provider, model, format, base, tools) in [
        (
            "openai",
            "deepseek-flash",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1"),
            false,
        ),
        (
            "openai-compatible",
            "deepseek-flash",
            "openai-chat-completions",
            None,
            false,
        ),
        (
            "openai-compatible",
            "deepseek-flash",
            "openai-chat-completions",
            Some("  "),
            false,
        ),
        (
            "openai-compatible",
            "deepseek-flash",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1"),
            true,
        ),
        (
            "openai-compatible",
            "MiniMax-M2.5",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1"),
            false,
        ),
        (
            "openai-compatible",
            "other::kimi-k3",
            "openai-chat-completions",
            Some("https://opencode.ai/zen/go/v1"),
            false,
        ),
        (
            "openai-compatible",
            "qwen3-max",
            "openai-chat-completions",
            Some("http://127.0.0.1:11434/v1"),
            false,
        ),
        (
            "openai-compatible",
            "gpt-5.1-low",
            "openai-chat-completions",
            Some("http://127.0.0.1:11434/v1"),
            false,
        ),
        (
            "openai-compatible",
            "mimo-v2-xhigh",
            "openai-chat-completions",
            Some("http://127.0.0.1:11434/v1"),
            false,
        ),
        (
            "openai-compatible",
            "o4-minimal",
            "openai-chat-completions",
            Some("http://127.0.0.1:11434/v1"),
            false,
        ),
    ] {
        assert!(!eligible(provider, model, format, base, tools));
    }
}

#[tokio::test]
async fn completion_preserves_history_images_headers_and_reasoning_fallback() {
    let server = serve(|socket| {
        let body = json!({"model":"kimi-k3", "choices":[{"message":{"role":"assistant","content":null,"reasoning_content":"OK"},"finish_reason":"stop"}]}).to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let messages = vec![
        AiTextOnlyChatMessage {
            role: "system".into(),
            content: " persona ".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "assistant".into(),
            content: "previous".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "user".into(),
            content: "fallback text".into(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "look".into(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "image-1".into(),
                    media_type: "image/png".into(),
                    name: "test.png".into(),
                    size_bytes: 3,
                    width: None,
                    height: None,
                    data_url: Some("data:image/png;base64,YWJj".into()),
                },
            ],
        },
    ];
    let response = complete_text_chat(
        vec!["test-key".into()],
        "openai-compatible",
        "openai-chat-completions",
        "kimi-k3",
        Some(server.url.as_str()),
        messages,
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    assert!(response.pet_action_suggestions.is_empty());
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/chat/completions "));
    assert!(headers.contains("authorization: bearer test-key"));
    assert!(!headers.contains("x-opencode-session"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert_eq!(body["model"], "kimi-k3");
    assert_eq!(body["stream"], false);
    assert_eq!(
        body["messages"][0],
        json!({"role":"system","content":"persona"})
    );
    assert_eq!(
        body["messages"][1],
        json!({"role":"assistant","content":"previous"})
    );
    assert_eq!(
        body["messages"][2]["content"][0],
        json!({"type":"text","text":"look"})
    );
    assert_eq!(
        body["messages"][2]["content"][1]["image_url"]["url"],
        "data:image/png;base64,YWJj"
    );
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[tokio::test]
async fn stream_is_incremental_and_retains_repeated_utf8_deltas() {
    let (release, wait) = mpsc::channel();
    let server = serve(move |socket| {
        sse_headers(socket);
        let first = delta("你好");
        let split = first.find("你").unwrap() + 1;
        socket.write_all(&first.as_bytes()[..split]).unwrap();
        socket.flush().unwrap();
        socket.write_all(&first.as_bytes()[split..]).unwrap();
        socket.flush().unwrap();
        wait.recv_timeout(Duration::from_secs(5)).unwrap();
        write!(socket, "{}{}", delta("你好"), end()).unwrap();
    });
    let mut stream = start_text_stream(
        "openai-compatible",
        "openai-chat-completions",
        "deepseek-flash",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    let first = tokio::time::timeout(Duration::from_secs(3), stream.next_text())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(first.as_deref(), Some("你好"));
    release.send(()).unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("你好"));
    assert!(stream.next_text().await.unwrap().is_none());
    assert!(stream.next_text().await.unwrap().is_none());
    let (headers, body) = server.request.recv().unwrap();
    assert!(!headers.contains("x-opencode-session"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert_eq!(body["stream"], true);
    server.finish().await;
}

#[test]
fn session_header_pair_is_scoped_to_the_go_root() {
    let go = normalize_openai_compatible_base_url(Some("https://opencode.ai/zen/go/v1".into()))
        .expect("explicit go root must normalize");
    assert!(opencode_go_session_header(&go).is_some());
    assert!(extra_header_pairs(true).contains(&("x-opencode-session", OPENCODE_GO_SESSION)));
    for root in [
        "http://127.0.0.1:11434/v1",
        "https://api.example.com/v1",
        "https://opencode.ai/zen/v1",
    ] {
        let normalized = normalize_openai_compatible_base_url(Some(root.to_string()))
            .expect("explicit generic root must normalize");
        assert!(opencode_go_session_header(&normalized).is_none());
        assert!(
            !extra_header_pairs(false).contains(&("x-opencode-session", OPENCODE_GO_SESSION)),
            "generic root {root} must not carry the OpenCode Go session header"
        );
    }
}

#[tokio::test]
async fn keyless_completion_omits_authorization_and_session_headers() {
    let server = serve(|socket| {
        let body = json!({"model":"llama-3.2","choices":[{"message":{"role":"assistant","content":"OK"},"finish_reason":"stop"}]}).to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let response = complete_text_chat(
        vec![String::new()],
        "openai-compatible",
        "openai-chat-completions",
        "llama-3.2",
        Some(server.url.as_str()),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/chat/completions "));
    assert!(!headers.contains("authorization"));
    assert!(!headers.contains("x-opencode-session"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert_eq!(body["model"], "llama-3.2");
    server.finish().await;
}

#[tokio::test]
async fn keyless_responses_completion_omits_authorization_header() {
    let server = serve(|socket| {
        let body = json!({
            "id": "resp_keyless",
            "object": "response",
            "status": "completed",
            "model": "llama-3.2",
            "output": [{
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": "OK"}]
            }]
        })
        .to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let response = complete_text_chat(
        vec![String::new()],
        "openai-compatible",
        "openai-responses",
        "llama-3.2",
        Some(server.url.as_str()),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/responses "));
    assert!(!headers.contains("authorization"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert_eq!(body["model"], "llama-3.2");
    assert_eq!(body["stream"], false);
    server.finish().await;
}

#[tokio::test]
async fn keyless_stream_omits_authorization_header() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(socket, "{}{}", delta("OK"), end()).unwrap();
    });
    let mut stream = start_text_stream(
        "openai-compatible",
        "openai-chat-completions",
        "llama-3.2",
        Some(server.url.as_str()),
        String::new(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    let (headers, body) = server.request.recv().unwrap();
    assert!(!headers.contains("authorization"));
    assert!(!headers.contains("x-opencode-session"));
    assert_eq!(body["model"], "llama-3.2");
    assert_eq!(body["stream"], true);
    server.finish().await;
}

#[tokio::test]
async fn stream_rejects_truncation_malformed_and_empty_responses() {
    for body in [
        delta("partial"),
        "data: invalid-json\n\n".into(),
        end().into(),
    ] {
        let server = serve(move |socket| {
            sse_headers(socket);
            socket.write_all(body.as_bytes()).unwrap();
        });
        let mut stream = start_text_stream(
            "openai-compatible",
            "openai-chat-completions",
            "deepseek-flash",
            Some(server.url.as_str()),
            "test-key".into(),
            vec![message("hello")],
        )
        .await
        .unwrap();
        let error = loop {
            match stream.next_text().await {
                Err(error) => break error,
                Ok(Some(_)) => continue,
                Ok(None) => panic!("invalid response must not complete"),
            }
        };
        assert_eq!(error.kind, "provider-unavailable");
        server.finish().await;
    }
}

#[tokio::test]
async fn http_errors_keep_classification_and_redact_nested_bodies() {
    for (status, kind) in [
        (401, "invalid-credential"),
        (404, "model-unavailable"),
        (429, "rate-limited"),
    ] {
        for streaming in [false, true] {
            let server = serve(move |socket| {
                let body = "private-provider-response-secret";
                write!(socket, "HTTP/1.1 {status} Error\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
            });
            let error = if streaming {
                let mut stream = start_text_stream(
                    "openai-compatible",
                    "openai-chat-completions",
                    "deepseek-flash",
                    Some(server.url.as_str()),
                    "test-key".into(),
                    vec![message("hello")],
                )
                .await
                .unwrap();
                stream.next_text().await.unwrap_err()
            } else {
                complete_text_chat(
                    vec!["test-key".into()],
                    "openai-compatible",
                    "openai-chat-completions",
                    "deepseek-flash",
                    Some(server.url.as_str()),
                    vec![message("hello")],
                )
                .await
                .err()
                .unwrap()
            };
            assert_eq!(error.kind, kind);
            assert_eq!(error.status_code, Some(status));
            assert!(!format!("{error:?}").contains("secret"));
            server.finish().await;
        }
    }
}

#[test]
fn message_projection_rejects_invalid_images_and_empty_input() {
    assert_eq!(
        request(RouteKind::OpenAiChat, vec![message(" ")])
            .unwrap_err()
            .failure_stage,
        "request-build"
    );
    let mut invalid = message("hello");
    invalid.parts.push(AiChatMessagePart::Image {
        attachment_id: "image".into(),
        media_type: "image/png".into(),
        name: "image.png".into(),
        size_bytes: 3,
        width: None,
        height: None,
        data_url: Some("https://example.com/image.png".into()),
    });
    assert_eq!(
        request(RouteKind::OpenAiChat, vec![invalid])
            .unwrap_err()
            .kind,
        "unsupported-capability"
    );
}

#[test]
fn route_matches_anthropic_and_gemini_native_formats() {
    let eligible =
        |provider, model, format, base, tools| supports_route(provider, model, format, base, tools);
    for (provider, model, format, base) in [
        ("anthropic", "claude-haiku-none", "anthropic-messages", None),
        ("anthropic", "claude-haiku-zero", "anthropic-messages", None),
        (
            "anthropic",
            "claude-sonnet-4-5",
            "anthropic-messages",
            Some("https://api.anthropic.com/v1"),
        ),
        (
            "openai-compatible",
            "claude-sonnet-4-5",
            "anthropic-messages",
            Some("https://proxy.example.com/v1"),
        ),
        (
            "openai-compatible",
            "gemini-3-flash",
            "gemini-generate-content",
            Some("https://proxy.example.com/v1"),
        ),
        (
            "gemini",
            "gemini-2.5-flash",
            "gemini-generate-content",
            None,
        ),
        (
            "gemini",
            "gemini-2.5-flash",
            "gemini-generate-content",
            Some("https://generativelanguage.googleapis.com/v1beta"),
        ),
    ] {
        assert!(eligible(provider, model, format, base, false));
    }
    for (provider, model, format, base, tools) in [
        (
            "anthropic",
            "claude-sonnet-4-5",
            "ai-sdk-adapter-fallback",
            None,
            false,
        ),
        (
            "gemini",
            "gemini-2.5-flash",
            "ai-sdk-adapter-fallback",
            None,
            false,
        ),
        (
            "openai",
            "gpt-4o-mini",
            "ai-sdk-adapter-fallback",
            None,
            false,
        ),
        (
            "anthropic",
            "claude-sonnet-4-5",
            "anthropic-messages",
            None,
            true,
        ),
        (
            "gemini",
            "gemini-2.5-flash",
            "gemini-generate-content",
            None,
            true,
        ),
        (
            "openai-compatible",
            "gemini-3-flash",
            "gemini-generate-content",
            Some("https://proxy.example.com/v1"),
            true,
        ),
        (
            "openai-compatible",
            "gemini-3-flash-high",
            "gemini-generate-content",
            Some("https://proxy.example.com/v1"),
            false,
        ),
        (
            "gemini",
            "gemini-2.5-pro-high",
            "gemini-generate-content",
            None,
            false,
        ),
        (
            "gemini",
            "gemini-3-zero",
            "gemini-generate-content",
            None,
            false,
        ),
        (
            "anthropic",
            "set::claude",
            "anthropic-messages",
            None,
            false,
        ),
    ] {
        assert!(!eligible(provider, model, format, base, tools));
    }
}

#[tokio::test]
async fn anthropic_completion_maps_system_images_and_max_tokens() {
    let server = serve(|socket| {
        let body = json!({
            "id":"msg_1","type":"message","role":"assistant",
            "content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn"
        })
        .to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let messages = vec![
        AiTextOnlyChatMessage {
            role: "system".into(),
            content: "persona".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "user".into(),
            content: "look".into(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "look".into(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "image-1".into(),
                    media_type: "image/png".into(),
                    name: "test.png".into(),
                    size_bytes: 3,
                    width: None,
                    height: None,
                    data_url: Some("data:image/png;base64,YWJj".into()),
                },
            ],
        },
    ];
    let response = complete_text_chat(
        vec!["test-key".into()],
        "anthropic",
        "anthropic-messages",
        "claude-sonnet-4-5",
        Some(server.url.as_str()),
        messages,
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/messages "));
    assert!(headers.contains("x-api-key: test-key"));
    assert!(headers.contains("anthropic-version: 2023-06-01"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert!(!headers.contains("authorization"));
    assert_eq!(body["model"], "claude-sonnet-4-5");
    assert_eq!(body["max_tokens"], 1024);
    assert_eq!(body["system"], "persona");
    assert_eq!(body["messages"][0]["role"], "user");
    assert_eq!(
        body["messages"][0]["content"][0],
        json!({"type":"text","text":"look"})
    );
    assert_eq!(body["messages"][0]["content"][1]["type"], "image");
    assert_eq!(
        body["messages"][0]["content"][1]["source"]["type"],
        "base64"
    );
    assert_eq!(
        body["messages"][0]["content"][1]["source"]["media_type"],
        "image/png"
    );
    assert_eq!(body["messages"][0]["content"][1]["source"]["data"], "YWJj");
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[tokio::test]
async fn anthropic_stream_parses_text_deltas() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(
            socket,
            "event: content_block_start\ndata: {}\n\nevent: content_block_delta\ndata: {}\n\nevent: message_stop\ndata: {}\n\n",
            json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),
            json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}),
            json!({"type":"message_stop"}),
        )
        .unwrap();
    });
    let mut stream = start_text_stream(
        "anthropic",
        "anthropic-messages",
        "claude-sonnet-4-5",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/messages "));
    assert_eq!(body["stream"], true);
    assert_eq!(body["max_tokens"], 1024);
    server.finish().await;
}

#[tokio::test]
async fn gemini_completion_maps_contents_system_instruction_and_max_tokens() {
    let server = serve(|socket| {
        let body = json!({
            "candidates":[{"content":{"parts":[{"text":"OK"}],"role":"model"},"finishReason":"STOP"}]
        })
        .to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let messages = vec![
        AiTextOnlyChatMessage {
            role: "system".into(),
            content: "persona".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "user".into(),
            content: "look".into(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "look".into(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "image-1".into(),
                    media_type: "image/png".into(),
                    name: "test.png".into(),
                    size_bytes: 3,
                    width: None,
                    height: None,
                    data_url: Some("data:image/png;base64,YWJj".into()),
                },
            ],
        },
    ];
    let response = complete_text_chat(
        vec!["test-key".into()],
        "gemini",
        "gemini-generate-content",
        "gemini-2.5-flash",
        Some(server.url.as_str()),
        messages,
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/models/gemini-2.5-flash:generatecontent "));
    assert!(headers.contains("x-goog-api-key: test-key"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert_eq!(
        body["systemInstruction"],
        json!({"parts":[{"text":"persona"}]})
    );
    assert_eq!(body["contents"][0]["role"], "user");
    assert_eq!(body["contents"][0]["parts"][0], json!({"text":"look"}));
    assert_eq!(
        body["contents"][0]["parts"][1]["inline_data"]["mime_type"],
        "image/png"
    );
    assert_eq!(
        body["contents"][0]["parts"][1]["inline_data"]["data"],
        "YWJj"
    );
    assert_eq!(body["generationConfig"]["maxOutputTokens"], 1024);
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[tokio::test]
async fn gemini_stream_parses_sse_chunks() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(
            socket,
            "data: {}\n\ndata: {}\n\n",
            json!({"candidates":[{"content":{"parts":[{"text":"OK"}],"role":"model"}}]}),
            json!({"candidates":[{"content":{"parts":[{}],"role":"model"},"finishReason":"STOP"}]}),
        )
        .unwrap();
    });
    let mut stream = start_text_stream(
        "gemini",
        "gemini-generate-content",
        "gemini-2.5-flash",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    let (headers, _body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/models/gemini-2.5-flash:streamgeneratecontent"));
    server.finish().await;
}

#[tokio::test]
async fn anthropic_and_gemini_without_credentials_fail_before_request() {
    for (provider, format, model) in [
        ("anthropic", "anthropic-messages", "claude-sonnet-4-5"),
        ("gemini", "gemini-generate-content", "gemini-2.5-flash"),
    ] {
        let error = complete_text_chat(
            Vec::new(),
            provider,
            format,
            model,
            Some("https://api.example.com"),
            vec![message("hello")],
        )
        .await
        .unwrap_err();
        assert_eq!(error.kind, "missing-credential");
        assert_eq!(error.failure_stage, "credential");
        let error = match start_text_stream(
            provider,
            format,
            model,
            Some("https://api.example.com"),
            String::new(),
            vec![message("hello")],
        )
        .await
        {
            Ok(_) => panic!("keyless {provider} stream must fail before the request"),
            Err(error) => error,
        };
        assert_eq!(error.kind, "missing-credential");
    }
}

#[tokio::test]
async fn hidden_reasoning_counts_toward_the_stream_content_budget() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(
            socket,
            "data: {{\"choices\":[{{\"delta\":{{\"reasoning_content\":\"abcd\"}}}}]}}\n\n{}{}",
            delta("OK"),
            end()
        )
        .unwrap();
    });
    let mut stream = start_text_stream(
        "openai-compatible",
        "openai-chat-completions",
        "deepseek-flash",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    stream.content_bytes = MAX_CONTENT_BYTES - 5;
    assert_eq!(
        stream.next_text().await.unwrap_err().kind,
        "provider-unavailable"
    );
    server.finish().await;
}

#[tokio::test]
async fn reasoning_is_not_forwarded_as_visible_text() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(socket, "data: {{\"choices\":[{{\"delta\":{{\"reasoning_content\":\"private reasoning\"}}}}]}}\n\n{}{}", delta("OK"), end()).unwrap();
    });
    let mut stream = start_text_stream(
        "openai-compatible",
        "openai-chat-completions",
        "deepseek-flash",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    server.finish().await;
}

#[test]
fn route_matches_openai_responses_format() {
    let eligible =
        |model, base| supports_route("openai-compatible", model, "openai-responses", base, false);
    assert!(eligible("gpt-5.4-mini", Some("https://api.example.com/v1")));
    assert!(eligible(
        "openai/gpt-5.5",
        Some("https://api.example.com/v1")
    ));
    assert!(!eligible("gpt-5.4-mini", None));
    assert!(eligible("gpt-5.5-low", Some("https://api.example.com/v1")));
    assert!(!eligible("team::gpt-x", Some("https://api.example.com/v1")));
    assert!(!supports_route(
        "openai-compatible",
        "gpt-5.4-mini",
        "openai-responses",
        Some("https://api.example.com/v1"),
        true
    ));
    assert!(!supports_route(
        "openai",
        "gpt-4o-mini",
        "openai-responses",
        Some("https://api.openai.com/v1"),
        false
    ));
}

#[test]
fn compatibility_reasons_preserve_only_sdk_rewrites() {
    let go = Some("https://opencode.ai/zen/go/v1/chat/completions/");
    let custom = Some("https://example.com/v1");
    for (model, format, base, tools, expected) in [
        (
            "plain",
            "openai-chat-completions",
            custom,
            true,
            Some("pet-action-tools"),
        ),
        (
            "team::model",
            "openai-chat-completions",
            custom,
            false,
            Some("model-namespace"),
        ),
        (
            "MiniMax-M2.5",
            "openai-chat-completions",
            go,
            false,
            Some("opencode-go-minimax"),
        ),
        (
            "MiniMax-M2.5",
            "openai-chat-completions",
            custom,
            false,
            None,
        ),
        (
            "qwen3-max",
            "openai-chat-completions",
            custom,
            false,
            Some("model-reasoning-suffix"),
        ),
        (
            "qwen3-max",
            "openai-chat-completions",
            go,
            false,
            Some("model-reasoning-suffix"),
        ),
        ("qwen3-max", "openai-responses", custom, false, None),
        (
            "claude-haiku-max",
            "anthropic-messages",
            custom,
            false,
            Some("model-reasoning-suffix"),
        ),
        (
            "claude-haiku-None",
            "anthropic-messages",
            custom,
            false,
            Some("model-reasoning-suffix"),
        ),
        (
            "claude-haiku-none",
            "anthropic-messages",
            custom,
            false,
            None,
        ),
        (
            "claude-haiku-zero",
            "anthropic-messages",
            custom,
            false,
            None,
        ),
        (
            "gemini-3-zero",
            "gemini-generate-content",
            custom,
            false,
            Some("model-reasoning-suffix"),
        ),
        (
            "plain",
            "openai-responses",
            None,
            false,
            Some("missing-base-url"),
        ),
        (
            "plain",
            "ai-sdk-adapter-fallback",
            custom,
            false,
            Some("format-unsupported"),
        ),
    ] {
        assert_eq!(
            fallback_reason("openai-compatible", model, format, base, tools),
            expected,
            "{model} / {format} / {base:?}"
        );
    }
}

#[tokio::test]
async fn newly_eligible_models_keep_wire_id_protocol_and_reasoning() {
    for (format, model, key) in [
        ("openai-chat-completions", "MiniMax-M2.5", "test-key"),
        ("openai-chat-completions", "MiniMax-M2.5", ""),
        ("openai-responses", "gpt-5.5-low", "test-key"),
        ("openai-responses", "qwen3-max", "test-key"),
        ("anthropic-messages", "claude-test-none", "test-key"),
        ("anthropic-messages", "claude-test-zero", "test-key"),
    ] {
        for streaming in [false, true] {
            let responses = format == "openai-responses";
            let anthropic = format == "anthropic-messages";
            let server = serve(move |socket| {
                if streaming {
                    sse_headers(socket);
                    if responses {
                        write!(socket, "data: {}\n\ndata: {}\n\n",
                            json!({"type":"response.output_text.delta","delta":"OK"}),
                            json!({"type":"response.completed","response":{"id":"resp_1","status":"completed","model":model,"output":[]}})
                        ).unwrap();
                    } else if anthropic {
                        write!(socket, "event: content_block_start\ndata: {}\n\nevent: content_block_delta\ndata: {}\n\nevent: message_stop\ndata: {}\n\n",
                            json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),
                            json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}),
                            json!({"type":"message_stop"})
                        ).unwrap();
                    } else {
                        write!(socket, "{}{}", delta("OK"), end()).unwrap();
                    }
                } else {
                    let body = if responses {
                        json!({"id":"resp_1","object":"response","status":"completed","model":model,
                            "output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"OK"}]}]})
                    } else if anthropic {
                        json!({"id":"msg_1","type":"message","role":"assistant","model":model,
                            "content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn"})
                    } else {
                        json!({"model":model,"choices":[{"message":{"role":"assistant","content":"OK"},"finish_reason":"stop"}]})
                    }.to_string();
                    write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}", body.len(), body).unwrap();
                }
            });
            assert!(supports_route(
                "openai-compatible",
                model,
                format,
                Some(&server.url),
                false
            ));
            if streaming {
                let mut stream = start_text_stream(
                    "openai-compatible",
                    format,
                    model,
                    Some(&server.url),
                    key.into(),
                    vec![message("hello")],
                )
                .await
                .unwrap();
                assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
                assert!(stream.next_text().await.unwrap().is_none());
            } else {
                let result = complete_text_chat(
                    vec![key.into()],
                    "openai-compatible",
                    format,
                    model,
                    Some(&server.url),
                    vec![message("hello")],
                )
                .await
                .unwrap();
                assert_eq!(result.text, "OK");
            }
            let (headers, body) = server.request.recv().unwrap();
            assert!(headers.starts_with(if responses {
                "post /v1/responses "
            } else if anthropic {
                "post /v1/messages "
            } else {
                "post /v1/chat/completions "
            }));
            assert_eq!(
                headers.contains("authorization: bearer test-key"),
                !key.is_empty() && !anthropic
            );
            assert_eq!(headers.contains("x-api-key: test-key"), anthropic);
            assert!(!headers.contains("x-opencode-session"));
            assert_eq!(body["model"], model);
            assert_eq!(body["stream"], streaming);
            assert!(body.get("reasoning_effort").is_none());
            assert!(body.get("tools").is_none());
            assert!(body.get("thinking").is_none());
            if responses {
                assert_eq!(body["reasoning"]["effort"], "high");
                assert_eq!(body["store"], false);
            }
            server.finish().await;
        }
    }
}

#[tokio::test]
async fn responses_completion_maps_instructions_reasoning_and_images() {
    let server = serve(|socket| {
        let body = json!({
            "id":"resp_1","object":"response","status":"completed","model":"gpt-5.4-mini",
            "output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"OK"}]}]
        })
        .to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    });
    let messages = vec![
        AiTextOnlyChatMessage {
            role: "system".into(),
            content: "persona".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "user".into(),
            content: "look".into(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "look".into(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "image-1".into(),
                    media_type: "image/png".into(),
                    name: "test.png".into(),
                    size_bytes: 3,
                    width: None,
                    height: None,
                    data_url: Some("data:image/png;base64,YWJj".into()),
                },
            ],
        },
    ];
    let response = complete_text_chat(
        vec!["test-key".into()],
        "openai-compatible",
        "openai-responses",
        "gpt-5.4-mini",
        Some(server.url.as_str()),
        messages,
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/responses "));
    assert!(headers.contains("authorization: bearer test-key"));
    assert!(headers.contains("user-agent: z-pet/"));
    assert!(!headers.contains("x-opencode-session"));
    assert_eq!(body["model"], "gpt-5.4-mini");
    assert_eq!(body["instructions"], "persona");
    assert_eq!(body["store"], false);
    assert_eq!(body["stream"], false);
    assert_eq!(body["reasoning"]["effort"], "high");
    assert_eq!(body["input"][0]["role"], "user");
    assert_eq!(
        body["input"][0]["content"][0],
        json!({"type":"input_text","text":"look"})
    );
    assert_eq!(body["input"][0]["content"][1]["type"], "input_image");
    assert_eq!(
        body["input"][0]["content"][1]["image_url"],
        "data:image/png;base64,YWJj"
    );
    assert!(body.get("tools").is_none());
    server.finish().await;
}

#[tokio::test]
async fn responses_completion_retries_alternate_model_candidate() {
    let server = serve_requests(2, |index, socket| {
        if index == 0 {
            let body = r#"{"error":{"message":"The model `gpt-5.5` does not exist"}}"#;
            write!(
                socket,
                "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        } else {
            let body = json!({
                "id":"resp_2","object":"response","status":"completed","model":"openai/gpt-5.5",
                "output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"OK"}]}]
            })
            .to_string();
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        }
    });
    let response = complete_text_chat(
        vec!["test-key".into()],
        "openai-compatible",
        "openai-responses",
        "gpt-5.5",
        Some(server.url.as_str()),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(response.text, "OK");
    let (first_headers, first_body) = server.request.recv().unwrap();
    assert!(first_headers.starts_with("post /v1/responses "));
    assert_eq!(first_body["model"], "gpt-5.5");
    let (_second_headers, second_body) = server.request.recv().unwrap();
    assert_eq!(second_body["model"], "openai/gpt-5.5");
    server.finish().await;
}

#[tokio::test]
async fn responses_stream_parses_output_deltas() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(
            socket,
            "data: {}\n\ndata: {}\n\n",
            json!({"type":"response.output_text.delta","delta":"OK"}),
            json!({"type":"response.completed","response":{"id":"resp_1","status":"completed","model":"gpt-5.4-mini","output":[]}}),
        )
        .unwrap();
    });
    let mut stream = start_text_stream(
        "openai-compatible",
        "openai-responses",
        "gpt-5.4-mini",
        Some(server.url.as_str()),
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/responses "));
    assert_eq!(body["stream"], true);
    assert_eq!(body["reasoning"]["effort"], "high");
    assert_eq!(body["instructions"], LEGACY_RESPONSES_DEFAULT_INSTRUCTIONS);
    server.finish().await;
}

#[tokio::test]
#[ignore = "needs a real keyless local OpenAI-compatible service, e.g. Ollama"]
async fn live_local_keyless_chat() {
    let base_url = std::env::var("ZPET_GENAI_LIVE_LOCAL_BASE_URL")
        .expect("set the local service API root, e.g. http://127.0.0.1:11434/v1");
    let model = std::env::var("ZPET_GENAI_LIVE_LOCAL_MODEL").expect("set a model served locally");
    let run = async {
        let mut stream = start_text_stream(
            "openai-compatible",
            "openai-chat-completions",
            &model,
            Some(base_url.as_str()),
            String::new(),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await.unwrap() {
            text.push_str(&delta);
        }
        println!("{model}: streamed reply length {}", text.len());
        let response = complete_text_chat(
            vec![String::new()],
            "openai-compatible",
            "openai-chat-completions",
            &model,
            Some(base_url.as_str()),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        println!(
            "{model}: non-streaming reply length {}",
            response.text.len()
        );
    };
    tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
}

#[tokio::test]
#[ignore = "uses a configured OpenAI-compatible Responses credential and consumes quota"]
async fn live_openai_responses_chat() {
    let credential_ref = std::env::var("ZPET_GENAI_LIVE_RESPONSES_CREDENTIAL_REF")
        .expect("set a local credential reference, not a key");
    let base_url =
        std::env::var("ZPET_GENAI_LIVE_RESPONSES_BASE_URL").expect("set the API root URL");
    let model = std::env::var("ZPET_GENAI_LIVE_RESPONSES_MODEL").expect("set a model id");
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("configured credential");
    let run = async {
        let mut stream = start_text_stream(
            "openai-compatible",
            "openai-responses",
            &model,
            Some(base_url.as_str()),
            key.clone(),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        let started = std::time::Instant::now();
        let mut first = None;
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await.unwrap() {
            first.get_or_insert(started.elapsed());
            text.push_str(&delta);
        }
        println!(
            "{model}: streamed reply length {}, first={first:?}",
            text.len()
        );
        let response = complete_text_chat(
            vec![key],
            "openai-compatible",
            "openai-responses",
            &model,
            Some(base_url.as_str()),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        println!(
            "{model}: non-streaming reply length {}",
            response.text.len()
        );
    };
    tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
}

#[tokio::test]
#[ignore = "uses a configured Anthropic Messages credential and consumes quota"]
async fn live_anthropic_messages_chat() {
    let credential_ref = std::env::var("ZPET_GENAI_LIVE_ANTHROPIC_CREDENTIAL_REF")
        .expect("set a local credential reference, not a key");
    let base_url =
        std::env::var("ZPET_GENAI_LIVE_ANTHROPIC_BASE_URL").expect("set the API root URL");
    let model = std::env::var("ZPET_GENAI_LIVE_ANTHROPIC_MODEL").expect("set a model id");
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("configured credential");
    let run = async {
        let mut stream = start_text_stream(
            "openai-compatible",
            "anthropic-messages",
            &model,
            Some(base_url.as_str()),
            key.clone(),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        let started = std::time::Instant::now();
        let mut first = None;
        let mut text = String::new();
        let mut chunks = 0;
        while let Some(delta) = stream.next_text().await.unwrap() {
            first.get_or_insert(started.elapsed());
            text.push_str(&delta);
            chunks += 1;
        }
        assert!(
            text.contains("OK"),
            "expected a short OK reply, got: {text}"
        );
        println!(
            "{model}: stream chunks={chunks}, first={first:?}, total={:?}",
            started.elapsed()
        );
        let response = complete_text_chat(
            vec![key],
            "openai-compatible",
            "anthropic-messages",
            &model,
            Some(base_url.as_str()),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        assert!(response.text.contains("OK"));
        println!("{model}: non-streaming OK");
    };
    tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
}

#[tokio::test]
#[ignore = "uses a configured Gemini GenerateContent credential and consumes quota"]
async fn live_gemini_generate_content_chat() {
    let credential_ref = std::env::var("ZPET_GENAI_LIVE_GEMINI_CREDENTIAL_REF")
        .expect("set a local credential reference, not a key");
    let base_url = std::env::var("ZPET_GENAI_LIVE_GEMINI_BASE_URL").expect("set the API root URL");
    let model = std::env::var("ZPET_GENAI_LIVE_GEMINI_MODEL").expect("set a model id");
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("configured credential");
    let run = async {
        let mut stream = start_text_stream(
            "openai-compatible",
            "gemini-generate-content",
            &model,
            Some(base_url.as_str()),
            key.clone(),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        let started = std::time::Instant::now();
        let mut first = None;
        let mut text = String::new();
        let mut chunks = 0;
        while let Some(delta) = stream.next_text().await.unwrap() {
            first.get_or_insert(started.elapsed());
            text.push_str(&delta);
            chunks += 1;
        }
        assert!(
            text.contains("OK"),
            "expected a short OK reply, got: {text}"
        );
        println!(
            "{model}: stream chunks={chunks}, first={first:?}, total={:?}",
            started.elapsed()
        );
        let response = complete_text_chat(
            vec![key],
            "openai-compatible",
            "gemini-generate-content",
            &model,
            Some(base_url.as_str()),
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        assert!(response.text.contains("OK"));
        println!("{model}: non-streaming OK");
    };
    tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
}

#[tokio::test]
#[ignore = "uses a configured local OpenCode Go credential and consumes subscription quota"]
async fn live_opencode_go_chat() {
    let credential_ref = std::env::var("ZPET_GENAI_LIVE_CREDENTIAL_REF")
        .expect("set a local credential reference, not a key");
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("configured credential");
    for model in ["deepseek-flash", "kimi-k3"] {
        let started = std::time::Instant::now();
        let run = async {
            let mut stream = start_text_stream(
                "openai-compatible",
                "openai-chat-completions",
                model,
                Some(super::super::types::OPENCODE_GO_BASE_URL),
                key.clone(),
                vec![message("Reply with exactly OK.")],
            )
            .await
            .unwrap();
            let mut first = None;
            let mut text = String::new();
            let mut chunks = 0;
            while let Some(delta) = stream.next_text().await.unwrap() {
                first.get_or_insert(started.elapsed());
                text.push_str(&delta);
                chunks += 1;
            }
            assert!(text.contains("OK"), "expected a short OK reply");
            println!(
                "{model}: stream chunks={chunks}, first={first:?}, total={:?}",
                started.elapsed()
            );
            let response = complete_text_chat(
                vec![key.clone()],
                "openai-compatible",
                "openai-chat-completions",
                model,
                Some(super::super::types::OPENCODE_GO_BASE_URL),
                vec![message("Reply with exactly OK.")],
            )
            .await
            .unwrap();
            assert!(response.text.contains("OK"));
            println!("{model}: non-streaming OK");
        };
        tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
    }
}

/// Real-endpoint vision check for the OpenCode Go route: sends a 128x64 PNG
/// (left half olive, right half violet) through the full genai transport and
/// asserts the model describes both colors. Spatial + uncommon colors cannot
/// be answered without actually seeing the image.
#[tokio::test]
#[ignore = "uses a configured local OpenCode Go credential and consumes subscription quota"]
async fn live_opencode_go_image_chat() {
    let credential_ref = std::env::var("ZPET_GENAI_LIVE_CREDENTIAL_REF")
        .expect("set a local credential reference, not a key");
    let key = super::super::credentials::ai_get_local_credential_for_ref(
        Some(credential_ref),
        "openai-compatible".into(),
        None,
    )
    .unwrap()
    .expect("configured credential");
    const OLIVE_VIOLET_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAIAAAABACAIAAABdtOgoAAAA3ElEQVR4nO3RQQnAQADEwJN+Iuqshiqij2EhEAWTc++Z7jnvdF6wAdtxwQZ4xAYM5wUbsB0XbIBHbMBwXrAB23HBBnjEBgznBRuwHRdsgEdswHBesAHbccEGeMQGDOcFG7AdF2yAR2zAcF6wAdtxwQZ4xAYM5wUbsB0XbIBHbMBwXrAB23HBBnjEBgznBRuwHRdsgEdswHBesAHbccEGeMQGDOcFG7AdF2yAR2zAcF6wAdtxwQZ4xAYM5wUbsB0XbIBHbMBwXrAB23HBBnjEBgznBRuwHRdsgEdswHBesAHbccEGeMQGDOcFG7AdF2yAR2zAcF6wAdtxwQZ4xAYM5wUbsB0XbIBHbMBwXrAB23HBBnjEBgznBRuwHRdsgEdswHBesAHbccEGeMQGDOcFG7AdF2yAR2zAcF6wAdtxwQZ4xAYM5wUbsB0XbIBHbMBwXrAB23HBBnjEBgznBRuwHRdsgEf80we1rHI7JQfavAAAAABJRU5ErkJggg==";
    let run = async {
        let mut stream = start_text_stream(
            "openai-compatible",
            "openai-chat-completions",
            "deepseek-flash",
            Some(super::super::types::OPENCODE_GO_BASE_URL),
            key,
            vec![
                AiTextOnlyChatMessage {
                    role: "system".into(),
                    content: "You are the current desktop pet in z-pet.".into(),
                    parts: Vec::new(),
                },
                AiTextOnlyChatMessage {
                    role: "user".into(),
                    content: String::new(),
                    parts: vec![
                        AiChatMessagePart::Text {
                            text: "图中有左右两个色块。请分别说出左边色块和右边色块的颜色名称。"
                                .into(),
                        },
                        AiChatMessagePart::Image {
                            attachment_id: "image-live-1".into(),
                            media_type: "image/png".into(),
                            name: "olive-violet.png".into(),
                            size_bytes: 277,
                            width: Some(128),
                            height: Some(64),
                            data_url: Some(format!(
                                "data:image/png;base64,{OLIVE_VIOLET_PNG_BASE64}"
                            )),
                        },
                    ],
                },
            ],
        )
        .await
        .unwrap();
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await.unwrap() {
            text.push_str(&delta);
        }
        println!("live image reply: {text}");
        let normalized = text.to_lowercase();
        let left_ok = normalized.contains("橄榄") || normalized.contains("olive");
        let right_ok = normalized.contains("紫")
            || normalized.contains("purple")
            || normalized.contains("violet");
        assert!(
            left_ok && right_ok,
            "model did not see the image; reply: {text}"
        );
    };
    tokio::time::timeout(CHAT_TIMEOUT, run).await.unwrap();
}

#[tokio::test]
async fn opencode_go_adapter_stream_preserves_image_parts() {
    let server = serve(|socket| {
        sse_headers(socket);
        socket.write_all(delta("ok").as_bytes()).unwrap();
        socket.write_all(end().as_bytes()).unwrap();
    });
    let messages = vec![
        AiTextOnlyChatMessage {
            role: "system".into(),
            content: "persona".into(),
            parts: Vec::new(),
        },
        AiTextOnlyChatMessage {
            role: "user".into(),
            content: String::new(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "你能看到这张图嘛".into(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "image-1".into(),
                    media_type: "image/png".into(),
                    name: "test.png".into(),
                    size_bytes: 3,
                    width: None,
                    height: None,
                    data_url: Some("data:image/png;base64,YWJj".into()),
                },
            ],
        },
    ];
    let chat_request = request(RouteKind::OpenAiChat, messages).unwrap();
    let target = ServiceTarget {
        endpoint: Endpoint::from_owned(format!("{}/", server.url)),
        auth: AuthData::from_single("test-key"),
        model: genai::ModelIden::new(AdapterKind::OpenCodeGo, "deepseek-flash"),
    };
    let stream_options = options(RouteKind::OpenAiChat, Some(server.url.as_str()));
    let response = Client::default()
        .exec_chat_stream(target, chat_request, Some(&stream_options))
        .await;
    let mut response = match response {
        Ok(response) => response,
        Err(error) => panic!("exec_chat_stream error: {error:?}"),
    };
    // The HTTP request fires lazily; consume events until the stream ends.
    while let Some(event) = response.stream.next().await {
        assert!(event.is_ok(), "stream event failed: {event:?}");
    }
    drop(response);
    let (headers, body) = server.request.recv().unwrap();
    assert!(
        headers.starts_with("post /v1/chat/completions "),
        "unexpected request line: {headers}"
    );
    let content = &body["messages"][1]["content"];
    assert!(
        content.is_array(),
        "user content should be multipart: {body}"
    );
    assert_eq!(content[1]["type"], "image_url", "body: {body}");
    assert_eq!(
        content[1]["image_url"]["url"], "data:image/png;base64,YWJj",
        "body: {body}"
    );
    server.finish().await;
}
