//! The ordered work process of an attempt (ZP-2026-0217).

use super::*;
use crate::commands::{ai, chat_database};
use serde_json::json;

fn host() -> (tempfile::TempDir, std::path::PathBuf, Arc<TurnHost>) {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let host = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    (directory, root, Arc::new(host))
}

fn submission(conversation: &str, id: &str) -> TurnSubmission {
    TurnSubmission {
        suite_id: "pet".into(),
        conversation_id: conversation.into(),
        submission_id: id.into(),
        message: Some(format!("Request {id}")),
        retry_attempt_id: None,
        edits_message_id: None,
        has_attachments: false,
        attachment_records: Vec::new(),
        first_model_selection: None,
        companion: None,
    }
}

/// Admit, show and start a turn the way a running host does.
fn open_turn(host: &TurnHost, root: &std::path::Path, conversation: &str, id: &str) -> TurnSnapshot {
    open_turn_with_cancel(host, root, conversation, id).0
}

fn open_turn_with_cancel(
    host: &TurnHost,
    root: &std::path::Path,
    conversation: &str,
    id: &str,
) -> (TurnSnapshot, watch::Receiver<bool>) {
    chat_database::hosted::create_hosted_conversation_for_test(
        &root.join("chat.sqlite"),
        conversation,
        "pet",
    )
    .unwrap();
    let (TurnAdmission::Accepted(turn), Some(cancel)) =
        host.admit(&submission(conversation, id), || Ok(())).unwrap()
    else {
        panic!("submission was not accepted");
    };
    assert!(host.start(&turn.target).unwrap());
    host.project_opening(&turn).unwrap();
    (turn, cancel)
}

/// The frames one attempt reports, in the order the worker sends them. Each
/// frame continues the chain the frame before it started.
struct Stream {
    next: u32,
    leaf: Option<String>,
    file: String,
}

impl Stream {
    fn new(turn: &TurnSnapshot) -> Self {
        Self {
            next: 0,
            leaf: turn.pi_branch_from.clone(),
            file: format!(
                "2026-12-19T00-00-00-000Z_{}.jsonl",
                turn.pi_session_id
            ),
        }
    }

    fn frame(
        &mut self,
        role: Option<&str>,
        calls: &[&str],
        call: Option<&str>,
        error: bool,
    ) -> TurnCommit {
        self.next += 1;
        let id = format!("{:08x}", self.next);
        TurnCommit {
            file: self.file.clone(),
            id,
            parent_id: self.leaf.replace(format!("{:08x}", self.next)),
            role: role.map(str::to_owned),
            tool_call_ids: calls.iter().map(|call| (*call).to_owned()).collect(),
            tool_call_id: call.map(str::to_owned),
            is_error: error,
            ..TurnCommit::default()
        }
    }
}

/// Report the next frame of an attempt's chain.
#[allow(clippy::too_many_arguments)]
fn commit(
    host: &TurnHost,
    turn: &TurnSnapshot,
    stream: &mut Stream,
    role: Option<&str>,
    calls: &[&str],
    call: Option<&str>,
    error: bool,
) {
    let frame = stream.frame(role, calls, call, error);
    host.record_commit(&turn.target, &frame).unwrap();
}

/// The attempt marker and the user message.
fn open_stream(host: &TurnHost, turn: &TurnSnapshot, stream: &mut Stream) {
    commit(host, turn, stream, None, &[], None, false);
    commit(host, turn, stream, Some("user"), &[], None, false);
}

fn say(host: &TurnHost, turn: &TurnSnapshot, delta: &str) {
    host.observe(&turn.target, delta.into());
}

/// The worker asked for a tool call, as the streaming boundary reports before
/// anything is authorized or run.
fn ask(host: &TurnHost, turn: &TurnSnapshot, call: &str, name: Option<&str>) {
    host.note_tool(
        &turn.target,
        ai::HostedToolNote::Call {
            id: call.into(),
            name: name.map(str::to_owned),
        },
    );
}

/// The broker answered a call with an operation, as reported before the result
/// returns to the worker.
fn answer(host: &TurnHost, turn: &TurnSnapshot, call: &str, operation: &str) {
    host.note_tool(
        &turn.target,
        ai::HostedToolNote::Operation {
            id: call.into(),
            operation: Some(operation.into()),
        },
    );
}

