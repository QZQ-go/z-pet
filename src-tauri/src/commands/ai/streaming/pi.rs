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

pub(super) fn pet_feedback_enabled(owner: &str) -> bool {
    cfg!(all(debug_assertions, target_os = "macos"))
        && owner == "pet-chat"
        && std::env::var("ZPET_AI_BACKEND").as_deref() == Ok("pi")
        && std::env::var("ZPET_PI_PET_FEEDBACK").as_deref() == Ok("1")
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

fn trace_execution(execution_id: &str, state: &str, outcome: Option<&str>) {
    append_native_diagnostic_event_with_payload(
        "pi-execution",
        if outcome == Some("failed") {
            "warn"
        } else {
            "info"
        },
        "Pi execution lifecycle",
        None,
        Some(json!({"executionId":execution_id,"category":"work","state":state,"outcome":outcome})),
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
    pet_feedback: bool,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    let stream = tokio::select! {
        biased;
        _ = cancel.changed() => return Err(StreamError::Cancelled),
        result = pi_transport::start_stream(model, key, messages, tools, file_desktop.is_some(), pet_feedback) => result.map_err(StreamError::Native)?,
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
    let result = forward_items(cancel, channel, request_id, &mut stream, file_desktop).await;
    if result.is_err() {
        stream.cancel().await;
    }
    result
}

async fn forward_items(
    cancel: &mut watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    stream: &mut pi_transport::TextStream,
    file_desktop: Option<&Path>,
) -> Result<(), StreamError> {
    let mut broker = None;
    let mut execution_sequence = 0usize;
    loop {
        let result = tokio::select! {
            biased;
            _ = cancel.changed() => return Err(StreamError::Cancelled),
            result = stream.next_item() => result.map_err(StreamError::Native)?,
        };
        if *cancel.borrow() {
            return Err(StreamError::Cancelled);
        }
        let result = match result {
            Some(pi_transport::StreamItem::WorkToolCall { id, arguments }) => {
                execution_sequence += 1;
                let execution_id = format!("execution-{execution_sequence}");
                send(
                    channel,
                    AiStreamEvent {
                        request_id: request_id.into(),
                        event_type: "chat-execution-started".into(),
                        delta: None,
                        intent: None,
                        execution_id: Some(execution_id.clone()),
                        category: Some("work".into()),
                        outcome: None,
                        source: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "started", None);
                let raw = match file_desktop {
                    Some(desktop) => {
                        match broker.get_or_insert_with(|| FileToolBroker::new(desktop)) {
                            Ok(broker) => broker.execute(&arguments, || *cancel.borrow()),
                            Err(code) => json!({"ok":false,"error":code}),
                        }
                    }
                    None => json!({"ok":false,"error":"unsupported-platform"}),
                };
                let result = tool_result(raw);
                let outcome = if result["ok"] == true {
                    "succeeded"
                } else if result["code"] == "cancelled" {
                    "cancelled"
                } else {
                    "failed"
                };
                send(
                    channel,
                    AiStreamEvent {
                        request_id: request_id.into(),
                        event_type: "chat-execution-ended".into(),
                        delta: None,
                        intent: None,
                        execution_id: Some(execution_id.clone()),
                        category: Some("work".into()),
                        outcome: Some(outcome.into()),
                        source: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "ended", Some(outcome));
                tokio::select! {
                    biased;
                    _ = cancel.changed() => return Err(StreamError::Cancelled),
                    result = stream.reply_tool(&id, result) => result.map_err(StreamError::Native)?,
                }
                continue;
            }
            Some(pi_transport::StreamItem::PetActionToolCall { id, suggestion }) => {
                let accepted = suggestion.is_some();
                if let Some(intent) = suggestion {
                    send(
                        channel,
                        AiStreamEvent {
                            request_id: request_id.into(),
                            event_type: "pet-action-suggestion".into(),
                            delta: None,
                            intent: Some(intent),
                            execution_id: None,
                            category: None,
                            outcome: None,
                            source: Some("pi-pet-feedback".into()),
                        },
                    )
                    .map_err(|_| StreamError::Channel)?;
                }
                let result = if accepted {
                    json!({"ok":true,"code":"accepted"})
                } else {
                    json!({"ok":false,"code":"rejected"})
                };
                tokio::select! {
                    biased;
                    _ = cancel.changed() => return Err(StreamError::Cancelled),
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
            let started = events.try_recv().unwrap();
            assert_eq!(started["requestId"], "pi-tool-test");
            assert_eq!(started["type"], "chat-execution-started");
            assert_eq!(started["category"], "work");
            assert!(started.get("delta").is_none());
            let ended = events.try_recv().unwrap();
            assert_eq!(ended["type"], "chat-execution-ended");
            assert_eq!(ended["executionId"], started["executionId"]);
            assert_eq!(
                ended["outcome"],
                if expected == "created" {
                    "succeeded"
                } else {
                    "failed"
                }
            );
            let text = events.try_recv().unwrap();
            let result: Value = serde_json::from_str(text["delta"].as_str().unwrap()).unwrap();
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

    #[tokio::test]
    async fn pet_action_suggestion_is_sanitized_without_working_lifecycle() {
        let (_sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        let stream = pi_transport::tests::pet_action_fixture(json!({
            "actionToken":"expression-happy",
            "emotion":"happy",
            "confidence":0.8
        }))
        .await;
        forward_stream(&mut cancel, &channel, "pet-action", stream, None)
            .await
            .unwrap();

        let action = events.try_recv().unwrap();
        assert_eq!(action["type"], "pet-action-suggestion");
        assert_eq!(action["source"], "pi-pet-feedback");
        assert_eq!(action["intent"]["actionToken"], "expression-happy");
        assert!(action.get("executionId").is_none());
        assert_eq!(events.try_recv().unwrap()["type"], "text-delta");
        assert_eq!(events.try_recv().unwrap()["type"], "completed");
        assert!(events.try_recv().is_err());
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

    #[cfg(unix)]
    #[tokio::test]
    async fn failed_protocol_and_closed_channel_reap_the_child_before_returning() {
        for mode in ["error-stall", "stall"] {
            let (_sender, mut cancel) = watch::channel(false);
            let stream = pi_transport::tests::fixture(mode).await;
            let pid = pi_transport::tests::child_pid(&stream);
            let channel =
                Channel::new(|_| Err(tauri::Error::AssetNotFound("closed channel".into())));
            let result = forward_stream(&mut cancel, &channel, "failed", stream, None).await;
            if mode == "error-stall" {
                assert!(matches!(result, Err(StreamError::Native(_))));
            } else {
                assert!(matches!(result, Err(StreamError::Channel)));
            }
            pi_transport::tests::assert_process_reaped(pid).await;
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn window_and_host_cancellation_reap_their_active_workers() {
        for host_exit in [false, true] {
            let registry = super::super::registry::Registry::default();
            let registration = registry.register("pet-chat", "closing").unwrap();
            let mut cancel = registration.receiver.clone();
            let stream = pi_transport::tests::fixture("stall").await;
            let pid = pi_transport::tests::child_pid(&stream);
            let (channel, mut events) = channel();
            let close = async {
                assert_eq!(events.recv().await.unwrap()["type"], "text-delta");
                if host_exit {
                    registry.cancel_all();
                } else {
                    registry.cancel_window("pet-chat");
                }
            };
            let (result, _) = tokio::join!(
                forward_stream(&mut cancel, &channel, "closing", stream, None),
                close,
            );
            assert!(matches!(result, Err(StreamError::Cancelled)));
            assert!(events.try_recv().is_err());
            pi_transport::tests::assert_process_reaped(pid).await;
        }
    }
}
