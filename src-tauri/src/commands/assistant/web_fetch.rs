//! Public page reading and image downloads use the same per-task authorization
//! and bounded, host-owned network transport.

use std::time::Duration;

use dom_query::{Document, NodeRef};
use reqwest::Url;

use super::{
    fail, now, Directory, Operation, OperationSummary, Shared, Suite, TaskGuard, MAX_OPERATIONS,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{oneshot, watch};

mod network;
pub(crate) use network::public_url;
use network::{Download, PublicNetwork};

pub(crate) const MAX_WEB_FETCH_CALLS: usize = 8;
pub(crate) const MAX_IMAGE_IMPORT_CALLS: usize = 8;
const WEB_FETCH_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_CONTENT_BYTES: usize = 24 * 1024;
const MAX_RESULT_BYTES: usize = 64 * 1024;
const MAX_TITLE_BYTES: usize = 1024;
const MAX_ALT_BYTES: usize = 480;
const MAX_IMAGES: usize = 10;

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub(crate) enum PublicTool {
    Fetch,
    Import,
}

impl PublicTool {
    fn name(self) -> &'static str {
        match self {
            Self::Fetch => "web_fetch",
            Self::Import => "image_import",
        }
    }

    fn operation(self) -> &'static str {
        match self {
            Self::Fetch => "fetch",
            Self::Import => "import-image",
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Arguments {
    url: String,
}

pub(crate) fn arguments(value: &Value) -> Result<Url, &'static str> {
    let args: Arguments = serde_json::from_value(value.clone()).map_err(|_| "invalid-arguments")?;
    public_url(&args.url)
}

fn valid_code(value: &Value) -> bool {
    value.as_str().is_some_and(|code| {
        code.len() <= 64
            && code.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
            && code
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    })
}

fn valid_url(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|value| public_url(value).is_ok())
}

pub(crate) fn valid_result(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if value["ok"] == false {
        return object.len() == 2 && valid_code(&value["code"]);
    }
    (object.len() == 11 || (object.len() == 12 && value["recordWarning"] == "state-write-failed"))
        && value["ok"] == true
        && value["code"] == "ok"
        && valid_url(&value["requestedUrl"])
        && valid_url(&value["url"])
        && value["status"]
            .as_u64()
            .is_some_and(|code| (200..300).contains(&code) && code != 206)
        && matches!(
            value["contentType"].as_str(),
            Some("text/html" | "application/xhtml+xml" | "text/plain" | "text/markdown")
        )
        && value["title"]
            .as_str()
            .is_some_and(|title| title.len() <= MAX_TITLE_BYTES)
        && value["content"]
            .as_str()
            .is_some_and(|content| content.len() <= MAX_CONTENT_BYTES)
        && value["truncated"].is_boolean()
        && value["retrievedAt"]
            .as_u64()
            .is_some_and(|now| now <= 9_007_199_254_740_991)
        && value["images"].as_array().is_some_and(|images| {
            images.len() <= MAX_IMAGES
                && images.iter().all(|image| {
                    image.as_object().is_some_and(|object| object.len() == 2)
                        && valid_url(&image["url"])
                        && image["alt"]
                            .as_str()
                            .is_some_and(|alt| alt.len() <= MAX_ALT_BYTES)
                })
        })
        && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_RESULT_BYTES)
}

pub(crate) struct FetchedImage {
    pub(crate) bytes: Vec<u8>,
    pub(crate) requested_url: Url,
    pub(crate) url: Url,
    pub(crate) media_type: &'static str,
}

