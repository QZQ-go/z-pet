//! Public-web search is a separate native capability, never a filesystem path or shell grant.
use super::*;
use std::time::Duration;

const ENDPOINT: &str = "https://mcp.exa.ai/mcp";
const ORIGIN: &str = "https://mcp.exa.ai";
const SCOPE: &str = "current-task-web-search";
pub(crate) const MAX_SEARCH_CALLS: usize = 8;
const MAX_RESPONSE_BYTES: usize = 256 * 1024;
const MAX_CONTENT_BYTES: usize = 24 * 1024;
const MAX_RESULT_BYTES: usize = 64 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Arguments {
    query: String,
    #[serde(default = "default_count")]
    num_results: usize,
}
fn default_count() -> usize {
    5
}
pub(crate) fn arguments(value: &Value) -> Result<Arguments, &'static str> {
    let args: Arguments = serde_json::from_value(value.clone()).map_err(|_| "invalid-arguments")?;
    if args.query.trim().is_empty()
        || args.query.len() > 1024
        || args
            .query
            .chars()
            .any(|c| c <= '\u{001f}' || c == '\u{007f}')
        || !(1..=5).contains(&args.num_results)
    {
        return Err("invalid-arguments");
    }
    Ok(args)
}
fn safe_url(value: &str) -> bool {
    value.len() <= 4096
        && !value.chars().any(char::is_control)
        && reqwest::Url::parse(value).is_ok_and(|url| {
            matches!(url.scheme(), "http" | "https")
                && url.host_str().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
}
pub(crate) fn valid_result(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if value["ok"] == false {
        return object.len() == 2
            && value["code"].as_str().is_some_and(|code| {
                code.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
                    && code.len() <= 64
                    && code
                        .bytes()
                        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
            });
    }
    (object.len() == 8 || (object.len() == 9 && value["recordWarning"] == "state-write-failed"))
        && value["ok"] == true
        && value["code"] == "ok"
        && value["provider"] == "exa"
        && value["query"]
            .as_str()
            .is_some_and(|query| !query.trim().is_empty() && query.len() <= 1024)
        && value["content"]
            .as_str()
            .is_some_and(|content| content.len() <= MAX_CONTENT_BYTES)
        && value["truncated"].is_boolean()
        && value["retrievedAt"]
            .as_u64()
            .is_some_and(|time| time <= 9_007_199_254_740_991)
        && value["sources"].as_array().is_some_and(|sources| {
            sources.len() <= 5
                && sources.iter().all(|source| {
                    source.as_object().is_some_and(|object| object.len() == 2)
                        && source["title"]
                            .as_str()
                            .is_some_and(|title| !title.is_empty() && title.chars().count() <= 300)
                        && source["url"].as_str().is_some_and(safe_url)
                })
        })
        && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_RESULT_BYTES)
}
fn truncate_bytes(text: &mut String, limit: usize) -> bool {
    if text.len() <= limit {
        return false;
    }
    let mut end = limit;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    true
}
fn rate_limited_text(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    ["rate limit", "rate-limit", "too many requests"]
        .iter()
        .any(|phrase| text.contains(phrase))
}
fn parse_envelope(value: Value, args: &Arguments) -> Result<Value, &'static str> {
    if value["jsonrpc"] != "2.0" || value["id"] != 1 {
        return Err("search-invalid-response");
    }
    if let Some(error) = value.get("error") {
        return Err(
            if error["code"] == 429 || error["message"].as_str().is_some_and(rate_limited_text) {
                "search-rate-limited"
            } else {
                "search-provider-error"
            },
        );
    }
    let result = value
        .get("result")
        .and_then(Value::as_object)
        .ok_or("search-invalid-response")?;
    match result.get("isError") {
        Some(Value::Bool(true)) => {
            let limited = result
                .get("content")
                .and_then(Value::as_array)
                .is_some_and(|blocks| {
                    blocks.iter().any(|block| {
                        block["type"] == "text"
                            && block["text"].as_str().is_some_and(rate_limited_text)
                    })
                });
            return Err(if limited {
                "search-rate-limited"
            } else {
                "search-provider-error"
            });
        }
        Some(Value::Bool(false)) | None => {}
        _ => return Err("search-invalid-response"),
    }
    let blocks = result
        .get("content")
        .and_then(Value::as_array)
        .ok_or("search-invalid-response")?;
    let mut content = String::new();
    for block in blocks {
        if block["type"] != "text" {
            return Err("search-invalid-response");
        }
        let text = block["text"].as_str().ok_or("search-invalid-response")?;
        if !content.is_empty() {
            content.push_str("\n\n");
        }
        content.push_str(text);
    }
    let mut sources = Vec::<Value>::new();
    let mut truncated = false;
    let mut lines = content.lines().peekable();
    while let Some(line) = lines.next() {
        let Some(title) = line.strip_prefix("Title:") else {
            continue;
        };
        let Some(url) = lines.peek().and_then(|next| next.strip_prefix("URL:")) else {
            continue;
        };
        let url = url.trim();
        if !safe_url(url) {
            return Err("search-invalid-response");
        }
        let title = title.trim();
        if title.is_empty() {
            return Err("search-invalid-response");
        }
        if sources.iter().any(|source| source["url"] == url) {
            continue;
        }
        if sources.len() >= args.num_results {
            truncated = true;
            continue;
        }
        truncated |= title.chars().count() > 300;
        sources.push(json!({"title":title.chars().take(300).collect::<String>(),"url":url}));
    }
    // Unknown response layouts are failures, never silently presented as zero matches.
    if sources.is_empty() && !content.trim().is_empty() {
        let empty = content.trim().trim_end_matches('.').to_lowercase();
        if !matches!(
            empty.as_str(),
            "no results found" | "no search results found"
        ) {
            return Err("search-invalid-response");
        }
    }
    truncated |= truncate_bytes(&mut content, MAX_CONTENT_BYTES);
    let mut normalized = json!({"ok":true,"code":"ok","provider":"exa","query":args.query,
        "content":content,"sources":sources,"truncated":truncated,"retrievedAt":now()});
    // JSON escaping can enlarge otherwise small UTF-8 excerpts. Preserve a truthful prefix.
    while serde_json::to_vec(&normalized).map_or(true, |bytes| bytes.len() > MAX_RESULT_BYTES - 64)
    {
        let text = normalized["content"].as_str().unwrap();
        if text.is_empty() {
            return Err("search-invalid-response");
        }
        let mut reduced = text.to_string();
        truncate_bytes(&mut reduced, text.len().saturating_sub(1024));
        normalized["content"] = json!(reduced);
        normalized["truncated"] = json!(true);
    }
    Ok(normalized)
}
fn parse_response(bytes: &[u8], args: &Arguments) -> Result<Value, &'static str> {
    let text = std::str::from_utf8(bytes).map_err(|_| "search-invalid-response")?;
    if text.trim_start().starts_with('{') {
        return parse_envelope(
            serde_json::from_str(text).map_err(|_| "search-invalid-response")?,
            args,
        );
    }
    let text = text.replace("\r\n", "\n");
    let mut response = None;
    for event in text.split("\n\n") {
        let data = event
            .lines()
            .filter_map(|line| {
                line.strip_prefix("data:")
                    .map(|data| data.strip_prefix(' ').unwrap_or(data))
            })
            .collect::<Vec<_>>()
            .join("\n");
        if data.is_empty() {
            continue;
        }
        let envelope: Value = serde_json::from_str(&data).map_err(|_| "search-invalid-response")?;
        // MCP can send notifications before its one JSON-RPC response.
        if envelope.get("id").is_none()
            && envelope["jsonrpc"] == "2.0"
            && envelope["method"].is_string()
            && envelope.get("result").is_none()
            && envelope.get("error").is_none()
        {
            continue;
        }
        if response.is_some() {
            return Err("search-invalid-response");
        }
        response = Some(parse_envelope(envelope, args)?);
    }
    response.ok_or("search-invalid-response")
}
async fn request(endpoint: &str, args: &Arguments) -> Result<Value, &'static str> {
    request_with_timeout(endpoint, args, Duration::from_secs(25)).await
}
async fn request_with_timeout(
    endpoint: &str,
    args: &Arguments,
    timeout: Duration,
) -> Result<Value, &'static str> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(timeout)
        .user_agent("z-pet/0.1.0")
        .build()
        .map_err(|_| "search-unavailable")?;
    let mut response = client.post(endpoint).header("accept", "application/json, text/event-stream")
        .json(&json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"web_search_exa",
            "arguments":{"query":args.query,"numResults":args.num_results,"type":"auto","livecrawl":"fallback","contextMaxCharacters":24000}}}))
        .send().await.map_err(|error| if error.is_timeout() { "search-timeout" } else { "search-unavailable" })?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            429 => "search-rate-limited",
            408 | 504 => "search-timeout",
            _ => "search-unavailable",
        });
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE_BYTES as u64)
    {
        return Err("search-response-too-large");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| {
        if error.is_timeout() {
            "search-timeout"
        } else {
            "search-unavailable"
        }
    })? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("search-response-too-large");
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_response(&bytes, args)
}

