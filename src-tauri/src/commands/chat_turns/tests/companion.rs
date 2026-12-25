mod backup;

use super::*;

fn today(host: &TurnHost, day: &str) {
    host.lock().unwrap().store.test_day = Some(day.into());
}

fn model(account: &str) -> ChatModelSelection {
    ChatModelSelection {
        configuration_id: account.into(),
        model_id: "fixture-model".into(),
    }
}

fn resolve(host: &TurnHost, suite: &str) -> CompanionTarget {
    host.lock().unwrap().store.companion_target(suite).unwrap()
}

/// A main-chat send as the window builds it: no day (ZP-2026-0225).
fn draft(host: &TurnHost, suite: &str, id: &str) -> TurnSubmission {
    let target = resolve(host, suite);
    TurnSubmission {
        companion: Some(CompanionSubmission {
            day: None,
            model_version: target.model_version,
            model_selection: target.model_selection.unwrap_or_else(|| model("account-a")),
        }),
        ..submission(suite, &target.conversation_id, id)
    }
}

fn rejected(host: &TurnHost, input: &TurnSubmission) -> String {
    host.admit(input, || Ok(())).unwrap_err()
}

#[tokio::test]
async fn desktop_speech_uses_the_sending_window_and_keeps_one_complete_reply_row() {
    let (_directory, root, host) = host();
    let exact = format!("{}\n\n{}", "🐦".repeat(1023), "雀".repeat(3071));
    assert_eq!(exact.chars().count(), 4096);
    let longer = format!("{exact}\n\n后来又来了一只。");
    for (i, (origin, text, limit)) in [
        ("pet-quick-input", &exact, 4096),
        ("pet-chat", &exact, 1024),
        ("pet-quick-input", &longer, 4096),
    ]
    .into_iter()
    .enumerate()
    {
        let input = draft(&host, "pet", &format!("send-{i}"));
        let (TurnAdmission::Accepted(turn), _) =
            host.admit_from(&input, origin, || Ok(())).unwrap()
        else {
            panic!("submission was not accepted");
        };
        assert!(host.start(&turn.target).unwrap());
        host.project_opening(&turn).unwrap();
        commit_to_session(
            &host,
            &root,
            &turn,
            &[None, user(&turn.message), reply(text)],
        );
        host.finish(&turn, Ok(())).await.unwrap();

        let snapshot = |label| {
            let list = host.lock().unwrap().snapshot("pet", None, label).unwrap();
            serde_json::to_value(list).unwrap()["turns"][i].clone()
        };
        let desktop = snapshot("main");
        assert_eq!(desktop["origin"], origin);
        assert_eq!(
            desktop["reply"],
            text.chars().take(limit).collect::<String>()
        );
        assert_eq!(desktop["replyTruncated"], text.chars().count() > limit);
        for label in ["pet-chat", "pet-quick-input"] {
            let turn = snapshot(label);
            assert_eq!(turn["reply"], text.chars().take(1024).collect::<String>());
            assert_eq!(turn["replyTruncated"], true);
        }
        let history = rows(&root, &input.conversation_id);
        assert_eq!(history.len(), 2 * (i + 1));
        assert_eq!(history.last().unwrap().id, turn.target.attempt_id);
        assert_eq!(&history.last().unwrap().content, text);
    }
}

