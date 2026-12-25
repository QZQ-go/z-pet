//! A suite owns one companion model and one main chat (ZP-2026-0225).
//! `companion_day` is no longer a shard key: a non-null value only marks the
//! suite's main chat and records the local day it was first opened. The main
//! chat continues across days in one Pi session. The unbound ID lives only in
//! this host, so browsing cannot create a session.
use super::*;
use crate::commands::chat_turns::{CompanionSubmission, CompanionTarget};

pub(super) const SCHEMA: &str = "
DROP INDEX IF EXISTS one_companion_session_per_day;
CREATE UNIQUE INDEX IF NOT EXISTS one_companion_session_per_suite
    ON turn_sessions(suite_id) WHERE companion_day IS NOT NULL;
CREATE TABLE IF NOT EXISTS companion_models (
    suite_id TEXT PRIMARY KEY NOT NULL,
    configuration_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK(version > 0)
);
";

/// Stores written before ZP-2026-0225 kept one companion conversation per local
/// day. The newest day continues as the suite's main chat; earlier days keep
/// their records as ordinary conversations. Runs before the per-suite unique
/// index is created, so a suite with several days cannot fail the open.
pub(super) fn migrate_to_main_chat(transaction: &Connection) -> Result<(), String> {
    let demoted: Vec<String> = {
        let mut statement = transaction
            .prepare(
                "SELECT s.conversation_id FROM turn_sessions s
                 WHERE s.companion_day IS NOT NULL AND s.conversation_id != (
                     SELECT keep.conversation_id FROM turn_sessions keep
                     WHERE keep.suite_id = s.suite_id AND keep.companion_day IS NOT NULL
                     ORDER BY keep.companion_day DESC, keep.rowid DESC LIMIT 1)",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)?
    };
    for id in &demoted {
        transaction
            .execute(
                "UPDATE turn_attempts SET companion_json = NULL WHERE conversation_id = ?1",
                [id],
            )
            .map_err(database_error)?;
        transaction
            .execute(
                "UPDATE turn_sessions SET companion_day = NULL WHERE conversation_id = ?1",
                [id],
            )
            .map_err(database_error)?;
    }
    Ok(())
}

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

/// The suite's main chat and the local day it was first opened.
fn binding(connection: &Connection, suite: &str) -> Result<Option<(String, String)>, String> {
    connection.query_row(
        "SELECT conversation_id, companion_day, deleting FROM turn_sessions
         WHERE suite_id = ?1 AND companion_day IS NOT NULL",
        params![suite],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, bool>(2)?)),
    ).optional().map_err(database_error)?.map(|(id, day, deleting)| {
        if deleting { Err("hosted-delete-pending".into()) } else { Ok((id, day)) }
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
        let ((conversation_id, companion_day), exists) = match binding(&self.connection, suite)? {
            Some(bound) => (bound, true),
            None => {
                let id = match self.candidates.get(suite) {
                    Some(id) => id.clone(),
                    None => {
                        let id = format!("companion-{}", self.fork_identity()?);
                        self.candidates.insert(suite.to_owned(), id.clone());
                        id
                    }
                };
                // The day an unbound main chat would be stamped with today.
                ((id, self.today()), false)
            }
        };
        let (model_selection, model_version) = model(&self.connection, suite)?;
        Ok(CompanionTarget {
            suite_id: suite.to_owned(),
            companion_day,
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
/// attempt also rolls back its proposed model. The main chat is bound by suite:
/// the first accepted message creates it, and later days keep the same binding.
pub(super) fn admit(
    connection: &Connection,
    input: &TurnSubmission,
    companion: &CompanionSubmission,
    candidate: Option<&str>,
    bound: bool,
) -> Result<Option<TurnSnapshot>, String> {
    let suite = &input.suite_id;
    let matches = match binding(connection, suite)? {
        Some((id, _)) => id == input.conversation_id,
        None => !bound && candidate == Some(input.conversation_id.as_str()),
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
