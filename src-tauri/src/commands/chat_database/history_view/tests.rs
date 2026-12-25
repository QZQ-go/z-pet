use rusqlite::params;
use std::path::PathBuf;

use super::super::{
    connection::initialize_chat_database_at_path,
    messages::{append_chat_message, update_chat_message_content},
    sessions::{create_chat_session, delete_chat_session},
    tests::{chat_create_session_input, create_test_root},
    ChatAppendMessageInput, ChatUpdateMessageContentInput,
};
use super::*;

struct Fixture {
    root: PathBuf,
    path: PathBuf,
    connection: Connection,
    context: Context,
}

impl Fixture {
    fn new() -> Self {
        let root = create_test_root().canonicalize().unwrap();
        let path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&path).unwrap();
        let connection = Connection::open(&path).unwrap();
        let context =
            Context::at(DateTime::parse_from_rfc3339("2026-10-10T12:00:00+08:00").unwrap());
        Self {
            root,
            path,
            connection,
            context,
        }
    }

    fn session(&mut self, id: &str, suite: Option<&str>) {
        create_chat_session(
            &mut self.connection,
            &chat_create_session_input(
                Some(id),
                Some("Same title"),
                suite,
                "2026-10-09T01:00:00.000Z",
            ),
        )
        .unwrap();
    }

    fn message(&mut self, session: &str, id: &str, time: &str, text: &str, history: bool) {
        let parent = self
            .connection
            .query_row(
                "SELECT current_message_id FROM chat_sessions WHERE id = ?1",
                [session],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap();
        append_chat_message(
            &mut self.connection,
            &ChatAppendMessageInput {
                expected_history_revision: None,
                id: Some(id.into()),
                session_id: session.into(),
                parent_id: parent,
                role: if id.starts_with('a') {
                    "assistant".into()
                } else {
                    "user".into()
                },
                content: text.into(),
                include_in_ai_history: Some(history),
                created_at: Some(time.into()),
                metadata: None,
                attachments: None,
            },
        )
        .unwrap();
    }

    fn call(&self, name: &str, args: Value) -> Value {
        let request = Request::parse(name, &args)
            .unwrap_or_else(|error| panic!("{name} {args}: {error}"));
        execute(&self.path, "pet", &request, &self.context, &|| false)
    }

    fn list(&self) -> Value {
        self.call("ls", json!({"path": PREFIX}))
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        // Windows cannot remove the fixture while SQLite retains its file handle.
        if let Ok(empty) = Connection::open_in_memory() {
            drop(std::mem::replace(&mut self.connection, empty));
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn first_path(result: &Value, field: &str) -> String {
    result[field]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry.get("nextPage").is_none())
        .unwrap()["path"]
        .as_str()
        .unwrap()
        .into()
}

fn continuation_path(result: &Value, field: &str) -> Option<String> {
    result[field]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["nextPage"] == true)
        .map(|entry| entry["path"].as_str().unwrap().into())
}

#[test]
fn parses_only_finite_read_only_namespace_and_supported_arguments() {
    for path in [
        "/tmp/chat.sqlite",
        "zpet-history://sessions",
        "zpet-history:/sessions/../messages/x",
        "zpet-history:/sessions/%2Fetc",
        "zpet-history:/sessions?from=2026-13-01",
        "zpet-history:/sessions?from=2026-10-10&from=2026-10-10",
        "zpet-history:/sessions?page=1",
        "zpet-history:/sessions?sql=SELECT",
        "zpet-history:/sessions?kind=unknown",
        "zpet-history:/sessions?day=2026-10-10",
        "zpet-history:/sessions?kind=work&day=2026-10-10",
        "zpet-history:/sessions?kind=companion&day=2026-02-30",
        "zpet-history:/sessions?kind=companion&day=2026-10-10&from=2026-10-10",
    ] {
        assert!(
            Request::parse("read", &json!({"path": path})).is_err(),
            "{path}"
        );
    }
    for name in ["write", "edit", "bash", "read_text_file", "find"] {
        assert_eq!(
            Request::parse(name, &json!({"path": PREFIX})).unwrap_err(),
            "history-unsupported-operation"
        );
    }
    for args in [
        json!({"path": PREFIX,"scope":PREFIX}),
        json!({"path":PREFIX,"pattern":"x","glob":"*"}),
        json!({"path":PREFIX,"pattern":"x","context":1}),
        json!({"path":PREFIX,"pattern":"x","ignoreCase":"yes"}),
        json!({"path":PREFIX,"pattern":".*"}),
    ] {
        assert!(Request::parse("grep", &args).is_err());
    }
    assert!(Request::parse(
        "ls",
        &json!({"path": "zpet-history:/sessions?from=2026-10-09&to=2026-10-10"})
    )
    .is_ok());
}

#[test]
fn local_day_first_user_order_suite_isolation_cross_midnight_and_origins() {
    let mut fixture = Fixture::new();
    for (session, suite) in [
        ("early", Some("pet")),
        ("later", Some("pet")),
        ("other", Some("other")),
        ("legacy", None),
        ("archived", Some("pet")),
        ("copied", Some("pet")),
        ("errors", Some("pet")),
    ] {
        fixture.session(session, suite);
    }
    fixture.message(
        "early",
        "u-prev",
        "2026-10-09T15:59:59.000Z",
        "yesterday",
        true,
    );
    fixture.message(
        "early",
        "a-early",
        "2026-10-09T16:00:00.000Z",
        "assistant starts local day",
        true,
    );
    fixture.message(
        "early",
        "u-early",
        "2026-10-09T16:01:00.000Z",
        "early user plan",
        true,
    );
    fixture.message(
        "later",
        "u-later",
        "2026-10-09T16:02:00.000Z",
        "later user plan",
        true,
    );
    for session in ["other", "legacy", "archived", "copied", "errors"] {
        fixture.message(
            session,
            &format!("u-{session}"),
            "2026-10-09T16:00:00.000Z",
            "private",
            session != "errors",
        );
    }
    fixture
        .connection
        .execute(
            "UPDATE chat_sessions SET archived_at = '2026-10-10T00:00:00Z' WHERE id = 'archived'",
            [],
        )
        .unwrap();
    fixture.connection.execute("UPDATE chat_messages SET origin_session_id = 'early', origin_message_id = 'u-early' WHERE session_id = 'copied'", []).unwrap();
    let result = fixture.list();
    assert_eq!(result["ok"], true, "{result}");
    let entries = result["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0]["sessionId"], "early");
    assert_eq!(entries[0]["firstMessageAt"], "2026-10-10T00:01:00+08:00");
    assert_eq!(entries[0]["messageCount"], 3);
    assert_eq!(entries[1]["sessionId"], "later");
    let selected = fixture.call("read", json!({"path":entries[0]["path"]}));
    assert_eq!(selected["totalLines"], 2);
    assert!(!selected["content"].as_str().unwrap().contains("yesterday"));
    let search = fixture.call(
        "grep",
        json!({"path":PREFIX,"pattern":"private","literal":true}),
    );
    assert_eq!(search["matches"], json!([]));
}

#[test]
fn unfinished_legacy_replies_are_excluded_even_with_history_flag_enabled() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", "question", true);
    for status in [
        "streaming",
        "cancelled",
        "failed",
        "interrupted",
        "completed",
    ] {
        let id = format!("a-{status}");
        fixture.message("s", &id, "2026-10-10T01:00:00.000Z", "reply text", true);
        fixture
            .connection
            .execute(
                "UPDATE chat_messages SET status = ?1 WHERE id = ?2",
                params![status, id],
            )
            .unwrap();
    }
    let sessions = fixture.list();
    assert_eq!(sessions["entries"][0]["messageCount"], 2);
    let messages = fixture.call("read", json!({"path": sessions["entries"][0]["path"]}));
    let content = messages["content"].as_str().unwrap();
    assert!(content.contains("a-completed"), "{messages}");
    for status in ["streaming", "cancelled", "failed", "interrupted"] {
        assert!(!content.contains(&format!("a-{status}")));
    }
    let search = fixture.call(
        "grep",
        json!({"path": PREFIX, "pattern": "reply text", "literal": true}),
    );
    assert_eq!(search["matches"].as_array().unwrap().len(), 1, "{search}");
    let count: i64 = fixture
        .connection
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 6);
}