pub(crate) struct PreparedSearch {
    state: Shared,
    task_id: String,
    suite_id: String,
    preferences_root: Option<std::path::PathBuf>,
    operation_id: String,
    args: Arguments,
    #[cfg(test)]
    endpoint: Option<String>,
}
fn check_permission(state: &Suite, id: &str) -> Result<(), &'static str> {
    let active = state
        .active
        .get(id)
        .filter(|active| !active.cancelled)
        .ok_or("cancelled")?;
    if active.search_denied {
        return Err("permission-denied");
    }
    if state.permission != "full"
        && !super::is_quick_input_owner(&active.owner)
        && !active.search_granted
    {
        return Err("permission-changed");
    }
    Ok(())
}
fn operation(id: String, query: String, code: &str, ok: bool, bytes: Option<u64>) -> Operation {
    Operation {
        id,
        tool: "web_search".into(),
        path: ORIGIN.into(),
        code: code.into(),
        ok,
        at: now(),
        bytes,
        backup_path: None,
        command: None,
        query: Some(query),
        exit_code: None,
        output_path: None,
        skill_id: None,
        reference_path: None,
        fingerprint: None,
        hash: None,
        summary: None,
    }
}
impl TaskGuard {
    #[cfg(test)]
    pub(crate) fn set_test_search_endpoint(&mut self, endpoint: String) {
        let url = reqwest::Url::parse(&endpoint).unwrap();
        assert_eq!(url.scheme(), "http");
        assert_eq!(url.host_str(), Some("127.0.0.1"));
        self.search_endpoint = Some(endpoint);
    }
    pub(crate) async fn authorize_search(
        &mut self,
        value: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedSearch, Value> {
        let result = self.authorize_search_inner(value, cancel).await;
        if let Err(error) = &result {
            if let Ok(mut state) = self.state.lock() {
                let attempt = state
                    .active
                    .get(&self.id)
                    .map_or(0, |active| active.attempts);
                if let Ok(task) = state.task_mut(&self.id) {
                    if task.operations.len() < MAX_OPERATIONS {
                        task.operations.push(operation(
                            format!("rejected-{}-{attempt}", self.id),
                            value["query"]
                                .as_str()
                                .unwrap_or("")
                                .chars()
                                .take(1024)
                                .collect(),
                            error["code"].as_str().unwrap_or("invalid-arguments"),
                            false,
                            None,
                        ));
                    }
                }
                let _ = state.persist();
            }
        }
        result
    }
    async fn authorize_search_inner(
        &mut self,
        value: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedSearch, Value> {
        if *cancel.borrow() {
            return Err(fail("cancelled"));
        }
        let (args, operation_id, revision, waiting) = {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if self.preferences_root.as_deref().is_some_and(|root| {
                super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.id)
            }) {
                return Err(fail("suite-removed"));
            }
            let mut state = self.state.lock().map_err(|_| fail("state-unavailable"))?;
            let configured_full = state.permission == "full";
            let active = state
                .active
                .get_mut(&self.id)
                .filter(|active| !active.cancelled)
                .ok_or_else(|| fail("cancelled"))?;
            let full = configured_full || super::is_quick_input_owner(&active.owner);
            active.attempts += 1;
            active.search_attempts += 1;
            if active.attempts > MAX_OPERATIONS {
                return Err(fail("tool-budget-exceeded"));
            }
            if active.search_attempts > MAX_SEARCH_CALLS {
                return Err(fail("search-budget-exceeded"));
            }
            let args = arguments(value).map_err(fail)?;
            if active.search_denied {
                return Err(fail("permission-denied"));
            }
            let operation_id = format!("operation-{}-{}", self.id, active.attempts);
            let revision = active.search_permission_revision;
            let waiting = if !full && !active.search_granted {
                let id = format!("approval-{}-{}", self.id, active.attempts);
                let (sender, receiver) = oneshot::channel();
                active.pending = Some((id.clone(), sender));
                let task = state.task_mut(&self.id).map_err(fail)?;
                task.status = "waiting-approval".into();
                task.approval = Some(Approval {
                    id,
                    task_id: self.id.clone(),
                    path: ORIGIN.into(),
                    scope: SCOPE.into(),
                    operation: "search".into(),
                    directory: false,
                    remote_content: true,
                    command: None,
                    query: Some(args.query.clone()),
                });
                state.persist().map_err(|_| fail("state-write-failed"))?;
                Some(receiver)
            } else {
                None
            };
            (args, operation_id, revision, waiting)
        };
        if let Some(receiver) = waiting {
            let allowed = tokio::select! { biased; _ = cancel.changed() => { self.finish("cancelled"); return Err(fail("cancelled")); }, answer = receiver => answer.unwrap_or(false) };
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if self.preferences_root.as_deref().is_some_and(|root| {
                super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.id)
            }) {
                return Err(fail("suite-removed"));
            }
            let mut state = self.state.lock().map_err(|_| fail("state-unavailable"))?;
            let configured_full = state.permission == "full";
            let active = state
                .active
                .get_mut(&self.id)
                .filter(|active| !active.cancelled)
                .ok_or_else(|| fail("cancelled"))?;
            let full = configured_full || super::is_quick_input_owner(&active.owner);
            active.pending = None;
            active.search_denied |= !allowed;
            let changed = active.search_permission_revision != revision && !full;
            active.search_granted = allowed && !changed;
            let task = state.task_mut(&self.id).map_err(fail)?;
            task.status = "running".into();
            task.approval = None;
            state.persist().map_err(|_| fail("state-write-failed"))?;
            if !allowed {
                return Err(fail("permission-denied"));
            }
            if changed {
                return Err(fail("permission-changed"));
            }
        }
        if *cancel.borrow() {
            return Err(fail("cancelled"));
        }
        {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if self.preferences_root.as_deref().is_some_and(|root| {
                super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.id)
            }) {
                return Err(fail("suite-removed"));
            }
            check_permission(
                &*self.state.lock().map_err(|_| fail("state-unavailable"))?,
                &self.id,
            )
            .map_err(fail)?;
        }
        Ok(PreparedSearch {
            state: self.state.clone(),
            task_id: self.id.clone(),
            suite_id: self.suite_id.clone(),
            preferences_root: self.preferences_root.clone(),
            operation_id,
            args,
            #[cfg(test)]
            endpoint: self.search_endpoint.clone(),
        })
    }
}
impl PreparedSearch {
    pub(crate) async fn execute(self, cancel: &mut watch::Receiver<bool>) -> Value {
        let started = (|| {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            if self.preferences_root.as_deref().is_some_and(|root| {
                super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.task_id)
            }) {
                return Err("suite-removed");
            }
            let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
            if *cancel.borrow() {
                return Err("cancelled");
            }
            check_permission(&state, &self.task_id)?;
            state.task_mut(&self.task_id)?.operations.push(operation(
                self.operation_id.clone(),
                self.args.query.clone(),
                "started",
                false,
                None,
            ));
            state.persist().map_err(|_| "state-write-failed")
        })();
        if let Err(code) = started {
            return fail(code);
        }
        #[cfg(test)]
        let endpoint = self.endpoint.as_deref().unwrap_or(ENDPOINT);
        #[cfg(not(test))]
        let endpoint = ENDPOINT;
        let fetch = tokio::time::timeout(Duration::from_secs(25), request(endpoint, &self.args));
        tokio::pin!(fetch);
        let mut policy_tick = tokio::time::interval(Duration::from_millis(50));
        let mut result = loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => break fail("cancelled"),
                _ = policy_tick.tick() => {
                    let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
                    let permitted = if self.preferences_root.as_deref().is_some_and(|root| {
                        super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.task_id)
                    }) {
                        Err("suite-removed")
                    } else {
                        self.state.lock().map_err(|_| "state-unavailable").and_then(|state| check_permission(&state, &self.task_id))
                    };
                    if let Err(code) = permitted { break fail(code); }
                }
                result = &mut fetch => break result.map_err(|_| "search-timeout").and_then(|value| value).unwrap_or_else(fail),
            }
        };
        if *cancel.borrow() {
            result = fail("cancelled");
        }
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        let removed = self.preferences_root.as_deref().is_some_and(|root| {
            super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.task_id)
        });
        if removed {
            result = fail("suite-removed");
        }
        let Ok(mut state) = self.state.lock() else {
            return fail("state-unavailable");
        };
        if !removed {
            if let Err(code) = check_permission(&state, &self.task_id) {
                result = fail(code);
            }
        }
        if let Ok(task) = state.task_mut(&self.task_id) {
            if let Some(entry) = task
                .operations
                .iter_mut()
                .find(|entry| entry.id == self.operation_id)
            {
                *entry = operation(
                    self.operation_id,
                    self.args.query.clone(),
                    result["code"].as_str().unwrap_or("search-unavailable"),
                    result["ok"] == true,
                    result["content"]
                        .as_str()
                        .map(|content| content.len() as u64),
                );
            }
        }
        if state.persist().is_err() {
            if result["ok"] == true {
                result["recordWarning"] = json!("state-write-failed");
            } else {
                return fail("state-write-failed");
            }
        }
        result
    }
}

#[cfg(test)]
pub(crate) mod tests;