#[test]
fn windows_race_to_open_one_main_chat_that_continues_across_days_and_keeps_work_independent() {
    let (_directory, root, host) = host();
    today(&host, "2026-12-24");
    let chat = root.join("chat.sqlite");
    create_hosted_conversation_for_test(&chat, "work", "pet").unwrap();
    let work = submission("pet", "work", "work-request");
    assert!(ipc::validate_window_submission("pet-quick-input", &work).is_err());
    let (work_target, _) = accept(&host, &work);
    let a = draft(&host, "pet", "quick");
    let b = draft(&host, "pet", "full");
    assert!(!resolve(&host, "pet").exists);
    assert_eq!(a.conversation_id, b.conversation_id);
    let gate = Barrier::new(2);
    let (left, right) = std::thread::scope(|scope| {
        let (a, b) = (&a, &b);
        let submit = |input: &TurnSubmission, label: &str| {
            gate.wait();
            host.admit_from(input, label, || Ok(())).unwrap()
        };
        let left = scope.spawn(move || submit(a, "pet-quick-input"));
        let right = scope.spawn(move || submit(b, "pet-chat"));
        (left.join().unwrap(), right.join().unwrap())
    });
    let (first, original) = match (left, right) {
        ((TurnAdmission::Accepted(first), Some(_)), (TurnAdmission::Busy(busy), None)) => {
            assert_eq!(first.target, busy.target);
            (first, a)
        }
        ((TurnAdmission::Busy(busy), None), (TurnAdmission::Accepted(first), Some(_))) => {
            assert_eq!(first.target, busy.target);
            (first, b)
        }
        _ => panic!("expected exactly one dispatch"),
    };
    host.project_opening(&first).unwrap();
    let quick = serde_json::to_value(
        host.lock()
            .unwrap()
            .snapshot("pet", None, "pet-quick-input")
            .unwrap(),
    )
    .unwrap();
    assert_eq!(quick["turns"].as_array().unwrap().len(), 1);
    // The day the main chat was opened stays on every later attempt.
    assert_eq!(quick["turns"][0]["companionDay"], "2026-12-24");
    assert_eq!(
        quick["turns"][0]["target"]["attemptId"],
        first.target.attempt_id
    );
    let connection = rusqlite::Connection::open(&chat).unwrap();
    let pointer: String = connection
        .query_row(
            "SELECT value FROM chat_meta WHERE key='active_session_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(pointer, "work");
    let prepared = draft(&host, "pet", "late");
    today(&host, "2026-12-25");
    let next = resolve(&host, "pet");
    assert_eq!(next.conversation_id, original.conversation_id);
    assert!(next.exists);
    assert_eq!(next.companion_day, "2026-12-24");
    assert_eq!(next.active_target.as_ref(), Some(&first.target));
    assert_eq!(next.model_selection, Some(model("account-a")));
    // A draft prepared before midnight is still a message of this main chat.
    assert!(
        matches!(host.admit(&prepared, || Ok(())).unwrap(), (TurnAdmission::Busy(turn), None) if turn.target == first.target)
    );
    let tomorrow = draft(&host, "pet", "tomorrow");
    assert!(
        matches!(host.admit(&tomorrow, || Ok(())).unwrap(), (TurnAdmission::Busy(turn), None) if turn.target == first.target)
    );
    assert!(
        matches!(host.admit(&original, || panic!("must replay")).unwrap(),
        (TurnAdmission::Replay(turn), None) if turn.target == first.target)
    );
    host.request_stop(&first.target, StopReason::User).unwrap();
    host.complete(&first.target, Err("stop".into())).unwrap();
    assert_eq!(state(&host, &work_target), TurnState::Accepted);
    // The next day continues the same conversation and the same Pi session.
    let next_turn = open_turn(&host, &tomorrow);
    assert_eq!(next_turn.pi_session_id, first.pi_session_id);
    assert_eq!(next_turn.target.conversation_id, original.conversation_id);
    assert_eq!(next_turn.companion_day.as_deref(), Some("2026-12-24"));
    assert!(next_turn.pi_branch_from.is_none());
    today(&host, "2027-01-01");
    let later = resolve(&host, "pet");
    assert_eq!(later.conversation_id, original.conversation_id);
    assert!(later.exists);
    assert_eq!(later.active_target, Some(next_turn.target));
}

/// The host alone knows which attempt belongs to the suite's main chat
/// (ZP-2026-0226): its Pi session binding carries the mark the worker needs for
/// capacity-based compaction, while an independent conversation stays unmarked
/// and otherwise identical. The worker never reads the day, title or window.
#[test]
fn session_binding_marks_only_the_main_chat_for_companion_compaction() {
    let (_directory, root, host) = host();
    today(&host, "2026-12-24");
    create_hosted_conversation_for_test(&root.join("chat.sqlite"), "work", "pet").unwrap();
    let (work_target, _) = accept(&host, &submission("pet", "work", "work-request"));
    let main_target = open_turn(&host, &draft(&host, "pet", "quick")).target;
    let snapshot = |target: &TurnTarget| host.lock().unwrap().store.get(target).unwrap().unwrap();
    assert_eq!(
        snapshot(&main_target).companion_day.as_deref(),
        Some("2026-12-24")
    );
    assert_eq!(snapshot(&work_target).companion_day, None);
    let main_chat = host
        .session_binding(&snapshot(&main_target), Path::new("/tmp"))
        .unwrap();
    assert!(main_chat.companion);
    let work = host
        .session_binding(&snapshot(&work_target), Path::new("/tmp"))
        .unwrap();
    assert!(!work.companion);
    // The mark changes nothing else about an independent conversation's binding.
    assert_ne!(
        snapshot(&main_target).pi_session_id,
        snapshot(&work_target).pi_session_id
    );
    assert_eq!(work.branch_from, None);
    assert_eq!(work.file, None);
    assert_eq!(work.cwd, Path::new("/tmp"));
    assert_eq!(work.directory, main_chat.directory);
    assert_eq!(work.attempt_id, work_target.attempt_id);
    assert_eq!(work.submission_id, "work-request");
    assert_eq!(work.message_id, snapshot(&work_target).message_id);
    assert_eq!(work.retry_of, None);
}

#[test]
fn companion_identity_is_checked_for_model_edits_retries_and_forks() {
    let (_directory, root, host) = host();
    today(&host, "2026-03-08");
    let before = draft(&host, "pet", "before");
    let selection = host
        .lock()
        .unwrap()
        .store
        .set_companion_model("pet", &model("account-b"), 0)
        .unwrap();
    assert_eq!(selection.model_version, 1);
    assert!(!selection.exists);
    assert!(host
        .lock()
        .unwrap()
        .store
        .set_companion_model("pet", &model("account-a"), 0)
        .is_err());
    assert_eq!(rejected(&host, &before), "hosted-model-selection-changed");
    assert_eq!(resolve(&host, "pet2").model_selection, None);
    let mut wrong = draft(&host, "pet", "mismatch");
    wrong.companion.as_mut().unwrap().model_selection = model("account-a");
    assert_eq!(rejected(&host, &wrong), "hosted-model-selection-changed");
    wrong.conversation_id = resolve(&host, "pet2").conversation_id;
    assert_eq!(rejected(&host, &wrong), "companion-target-changed");
    let first = open_turn(&host, &draft(&host, "pet", "send"));
    host.complete(&first.target, Err("fixture".into())).unwrap();
    let fake_work = submission("pet", &first.target.conversation_id, "work");
    assert_eq!(rejected(&host, &fake_work), "companion-target-changed");
    let mut retry = draft(&host, "pet", "retry");
    retry.message = None;
    retry.retry_attempt_id = Some(first.target.attempt_id.clone());
    assert!(ipc::validate_window_submission("pet-quick-input", &retry).is_err());
    let mut edit = draft(&host, "pet", "edit");
    edit.edits_message_id = Some(first.message_id.clone());
    // Midnight changes nothing for a main chat: a retry or an edit drafted the
    // day before still addresses the same binding.
    today(&host, "2026-03-09");
    // Attempts recorded before ZP-2026-0225 carry a day; it is read back, never sent.
    let legacy = serde_json::from_value::<CompanionSubmission>(json!({
        "day": "2026-03-08",
        "modelSelection": {"configurationId": "account-b", "modelId": "fixture-model"},
        "modelVersion": 1,
    }))
    .unwrap();
    assert_eq!(legacy.day.as_deref(), Some("2026-03-08"));
    let current = draft(&host, "pet", "wire").companion.unwrap();
    assert_eq!(current.day, None);
    let wire = serde_json::to_value(&current).unwrap();
    assert!(wire.get("day").is_none());
    assert_eq!(
        serde_json::from_value::<CompanionSubmission>(wire).unwrap(),
        current
    );
    let fork = serde_json::from_value(json!({
        "suiteId": "pet", "sessionId": first.target.conversation_id,
        "attemptId": first.target.attempt_id, "requestId": "fork-test"
    }))
    .unwrap();
    assert_eq!(
        host.create_fork(fork, |_| panic!("no worker"))
            .err()
            .unwrap(),
        "companion-fork-unavailable"
    );
    let retried = open_turn(&host, &retry);
    assert_eq!(retried.message_id, first.message_id);
    assert_eq!(retried.companion_day.as_deref(), Some("2026-03-08"));
    host.complete(&retried.target, Err("fixture".into()))
        .unwrap();
    let edited = open_turn(&host, &edit);
    assert_eq!(edited.edits_message_id, Some(first.message_id));
    let page = host
        .lock()
        .unwrap()
        .snapshot_page(
            "pet",
            Some(&edited.target.conversation_id),
            "pet-chat",
            Some(&[edited.target.attempt_id.clone(), "unrelated".into()]),
        )
        .unwrap();
    let turns = serde_json::to_value(page).unwrap()["turns"].clone();
    assert_eq!(turns.as_array().unwrap().len(), 1);
    assert_eq!(turns[0]["target"]["attemptId"], edited.target.attempt_id);
    drop(host);
    let reopened = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    today(&reopened, "2026-11-01");
    assert_eq!(
        resolve(&reopened, "pet").model_selection,
        Some(model("account-b"))
    );
}

#[test]
fn stale_main_chat_edits_cannot_roll_back_a_later_send_from_another_window() {
    let (_directory, root, host) = host();
    today(&host, "2026-12-24");
    let first = open_turn(&host, &draft(&host, "pet", "first"));
    host.complete(&first.target, Err("fixture".into())).unwrap();
    let mut edit = draft(&host, "pet", "edit");
    edit.edits_message_id = Some(first.message_id.clone());

    // The full chat still has an editor open when quick input sends a new
    // message. By the time the edit arrives, that newer attempt has settled.
    today(&host, "2026-12-25");
    let quick = draft(&host, "pet", "quick");
    let (TurnAdmission::Accepted(latest), _) = host
        .admit_from(&quick, "pet-quick-input", || Ok(()))
        .unwrap()
    else {
        panic!("quick input was not accepted");
    };
    host.project_opening(&latest).unwrap();
    host.complete(&latest.target, Err("fixture".into()))
        .unwrap();
    assert_eq!(
        rejected(&host, &edit),
        "Only the latest main chat message can be edited"
    );
    assert_eq!(rows(&root, &quick.conversation_id).len(), 4);
    assert!(resolve(&host, "pet").active_target.is_none());

    edit.edits_message_id = Some(latest.message_id);
    let edited = open_turn(&host, &edit);
    host.complete(&edited.target, Err("fixture".into()))
        .unwrap();
    // A lost receipt for the accepted edit is still replayable, even though
    // its original message is no longer the tail.
    assert!(matches!(
        host.admit(&edit, || panic!("must replay")).unwrap(),
        (TurnAdmission::Replay(turn), None) if turn.target == edited.target
    ));
}

#[test]
fn crash_before_projection_and_during_delete_never_redelivers_or_revives_the_main_chat() {
    let (_directory, root, original) = host();
    let path = root.join("turns.sqlite");
    let input = draft(&original, "pet", "initial");
    let (target, _) = accept(&original, &input);
    assert!(rows(&root, &input.conversation_id).is_empty());
    drop(original);
    let recovered = TurnHost::open(&path).unwrap();
    let visible = rows(&root, &input.conversation_id);
    assert_eq!(visible.len(), 2);
    assert_eq!(visible[1].status.as_deref(), Some("interrupted"));
    assert_eq!(
        resolve(&recovered, "pet").conversation_id,
        input.conversation_id
    );
    assert!(matches!(
        recovered.admit(&input, || panic!("no redispatch")).unwrap(),
        (TurnAdmission::Replay(_), None)
    ));
    let stale = draft(&recovered, "pet", "delayed-send");
    {
        let mut state = recovered.lock().unwrap();
        assert!(state
            .delete_conversation("other", &input.conversation_id)
            .is_err());
        state.store.set_projection_pending(&target, true).unwrap();
        state
            .store
            .mark_deleting("pet", &input.conversation_id)
            .unwrap();
    }
    chat_database::delete_hosted_conversation(
        &root.join("chat.sqlite"),
        &input.conversation_id,
        "pet",
    )
    .unwrap();
    drop(recovered);
    let after = TurnHost::open(&path).unwrap();
    assert_eq!(after.repair(None, None).unwrap(), 0);
    assert!(rows(&root, &input.conversation_id).is_empty());
    let replacement = resolve(&after, "pet");
    assert!(!replacement.exists);
    assert_ne!(replacement.conversation_id, input.conversation_id);
    assert_eq!(replacement.model_selection, Some(model("account-a")));
    assert_eq!(rejected(&after, &stale), "companion-target-changed");
    let new = open_turn(&after, &draft(&after, "pet", "new"));
    assert!(after
        .lock()
        .unwrap()
        .delete_conversation("pet", &new.target.conversation_id)
        .is_err());
    after.complete(&new.target, Err("fixture".into())).unwrap();
    after
        .lock()
        .unwrap()
        .delete_conversation("pet", &new.target.conversation_id)
        .unwrap();
    assert_ne!(
        resolve(&after, "pet").conversation_id,
        new.target.conversation_id
    );
}

/// Stores written before ZP-2026-0225 bound one companion conversation per
/// day. The newest day continues as the suite's main chat; earlier days keep
/// their records as ordinary conversations, and the display index follows.
#[test]
fn per_day_bindings_migrate_to_one_main_chat_per_suite() {
    let (_directory, root, host) = host();
    let path = root.join("turns.sqlite");
    let chat = root.join("chat.sqlite");
    today(&host, "2026-12-24");
    let older = draft(&host, "pet", "older");
    let older_turn = open_turn(&host, &older);
    host.complete(&older_turn.target, Err("fixture".into()))
        .unwrap();
    today(&host, "2026-12-25");
    // The current store refuses a second main chat for one suite, so the newer
    // day is written under another suite and re-suited into the old shape.
    let newer = draft(&host, "pet2", "newer");
    let newer_turn = open_turn(&host, &newer);
    host.complete(&newer_turn.target, Err("fixture".into()))
        .unwrap();
    // The newer day's display rows are still pending, as after an interrupted
    // projection: the repair after the migration rebuilds them.
    host.lock()
        .unwrap()
        .store
        .set_projection_pending(&newer_turn.target, true)
        .unwrap();
    drop(host);
    {
        let turns = rusqlite::Connection::open(&path).unwrap();
        turns
            .execute_batch("DROP INDEX one_companion_session_per_suite")
            .unwrap();
        turns
            .execute(
                "UPDATE turn_sessions SET suite_id = 'pet', companion_day = '2026-12-25'
                 WHERE conversation_id = ?1",
                [newer.conversation_id.as_str()],
            )
            .unwrap();
        turns.pragma_update(None, "user_version", 1).unwrap();
        let index = rusqlite::Connection::open(&chat).unwrap();
        index
            .execute_batch("DROP INDEX idx_chat_main_chat_per_suite")
            .unwrap();
        index
            .execute(
                "UPDATE chat_sessions SET suite_id = 'pet' WHERE id = ?1",
                [newer.conversation_id.as_str()],
            )
            .unwrap();
    }
    let migrated = TurnHost::open(&path).unwrap();
    let main = resolve(&migrated, "pet");
    assert!(main.exists);
    assert_eq!(main.conversation_id, newer.conversation_id);
    assert_eq!(main.companion_day, "2026-12-25");
    assert!(!resolve(&migrated, "pet2").exists);
    drop(migrated);
    let turns = rusqlite::Connection::open(&path).unwrap();
    assert_eq!(
        turns
            .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
            .unwrap(),
        store::STORE_VERSION
    );
    let (day, submission): (Option<String>, Option<String>) = turns
        .query_row(
            "SELECT s.companion_day,
                    (SELECT a.companion_json FROM turn_attempts a WHERE a.conversation_id = s.conversation_id)
             FROM turn_sessions s WHERE s.conversation_id = ?1",
            [older.conversation_id.as_str()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(day, None);
    assert_eq!(submission, None);
    let index = rusqlite::Connection::open(&chat).unwrap();
    let (day, title): (Option<String>, String) = index
        .query_row(
            "SELECT companion_day, title FROM chat_sessions WHERE id = ?1",
            [older.conversation_id.as_str()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(day, None);
    assert_eq!(title, "2026-12-24 的聊天");
    let (day, title): (Option<String>, String) = index
        .query_row(
            "SELECT companion_day, title FROM chat_sessions WHERE id = ?1",
            [newer.conversation_id.as_str()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(day.as_deref(), Some("2026-12-25"));
    assert_eq!(title, "主聊天");
    // The demoted conversation reads as an ordinary one and cannot be rebound.
    let migrated = TurnHost::open(&path).unwrap();
    let mut stale = draft(&migrated, "pet", "stale");
    stale.conversation_id = older.conversation_id;
    assert_eq!(rejected(&migrated, &stale), "companion-target-changed");
    // A later day appends to the kept main chat, and reopening changes nothing.
    today(&migrated, "2026-12-26");
    let next = open_turn(&migrated, &draft(&migrated, "pet", "next"));
    assert_eq!(next.target.conversation_id, newer.conversation_id);
    assert_eq!(next.companion_day.as_deref(), Some("2026-12-25"));
    drop(migrated);
    let again = TurnHost::open(&path).unwrap();
    assert_eq!(resolve(&again, "pet").conversation_id, newer.conversation_id);
}

#[test]
fn unsupported_versions_block_new_hosted_writes_in_either_database() {
    let (_directory, root, initial) = host();
    drop(initial);
    let path = root.join("turns.sqlite");
    let index = root.join("chat.sqlite");
    rusqlite::Connection::open(&index)
        .unwrap()
        .execute(
            "UPDATE chat_meta SET value='999' WHERE key='schema_version'",
            [],
        )
        .unwrap();
    assert!(TurnHost::open(&path).is_err());
    rusqlite::Connection::open(&path)
        .unwrap()
        .pragma_update(None, "user_version", 9)
        .unwrap();
    assert_eq!(
        TurnHost::open(&path).err().unwrap(),
        "hosted-store-newer-version"
    );
}

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn bundled_pi_keeps_one_main_chat_session_across_days() {
    use crate::commands::ai::{
        loopback_tests::{serve_requests, sse_headers},
        responses_stream,
    };
    use std::io::Write;
    let (_directory, root, host) = host();
    let profile = root.join("profile");
    let server = serve_requests(3, |index, socket| {
        sse_headers(socket);
        let text = ["DAY_ONE_REPLY", "SAME_DAY_REPLY", "DAY_TWO_REPLY"][index];
        socket
            .write_all(responses_stream(text, true).as_bytes())
            .unwrap();
    });
    let route = serde_json::from_value(json!({
        "providerId": "openai-compatible", "modelId": "fixture-model",
        "apiFormat": "openai-responses", "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    let mut requests = Vec::new();
    let mut pi = Vec::new();
    for (index, (day, owner, text)) in [
        ("2026-12-24", "pet-quick-input", "DAY_ONE_ONLY"),
        ("2026-12-24", "pet-chat", "SAME_DAY_ONLY"),
        ("2026-12-25", "pet-quick-input", "DAY_TWO_ONLY"),
    ]
    .into_iter()
    .enumerate()
    {
        today(&host, day);
        let mut input = draft(&host, "pet", &format!("send-{index}"));
        assert!(server.request.try_recv().is_err());
        input.message = Some(text.into());
        let context = serde_json::from_value(json!({
            "systemBlocks": ["PERSONA_CANARY", "MEMORY_CANARY"],
        }))
        .unwrap();
        let (turn, _, result) =
            drive_from(&host, &profile, &route, &input, None, true, owner, context).await;
        result.unwrap().unwrap();
        pi.push(turn.pi_session_id);
        let request = server.request.try_recv().unwrap().1;
        let wire = request.to_string();
        assert!(wire.contains("PERSONA_CANARY") && wire.contains("MEMORY_CANARY"));
        requests.push(request);
    }
    let sizes = requests
        .iter()
        .map(|request| request["input"].to_string().len())
        .collect::<Vec<_>>();
    eprintln!(
        "companion requests = {}. JSON input byte lengths = {sizes:?}",
        requests.len()
    );
    // One main chat, one Pi session: the next day continues the same context.
    assert_eq!(pi[0], pi[1]);
    assert_eq!(pi[0], pi[2]);
    assert!(requests[1].to_string().contains("DAY_ONE_ONLY"));
    assert!(requests[1].to_string().contains("DAY_ONE_REPLY"));
    for text in [
        "DAY_ONE_ONLY",
        "DAY_ONE_REPLY",
        "SAME_DAY_ONLY",
        "SAME_DAY_REPLY",
    ] {
        assert!(requests[2].to_string().contains(text));
    }
    assert!(sizes[2] > sizes[1]);
    assert!(server.request.try_recv().is_err());
    server.finish().await;
}

#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64"),
))]
#[tokio::test]
async fn main_chat_compaction_marks_a_retry_and_keeps_searchable_originals_after_restart() {
    use crate::commands::ai::{
        loopback_tests::{serve_requests, sse_headers},
        responses_stream,
    };
    use chat_database::history_view::{execute, Context, Request, PREFIX};
    use std::io::Write;
    let (_directory, root, host) = host();
    let profile = root.join("profile");
    let server = serve_requests(4, |index, socket| {
        sse_headers(socket);
        let text = ["first reply", "second reply", "TRIP_SUMMARY", "final reply"][index];
        socket
            .write_all(responses_stream(text, true).as_bytes())
            .unwrap();
    });
    let route = serde_json::from_value(json!({
        "providerId": "openai-compatible", "modelId": "fixture-model",
        "apiFormat": "openai-responses", "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();
    let mut first = draft(&host, "pet", "first");
    first.message = Some(format!("杭州第一版 {}", "行程".repeat(9000)));
    let (original, _, result) = drive(&host, &profile, &route, &first, None, true).await;
    result.unwrap().unwrap();
    let mut second = draft(&host, "pet", "second");
    second.message = Some(format!("改选第二版 {}", "资料".repeat(9000)));
    let (_, _, result) = drive(&host, &profile, &route, &second, None, true).await;
    result.unwrap().unwrap();

    // The prompt was saved before dispatch failed. Only its retry gets as far
    // as the checkpoint, with no chat window available to write the notice.
    let prompt = open_turn(&host, &draft(&host, "pet", "third"));
    host.finish(&prompt, Err("fixture".into())).await.unwrap();
    let mut retry = draft(&host, "pet", "retry");
    retry.message = None;
    retry.retry_attempt_id = Some(prompt.target.attempt_id);
    let (retried, _, result) = drive(&host, &profile, &route, &retry, None, true).await;
    result.unwrap().unwrap();
    let requests: Vec<_> = server
        .request
        .try_iter()
        .map(|(_, body)| body.to_string())
        .collect();
    assert_eq!(requests.len(), 4);
    assert!(requests[2].contains("杭州第一版"));
    assert!(requests[3].contains("TRIP_SUMMARY"));
    assert!(!requests[3].contains("杭州第一版"));
    assert!(requests[3].contains("改选第二版"));
    server.finish().await;

    let assert_notice = || {
        let notices = rows(&root, &first.conversation_id)
            .into_iter()
            .filter(|row| row.context_budget.as_deref() == Some("summarized"))
            .map(|row| row.id)
            .collect::<Vec<_>>();
        assert_eq!(notices, [prompt.message_id.as_str()]);
    };
    assert_notice();
    host.lock()
        .unwrap()
        .store
        .set_projection_pending(&retried.target, true)
        .unwrap();
    drop(host);
    let _reopened = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    assert_notice();

    let chat = root.join("chat.sqlite");
    let timestamp = chrono::DateTime::parse_from_rfc3339(&original.user_created_at).unwrap();
    let context = Context::at(timestamp);
    let scope = format!(
        "{PREFIX}sessions?kind=companion&day={}",
        timestamp.date_naive()
    );
    let search = Request::parse("grep", &json!({"path":scope,"pattern":"杭州第一版"})).unwrap();
    let hits = execute(&chat, "pet", &search, &context, &|| false);
    assert_eq!(hits["matches"][0]["messageId"], original.message_id);
    let read = Request::parse("read", &json!({"path": hits["matches"][0]["path"]})).unwrap();
    let result = execute(&chat, "pet", &read, &context, &|| false);
    assert!(result["content"].as_str().unwrap().contains("杭州第一版"));
    let other = execute(&chat, "other", &search, &context, &|| false);
    assert_eq!(other["matches"], json!([]));
    assert_eq!(
        execute(&chat, "other", &read, &context, &|| false)["code"],
        "history-expired"
    );
}