#[test]
fn stable_bounded_pages_can_be_read_without_skipping_same_time_sessions() {
    let mut fixture = Fixture::new();
    for index in 0..25 {
        let session = format!("s-{index:02}");
        fixture.session(&session, Some("pet"));
        fixture.message(
            &session,
            &format!("u-{index}"),
            "2026-10-10T01:00:00.000Z",
            "one record",
            true,
        );
    }
    let mut page = fixture.list();
    let mut ids = Vec::new();
    loop {
        assert!(fits(&page), "{page}");
        for entry in page["entries"].as_array().unwrap() {
            if let Some(id) = entry["sessionId"].as_str() {
                ids.push(id.to_string());
            }
        }
        match continuation_path(&page, "entries") {
            Some(path) => page = fixture.call("read", json!({"path":path})),
            None => break,
        }
    }
    assert_eq!(
        ids,
        (0..25)
            .map(|index| format!("s-{index:02}"))
            .collect::<Vec<_>>()
    );
}

#[test]
fn long_unicode_message_continues_by_logical_line_and_mutations_expire_locators() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    let text = "你好😀\n".repeat(4_000);
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", &text, true);
    let search = fixture.call(
        "grep",
        json!({"path":PREFIX,"pattern":"你好","literal":true}),
    );
    let path = first_path(&search, "matches");
    let first = fixture.call("read", json!({"path":path}));
    assert!(fits(&first));
    assert_eq!(first["totalLines"], 41);
    assert_eq!(first["truncated"], true);
    let offset = first["nextOffset"].as_u64().unwrap();
    let second = fixture.call("read", json!({"path":path,"offset":offset,"limit":2}));
    assert!(fits(&second));
    assert_eq!(second["ok"], true);
    assert!(second["content"].as_str().unwrap().contains("你好😀\\n"));
    assert_eq!(second["content"].as_str().unwrap().lines().count(), 2);
    update_chat_message_content(
        &mut fixture.connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: None,
            session_id: "s".into(),
            message_id: "u".into(),
            content: "changed".into(),
            include_in_ai_history: None,
            updated_at: Some("2026-10-10T01:00:00.000Z".into()),
            metadata: None,
        },
    )
    .unwrap();
    assert_eq!(
        fixture.call("read", json!({"path":path,"offset":offset}))["code"],
        "history-expired"
    );
}

