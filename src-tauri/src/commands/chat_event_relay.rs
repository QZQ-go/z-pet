use super::policy::{require_window_label, CommandError};
use ring::hmac;
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{Mutex, OnceLock},
};
use tauri::{Emitter, Manager, Runtime, WebviewWindow};

#[derive(Default)]
struct RelayState {
    tokens: HashMap<String, String>,
    delivered: HashSet<String>,
    receipt_order: VecDeque<String>,
    handoffs: HashMap<String, Handoff>,
    signing_key: Option<hmac::Key>,
}

struct Handoff {
    owner: String,
    events: HashSet<String>,
}
const RECEIPT_LIMIT: usize = 4096;
const ACTIVE_HANDOFF_LIMIT: usize = 128;

impl RelayState {
    fn record_receipt(&mut self, key: String) -> bool {
        if !self.delivered.insert(key.clone()) {
            return false;
        }
        self.receipt_order.push_back(key);
        while self.receipt_order.len() > RECEIPT_LIMIT {
            if let Some(expired) = self.receipt_order.pop_front() {
                self.delivered.remove(&expired);
            }
        }
        true
    }

    fn cancel_handoff(&mut self, id: &str, owner: &str) -> Result<(), String> {
        let Some(active) = self.handoffs.get(id) else {
            return Ok(());
        };
        if active.owner != owner {
            return Err(error(
                "relay-source-not-allowed",
                "Only the handoff owner may cancel it",
            ));
        }
        let completed = self.handoffs.remove(id).expect("active handoff");
        self.record_receipt(format!(
            "handoff:z-pet://chat/companion-stage-requested:{id}"
        ));
        for receipt in completed.events {
            self.record_receipt(receipt);
        }
        Ok(())
    }
}

fn state() -> &'static Mutex<RelayState> {
    static STATE: OnceLock<Mutex<RelayState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(RelayState::default()))
}

fn error(code: &str, message: &str) -> String {
    CommandError::new(code, "event-relay", false, message).as_json()
}

fn token_for(label: &str, relay: &mut RelayState) -> Result<String, String> {
    if let Some(token) = relay.tokens.get(label) {
        return Ok(token.clone());
    }
    let mut bytes = [0u8; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| error("relay-unavailable", "Unable to create event relay token"))?;
    let token = bytes
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    relay.tokens.insert(label.to_owned(), token.clone());
    Ok(token)
}

fn sign_event(
    event: &str,
    target: &str,
    payload: &mut Value,
    relay: &mut RelayState,
) -> Result<(), String> {
    if relay.signing_key.is_none() {
        let mut bytes = [0u8; 32];
        SystemRandom::new()
            .fill(&mut bytes)
            .map_err(|_| error("relay-unavailable", "Unable to create event signing key"))?;
        relay.signing_key = Some(hmac::Key::new(hmac::HMAC_SHA256, &bytes));
    }
    let object = payload
        .as_object_mut()
        .ok_or_else(|| error("relay-invalid-payload", "Event payload must be an object"))?;
    object.remove("nativeRelaySignature");
    object.insert(
        "nativeRelayEventName".into(),
        Value::String(event.to_owned()),
    );
    object.insert("nativeRelayTarget".into(), Value::String(target.to_owned()));
    let tag = hmac::sign(
        relay.signing_key.as_ref().expect("signing key"),
        payload.to_string().as_bytes(),
    );
    let signature = tag
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    payload
        .as_object_mut()
        .expect("object")
        .insert("nativeRelaySignature".into(), Value::String(signature));
    Ok(())
}

fn verify_event(event: &str, target: &str, payload: &Value, relay: &RelayState) -> bool {
    if payload.get("nativeRelayEventName").and_then(Value::as_str) != Some(event)
        || payload.get("nativeRelayTarget").and_then(Value::as_str) != Some(target)
    {
        return false;
    }
    let Some(key) = relay.signing_key.as_ref() else {
        return false;
    };
    let Some(signature) = payload
        .get("nativeRelaySignature")
        .and_then(Value::as_str)
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
    else {
        return false;
    };
    let mut bytes = [0u8; 32];
    for (index, byte) in bytes.iter_mut().enumerate() {
        let Ok(value) = u8::from_str_radix(&signature[index * 2..index * 2 + 2], 16) else {
            return false;
        };
        *byte = value;
    }
    let mut unsigned = payload.clone();
    let Some(object) = unsigned.as_object_mut() else {
        return false;
    };
    object.remove("nativeRelaySignature");
    hmac::verify(key, unsigned.to_string().as_bytes(), &bytes).is_ok()
}

