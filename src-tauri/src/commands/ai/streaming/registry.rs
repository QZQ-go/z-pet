use super::super::types::AiNativeChatError;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tokio::sync::watch;

const MAX_ACTIVE_REQUESTS: usize = 16;
const MAX_REQUESTS_PER_WINDOW: usize = 4;
static NEXT_GENERATED_REQUEST_ID: AtomicU64 = AtomicU64::new(1);

type RequestKey = (String, String);
#[derive(Default)]
pub(super) struct Registry(Mutex<HashMap<RequestKey, watch::Sender<bool>>>);

pub(super) fn generated_request_id(prefix: &str) -> String {
    // The process id keeps IDs distinct across app restarts while the monotonic
    // suffix prevents collisions between concurrent requests in one process.
    format!(
        "{}-{}-{}",
        prefix,
        std::process::id(),
        NEXT_GENERATED_REQUEST_ID.fetch_add(1, Ordering::Relaxed)
    )
}

impl Registry {
    pub(super) fn register(
        &self,
        owner: &str,
        request_id: &str,
    ) -> Result<Registration<'_>, AiNativeChatError> {
        if crate::commands::update_quiesce::is_install_active() {
            return Err(AiNativeChatError::with_stage(
                "provider-unavailable",
                "request-build",
            ));
        }
        if request_id.is_empty() || request_id.len() > 128 || request_id.trim() != request_id {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        let mut requests = self.0.lock().unwrap_or_else(|error| error.into_inner());
        let key = (owner.to_owned(), request_id.to_owned());
        if requests.contains_key(&key)
            || requests.len() >= MAX_ACTIVE_REQUESTS
            || requests
                .keys()
                .filter(|(window, _)| window == owner)
                .count()
                >= MAX_REQUESTS_PER_WINDOW
        {
            return Err(AiNativeChatError::with_stage(
                "provider-unavailable",
                "request-build",
            ));
        }
        let (sender, receiver) = watch::channel(false);
        requests.insert(key.clone(), sender);
        Ok(Registration {
            registry: self,
            key,
            receiver,
        })
    }

    pub(super) fn cancel(&self, owner: &str, request_id: &str) -> bool {
        let requests = self.0.lock().unwrap_or_else(|error| error.into_inner());
        requests
            .get(&(owner.to_owned(), request_id.to_owned()))
            .is_some_and(|sender| {
                if *sender.borrow() {
                    false
                } else {
                    sender.send_replace(true);
                    true
                }
            })
    }

    pub(super) fn cancel_window(&self, owner: &str) {
        let requests = self.0.lock().unwrap_or_else(|error| error.into_inner());
        for ((window, _), sender) in requests.iter() {
            if window == owner {
                sender.send_replace(true);
            }
        }
    }

    pub(super) fn cancel_all(&self) {
        let requests = self.0.lock().unwrap_or_else(|error| error.into_inner());
        for sender in requests.values() {
            sender.send_replace(true);
        }
    }

    pub(super) fn has_active_requests(&self) -> bool {
        self.0
            .lock()
            .map(|requests| !requests.is_empty())
            .unwrap_or(true)
    }
}

pub(crate) struct Registration<'a> {
    registry: &'a Registry,
    key: RequestKey,
    pub(crate) receiver: watch::Receiver<bool>,
}
impl Drop for Registration<'_> {
    fn drop(&mut self) {
        self.registry
            .0
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&self.key);
    }
}

pub(super) fn registry() -> &'static Registry {
    static REGISTRY: OnceLock<Registry> = OnceLock::new();
    REGISTRY.get_or_init(Registry::default)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_close_cancels_only_its_requests_and_host_exit_cancels_every_window() {
        let registry = Registry::default();
        let chat = registry.register("pet-chat", "chat-1").unwrap();
        let quick = registry.register("pet-quick-input", "quick-1").unwrap();
        let other = registry.register("console", "chat-1").unwrap();
        registry.cancel_window("pet-chat");
        assert!(*chat.receiver.borrow());
        assert!(
            !*quick.receiver.borrow(),
            "destroying another window must not cancel quick input"
        );
        assert!(!*other.receiver.borrow());
        assert!(!registry.cancel("pet-chat", "chat-1"));
        registry.cancel_window("pet-quick-input");
        assert!(
            *quick.receiver.borrow(),
            "destroying quick input cancels its stream"
        );
        registry.cancel_all();
        assert!(*other.receiver.borrow());
        drop(chat);
        drop(quick);
        drop(other);
        assert!(registry.0.lock().unwrap().is_empty());
    }

    #[test]
    fn generated_request_ids_are_bounded_and_unique() {
        let first = generated_request_id("catalog");
        let second = generated_request_id("catalog");
        assert_ne!(first, second);
        assert!(first.starts_with("catalog-"));
        assert!(first.len() <= 128);
        assert_eq!(first.trim(), first);
    }
}
