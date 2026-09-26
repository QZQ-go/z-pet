use super::super::{genai_transport, types::AiTextOnlyChatMessage};
use super::{send, AiStreamEvent, StreamError};
use tauri::ipc::Channel;
use tokio::sync::watch;

pub(super) async fn stream_request(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    provider: &str,
    format: &str,
    model: &str,
    base_url: Option<&str>,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    let mut stream =
        genai_transport::start_text_stream(provider, format, model, base_url, key, messages)
            .await
            .map_err(StreamError::Native)?;
    loop {
        // A stopped request must drop the network stream even while the provider is silent.
        let delta = tokio::select! {
            biased;
            _ = cancel.changed() => return Err(StreamError::Cancelled),
            result = stream.next_text() => result.map_err(StreamError::Native)?,
        };
        if *cancel.borrow() {
            return Err(StreamError::Cancelled);
        }
        let finished = delta.is_none();
        send(
            channel,
            AiStreamEvent {
                request_id: request_id.into(),
                event_type: if finished { "completed" } else { "text-delta" }.into(),
                delta,
                intent: None,
                execution_id: None,
                category: None,
                outcome: None,
                source: None,
            },
        )
        .map_err(|_| StreamError::Channel)?;
        if finished {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use genai_transport::tests::{delta, end, message, serve, sse_headers};
    use serde_json::Value;
    use std::io::{Read, Write};
    use std::time::Duration;
    use tauri::ipc::InvokeResponseBody;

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

    #[tokio::test]
    async fn forwards_existing_channel_events_with_one_terminal() {
        let server = serve(|socket| {
            sse_headers(socket);
            write!(socket, "{}{}{}", delta("OK"), end(), delta("late")).unwrap();
        });
        let (_sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = event_channel();
        stream_request(
            &mut cancel,
            &channel,
            "request-1",
            "openai-compatible",
            "openai-chat-completions",
            "kimi-k3",
            Some(server.url.as_str()),
            "test-key".into(),
            vec![message("hello")],
        )
        .await
        .unwrap();
        let text = events.try_recv().unwrap();
        assert_eq!(text["requestId"], "request-1");
        assert_eq!(text["type"], "text-delta");
        assert_eq!(text["delta"], "OK");
        assert_eq!(events.try_recv().unwrap()["type"], "completed");
        assert!(events.try_recv().is_err());
        server.finish().await;
    }

    #[tokio::test]
    async fn cancellation_drops_silent_http_request_and_partial_stream() {
        for partial in [false, true] {
            let (ready, received) = tokio::sync::oneshot::channel();
            let server = serve(move |socket| {
                if partial {
                    sse_headers(socket);
                    socket.write_all(delta("partial").as_bytes()).unwrap();
                    socket.flush().unwrap();
                }
                ready.send(()).unwrap();
                let mut byte = [0];
                match socket.read(&mut byte) {
                    Ok(0) => {}
                    Err(error)
                        if matches!(
                            error.kind(),
                            std::io::ErrorKind::ConnectionReset
                                | std::io::ErrorKind::ConnectionAborted
                        ) => {}
                    other => panic!("cancel should close the in-flight socket: {other:?}"),
                }
            });
            let (sender, mut cancel) = watch::channel(false);
            let (channel, mut events) = event_channel();
            let request = stream_request(
                &mut cancel,
                &channel,
                "request-1",
                "openai-compatible",
                "openai-chat-completions",
                "kimi-k3",
                Some(server.url.as_str()),
                "test-key".into(),
                vec![message("hello")],
            );
            let stop = async {
                received.await.unwrap();
                if partial {
                    assert_eq!(events.recv().await.unwrap()["delta"], "partial");
                }
                sender.send(true).unwrap();
            };
            let (result, _) = tokio::time::timeout(Duration::from_secs(3), async {
                tokio::join!(request, stop)
            })
            .await
            .unwrap();
            assert!(matches!(result, Err(StreamError::Cancelled)));
            assert!(events.try_recv().is_err(), "cancel must not send completed");
            server.finish().await;
        }
    }
}