fn truncate(text: &mut String, limit: usize) -> bool {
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

fn normalized_text(value: &str) -> String {
    value
        .chars()
        .filter(|character| !character.is_control() || matches!(character, '\n' | '\r' | '\t'))
        .collect()
}

fn body_text(body: NodeRef<'_>) -> String {
    let mut content = String::new();
    let mut pending_newlines = 0;
    let mut stack = Vec::from([(body, false)]);
    while let Some((node, closing)) = stack.pop() {
        if node.is_text() {
            let text = node.text();
            if !text.trim().is_empty() && pending_newlines > 0 {
                let length = content.trim_end().len();
                content.truncate(length);
                if !content.is_empty() {
                    content.push_str(if pending_newlines == 1 { "\n" } else { "\n\n" });
                }
                pending_newlines = 0;
            }
            content.push_str(&text);
            continue;
        }
        let line_break = match node.node_name().as_deref() {
            Some("br" | "hr" | "li" | "tr") => 1,
            Some(
                "article" | "blockquote" | "div" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p"
                | "pre" | "section" | "table",
            ) => 2,
            _ => 0,
        };
        pending_newlines = pending_newlines.max(line_break);
        if !closing {
            stack.push((node.clone(), true));
            stack.extend(node.children_it(true).map(|child| (child, false)));
        }
    }
    normalized_text(content.trim())
}

#[derive(serde::Serialize)]
struct Candidate {
    url: String,
    alt: String,
}

fn page_candidates(doc: &Document, page_url: &Url) -> (Vec<Candidate>, bool) {
    let base = doc
        .base_uri()
        .and_then(|href| page_url.join(&href).ok())
        .and_then(|url| public_url(url.as_str()).ok())
        .unwrap_or_else(|| page_url.clone());
    let nodes = doc
        .select("meta[property='og:image'], meta[name='twitter:image'], img[src], img[data-src]");
    let mut images: Vec<Candidate> = Vec::new();
    let mut truncated = false;
    for node in nodes.nodes() {
        let sources = [
            node.attr("content"),
            node.attr("src"),
            node.attr("data-src"),
        ];
        for source in sources.into_iter().flatten() {
            if source.trim().is_empty() {
                continue;
            }
            let Some(url) = base
                .join(&source)
                .ok()
                .and_then(|url| public_url(url.as_str()).ok())
            else {
                continue;
            };
            if images.iter().any(|image| image.url == url.as_str()) {
                continue;
            }
            if images.len() == MAX_IMAGES {
                return (images, true);
            }
            let mut alt = node
                .attr("alt")
                .map_or_else(String::new, |alt| normalized_text(alt.trim()));
            truncated |= truncate(&mut alt, MAX_ALT_BYTES);
            images.push(Candidate {
                url: url.to_string(),
                alt,
            });
        }
    }
    (images, truncated)
}

fn parse_page(requested_url: &Url, download: Download) -> Result<Value, &'static str> {
    let Download {
        url,
        status,
        media_type,
        bytes,
        mut truncated,
    } = download;
    let text = match std::str::from_utf8(&bytes) {
        Ok(text) => text,
        Err(error) if truncated && error.error_len().is_none() => {
            std::str::from_utf8(&bytes[..error.valid_up_to()]).map_err(|_| "unsupported-charset")?
        }
        Err(_) => return Err("unsupported-charset"),
    };
    let mut title = String::new();
    let mut images = Vec::new();
    let mut content = if matches!(media_type, "text/html" | "application/xhtml+xml") {
        let doc = Document::from(text);
        doc.select("script, style, template, iframe, [hidden], [aria-hidden='true']")
            .remove();
        title = normalized_text(doc.select_single("head title").text().trim());
        let (candidates, candidates_truncated) = page_candidates(&doc, &url);
        images = candidates;
        truncated |= candidates_truncated;
        doc.body().map(body_text).unwrap_or_default()
    } else {
        normalized_text(text.trim_start_matches('\u{feff}').trim())
    };
    if content.is_empty() && images.is_empty() {
        return Err("web-empty-content");
    }
    truncated |= truncate(&mut title, MAX_TITLE_BYTES);
    truncated |= truncate(&mut content, MAX_CONTENT_BYTES);
    let mut result = json!({
        "ok":true, "code":"ok", "requestedUrl":requested_url.as_str(),
        "url":url.as_str(), "status":status, "contentType":media_type, "title":title,
        "content":content, "truncated":truncated, "retrievedAt":now(), "images":images
    });
    while serde_json::to_vec(&result).is_ok_and(|bytes| bytes.len() > MAX_RESULT_BYTES - 64) {
        result["truncated"] = Value::Bool(true);
        if let Some(images) = result["images"]
            .as_array_mut()
            .filter(|images| !images.is_empty())
        {
            images.pop();
        } else {
            let mut content = result["content"].as_str().unwrap_or_default().to_owned();
            let limit = content.len().saturating_sub(1024);
            if !truncate(&mut content, limit) {
                return Err("web-response-too-large");
            }
            result["content"] = Value::String(content);
        }
    }
    Ok(result)
}

pub(crate) struct PreparedPublicRequest {
    state: Shared,
    task_id: String,
    suite_id: String,
    preferences_root: Option<std::path::PathBuf>,
    operation_id: String,
    revision: u64,
    url: Url,
    tool: PublicTool,
    network: PublicNetwork,
}