#[tauri::command]
pub(crate) fn read_chat_event_relay_token(window: WebviewWindow) -> Result<String, String> {
    require_window_label(
        &window,
        &[
            "main",
            "pet-chat",
            "pet-quick-input",
            "pet-console",
            "pet-resize-editor",
        ],
        "read_chat_event_relay_token",
    )?;
    let mut relay = state()
        .lock()
        .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?;
    token_for(window.label(), &mut relay)
}

fn expected_direction(event: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match event {
        "z-pet://chat/companion-stage-requested" => {
            Some((&["main", "pet-console", "pet-quick-input"], &["pet-chat"]))
        }
        "z-pet://chat/companion-stage-ready"
        | "z-pet://chat/companion-stage-failed"
        | "z-pet://chat/companion-stage-closing" => Some((&["pet-chat"], &["main"])),
        "z-pet://chat/pet-action-suggested" | "z-pet://chat/presence-feedback" => {
            Some((&["pet-chat", "pet-quick-input"], &["main"]))
        }
        "z-pet://chat/pet-action-suggested-ack" | "z-pet://chat/presence-feedback-ack" => {
            Some((&["main"], &["pet-chat", "pet-quick-input"]))
        }
        "z-pet://chat/quick-turn-settled" => Some((&["pet-quick-input"], &["main"])),
        "z-pet://chat/quick-turn-settled-ack" => Some((&["main"], &["pet-quick-input"])),
        // Full chat turns keep their own direction (ZP-2026-0194); the quick
        // input window never gains access to it and vice versa.
        "z-pet://chat/turn-settled" => Some((&["pet-chat"], &["main"])),
        "z-pet://chat/turn-settled-ack" => Some((&["main"], &["pet-chat"])),
        "pet-resize-editor:init" => Some((&["main"], &["pet-resize-editor"])),
        "pet-resize-editor:ready"
        | "pet-resize-editor:apply"
        | "pet-resize-editor:cancel"
        | "pet-resize-editor:closed" => Some((&["pet-resize-editor"], &["main"])),
        _ => None,
    }
}

