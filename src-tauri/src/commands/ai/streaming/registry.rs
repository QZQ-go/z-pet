use super::super::types::AiNativeChatError;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Duration;
use tokio::sync::watch;

const MAX_ACTIVE_REQUESTS: usize = 16;
const MAX_REQUESTS_PER_WINDOW: usize = 4;
static NEXT_GENERATED_REQUEST_ID: AtomicU64 = AtomicU64::new(1);

type RequestKey = (String, String);
#[derive(Default)]
pub(super) struct Registry {
    requests: Mutex<HashMap<RequestKey, watch::Sender<bool>>>,
    shutting_down: AtomicBool,
    drained: Condvar,
}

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
        let mut requests = self
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let key = (owner.to_owned(), request_id.to_owned());
        if self.is_shutting_down()
            || requests.contains_key(&key)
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
        let requests = self
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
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
        let requests = self
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        for ((window, _), sender) in requests.iter() {
            if window == owner {
                sender.send_replace(true);
            }
        }
    }

    pub(super) fn shutdown(&self) {
        let requests = self
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        self.shutting_down.store(true, Ordering::Release);
        for sender in requests.values() {
            sender.send_replace(true);
        }
    }

    pub(super) fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::Acquire)
    }

    pub(super) fn wait_for_drain(&self, timeout: Duration) -> bool {
        let requests = self
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let (requests, _) = self
            .drained
            .wait_timeout_while(requests, timeout, |requests| !requests.is_empty())
            .unwrap_or_else(|error| error.into_inner());
        requests.is_empty()
    }

    pub(super) fn has_active_requests(&self) -> bool {
        self.requests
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
        let mut requests = self
            .registry
            .requests
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        requests.remove(&self.key);
        if requests.is_empty() {
            self.registry.drained.notify_all();
        }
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
        registry.shutdown();
        assert!(*other.receiver.borrow());
        drop(chat);
        drop(quick);
        drop(other);
        assert!(!registry.has_active_requests());
    }

    #[test]
    fn cancelling_one_request_does_not_cancel_other_requests_for_the_same_window() {
        let registry = Registry::default();
        let first = registry.register("pet-chat", "task-first").unwrap();
        let second = registry.register("pet-chat", "task-second").unwrap();

        assert!(registry.cancel("pet-chat", "task-second"));
        assert!(!*first.receiver.borrow());
        assert!(*second.receiver.borrow());
    }

    #[test]
    fn shutdown_marks_exit_before_cancellation_and_rejects_new_requests() {
        let registry = Registry::default();
        let request = registry.register("pet-chat", "active").unwrap();
        registry.cancel_window("pet-chat");
        assert!(*request.receiver.borrow());
        assert!(!registry.is_shutting_down());
        let waiting = registry.register("pet-chat", "waiting").unwrap();

        registry.shutdown();
        assert!(registry.is_shutting_down());
        assert!(*waiting.receiver.borrow());
        assert!(registry.register("pet-chat", "new").is_err());
        assert!(!Registry::default().is_shutting_down());
    }

    #[test]
    fn shutdown_waits_for_active_request_cleanup() {
        let registry = Registry::default();
        std::thread::scope(|scope| {
            let request = registry.register("pet-chat", "active").unwrap();
            registry.shutdown();
            assert!(!registry.wait_for_drain(Duration::ZERO));
            scope.spawn(move || drop(request));
            assert!(registry.wait_for_drain(Duration::from_secs(1)));
        });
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