/// Run a tool call the way the streaming boundary does: the call, its
/// execution, then the operation and the result Pi commits.
fn run_tool(host: &TurnHost, turn: &TurnSnapshot, stream: &mut Stream, call: &str, name: &str, operation: &str) {
    ask(host, turn, call, Some(name));
    let mut state = host.lock().unwrap();
    host.note_execution(&mut state, &turn.target, "execution-1", None);
    host.note_execution(&mut state, &turn.target, "execution-1", Some("succeeded"));
    drop(state);
    answer(host, turn, call, operation);
    commit(host, turn, stream, Some("toolResult"), &[], Some(call), false);
}

/// The turns a window reads for a conversation, as the window receives them.
fn turns(host: &TurnHost, conversation: &str, label: &str) -> serde_json::Value {
    let list = host
        .lock()
        .unwrap()
        .snapshot("pet", Some(conversation), label)
        .unwrap();
    serde_json::to_value(&list).unwrap()["turns"].clone()
}

fn version(host: &TurnHost) -> u64 {
    host.lock().unwrap().views.version()
}

/// Write what Pi holds for an attempt, so a later host can settle it.
fn seed_pi(root: &std::path::Path, turn: &TurnSnapshot, messages: &[serde_json::Value]) {
    seed_pi_from(root, turn, 0, messages);
}

/// Entry ids count up from `first`: the stream numbers the frames the host
/// recorded the same way, so the host's cursor names an entry of the file.
fn seed_pi_from(
    root: &std::path::Path,
    turn: &TurnSnapshot,
    first: u32,
    messages: &[serde_json::Value],
) {
    let directory = root.join(store::SESSION_DIRECTORY);
    std::fs::create_dir_all(&directory).unwrap();
    let file = format!("2026-12-19T00-00-00-000Z_{}.jsonl", turn.pi_session_id);
    let mut lines = format!(
        "{}\n",
        json!({"type": "session", "version": 3, "id": turn.pi_session_id})
    );
    let marker = json!({
        "type": "custom",
        "customType": pi_history::ATTEMPT_ENTRY,
        "data": {
            "attemptId": turn.target.attempt_id,
            "submissionId": turn.submission_id,
            "messageId": turn.message_id,
        },
    });
    let entries = std::iter::once(marker).chain(
        messages
            .iter()
            .map(|message| json!({"type": "message", "message": message})),
    );
    let mut parent = json!(turn.pi_branch_from);
    let mut next = first;
    for mut entry in entries {
        let id = format!("{:08x}", next);
        next += 1;
        entry["id"] = json!(id);
        entry["parentId"] = parent;
        lines.push_str(&format!("{entry}\n"));
        parent = json!(id);
    }
    std::fs::write(directory.join(file), lines).unwrap();
}

#[test]
fn desktop_phases_follow_execution_and_commit_without_sharing_the_work_log() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let mut stream = Stream::new(&turn);
    open_stream(&host, &turn, &mut stream);
    let desktop = || turns(&host, "a", "main")[0].clone();
    say(&host, &turn, "正在运行命令 /private/example");
    assert!(desktop().get("desktopPhase").is_none());
    ask(&host, &turn, "pet-action", None);
    commit(&host, &turn, &mut stream, Some("toolResult"), &[], Some("pet-action"), false);
    assert!(desktop().get("desktopPhase").is_none());
    // Authorization alone does not count as work.
    ask(&host, &turn, "denied", Some("bash"));
    assert!(desktop().get("desktopPhase").is_none());
    commit(&host, &turn, &mut stream, Some("toolResult"), &[], Some("denied"), true);
    assert!(desktop().get("desktopPhase").is_none());

    for (tool, phase) in [
        ("read", "reading"),
        ("skills_read_reference", "reading"),
        ("grep", "searching"),
        ("web_search", "searching"),
        ("edit", "writing"),
        ("bash", "command"),
        ("exec_start", "command"),
        ("/private/unknown", "working"),
    ] {
        let id = format!("call-{tool}");
        ask(&host, &turn, &id, Some(tool));
        host.lock().unwrap().activity(&turn.target, ai::HostedActivity::WorkStarted);
        let shown = desktop();
        assert_eq!(shown["desktopPhase"], phase);
        assert!(shown.get("events").is_none());
        assert!(shown["liveReply"].is_null());
        assert!(!shown.to_string().contains("/private/"));
        assert!(turns(&host, "a", "pet-chat")[0].get("desktopPhase").is_none());
        assert_eq!(turns(&host, "a", "pet-quick-input"), json!([]));
        let before = version(&host);
        commit(&host, &turn, &mut stream, Some("toolResult"), &[], Some(&id), false);
        assert!(version(&host) > before);
        assert_eq!(desktop()["desktopPhase"], "organizing");
    }
    host.request_stop(&turn.target, StopReason::User).unwrap();
    assert_eq!(desktop()["desktopPhase"], "stopping");
    host.complete(&turn.target, Err("cancelled".into())).unwrap();
    assert!(desktop().get("desktopPhase").is_none());
}

