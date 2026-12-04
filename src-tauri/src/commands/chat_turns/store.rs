use std::{fs, path::Path, time::Duration};

use rusqlite::{params, Connection, OptionalExtension, Row, TransactionBehavior};

use super::{TurnAdmission, TurnSnapshot, TurnState, TurnSubmission, TurnTarget};

const MAX_USER_MESSAGE_BYTES: usize = 64 * 1024;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS turn_sessions (
    conversation_id TEXT PRIMARY KEY NOT NULL,
    suite_id TEXT NOT NULL,
    pi_session_id TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS turn_user_messages (
    conversation_id TEXT NOT NULL REFERENCES turn_sessions(conversation_id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (conversation_id, message_id)
);
CREATE TABLE IF NOT EXISTS turn_attempts (
    sequence INTEGER PRIMARY KEY,
    attempt_id TEXT UNIQUE NOT NULL,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    retry_attempt_id TEXT REFERENCES turn_attempts(attempt_id),
    task_id TEXT UNIQUE,
    state TEXT NOT NULL CHECK (state IN (
        'accepted', 'running', 'awaiting-approval', 'stopping', 'stop-failed',
        'succeeded', 'cancelled', 'failed', 'interrupted'
    )),
    active INTEGER GENERATED ALWAYS AS (state IN (
        'accepted', 'running', 'awaiting-approval', 'stopping', 'stop-failed'
    )) STORED,
    detail TEXT,
    UNIQUE (conversation_id, submission_id),
    FOREIGN KEY (conversation_id, message_id)
        REFERENCES turn_user_messages(conversation_id, message_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_attempt_per_conversation
    ON turn_attempts(conversation_id) WHERE active = 1;
";

const SNAPSHOTS: &str = "
SELECT s.suite_id, s.conversation_id, a.attempt_id, s.pi_session_id,
       a.submission_id, m.message_id, m.body, a.state, a.detail, a.retry_attempt_id, a.task_id
FROM turn_attempts a
JOIN turn_sessions s ON s.conversation_id = a.conversation_id
JOIN turn_user_messages m ON m.conversation_id = a.conversation_id AND m.message_id = a.message_id
";

pub(super) struct TurnStore {
    connection: Connection,
}

impl TurnStore {
    pub(super) fn open(path: &Path) -> Result<Self, String> {
        let parent = path.parent().ok_or("Missing chat turn store directory")?;
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        let mut connection = Connection::open(path).map_err(database_error)?;
        connection
            .busy_timeout(Duration::from_millis(250))
            .map_err(database_error)?;
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(database_error)?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(database_error)?;
        // Keep ownership of recovery and active work with one host, including
        // when different app identifiers are pointed at the same profile.
        connection
            .pragma_update(None, "locking_mode", "EXCLUSIVE")
            .map_err(database_error)?;
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Exclusive)
            .map_err(database_error)?;
        transaction.execute_batch(SCHEMA).map_err(database_error)?;
        transaction.commit().map_err(database_error)?;
        Ok(Self { connection })
    }

    pub(super) fn recover_interrupted(&mut self) -> Result<(), String> {
        self.connection
            .execute(
                "UPDATE turn_attempts SET state = 'interrupted', detail = 'host-exited'
                 WHERE active = 1",
                [],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub(super) fn admit(&mut self, input: &TurnSubmission) -> Result<TurnAdmission, String> {
        let message = input.message.as_deref();
        let retry = input.retry_attempt_id.as_deref();
        validate_payload(input)?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let binding = transaction
            .query_row(
                "SELECT suite_id FROM turn_sessions WHERE conversation_id = ?1",
                [&input.conversation_id],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(database_error)?;
        if binding
            .as_ref()
            .is_some_and(|suite| suite != &input.suite_id)
        {
            return Err("Chat conversation belongs to another suite".into());
        }

        if let Some(snapshot) = replay_submission(&transaction, input)? {
            return Ok(TurnAdmission::Replay(snapshot));
        }
        if !input.has_attachments && message.is_some_and(|body| body.trim().is_empty()) {
            return Err("Supply a user message or an attachment".into());
        }

        if let Some(snapshot) = transaction
            .query_row(
                &format!("{SNAPSHOTS} WHERE a.conversation_id = ?1 AND a.active = 1"),
                [&input.conversation_id],
                read_snapshot,
            )
            .optional()
            .map_err(database_error)?
        {
            return Ok(TurnAdmission::Busy(snapshot));
        }

        let message_id: String = if let Some(retry_id) = retry {
            let original = get_snapshot(
                &transaction,
                &TurnTarget {
                    suite_id: input.suite_id.clone(),
                    conversation_id: input.conversation_id.clone(),
                    attempt_id: retry_id.into(),
                },
            )?
            .ok_or("Chat retry target was not found")?;
            if !matches!(
                original.state,
                TurnState::Failed | TurnState::Cancelled | TurnState::Interrupted
            ) {
                return Err("This chat attempt cannot be retried".into());
            }
            if !input.has_attachments && original.message.trim().is_empty() {
                return Err("Supply a user message or an attachment".into());
            }
            original.message_id
        } else {
            if binding.is_none() {
                transaction
                    .execute(
                        "INSERT INTO turn_sessions (conversation_id, suite_id, pi_session_id)
                         VALUES (?1, ?2, 'session-' || lower(hex(randomblob(16))))",
                        params![input.conversation_id, input.suite_id],
                    )
                    .map_err(database_error)?;
            }
            transaction
                .query_row(
                    "INSERT INTO turn_user_messages (conversation_id, message_id, body)
                     VALUES (?1, 'user-' || lower(hex(randomblob(16))), ?2) RETURNING message_id",
                    params![input.conversation_id, message],
                    |row| row.get(0),
                )
                .map_err(database_error)?
        };

        let attempt_id = transaction
            .query_row(
                "INSERT INTO turn_attempts
                    (conversation_id, attempt_id, message_id, submission_id, retry_attempt_id, state)
                 VALUES (?1, 'turn-' || lower(hex(randomblob(16))), ?2, ?3, ?4, 'accepted')
                 RETURNING attempt_id",
                params![input.conversation_id, message_id, input.submission_id, retry],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let snapshot = get_snapshot(
            &transaction,
            &TurnTarget {
                suite_id: input.suite_id.clone(),
                conversation_id: input.conversation_id.clone(),
                attempt_id,
            },
        )?
        .ok_or("Chat turn was not saved")?;
        transaction.commit().map_err(database_error)?;
        Ok(TurnAdmission::Accepted(snapshot))
    }

    pub(super) fn replay(&self, input: &TurnSubmission) -> Result<Option<TurnSnapshot>, String> {
        validate_payload(input)?;
        replay_submission(&self.connection, input)
    }

    pub(super) fn get(&self, target: &TurnTarget) -> Result<Option<TurnSnapshot>, String> {
        get_snapshot(&self.connection, target)
    }

    pub(super) fn active(&self, suite_id: Option<&str>) -> Result<Vec<TurnSnapshot>, String> {
        let sql = format!(
            "{SNAPSHOTS} WHERE a.active = 1 AND (?1 IS NULL OR s.suite_id = ?1) ORDER BY a.sequence"
        );
        let mut statement = self.connection.prepare(&sql).map_err(database_error)?;
        let rows = statement
            .query_map([suite_id], read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn conversation(
        &self,
        suite_id: &str,
        conversation_id: &str,
    ) -> Result<Vec<TurnSnapshot>, String> {
        let mut statement = self
            .connection
            .prepare(&format!(
                "{SNAPSHOTS} WHERE s.suite_id = ?1 AND s.conversation_id = ?2 ORDER BY a.sequence"
            ))
            .map_err(database_error)?;
        let rows = statement
            .query_map(params![suite_id, conversation_id], read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn set_state(
        &mut self,
        target: &TurnTarget,
        expected: TurnState,
        state: TurnState,
        detail: Option<&str>,
    ) -> Result<bool, String> {
        let count = self
            .connection
            .execute(
                "UPDATE turn_attempts SET state = ?1, detail = ?2
             WHERE conversation_id = ?3 AND attempt_id = ?4 AND state = ?5 AND active = 1
               AND EXISTS (SELECT 1 FROM turn_sessions
                           WHERE conversation_id = ?3 AND suite_id = ?6)",
                params![
                    state_code(state),
                    detail,
                    target.conversation_id,
                    target.attempt_id,
                    state_code(expected),
                    target.suite_id
                ],
            )
            .map_err(database_error)?;
        Ok(count == 1)
    }

    pub(super) fn set_task(&mut self, target: &TurnTarget, task_id: &str) -> Result<(), String> {
        let count = self
            .connection
            .execute(
                "UPDATE turn_attempts SET task_id = ?1
                 WHERE conversation_id = ?2 AND attempt_id = ?3 AND active = 1
                   AND (task_id IS NULL OR task_id = ?1)
                   AND EXISTS (SELECT 1 FROM turn_sessions
                               WHERE conversation_id = ?2 AND suite_id = ?4)",
                params![
                    task_id,
                    target.conversation_id,
                    target.attempt_id,
                    target.suite_id
                ],
            )
            .map_err(database_error)?;
        if count == 0 {
            return Err("Chat tool task is not bound to an active attempt".into());
        }
        Ok(())
    }

    pub(super) fn delete(&mut self, suite_id: &str, conversation_id: &str) -> Result<bool, String> {
        let count = self.connection.execute(
            "DELETE FROM turn_sessions WHERE suite_id = ?1 AND conversation_id = ?2
             AND NOT EXISTS (SELECT 1 FROM turn_attempts WHERE conversation_id = ?2 AND active = 1)",
            params![suite_id, conversation_id],
        ).map_err(database_error)?;
        Ok(count == 1)
    }
}

fn validate_payload(input: &TurnSubmission) -> Result<(), String> {
    match (input.message.as_deref(), input.retry_attempt_id.as_deref()) {
        (Some(body), None) if body.len() > MAX_USER_MESSAGE_BYTES => {
            Err("Chat user message exceeds 64 KiB".into())
        }
        (Some(_), None) => Ok(()),
        (None, Some(attempt)) if !attempt.trim().is_empty() => Ok(()),
        _ => Err("Supply a user message or an attempt to retry".into()),
    }
}

fn replay_submission(
    connection: &Connection,
    input: &TurnSubmission,
) -> Result<Option<TurnSnapshot>, String> {
    let existing = connection.query_row(
        &format!("{SNAPSHOTS} WHERE s.suite_id = ?1 AND a.conversation_id = ?2 AND a.submission_id = ?3"),
        params![input.suite_id, input.conversation_id, input.submission_id],
        |row| Ok((read_snapshot(row)?, row.get::<_, Option<String>>(9)?)),
    ).optional().map_err(database_error)?;
    let Some((snapshot, original_retry)) = existing else {
        return Ok(None);
    };
    if input.retry_attempt_id != original_retry
        || input
            .message
            .as_ref()
            .is_some_and(|body| *body != snapshot.message)
    {
        return Err("Chat submission ID was already used with different input".into());
    }
    Ok(Some(snapshot))
}

fn get_snapshot(
    connection: &Connection,
    target: &TurnTarget,
) -> Result<Option<TurnSnapshot>, String> {
    connection
        .query_row(
            &format!("{SNAPSHOTS} WHERE s.suite_id = ?1 AND s.conversation_id = ?2 AND a.attempt_id = ?3"),
            params![target.suite_id, target.conversation_id, target.attempt_id],
            read_snapshot,
        )
        .optional()
        .map_err(database_error)
}

fn read_snapshot(row: &Row<'_>) -> rusqlite::Result<TurnSnapshot> {
    Ok(TurnSnapshot {
        target: TurnTarget {
            suite_id: row.get(0)?,
            conversation_id: row.get(1)?,
            attempt_id: row.get(2)?,
        },
        pi_session_id: row.get(3)?,
        submission_id: row.get(4)?,
        message_id: row.get(5)?,
        message: row.get(6)?,
        state: match row.get_ref(7)?.as_str()? {
            "accepted" => TurnState::Accepted,
            "running" => TurnState::Running,
            "awaiting-approval" => TurnState::AwaitingApproval,
            "stopping" => TurnState::Stopping,
            "stop-failed" => TurnState::StopFailed,
            "succeeded" => TurnState::Succeeded,
            "cancelled" => TurnState::Cancelled,
            "failed" => TurnState::Failed,
            "interrupted" => TurnState::Interrupted,
            _ => return Err(rusqlite::Error::InvalidQuery),
        },
        detail: row.get(8)?,
        task_id: row.get(10)?,
    })
}

fn state_code(state: TurnState) -> &'static str {
    match state {
        TurnState::Accepted => "accepted",
        TurnState::Running => "running",
        TurnState::AwaitingApproval => "awaiting-approval",
        TurnState::Stopping => "stopping",
        TurnState::StopFailed => "stop-failed",
        TurnState::Succeeded => "succeeded",
        TurnState::Cancelled => "cancelled",
        TurnState::Failed => "failed",
        TurnState::Interrupted => "interrupted",
    }
}

fn database_error(error: rusqlite::Error) -> String {
    format!("Chat turn store: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn submission(suite: &str, conversation: &str, id: &str, body: &str) -> TurnSubmission {
        TurnSubmission {
            suite_id: suite.into(),
            conversation_id: conversation.into(),
            submission_id: id.into(),
            message: Some(body.into()),
            retry_attempt_id: None,
            has_attachments: false,
        }
    }

    fn accepted(result: TurnAdmission) -> TurnSnapshot {
        let TurnAdmission::Accepted(snapshot) = result else {
            panic!("expected admission");
        };
        snapshot
    }

    fn counts(store: &TurnStore) -> (i64, i64, i64) {
        store
            .connection
            .query_row(
                "SELECT (SELECT count(*) FROM turn_sessions),
                    (SELECT count(*) FROM turn_user_messages),
                    (SELECT count(*) FROM turn_attempts)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap()
    }

    #[test]
    fn aborted_admission_rolls_back_then_lost_receipt_reuses_committed_records() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let mut store = TurnStore::open(&path).unwrap();
        let input = submission("suite", "A", "send", "A's saved body");
        let oversized = TurnSubmission {
            message: Some("界".repeat(MAX_USER_MESSAGE_BYTES / 3 + 1)),
            ..input.clone()
        };
        assert!(store.admit(&oversized).is_err());
        assert!(store.replay(&oversized).is_err());
        assert_eq!(counts(&store), (0, 0, 0));
        store
            .connection
            .execute_batch(
                "CREATE TEMP TRIGGER reject_attempt BEFORE INSERT ON turn_attempts
             BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;",
            )
            .unwrap();
        assert!(store.admit(&input).is_err());
        assert_eq!(counts(&store), (0, 0, 0));
        assert!(store.active(None).unwrap().is_empty());
        store
            .connection
            .execute_batch("DROP TRIGGER reject_attempt")
            .unwrap();

        let first = accepted(store.admit(&input).unwrap());
        assert_eq!(counts(&store), (1, 1, 1));
        assert_eq!(store.replay(&input).unwrap().unwrap().target, first.target);
        let different_shape = TurnSubmission {
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input.clone()
        };
        assert!(store.replay(&different_shape).is_err());
        let mut other = submission("suite", "A", "other-send", "Keep this draft");
        assert!(matches!(
            store.admit(&other).unwrap(),
            TurnAdmission::Busy(turn) if turn.target.attempt_id == first.target.attempt_id
        ));
        other.submission_id = "send".into();
        assert!(store.admit(&other).is_err());
        assert_eq!(counts(&store), (1, 1, 1));

        drop(store);
        let mut reopened = TurnStore::open(&path).unwrap();
        reopened.recover_interrupted().unwrap();
        let TurnAdmission::Replay(replay) = reopened.admit(&input).unwrap() else {
            panic!("expected replay");
        };
        assert_eq!(replay.target.attempt_id, first.target.attempt_id);
        assert_eq!(replay.message_id, first.message_id);
        assert_eq!(replay.pi_session_id, first.pi_session_id);
        assert_eq!(replay.state, TurnState::Interrupted);
        assert_eq!(counts(&reopened), (1, 1, 1));
        assert!(reopened.active(None).unwrap().is_empty());
    }

    #[test]
    fn attachment_only_submission_requires_attachments_for_new_attempts() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let mut input = submission("suite", "A", "send", " \n\t");
        assert!(store.replay(&input).unwrap().is_none());
        assert!(store.admit(&input).is_err());
        assert_eq!(counts(&store), (0, 0, 0));

        input.has_attachments = true;
        let first = accepted(store.admit(&input).unwrap());
        assert_eq!(first.message, " \n\t");
        input.has_attachments = false;
        assert_eq!(store.replay(&input).unwrap().unwrap().target, first.target);
        assert!(matches!(
            store.admit(&input).unwrap(),
            TurnAdmission::Replay(_)
        ));
        store
            .set_state(&first.target, TurnState::Accepted, TurnState::Failed, None)
            .unwrap();

        let mut retry = TurnSubmission {
            submission_id: "retry".into(),
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input
        };
        assert!(store.admit(&retry).is_err());
        assert_eq!(counts(&store), (1, 1, 1));
        retry.has_attachments = true;
        let next = accepted(store.admit(&retry).unwrap());
        assert_eq!(next.message_id, first.message_id);
        assert_eq!(next.message, first.message);
        assert_eq!(counts(&store), (1, 1, 2));
        retry.has_attachments = false;
        assert_eq!(store.replay(&retry).unwrap().unwrap().target, next.target);
    }

    #[test]
    fn retry_reuses_message_and_binding_and_keeps_alternate_conversation_independent() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let input = submission("suite", "A", "send-a", "A's body");
        let first = accepted(store.admit(&input).unwrap());
        let other = accepted(
            store
                .admit(&submission("suite", "B", "send-b", "B's body"))
                .unwrap(),
        );
        assert_ne!(other.pi_session_id, first.pi_session_id);
        store.set_task(&first.target, "task-a").unwrap();
        store.set_task(&first.target, "task-a").unwrap();
        assert!(store.set_task(&first.target, "replacement").is_err());
        assert!(store.set_task(&other.target, "task-a").is_err());
        store.set_task(&other.target, "task-b").unwrap();
        assert_eq!(store.active(Some("suite")).unwrap().len(), 2);
        assert!(!store.delete("suite", "A").unwrap());
        assert!(store
            .admit(&submission("other-suite", "A", "send-c", "C's body"))
            .is_err());
        assert!(store
            .set_state(
                &first.target,
                TurnState::Accepted,
                TurnState::Failed,
                Some("launch-failed")
            )
            .unwrap());

        let retry = TurnSubmission {
            submission_id: "retry-a".into(),
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input
        };
        let next = accepted(store.admit(&retry).unwrap());
        assert_eq!(next.message_id, first.message_id);
        assert_eq!(next.pi_session_id, first.pi_session_id);
        assert_ne!(next.target.attempt_id, first.target.attempt_id);
        assert!(next.task_id.is_none());
        assert_eq!(
            store
                .get(&first.target)
                .unwrap()
                .unwrap()
                .task_id
                .as_deref(),
            Some("task-a"),
        );
        assert_eq!(counts(&store), (2, 2, 3));
        assert!(matches!(
            store.admit(&retry).unwrap(),
            TurnAdmission::Replay(turn) if turn.target.attempt_id == next.target.attempt_id
        ));
        assert!(!store
            .set_state(
                &first.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());
        assert!(store
            .set_state(
                &next.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());
        assert!(store.delete("suite", "A").unwrap());
        assert!(store.conversation("suite", "A").unwrap().is_empty());
        assert_eq!(
            store.get(&other.target).unwrap().unwrap().state,
            TurnState::Accepted
        );
        assert_eq!(counts(&store), (1, 1, 1));
    }

    #[test]
    fn second_host_cannot_recover_the_live_hosts_attempt() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let mut store = TurnStore::open(&path).unwrap();
        let turn = accepted(
            store
                .admit(&submission("suite", "A", "send-a", "body"))
                .unwrap(),
        );
        store.set_task(&turn.target, "task-a").unwrap();
        assert!(TurnStore::open(&path).is_err());
        assert_eq!(
            store.get(&turn.target).unwrap().unwrap().state,
            TurnState::Accepted
        );

        drop(store);
        let mut reopened = TurnStore::open(&path).unwrap();
        // The lock still holds when schema initialization visits an existing database.
        assert!(TurnStore::open(&path).is_err());
        reopened.recover_interrupted().unwrap();
        let interrupted = reopened.get(&turn.target).unwrap().unwrap();
        assert_eq!(interrupted.state, TurnState::Interrupted);
        assert_eq!(interrupted.task_id.as_deref(), Some("task-a"));
    }
}