#[test]
fn session_read_is_at_most_six_messages_and_excludes_non_history_and_old_tails() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    for index in 0..12 {
        fixture.message(
            "s",
            &format!("u-{index}"),
            "2026-10-10T01:00:00.000Z",
            "short",
            index != 3,
        );
    }
    let path = first_path(&fixture.list(), "entries");
    let result = fixture.call("read", json!({"path":path}));
    assert_eq!(result["totalLines"], 11);
    let lines = result["content"]
        .as_str()
        .unwrap()
        .lines()
        .collect::<Vec<_>>();
    assert!(lines.len() <= 6);
    assert!(result["truncated"].as_bool().unwrap());
    assert!(!lines.iter().any(|line| line.contains("u-3\"")));
    fixture
        .connection
        .execute(
            "UPDATE chat_sessions SET current_message_id = 'u-2' WHERE id = 's'",
            [],
        )
        .unwrap();
    assert_eq!(
        fixture.call("read", json!({"path":path}))["code"],
        "history-expired"
    );
    let new_path = first_path(&fixture.list(), "entries");
    let result = fixture.call("read", json!({"path":new_path}));
    assert_eq!(result["totalLines"], 3);
}

#[test]
fn search_case_folding_regex_paginated_hits_and_scanning_deep_long_content() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    for index in 0..15 {
        let text = if index == 0 {
            format!("{}Goal: 上海计划", "前".repeat(100_000))
        } else {
            "Goal: 上海计划".into()
        };
        fixture.message(
            "s",
            &format!("u-{index:02}"),
            "2026-10-10T01:00:00.000Z",
            &text,
            true,
        );
    }
    let mut result = fixture.call(
        "grep",
        json!({"path":PREFIX,"pattern":"goal:.*计划","ignoreCase":true,"limit":2}),
    );
    let mut ids = Vec::new();
    loop {
        assert!(fits(&result), "{result}");
        for entry in result["matches"].as_array().unwrap() {
            if let Some(id) = entry["messageId"].as_str() {
                ids.push(id.to_string());
            }
        }
        match continuation_path(&result, "matches") {
            Some(path) => result = fixture.call("read", json!({"path":path})),
            None => break,
        }
    }
    assert_eq!(
        ids,
        (0..15)
            .map(|index| format!("u-{index:02}"))
            .collect::<Vec<_>>()
    );
}