#[tokio::test]
async fn desktop_reports_an_unclaimed_request_and_an_unsuccessful_stop() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let desktop = || turns(&host, "a", "main")[0].clone();
    ask(&host, &turn, "run", Some("skill_run"));
    host.lock().unwrap().publish(
        &turn.target,
        Some(crate::commands::assistant::hosted::TaskStatus {
            status: "running".into(),
            host_request: Some(serde_json::from_value(json!({
                "id": "request", "taskId": "task", "tool": "skill_run",
                "payloadPath": "/private/note", "createdAt": 1
            })).unwrap()),
        }),
    );
    assert_eq!(desktop()["desktopPhase"], "attention");
    assert!(desktop()["hostRequest"].is_null());
    assert!(desktop()["hostRequestId"].is_null());

    host.lock().unwrap().activity(&turn.target, ai::HostedActivity::WorkStarted);
    assert_eq!(desktop()["desktopPhase"], "command");
    host.request_stop(&turn.target, StopReason::User).unwrap();
    assert!(host.wait_stopped(&turn.target, Duration::ZERO).await.is_err());
    assert_eq!(desktop()["desktopPhase"], "attention");
    host.request_stop(&turn.target, StopReason::User).unwrap();
    assert_eq!(desktop()["desktopPhase"], "stopping");
}

#[tokio::test]
async fn desktop_does_not_preview_partial_text_on_failure() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    say(&host, &turn, "unfinished");
    host.finish(&turn, Err("worker-crashed".into())).await.unwrap();
    assert_eq!(turns(&host, "a", "pet-chat")[0]["reply"], "unfinished");
    assert!(turns(&host, "a", "main")[0]["reply"].is_null());
}

#[test]
fn events_follow_arrival_order_and_carry_only_the_visible_facts() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let mut stream = Stream::new(&turn);
    // The marker and the user message only move the cursor.
    open_stream(&host, &turn, &mut stream);
    let before = version(&host);

    say(&host, &turn, "我先看看目录。");
    commit(
        &host,
        &turn,
        &mut stream,
        Some("assistant"),
        &["call-1"],
        None,
        false,
    );
    assert_eq!(version(&host), before + 1);
    run_tool(&host, &turn, &mut stream, "call-1", "bash", "operation-task-1");

    // The worker separates the text of two model steps with one blank line.
    say(&host, &turn, "\n\n目录里有三个文件。");
    commit(
        &host,
        &turn,
        &mut stream,
        Some("assistant"),
        &["call-2", "call-3"],
        None,
        false,
    );
    // A refused call runs no execution: the error result Pi commits is all
    // the host sees, and nothing names the call.
    commit(
        &host,
        &turn,
        &mut stream,
        Some("toolResult"),
        &[],
        Some("call-2"),
        true,
    );
    run_tool(&host, &turn, &mut stream, "call-3", "read", "operation-task-3");

    assert_eq!(
        turns(&host, "a", "pet-chat")[0]["events"],
        json!([
            {"kind": "reply", "seq": 1, "text": "我先看看目录。", "prefix": 0},
            {"kind": "tool", "seq": 2, "toolCallId": "call-1", "name": "bash",
             "operationId": "operation-task-1", "executionId": "execution-1",
             "outcome": "succeeded", "error": false},
            {"kind": "reply", "seq": 3, "text": "目录里有三个文件。", "prefix": 2},
            {"kind": "tool", "seq": 4, "toolCallId": "call-2", "name": null,
             "operationId": null, "executionId": null, "outcome": "failed", "error": true},
            {"kind": "tool", "seq": 5, "toolCallId": "call-3", "name": "read",
             "operationId": "operation-task-3", "executionId": "execution-1",
             "outcome": "succeeded", "error": false},
        ])
    );
    // Only the full chat window reads a conversation's work process.
    assert!(turns(&host, "a", "main")[0].get("events").is_none());
    assert_eq!(turns(&host, "a", "pet-quick-input"), json!([]));

    // A chat without tools records no work process at all.
    let plain = open_turn(&host, &root, "b", "plain");
    let mut stream = Stream::new(&plain);
    open_stream(&host, &plain, &mut stream);
    say(&host, &plain, "今天也想陪着你。");
    commit(
        &host,
        &plain,
        &mut stream,
        Some("assistant"),
        &[],
        None,
        false,
    );
    assert!(turns(&host, "b", "pet-chat")[0].get("events").is_none());
    assert!(host
        .lock()
        .unwrap()
        .store
        .events("pet", "b")
        .unwrap()
        .is_empty());
}

