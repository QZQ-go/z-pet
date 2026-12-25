use super::*;
use crate::commands::{
    ai::WORKER_PROTOCOL_VERSION, chat_database::history_view, skills::SkillsEnv,
};
use rusqlite::Connection;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

const FACT: &str = "第一次的计划：周三 15:00 在青竹书店和林舟确认展架方案，代号青禾 4821。";
const QUESTION: &str = "今天第一次聊天时，我说的计划是什么？";

fn seeded_history(path: &Path) {
    history_view::initialize_test_database(path).unwrap();
    let connection = Connection::open(path).unwrap();
    for index in 1..=5 {
        let id = format!("history-session-{index}");
        let user = format!("history-user-{index}");
        let reply = format!("history-reply-{index}");
        let time = format!("2026-10-10T0{}:00:00.000Z", index - 1);
        let text = match index {
            1 => FACT.to_owned(),
            5 => QUESTION.to_owned(),
            _ => format!("UNSELECTED_SESSION_{index}_PRIVATE_BODY"),
        };
        connection.execute(
            "INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,current_message_id,linear_history,history_revision,title_source)
             VALUES (?1,'今天的计划','history-pet',?2,?2,?3,1,2,'user-renamed')",
            rusqlite::params![id, time, reply],
        ).unwrap();
        connection.execute(
            "INSERT INTO chat_messages (id,session_id,role,content,include_in_ai_history,created_at,sequence)
             VALUES (?1,?2,'user',?3,1,?4,0)",
            rusqlite::params![user, id, text, time],
        ).unwrap();
        connection.execute(
            "INSERT INTO chat_messages (id,session_id,parent_id,role,content,include_in_ai_history,created_at,sequence)
             VALUES (?1,?2,?3,'assistant','收到你的计划。',1,?4,1)",
            rusqlite::params![reply, id, user, time],
        ).unwrap();
    }
    connection.execute_batch(
        "UPDATE chat_sessions SET companion_day='2026-10-10' WHERE id='history-session-1';
         INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,current_message_id,linear_history,history_revision)
         VALUES ('other-session','其他桌宠','other-pet','2026-10-10T00:00:00.000Z','2026-10-10T00:00:00.000Z','other-user',1,1);
         INSERT INTO chat_messages (id,session_id,role,content,include_in_ai_history,created_at,sequence)
         VALUES ('other-user','other-session','user','OTHER_SUITE_PRIVATE_BODY',1,'2026-10-10T00:00:00.000Z',0);
         INSERT INTO chat_meta (key,value,updated_at) VALUES ('active_session_id','history-session-5','2026-10-10T04:00:00.000Z'),
          ('work_session_id:history-pet','history-session-5','2026-10-10T04:00:00.000Z');",
    ).unwrap();
}

#[tokio::test]
async fn actual_pi_worker_uses_native_skill_and_history_brokers_without_database_mutation() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    let database = root.join("chat.sqlite");
    seeded_history(&database);
    let before = fs::read(&database).unwrap();
    let context = history_view::Context::at(
        chrono::DateTime::parse_from_rfc3339("2026-10-10T12:00:00+08:00").unwrap(),
    );
    for mode in ["all", "companion", "none"] {
        let chat = run_history_lookup(&root, &database, &context, "pet-chat", mode).await;
        let quick = run_history_lookup(&root, &database, &context, "pet-quick-input", mode).await;
        assert_eq!(chat, quick);
    }
    assert_eq!(
        before,
        fs::read(&database).unwrap(),
        "history queries must leave the canonical SQLite file byte-identical"
    );
    let connection = Connection::open(&database).unwrap();
    let active: String = connection
        .query_row(
            "SELECT value FROM chat_meta WHERE key='active_session_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(active, "history-session-5");
    let sessions: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM chat_sessions WHERE suite_id='history-pet'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(sessions, 5);
}