fn prepare_event(
    source: &str,
    event: &str,
    payload: Value,
    relay: &mut RelayState,
) -> Result<(String, Value), String> {
    let (sources, targets) = expected_direction(event).ok_or_else(|| {
        error(
            "relay-event-not-allowed",
            "Event is not part of the chat relay",
        )
    })?;
    if !sources.contains(&source) {
        return Err(error(
            "relay-source-not-allowed",
            "Source window cannot send this event",
        ));
    }
    if payload.to_string().len() > 65_536 {
        return Err(error(
            "relay-payload-too-large",
            "Event payload exceeds the relay limit",
        ));
    }
    let mut payload = payload
        .as_object()
        .cloned()
        .ok_or_else(|| error("relay-invalid-payload", "Event payload must be an object"))?;
    let target = payload
        .get("targetWindow")
        .and_then(Value::as_str)
        .filter(|target| targets.contains(target))
        .ok_or_else(|| {
            error(
                "relay-target-not-allowed",
                "Target window is not allowed for this event",
            )
        })?
        .to_owned();
    let is_request = event == "z-pet://chat/companion-stage-requested";
    let normalized_source = if is_request { "main" } else { source };
    if payload
        .get("sourceWindow")
        .and_then(Value::as_str)
        .is_some_and(|claimed| claimed != normalized_source)
    {
        return Err(error(
            "relay-source-mismatch",
            "Source window does not match the invoking window",
        ));
    }
    let mut delivery_target = target.clone();
    if event.contains("companion-stage") {
        let handoff = payload
            .get("handoffId")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty() && id.len() <= 128)
            .ok_or_else(|| error("relay-invalid-payload", "Handoff id is missing"))?;
        let key = format!("handoff:{event}:{handoff}");
        if is_request {
            if relay.handoffs.contains_key(handoff) || relay.delivered.contains(&key) {
                return Err(error(
                    "relay-replayed-event",
                    "Handoff event was already delivered",
                ));
            }
            if relay.handoffs.len() >= ACTIVE_HANDOFF_LIMIT {
                return Err(error("relay-capacity", "Too many active handoffs"));
            }
            relay.handoffs.insert(
                handoff.to_owned(),
                Handoff {
                    owner: source.to_owned(),
                    events: HashSet::from([key]),
                },
            );
        } else {
            let active = relay
                .handoffs
                .get_mut(handoff)
                .ok_or_else(|| error("relay-unknown-handoff", "Handoff is no longer active"))?;
            if !active.events.insert(key) {
                return Err(error(
                    "relay-replayed-event",
                    "Handoff event was already delivered",
                ));
            }
            delivery_target = active.owner.clone();
            if event.ends_with("-failed") || event.ends_with("-closing") {
                let owner = delivery_target.clone();
                relay.cancel_handoff(handoff, &owner)?;
            }
        }
    } else {
        let id = payload
            .get("transportId")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty() && id.len() <= 128)
            .ok_or_else(|| error("relay-invalid-payload", "Transport id is missing"))?;
        if !relay.record_receipt(format!("{source}:{event}:{id}")) {
            return Err(error(
                "relay-replayed-event",
                "Transport event was already delivered",
            ));
        }
    }
    payload.insert(
        "sourceWindow".into(),
        Value::String(normalized_source.to_owned()),
    );
    payload.insert(
        "nativeRelayToken".into(),
        Value::String(token_for(&delivery_target, relay)?),
    );
    let mut payload = Value::Object(payload);
    sign_event(event, &delivery_target, &mut payload, relay)?;
    Ok((delivery_target, payload))
}

#[tauri::command]
pub(crate) fn relay_chat_runtime_event(
    window: WebviewWindow,
    event_name: String,
    payload: Value,
) -> Result<(), String> {
    require_window_label(
        &window,
        &[
            "main",
            "pet-chat",
            "pet-quick-input",
            "pet-console",
            "pet-resize-editor",
        ],
        "relay_chat_runtime_event",
    )?;
    let (target, payload) = {
        let mut relay = state()
            .lock()
            .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?;
        prepare_event(window.label(), &event_name, payload, &mut relay)?
    };
    window
        .app_handle()
        .emit_to(target, &event_name, payload)
        .map_err(|_| {
            error(
                "relay-delivery-failed",
                "Unable to deliver event to target window",
            )
        })
}

#[tauri::command]
pub(crate) fn cancel_chat_runtime_handoff(
    window: WebviewWindow,
    handoff_id: String,
) -> Result<(), String> {
    require_window_label(
        &window,
        &["main", "pet-console", "pet-quick-input"],
        "cancel_chat_runtime_handoff",
    )?;
    state()
        .lock()
        .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?
        .cancel_handoff(&handoff_id, window.label())
}

#[tauri::command]
pub(crate) fn verify_chat_runtime_event(
    window: WebviewWindow,
    event_name: String,
    payload: Value,
) -> Result<bool, String> {
    require_window_label(
        &window,
        &[
            "main",
            "pet-chat",
            "pet-quick-input",
            "pet-console",
            "pet-quick-input",
            "pet-resize-editor",
        ],
        "verify_chat_runtime_event",
    )?;
    let mut relay = state()
        .lock()
        .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?;
    Ok(verify_event_once(
        &event_name,
        window.label(),
        &payload,
        &mut relay,
    ))
}

fn verify_event_once(
    event_name: &str,
    target: &str,
    payload: &Value,
    relay: &mut RelayState,
) -> bool {
    if payload.to_string().len() > 67_000 || !verify_event(event_name, target, payload, relay) {
        return false;
    }
    let signature = payload["nativeRelaySignature"]
        .as_str()
        .expect("verified signature");
    relay.record_receipt(format!("verified:{target}:{event_name}:{signature}"))
}