#[test]
fn late_or_foreign_events_change_nothing_and_internal_calls_stay_hidden() {
    let (_directory, root, host) = host();
    let a = open_turn(&host, &root, "a", "send");
    let b = open_turn(&host, &root, "b", "send");
    let mut stream = Stream::new(&a);
    open_stream(&host, &a, &mut stream);
    commit(
        &host,
        &a,
        &mut stream,
        Some("assistant"),
        &["work", "feedback"],
        None,
        false,
    );
    // The pet's own action suggestion is feedback, not work the user asked for.
    ask(&host, &a, "feedback", None);
    ask(&host, &a, "work", Some("read"));
    answer(&host, &a, "work", "operation-task-1");
    for call in ["feedback", "work"] {
        commit(
            &host,
            &a,
            &mut stream,
            Some("toolResult"),
            &[],
            Some(call),
            false,
        );
    }
    let recorded = turns(&host, "a", "pet-chat");
    assert_eq!(
        recorded[0]["events"].as_array().unwrap().len(),
        1,
        "the internal call is not shown: {recorded}"
    );

    // Another attempt's identity cannot be used to name this attempt's calls.
    ask(&host, &b, "work", Some("read"));
    answer(&host, &b, "work", "operation-task-1");
    assert_eq!(turns(&host, "a", "pet-chat"), recorded);
    let foreign = TurnTarget {
        suite_id: "other-pet".into(),
        ..a.target.clone()
    };
    assert_eq!(
        host.lock()
            .unwrap()
            .store
            .note_tool_call(&foreign, "work", Some("write"))
            .unwrap_err(),
        "turn-not-running"
    );
    assert_eq!(turns(&host, "a", "pet-chat"), recorded);

    // An internal call nobody declared takes a hidden step of its own: its
    // result has a place to land and cannot come back as visible work.
    ask(&host, &a, "extra", None);
    commit(
        &host,
        &a,
        &mut stream,
        Some("toolResult"),
        &[],
        Some("extra"),
        false,
    );
    // An operation reported after its call's result was committed rewrites nothing.
    answer(&host, &a, "work", "operation-late");
    assert_eq!(turns(&host, "a", "pet-chat"), recorded);

    // Once the attempt settled, late calls and executions are dropped.
    host.complete(&a.target, Ok(())).unwrap();
    let settled = turns(&host, "a", "pet-chat");
    assert_eq!(settled[0]["state"], "succeeded");
    assert_eq!(
        host.lock()
            .unwrap()
            .store
            .note_tool_call(&a.target, "work", Some("write"))
            .unwrap_err(),
        "turn-not-running"
    );
    let mut state = host.lock().unwrap();
    assert!(!state
        .store
        .note_execution(&a.target, Some("work"), "execution-9")
        .unwrap());
    assert!(!state
        .store
        .note_tool_operation(&a.target, Some("work"), "work", Some("late"))
        .unwrap());
    drop(state);
    assert_eq!(turns(&host, "a", "pet-chat"), settled);
    // A suite-wide read carries the work process of the attempts it lists.
    let suite = serde_json::to_value(
        host.lock()
            .unwrap()
            .snapshot("pet", None, "pet-chat")
            .unwrap(),
    )
    .unwrap();
    let listed = suite["turns"]
        .as_array()
        .unwrap()
        .iter()
        .find(|turn| turn["target"]["attemptId"] == a.target.attempt_id)
        .unwrap();
    assert_eq!(listed["events"], settled[0]["events"]);

    // A frame of one attempt's chain does not continue another's.
    let mut b_stream = Stream::new(&b);
    commit(&host, &b, &mut b_stream, None, &[], None, false);
    let before = turns(&host, "b", "pet-chat");
    assert!(host
        .record_commit(
            &b.target,
            &stream.frame(Some("toolResult"), &[], Some("work"), false)
        )
        .is_err());
    assert_eq!(turns(&host, "b", "pet-chat"), before);
}

