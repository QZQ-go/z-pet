use std::time::Instant;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{
    fits,
    paths::{Request, Target},
    Context,
};

const MESSAGE_CHUNK_CHARS: usize = 400;
const SEARCH_WINDOW_CHARS: usize = 8_192;
const SEARCH_OVERLAP_CHARS: usize = 1_024;
const MAX_SCAN_CHARS: usize = 262_144;
const MAX_SCAN_MESSAGES: usize = 200;
const MAX_REVISION_SESSIONS: usize = 10_000;

fn database_error(error: rusqlite::Error) -> String {
    if matches!(error, rusqlite::Error::SqliteFailure(code, _) if code.code == rusqlite::ErrorCode::OperationInterrupted)
    {
        "history-query-limit".into()
    } else {
        "history-unavailable".into()
    }
}

fn live(cancelled: &impl Fn() -> bool, deadline: Instant) -> Result<(), String> {
    if cancelled() {
        return Err("cancelled".into());
    }
    if Instant::now() >= deadline {
        return Err("history-query-limit".into());
    }
    Ok(())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 256
        && !id.contains(['/', '\\'])
        && id != "."
        && id != ".."
        && !id.chars().any(char::is_control)
}

// Hash only bounded metadata. The writer's retrieval token changes on every body mutation.
fn revision(
    connection: &Connection,
    suite: &str,
    session: Option<&str>,
    request: &Request,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<String, String> {
    let mut statement = connection.prepare(
        "SELECT s.id, substr(s.title, 1, 256), s.history_revision,
                substr(s.updated_at, 1, 64), s.current_message_id,
                coalesce((SELECT value FROM chat_meta WHERE key = 'history_view_revision:' || s.id), '0'),
                (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id AND m.sequence IS NOT NULL),
                s.forked_from_session_id, s.forked_from_message_id, s.companion_day
         FROM chat_sessions s
         WHERE s.suite_id = ?1 AND s.archived_at IS NULL AND s.linear_history = 1
           AND (?2 IS NULL OR s.id = ?2)
           AND (?4 IS NULL OR (s.companion_day IS NOT NULL) = ?4)
         ORDER BY s.id LIMIT ?3",
    ).map_err(database_error)?;
    let mut rows = statement
        .query(params![
            suite,
            session,
            (MAX_REVISION_SESSIONS + 1) as i64,
            request.kind.map(|k| k == "companion"),
        ])
        .map_err(database_error)?;
    let mut hash = Sha256::new();
    // A locator cannot be widened by removing or replacing its query filters.
    hash.update(
        json!([
            suite,
            session,
            request.kind,
            request.day.map(|d| d.to_string()),
            request.from.map(|d| d.to_string()),
            request.to.map(|d| d.to_string())
        ])
        .to_string()
        .as_bytes(),
    );
    let mut count = 0;
    while let Some(row) = rows.next().map_err(database_error)? {
        live(cancelled, deadline)?;
        count += 1;
        if count > MAX_REVISION_SESSIONS {
            return Err("history-query-limit".into());
        }
        let id: String = row.get(0).map_err(database_error)?;
        if !valid_id(&id) {
            return Err("history-invalid-record".into());
        }
        let record = json!([
            id,
            row.get::<_, String>(1).map_err(database_error)?,
            row.get::<_, i64>(2).map_err(database_error)?,
            row.get::<_, String>(3).map_err(database_error)?,
            row.get::<_, Option<String>>(4).map_err(database_error)?,
            row.get::<_, String>(5).map_err(database_error)?,
            row.get::<_, i64>(6).map_err(database_error)?,
            row.get::<_, Option<String>>(7).map_err(database_error)?,
            row.get::<_, Option<String>>(8).map_err(database_error)?,
            row.get::<_, Option<String>>(9).map_err(database_error)?,
        ]);
        hash.update(record.to_string().as_bytes());
        hash.update([0]);
    }
    if session.is_some() && count == 0 {
        return Err("history-not-found".into());
    }
    Ok(format!("{:x}", hash.finalize()))
}

fn envelope(path: &str, field: &str, entries: Vec<Value>, truncated: bool) -> Value {
    let mut result = json!({ "ok": true, "code": "history-page", "path": path, field: entries, "truncated": truncated });
    if field == "matches" {
        result["content"] = json!("Search coverage: at most 200 candidate messages / 262144 characters per call; continuation resumes the scan. Regex matches must fit an 8192-character window.");
    }
    result
}

fn continuation(path: String) -> Value {
    json!({ "path": path, "name": "next-page", "nextPage": true })
}

pub(super) fn execute(
    connection: &Connection,
    suite: &str,
    request: &Request,
    context: &Context,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<Value, String> {
    live(cancelled, deadline)?;
    let mut request = request.clone();
    // `day` names one local date of the main chat (ZP-2026-0225): the main chat
    // is one session, so the day narrows its messages like a one-day range.
    if let Some(day) = request.day {
        request.from = Some(day);
        request.to = Some(day);
    }
    if matches!(request.target, Target::Sessions) && request.from.is_none() {
        request.from = Some(context.today);
        request.to = Some(request.to.unwrap_or(context.today));
    }
    let session = match &request.target {
        Target::Sessions => None,
        Target::Session(session) | Target::Message(session, _) => Some(session.as_str()),
    };
    let current_revision = match revision(connection, suite, session, &request, cancelled, deadline)
    {
        Err(code) if code == "history-not-found" && request.revision.is_some() => {
            return Err("history-expired".into());
        }
        result => result?,
    };
    if request
        .revision
        .as_ref()
        .is_some_and(|expected| expected != &current_revision)
    {
        return Err("history-expired".into());
    }
    if request.search.is_some() {
        return search(
            connection,
            suite,
            &request,
            context,
            &current_revision,
            cancelled,
            deadline,
        );
    }
    match &request.target {
        Target::Sessions => list(
            connection,
            suite,
            &request,
            context,
            &current_revision,
            cancelled,
            deadline,
        ),
        Target::Session(session) => read_session(
            connection,
            suite,
            session,
            &request,
            context,
            &current_revision,
            cancelled,
            deadline,
        ),
        Target::Message(session, message) => read_message(
            connection,
            suite,
            session,
            message,
            &request,
            context,
            &current_revision,
            cancelled,
            deadline,
        ),
    }
}

fn julian_time(julian: f64, context: &Context) -> String {
    DateTime::<Utc>::from_timestamp_millis(((julian - 2_440_587.5) * 86_400_000.0).round() as i64)
        .map(|time| context.local_time(&time.to_rfc3339()))
        .unwrap_or_else(|| "unknown".into())
}

fn list(
    connection: &Connection,
    suite: &str,
    request: &Request,
    context: &Context,
    current_revision: &str,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<Value, String> {
    let range = request
        .from
        .map(|_| context.range(request.from, request.to))
        .transpose()?;
    let (start, end) = range
        .as_ref()
        .map_or((None, None), |(start, end)| (Some(start), Some(end)));
    let offset = request
        .page
        .checked_add(request.offset - 1)
        .ok_or("history-page-out-of-range")?;
    let mut statement = connection.prepare(
        "SELECT s.id, substr(s.title, 1, 80), s.created_at, s.updated_at, COUNT(m.id),
            coalesce(
              min(CASE WHEN m.role = 'user' AND m.origin_session_id IS NULL
                    AND (?2 IS NULL OR (julianday(m.created_at) >= julianday(?2) AND julianday(m.created_at) < julianday(?3)))
                  THEN julianday(m.created_at) END),
              min(CASE WHEN m.origin_session_id IS NULL
                    AND (?2 IS NULL OR (julianday(m.created_at) >= julianday(?2) AND julianday(m.created_at) < julianday(?3)))
                  THEN julianday(m.created_at) END)) first_time,
            s.forked_from_session_id, s.forked_from_message_id,
            min(CASE WHEN m.role = 'user' AND m.origin_session_id IS NULL
                    AND (?2 IS NULL OR (julianday(m.created_at) >= julianday(?2) AND julianday(m.created_at) < julianday(?3)))
                THEN julianday(m.created_at) END) first_user_time, s.companion_day
         FROM chat_sessions s JOIN chat_messages m ON m.session_id = s.id
         WHERE s.suite_id = ?1 AND s.archived_at IS NULL AND s.linear_history = 1
           AND (?6 IS NULL OR (s.companion_day IS NOT NULL) = ?6)
           AND m.include_in_ai_history = 1 AND (m.status IS NULL OR m.status = 'completed') AND m.sequence >= 0
           AND m.sequence <= (SELECT tail.sequence FROM chat_messages tail WHERE tail.session_id = s.id AND tail.id = s.current_message_id)
         GROUP BY s.id HAVING first_time IS NOT NULL
         ORDER BY first_user_time IS NULL, first_time, s.id LIMIT ?4 OFFSET ?5",
    ).map_err(database_error)?;
    let mut rows = statement
        .query(params![
            suite,
            start,
            end,
            (request.limit + 1) as i64,
            offset as i64,
            request.kind.map(|k| k == "companion"),
        ])
        .map_err(database_error)?;
    let path = request.path(current_revision, request.page, 0);
    let mut entries = Vec::new();
    let mut has_more = false;
    while let Some(row) = rows.next().map_err(database_error)? {
        live(cancelled, deadline)?;
        if entries.len() >= request.limit {
            has_more = true;
            break;
        }
        let session: String = row.get(0).map_err(database_error)?;
        let session_revision = revision(
            connection,
            suite,
            Some(&session),
            request,
            cancelled,
            deadline,
        )?;
        let mut locator = request.clone();
        locator.target = Target::Session(session.clone());
        locator.limit = 6;
        let mut entry = json!({
            "sessionId": session,
            "title": row.get::<_, String>(1).map_err(database_error)?,
            "createdAt": context.local_time(&row.get::<_, String>(2).map_err(database_error)?),
            "firstMessageAt": julian_time(row.get(5).map_err(database_error)?, context),
            "hasUserMessageInRange": row.get::<_, Option<f64>>(8).map_err(database_error)?.is_some(),
            "messageCount": row.get::<_, i64>(4).map_err(database_error)?,
            "path": locator.path(&session_revision, 0, 0),
        });
        set_source(
            &mut entry,
            row.get::<_, Option<String>>(9)
                .map_err(database_error)?
                .is_some(),
        );
        if let Some(origin) = row.get::<_, Option<String>>(6).map_err(database_error)? {
            entry["forkedFrom"] = json!({"sessionId": origin, "messageId": row.get::<_, Option<String>>(7).map_err(database_error)?});
        }
        let mut candidate = entries.clone();
        candidate.push(entry.clone());
        candidate.push(continuation(request.path(
            current_revision,
            offset + candidate.len(),
            0,
        )));
        if !fits(&envelope(&path, "entries", candidate, true)) {
            has_more = true;
            break;
        }
        entries.push(entry);
    }
    if entries.is_empty() && offset > 0 && !has_more {
        return Err("history-page-out-of-range".into());
    }
    if entries.is_empty() && has_more {
        return Err("history-result-limit".into());
    }
    if has_more {
        entries.push(continuation(request.path(
            current_revision,
            offset + entries.len(),
            0,
        )));
    }
    Ok(envelope(&path, "entries", entries, has_more))
}

#[derive(Debug)]
struct Message {
    id: String,
    session: String,
    role: String,
    time: String,
    text: String,
    chars: usize,
    origin_session: Option<String>,
    origin_message: Option<String>,
    companion_day: Option<String>,
}

fn message_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Message> {
    Ok(Message {
        id: row.get(0)?,
        session: row.get(1)?,
        role: row.get(2)?,
        time: row.get(3)?,
        text: row.get(4)?,
        chars: row.get::<_, i64>(5)?.max(0) as usize,
        origin_session: row.get(6)?,
        origin_message: row.get(7)?,
        companion_day: row.get(8)?,
    })
}

/// A non-null `companion_day` marks the suite's main chat. The day itself is
/// when that main chat was first opened, not a date to locate messages by, so
/// results carry the kind alone; message times place them on a day.
fn set_source(value: &mut Value, main_chat: bool) {
    value["kind"] = json!(if main_chat { "companion" } else { "work" });
}

fn metadata(message: &Message, context: &Context) -> Value {
    let mut result = json!({ "messageId": message.id, "sessionId": message.session,
        "role": message.role, "createdAt": context.local_time(&message.time) });
    set_source(&mut result, message.companion_day.is_some());
    if let Some(origin) = &message.origin_session {
        result["origin"] = json!({ "sessionId": origin, "messageId": message.origin_message });
    }
    result
}

fn escaped(text: &str) -> String {
    text.chars()
        .flat_map(|ch| match ch {
            '\n' => "\\n".chars().collect::<Vec<_>>(),
            '\r' => "\\r".chars().collect(),
            '\t' => "\\t".chars().collect(),
            ch if ch.is_control() => "?".chars().collect(),
            ch => vec![ch],
        })
        .collect()
}

fn read_envelope(
    path: &str,
    hash: &str,
    content: &str,
    total: usize,
    next: Option<usize>,
) -> Value {
    json!({ "ok": true, "code": "history-fragment", "path": path, "hash": hash,
        "content": content, "bytes": content.len(), "totalLines": total,
        "nextOffset": next, "truncated": next.is_some() })
}

fn read_session(
    connection: &Connection,
    suite: &str,
    session: &str,
    request: &Request,
    context: &Context,
    current_revision: &str,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<Value, String> {
    let range = request
        .from
        .map(|_| context.range(request.from, request.to))
        .transpose()?;
    let (start, end) = range
        .as_ref()
        .map_or((None, None), |(start, end)| (Some(start), Some(end)));
    let count: i64 = connection.query_row(
        "SELECT COUNT(*) FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE s.id = ?2 AND s.suite_id = ?1 AND s.archived_at IS NULL AND s.linear_history = 1
           AND m.include_in_ai_history = 1 AND (m.status IS NULL OR m.status = 'completed') AND m.sequence >= 0
           AND m.sequence <= (SELECT sequence FROM chat_messages WHERE id = s.current_message_id AND session_id = s.id)
           AND (?3 IS NULL OR (m.origin_session_id IS NULL AND julianday(m.created_at) >= julianday(?3) AND julianday(m.created_at) < julianday(?4)))",
        params![suite, session, start, end], |row| row.get(0),
    ).map_err(database_error)?;
    let total = count.max(0) as usize;
    if request.page > total {
        return Err("history-page-out-of-range".into());
    }
    let offset = request
        .page
        .checked_add(request.offset - 1)
        .ok_or("history-page-out-of-range")?;
    if offset > total || offset == total && total != 0 {
        return Err("history-page-out-of-range".into());
    }
    let mut statement = connection.prepare(
        "SELECT m.id, m.session_id, m.role, m.created_at, substr(m.content, 1, 240), length(m.content), m.origin_session_id, m.origin_message_id, s.companion_day
         FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE s.id = ?2 AND s.suite_id = ?1 AND s.archived_at IS NULL AND s.linear_history = 1
           AND m.include_in_ai_history = 1 AND (m.status IS NULL OR m.status = 'completed') AND m.sequence >= 0
           AND m.sequence <= (SELECT sequence FROM chat_messages WHERE id = s.current_message_id AND session_id = s.id)
           AND (?3 IS NULL OR (m.origin_session_id IS NULL AND julianday(m.created_at) >= julianday(?3) AND julianday(m.created_at) < julianday(?4)))
         ORDER BY m.sequence, m.id LIMIT ?5 OFFSET ?6",
    ).map_err(database_error)?;
    let rows = statement
        .query_map(
            params![
                suite,
                session,
                start,
                end,
                request.limit.min(6) as i64,
                offset as i64
            ],
            message_row,
        )
        .map_err(database_error)?;
    let path = request.path(current_revision, request.page, 0);
    let mut lines = Vec::new();
    for row in rows {
        live(cancelled, deadline)?;
        let message = row.map_err(database_error)?;
        if !valid_id(&message.id) {
            return Err("history-invalid-record".into());
        }
        let mut line = metadata(&message, context);
        line["path"] = Value::String(request.message_path(session, &message.id, current_revision));
        line["excerpt"] = Value::String(escaped(&message.text));
        line["excerptTruncated"] = Value::Bool(message.chars > 240);
        let mut candidate = lines.clone();
        candidate.push(line.to_string());
        let next = (offset + candidate.len() < total).then_some(request.offset + candidate.len());
        if !fits(&read_envelope(
            &path,
            current_revision,
            &candidate.join("\n"),
            total,
            next,
        )) {
            break;
        }
        lines = candidate;
    }
    if lines.is_empty() && total > 0 {
        return Err("history-result-limit".into());
    }
    let next = (offset + lines.len() < total).then_some(request.offset + lines.len());
    Ok(read_envelope(
        &path,
        current_revision,
        &lines.join("\n"),
        total,
        next,
    ))
}

fn read_message(
    connection: &Connection,
    suite: &str,
    session: &str,
    message: &str,
    request: &Request,
    context: &Context,
    current_revision: &str,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<Value, String> {
    let range = request
        .from
        .map(|_| context.range(request.from, request.to))
        .transpose()?;
    let (start, end) = range
        .as_ref()
        .map_or((None, None), |(start, end)| (Some(start), Some(end)));
    let message = connection.query_row(
        "SELECT m.id, m.session_id, m.role, m.created_at, '', length(m.content), m.origin_session_id, m.origin_message_id, s.companion_day
         FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE s.suite_id = ?1 AND s.id = ?2 AND m.id = ?3 AND s.archived_at IS NULL AND s.linear_history = 1
           AND m.include_in_ai_history = 1 AND (m.status IS NULL OR m.status = 'completed') AND m.sequence >= 0
           AND m.sequence <= (SELECT sequence FROM chat_messages WHERE id = s.current_message_id AND session_id = s.id)
           AND (?4 IS NULL OR (m.origin_session_id IS NULL AND julianday(m.created_at) >= julianday(?4) AND julianday(m.created_at) < julianday(?5)))",
        params![suite, session, message, start, end], message_row,
    ).optional().map_err(database_error)?.ok_or("history-not-found")?;
    let total = 1 + message.chars.div_ceil(MESSAGE_CHUNK_CHARS);
    if request.offset > total {
        return Err("history-page-out-of-range".into());
    }
    let path = request.message_path(session, &message.id, current_revision);
    let mut lines = Vec::new();
    let mut line_number = request.offset;
    while line_number <= total && lines.len() < request.limit.min(12) {
        live(cancelled, deadline)?;
        let line = if line_number == 1 {
            metadata(&message, context).to_string()
        } else {
            let text: String = connection.query_row(
                "SELECT substr(content, ?3, ?4) FROM chat_messages WHERE session_id = ?1 AND id = ?2 AND include_in_ai_history = 1 AND (status IS NULL OR status = 'completed')",
                params![session, message.id, ((line_number - 2) * MESSAGE_CHUNK_CHARS + 1) as i64, MESSAGE_CHUNK_CHARS as i64],
                |row| row.get(0),
            ).map_err(database_error)?;
            escaped(&text)
        };
        let mut candidate = lines.clone();
        candidate.push(line);
        let next = (line_number < total).then_some(line_number + 1);
        if !fits(&read_envelope(
            &path,
            current_revision,
            &candidate.join("\n"),
            total,
            next,
        )) {
            break;
        }
        lines = candidate;
        line_number += 1;
    }
    if lines.is_empty() {
        return Err("history-result-limit".into());
    }
    let next = (line_number <= total).then_some(line_number);
    Ok(read_envelope(
        &path,
        current_revision,
        &lines.join("\n"),
        total,
        next,
    ))
}

fn search(
    connection: &Connection,
    suite: &str,
    request: &Request,
    context: &Context,
    current_revision: &str,
    cancelled: &impl Fn() -> bool,
    deadline: Instant,
) -> Result<Value, String> {
    let search = request
        .search
        .as_ref()
        .ok_or("history-unsupported-operation")?;
    let selected_session = match &request.target {
        Target::Session(session) => Some(session.as_str()),
        _ => None,
    };
    let range = if request.from.is_some() {
        Some(context.range(request.from, request.to)?)
    } else {
        None
    };
    let (start, end) = range
        .as_ref()
        .map_or((None, None), |(start, end)| (Some(start), Some(end)));
    let mut statement = connection.prepare(
        "SELECT m.id, m.session_id, m.role, m.created_at, '', length(m.content), m.origin_session_id, m.origin_message_id, s.companion_day
         FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE s.suite_id = ?1 AND s.archived_at IS NULL AND s.linear_history = 1
           AND (?2 IS NULL OR s.id = ?2) AND m.include_in_ai_history = 1 AND (m.status IS NULL OR m.status = 'completed') AND m.sequence >= 0
           AND m.sequence <= (SELECT sequence FROM chat_messages WHERE id = s.current_message_id AND session_id = s.id)
           AND (?3 IS NULL OR (julianday(m.created_at) >= julianday(?3) AND julianday(m.created_at) < julianday(?4)))
           AND (?3 IS NULL OR m.origin_session_id IS NULL)
           AND (?2 IS NOT NULL OR m.origin_session_id IS NULL)
           AND (?7 IS NULL OR (s.companion_day IS NOT NULL) = ?7)
         ORDER BY julianday(m.created_at), s.id, m.sequence, m.id LIMIT ?5 OFFSET ?6",
    ).map_err(database_error)?;
    let mut rows = statement
        .query(params![
            suite,
            selected_session,
            start,
            end,
            (MAX_SCAN_MESSAGES + 1) as i64,
            request.page as i64,
            request.kind.map(|k| k == "companion"),
        ])
        .map_err(database_error)?;
    let path = request.path(current_revision, request.page, request.chunk);
    let mut matches = Vec::new();
    let mut scanned = 0;
    let mut scanned_chars = 0;
    let mut next_page = request.page;
    let mut next_chunk = request.chunk;
    let mut has_more = false;
    while let Some(row) = rows.next().map_err(database_error)? {
        live(cancelled, deadline)?;
        if scanned == MAX_SCAN_MESSAGES {
            has_more = true;
            break;
        }
        let message = message_row(row).map_err(database_error)?;
        if !valid_id(&message.id) {
            return Err("history-invalid-record".into());
        }
        let mut chunk = if scanned == 0 { request.chunk } else { 0 };
        if chunk > message.chars {
            return Err("history-page-out-of-range".into());
        }
        loop {
            live(cancelled, deadline)?;
            let window_size = SEARCH_WINDOW_CHARS.min(message.chars.saturating_sub(chunk));
            if window_size > MAX_SCAN_CHARS.saturating_sub(scanned_chars) {
                has_more = true;
                next_page = request.page + scanned;
                next_chunk = chunk;
                break;
            }
            let text: String = connection.query_row(
                "SELECT substr(content, ?3, ?4) FROM chat_messages WHERE session_id = ?1 AND id = ?2 AND include_in_ai_history = 1 AND (status IS NULL OR status = 'completed')",
                params![message.session, message.id, (chunk + 1) as i64, SEARCH_WINDOW_CHARS as i64], |row| row.get(0),
            ).map_err(database_error)?;
            let window_chars = text.chars().count();
            scanned_chars += window_chars;
            if let Some(found) = search.expression.find(&text) {
                let position = text[..found.start()].chars().count();
                let excerpt_start = position.saturating_sub(60);
                let excerpt: String = text.chars().skip(excerpt_start).take(300).collect();
                let session_revision = if selected_session.is_some() {
                    current_revision.to_string()
                } else {
                    revision(
                        connection,
                        suite,
                        Some(&message.session),
                        request,
                        cancelled,
                        deadline,
                    )?
                };
                let mut entry = metadata(&message, context);
                entry["path"] = Value::String(request.message_path(
                    &message.session,
                    &message.id,
                    &session_revision,
                ));
                entry["line"] = json!(2 + (chunk + position) / MESSAGE_CHUNK_CHARS);
                entry["content"] = Value::String(excerpt);
                let mut candidate = matches.clone();
                candidate.push(entry.clone());
                candidate.push(continuation(request.path(
                    current_revision,
                    request.page + scanned + 1,
                    0,
                )));
                if !fits(&envelope(&path, "matches", candidate, true)) {
                    has_more = true;
                    next_page = request.page + scanned;
                    next_chunk = chunk;
                    break;
                }
                matches.push(entry);
                chunk = message.chars;
            } else {
                chunk = if window_chars < SEARCH_WINDOW_CHARS {
                    message.chars
                } else {
                    (chunk + SEARCH_WINDOW_CHARS - SEARCH_OVERLAP_CHARS).min(message.chars)
                };
            }
            if chunk >= message.chars {
                break;
            }
            if scanned_chars >= MAX_SCAN_CHARS {
                has_more = true;
                next_page = request.page + scanned;
                next_chunk = chunk;
                break;
            }
        }
        if has_more {
            break;
        }
        scanned += 1;
        next_page = request.page + scanned;
        next_chunk = 0;
        if matches.len() >= request.limit || scanned_chars >= MAX_SCAN_CHARS {
            has_more = rows.next().map_err(database_error)?.is_some();
            break;
        }
    }
    if scanned == 0 && matches.is_empty() && !has_more && request.page > 0 {
        return Err("history-page-out-of-range".into());
    }
    if has_more {
        matches.push(continuation(request.path(
            current_revision,
            next_page,
            next_chunk,
        )));
    }
    Ok(envelope(&path, "matches", matches, has_more))
}