#[test]
fn search_stops_before_a_window_exceeds_the_scan_budget_and_resumes_without_skipping() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    for index in 0..34 {
        let text = if index == 33 {
            format!("{}needle", "x".repeat(7_900))
        } else {
            "x".repeat(7_900)
        };
        fixture.message(
            "s",
            &format!("u-{index:02}"),
            "2026-10-10T01:00:00.000Z",
            &text,
            true,
        );
    }
    let first = fixture.call(
        "grep",
        json!({"path":PREFIX,"pattern":"needle","literal":true}),
    );
    assert_eq!(first["ok"], true, "{first}");
    assert_eq!(first["matches"].as_array().unwrap().len(), 1);
    let next = continuation_path(&first, "matches").unwrap();
    assert!(next.contains("page=33"), "{next}");
    let resumed = fixture.call("read", json!({"path":next}));
    assert_eq!(resumed["ok"], true, "{resumed}");
    assert_eq!(resumed["matches"][0]["messageId"], "u-33");
    assert_eq!(resumed["truncated"], false);
}

#[test]
fn readonly_queries_do_not_create_migrate_or_change_active_history_across_reopen() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", "synthetic", true);
    fixture.connection.execute("INSERT OR REPLACE INTO chat_meta(key,value,updated_at) VALUES ('active_session_id','s','now')", []).unwrap();
    let before = std::fs::read(&fixture.path).unwrap();
    let path = first_path(&fixture.list(), "entries");
    let first = fixture.call("read", json!({"path":path}));
    let second = fixture.call("read", json!({"path":path}));
    assert_eq!(first, second);
    assert_eq!(std::fs::read(&fixture.path).unwrap(), before);
    let active: String = fixture
        .connection
        .query_row(
            "SELECT value FROM chat_meta WHERE key = 'active_session_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(active, "s");
    let missing = fixture.root.join("absent").join("chat.sqlite");
    let request = Request::parse("ls", &json!({"path":PREFIX})).unwrap();
    assert_eq!(
        execute(&missing, "pet", &request, &fixture.context, &|| false)["code"],
        "history-unavailable"
    );
    assert!(!missing.parent().unwrap().exists());
    let old = fixture.root.join("old.sqlite");
    Connection::open(&old).unwrap();
    assert_eq!(
        execute(&old, "pet", &request, &fixture.context, &|| false)["code"],
        "history-schema-unavailable"
    );
    assert_eq!(
        execute(&fixture.path, "pet", &request, &fixture.context, &|| true)["code"],
        "cancelled"
    );
}

#[cfg(unix)]
#[test]
fn refuses_symlink_and_hardlinked_databases() {
    let fixture = Fixture::new();
    let linked = fixture.root.join("link.sqlite");
    std::os::unix::fs::symlink(&fixture.path, &linked).unwrap();
    let request = Request::parse("ls", &json!({"path":PREFIX})).unwrap();
    assert_eq!(
        execute(&linked, "pet", &request, &fixture.context, &|| false)["code"],
        "history-unavailable"
    );
    std::fs::remove_file(&linked).unwrap();
    std::fs::hard_link(&fixture.path, &linked).unwrap();
    assert_eq!(
        execute(&fixture.path, "pet", &request, &fixture.context, &|| false)["code"],
        "history-unavailable"
    );
}

#[cfg(windows)]
#[test]
fn refuses_windows_junction_ancestor_without_following_its_database() {
    let fixture = Fixture::new();
    let junction = fixture.root.join("junction");
    let target = fixture.root.join("target");
    std::fs::create_dir(&target).unwrap();
    let linked_database = target.join("chat.sqlite");
    std::fs::copy(&fixture.path, &linked_database).unwrap();
    let output = std::process::Command::new("cmd.exe")
        .args(["/d", "/c", "mklink", "/J"])
        .arg(&junction)
        .arg(&target)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let before = std::fs::read(&linked_database).unwrap();
    let request = Request::parse("ls", &json!({"path":PREFIX})).unwrap();
    let result = execute(
        &junction.join("chat.sqlite"),
        "pet",
        &request,
        &fixture.context,
        &|| false,
    );
    std::fs::remove_dir(&junction).unwrap();
    assert_eq!(result["code"], "history-unavailable");
    assert_eq!(std::fs::read(&linked_database).unwrap(), before);
}