#[test]
fn stopping_mid_execution_leaves_the_step_unfinished() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let mut stream = Stream::new(&turn);
    open_stream(&host, &turn, &mut stream);
    say(&host, &turn, "我来整理。");
    commit(
        &host,
        &turn,
        &mut stream,
        Some("assistant"),
        &["call-1"],
        None,
        false,
    );
    ask(&host, &turn, "call-1", Some("bash"));
    answer(&host, &turn, "call-1", "operation-task-1");
    let mut state = host.lock().unwrap();
    host.note_execution(&mut state, &turn.target, "execution-1", None);
    drop(state);

    host.request_stop(&turn.target, StopReason::User).unwrap();
    host.complete(&turn.target, Err("cancelled".into())).unwrap();
    let turns = turns(&host, "a", "pet-chat");
    assert_eq!(turns[0]["state"], "cancelled");
    assert_eq!(
        turns[0]["events"],
        json!([
            {"kind": "reply", "seq": 1, "text": "我来整理。", "prefix": 0},
            {"kind": "tool", "seq": 2, "toolCallId": "call-1", "name": "bash",
             "operationId": "operation-task-1", "executionId": "execution-1",
             "outcome": null, "error": false},
        ])
    );
}

#[test]
fn a_lost_host_keeps_the_recorded_order_and_settles_unfinished_steps() {
    let (_directory, root, host) = host();
    let done = open_turn(&host, &root, "done", "send");
    let mut stream = Stream::new(&done);
    open_stream(&host, &done, &mut stream);
    say(&host, &done, "我先读一下。");
    commit(
        &host,
        &done,
        &mut stream,
        Some("assistant"),
        &["call-1"],
        None,
        false,
    );
    run_tool(&host, &done, &mut stream, "call-1", "read", "operation-task-1");
    say(&host, &done, "\n\n读完了。");
    commit(
        &host,
        &done,
        &mut stream,
        Some("assistant"),
        &[],
        None,
        false,
    );
    host.complete(&done.target, Ok(())).unwrap();

    let lost = open_turn(&host, &root, "lost", "send");
    let mut stream = Stream::new(&lost);
    open_stream(&host, &lost, &mut stream);
    say(&host, &lost, "第一步。");
    commit(
        &host,
        &lost,
        &mut stream,
        Some("assistant"),
        &["call-1"],
        None,
        false,
    );
    run_tool(&host, &lost, &mut stream, "call-1", "read", "operation-task-1");
    say(&host, &lost, "\n\n第二步。");
    commit(
        &host,
        &lost,
        &mut stream,
        Some("assistant"),
        &["call-2"],
        None,
        false,
    );
    ask(&host, &lost, "call-2", Some("bash"));
    answer(&host, &lost, "call-2", "operation-task-2");
    let step = |id: &str, name: &str, text: &str| {
        json!({
            "role": "assistant",
            "stopReason": "toolUse",
            "content": [
                {"type": "text", "text": text},
                {"type": "toolCall", "id": id, "name": name, "arguments": {"path": "secret-path"}},
            ],
        })
    };
    seed_pi(
        &root,
        &lost,
        &[
            json!({"role": "user", "content": "Request send"}),
            step("call-1", "read", "第一步。"),
            json!({
                "role": "toolResult",
                "toolCallId": "call-1",
                "content": [{"type": "text", "text": "secret tool body"}],
            }),
            step("call-2", "bash", "第二步。"),
        ],
    );
    let before = (
        turns(&host, "done", "pet-chat"),
        turns(&host, "lost", "pet-chat"),
    );
    drop(host);

    let restarted = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    let recovered = (
        turns(&restarted, "done", "pet-chat"),
        turns(&restarted, "lost", "pet-chat"),
    );
    assert_eq!(recovered.0[0]["state"], "succeeded");
    assert_eq!(recovered.1[0]["state"], "interrupted");
    assert_eq!(recovered.1[0]["detail"], RESULT_UNCONFIRMED);
    for (before, after) in [
        (&before.0[0]["events"], &recovered.0[0]["events"]),
        (&before.1[0]["events"], &recovered.1[0]["events"]),
    ] {
        assert_eq!(before, after);
        // No tool argument, tool body or path travels with an event.
        assert!(!after.to_string().contains("secret"));
        assert!(!after.to_string().contains("arguments"));
    }
    assert_eq!(
        recovered.1[0]["events"],
        json!([
            {"kind": "reply", "seq": 1, "text": "第一步。", "prefix": 0},
            {"kind": "tool", "seq": 2, "toolCallId": "call-1", "name": "read",
             "operationId": "operation-task-1", "executionId": "execution-1",
             "outcome": "succeeded", "error": false},
            {"kind": "reply", "seq": 3, "text": "第二步。", "prefix": 2},
            {"kind": "tool", "seq": 4, "toolCallId": "call-2", "name": "bash",
             "operationId": "operation-task-2", "executionId": null,
             "outcome": null, "error": false},
        ])
    );
}