impl TaskGuard {
    #[cfg(test)]
    pub(crate) fn set_test_public_endpoint(&mut self, endpoint: String) {
        let url = Url::parse(&endpoint).unwrap();
        assert_eq!(url.scheme(), "http");
        assert_eq!(url.host_str(), Some("127.0.0.1"));
        let port = url.port().expect("fixture port");
        self.public_endpoint = Some(([127, 0, 0, 1], port).into());
    }

    pub(crate) fn public_image_candidate(&self, source_url: &Url, url: &Url) -> bool {
        self.state.lock().is_ok_and(|state| {
            state.active.get(&self.id).is_some_and(|active| {
                !active.cancelled
                    && active
                        .public_image_candidates
                        .contains(&(source_url.to_string(), url.to_string()))
            })
        })
    }

    pub(crate) async fn authorize_web_fetch(
        &mut self,
        value: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedPublicRequest, Value> {
        let url = arguments(value).map_err(|code| {
            self.record_public_request_rejection(PublicTool::Fetch, None, code);
            fail(code)
        })?;
        self.authorize_public_request(PublicTool::Fetch, url, cancel)
            .await
    }

    pub(crate) fn record_public_request_rejection(
        &self,
        tool: PublicTool,
        url: Option<&Url>,
        code: &str,
    ) {
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        let Some(active) = state.active.get_mut(&self.id) else {
            return;
        };
        active.attempts += 1;
        let id = format!("rejected-{}-{}", self.id, active.attempts);
        if let Ok(task) = state.task_mut(&self.id) {
            if task.operations.len() < MAX_OPERATIONS {
                task.operations.push(public_operation(
                    id,
                    tool,
                    url.map(|url| url.origin().ascii_serialization())
                        .unwrap_or_default(),
                    &fail(code),
                    None,
                    None,
                ));
                let _ = state.persist();
            }
        }
    }

    pub(crate) async fn authorize_public_request(
        &mut self,
        tool: PublicTool,
        url: Url,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedPublicRequest, Value> {
        let prepared = self
            .prepare_public_request(tool, url, cancel)
            .map_err(fail)?;
        let (request, waiting) = prepared;
        if let Some(receiver) = waiting {
            let allowed = tokio::select! {
                biased;
                _ = cancel.changed() => {
                    request.record_failure("cancelled");
                    self.finish("cancelled");
                    return Err(fail("cancelled"));
                }
                answer = receiver => answer.unwrap_or(false),
            };
            let outcome = request.resolve_approval(allowed);
            if let Err(code) = outcome {
                request.record_failure(code);
                return Err(fail(code));
            }
        }
        if *cancel.borrow() {
            request.record_failure("cancelled");
            return Err(fail("cancelled"));
        }
        Ok(request)
    }

    fn prepare_public_request(
        &self,
        tool: PublicTool,
        url: Url,
        cancel: &watch::Receiver<bool>,
    ) -> Result<(PreparedPublicRequest, Option<oneshot::Receiver<bool>>), &'static str> {
        let url = public_url(url.as_str())?;
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        if *cancel.borrow() {
            return Err("cancelled");
        }
        if self.preferences_root.as_deref().is_some_and(|root| {
            super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.id)
        }) {
            return Err("suite-removed");
        }
        let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
        let approval_mode = state.permission != "full";
        let active = state
            .active
            .get_mut(&self.id)
            .filter(|active| !active.cancelled)
            .ok_or("cancelled")?;
        if active.owner != "pet-chat" {
            return Err("public-web-unavailable");
        }
        active.attempts += 1;
        if active.attempts > MAX_OPERATIONS {
            return Err("tool-budget-exceeded");
        }
        let request = PreparedPublicRequest {
            state: self.state.clone(),
            task_id: self.id.clone(),
            suite_id: self.suite_id.clone(),
            preferences_root: self.preferences_root.clone(),
            operation_id: format!("operation-{}-{}", self.id, active.attempts),
            revision: active.search_permission_revision,
            url,
            tool,
            network: PublicNetwork {
                #[cfg(test)]
                endpoint: self.public_endpoint,
            },
        };
        let attempt = match tool {
            PublicTool::Fetch => &mut active.web_fetch_attempts,
            PublicTool::Import => &mut active.image_import_attempts,
        };
        let limit = match tool {
            PublicTool::Fetch => MAX_WEB_FETCH_CALLS,
            PublicTool::Import => MAX_IMAGE_IMPORT_CALLS,
        };
        *attempt += 1;
        let outcome = if *attempt > limit {
            Err("public-web-budget-exceeded")
        } else {
            request.check_active(&state)
        };
        if let Err(code) = outcome {
            request.record(&mut state, &fail(code), None);
            let _ = state.persist();
            return Err(code);
        }
        let waiting = if approval_mode {
            let approval_id = format!("approval-{}", request.operation_id);
            let (sender, receiver) = oneshot::channel();
            state.active.get_mut(&self.id).ok_or("cancelled")?.pending =
                Some((approval_id.clone(), sender));
            let task = state.task_mut(&self.id)?;
            task.status = "waiting-approval".into();
            task.approval = Some(super::Approval {
                id: approval_id,
                task_id: self.id.clone(),
                path: request.url.to_string(),
                scope: "current-operation-public-web".into(),
                operation: tool.operation().into(),
                directory: false,
                remote_content: true,
                command: None,
                query: None,
            });
            if state.persist().is_err() {
                clear_pending_approval(&mut state, &self.id)?;
                return Err("state-write-failed");
            }
            Some(receiver)
        } else {
            None
        };
        Ok((request, waiting))
    }
}

