use super::super::pi_file_tool::FileToolBroker;
use super::super::{pi_transport, types::AiTextOnlyChatMessage};
use super::{send, AiStreamEvent, StreamError};
use crate::commands::diagnostics::append_native_diagnostic_event_with_payload;
use serde_json::{json, Value};
use std::path::Path;
use tauri::ipc::Channel;
use tokio::sync::watch;

pub(super) fn file_tools_enabled(owner: &str) -> bool {
    cfg!(all(debug_assertions, target_os = "macos"))
        && owner == "pet-chat"
        && std::env::var("ZPET_AI_BACKEND").as_deref() == Ok("pi")
        && std::env::var("ZPET_PI_FILE_TOOLS").as_deref() == Ok("1")
}

fn tool_result(value: Value) -> Value {
    if value["ok"] == true {
        return json!({"ok":true,"code":"created","bytes":value["bytes"].as_u64().unwrap_or(0)});
    }
    let code = match value["error"].as_str() {
        Some("invalid-arguments") => "invalid-arguments",
        Some("workspace-unavailable" | "moved-root") => "invalid-path",
        Some("content-too-large") => "content-too-large",
        Some("file-exists") => "already-exists",
        Some("cancelled") => "cancelled",
        Some("tool-budget-exceeded") => "tool-budget",
        Some("unsupported-platform") => "unsupported-platform",
        _ => "io-error",
    };
    json!({"ok":false,"code":code})
}

fn trace_tool(request_id: &str, id: &str, state: &str, code: &str, bytes: u64) {
    append_native_diagnostic_event_with_payload(
        "pi-file-tool",
        if state == "failed" { "warn" } else { "info" },
        "Pi file tool lifecycle",
        None,
        Some(
            json!({"requestId":request_id,"toolCallId":id,"backend":"pi","tool":"create_text_file","state":state,"code":code,"bytes":bytes,"scope":"desktop-test-directory"}),
        ),
    );
}

pub(super) async fn stream_request(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_desktop: Option<&Path>,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    let stream = tokio::select! {
        biased;
        _ = cancel.changed() => return Err(StreamError::Cancelled),
        result = pi_transport::start_stream(model, key, messages, tools, file_desktop.is_some()) => result.map_err(StreamError::Native)?,
    };
    forward_stream(cancel, channel, request_id, stream, file_desktop).await
}

async fn forward_stream(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    mut stream: pi_transport::TextStream,
    file_desktop: Option<&Path>,
) -> Result<(), StreamError> {
    let mut broker = None;
    loop {
        let result = tokio::select! {
            biased;
            _ = cancel.changed() => { stream.cancel().await; return Err(StreamError::Cancelled); },
            result = stream.next_item() => result.map_err(StreamError::Native)?,
        };
        if *cancel.borrow() {
            stream.cancel().await;
            return Err(StreamError::Cancelled);
        }
        let result = match result {
            Some(pi_transport::StreamItem::ToolCall { id, arguments }) => {
                trace_tool(request_id, &id, "started", "pending", 0);
                let desktop = file_desktop.ok_or_else(|| {
                    StreamError::Native(super::super::types::AiNativeChatError::new(
                        "unsupported-capability",
                    ))
                })?;
                let result = broker.get_or_insert_with(|| FileToolBroker::new(desktop));
                let raw = match result {
                    Ok(broker) => broker.execute(&arguments, || *cancel.borrow()),
                    Err(code) => json!({"ok":false,"error":code}),
                };
                let result = tool_result(raw);
                trace_tool(
                    request_id,
                    &id,
                    if result["ok"] == true {
                        "completed"
                    } else {
                        "failed"
                    },
                    result["code"].as_str().unwrap_or("io-error"),
                    result["bytes"].as_u64().unwrap_or(0),
                );
                tokio::select! {
                    biased;
                    _ = cancel.changed() => { stream.cancel().await; return Err(StreamError::Cancelled); },
                    result = stream.reply_tool(&id, result) => result.map_err(StreamError::Native)?,
                }
                continue;
            }
            Some(pi_transport::StreamItem::Text(text)) => Some(text),
            None => None,
        };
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

    #[cfg(target_os = "macos")]
    fn test_desktop() -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!(
            "zpet-pi-native-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&path).unwrap();
        std::fs::canonicalize(path).unwrap()
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn native_tool_loop_writes_and_returns_only_sanitized_results() {
        let desktop = test_desktop();
        let (_sender, mut cancel) = watch::channel(false);
        let args = json!({"filename":"proof.txt","content":"native tool proof\n"});
        for (arguments, expected) in [
            (args.clone(), "created"),
            (args, "already-exists"),
            (
                json!({"filename":"../escape.txt","content":"no"}),
                "invalid-arguments",
            ),
        ] {
            let (channel, mut events) = channel();
            let stream = pi_transport::tests::tool_fixture("ok", arguments, true).await;
            forward_stream(
                &mut cancel,
                &channel,
                "pi-tool-test",
                stream,
                Some(&desktop),
            )
            .await
            .unwrap();
            let event = events.try_recv().unwrap();
            assert_eq!(event["requestId"], "pi-tool-test");
            let result: Value = serde_json::from_str(event["delta"].as_str().unwrap()).unwrap();
            assert_eq!(result["code"], expected);
            assert!(result.get("filename").is_none());
            assert_eq!(events.try_recv().unwrap()["type"], "completed");
            assert!(events.try_recv().is_err());
        }
        assert_eq!(
            std::fs::read_to_string(desktop.join("z-pet-pi-test/proof.txt")).unwrap(),
            "native tool proof\n"
        );
        assert!(!desktop.join("escape.txt").exists());
        std::fs::remove_dir_all(desktop).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn cancelled_channel_cannot_begin_a_file_tool() {
        let desktop = test_desktop();
        let (sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        let stream = pi_transport::tests::tool_fixture(
            "cancel-before-tool",
            json!({"filename":"never.txt","content":"no"}),
            true,
        )
        .await;
        let stop = async move {
            assert_eq!(events.recv().await.unwrap()["type"], "text-delta");
            sender.send(true).unwrap();
        };
        let (result, _) = tokio::join!(
            forward_stream(&mut cancel, &channel, "cancel-tool", stream, Some(&desktop)),
            stop
        );
        assert!(matches!(result, Err(StreamError::Cancelled)));
        assert!(!desktop.join("z-pet-pi-test").exists());
        std::fs::remove_dir_all(desktop).unwrap();
    }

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
            None,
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
            forward_stream(&mut cancel, &channel, "pi-request", stream, None),
            stop
        );
        assert!(matches!(result, Err(StreamError::Cancelled)));
        assert!(events.try_recv().is_err());
    }
}