/// The worker writes the session file before it reports an entry. A host that
/// exits between the two leaves the tail's facts in the file only: a later
/// host records them the way the live one would have before it settles the
/// attempt, so the work process and the settlement read the same entries.
#[test]
fn a_lost_host_rebuilds_what_pi_wrote_past_the_confirmed_cursor() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let mut stream = Stream::new(&turn);
    // The host confirmed the marker, the user message, the first step and
    // everything about its call but the result Pi commits.
    open_stream(&host, &turn, &mut stream);
    say(&host, &turn, "第一步。");
    commit(
        &host,
        &turn,
        &mut stream,
        Some("assistant"),
        &["call-1"],
        None,
        false,
    );
    ask(&host, &turn, "call-1", Some("read"));
    let mut state = host.lock().unwrap();
    host.note_execution(&mut state, &turn.target, "execution-1", None);
    host.note_execution(&mut state, &turn.target, "execution-1", Some("succeeded"));
    drop(state);
    answer(&host, &turn, "call-1", "operation-task-1");
    // Pi then wrote that result, a second step whose call fails, and a
    // finished reply. The host exited before any of those commits reached it.
    let step = |id: &str, text: &str| {
        json!({
            "role": "assistant",
            "stopReason": "toolUse",
            "content": [
                {"type": "text", "text": text},
                {"type": "toolCall", "id": id, "name": "read", "arguments": {"path": "secret-path"}},
            ],
        })
    };
    seed_pi_from(
        &root,
        &turn,
        1,
        &[
            json!({"role": "user", "content": "Request send"}),
            step("call-1", "第一步。"),
            json!({
                "role": "toolResult",
                "toolCallId": "call-1",
                "content": [{"type": "text", "text": "secret body"}],
            }),
            step("call-2", "第二步。"),
            json!({
                "role": "toolResult",
                "toolCallId": "call-2",
                "isError": true,
                "content": [{"type": "text", "text": "secret body"}],
            }),
            json!({
                "role": "assistant",
                "stopReason": "stop",
                "content": [{"type": "text", "text": "读完了。"}],
            }),
        ],
    );
    let before = turns(&host, "a", "pet-chat");
    assert_eq!(before[0]["events"].as_array().unwrap().len(), 2, "{before}");
    drop(host);

    let restarted = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    let recovered = turns(&restarted, "a", "pet-chat");
    assert_eq!(recovered[0]["state"], "succeeded");
    assert_eq!(recovered[0]["detail"], RECOVERED_COMMITTED);
    // The first step keeps what the live host confirmed and gains the result
    // Pi committed. The rebuilt step shows what the file proves and nothing
    // the host never learned: no tool name, operation or execution.
    let events = recovered[0]["events"].clone();
    assert_eq!(
        events,
        json!([
            {"kind": "reply", "seq": 1, "text": "第一步。", "prefix": 0},
            {"kind": "tool", "seq": 2, "toolCallId": "call-1", "name": "read",
             "operationId": "operation-task-1", "executionId": "execution-1",
             "outcome": "succeeded", "error": false},
            {"kind": "reply", "seq": 3, "text": "第二步。", "prefix": 2},
            {"kind": "tool", "seq": 4, "toolCallId": "call-2", "name": null,
             "operationId": null, "executionId": null, "outcome": "failed", "error": true},
        ])
    );
    assert!(!events.to_string().contains("secret"));
    assert!(!events.to_string().contains("arguments"));
    // The cursor names the reply Pi finished with, and the display index
    // shows that reply for the attempt.
    let settled = restarted
        .lock()
        .unwrap()
        .store
        .get(&turn.target)
        .unwrap()
        .unwrap();
    assert_eq!(settled.pi_leaf.as_deref(), Some("00000007"));
    let connection = rusqlite::Connection::open(root.join("chat.sqlite")).unwrap();
    let reply = chat_database::hosted::hosted_rows_for_test(&connection, "a")
        .unwrap()
        .into_iter()
        .find(|row| row.id == turn.target.attempt_id)
        .unwrap();
    assert_eq!(reply.content, "读完了。");

    // The attempt is settled: a later host rebuilds nothing more.
    drop(restarted);
    let again = TurnHost::open(&root.join("turns.sqlite")).unwrap();
    assert_eq!(turns(&again, "a", "pet-chat"), recovered);
}

