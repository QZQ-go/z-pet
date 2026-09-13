use super::super::types::AiNativeChatError;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tokio::sync::watch;

const MAX_ACTIVE_REQUESTS: usize = 16;
const MAX_REQUESTS_PER_WINDOW: usize = 4;

type RequestKey = (String, String);
#[derive(Default)]
pub(super) struct Registry(Mutex<HashMap<RequestKey, watch::Sender<bool>>>);

impl Registry {
    pub(super) fn register(
        &self,
        owner: &str,
        request_id: &str,
    ) -> Result<Registration<'_>, AiNativeChatError> {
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
}

pub(super) struct Registration<'a> {
    registry: &'a Registry,
    key: RequestKey,
    pub(super) receiver: watch::Receiver<bool>,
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
