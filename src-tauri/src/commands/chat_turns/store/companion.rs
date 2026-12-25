//! A suite owns one companion model and at most one conversation per local day.
//! The unbound ID lives only in this host, so browsing cannot create a session.
use super::*;
use crate::commands::chat_turns::{CompanionSubmission, CompanionTarget};

pub(super) const SCHEMA: &str = "
CREATE UNIQUE INDEX IF NOT EXISTS one_companion_session_per_day
    ON turn_sessions(suite_id, companion_day) WHERE companion_day IS NOT NULL;
CREATE TABLE IF NOT EXISTS companion_models (
    suite_id TEXT PRIMARY KEY NOT NULL,
    configuration_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK(version > 0)
);
";

fn model(
    connection: &Connection,
    suite: &str,
) -> Result<(Option<ChatModelSelection>, i64), String> {
    Ok(connection
        .query_row(
            "SELECT configuration_id, model_id, version FROM companion_models WHERE suite_id = ?1",
            [suite],
            |row| {
                Ok((
                    Some(ChatModelSelection {
                        configuration_id: row.get(0)?,
                        model_id: row.get(1)?,
                    }),
                    row.get(2)?,
                ))
            },
        )
        .optional()
        .map_err(database_error)?
        .unwrap_or((None, 0)))
}

fn save_model(
    connection: &Connection,
    suite: &str,
    selection: &ChatModelSelection,
    expected: i64,
) -> Result<(), String> {
    crate::commands::ai::credentials::validate_ai_credential_ref(&format!(
        "ai-connection:{}",
        selection.configuration_id
    ))?;
    if selection.model_id.trim().is_empty()
        || selection.model_id.encode_utf16().count() > 256
        || selection.model_id.chars().any(char::is_control)
    {
        return Err("invalid-companion-model".into());
    }
    let changed = if expected == 0 {
        connection.execute(
            "INSERT INTO companion_models(suite_id, configuration_id, model_id, version)
             VALUES (?1, ?2, ?3, 1) ON CONFLICT(suite_id) DO NOTHING",
            params![suite, selection.configuration_id, selection.model_id],
        )
    } else {
        connection.execute(
            "UPDATE companion_models SET configuration_id = ?2, model_id = ?3, version = version + 1
             WHERE suite_id = ?1 AND version = ?4",
            params![suite, selection.configuration_id, selection.model_id, expected],
        )
    }
    .map_err(database_error)?;
    if changed != 1 {
        return Err("hosted-model-selection-changed".into());
    }
    Ok(())
}

fn binding(connection: &Connection, suite: &str, day: &str) -> Result<Option<String>, String> {
    connection.query_row(
        "SELECT conversation_id, deleting FROM turn_sessions WHERE suite_id = ?1 AND companion_day = ?2",
        params![suite, day],
        |row| Ok((row.get::<_,String>(0)?, row.get::<_,bool>(1)?)),
    ).optional().map_err(database_error)?.map(|(id, deleting)| {
        if deleting { Err("hosted-delete-pending".into()) } else { Ok(id) }
    }).transpose()
}

fn active(connection: &Connection, suite: &str) -> Result<Option<TurnTarget>, String> {
    connection
        .query_row(
            "SELECT s.conversation_id, a.attempt_id FROM turn_attempts a
         JOIN turn_sessions s ON s.conversation_id = a.conversation_id
         WHERE s.suite_id = ?1 AND s.companion_day IS NOT NULL AND a.active = 1",
            [suite],
            |row| {
                Ok(TurnTarget {
                    suite_id: suite.to_owned(),
                    conversation_id: row.get(0)?,
                    attempt_id: row.get(1)?,
                })
            },
        )
        .optional()
        .map_err(database_error)
}

impl TurnStore {
    pub(in crate::commands::chat_turns) fn companion_target(
        &mut self,
        suite: &str,
    ) -> Result<CompanionTarget, String> {
        let day = self.today();
        let current = binding(&self.connection, suite, &day)?;
        let exists = current.is_some();
        let conversation_id = if let Some(id) = current {
            id
        } else if let Some((_, id)) = self.candidates.get(suite).filter(|(date, _)| date == &day) {
            id.clone()
        } else {
            let id = format!("companion-{}", self.fork_identity()?);
            self.candidates
                .insert(suite.to_owned(), (day.clone(), id.clone()));
            id
        };
        let (model_selection, model_version) = model(&self.connection, suite)?;
        Ok(CompanionTarget {
            suite_id: suite.to_owned(),
            companion_day: day,
            conversation_id,
            exists,
            model_selection,
            model_version,
            active_target: active(&self.connection, suite)?,
        })
    }

    pub(in crate::commands::chat_turns) fn set_companion_model(
        &mut self,
        suite: &str,
        selection: &ChatModelSelection,
        expected: i64,
    ) -> Result<CompanionTarget, String> {
        save_model(&self.connection, suite, selection, expected)?;
        self.companion_target(suite)
    }
}

/// Called under both the host lock and the admission transaction. Any refused
/// attempt also rolls back its proposed model and day.
pub(super) fn admit(
    connection: &Connection,
    input: &TurnSubmission,
    companion: &CompanionSubmission,
    candidate: Option<&(String, String)>,
    today: &str,
    bound: bool,
) -> Result<Option<TurnSnapshot>, String> {
    if companion.day != today {
        return Err("companion-day-changed".into());
    }
    let suite = &input.suite_id;
    let matches = match binding(connection, suite, today)? {
        Some(id) => id == input.conversation_id,
        None => {
            !bound
                && candidate.is_some_and(|(day, id)| day == today && id == &input.conversation_id)
        }
    };
    if !matches {
        return Err("companion-target-changed".into());
    }
    if let Some(target) = active(connection, suite)? {
        return get_snapshot(connection, &target);
    }
    let (selection, version) = model(connection, suite)?;
    if version != companion.model_version
        || selection
            .as_ref()
            .is_some_and(|saved| saved != &companion.model_selection)
    {
        return Err("hosted-model-selection-changed".into());
    }
    if selection.is_none() {
        save_model(connection, suite, &companion.model_selection, 0)?;
    }
    Ok(None)
}