fn clear_pending_approval(state: &mut Suite, task_id: &str) -> Result<(), &'static str> {
    state.active.get_mut(task_id).ok_or("cancelled")?.pending = None;
    let task = state.task_mut(task_id)?;
    task.approval = None;
    task.status = "running".into();
    Ok(())
}

impl PreparedPublicRequest {
    fn check_suite(&self) -> Result<(), &'static str> {
        if self.preferences_root.as_deref().is_some_and(|root| {
            super::suite_removed_after_commit(root, &self.suite_id, &self.state, &self.task_id)
        }) {
            return Err("suite-removed");
        }
        Ok(())
    }

    fn check_active(&self, state: &Suite) -> Result<(), &'static str> {
        let active = state
            .active
            .get(&self.task_id)
            .filter(|active| !active.cancelled)
            .ok_or("cancelled")?;
        if self.tool == PublicTool::Import && active.read_only {
            return Err("user-read-only");
        }
        if active.public_request_denials.contains(self.url.as_str()) {
            return Err("permission-denied");
        }
        if state.permission != "full" && active.search_permission_revision != self.revision {
            return Err("permission-changed");
        }
        Ok(())
    }

    fn resolve_approval(&self, allowed: bool) -> Result<(), &'static str> {
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        self.check_suite()?;
        let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
        clear_pending_approval(&mut state, &self.task_id)?;
        if !allowed {
            state
                .active
                .get_mut(&self.task_id)
                .ok_or("cancelled")?
                .public_request_denials
                .insert(self.url.to_string());
        }
        state.persist().map_err(|_| "state-write-failed")?;
        self.check_active(&state)
    }

    fn record(&self, state: &mut Suite, result: &Value, final_url: Option<&Url>) {
        let output_path = result["artifactPath"]
            .as_str()
            .map(|path| state.workspace.join(path).to_string_lossy().into_owned());
        let Ok(task) = state.task_mut(&self.task_id) else {
            return;
        };
        let operation = public_operation(
            self.operation_id.clone(),
            self.tool,
            self.url.origin().ascii_serialization(),
            result,
            final_url,
            output_path,
        );
        if let Some(entry) = task
            .operations
            .iter_mut()
            .find(|entry| entry.id == self.operation_id)
        {
            *entry = operation;
        } else if task.operations.len() < MAX_OPERATIONS {
            task.operations.push(operation);
        }
    }

    fn record_failure(&self, code: &str) {
        if let Ok(mut state) = self.state.lock() {
            self.record(&mut state, &fail(code), None);
            let _ = state.persist();
        }
    }

    fn start(&self, cancel: &watch::Receiver<bool>) -> Result<(), &'static str> {
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        self.check_suite()?;
        let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
        self.check_active(&state)?;
        if *cancel.borrow() {
            return Err("cancelled");
        }
        self.record(&mut state, &fail("started"), None);
        state.persist().map_err(|_| "state-write-failed")
    }

    async fn download(&self, cancel: &mut watch::Receiver<bool>) -> Result<Download, &'static str> {
        self.start(cancel)?;
        let check_policy = |url: &Url| {
            let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
            self.check_suite()?;
            let state = self.state.lock().map_err(|_| "state-unavailable")?;
            self.check_active(&state)?;
            if state
                .active
                .get(&self.task_id)
                .is_some_and(|active| active.public_request_denials.contains(url.as_str()))
            {
                return Err("permission-denied");
            }
            Ok(())
        };
        let download = tokio::time::timeout(
            WEB_FETCH_TIMEOUT,
            self.network
                .download(self.url.clone(), self.tool, check_policy),
        );
        tokio::pin!(download);
        let mut policy_tick = tokio::time::interval(Duration::from_millis(50));
        loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => return Err("cancelled"),
                _ = policy_tick.tick() => check_policy(&self.url)?,
                result = &mut download => return result.map_err(|_| "web-timeout")?,
            }
        }
    }

    fn complete(
        &self,
        cancel: &watch::Receiver<bool>,
        final_url: Option<&Url>,
        complete: impl FnOnce(&mut Suite) -> Result<Value, &'static str>,
    ) -> Value {
        let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
        let suite = self.check_suite();
        let Ok(mut state) = self.state.lock() else {
            return fail("state-unavailable");
        };
        let mut result = (|| {
            suite?;
            self.check_active(&state)?;
            if *cancel.borrow() {
                return Err("cancelled");
            }
            complete(&mut state)
        })()
        .unwrap_or_else(fail);
        self.record(&mut state, &result, final_url);
        if state.persist().is_err() {
            if result["ok"] == true {
                result["recordWarning"] = json!("state-write-failed");
            } else {
                return fail("state-write-failed");
            }
        }
        result
    }

    pub(crate) async fn execute(self, cancel: &mut watch::Receiver<bool>) -> Value {
        debug_assert_eq!(self.tool, PublicTool::Fetch);
        let download = match self.download(cancel).await {
            Ok(download) => download,
            Err(code) => return self.complete(cancel, None, |_| Err(code)),
        };
        let final_url = download.url.clone();
        let receipt = parse_page(&self.url, download);
        self.complete(cancel, Some(&final_url), |state| {
            let receipt = receipt?;
            let active = state.active.get_mut(&self.task_id).ok_or("cancelled")?;
            if let Some(images) = receipt["images"].as_array() {
                active
                    .public_image_candidates
                    .extend(images.iter().filter_map(|image| {
                        image["url"]
                            .as_str()
                            .map(|url| (final_url.to_string(), url.to_owned()))
                    }));
            }
            Ok(receipt)
        })
    }

    pub(super) async fn execute_image(
        self,
        source_url: Option<&Url>,
        cancel: &mut watch::Receiver<bool>,
        publish: impl FnOnce(FetchedImage, &Directory, &dyn Fn() -> bool) -> Result<Value, &'static str>
            + Send,
    ) -> Value {
        debug_assert_eq!(self.tool, PublicTool::Import);
        let download = match self.download(cancel).await {
            Ok(download) => download,
            Err(code) => return self.complete(cancel, None, |_| Err(code)),
        };
        let final_url = download.url.clone();
        let image = FetchedImage {
            bytes: download.bytes,
            requested_url: self.url.clone(),
            url: download.url,
            media_type: download.media_type,
        };
        self.complete(cancel, Some(&final_url), |state| {
            let active = state.active.get(&self.task_id).ok_or("cancelled")?;
            if source_url.is_some_and(|url| {
                !active
                    .public_image_candidates
                    .contains(&(url.to_string(), self.url.to_string()))
            }) {
                return Err("image-candidate-not-found");
            }
            let workspace = Directory::open(&state.workspace)?;
            if !workspace.identity().same_object(&state.workspace_identity) {
                return Err("workspace-changed");
            }
            publish(image, &workspace, &|| *cancel.borrow())
        })
    }
}

fn public_operation(
    id: String,
    tool: PublicTool,
    path: String,
    result: &Value,
    final_url: Option<&Url>,
    output_path: Option<String>,
) -> Operation {
    Operation {
        id,
        tool: tool.name().into(),
        path,
        code: result["code"].as_str().unwrap_or("web-unavailable").into(),
        ok: result["ok"] == true,
        at: now(),
        bytes: result["bytes"]
            .as_u64()
            .or_else(|| result["content"].as_str().map(|text| text.len() as u64)),
        backup_path: None,
        command: None,
        query: None,
        exit_code: None,
        output_path,
        skill_id: None,
        reference_path: None,
        fingerprint: None,
        hash: result["sha256"].as_str().map(str::to_owned),
        summary: Some(OperationSummary {
            target: final_url.map(|url| url.origin().ascii_serialization()),
            truncated: result["truncated"].as_bool(),
            item_count: result["images"]
                .as_array()
                .map(|images| images.len() as u64),
            source_kind: result["provenance"]["kind"].as_str().map(str::to_owned),
            ..Default::default()
        }),
    }
}

#[cfg(test)]
pub(crate) mod tests;
