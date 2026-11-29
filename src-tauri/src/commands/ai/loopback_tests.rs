//! Shared deterministic loopback HTTP fixtures for AI transport tests.
//! ZP-2026-0129 retirement: these helpers used to live in the genai
//! transport tests; the Pi transport tests keep consuming them after the
//! legacy executors were deleted.
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use super::types::AiTextOnlyChatMessage;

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
    serve_requests_with_body(count, move |index, _, socket| handler(index, socket))
}

pub(crate) fn serve_requests_with_body(
    count: usize,
    handler: impl Fn(usize, &Value, &mut TcpStream) + Send + 'static,
) -> Server {
    let (listener, sender, request) = bind_test_server();
    let url = test_server_url(&listener);
    let worker = thread::spawn(move || {
        for index in 0..count {
            let mut socket = accept_request(&listener);
            let (headers, body) = read_json_request(&mut socket);
            sender.send((headers, body.clone())).unwrap();
            handler(index, &body, &mut socket);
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
    // 并行测试会同时冷启动多个 node worker；Windows 上杀毒扫描与进程调度会把
    // 首次连接推后，5 秒上限会在负载下变成 flake。期限只是上限，正常路径不等待。
    let deadline = std::time::Instant::now() + Duration::from_secs(30);
    loop {
        match listener.accept() {
            Ok((socket, _)) => {
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(30)))
                    .unwrap();
                socket
                    .set_write_timeout(Some(Duration::from_secs(30)))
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
