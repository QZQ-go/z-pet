//! Durable branch creation across the Pi file, hosted turns and the display index.

use std::{fs, io::ErrorKind, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    pi_history::{classify_segment, EntryKind, PiHistory},
    TurnHost, TurnSnapshot, TurnState, TurnStore,
};
use crate::commands::chat_database::{
    hosted::{
        copy_hosted_fork_attachment, fork_attachment_directory, fork_attachment_record,
        validate_hosted_attachments, HostedAttachmentRecord, HostedForkSession,
    },
    ChatMessageOrigin, ChatSession,
};

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ForkRequest {
    pub(super) suite_id: String,
    session_id: String,
    attempt_id: String,
    pub(super) request_id: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct ForkIntent {
    pub(super) request: ForkRequest,
    pub(super) session: HostedForkSession,
    pub(super) pi_id: String,
}

#[derive(Clone, Copy)]
pub(super) enum ForkPhase {
    Prepared,
    Bound,
    Complete,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct ForkOrigins {
    pub(super) user: ChatMessageOrigin,
    pub(super) reply: ChatMessageOrigin,
    pub(super) work_request_id: Option<String>,
}

pub(super) struct CopiedTurn {
    pub(super) source: TurnSnapshot,
    pub(super) mapping: WorkerAttempt,
    pub(super) attachments: Vec<HostedAttachmentRecord>,
    pub(super) origins: ForkOrigins,
    source_marker: String,
    source_leaf: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct WorkerAttempt {
    source_attempt_id: String,
    pub(super) attempt_id: String,
    pub(super) submission_id: String,
    pub(super) message_id: String,
    attachment_text: Option<WorkerAttachmentText>,
    attachment_refs: Vec<WorkerReference>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkerAttachmentText {
    original: String,
    replacement: String,
    user_text_bytes: usize,
}

#[derive(Serialize)]
struct WorkerReference {
    original: String,
    replacement: String,
}

#[derive(Deserialize)]
pub(super) struct WorkerReceipt {
    file: String,
    attempts: Vec<WorkerCursor>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct WorkerCursor {
    source_attempt_id: String,
    pub(super) marker: String,
    pub(super) leaf: String,
    pub(super) branch_from: Option<String>,
}

impl ForkIntent {
    fn file(&self) -> String {
        format!("fork_{}.jsonl", self.pi_id)
    }

    fn stage_prefix(&self) -> String {
        format!(".fork-{}-", self.pi_id)
    }
}

pub(super) fn creation_enabled() -> bool {
    std::env::var("ZPET_HOSTED_CHAT_FORK").as_deref() != Ok("0")
}

impl TurnHost {
    pub(super) fn create_fork(
        &self,
        request: ForkRequest,
        run_worker: impl FnOnce(Value) -> Result<WorkerReceipt, String>,
    ) -> Result<ChatSession, String> {
        if request.request_id.is_empty()
            || request.request_id.len() > 128
            || !request
                .request_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        {
            return Err("hosted-fork-request-id-invalid".into());
        }

        // The same lock arbitrates admission and deletion. It also prevents
        // another request from observing a target between its two DB commits.
        let mut host = self.lock()?;
        let saved = host.store.fork_intent(&request.request_id)?;
        if saved
            .as_ref()
            .is_some_and(|(intent, _)| intent.request != request)
        {
            return Err("hosted-fork-request-conflict".into());
        }
        if let Some((intent, ForkPhase::Complete)) = &saved {
            return self
                .write_index(|index| index.read_fork(&intent.session))?
                .ok_or("hosted-fork-session-missing".into());
        }
        if let Some((intent, ForkPhase::Bound)) = &saved {
            let result = self.finish_fork(&host.store, intent)?;
            crash_at("before-receipt");
            return Ok(result);
        }

        let source = host
            .store
            .conversation(&request.suite_id, &request.session_id)?;
        if source.iter().any(|turn| turn.companion_day.is_some()) {
            return Err("companion-fork-unavailable".into());
        }
        if source.iter().any(|turn| turn.state.is_active()) {
            return Err("hosted-fork-source-active".into());
        }
        let selected = source
            .iter()
            .find(|turn| {
                turn.target.attempt_id == request.attempt_id && turn.state == TurnState::Succeeded
            })
            .ok_or("hosted-fork-reply-unavailable")?;
        let file = selected
            .pi_session_file
            .as_deref()
            .ok_or("hosted-fork-history-missing")?;
        let sessions = host.store.sessions_directory();
        let history = PiHistory::read(sessions, file)?.ok_or("hosted-fork-history-missing")?;
        let selected_segment = history
            .segment(
                &selected.target.attempt_id,
                &selected.submission_id,
                &selected.message_id,
            )
            .ok_or("hosted-fork-reply-unavailable")?;
        let leaf = finished_leaf(classify_segment(selected_segment), selected)?;
        let path = history.path(&leaf)?;
        let source_by_id: std::collections::HashMap<_, _> = source
            .iter()
            .map(|turn| (turn.target.attempt_id.as_str(), turn))
            .collect();
        let markers: Vec<_> = path
            .iter()
            .enumerate()
            .filter_map(|(index, entry)| match &entry.kind {
                EntryKind::Marker(marker) => Some((index, marker)),
                _ => None,
            })
            .collect();
        let mut turns = Vec::with_capacity(markers.len());
        let mut previous = None;
        for (position, &(index, marker)) in markers.iter().enumerate() {
            let turn = *source_by_id
                .get(marker.attempt_id.as_str())
                .filter(|turn| {
                    turn.submission_id == marker.submission_id
                        && turn.message_id == marker.message_id
                        && turn.pi_session_file.as_deref() == Some(file)
                        && turn.pi_branch_from.as_deref() == previous
                })
                .ok_or("hosted-fork-attempt-mismatch")?;
            let end = markers
                .get(position + 1)
                .map_or(path.len(), |(next, _)| *next);
            let segment = &path[index..end];
            let turn_leaf = finished_leaf(classify_segment(segment.iter().copied()), turn)?;
            previous = Some(path[end - 1].id.as_str());
            turns.push((turn, path[index].id.clone(), turn_leaf));
        }
        if turns.last().map(|(turn, _, _)| &turn.target.attempt_id) != Some(&request.attempt_id) {
            return Err("hosted-fork-attempt-mismatch".into());
        }
        let intent = match saved {
            Some((intent, _)) => intent,
            None => {
                let identity = host.store.fork_identity()?;
                let session = self.write_index(|index| {
                    index.prepare_fork(
                        origin(&request.session_id, &request.attempt_id),
                        &request.suite_id,
                        format!("session-{identity}"),
                    )
                })?;
                let intent = ForkIntent {
                    session,
                    pi_id: format!("session-{identity}"),
                    request,
                };
                host.store.prepare_fork(&intent)?;
                intent
            }
        };
        let copies = prepare_copies(&intent, turns)?;
        let result = (|| {
            let sessions = host.store.sessions_directory();
            let root = host
                .store
                .chat_database_path()
                .parent()
                .ok_or("Missing conversation root")?;
            clean_files(root, sessions, &intent)?;
            for copy in &copies {
                for (source, target) in copy.source.attachments.iter().zip(&copy.attachments) {
                    copy_hosted_fork_attachment(root, source, target)?;
                    crash_at("attachments");
                }
            }
            fs::create_dir_all(sessions).map_err(io_error)?;
            let stage_name = format!(
                "{}{}.tmp",
                intent.stage_prefix(),
                host.store.fork_identity()?
            );
            let stage = sessions.join(&stage_name);
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&stage)
                .map_err(io_error)?;
            let payload = json!({
                "directory": sessions,
                "source": {"id": selected.pi_session_id, "file": file, "leaf": leaf, "attemptId": selected.target.attempt_id},
                "target": {"id": intent.pi_id, "file": intent.file(), "stage": stage_name},
                "attempts": copies.iter().map(|copy| &copy.mapping).collect::<Vec<_>>(),
            });
            let receipt = run_worker(payload)?;
            verify_receipt(&intent, &copies, &receipt)?;
            crash_at("pi-staged");
            fs::rename(stage, sessions.join(&receipt.file)).map_err(io_error)?;
            #[cfg(unix)]
            fs::File::open(sessions)
                .and_then(|directory| directory.sync_all())
                .map_err(io_error)?;
            crash_at("pi");
            host.store
                .bind_fork(&intent, &receipt.file, &copies, &receipt.attempts)
        })();
        if let Err(error) = result {
            if matches!(
                host.store.fork_intent(&intent.request.request_id)?,
                Some((_, ForkPhase::Prepared))
            ) {
                let root = host
                    .store
                    .chat_database_path()
                    .parent()
                    .ok_or("Missing conversation root")?;
                clean_files(root, host.store.sessions_directory(), &intent)?;
            }
            return Err(error);
        }
        crash_at("host");
        let result = self.finish_fork(&host.store, &intent)?;
        crash_at("before-receipt");
        Ok(result)
    }

    fn finish_fork(&self, store: &TurnStore, intent: &ForkIntent) -> Result<ChatSession, String> {
        let turns = store.conversation(&intent.session.suite_id, &intent.session.id)?;
        let session = self.write_index(|index| {
            index.publish_fork(&intent.session, &turns, store.sessions_directory())
        })?;
        crash_at("projection");
        store.complete_fork(intent)?;
        Ok(session)
    }

    /// Before publication the numbered files have no owners and are safe to
    /// discard. After binding, the display transaction can finish without the
    /// source or the worker, including on the next cold open.
    pub(super) fn recover_forks(&self) -> Result<(), String> {
        let host = self.lock()?;
        let store = &host.store;
        let root = store
            .chat_database_path()
            .parent()
            .ok_or("Missing conversation root")?;
        for (intent, phase) in store.pending_forks()? {
            match phase {
                ForkPhase::Prepared => clean_files(root, store.sessions_directory(), &intent)?,
                ForkPhase::Bound => {
                    self.finish_fork(store, &intent)?;
                }
                ForkPhase::Complete => {}
            }
        }
        Ok(())
    }
}

fn finished_leaf(
    outcome: super::pi_history::SegmentOutcome,
    turn: &TurnSnapshot,
) -> Result<String, String> {
    let (leaf, _) = outcome.final_reply.ok_or("hosted-fork-reply-unavailable")?;
    if turn.state != TurnState::Succeeded
        || turn.pi_leaf.as_deref() != Some(leaf.as_str())
        || outcome.unresolved_tool_calls != 0
    {
        return Err("hosted-fork-reply-unavailable".into());
    }
    Ok(leaf)
}

fn origin(session_id: &str, message_id: &str) -> ChatMessageOrigin {
    ChatMessageOrigin {
        session_id: session_id.to_owned(),
        message_id: message_id.to_owned(),
    }
}

fn prepare_copies(
    intent: &ForkIntent,
    turns: Vec<(&TurnSnapshot, String, String)>,
) -> Result<Vec<CopiedTurn>, String> {
    turns
        .into_iter()
        .enumerate()
        .map(|(index, (turn, source_marker, source_leaf))| {
            validate_hosted_attachments(&turn.target.conversation_id, &turn.attachments)?;
            let id = &intent.session.id;
            let attachments = turn
                .attachments
                .iter()
                .enumerate()
                .map(|(position, attachment)| {
                    fork_attachment_record(
                        attachment,
                        id,
                        format!("attachment-{id}-{index}-{position}"),
                    )
                })
                .collect::<Result<Vec<_>, _>>()?;
            let attachment_text = (!attachments.is_empty()).then(|| WorkerAttachmentText {
                original: reference_text(&turn.target.conversation_id, &turn.attachments),
                replacement: reference_text(id, &attachments),
                user_text_bytes: turn.message.len(),
            });
            let attachment_refs = turn
                .attachments
                .iter()
                .zip(&attachments)
                .map(|(from, to)| WorkerReference {
                    original: format!(
                        "zpet-attachment:{}/{}",
                        turn.target.conversation_id, from.id
                    ),
                    replacement: format!("zpet-attachment:{id}/{}", to.id),
                })
                .collect();
            let origins = turn.fork_origins.clone().unwrap_or_else(|| ForkOrigins {
                user: origin(&turn.target.conversation_id, &turn.message_id),
                reply: origin(&turn.target.conversation_id, &turn.target.attempt_id),
                work_request_id: turn.task_id.clone(),
            });
            Ok(CopiedTurn {
                source: turn.clone(),
                mapping: WorkerAttempt {
                    source_attempt_id: turn.target.attempt_id.clone(),
                    attempt_id: format!("turn-{id}-{index}"),
                    submission_id: format!("submission-{id}-{index}"),
                    message_id: format!("message-{id}-{index}"),
                    attachment_text,
                    attachment_refs,
                },
                attachments,
                origins,
                source_marker,
                source_leaf,
            })
        })
        .collect()
}

// Keep the generated suffix in sync with createAiAttachmentReferenceParts
// in the frontend. The worker matches this suffix after the user prefix.
fn reference_text(session: &str, attachments: &[HostedAttachmentRecord]) -> String {
    let mut text = String::new();
    for attachment in attachments {
        let dimensions = match (attachment.width, attachment.height) {
            (Some(width), Some(height)) if width > 0 && height > 0 => format!("{width}x{height}"),
            _ => "unknown".into(),
        };
        text.push_str(&format!(
            "[图片附件 {}（{dimensions}）: zpet-attachment:{session}/{}]\n",
            attachment.display_name, attachment.id,
        ));
    }
    text.push_str("当前聊天模型无法直接查看图片。需要图片内容时，用 analyze_image 工具读取对应 zpet-attachment 引用并回答。");
    text
}

fn verify_receipt(
    intent: &ForkIntent,
    copies: &[CopiedTurn],
    receipt: &WorkerReceipt,
) -> Result<(), String> {
    let valid = receipt.file == intent.file()
        && copies.len() == receipt.attempts.len()
        && copies
            .iter()
            .zip(&receipt.attempts)
            .enumerate()
            .all(|(index, (copy, cursor))| {
                let previous = index
                    .checked_sub(1)
                    .map(|previous| copies[previous].source_leaf.as_str());
                cursor.source_attempt_id == copy.mapping.source_attempt_id
                    && cursor.marker == copy.source_marker
                    && cursor.leaf == copy.source_leaf
                    && cursor.branch_from.as_deref() == previous
            });
    valid
        .then_some(())
        .ok_or("hosted-fork-worker-receipt-invalid".into())
}

fn clean_files(root: &Path, sessions: &Path, intent: &ForkIntent) -> Result<(), String> {
    if sessions.exists() {
        let prefix = intent.stage_prefix();
        for entry in fs::read_dir(sessions).map_err(io_error)? {
            let entry = entry.map_err(io_error)?;
            if entry.file_name().to_str().is_some_and(|name| {
                name.strip_prefix(&prefix)
                    .and_then(|tail| tail.strip_suffix(".tmp"))
                    .is_some_and(|nonce| {
                        nonce.len() == 32 && nonce.bytes().all(|byte| byte.is_ascii_hexdigit())
                    })
            }) {
                ignore_missing(fs::remove_file(entry.path()))?;
            }
        }
    }
    ignore_missing(fs::remove_file(sessions.join(intent.file())))?;
    if root.join("attachments").exists() {
        ignore_missing(fs::remove_dir_all(fork_attachment_directory(
            root,
            &intent.session.id,
        )?))?;
    }
    Ok(())
}

fn ignore_missing(result: std::io::Result<()>) -> Result<(), String> {
    match result {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        result => result.map_err(io_error),
    }
}

fn io_error(error: std::io::Error) -> String {
    format!("hosted-fork-files: {error}")
}

pub(super) fn crash_at(stage: &str) {
    if cfg!(debug_assertions) && std::env::var("ZPET_FORK_E2E_CRASH_AT").as_deref() == Ok(stage) {
        std::process::exit(88);
    }
}