#[test]
fn deleted_and_recreated_identity_expires_same_timestamp_same_length_locator() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", "first", true);
    let path = first_path(&fixture.list(), "entries");
    update_chat_message_content(
        &mut fixture.connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: None,
            session_id: "s".into(),
            message_id: "u".into(),
            content: "other".into(),
            include_in_ai_history: None,
            updated_at: Some("2026-10-10T01:00:00.000Z".into()),
            metadata: None,
        },
    )
    .unwrap();
    assert_eq!(
        fixture.call("read", json!({"path":path}))["code"],
        "history-expired"
    );
    let updated_path = first_path(&fixture.list(), "entries");
    delete_chat_session(&mut fixture.connection, "s").unwrap();
    assert_eq!(
        fixture.call("read", json!({"path":updated_path}))["code"],
        "history-expired"
    );
    fixture.session("s", Some("pet"));
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", "other", true);
    assert_eq!(
        fixture.call("read", json!({"path":updated_path}))["code"],
        "history-expired"
    );
}

#[test]
fn dated_branch_locators_exclude_copies_but_message_locators_report_source_identity() {
    let mut fixture = Fixture::new();
    fixture.session("branch", Some("pet"));
    fixture.message(
        "branch",
        "u-copy",
        "2026-10-10T00:00:00.000Z",
        "copied fact",
        true,
    );
    fixture.message(
        "branch",
        "u-new",
        "2026-10-10T01:00:00.000Z",
        "new fact",
        true,
    );
    fixture.connection.execute("UPDATE chat_messages SET origin_session_id = 'original', origin_message_id = 'source-message' WHERE id = 'u-copy'", []).unwrap();
    fixture.connection.execute("UPDATE chat_sessions SET forked_from_session_id = 'original', forked_from_message_id = 'source-message' WHERE id = 'branch'", []).unwrap();
    let list = fixture.list();
    let path = first_path(&list, "entries");
    assert_eq!(list["entries"][0]["forkedFrom"]["sessionId"], "original");
    let selected = fixture.call("read", json!({"path":path}));
    assert_eq!(selected["totalLines"], 1);
    assert!(!selected["content"]
        .as_str()
        .unwrap()
        .contains("copied fact"));
    let scoped = fixture.call(
        "grep",
        json!({"path":path,"pattern":"copied","literal":true}),
    );
    assert_eq!(scoped["matches"], json!([]));
    let stripped = path.split_once('&').unwrap().0;
    assert_eq!(
        fixture.call("read", json!({"path":stripped}))["code"],
        "history-expired"
    );
    let unscoped = "zpet-history:/sessions/branch";
    let source = fixture.call(
        "grep",
        json!({"path":unscoped,"pattern":"copied","literal":true}),
    );
    assert_eq!(source["matches"][0]["origin"]["sessionId"], "original");
    let message_path = first_path(&source, "matches");
    let message = fixture.call("read", json!({"path":message_path}));
    assert!(message["content"]
        .as_str()
        .unwrap()
        .contains("source-message"));
}

