use super::super::{pi_transport, types::AiTextOnlyChatMessage};
use super::{send, AiStreamEvent, StreamError};
use tauri::ipc::Channel;
use tokio::sync::watch;

pub(super) async fn stream_request(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    let stream = tokio::select! {
        biased;
        _ = cancel.changed() => return Err(StreamError::Cancelled),
        result = pi_transport::start_text_stream(model, key, messages, tools) => result.map_err(StreamError::Native)?,
    };
    forward_stream(cancel, channel, request_id, stream).await
}

async fn forward_stream(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    mut stream: pi_transport::TextStream,
) -> Result<(), StreamError> {
    loop {
        let result = tokio::select! {
            biased;
            _ = cancel.changed() => { stream.cancel().await; return Err(StreamError::Cancelled); },
            result = stream.next_text() => result.map_err(StreamError::Native)?,
        };
        if *cancel.borrow() {
            stream.cancel().await;
            return Err(StreamError::Cancelled);
        }
        let finished = result.is_none();
        send(
            channel,
            AiStreamEvent {
                request_id: request_id.into(),
                event_type: if finished { "completed" } else { "text-delta" }.into(),
                delta: result,
                intent: None,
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
    use serde_json::Value;
    use tauri::ipc::InvokeResponseBody;

    fn channel() -> (
        Channel<AiStreamEvent>,
        tokio::sync::mpsc::UnboundedReceiver<Value>,
    ) {
        let (sender, receiver) = tokio::sync::mpsc::unbounded_channel();
        let channel = Channel::new(move |body| {
            let InvokeResponseBody::Json(json) = body else {
                panic!("expected JSON")
            };
            sender.send(serde_json::from_str(&json).unwrap()).unwrap();
            Ok(())
        });
        (channel, receiver)
    }

    #[tokio::test]
    async fn forwards_existing_channel_events_and_one_completion() {
        let (_sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        forward_stream(
            &mut cancel,
            &channel,
            "pi-request",
            pi_transport::tests::fixture("ok").await,
        )
        .await
        .unwrap();
        let delta = events.try_recv().unwrap();
        assert_eq!(delta["requestId"], "pi-request");
        assert_eq!(delta["type"], "text-delta");
        assert_eq!(delta["delta"], "OK");
        assert_eq!(events.try_recv().unwrap()["type"], "completed");
        assert!(events.try_recv().is_err());
    }

    #[tokio::test]
    async fn cancellation_during_silent_stream_has_no_success_terminal() {
        let (sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        let stream = pi_transport::tests::fixture("stall").await;
        let stop = async move {
            assert_eq!(events.recv().await.unwrap()["type"], "text-delta");
            sender.send(true).unwrap();
            events
        };
        let (result, mut events) = tokio::join!(
            forward_stream(&mut cancel, &channel, "pi-request", stream),
            stop
        );
        assert!(matches!(result, Err(StreamError::Cancelled)));
        assert!(events.try_recv().is_err());
    }
}
