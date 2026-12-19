use super::super::{
    pi_transport::{self, TurnToolCapabilities},
    types::{AiModelRequestOptions, AiTextOnlyChatMessage},
};
use super::{hosted::HostedToolNote, send, AiStreamEvent, StreamError, StreamEventSink};
use crate::commands::assistant::TaskGuard;
use crate::commands::diagnostics::append_native_diagnostic_event_with_payload;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
#[cfg(test)]
use tauri::ipc::Channel;
use tokio::sync::watch;

#[cfg(test)]
mod assistant_integration;

pub(super) fn pet_feedback_enabled(owner: &str) -> bool {
    cfg!(debug_assertions)
        && super::super::pi_runtime::supported_platform()
        && matches!(owner, "pet-chat" | "pet-quick-input")
        && std::env::var("ZPET_PI_PET_FEEDBACK").as_deref() == Ok("1")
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

pub(super) async fn stream_request_with_preset(
    cancel: &mut watch::Receiver<bool>,
    channel: &dyn StreamEventSink,
    request_id: &str,
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    task: Option<&mut TaskGuard>,
    capabilities: TurnToolCapabilities,
    base: Option<&str>,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    let context = task
        .as_ref()
        .map(|task| {
            let compact = capabilities.has_app_tools()
                && model_request_options
                    .context_window
                    .is_some_and(|window| window <= 32_768);
            task.capability_context(compact, capabilities.has_app_tools())
        })
        .unwrap_or_default();
    let stream = pi_transport::start_stream_with_route(
        model,
        key,
        messages,
        tools,
        capabilities,
        base,
        &context,
        service_preset_id,
        credential_policy,
        provider_id,
        api_format,
        model_request_options,
        Some(cancel),
    )
    .await
    .map_err(|error| {
        if error.kind == "cancelled" {
            StreamError::Cancelled
        } else {
            StreamError::Native(error)
        }
    })?;
    forward_stream(cancel, channel, request_id, stream, task).await
}

async fn forward_stream(
    cancel: &mut watch::Receiver<bool>,
    channel: &dyn StreamEventSink,
    request_id: &str,
    mut stream: pi_transport::TextStream,
    mut task: Option<&mut TaskGuard>,
) -> Result<(), StreamError> {
    let result = forward_items(
        cancel,
        channel,
        request_id,
        &mut stream,
        task.as_deref_mut(),
    )
    .await;
    if result.is_err() {
        if let Some(task) = task {
            tokio::join!(task.close_process_sessions(), stream.cancel());
        } else {
            stream.cancel().await;
        }
    }
    result
}

async fn forward_items(
    cancel: &mut watch::Receiver<bool>,
    channel: &dyn StreamEventSink,
    request_id: &str,
    stream: &mut pi_transport::TextStream,
    task: Option<&mut TaskGuard>,
) -> Result<(), StreamError> {
    let mut task = task;
    let mut remaining = Duration::from_secs(120);
    let mut execution_sequence = 0usize;
    loop {
        let started = Instant::now();
        let result = tokio::select! {
            biased;
            _ = cancel.changed() => return Err(StreamError::Cancelled),
            result = tokio::time::timeout(remaining, stream.next_item()) => result.map_err(|_| StreamError::Native(super::super::types::AiNativeChatError::new("request-timeout")))?.map_err(StreamError::Native)?,
        };
        remaining = remaining.saturating_sub(started.elapsed());
        if *cancel.borrow() {
            return Err(StreamError::Cancelled);
        }
        let result = match result {
            Some(pi_transport::StreamItem::SessionCommit(commit)) => {
                channel
                    .session_commit(&commit)
                    .map_err(|_| StreamError::Channel)?;
                continue;
            }
            Some(pi_transport::StreamItem::WorkToolCall {
                id,
                name,
                arguments,
            }) => {
                let operations_before = task.as_deref().and_then(TaskGuard::operations_len);
                note_tool_call(channel, &id, Some(&name));
                let authorization = match task.as_deref_mut() {
                    Some(task) => task.authorize(&name, &arguments, cancel).await,
                    None => Err(json!({"ok":false,"code":"unsupported-capability"})),
                };
                if *cancel.borrow() {
                    return Err(StreamError::Cancelled);
                }
                let prepared = match authorization {
                    Ok(prepared) => prepared,
                    Err(result) => {
                        if result["code"] == "cancelled" {
                            return Err(StreamError::Cancelled);
                        }
                        note_tool_operation(channel, task.as_deref(), operations_before, &id);
                        reply(cancel, stream, &id, result, None).await?;
                        continue;
                    }
                };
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
                        cancellation_reason: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "started", None);
                let outcome = prepared.execute_async(cancel).await;
                let result = outcome.result;
                let outcome_label = if result["ok"] == true {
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
                        outcome: Some(outcome_label.into()),
                        source: None,
                        cancellation_reason: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "ended", Some(outcome_label));
                if result["code"] == "cancelled" {
                    return Err(StreamError::Cancelled);
                }
                note_tool_operation(channel, task.as_deref(), operations_before, &id);
                reply(cancel, stream, &id, result, outcome.image.as_ref()).await?;
                continue;
            }
            Some(pi_transport::StreamItem::DailyToolCall {
                id,
                name,
                arguments,
            }) => {
                let operations_before = task.as_deref().and_then(TaskGuard::operations_len);
                note_tool_call(channel, &id, Some(&name));
                let Some(task) = task.as_deref_mut() else {
                    note_tool_operation(channel, None, operations_before, &id);
                    reply(
                        cancel,
                        stream,
                        &id,
                        json!({"ok":false,"code":"unsupported-capability"}),
                        None,
                    )
                    .await?;
                    continue;
                };
                let prepared = if name == "web_fetch" {
                    task.authorize_web_fetch(&arguments, cancel)
                        .await
                        .map(DailyOperation::Fetch)
                } else {
                    task.authorize_image_material(&name, &arguments, cancel)
                        .await
                        .map(DailyOperation::Image)
                };
                if *cancel.borrow() {
                    return Err(StreamError::Cancelled);
                }
                let result = match prepared {
                    Ok(prepared) => {
                        execution_sequence += 1;
                        let execution_id = format!("execution-{execution_sequence}");
                        work_execution(channel, request_id, &execution_id, None)?;
                        let result = prepared.execute(cancel).await;
                        let outcome = match (result["ok"].as_bool(), result["code"].as_str()) {
                            (Some(true), _) => "succeeded",
                            (_, Some("cancelled")) => "cancelled",
                            _ => "failed",
                        };
                        work_execution(channel, request_id, &execution_id, Some(outcome))?;
                        result
                    }
                    Err(result) => result,
                };
                if result["code"] == "cancelled" {
                    return Err(StreamError::Cancelled);
                }
                note_tool_operation(channel, Some(&*task), operations_before, &id);
                reply(cancel, stream, &id, result, None).await?;
                continue;
            }
            Some(pi_transport::StreamItem::SearchToolCall { id, arguments }) => {
                let operations_before = task.as_deref().and_then(TaskGuard::operations_len);
                note_tool_call(channel, &id, Some("web_search"));
                let authorization = match task.as_deref_mut() {
                    Some(task) => task.authorize_search(&arguments, cancel).await,
                    None => Err(json!({"ok":false,"code":"unsupported-capability"})),
                };
                if *cancel.borrow() {
                    return Err(StreamError::Cancelled);
                }
                let prepared = match authorization {
                    Ok(prepared) => prepared,
                    Err(result) => {
                        if result["code"] == "cancelled" {
                            return Err(StreamError::Cancelled);
                        }
                        note_tool_operation(channel, task.as_deref(), operations_before, &id);
                        reply(cancel, stream, &id, result, None).await?;
                        continue;
                    }
                };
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
                        cancellation_reason: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "started", None);
                let result = prepared.execute(cancel).await;
                let outcome_label = if result["ok"] == true {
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
                        outcome: Some(outcome_label.into()),
                        source: None,
                        cancellation_reason: None,
                    },
                )
                .map_err(|_| StreamError::Channel)?;
                trace_execution(&execution_id, "ended", Some(outcome_label));
                if result["code"] == "cancelled" {
                    return Err(StreamError::Cancelled);
                }
                note_tool_operation(channel, task.as_deref(), operations_before, &id);
                reply(cancel, stream, &id, result, None).await?;
                continue;
            }
            Some(pi_transport::StreamItem::PetActionToolCall { id, suggestion }) => {
                // The pet's own action suggestion is feedback, not work the user asked for.
                note_tool_call(channel, &id, None);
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
                            cancellation_reason: None,
                        },
                    )
                    .map_err(|_| StreamError::Channel)?;
                }
                let result = if accepted {
                    json!({"ok":true,"code":"accepted"})
                } else {
                    json!({"ok":false,"code":"rejected"})
                };
                if result["code"] == "cancelled" {
                    return Err(StreamError::Cancelled);
                }
                reply(cancel, stream, &id, result, None).await?;
                continue;
            }
            Some(pi_transport::StreamItem::AppToolCall {
                id,
                name,
                arguments,
            }) => {
                // Application tools only exist for owned assistant tasks; the host
                // chat window executes the app-facing half after native validation.
                let operations_before = task.as_deref().and_then(TaskGuard::operations_len);
                note_tool_call(channel, &id, Some(&name));
                let authorization = match task.as_deref_mut() {
                    Some(task) => task.authorize_app_tool(&name, &arguments, cancel).await,
                    None => Err(json!({"ok":false,"code":"unsupported-capability"})),
                };
                if *cancel.borrow() {
                    return Err(StreamError::Cancelled);
                }
                let prepared = match authorization {
                    Ok(prepared) => prepared,
                    Err(result) => {
                        if result["code"] == "cancelled" {
                            return Err(StreamError::Cancelled);
                        }
                        note_tool_operation(channel, task.as_deref(), operations_before, &id);
                        reply(cancel, stream, &id, result, None).await?;
                        continue;
                    }
                };
                let track_execution =
                    !prepared.waits_for_host() || !channel.window_tool_executions_start_on_claim();
                execution_sequence += 1;
                let execution_id = format!("execution-{execution_sequence}");
                if track_execution {
                    work_execution(channel, request_id, &execution_id, None)?;
                }
                let result = prepared.execute_async(cancel).await;
                let outcome_label = if result["ok"] == true {
                    "succeeded"
                } else if result["code"] == "cancelled" {
                    "cancelled"
                } else {
                    "failed"
                };
                if track_execution {
                    work_execution(channel, request_id, &execution_id, Some(outcome_label))?;
                }
                if result["code"] == "cancelled" {
                    return Err(StreamError::Cancelled);
                }
                note_tool_operation(channel, task.as_deref(), operations_before, &id);
                reply(cancel, stream, &id, result, None).await?;
                continue;
            }
            Some(pi_transport::StreamItem::Text(text)) => Some(text),
            None => None,
        };
        let finished = result.is_none();
        if finished {
            if let Some(task) = task.as_deref_mut() {
                task.close_process_sessions().await;
            }
        }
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
                cancellation_reason: None,
            },
        )
        .map_err(|_| StreamError::Channel)?;
        if finished {
            return Ok(());
        }
    }
}