#[test]
fn companion_day_reads_one_local_date_of_the_main_chat_and_binds_every_locator_to_its_scope() {
    let mut fixture = Fixture::new();
    for (id, suite) in [
        ("work", Some("pet")),
        ("daily", Some("pet")),
        ("other", Some("other")),
        ("legacy", None),
    ] {
        fixture.session(id, suite);
        fixture.message(
            id,
            &format!("u-{id}"),
            "2026-10-09T15:59:59Z",
            &format!("fact {id}"),
            true,
        );
        fixture.message(
            id,
            &format!("a-{id}"),
            "2026-10-09T16:00:01Z",
            &format!("fact reply {id}"),
            true,
        );
    }
    fixture
        .connection
        .execute(
            "UPDATE chat_sessions SET companion_day='2026-10-09' WHERE id IN ('daily', 'other')",
            [],
        )
        .unwrap();
    let before = std::fs::read(&fixture.path).unwrap();
    let scope = "zpet-history:/sessions?kind=companion&day=2026-10-09";
    let list = fixture.call("ls", json!({"path":scope}));
    let entries = list["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0]["kind"], "companion");
    // The main chat is one session: results name its kind, never a shard day.
    assert!(entries[0].get("day").is_none());
    assert_eq!(entries[0]["sessionId"], "daily");
    assert_eq!(entries[0]["firstMessageAt"], "2026-10-09T23:59:59+08:00");
    let session = first_path(&list, "entries");
    // A day narrows the main chat's messages by their local time.
    let fragment = fixture.call("read", json!({"path":session}));
    assert_eq!(fragment["totalLines"], 1);
    let search = fixture.call("grep", json!({"path":scope,"pattern":"fact"}));
    let matches = search["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0]["messageId"], "u-daily");
    assert_eq!(matches[0]["kind"], "companion");
    assert!(matches[0].get("day").is_none());
    let message = first_path(&search, "matches");
    let answer = fixture.call("read", json!({"path":message}));
    assert!(answer["content"].as_str().unwrap().contains("fact daily"));
    for path in [session, message] {
        assert!(path.contains("kind=companion&day=2026-10-09"));
        for changed in [
            path.replace("2026-10-09", "2026-10-10"),
            path.replace("kind=companion&day=2026-10-09", "kind=work"),
        ] {
            assert_eq!(
                fixture.call("read", json!({"path":changed}))["code"],
                "history-expired"
            );
        }
    }
    // The reply that finished after midnight belongs to the next day.
    let next_day = fixture.call(
        "grep",
        json!({"path":"zpet-history:/sessions?kind=companion&day=2026-10-10","pattern":"fact"}),
    );
    let matches = next_day["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0]["messageId"], "a-daily");
    // A time range reads the same main chat across both days.
    let by_time = fixture.call(
        "grep",
        json!({"path":"zpet-history:/sessions?kind=companion&from=2026-10-09&to=2026-10-10","pattern":"fact"}),
    );
    let matches = by_time["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 2);
    assert_eq!(matches[0]["messageId"], "u-daily");
    assert_eq!(matches[1]["messageId"], "a-daily");
    let work = fixture.call(
        "grep",
        json!({"path":"zpet-history:/sessions?kind=work","pattern":"fact"}),
    );
    let matches = work["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0]["kind"], "work");
    assert_eq!(matches[0]["messageId"], "a-work");
    assert_eq!(std::fs::read(&fixture.path).unwrap(), before);
}

#[test]
fn today_first_user_precedes_earlier_assistant_only_crossday_session() {
    let mut fixture = Fixture::new();
    fixture.session("assistant-only", Some("pet"));
    fixture.session("user-today", Some("pet"));
    fixture.message(
        "assistant-only",
        "u-yesterday",
        "2026-10-09T15:00:00.000Z",
        "previous local day",
        true,
    );
    fixture.message(
        "assistant-only",
        "a-midnight",
        "2026-10-09T16:00:00.000Z",
        "early assistant continuation",
        true,
    );
    fixture.message(
        "user-today",
        "u-today",
        "2026-10-09T17:00:00.000Z",
        "first actual user today",
        true,
    );
    let list = fixture.list();
    assert_eq!(list["entries"][0]["sessionId"], "user-today");
    assert_eq!(list["entries"][0]["hasUserMessageInRange"], true);
    assert_eq!(
        list["entries"][0]["firstMessageAt"],
        "2026-10-10T01:00:00+08:00"
    );
    assert_eq!(list["entries"][1]["sessionId"], "assistant-only");
    assert_eq!(list["entries"][1]["hasUserMessageInRange"], false);
}

#[test]
fn archived_and_deleted_session_and_message_locators_are_expired() {
    let mut fixture = Fixture::new();
    fixture.session("s", Some("pet"));
    fixture.message("s", "u", "2026-10-10T01:00:00.000Z", "archive fact", true);
    let session_path = first_path(&fixture.list(), "entries");
    let message_path = first_path(
        &fixture.call(
            "grep",
            json!({"path":PREFIX,"pattern":"archive","literal":true}),
        ),
        "matches",
    );
    fixture
        .connection
        .execute(
            "UPDATE chat_sessions SET archived_at = '2026-10-10T02:00:00Z' WHERE id = 's'",
            [],
        )
        .unwrap();
    for path in [&session_path, &message_path] {
        assert_eq!(
            fixture.call("read", json!({"path":path}))["code"],
            "history-expired"
        );
    }
    delete_chat_session(&mut fixture.connection, "s").unwrap();
    for path in [&session_path, &message_path] {
        assert_eq!(
            fixture.call("read", json!({"path":path}))["code"],
            "history-expired"
        );
    }
}