/// Call notes can reach the host after Pi committed the call's result. A step
/// that holds its result is not renamed, hidden or duplicated by them, the
/// way the operation and execution notes leave it alone.
#[test]
fn a_late_call_note_does_not_rewrite_a_step_that_holds_its_result() {
    let (_directory, root, host) = host();
    let turn = open_turn(&host, &root, "a", "send");
    let mut stream = Stream::new(&turn);
    open_stream(&host, &turn, &mut stream);
    commit(
        &host,
        &turn,
        &mut stream,
        Some("assistant"),
        &["refused", "done"],
        None,
        false,
    );
    // `refused` was never asked for: the error result Pi commits is all the
    // host sees, and nothing names the call.
    commit(
        &host,
        &turn,
        &mut stream,
        Some("toolResult"),
        &[],
        Some("refused"),
        true,
    );
    run_tool(&host, &turn, &mut stream, "done", "read", "operation-task-1");
    let recorded = turns(&host, "a", "pet-chat");
    assert_eq!(
        recorded[0]["events"],
        json!([
            {"kind": "tool", "seq": 1, "toolCallId": "refused", "name": null,
             "operationId": null, "executionId": null, "outcome": "failed", "error": true},
            {"kind": "tool", "seq": 2, "toolCallId": "done", "name": "read",
             "operationId": "operation-task-1", "executionId": "execution-1",
             "outcome": "succeeded", "error": false},
        ])
    );

    // Both call notes arrive late: neither step changes, and neither takes a
    // hidden step of its own.
    ask(&host, &turn, "refused", Some("write"));
    ask(&host, &turn, "done", None);
    assert_eq!(turns(&host, "a", "pet-chat"), recorded);

    // A call the attempt does not know still takes the next place in order,
    // which proves the sequence did not move for the late notes.
    ask(&host, &turn, "extra", Some("edit"));
    commit(
        &host,
        &turn,
        &mut stream,
        Some("toolResult"),
        &[],
        Some("extra"),
        false,
    );
    let mut shown = recorded[0]["events"].as_array().unwrap().clone();
    shown.push(json!({
        "kind": "tool", "seq": 3, "toolCallId": "extra", "name": "edit",
        "operationId": null, "executionId": null, "outcome": "succeeded", "error": false,
    }));
    assert_eq!(turns(&host, "a", "pet-chat")[0]["events"], json!(shown));
}