enum DailyOperation {
    Fetch(crate::commands::assistant::web_fetch::PreparedPublicRequest),
    Image(crate::commands::assistant::image_material::PreparedImageMaterial),
}

impl DailyOperation {
    async fn execute(self, cancel: &mut watch::Receiver<bool>) -> Value {
        match self {
            Self::Fetch(operation) => operation.execute(cancel).await,
            Self::Image(operation) => operation.execute(cancel).await,
        }
    }
}

fn work_execution(
    channel: &dyn StreamEventSink,
    request_id: &str,
    id: &str,
    outcome: Option<&str>,
) -> Result<(), StreamError> {
    let (event_type, state) = if outcome.is_some() {
        ("chat-execution-ended", "ended")
    } else {
        ("chat-execution-started", "started")
    };
    send(
        channel,
        AiStreamEvent {
            request_id: request_id.into(),
            event_type: event_type.into(),
            delta: None,
            intent: None,
            execution_id: Some(id.into()),
            category: Some("work".into()),
            outcome: outcome.map(str::to_owned),
            source: None,
            cancellation_reason: None,
        },
    )
    .map_err(|_| StreamError::Channel)?;
    trace_execution(id, state, outcome);
    Ok(())
}

/// Tell the sink that the worker asked for a tool call, before anything is
/// authorized or run.
fn note_tool_call(channel: &dyn StreamEventSink, id: &str, name: Option<&str>) {
    channel.tool_note(HostedToolNote::Call {
        id: id.into(),
        name: name.map(str::to_owned),
    });
}

