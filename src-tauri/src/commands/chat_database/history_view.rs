//! Bounded logical history views. This module never initializes or mutates the chat database.

use std::{
    path::Path,
    time::{Duration, Instant},
};

use chrono::{DateTime, FixedOffset, Local, NaiveDate, TimeZone, Utc};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};

mod paths;
mod queries;
pub(crate) use paths::Request;

pub(crate) const PREFIX: &str = "zpet-history:/";
pub(crate) const MAX_RESULT_CHARS: usize = 3_000;
pub(crate) const MAX_RESULT_BYTES: usize = 16 * 1024;
pub(crate) const MAX_TASK_QUERIES: usize = 8;
pub(crate) const MAX_TASK_CHARS: usize = 12_000;
const QUERY_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, Debug)]
pub(crate) struct Context {
    today: NaiveDate,
    offset: FixedOffset,
    host_local: bool,
}

impl Context {
    pub(crate) fn capture() -> Self {
        let now = Local::now();
        Self {
            today: now.date_naive(),
            offset: *now.offset(),
            host_local: true,
        }
    }

    #[cfg(test)]
    pub(crate) fn at(now: DateTime<FixedOffset>) -> Self {
        Self {
            today: now.date_naive(),
            offset: *now.offset(),
            host_local: false,
        }
    }

    fn midnight(&self, date: NaiveDate) -> Result<DateTime<Utc>, String> {
        let midnight = date.and_hms_opt(0, 0, 0).ok_or("history-invalid-path")?;
        if !self.host_local {
            return self
                .offset
                .from_local_datetime(&midnight)
                .single()
                .map(|time| time.with_timezone(&Utc))
                .ok_or_else(|| "history-invalid-path".into());
        }
        // Local resolves the historical timezone rules, including DST. Some zones skip midnight.
        for minute in 0..=360 {
            let local = midnight + chrono::Duration::minutes(minute);
            if let Some(time) = Local.from_local_datetime(&local).earliest() {
                return Ok(time.with_timezone(&Utc));
            }
        }
        Err("history-invalid-path".into())
    }

    fn range(
        &self,
        from: Option<NaiveDate>,
        to: Option<NaiveDate>,
    ) -> Result<(String, String), String> {
        let from = from.unwrap_or(self.today);
        let to = to.unwrap_or(from);
        if from > to {
            return Err("history-invalid-path".into());
        }
        let after = to.succ_opt().ok_or("history-invalid-path")?;
        Ok((
            self.midnight(from)?.to_rfc3339(),
            self.midnight(after)?.to_rfc3339(),
        ))
    }

    fn local_time(&self, text: &str) -> String {
        match DateTime::parse_from_rfc3339(text) {
            Ok(time) if self.host_local => time.with_timezone(&Local).to_rfc3339(),
            Ok(time) => time.with_timezone(&self.offset).to_rfc3339(),
            Err(_) => text.chars().take(64).collect(),
        }
    }
}

pub(crate) fn visible_chars(value: &Value) -> usize {
    // Count the serialized envelope too: paths and metadata cannot bypass the text budget.
    serde_json::to_string(value).map_or(MAX_RESULT_CHARS + 1, |text| text.chars().count())
}

fn fits(value: &Value) -> bool {
    visible_chars(value) <= MAX_RESULT_CHARS
        && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_RESULT_BYTES)
}

fn failure(code: &str) -> Value {
    json!({ "ok": false, "code": code })
}

fn secure_database_path(path: &Path) -> Result<(), String> {
    for ancestor in path.ancestors() {
        let metadata = std::fs::symlink_metadata(ancestor).map_err(|_| "history-unavailable")?;
        if metadata.file_type().is_symlink() {
            return Err("history-unavailable".into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if metadata.file_attributes() & 0x400 != 0 {
                return Err("history-unavailable".into());
            }
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if std::fs::metadata(path)
            .map_err(|_| "history-unavailable")?
            .nlink()
            != 1
        {
            return Err("history-unavailable".into());
        }
    }
    Ok(())
}

#[cfg(test)]
pub(crate) fn initialize_test_database(path: &Path) -> Result<(), String> {
    super::connection::initialize_chat_database_at_path(path).map(|_| ())
}

pub(crate) fn execute(
    database_path: &Path,
    suite_id: &str,
    request: &Request,
    context: &Context,
    cancelled: &impl Fn() -> bool,
) -> Value {
    if cancelled() {
        return failure("cancelled");
    }
    if suite_id.trim().is_empty() {
        return failure("history-suite-unavailable");
    }
    if !database_path.is_file() {
        return failure("history-unavailable");
    }
    let result = (|| {
        secure_database_path(database_path)?;
        let connection =
            Connection::open_with_flags(database_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(|_| "history-unavailable".to_string())?;
        connection
            .busy_timeout(Duration::from_millis(100))
            .map_err(|_| "history-unavailable".to_string())?;
        let deadline = Instant::now() + QUERY_TIMEOUT;
        connection
            .progress_handler(1_000, Some(move || Instant::now() >= deadline))
            .map_err(|_| "history-unavailable".to_string())?;
        let transaction = connection
            .unchecked_transaction()
            .map_err(|_| "history-unavailable".to_string())?;
        if super::schema::read_chat_database_schema_version(&transaction).ok()
            != Some(super::schema::CHAT_DATABASE_SCHEMA_VERSION)
        {
            return Err("history-schema-unavailable".into());
        }
        let value = queries::execute(
            &transaction,
            suite_id,
            request,
            context,
            cancelled,
            deadline,
        )?;
        if !fits(&value) {
            return Err("history-result-limit".into());
        }
        Ok(value)
    })();
    if cancelled() {
        return failure("cancelled");
    }
    result.unwrap_or_else(|code: String| failure(&code))
}

#[cfg(test)]
mod tests;