async fn run_history_lookup(
    root: &Path,
    database: &Path,
    context: &history_view::Context,
    owner: &str,
    mode: &str,
) -> (Vec<Value>, String) {
    let mut task = begin_task_at(
        &root.join("app"),
        "history-pet",
        &format!("history-loopback-{owner}-{mode}"),
        owner,
        QUESTION,
    )
    .unwrap();
    task.set_test_history(database.to_owned(), context.clone());
    task.set_test_skills_env(SkillsEnv {
        root: root.join("skills-state"),
        builtin_root: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills")),
        global_roots: Vec::new(),
    });
    task.capture_test_skills_snapshot();
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/fixture-history-worker.mjs");
    let mut child = tokio::process::Command::new("node")
        .arg(script)
        .env("ZPET_HISTORY_FIXTURE", mode)
        .env("ZPET_CHAT_DIAGNOSTICS", "off")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
    let ready_line = tokio::time::timeout(std::time::Duration::from_secs(10), output.next_line())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    let ready: Value = serde_json::from_str(&ready_line).unwrap();
    assert_eq!(ready["version"], WORKER_PROTOCOL_VERSION);
    assert_eq!(ready["event"]["type"], "ready");
    let request = json!({
        "version": WORKER_PROTOCOL_VERSION, "model": "history-loopback", "baseUrl": "http://127.0.0.1/v1", "apiKey": "synthetic-history-token",
        "assistantContext": task.capability_context(false, true),
        "fileTools": true, "webSearch": false, "petFeedback": false, "appTools": true,
        "messages": [{"role":"system","content":"Discover applicable skills for the current user's intent."},{"role":"user","content":QUESTION}],
    });
    input
        .write_all(format!("{request}\n").as_bytes())
        .await
        .unwrap();
    let (_sender, mut cancel) = watch::channel(false);
    let mut calls = Vec::new();
    let mut results = Vec::new();
    let mut text = String::new();
    let mut completed = 0;
    tokio::time::timeout(std::time::Duration::from_secs(30), async {
        while let Some(line) = output.next_line().await.unwrap() {
            let frame: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(frame["version"], WORKER_PROTOCOL_VERSION);
            let event = &frame["event"];
            match event["type"].as_str().unwrap() {
                "tool-call" => {
                    let name = event["name"].as_str().unwrap();
                    let arguments = &event["arguments"];
                    calls.push(name.to_owned());
                    let result = if name.starts_with("skills_") {
                        task.authorize_app_tool(name, arguments, &mut cancel)
                            .await
                            .unwrap()
                            .execute_async(&mut cancel)
                            .await
                    } else {
                        assert!(matches!(name, "ls" | "grep" | "read"));
                        assert!(arguments["path"]
                            .as_str()
                            .unwrap()
                            .starts_with("zpet-history:/"));
                        task.authorize(name, arguments, &mut cancel)
                            .await
                            .unwrap()
                            .execute(|| false)
                            .result
                    };
                    assert_eq!(result["ok"], true, "{name}: {result}");
                    assert_eq!(
                        task.state
                            .lock()
                            .unwrap()
                            .tasks
                            .iter()
                            .find(|record| record.id == task.id)
                            .unwrap()
                            .status,
                        "running"
                    );
                    results.push(result.clone());
                    let response =
                        json!({"version":WORKER_PROTOCOL_VERSION,"type":"tool-result","id":event["id"],"result":result});
                    input
                        .write_all(format!("{response}\n").as_bytes())
                        .await
                        .unwrap();
                }
                "text-delta" => text.push_str(event["delta"].as_str().unwrap()),
                "completed" => completed += 1,
                other => panic!("unexpected worker event {other}: {event}"),
            }
        }
    })
    .await
    .expect("synthetic native loopback must finish");
    assert!(child.wait().await.unwrap().success());
    assert_eq!(completed, 1);
    if mode == "none" {
        assert!(calls.is_empty() && results.is_empty());
        assert_eq!(text, "我还需要一点线索。");
        assert_eq!(
            task.state.lock().unwrap().active[&task.id].history_queries,
            0
        );
        task.finish("completed");
        return (results, text);
    }
    if mode == "companion" {
        for result in &results[3..] {
            assert!(result["path"]
                .as_str()
                .unwrap()
                .contains("kind=companion&day=2026-10-10"));
        }
    }
    assert_eq!(
        calls,
        [
            "skills_list",
            "skills_load",
            "skills_read_reference",
            "ls",
            "grep",
            "read"
        ]
    );
    assert!(text.contains("青禾 4821"));
    assert!(
        text.contains("zpet-history:/sessions/history-session-1/messages/history-user-1?revision=")
    );
    assert_eq!(results[0]["externalDiscovery"], false);
    assert_eq!(results[1]["skillId"], "builtin/zpet-guide");
    assert_eq!(results[2]["path"], "references/chat-history.md");
    assert_eq!(results[2]["skillId"], "builtin/zpet-guide");
    assert!(!results[2].to_string().contains("青禾 4821"));
    assert!(!serde_json::to_string(&results)
        .unwrap()
        .contains("UNSELECTED_SESSION_"));
    assert!(!serde_json::to_string(&results)
        .unwrap()
        .contains("OTHER_SUITE_PRIVATE_BODY"));
    task.finish("completed");
    let audit = serde_json::to_string(&snapshot_of(&task.state.lock().unwrap())).unwrap();
    assert!(!audit.contains("青禾 4821"));
    (results, text)
}