/// Tell the sink which broker operation answers a tool call, before the result
/// goes back to the worker. The broker appends an operation while answering a
/// call when it records one, so the newest operation since `before` is the one
/// for this call.
fn note_tool_operation(
    channel: &dyn StreamEventSink,
    task: Option<&TaskGuard>,
    before: Option<usize>,
    id: &str,
) {
    channel.tool_note(HostedToolNote::Operation {
        id: id.into(),
        operation: task.and_then(|task| task.operation_appended(before)),
    });
}

async fn reply(
    cancel: &mut watch::Receiver<bool>,
    stream: &mut pi_transport::TextStream,
    id: &str,
    result: serde_json::Value,
    image: Option<&crate::commands::assistant::ImagePayload>,
) -> Result<(), StreamError> {
    tokio::select! {
        biased;
        _ = cancel.changed() => Err(StreamError::Cancelled),
        result = tokio::time::timeout(Duration::from_secs(10), stream.reply_tool(id, result, image)) =>
            result.map_err(|_| StreamError::Native(super::super::types::AiNativeChatError::new("request-timeout")))?.map_err(StreamError::Native),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use tauri::ipc::InvokeResponseBody;

    #[tokio::test]
    async fn unauthorized_tool_does_not_emit_a_working_lifecycle() {
        let (_sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        let stream = pi_transport::tests::tool_fixture(
            "ok",
            json!({"path":"never.md","content":"no"}),
            true,
        )
        .await;
        forward_stream(&mut cancel, &channel, "no-task", stream, None)
            .await
            .unwrap();
        let text = events.try_recv().unwrap();
        assert_eq!(text["type"], "text-delta");
        let result: Value = serde_json::from_str(text["delta"].as_str().unwrap()).unwrap();
        assert_eq!(result["code"], "unsupported-capability");
        assert_eq!(events.try_recv().unwrap()["type"], "completed");
        assert!(events.try_recv().is_err());
    }

    #[tokio::test]
    async fn cancellation_before_a_tool_frame_cannot_start_work() {
        let (sender, mut cancel) = watch::channel(false);
        let (channel, mut events) = channel();
        let stream = pi_transport::tests::tool_fixture(
            "cancel-before-tool",
            json!({"path":"never.md","content":"no"}),
            true,
        )
        .await;
        let stop = async {
            assert_eq!(events.recv().await.unwrap()["type"], "text-delta");
            sender.send(true).unwrap();
        };
        let (result, _) = tokio::join!(
            forward_stream(&mut cancel, &channel, "cancel-before-tool", stream, None),
            stop
        );
        assert!(matches!(result, Err(StreamError::Cancelled)));
        assert!(events.try_recv().is_err());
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
        let stream = pi_transport::tests::fixture("ok").await;
        #[cfg(unix)]
        let pid = pi_transport::tests::child_pid(&stream);
        forward_stream(&mut cancel, &channel, "pi-request", stream, None)
            .await
            .unwrap();
        #[cfg(unix)]
        pi_transport::tests::assert_process_reaped(pid).await;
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
                    registry.shutdown();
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