pub(crate) fn is_authenticated_payload(payload: &str, event: &str, target: &str) -> bool {
    let Ok(payload) = serde_json::from_str::<Value>(payload) else {
        return false;
    };
    let Ok(relay) = state().lock() else {
        return false;
    };
    verify_event(event, target, &payload, &relay)
}

pub(crate) fn emit_native_event<R: Runtime>(
    manager: &impl Manager<R>,
    target: &str,
    event: &str,
    payload: impl serde::Serialize,
) -> Result<(), String> {
    let mut payload = serde_json::to_value(payload)
        .map_err(|_| error("relay-invalid-payload", "Invalid native event"))?;
    {
        let mut relay = state()
            .lock()
            .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?;
        let token = token_for(target, &mut relay)?;
        payload
            .as_object_mut()
            .ok_or_else(|| error("relay-invalid-payload", "Native payload must be an object"))?
            .insert("nativeRelayToken".into(), Value::String(token));
        sign_event(event, target, &mut payload, &mut relay)?;
    }
    manager
        .app_handle()
        .emit_to(target, event, payload)
        .map_err(|_| error("relay-delivery-failed", "Unable to deliver native event"))
}

pub(crate) fn register_native_handoff(id: &str) -> Result<(), String> {
    if crate::commands::update_quiesce::is_install_active() {
        return Err(error("update-busy", "Application update is preparing"));
    }
    let mut relay = state()
        .lock()
        .map_err(|_| error("relay-unavailable", "Event relay state unavailable"))?;
    if relay.handoffs.len() >= ACTIVE_HANDOFF_LIMIT {
        return Err(error("relay-capacity", "Too many active handoffs"));
    }
    relay
        .handoffs
        .entry(id.to_owned())
        .or_insert_with(|| Handoff {
            owner: "main".into(),
            events: HashSet::new(),
        });
    Ok(())
}

pub(crate) fn cancel_native_handoff(id: &str) {
    if let Ok(mut relay) = state().lock() {
        let _ = relay.cancel_handoff(id, "main");
    }
}