/// The bundled session worker, a real tool call and the host's own sink: the
/// record must come out in the order the facts reached the host.
#[cfg(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "windows", target_arch = "x86_64")
))]
#[tokio::test]
async fn a_real_tool_turn_is_recorded_in_the_order_it_arrived() {
    use crate::commands::ai::{
        loopback_tests::{serve_requests, sse_headers},
        responses_stream, HostedPiRoute,
    };
    use crate::commands::assistant;
    use std::io::Write;

    let (_directory, root, host) = host();
    let profile = root.join("profile");
    let note = root.join("note.txt");
    std::fs::write(&note, "external read content").unwrap();
    let server = serve_requests(2, move |index, socket| {
        sse_headers(socket);
        let event = |value: serde_json::Value| format!("data: {value}\n\n");
        match index {
            // The model says what it is about to do, then reads the file in the same step.
            0 => {
                let message = json!({"type":"message","id":"msg_step","role":"assistant","status":"completed",
                    "content":[{"type":"output_text","text":"我先读一下。","annotations":[]}]});
                let arguments = json!({"path": note}).to_string();
                let call = json!({"type":"function_call","id":"fc_read","call_id":"call_read","name":"read",
                    "arguments":arguments,"status":"completed"});
                let mut started = call.clone();
                started["arguments"] = json!("");
                let item = |index: u8, item: serde_json::Value| {
                    json!({"type":"response.output_item.added","output_index":index,"item":item})
                };
                let done = |index: u8, item: &serde_json::Value| {
                    json!({"type":"response.output_item.done","output_index":index,"item":item})
                };
                for value in [
                    json!({"type":"response.created","response":{"id":"resp_step","status":"in_progress"}}),
                    item(0, json!({"type":"message","id":"msg_step","role":"assistant","status":"in_progress","content":[]})),
                    json!({"type":"response.output_text.delta","output_index":0,"content_index":0,"delta":"我先读一下。"}),
                    done(0, &message),
                    item(1, started),
                    json!({"type":"response.function_call_arguments.delta","output_index":1,"delta":arguments}),
                    done(1, &call),
                    json!({"type":"response.completed","response":{"id":"resp_step","status":"completed","output":[message, call]}}),
                ] {
                    let _ = write!(socket, "{}", event(value));
                }
            }
            // With the file read, it answers.
            _ => socket
                .write_all(responses_stream("读完了。", true).as_bytes())
                .unwrap(),
        }
    });
    let route: HostedPiRoute = serde_json::from_value(json!({
        "providerId": "openai-compatible",
        "modelId": "fixture-model",
        "apiFormat": "openai-responses",
        "credentialPolicy": "none",
        "baseUrl": server.url,
    }))
    .unwrap();

    let (turn, mut cancel) = open_turn_with_cancel(&host, &root, "a", "read-it");
    let target = turn.target.clone();
    let mut task = assistant::hosted::begin_task_for_test(
        &profile,
        "pet",
        "a",
        &turn.message_id,
        &turn.target.attempt_id,
        "pet-chat",
        &turn.message,
        cancel.clone(),
    )
    .unwrap();
    let task_id = task.hosted_id().to_owned();
    host.lock()
        .unwrap()
        .store
        .set_task(&target, &task_id)
        .unwrap();
    let binding = host
        .session_binding(&turn, task.workspace_path())
        .unwrap();
    let commit = {
        let (host, target) = (Arc::clone(&host), target.clone());
        move |frame: TurnCommit| host.record_commit(&target, &frame)
    };
    let observe = {
        let (host, target) = (Arc::clone(&host), target.clone());
        move |delta: String| host.observe(&target, delta)
    };
    let (activity, tool_call) = host.notes(&target);
    tokio::time::timeout(
        Duration::from_secs(60),
        crate::commands::ai::run_hosted_pi(
            &route,
            &turn,
            crate::commands::ai::HostedPiTurnContext::default(),
            "pet-chat",
            &mut cancel,
            Some(&mut task),
            &observe,
            Some(crate::commands::ai::HostedSession {
                binding,
                commit: &commit,
                activity: Some(&activity),
                tool_call: Some(&tool_call),
            }),
        ),
    )
    .await
    .expect("the turn should finish")
    .unwrap();
    assert!(host.begin_finishing(&target).unwrap().is_none());
    task.finish_hosted("completed").await.unwrap();
    host.finish(&turn, Ok(())).await.unwrap();
    drop(task);

    assert_eq!(turns(&host, "a", "pet-chat")[0]["state"], "succeeded");
    let shown = turns(&host, "a", "pet-chat")[0]["events"].clone();
    let operation = {
        let state = host.lock().unwrap();
        let events = state.store.events("pet", "a").unwrap();
        assert_eq!(events.len(), 2, "{shown}");
        assert!(matches!(events[0].kind, store::EventKind::Reply));
        assert_eq!(events[0].text, "我先读一下。");
        assert_eq!(events[0].prefix, 0);
        assert!(matches!(events[1].kind, store::EventKind::Tool));
        assert_eq!(events[1].name.as_deref(), Some("read"));
        assert_eq!(events[1].outcome.as_deref(), Some("succeeded"));
        assert_eq!(events[1].execution_id.as_deref(), Some("execution-1"));
        events[1].operation_id.clone().unwrap()
    };
    // The step points at the operation the broker recorded for this very call.
    let record = serde_json::to_value(assistant::test_snapshot(&profile, "pet")).unwrap();
    let task = record["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|task| task["id"] == task_id)
        .unwrap();
    assert_eq!(task["operations"].as_array().unwrap().len(), 1);
    assert_eq!(task["operations"][0]["id"], operation.as_str());
    // The reply row keeps the final reply; the text before the tool call is a step.
    let connection = rusqlite::Connection::open(root.join("chat.sqlite")).unwrap();
    let reply = chat_database::hosted::hosted_rows_for_test(&connection, "a")
        .unwrap()
        .into_iter()
        .find(|row| row.id == target.attempt_id)
        .unwrap();
    assert_eq!(reply.content, "读完了。");
    assert_eq!(turns(&host, "a", "main")[0]["reply"], "读完了。");
}
