use super::*;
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
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
    let (tx, request) = mpsc::channel();
    let worker = thread::spawn(move || {
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut socket = loop {
            match listener.accept() {
                Ok((socket, _)) => break socket,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    assert!(
                        std::time::Instant::now() < deadline,
                        "client should connect"
                    );
                    thread::sleep(Duration::from_millis(5));
                }
                Err(error) => panic!("accept failed: {error}"),
            }
        };
        socket.set_nonblocking(false).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        socket
            .set_write_timeout(Some(Duration::from_secs(5)))
            .unwrap();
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
                    tx.send((headers.to_ascii_lowercase(), body)).unwrap();
                    break;
                }
            }
        }
        handler(&mut socket);
    });
    Server {
        url,
        request,
        worker,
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
            "openai-responses",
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
    let response = complete_text_chat(vec!["test-key".into()], "kimi-k3", &server.url, messages)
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
        "deepseek-flash",
        &server.url,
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
    let go = normalize_openai_compatible_base_url(Some("https://opencode.ai/zen/go/v1".into()));
    assert!(opencode_go_session_header(&go).is_some());
    assert!(extra_header_pairs(true).contains(&("x-opencode-session", OPENCODE_GO_SESSION)));
    for root in [
        "http://127.0.0.1:11434/v1",
        "https://api.example.com/v1",
        "https://opencode.ai/zen/v1",
    ] {
        let normalized = normalize_openai_compatible_base_url(Some(root.to_string()));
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
        "llama-3.2",
        &server.url,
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
async fn keyless_stream_omits_authorization_header() {
    let server = serve(|socket| {
        sse_headers(socket);
        write!(socket, "{}{}", delta("OK"), end()).unwrap();
    });
    let mut stream = start_text_stream(
        "llama-3.2",
        &server.url,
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
            "deepseek-flash",
            &server.url,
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
                    "deepseek-flash",
                    &server.url,
                    "test-key".into(),
                    vec![message("hello")],
                )
                .await
                .unwrap();
                stream.next_text().await.unwrap_err()
            } else {
                complete_text_chat(
                    vec!["test-key".into()],
                    "deepseek-flash",
                    &server.url,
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
        request(vec![message(" ")]).unwrap_err().failure_stage,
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
        request(vec![invalid]).unwrap_err().kind,
        "unsupported-capability"
    );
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
        "deepseek-flash",
        &server.url,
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
        "deepseek-flash",
        &server.url,
        "test-key".into(),
        vec![message("hello")],
    )
    .await
    .unwrap();
    assert_eq!(stream.next_text().await.unwrap().as_deref(), Some("OK"));
    assert!(stream.next_text().await.unwrap().is_none());
    server.finish().await;
}

#[tokio::test]
#[ignore = "needs a real keyless local OpenAI-compatible service, e.g. Ollama"]
async fn live_local_keyless_chat() {
    let base_url = std::env::var("ZPET_GENAI_LIVE_LOCAL_BASE_URL")
        .expect("set the local service API root, e.g. http://127.0.0.1:11434/v1");
    let model = std::env::var("ZPET_GENAI_LIVE_LOCAL_MODEL").expect("set a model served locally");
    let run = async {
        let mut stream = start_text_stream(&model, &base_url, String::new(), vec![message("Reply with exactly OK.")])
            .await
            .unwrap();
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await.unwrap() {
            text.push_str(&delta);
        }
        println!("{model}: streamed reply length {}", text.len());
        let response = complete_text_chat(
            vec![String::new()],
            &model,
            &base_url,
            vec![message("Reply with exactly OK.")],
        )
        .await
        .unwrap();
        println!("{model}: non-streaming reply length {}", response.text.len());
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
                model,
                super::super::types::OPENCODE_GO_BASE_URL,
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
                model,
                super::super::types::OPENCODE_GO_BASE_URL,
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
