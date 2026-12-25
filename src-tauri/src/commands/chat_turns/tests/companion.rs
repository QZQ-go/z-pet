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

fn draft(host: &TurnHost, suite: &str, id: &str) -> TurnSubmission {
    let target = resolve(host, suite);
    TurnSubmission {
        companion: Some(CompanionSubmission {
            day: target.companion_day,
            model_version: target.model_version,
            model_selection: target.model_selection.unwrap_or_else(|| model("account-a")),
        }),
        ..submission(suite, &target.conversation_id, id)
    }
}

fn rejected(host: &TurnHost, input: &TurnSubmission) -> String {
    host.admit(input, || Ok(())).unwrap_err()
}

#[test]
fn windows_race_at_midnight_then_share_the_day_and_keep_work_independent() {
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
    assert_eq!(next.active_target.as_ref(), Some(&first.target));
    assert_eq!(next.model_selection, Some(model("account-a")));
    assert!(!next.exists);
    assert_eq!(rejected(&host, &prepared), "companion-day-changed");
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
    let next_turn = open_turn(&host, &tomorrow);
    assert_ne!(next_turn.pi_session_id, first.pi_session_id);
    assert_ne!(next_turn.target.conversation_id, original.conversation_id);
    assert!(next_turn.pi_branch_from.is_none());
    today(&host, "2026-12-24");
    assert_eq!(
        resolve(&host, "pet").conversation_id,
        original.conversation_id
    );
    assert_eq!(resolve(&host, "pet").active_target, Some(next_turn.target));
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
    today(&host, "2026-03-09");
    assert_eq!(rejected(&host, &retry), "companion-day-changed");
    assert_eq!(rejected(&host, &edit), "companion-day-changed");
    retry.companion.as_mut().unwrap().day = "2026-03-09".into();
    assert_eq!(rejected(&host, &retry), "companion-target-changed");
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
    today(&host, "2026-03-08");
    retry.companion.as_mut().unwrap().day = "2026-03-08".into();
    let retried = open_turn(&host, &retry);
    assert_eq!(retried.message_id, first.message_id);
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
fn crash_before_projection_and_during_delete_never_redelivers_or_revives_the_day() {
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
async fn bundled_pi_shares_one_day_but_the_next_request_starts_fresh() {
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
    assert_eq!(pi[0], pi[1]);
    assert_ne!(pi[0], pi[2]);
    assert!(requests[1].to_string().contains("DAY_ONE_ONLY"));
    assert!(requests[1].to_string().contains("DAY_ONE_REPLY"));
    for text in [
        "DAY_ONE_ONLY",
        "DAY_ONE_REPLY",
        "SAME_DAY_ONLY",
        "SAME_DAY_REPLY",
    ] {
        assert!(!requests[2].to_string().contains(text));
    }
    assert!(sizes[2] < sizes[1]);
    assert!(server.request.try_recv().is_err());
    server.finish().await;
}