pub(crate) fn has_active_handoffs() -> bool {
    state()
        .lock()
        .map(|relay| !relay.handoffs.is_empty())
        .unwrap_or(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn relay_authenticates_source_target_and_rejects_replay() {
        let mut relay = RelayState::default();
        prepare_event(
            "main",
            "z-pet://chat/companion-stage-requested",
            json!({"handoffId":"handoff-1", "sourceWindow":"main", "targetWindow":"pet-chat"}),
            &mut relay,
        )
        .unwrap();
        let payload =
            json!({"handoffId":"handoff-1", "sourceWindow":"pet-chat", "targetWindow":"main"});
        assert!(prepare_event(
            "pet-console",
            "z-pet://chat/companion-stage-ready",
            payload.clone(),
            &mut relay
        )
        .is_err());
        assert!(prepare_event(
            "main",
            "z-pet://chat/companion-stage-ready",
            payload.clone(),
            &mut relay
        )
        .is_err());
        assert!(prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            json!({"handoffId":"handoff-1", "targetWindow":"pet-console"}),
            &mut relay
        )
        .is_err());
        let (target, event) = prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            payload.clone(),
            &mut relay,
        )
        .unwrap();
        assert_eq!(target, "main");
        assert_eq!(event["sourceWindow"], "pet-chat");
        assert_eq!(event["nativeRelayToken"], relay.tokens["main"]);
        assert!(prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            payload,
            &mut relay
        )
        .is_err());
    }

    #[test]
    fn relay_rejects_source_claims_and_unlisted_events() {
        let mut relay = RelayState::default();
        assert!(prepare_event(
            "pet-chat",
            "z-pet://chat/pet-action-suggested",
            json!({"transportId":"id", "sourceWindow":"main", "targetWindow":"main"}),
            &mut relay
        )
        .is_err());
        assert!(prepare_event("main", "z-pet://presence/command", json!({}), &mut relay).is_err());
    }

    #[test]
    fn chat_and_quick_input_relay_feedback_to_main_and_receive_signed_acks() {
        let mut relay = RelayState::default();
        for (feedback, ack) in [
            (
                "z-pet://chat/presence-feedback",
                "z-pet://chat/presence-feedback-ack",
            ),
            (
                "z-pet://chat/pet-action-suggested",
                "z-pet://chat/pet-action-suggested-ack",
            ),
        ] {
            for sender in ["pet-chat", "pet-quick-input"] {
                let request =
                    json!({"transportId":sender, "sourceWindow":sender, "targetWindow":"main"});
                let (target, signal) =
                    prepare_event(sender, feedback, request, &mut relay).unwrap();
                assert_eq!(target, "main");
                assert_eq!(signal["sourceWindow"], sender);
                assert!(verify_event_once(feedback, "main", &signal, &mut relay));

                let reply =
                    json!({"transportId":sender, "sourceWindow":"main", "targetWindow":sender});
                let (target, receipt) = prepare_event("main", ack, reply, &mut relay).unwrap();
                assert_eq!(target, sender);
                assert!(verify_event_once(ack, sender, &receipt, &mut relay));
            }
        }
    }

    #[test]
    fn full_chat_turn_settled_is_bound_to_the_chat_window_and_main_target() {
        let mut relay = RelayState::default();
        let settled = "z-pet://chat/turn-settled";
        let quick = "z-pet://chat/quick-turn-settled";
        let request =
            json!({"transportId":"turn-1", "targetWindow":"main", "payload":{"sessionId":"s"}});
        // Neither sender may borrow the other direction, and main never emits it.
        assert!(prepare_event("pet-quick-input", settled, request.clone(), &mut relay).is_err());
        assert!(prepare_event("main", settled, request.clone(), &mut relay).is_err());
        assert!(prepare_event("pet-chat", quick, request.clone(), &mut relay).is_err());
        assert!(prepare_event(
            "pet-chat",
            settled,
            json!({"transportId":"turn-1", "targetWindow":"pet-chat"}),
            &mut relay
        )
        .is_err());

        let (target, event) = prepare_event("pet-chat", settled, request, &mut relay).unwrap();
        assert_eq!(target, "main");
        assert_eq!(event["sourceWindow"], "pet-chat");
        assert!(verify_event_once(settled, "main", &event, &mut relay));

        let ack = "z-pet://chat/turn-settled-ack";
        let reply =
            json!({"transportId":"turn-1", "sourceWindow":"main", "targetWindow":"pet-chat"});
        let (target, receipt) = prepare_event("main", ack, reply, &mut relay).unwrap();
        assert_eq!(target, "pet-chat");
        assert!(verify_event_once(ack, "pet-chat", &receipt, &mut relay));
        assert!(prepare_event(
            "main",
            ack,
            json!({"transportId":"turn-2", "sourceWindow":"main", "targetWindow":"pet-quick-input"}),
            &mut relay
        )
        .is_err());
    }

    #[test]
    fn feedback_routes_deny_unlisted_sources_and_targets() {
        let mut relay = RelayState::default();
        for (source, event, target) in [
            ("pet-console", "z-pet://chat/presence-feedback", "main"),
            ("main", "z-pet://chat/presence-feedback-ack", "pet-console"),
            ("pet-console", "z-pet://chat/pet-action-suggested", "main"),
            (
                "main",
                "z-pet://chat/pet-action-suggested-ack",
                "pet-console",
            ),
            (
                "pet-quick-input",
                "z-pet://chat/pet-action-suggested",
                "pet-chat",
            ),
        ] {
            let payload =
                json!({"transportId":"denied", "sourceWindow":source, "targetWindow":target});
            assert!(prepare_event(source, event, payload, &mut relay).is_err());
        }
    }

    #[test]
    fn approved_openers_receive_handoff_replies_without_main_token_access() {
        let mut relay = RelayState::default();
        let (_, request) = prepare_event(
            "pet-console",
            "z-pet://chat/companion-stage-requested",
            json!({"handoffId":"console-1", "sourceWindow":"main", "targetWindow":"pet-chat"}),
            &mut relay,
        )
        .unwrap();
        assert_eq!(request["sourceWindow"], "main");
        let (target, reply) = prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            json!({"handoffId":"console-1", "sourceWindow":"pet-chat", "targetWindow":"main"}),
            &mut relay,
        )
        .unwrap();
        assert_eq!(target, "pet-console");
        assert_eq!(reply["nativeRelayToken"], relay.tokens["pet-console"]);
        assert!(!relay.tokens.contains_key("main"));
    }

    #[test]
    fn bounded_transport_receipts_do_not_evict_active_handoff_replay_guard() {
        let mut relay = RelayState::default();
        prepare_event(
            "main",
            "z-pet://chat/companion-stage-requested",
            json!({"handoffId":"active", "targetWindow":"pet-chat"}),
            &mut relay,
        )
        .unwrap();
        let ready = json!({"handoffId":"active", "targetWindow":"main"});
        prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            ready.clone(),
            &mut relay,
        )
        .unwrap();
        for i in 0..RECEIPT_LIMIT + 10 {
            relay.record_receipt(format!("transport:{i}"));
        }
        assert_eq!(relay.delivered.len(), RECEIPT_LIMIT);
        assert!(prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            ready,
            &mut relay
        )
        .is_err());
    }

    #[test]
    fn cancellation_is_owner_bound_and_keeps_replay_receipts() {
        let mut relay = RelayState::default();
        let request =
            json!({"handoffId":"cancelled", "sourceWindow":"main", "targetWindow":"pet-chat"});
        prepare_event(
            "pet-console",
            "z-pet://chat/companion-stage-requested",
            request.clone(),
            &mut relay,
        )
        .unwrap();
        assert!(relay.cancel_handoff("cancelled", "main").is_err());
        relay.cancel_handoff("cancelled", "pet-console").unwrap();
        assert!(relay.handoffs.is_empty());
        assert!(prepare_event(
            "pet-console",
            "z-pet://chat/companion-stage-requested",
            request,
            &mut relay
        )
        .is_err());
        assert!(prepare_event(
            "pet-chat",
            "z-pet://chat/companion-stage-ready",
            json!({"handoffId":"cancelled", "targetWindow":"main"}),
            &mut relay
        )
        .is_err());
    }

    #[test]
    fn signature_binds_content_event_and_actual_receiver_even_when_token_is_observed() {
        let mut relay = RelayState::default();
        let event_name = "z-pet://chat/pet-action-suggested";
        let (_, payload) = prepare_event(
            "pet-chat",
            event_name,
            json!({"transportId":"signed", "targetWindow":"main", "payload":{"action":"idle"}}),
            &mut relay,
        )
        .unwrap();
        assert!(verify_event(event_name, "main", &payload, &relay));
        assert!(verify_event_once(event_name, "main", &payload, &mut relay));
        assert!(!verify_event_once(event_name, "main", &payload, &mut relay));
        assert!(!verify_event(event_name, "pet-console", &payload, &relay));
        assert!(!verify_event(
            "z-pet://chat/presence-feedback",
            "main",
            &payload,
            &relay
        ));
        let mut forged = payload.clone();
        forged["payload"]["action"] = json!("working");
        assert!(!verify_event(event_name, "main", &forged, &relay));
        forged = payload;
        forged["sourceWindow"] = json!("main");
        assert!(!verify_event(event_name, "main", &forged, &relay));
    }

    #[test]
    fn resize_mutations_require_editor_source_and_signed_exact_content() {
        let mut relay = RelayState::default();
        let event = "pet-resize-editor:apply";
        let payload = json!({"transportId":"resize-event", "handoffId":"resize-nonce", "sourceWindow":"pet-resize-editor", "targetWindow":"main", "petScale":1.5});
        assert!(prepare_event("pet-console", event, payload.clone(), &mut relay).is_err());
        assert!(prepare_event("main", event, payload.clone(), &mut relay).is_err());
        let (_, signed) = prepare_event("pet-resize-editor", event, payload, &mut relay).unwrap();
        assert!(verify_event(event, "main", &signed, &relay));
        let mut forged = signed;
        forged["petScale"] = json!(2.0);
        assert!(!verify_event(event, "main", &forged, &relay));
        assert!(prepare_event(
            "pet-resize-editor",
            "pet-resize-editor:init",
            json!({"transportId":"wrong", "targetWindow":"pet-resize-editor"}),
            &mut relay
        )
        .is_err());
    }
}
