use super::super::genai_transport::tests::{message, serve, sse_headers};
use super::*;
use std::io::{Read, Write};
use std::time::Duration;
use tauri::ipc::InvokeResponseBody;
use tokio::sync::watch;

fn event_channel() -> (
    Channel<AiStreamEvent>,
    tokio::sync::mpsc::UnboundedReceiver<Value>,
) {
    let (sender, receiver) = tokio::sync::mpsc::unbounded_channel();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(json) = body else {
            panic!("expected JSON event")
        };
        sender.send(serde_json::from_str(&json).unwrap()).unwrap();
        Ok(())
    });
    (channel, receiver)
}

#[derive(Clone, Copy, Debug)]
enum SilentResponse {
    BeforeHeaders,
    SseHeaders,
    PartialSse,
    PartialJson,
    PartialError,
}

async fn assert_legacy_cancellation(response: SilentResponse) {
    let (ready, received) = tokio::sync::oneshot::channel();
    let server = serve(move |socket| {
        match response {
            SilentResponse::BeforeHeaders => {}
            SilentResponse::SseHeaders => sse_headers(socket),
            SilentResponse::PartialSse => {
                sse_headers(socket);
                socket
                    .write_all(
                        b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"partial\"}\n\n",
                    )
                    .unwrap();
            }
            SilentResponse::PartialJson => {
                socket
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 128\r\nConnection: close\r\n\r\n{\"output_text\":\"partial",
                    )
                    .unwrap();
            }
            SilentResponse::PartialError => {
                socket
                    .write_all(
                        b"HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nContent-Length: 128\r\nConnection: close\r\n\r\n{\"error\":\"partial",
                    )
                    .unwrap();
            }
        }
        socket.flush().unwrap();
        ready.send(()).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let mut byte = [0];
        match socket.read(&mut byte) {
            Ok(0) => {}
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::ConnectionAborted
                ) => {}
            other => panic!("{response:?}: cancellation must close the HTTP socket: {other:?}"),
        }
    });
    let (sender, mut cancel) = watch::channel(false);
    let (channel, mut events) = event_channel();
    let request = stream_request(
        &mut cancel,
        &channel,
        "legacy-cancel",
        "openai-compatible",
        "team::model",
        "openai-responses",
        Some(server.url.as_str()),
        "test-key".into(),
        false,
        vec![message("hello")],
        None,
        false,
        false,
        None,
    );
    let stop = async {
        received.await.unwrap();
        if matches!(response, SilentResponse::PartialSse) {
            let event = events.recv().await.unwrap();
            assert_eq!(event["type"], "text-delta");
            assert_eq!(event["delta"], "partial");
        } else {
            // Let headers/partial bodies reach their respective pending reads.
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        sender.send(true).unwrap();
    };
    let (result, _) = timeout(Duration::from_secs(3), async {
        tokio::join!(request, stop)
    })
    .await
    .unwrap_or_else(|_| panic!("{response:?}: cancellation must finish within three seconds"));
    assert!(
        matches!(result, Err(StreamError::Cancelled)),
        "{response:?}: unexpected result: {result:?}"
    );
    assert!(
        events.try_recv().is_err(),
        "{response:?}: cancellation must not emit completed or late deltas"
    );
    let (headers, body) = server.request.recv().unwrap();
    assert!(headers.starts_with("post /v1/responses "));
    assert_eq!(body["model"], "team::model");
    server.finish().await;
}

#[tokio::test]
async fn legacy_cancellation_before_response_headers_closes_http_request() {
    assert_legacy_cancellation(SilentResponse::BeforeHeaders).await;
}

#[tokio::test]
async fn legacy_cancellation_after_sse_headers_closes_http_request() {
    assert_legacy_cancellation(SilentResponse::SseHeaders).await;
}

#[tokio::test]
async fn legacy_cancellation_after_partial_sse_closes_http_request() {
    assert_legacy_cancellation(SilentResponse::PartialSse).await;
}

#[tokio::test]
async fn legacy_cancellation_during_success_json_body_closes_http_request() {
    assert_legacy_cancellation(SilentResponse::PartialJson).await;
}

#[tokio::test]
async fn legacy_cancellation_during_error_body_closes_http_request() {
    assert_legacy_cancellation(SilentResponse::PartialError).await;
}

#[tokio::test]
async fn compatible_gemini_format_reaches_genai_and_legacy_http_routes() {
    for (model, fallback_reason) in [
        ("gemini-3-flash", None),
        ("gemini-3-flash-high", Some("model-reasoning-suffix")),
        ("team::gemini-3-flash", Some("model-namespace")),
    ] {
        let server = serve(|socket| {
            sse_headers(socket);
            write!(
                socket,
                "data: {}\n\ndata: {}\n\n",
                serde_json::json!({"candidates":[{"content":{"parts":[{"text":"Gemini OK"}],"role":"model"}}]}),
                serde_json::json!({"candidates":[{"content":{"parts":[{}],"role":"model"},"finishReason":"STOP"}]}),
            )
            .unwrap();
        });
        let format = resolve_native_ai_api_format(
            "openai-compatible",
            Some("gemini-generate-content".into()),
        );
        assert_eq!(format, "gemini-generate-content");
        assert_eq!(
            super::super::genai_transport::fallback_reason(
                "openai-compatible",
                model,
                &format,
                Some(server.url.as_str()),
                false,
            ),
            fallback_reason,
        );
        let (_sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = event_channel();
        timeout(
            Duration::from_secs(3),
            stream_request(
                &mut cancel,
                &channel,
                "gemini-route",
                "openai-compatible",
                model,
                &format,
                Some(server.url.as_str()),
                "test-key".into(),
                false,
                vec![message("hello")],
                None,
                false,
                false,
                None,
            ),
        )
        .await
        .unwrap()
        .unwrap();
        let (headers, body) = server.request.recv().unwrap();
        assert!(headers.starts_with(&format!(
            "post /v1/models/{model}:streamgeneratecontent?alt=sse "
        )));
        assert!(headers.contains("x-goog-api-key: test-key"));
        assert!(!headers.contains("authorization:"));
        assert_eq!(body["contents"][0]["role"], "user");
        assert_eq!(body["contents"][0]["parts"][0]["text"], "hello");
        assert_eq!(body["generationConfig"]["maxOutputTokens"], 1024);
        let text = events.try_recv().unwrap();
        assert_eq!(text["requestId"], "gemini-route");
        assert_eq!(text["type"], "text-delta");
        assert_eq!(text["delta"], "Gemini OK");
        assert_eq!(events.try_recv().unwrap()["type"], "completed");
        assert!(events.try_recv().is_err());
        server.finish().await;
    }
}
