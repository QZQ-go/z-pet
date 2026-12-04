//! Native tool-loop tests. Ignored acceptance cases also use the bundled SDK
//! and loopback provider after `npm run build:pi`.
use super::*;
use crate::commands::{ai::pi_runtime, assistant};
use serde_json::Value;
use std::{
    fs,
    io::{Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::ipc::InvokeResponseBody;

#[cfg(any(target_os = "macos", windows))]
mod daily_tools;
#[cfg(any(target_os = "macos", windows))]
mod process_sessions;

#[tokio::test]
async fn natural_language_project_question_lists_then_loads_bundled_guide() {
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let question = "为什么你找不到我的 skill？";
    assert!(!question.contains('$'));
    let mut guard =
        assistant::begin_task_at(&app, "guide-pet", "guide-question", "pet-chat", question)
            .unwrap();
    guard.set_test_skills_env(crate::commands::skills::SkillsEnv {
        root: app.join("skills"),
        builtin_root: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills")),
        global_roots: Vec::new(),
    });
    let stream = pi_transport::tests::skill_guide_fixture(question).await;
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(15),
        forward_stream(
            &mut cancel,
            &channel,
            "guide-question",
            stream,
            Some(&mut guard),
        ),
    )
    .await
    .expect("project guide tool-loop timeout")
    .unwrap();
    guard.finish("completed");
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "guide-pet")).unwrap();
    let task = &snapshot["tasks"][0];
    assert_eq!(task["id"], "guide-question");
    assert_eq!(task["status"], "completed");
    assert!(task["approval"].is_null());
    assert!(task["hostRequest"].is_null());
    let operations = task["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 3);
    assert_eq!(operations[0]["tool"], "skills_list");
    assert_eq!(operations[1]["tool"], "skills_load");
    assert_eq!(operations[2]["tool"], "skills_read_reference");
    assert!(operations.iter().all(|operation| operation["ok"] == true));
    assert!(!snapshot.to_string().contains("off by default"));
    let mut emitted = Vec::new();
    while let Ok(event) = events.try_recv() {
        emitted.push(event);
    }
    let types: Vec<_> = emitted
        .iter()
        .map(|event| event["type"].as_str().unwrap())
        .collect();
    assert_eq!(
        types,
        [
            "chat-execution-started",
            "chat-execution-ended",
            "chat-execution-started",
            "chat-execution-ended",
            "chat-execution-started",
            "chat-execution-ended",
            "text-delta",
            "completed"
        ]
    );
    assert!(emitted
        .iter()
        .filter(|event| event["type"] == "chat-execution-ended")
        .all(|event| event["outcome"] == "succeeded"));
    let answer: Value = serde_json::from_str(emitted[6]["delta"].as_str().unwrap()).unwrap();
    assert_eq!(answer["question"], question);
    assert_eq!(answer["skillId"], "builtin/zpet-guide");
    assert_eq!(answer["externalDiscovery"], false);
    assert_eq!(answer["bodyTruncated"], false);
    assert_eq!(answer["fingerprint"].as_str().unwrap().len(), 64);
    assert!(answer["answer"]
        .as_str()
        .unwrap()
        .contains("off by default"));
    assert!(answer["answer"]
        .as_str()
        .unwrap()
        .contains("~/.agents/skills"));
}

struct Provider {
    base: String,
    requests: Arc<Mutex<Vec<Value>>>,
    stopped: Arc<AtomicBool>,
    thread: Option<thread::JoinHandle<()>>,
}

impl Provider {
    fn start(notes: PathBuf, denied: bool) -> Self {
        Self::start_mode(notes, denied, false, false)
    }

    fn start_mode(notes: PathBuf, denied: bool, general: bool, search: bool) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        listener.set_nonblocking(true).unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let captured = requests.clone();
        let stopped = Arc::new(AtomicBool::new(false));
        let stop = stopped.clone();
        let thread = thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                let (mut socket, _) = match listener.accept() {
                    Ok(socket) => socket,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                        continue;
                    }
                    Err(error) => panic!("fixture accept: {error}"),
                };
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut bytes = Vec::new();
                let body_start = loop {
                    let mut chunk = [0; 4096];
                    let count = socket.read(&mut chunk).unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&chunk[..count]);
                    if let Some(at) = bytes.windows(4).position(|part| part == b"\r\n\r\n") {
                        break at + 4;
                    }
                };
                let headers = String::from_utf8_lossy(&bytes[..body_start]).to_lowercase();
                assert!(headers.starts_with("post /v1/chat/completions "));
                assert!(headers.contains("authorization: bearer fixture-key"));
                let length: usize = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length:"))
                    .unwrap()
                    .trim()
                    .parse()
                    .unwrap();
                while bytes.len() < body_start + length {
                    let mut chunk = [0; 4096];
                    let count = socket.read(&mut chunk).unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&chunk[..count]);
                }
                let request: Value =
                    serde_json::from_slice(&bytes[body_start..body_start + length]).unwrap();
                assert_eq!(request["tools"].as_array().unwrap().len(), 13);
                let mut requests = captured.lock().unwrap();
                let turn = requests.len();
                requests.push(request.clone());
                drop(requests);
                let tools: Vec<Value> = request["messages"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter(|message| message["role"] == "tool")
                    .map(|message| {
                        let text = message["content"].as_str().unwrap();
                        // Pi serializes failed tool executions as an error text block.
                        if denied && text == "permission-denied" {
                            json!({"ok":false,"code":text})
                        } else {
                            serde_json::from_str(text)
                                .unwrap_or_else(|error| panic!("tool message {message}: {error}"))
                        }
                    })
                    .collect();
                let call = if search {
                    match turn {
                        0 | 1 => Some((
                            "web_search",
                            json!({"query":format!("Tauri official docs {turn}"),"numResults":3}),
                        )),
                        _ => {
                            assert_eq!(tools.len(), 2);
                            assert!(tools.iter().all(|result| result["provider"] == "exa"
                                && result["sources"][0]["url"] == "https://v2.tauri.app/start/"
                                && result["retrievedAt"].is_u64()));
                            None
                        }
                    }
                } else if general {
                    general_tool_call(turn, &notes)
                } else if denied && turn > 0 {
                    assert_eq!(tools[0]["ok"], false);
                    None
                } else {
                    match turn {
                        0 => Some(("list_directory", json!({"path":notes,"scope":notes}))),
                        1 => Some((
                            "read_text_file",
                            json!({"path":notes.join("运维.md"),"scope":notes}),
                        )),
                        2 => Some((
                            "search_text",
                            json!({"path":notes,"scope":notes,"query":"Windows"}),
                        )),
                        3 => Some((
                            "create_text_file",
                            json!({"path":"Windows 摘要.md","content":"# Windows 摘要\n已核对隔离运维记录。\n"}),
                        )),
                        4 => {
                            let hash = tools
                                .iter()
                                .find_map(|result| result["hash"].as_str())
                                .expect("native read hash");
                            Some((
                                "update_text_file",
                                json!({"path":notes.join("运维.md"),"content":"# Windows\n原始记录。\n\n已核对。\n","expectedHash":hash}),
                            ))
                        }
                        _ => None,
                    }
                };
                let (delta, finish) = match call {
                    Some((name, args)) => (
                        json!({"tool_calls":[{"index":0,"id":format!("call-{turn}"),"type":"function","function":{"name":name,"arguments":args.to_string()}}]}),
                        "tool_calls",
                    ),
                    None => (
                        json!({"content":if denied {"访问被拒绝，任务停止。"} else if search {"查到官方文档：[Tauri](https://v2.tauri.app/start/)。"} else if general {"重命名已验证，JSON 成果已保存；一条命令失败后已继续完成验证。"} else {"摘要已保存，原记录已更新并保留备份。"}}),
                        "stop",
                    ),
                };
                let body = format!(
                    "data: {}\n\ndata: {}\n\ndata: [DONE]\n\n",
                    json!({"choices":[{"delta":delta,"finish_reason":null}]}),
                    json!({"choices":[{"delta":{},"finish_reason":finish}]})
                );
                let response = format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
                // Cancelling the approval may close the worker's provider connection.
                let _ = socket.write_all(response.as_bytes());
            }
        });
        Self {
            base,
            requests,
            stopped,
            thread: Some(thread),
        }
    }
}

impl Drop for Provider {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        let result = self.thread.take().unwrap().join();
        if !thread::panicking() {
            result.unwrap();
        }
    }
}

fn general_tool_call(turn: usize, notes: &Path) -> Option<(&'static str, Value)> {
    match turn {
        0 => Some(("ls", json!({"path":notes,"scope":notes}))),
        1 => Some((
            "read",
            json!({"path":notes.join("未命名 笔记.md"),"scope":notes}),
        )),
        2 => Some((
            "bash",
            json!({"cwd":notes,"command":if cfg!(windows) {
                "if (Test-Path -LiteralPath 'OMEN 硬件配置.md') { throw 'destination exists' }; Move-Item -LiteralPath '未命名 笔记.md' -Destination 'OMEN 硬件配置.md'; if (Test-Path -LiteralPath '未命名 笔记.md') { throw 'source remains' }; Get-Content -LiteralPath 'OMEN 硬件配置.md' -Encoding UTF8"
            } else { "test ! -e 'OMEN 硬件配置.md' && mv '未命名 笔记.md' 'OMEN 硬件配置.md' && test ! -e '未命名 笔记.md' && cat 'OMEN 硬件配置.md'" }}),
        )),
        3 => Some((
            "find",
            json!({"path":notes,"pattern":"**/*.md","scope":notes}),
        )),
        4 => Some((
            "grep",
            json!({"path":notes,"pattern":"i7-[0-9]+HX","scope":notes}),
        )),
        5 => Some((
            "write",
            json!({"path":"成果/硬件.json","content":"{\"status\":\"draft\"}\n"}),
        )),
        6 => Some((
            "edit",
            json!({"path":"成果/硬件.json","edits":[{"oldText":"draft","newText":"verified"}]}),
        )),
        7 => Some((
            "bash",
            json!({"cwd":notes,"command":if cfg!(windows) { "[Console]::Error.WriteLine('expected fixture failure'); exit 7" } else { "printf 'expected fixture failure' >&2; exit 7" }}),
        )),
        8 => Some((
            "bash",
            json!({"cwd":notes,"command":if cfg!(windows) { "if (!(Test-Path -LiteralPath 'OMEN 硬件配置.md') -or (Test-Path -LiteralPath '未命名 笔记.md')) { throw 'rename failed' }; Write-Output 'rename verified'" } else { "test -f 'OMEN 硬件配置.md' && test ! -e '未命名 笔记.md' && printf 'rename verified'" }}),
        )),
        _ => None,
    }
}

#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
#[ignore = "acceptance: bundled Pi resources and platform command runner; isolated files only"]
async fn bundled_worker_seven_tools_rename_and_command_failure() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let root = std::env::temp_dir().join(format!(
        "zpet-pi-operations-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let notes = root.join("external notes");
    let app = root.join("app");
    fs::create_dir_all(&notes).unwrap();
    fs::create_dir_all(&app).unwrap();
    let notes = notes.canonicalize().unwrap();
    let app = app.canonicalize().unwrap();
    let original = "# OMEN\ni7-14650HX / RTX4060 / 32GB\n";
    fs::write(notes.join("未命名 笔记.md"), original).unwrap();
    let provider = Provider::start_mode(notes.clone(), false, true, false);
    let mut guard = assistant::begin_task_at(
        &app,
        "operations-pet",
        "operations-task",
        "pet-chat",
        "给笔记重命名，生成 JSON 并验证结果",
    )
    .unwrap();
    let workspace = guard.workspace_path().to_owned();
    let (_sender, mut cancel) = watch::channel(false);
    let (event_sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON")
        };
        event_sender
            .send(serde_json::from_str(&body).unwrap())
            .unwrap();
        Ok(())
    });
    let done = AtomicBool::new(false);
    let run = async {
        let result = stream_request_with_preset(
            &mut cancel,
            &channel,
            "operations-task",
            "fixture-model",
            "fixture-key".into(),
            vec![AiTextOnlyChatMessage {
                role: "user".into(),
                content: "给隔离笔记重命名并核对结果".into(),
                parts: vec![],
            }],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, false, false),
            Some(&provider.base),
            None,
            None,
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        )
        .await;
        done.store(true, Ordering::SeqCst);
        result
    };
    let approvals = async {
        let mut seen = Vec::new();
        while !done.load(Ordering::SeqCst) {
            let state =
                serde_json::to_value(assistant::test_snapshot(&app, "operations-pet")).unwrap();
            if state["tasks"][0]["approval"].is_object() {
                seen.push(state["tasks"][0]["approval"].clone());
                assert!(assistant::test_resolve_pending(
                    &app,
                    "operations-pet",
                    true
                ));
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        seen
    };
    let (result, approvals) = tokio::time::timeout(Duration::from_secs(45), async {
        tokio::join!(run, approvals)
    })
    .await
    .expect("seven tools acceptance timeout");
    assert!(result.is_ok(), "{result:?}");
    guard.finish("completed");
    assert_eq!(
        approvals.len(),
        2,
        "one read grant and one task-wide execution grant"
    );
    assert_eq!(approvals[0]["operation"], "read");
    assert_eq!(approvals[1]["operation"], "execute");
    assert!(approvals[1]["command"]
        .as_str()
        .unwrap()
        .contains(if cfg!(windows) { "Move-Item" } else { "mv " }));
    assert!(!notes.join("未命名 笔记.md").exists());
    assert_eq!(
        fs::read_to_string(notes.join("OMEN 硬件配置.md")).unwrap(),
        original
    );
    assert_eq!(
        fs::read_to_string(workspace.join("成果/硬件.json")).unwrap(),
        "{\"status\":\"verified\"}\n"
    );
    let state = serde_json::to_value(assistant::test_snapshot(&app, "operations-pet")).unwrap();
    let operations = state["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 9);
    assert!(
        operations
            .iter()
            .enumerate()
            .all(|(i, op)| op["ok"] == (i != 7)),
        "{operations:?}"
    );
    assert_eq!(operations[7]["exitCode"], 7);
    assert_eq!(operations[7]["code"], "command-failed");
    assert_eq!(
        fs::read_to_string(operations[6]["backupPath"].as_str().unwrap()).unwrap(),
        "{\"status\":\"draft\"}\n"
    );
    let requests = provider.requests.lock().unwrap();
    assert_eq!(requests.len(), 10);
    assert!(requests[8]["messages"].as_array().unwrap().iter().any(|m| {
        m["role"] == "tool"
            && m["content"]
                .as_str()
                .is_some_and(|c| c.contains("expected fixture failure") && c.contains("exitCode"))
    }));
    drop(requests);
    let mut started = 0;
    let mut failed = 0;
    while let Ok(event) = events.try_recv() {
        started += usize::from(event["type"] == "chat-execution-started");
        failed +=
            usize::from(event["type"] == "chat-execution-ended" && event["outcome"] == "failed");
    }
    assert_eq!((started, failed), (9, 1));
    fs::remove_dir_all(root).unwrap();
}

async fn scenario(root: &Path, outcome: &str) {
    let app = root.join(outcome).join("app");
    let notes = root.join(outcome).join("notes");
    fs::create_dir_all(&notes).unwrap();
    fs::create_dir_all(&app).unwrap();
    let original = "# Windows\n原始记录。\n";
    fs::write(notes.join("运维.md"), original).unwrap();
    let provider = Provider::start(notes.clone(), outcome == "denied");
    let mut guard = assistant::begin_task_at(
        &app,
        "suite-fixture",
        outcome,
        "pet-chat",
        "整理 Windows 笔记，生成摘要并更新原记录",
    )
    .unwrap();
    let workspace = guard.workspace_path().to_owned();
    let (sender, mut cancel) = watch::channel(false);
    let (event_sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON")
        };
        event_sender
            .send(serde_json::from_str(&body).unwrap())
            .unwrap();
        Ok(())
    });
    let done = AtomicBool::new(false);
    let execute = async {
        let result = stream_request_with_preset(
            &mut cancel,
            &channel,
            outcome,
            "fixture-model",
            "fixture-key".into(),
            vec![AiTextOnlyChatMessage {
                role: "user".into(),
                content: "整理隔离笔记".into(),
                parts: vec![],
            }],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, false, false),
            Some(&provider.base),
            None,
            None,
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        )
        .await;
        done.store(true, Ordering::SeqCst);
        result
    };
    let approvals = async {
        let mut seen = Vec::new();
        while !done.load(Ordering::SeqCst) {
            let snapshot =
                serde_json::to_value(assistant::test_snapshot(&app, "suite-fixture")).unwrap();
            let approval = &snapshot["tasks"][0]["approval"];
            if approval.is_object() {
                assert_eq!(snapshot["tasks"][0]["status"], "waiting-approval");
                seen.push(approval.clone());
                if outcome == "cancelled" {
                    sender.send(true).unwrap();
                    break;
                }
                assert!(assistant::test_resolve_pending(
                    &app,
                    "suite-fixture",
                    outcome != "denied"
                ));
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        seen
    };
    let (result, approvals) = tokio::time::timeout(Duration::from_secs(30), async {
        tokio::join!(execute, approvals)
    })
    .await
    .expect("real worker acceptance timeout");
    if outcome == "cancelled" {
        assert!(matches!(result, Err(StreamError::Cancelled)));
        guard.finish("cancelled");
    } else {
        assert!(result.is_ok(), "stream failed: {result:?}");
        guard.finish("completed");
    }
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "suite-fixture")).unwrap();
    let mut emitted = Vec::new();
    while let Ok(event) = events.try_recv() {
        emitted.push(event);
    }
    if outcome == "completed" {
        assert_eq!(
            approvals.len(),
            2,
            "directory read reused; update asks separately"
        );
        assert_eq!(approvals[0]["operation"], "read");
        assert_eq!(approvals[0]["directory"], true);
        assert_eq!(approvals[1]["operation"], "update");
        assert_eq!(provider.requests.lock().unwrap().len(), 6);
        assert_eq!(
            fs::read_to_string(workspace.join("Windows 摘要.md")).unwrap(),
            "# Windows 摘要\n已核对隔离运维记录。\n"
        );
        assert!(fs::read_to_string(notes.join("运维.md"))
            .unwrap()
            .contains("已核对。"));
        let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
        assert_eq!(operations.len(), 5);
        assert!(operations.iter().all(|operation| operation["ok"] == true));
        let backup = operations.last().unwrap()["backupPath"].as_str().unwrap();
        assert_eq!(fs::read_to_string(backup).unwrap(), original);
        assert_eq!(
            emitted
                .iter()
                .filter(|event| event["type"] == "chat-execution-started")
                .count(),
            5
        );
        assert_eq!(
            emitted
                .iter()
                .filter(|event| event["type"] == "chat-execution-ended"
                    && event["outcome"] == "succeeded")
                .count(),
            5
        );
        assert_eq!(snapshot["tasks"][0]["status"], "completed");
    } else {
        assert_eq!(approvals.len(), 1);
        assert_eq!(fs::read_to_string(notes.join("运维.md")).unwrap(), original);
        assert!(!workspace.join("Windows 摘要.md").exists());
        assert!(!emitted
            .iter()
            .any(|event| event["type"] == "chat-execution-started"));
    }
    assert_eq!(
        emitted
            .iter()
            .filter(|event| event["type"] == "completed")
            .count(),
        usize::from(outcome != "cancelled")
    );
    if outcome == "cancelled" {
        assert_eq!(snapshot["tasks"][0]["status"], "cancelled");
    }
}

#[tokio::test]
#[ignore = "acceptance: prepare bundled Pi resources; loopback only"]
async fn bundled_worker_native_files_approval_denial_and_cancel() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let root = std::env::temp_dir().join(format!(
        "zpet-assistant-acceptance-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&root).unwrap();
    let root = root.canonicalize().unwrap();
    for outcome in ["completed", "denied", "cancelled"] {
        scenario(&root, outcome).await;
    }
    fs::remove_dir_all(root).unwrap();
}

#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
#[ignore = "acceptance: build bundled Pi v5 runtime first; all model and search HTTP stays on loopback"]
async fn bundled_worker_search_approval_sources_and_work_lifecycle() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let app = std::env::temp_dir().join(format!(
        "zpet-pi-search-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&app).unwrap();
    let provider = Provider::start_mode(app.clone(), false, false, true);
    let search = assistant::web_search::tests::Server::success(Duration::ZERO);
    let mut guard = assistant::begin_task_at(
        &app,
        "search-pet",
        "search-task",
        "pet-chat",
        "搜索 Tauri 官方资料并附来源",
    )
    .unwrap();
    guard.set_test_search_endpoint(search.endpoint.clone());
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let done = AtomicBool::new(false);
    let run = async {
        let result = stream_request_with_preset(
            &mut cancel,
            &channel,
            "search-task",
            "fixture-model",
            "fixture-key".into(),
            vec![AiTextOnlyChatMessage {
                role: "user".into(),
                content: "搜索 Tauri 官方资料并附来源".into(),
                parts: vec![],
            }],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, false, false),
            Some(&provider.base),
            None,
            None,
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        )
        .await;
        done.store(true, Ordering::SeqCst);
        result
    };
    let approvals = async {
        let mut seen = Vec::new();
        while !done.load(Ordering::SeqCst) {
            let snapshot =
                serde_json::to_value(assistant::test_snapshot(&app, "search-pet")).unwrap();
            if snapshot["tasks"][0]["approval"].is_object() {
                seen.push(snapshot["tasks"][0]["approval"].clone());
                assert!(assistant::test_resolve_pending(&app, "search-pet", true));
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        seen
    };
    let (result, approvals) = tokio::time::timeout(Duration::from_secs(30), async {
        tokio::join!(run, approvals)
    })
    .await
    .unwrap();
    assert!(result.is_ok(), "{result:?}");
    guard.finish("completed");
    assert_eq!(
        approvals.len(),
        1,
        "multiple searches reuse the task search approval"
    );
    assert_eq!(approvals[0]["operation"], "search");
    assert_eq!(approvals[0]["query"], "Tauri official docs 0");
    assert_eq!(search.requests.lock().unwrap().len(), 2);
    assert_eq!(provider.requests.lock().unwrap().len(), 3);
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "search-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 2);
    assert!(operations
        .iter()
        .all(|operation| operation["tool"] == "web_search"
            && operation["ok"] == true
            && operation["query"].is_string()));
    let mut started = 0;
    let mut ended = 0;
    let mut text = String::new();
    while let Ok(event) = events.try_recv() {
        started += usize::from(event["type"] == "chat-execution-started");
        ended +=
            usize::from(event["type"] == "chat-execution-ended" && event["outcome"] == "succeeded");
        if let Some(delta) = event["delta"].as_str() {
            text.push_str(delta);
        }
    }
    assert_eq!((started, ended), (2, 2));
    assert!(text.contains("[Tauri](https://v2.tauri.app/start/)"));
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// ZP-2026-0159 B: a view_image call rides the real broker read path and the
/// bounded image returns through the protocol's dedicated frame channel.
#[tokio::test]
async fn view_image_reads_workspace_png_and_returns_the_bounded_image_frame() {
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let question = "看看这张图";
    let mut guard =
        assistant::begin_task_at(&app, "image-pet", "image-question", "pet-chat", question)
            .unwrap();
    // A real PNG inside the task workspace exercises magic validation, the
    // pinned read and transformed pixels on the dedicated image frame.
    let png = image::RgbImage::from_fn(4096, 32, |x, y| {
        image::Rgb([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8])
    });
    let workspace_png = guard.workspace_path().join("图片 (1).png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let mut png_bytes = Vec::new();
    image::DynamicImage::ImageRgb8(png)
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    fs::write(&workspace_png, &png_bytes).unwrap();
    let stream = pi_transport::tests::tool_fixture(
        "view-image",
        serde_json::json!({"path": "图片 (1).png"}),
        true,
    )
    .await;
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(15),
        forward_stream(
            &mut cancel,
            &channel,
            "image-question",
            stream,
            Some(&mut guard),
        ),
    )
    .await
    .expect("view_image tool-loop timeout")
    .unwrap();
    guard.finish("completed");
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 1);
    assert_eq!(operations[0]["tool"], "view_image");
    assert_eq!(operations[0]["ok"], true);
    assert_eq!(operations[0]["bytes"], json!(png_bytes.len() as u64));
    // The audit journal keeps metadata only: no pixel data in the snapshot.
    assert!(!snapshot.to_string().contains("base64"));
    let mut text = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            text.push_str(delta);
        }
    }
    let answer: Value = serde_json::from_str(text.trim()).unwrap();
    assert_eq!(answer["width"], 2048);
    assert_eq!(answer["height"], 16);
    assert_eq!(answer["mimeType"], "image/jpeg");
    assert!(answer["imageBytes"].as_u64().is_some_and(|bytes| bytes > 0));
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// Runs a successful transformed view_image result through the bundled worker
/// and back into the next model request over loopback.
#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
#[ignore = "acceptance: bundled Pi runtime; local loopback only"]
async fn view_image_transcode_reaches_the_model_with_source_metadata_preserved() {
    use crate::commands::ai::loopback_tests::serve_requests;
    use base64::Engine;
    use image::GenericImageView;
    use sha2::{Digest, Sha256};

    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let source_image = image::RgbImage::from_fn(4096, 32, |x, y| {
        image::Rgb([
            ((x.wrapping_mul(37) + y.wrapping_mul(13)) % 256) as u8,
            ((x.wrapping_mul(19) + y.wrapping_mul(29)) % 256) as u8,
            ((x.wrapping_mul(11) + y.wrapping_mul(47)) % 256) as u8,
        ])
    });
    let mut source_bytes = Vec::new();
    image::DynamicImage::ImageRgb8(source_image)
        .write_to(
            &mut std::io::Cursor::new(&mut source_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    let source_hash = format!("{:x}", Sha256::digest(&source_bytes));

    let provider = serve_requests(2, |turn, socket| {
        let body = if turn == 0 {
            format!(
                "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-image","type":"function","function":{"name":"view_image","arguments":r#"{"path":"wide.png"}"#}}]},"finish_reason":null}]}),
                json!({"choices":[{"delta":{},"finish_reason":"tool_calls"}]})
            )
        } else {
            format!(
                "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                json!({"choices":[{"delta":{"content":"图片已查看并完成转码。"},"finish_reason":null}]}),
                json!({"choices":[{"delta":{},"finish_reason":"stop"}]})
            )
        };
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        socket.write_all(response.as_bytes()).unwrap();
    });
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "image-transcode-question",
        "pet-chat",
        "查看 wide.png",
    )
    .unwrap();
    let workspace_image = guard.workspace_path().join("wide.png");
    fs::write(&workspace_image, &source_bytes).unwrap();

    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(90),
        stream_request_with_preset(
            &mut cancel,
            &channel,
            "image-transcode-question",
            "fixture-model",
            "fixture-key".into(),
            vec![crate::commands::ai::loopback_tests::message(
                "查看 wide.png 并简要确认已读到图片。",
            )],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, true, false),
            Some(&provider.url),
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        ),
    )
    .await
    .expect("view_image transcode worker loopback timeout")
    .unwrap();
    guard.finish("completed");

    let first = provider.request.recv().unwrap().1;
    let second = provider.request.recv().unwrap().1;
    assert!(first["tools"].to_string().contains("view_image"));
    let messages = second["messages"].as_array().unwrap();
    let tool_message = messages
        .iter()
        .find(|message| message["role"] == "tool")
        .expect("tool metadata message");
    let tool_result: Value =
        serde_json::from_str(tool_message["content"].as_str().unwrap()).unwrap();
    assert_eq!(tool_result["ok"], true);
    assert_eq!(tool_result["code"], "viewed");
    assert_eq!(tool_result["mimeType"], "image/jpeg");
    assert_eq!(tool_result["bytes"], json!(source_bytes.len()));
    assert_eq!(tool_result["hash"], source_hash);
    assert_eq!(tool_result["sourceWidth"], 4096);
    assert_eq!(tool_result["sourceHeight"], 32);
    assert_eq!(tool_result["width"], 2048);
    assert_eq!(tool_result["height"], 16);

    let attached_image = messages
        .iter()
        .filter(|message| message["role"] == "user")
        .flat_map(|message| message["content"].as_array().into_iter().flatten())
        .find(|part| part["type"] == "image_url")
        .expect("transcoded image attached to follow-up request");
    let data_url = attached_image["image_url"]["url"].as_str().unwrap();
    let (mime, encoded) = data_url.split_once(",").expect("data URL");
    assert_eq!(mime, "data:image/jpeg;base64");
    let delivered_bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .unwrap();
    assert_eq!(
        image::guess_format(&delivered_bytes).unwrap(),
        image::ImageFormat::Jpeg
    );
    let delivered_image = image::load_from_memory(&delivered_bytes).unwrap();
    assert_eq!(delivered_image.dimensions(), (2048, 16));

    provider.finish().await;
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operation = &snapshot["tasks"][0]["operations"][0];
    assert_eq!(operation["tool"], "view_image");
    assert_eq!(operation["ok"], true);
    assert_eq!(operation["bytes"], json!(source_bytes.len()));
    assert!(!snapshot.to_string().contains("base64"));
    let output: String = std::iter::from_fn(|| events.try_recv().ok())
        .filter_map(|event| event["delta"].as_str().map(str::to_owned))
        .collect();
    assert!(output.contains("图片已查看并完成转码"));

    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// Runs the actual Pi worker and native tool RPC over loopback after a
/// recoverable image-read failure.
#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
#[ignore = "acceptance: bundled Pi runtime; local loopback only"]
async fn view_image_missing_file_returns_a_business_result_and_the_model_continues() {
    use crate::commands::ai::loopback_tests::serve_requests;

    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let provider = serve_requests(2, |turn, socket| {
        let body = if turn == 0 {
            format!(
                "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-image","type":"function","function":{"name":"view_image","arguments":r#"{"path":"missing.png"}"#}}]},"finish_reason":null}]}),
                json!({"choices":[{"delta":{},"finish_reason":"tool_calls"}]})
            )
        } else {
            format!(
                "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                json!({"choices":[{"delta":{"content":"图片文件不存在，我会如实说明。"},"finish_reason":null}]}),
                json!({"choices":[{"delta":{},"finish_reason":"stop"}]})
            )
        };
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        socket.write_all(response.as_bytes()).unwrap();
    });
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "image-failure-question",
        "pet-chat",
        "看看 missing.png",
    )
    .unwrap();
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(90),
        stream_request_with_preset(
            &mut cancel,
            &channel,
            "image-failure-question",
            "fixture-model",
            "fixture-key".into(),
            vec![crate::commands::ai::loopback_tests::message(
                "看看 missing.png",
            )],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, true, false),
            Some(&provider.url),
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        ),
    )
    .await
    .expect("image failure worker loopback timeout")
    .unwrap();
    guard.finish("completed");
    let first = provider.request.recv().unwrap().1;
    let second = provider.request.recv().unwrap().1;
    assert!(first["tools"].to_string().contains("view_image"));
    let tool_message = second["messages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|message| message["role"] == "tool")
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(tool_message["content"].as_str().unwrap()).unwrap(),
        json!({"ok":false,"code":"not-found"})
    );
    provider.finish().await;
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operation = &snapshot["tasks"][0]["operations"][0];
    assert_eq!(operation["tool"], "view_image");
    assert_eq!(operation["ok"], false);
    assert_eq!(operation["code"], "not-found");
    let output: String = std::iter::from_fn(|| events.try_recv().ok())
        .filter_map(|event| event["delta"].as_str().map(str::to_owned))
        .collect();
    assert!(output.contains("图片文件不存在"));
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// Runs the actual Pi worker and native tool RPC over loopback for the image
/// failure codes that must be returned as recoverable tool results.
#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
#[ignore = "acceptance: bundled Pi runtime; local loopback only"]
async fn view_image_recoverable_failures_continue_through_the_model_loop() {
    use crate::commands::ai::loopback_tests::serve_requests;

    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    for code in ["permission-denied", "not-found", "unsupported-image-format"] {
        let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
        let app = root.path().join("app");
        fs::create_dir_all(&app).unwrap();
        let app = app.canonicalize().unwrap();
        let mut guard = assistant::begin_task_at(
            &app,
            "image-pet",
            &format!("image-failure-{code}"),
            "pet-chat",
            "查看图片并如实回答",
        )
        .unwrap();
        let requested_path = match code {
            "permission-denied" => {
                let external = root.path().join("private.png");
                fs::write(&external, b"private image bytes").unwrap();
                external
                    .canonicalize()
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            }
            "not-found" => "missing.png".to_owned(),
            "unsupported-image-format" => {
                fs::write(guard.workspace_path().join("notes.txt"), b"plain text").unwrap();
                "notes.txt".to_owned()
            }
            _ => unreachable!(),
        };
        let request_text = format!("查看图片 {requested_path}");
        let tool_args = json!({"path": requested_path}).to_string();
        let provider = serve_requests(2, move |turn, socket| {
            let body = if turn == 0 {
                format!(
                    "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                    json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-image","type":"function","function":{"name":"view_image","arguments":tool_args}}]},"finish_reason":null}]}),
                    json!({"choices":[{"delta":{},"finish_reason":"tool_calls"}]})
                )
            } else {
                format!(
                    "data: {}\r\n\r\ndata: {}\r\n\r\ndata: [DONE]\r\n\r\n",
                    json!({"choices":[{"delta":{"content":"我无法查看这张图片，但会继续回答。"},"finish_reason":null}]}),
                    json!({"choices":[{"delta":{},"finish_reason":"stop"}]})
                )
            };
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(response.as_bytes()).unwrap();
        });
        let (_sender, mut cancel) = watch::channel(false);
        let (event_sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let channel = Channel::new(move |body| {
            let InvokeResponseBody::Json(body) = body else {
                panic!("expected JSON");
            };
            event_sender
                .send(serde_json::from_str(&body).unwrap())
                .unwrap();
            Ok(())
        });
        let done = AtomicBool::new(false);
        let run = async {
            let result = stream_request_with_preset(
                &mut cancel,
                &channel,
                &format!("image-failure-{code}"),
                "fixture-model",
                "fixture-key".into(),
                vec![crate::commands::ai::loopback_tests::message(&request_text)],
                false,
                Some(&mut guard),
                TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, true, false),
                Some(&provider.url),
                None,
                Some("required"),
                "openai-compatible",
                "openai-chat-completions",
                Default::default(),
            )
            .await;
            done.store(true, Ordering::SeqCst);
            result
        };
        let approvals = async {
            let mut denied = false;
            while !done.load(Ordering::SeqCst) {
                let snapshot =
                    serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
                if snapshot["tasks"][0]["approval"].is_object() {
                    assert_eq!(snapshot["tasks"][0]["status"], "waiting-approval");
                    assert!(assistant::test_resolve_pending(&app, "image-pet", false));
                    denied = true;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
            denied
        };
        let (result, was_denied) = tokio::time::timeout(Duration::from_secs(45), async {
            tokio::join!(run, approvals)
        })
        .await
        .expect("image failure worker loopback timeout");
        assert!(result.is_ok(), "{code}: {result:?}");
        guard.finish("completed");
        let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
        assert_eq!(was_denied, code == "permission-denied", "{snapshot}");
        let first = provider.request.recv().unwrap().1;
        let second = provider.request.recv().unwrap().1;
        assert!(first["tools"].to_string().contains("view_image"));
        let tool_message = second["messages"]
            .as_array()
            .unwrap()
            .iter()
            .find(|message| message["role"] == "tool")
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(tool_message["content"].as_str().unwrap()).unwrap(),
            json!({"ok":false,"code":code}),
            "{code} must return to the provider as a tool result"
        );
        provider.finish().await;
        assert_eq!(snapshot["tasks"][0]["status"], "completed");
        let operation = &snapshot["tasks"][0]["operations"][0];
        assert_eq!(operation["tool"], "view_image");
        assert_eq!(operation["ok"], false);
        assert_eq!(operation["code"], code);
        let output: String = std::iter::from_fn(|| events.try_recv().ok())
            .filter_map(|event| event["delta"].as_str().map(str::to_owned))
            .collect();
        assert!(output.contains("我无法查看这张图片"));
        drop(guard);
    }
}

/// ZP-2026-0159 C: without a frozen analysis route the tool call ends in one
/// clear terminal code; the file itself is never read and nothing delegated.
#[tokio::test]
async fn analyze_image_without_a_route_fails_with_one_terminal_code() {
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "analysis-question",
        "pet-chat",
        "分析这张图",
    )
    .unwrap();
    // The workspace file exists, so authorization passes and the terminal
    // code can only come from the missing analysis route.
    let png = image::RgbImage::from_fn(16, 12, |x, y| {
        image::Rgb([(x % 256) as u8, (y % 256) as u8, 64])
    });
    let workspace_png = guard.workspace_path().join("图片 (1).png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let mut png_bytes = Vec::new();
    image::DynamicImage::ImageRgb8(png)
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    fs::write(&workspace_png, &png_bytes).unwrap();
    let stream = pi_transport::tests::tool_fixture(
        "analyze-image-unconfigured",
        serde_json::json!({"path": "图片 (1).png", "prompt": "图里写了什么"}),
        true,
    )
    .await;
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(15),
        forward_stream(
            &mut cancel,
            &channel,
            "analysis-question",
            stream,
            Some(&mut guard),
        ),
    )
    .await
    .expect("analyze_image unconfigured tool-loop timeout")
    .unwrap();
    guard.finish("completed");
    let mut text = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            text.push_str(delta);
        }
    }
    let answer: Value = serde_json::from_str(text.trim()).unwrap();
    assert_eq!(answer["ok"], false);
    assert_eq!(answer["code"], "image-analysis-unconfigured");
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations[0]["tool"], "analyze_image");
    assert_eq!(operations[0]["ok"], false);
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// ZP-2026-0159 C: the delegated analysis rides the frozen route through a
/// real bundled Pi worker; the loopback provider receives the bounded image
/// and the tool result is metadata plus the analysis text.
#[tokio::test]
#[ignore = "acceptance: bundled Pi runtime; the analysis sub-request stays on loopback"]
async fn analyze_image_delegates_to_the_frozen_vision_route() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "analysis-question",
        "pet-chat",
        "分析这张图",
    )
    .unwrap();
    let png = image::RgbImage::from_fn(4096, 32, |x, y| {
        image::Rgb([(x % 256) as u8, (y % 256) as u8, 128])
    });
    let workspace_png = guard.workspace_path().join("截图.png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let mut png_bytes = Vec::new();
    image::DynamicImage::ImageRgb8(png)
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    fs::write(&workspace_png, &png_bytes).unwrap();
    let provider = crate::commands::ai::loopback_tests::serve(|socket| {
        crate::commands::ai::loopback_tests::sse_headers(socket);
        socket
            .write_all(
                format!(
                    "{}{}",
                    crate::commands::ai::loopback_tests::delta("图中写着「你好」两个字。"),
                    crate::commands::ai::loopback_tests::end()
                )
                .as_bytes(),
            )
            .unwrap();
    });
    guard.set_image_analysis(Some(crate::commands::ai::ImageAnalysisRoute {
        provider_id: "openai-compatible".into(),
        model_id: "vision-fixture".into(),
        api_format: "openai-chat-completions".into(),
        base_url: Some(provider.url.clone()),
        service_preset_id: None,
        credential_policy: Some("none".into()),
        credential_ref: None,
    }));
    let stream = pi_transport::tests::tool_fixture(
        "analyze-image",
        serde_json::json!({"path": "截图.png", "prompt": "图里写了什么"}),
        true,
    )
    .await;
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(30),
        forward_stream(
            &mut cancel,
            &channel,
            "analysis-question",
            stream,
            Some(&mut guard),
        ),
    )
    .await
    .expect("analyze_image delegation tool-loop timeout")
    .unwrap();
    guard.finish("completed");
    // The loopback provider saw the delegated sub-request: analysis model,
    // bounded pixel data as a data URL, and no credential header (none policy).
    let (headers, body) = provider.request.recv().unwrap();
    assert!(
        headers.starts_with("post /v1/chat/completions "),
        "{headers}"
    );
    assert!(!headers.contains("authorization:"));
    assert_eq!(body["model"], "vision-fixture");
    let wire = body.to_string();
    let prefix = "data:image/jpeg;base64,";
    let image_start = wire
        .find(prefix)
        .expect("missing transformed JPEG data URL")
        + prefix.len();
    let image_end = wire[image_start..]
        .find('"')
        .map(|offset| image_start + offset)
        .expect("unterminated image data URL");
    use base64::Engine as _;
    let delivered_bytes = base64::engine::general_purpose::STANDARD
        .decode(&wire[image_start..image_end])
        .expect("valid base64 image payload");
    assert_eq!(
        image::guess_format(&delivered_bytes).unwrap(),
        image::ImageFormat::Jpeg
    );
    let delivered = image::load_from_memory(&delivered_bytes).expect("decode delivered JPEG");
    assert_eq!(delivered.width(), 2048);
    assert_eq!(delivered.height(), 16);
    // The analysis text returns to the model and the audit journal stays
    // metadata-only (no pixel data anywhere in the snapshot).
    let mut text = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            text.push_str(delta);
        }
    }
    assert_eq!(text.trim(), "图中写着「你好」两个字。");
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 1);
    assert_eq!(operations[0]["tool"], "analyze_image");
    assert_eq!(operations[0]["ok"], true);
    assert_eq!(operations[0]["bytes"], json!(png_bytes.len() as u64));
    assert!(!snapshot.to_string().contains("base64"));
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

fn make_real_provider_image() -> (Vec<u8>, String) {
    let code = format!(
        "{:04}",
        (SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock must be after UNIX epoch")
            .as_nanos()
            % 10_000) as u16
    );
    let mut image = image::RgbImage::from_pixel(600, 400, image::Rgb([255, 255, 255]));

    // The red circle and blue square are deliberately far apart from the code.
    for y in 68..=148 {
        for x in 30..=110 {
            let dx = x as i32 - 70;
            let dy = y as i32 - 108;
            if dx * dx + dy * dy <= 40 * 40 {
                image.put_pixel(x, y, image::Rgb([220, 20, 30]));
            }
        }
    }
    for y in 280..375 {
        for x in 475..570 {
            image.put_pixel(x, y, image::Rgb([20, 70, 220]));
        }
    }
    let segments: [&[char]; 10] = [
        &['a', 'b', 'c', 'd', 'e', 'f'],
        &['b', 'c'],
        &['a', 'b', 'g', 'e', 'd'],
        &['a', 'b', 'g', 'c', 'd'],
        &['f', 'g', 'b', 'c'],
        &['a', 'f', 'g', 'c', 'd'],
        &['a', 'f', 'g', 'e', 'c', 'd'],
        &['a', 'b', 'c'],
        &['a', 'b', 'c', 'd', 'e', 'f', 'g'],
        &['a', 'b', 'c', 'd', 'f', 'g'],
    ];
    let start_x = 130;
    let start_y = 125;
    let digit_width = 70;
    let digit_height = 140;
    let thickness = 16;
    let gap = 18;
    for (index, digit) in code
        .bytes()
        .map(|digit| (digit - b'0') as usize)
        .enumerate()
    {
        let x = start_x + index as u32 * (digit_width + gap);
        let draw = |image: &mut image::RgbImage, segment: char| {
            let (left, top, right, bottom) = match segment {
                'a' => (
                    x + thickness,
                    start_y,
                    x + digit_width - thickness,
                    start_y + thickness,
                ),
                'g' => (
                    x + thickness,
                    start_y + digit_height / 2 - thickness / 2,
                    x + digit_width - thickness,
                    start_y + digit_height / 2 + thickness / 2,
                ),
                'd' => (
                    x + thickness,
                    start_y + digit_height - thickness,
                    x + digit_width - thickness,
                    start_y + digit_height,
                ),
                'f' => (
                    x,
                    start_y + thickness,
                    x + thickness,
                    start_y + digit_height / 2 - thickness / 2,
                ),
                'b' => (
                    x + digit_width - thickness,
                    start_y + thickness,
                    x + digit_width,
                    start_y + digit_height / 2 - thickness / 2,
                ),
                'e' => (
                    x,
                    start_y + digit_height / 2 + thickness / 2,
                    x + thickness,
                    start_y + digit_height - thickness,
                ),
                'c' => (
                    x + digit_width - thickness,
                    start_y + digit_height / 2 + thickness / 2,
                    x + digit_width,
                    start_y + digit_height - thickness,
                ),
                _ => unreachable!(),
            };
            for y in top..bottom {
                for x in left..right {
                    image.put_pixel(x, y, image::Rgb([15, 15, 15]));
                }
            }
        };
        for &segment in segments[digit] {
            draw(&mut image, segment);
        }
    }

    let mut bytes = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .expect("synthetic image encodes as PNG");
    (bytes, code)
}

fn real_provider_requests(path: &Path) -> Vec<Value> {
    fn collect(path: &Path, rows: &mut Vec<Value>) {
        for entry in fs::read_dir(path).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                collect(&path, rows);
            } else if path
                .extension()
                .is_some_and(|extension| extension == "jsonl")
            {
                for line in fs::read_to_string(path).unwrap().lines() {
                    let row: Value = serde_json::from_str(line).unwrap();
                    if row["data"]["stage"] == "provider.request" {
                        rows.push(row);
                    }
                }
            }
        }
    }
    let mut rows = Vec::new();
    collect(path, &mut rows);
    rows.into_iter()
        .map(|row| row["data"]["detail"]["body"].clone())
        .collect()
}

fn contains_image_code(answer: &str, expected_code: &str) -> bool {
    // A model may render the four characters as “2、5、E、8”.
    answer
        .chars()
        .filter(char::is_ascii_digit)
        .collect::<String>()
        .contains(expected_code)
}

/// ZP-2026-0159 E: the delegated analysis against a real vision provider.
/// Runs only when `ZPET_0159_REAL_PROVIDER_KEY` is set; the key reaches the
/// native resolver through an isolated HOME credential file, so the production
/// credential boundary is exercised rather than bypassed.
/// `ZPET_0159_REAL_PROVIDER_BASE_URL` / `_MODEL` / `_IMAGE` override the
/// DeepSeek defaults. Run with `--test-threads=1`: it swaps the process HOME.
#[tokio::test]
#[ignore = "acceptance: real vision provider; requires ZPET_0159_REAL_PROVIDER_KEY"]
async fn analyze_image_against_a_real_vision_provider() {
    let Ok(key) = std::env::var("ZPET_0159_REAL_PROVIDER_KEY") else {
        eprintln!("ZPET_0159_REAL_PROVIDER_KEY is not set; skipping real-provider acceptance");
        return;
    };
    let base_url = std::env::var("ZPET_0159_REAL_PROVIDER_BASE_URL")
        .unwrap_or_else(|_| "https://api.deepseek.com".to_string());
    let model_id = std::env::var("ZPET_0159_REAL_PROVIDER_MODEL")
        .unwrap_or_else(|_| "deepseek-flash".to_string());
    let fixture_image = std::env::var("ZPET_0159_REAL_PROVIDER_IMAGE").ok();

    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));

    // Isolated HOME holding the credential file at the documented modes.
    let home_root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let credential_dir = home_root.path().join(".zpet");
    fs::create_dir_all(&credential_dir).unwrap();
    let credential_path = credential_dir.join("credentials.json");
    let credential_ref = "ai-connection:0159-real-provider";
    fs::write(
        &credential_path,
        serde_json::json!({
            "version": 1u8,
            "providers": {
                credential_ref: { "type": "apiKey", "value": key },
            },
        })
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&credential_dir, fs::Permissions::from_mode(0o700)).unwrap();
        fs::set_permissions(&credential_path, fs::Permissions::from_mode(0o600)).unwrap();
    }

    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "real-provider-question",
        "pet-chat",
        "这张图里写着什么字",
    )
    .unwrap();

    // Chinese + space in the workspace path: the shared reader must not go
    // through a shell or lose the identity of the file it authorized.
    let workspace_png = guard.workspace_path().join("验收 样本.png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let (image_bytes, expected_code) = match fixture_image {
        Some(path) => (
            fs::read(&path).expect("ZPET_0159_REAL_PROVIDER_IMAGE must be readable"),
            std::env::var("ZPET_0159_REAL_PROVIDER_EXPECTED_CODE")
                .expect("set ZPET_0159_REAL_PROVIDER_EXPECTED_CODE with a custom image"),
        ),
        None => make_real_provider_image(),
    };
    fs::write(&workspace_png, &image_bytes).unwrap();

    guard.set_image_analysis(Some(crate::commands::ai::ImageAnalysisRoute {
        provider_id: "openai-compatible".into(),
        model_id,
        api_format: "openai-chat-completions".into(),
        base_url: Some(base_url),
        service_preset_id: None,
        credential_policy: Some("required".into()),
        credential_ref: Some(credential_ref.into()),
    }));

    let stream = pi_transport::tests::tool_fixture(
        "analyze-image",
        serde_json::json!({
            "path": "验收 样本.png",
            "prompt": format!("这张图中央的四位黑色字符是什么？左上角圆形和右下角方形分别是什么颜色？只回答这些事实。"),
        }),
        true,
    )
    .await;
    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let home_override = HomeOverride::set(home_root.path());
    let forwarded = tokio::time::timeout(
        Duration::from_secs(120),
        forward_stream(
            &mut cancel,
            &channel,
            "real-provider-question",
            stream,
            Some(&mut guard),
        ),
    )
    .await
    .expect("real-provider delegation timed out");
    forwarded.unwrap();
    drop(home_override);
    guard.finish("completed");

    let mut text = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            text.push_str(delta);
        }
    }
    let analysis = text.trim().to_string();
    // The provider must have answered from the pixels: the character string
    // exists only inside the image, never in the prompt or the file name.
    assert!(!analysis.is_empty(), "analysis must not be empty");
    assert!(
        contains_image_code(&analysis, &expected_code),
        "analysis must read the in-image characters (expected {expected_code}), got: {analysis}"
    );
    assert!(
        analysis.contains("红") && analysis.contains("蓝"),
        "analysis must read the in-image colours, got: {analysis}"
    );

    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 1);
    assert_eq!(operations[0]["tool"], "analyze_image");
    assert_eq!(operations[0]["ok"], true);
    assert!(
        !snapshot.to_string().contains("base64"),
        "image bytes must never reach the audit journal"
    );
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// ZP-2026-0159 E: the production stream entry with a vision main model.
/// This proves the model chooses `view_image`, then answers from image pixels.
#[tokio::test]
#[ignore = "acceptance: real vision provider; requires ZPET_0159_REAL_PROVIDER_KEY"]
async fn view_image_against_a_real_vision_provider() {
    let Ok(key) = std::env::var("ZPET_0159_REAL_PROVIDER_KEY") else {
        eprintln!("ZPET_0159_REAL_PROVIDER_KEY is not set; skipping real-provider acceptance");
        return;
    };
    let base_url = std::env::var("ZPET_0159_REAL_PROVIDER_BASE_URL")
        .unwrap_or_else(|_| "https://api.deepseek.com".to_string());
    let model_id = std::env::var("ZPET_0159_REAL_PROVIDER_MODEL")
        .unwrap_or_else(|_| "deepseek-flash".to_string());
    let fixture_image = std::env::var("ZPET_0159_REAL_PROVIDER_IMAGE").ok();
    let pi_resources = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources");
    pi_runtime::use_test_resources(pi_resources);

    let home_root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let credential_dir = home_root.path().join(".zpet");
    fs::create_dir_all(&credential_dir).unwrap();
    let credential_path = credential_dir.join("credentials.json");
    let credential_ref = "ai-connection:0159-real-provider";
    fs::write(
        &credential_path,
        serde_json::json!({
            "version": 1u8,
            "providers": {
                credential_ref: { "type": "apiKey", "value": key },
            },
        })
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&credential_dir, fs::Permissions::from_mode(0o700)).unwrap();
        fs::set_permissions(&credential_path, fs::Permissions::from_mode(0o600)).unwrap();
    }

    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "real-provider-view-question",
        "pet-chat",
        "只读查看工作区中的验收图片",
    )
    .unwrap();
    let workspace_png = guard.workspace_path().join("验收 样本.png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let (image_bytes, expected_code) = match fixture_image {
        Some(path) => (
            fs::read(&path).expect("ZPET_0159_REAL_PROVIDER_IMAGE must be readable"),
            std::env::var("ZPET_0159_REAL_PROVIDER_EXPECTED_CODE")
                .expect("set ZPET_0159_REAL_PROVIDER_EXPECTED_CODE with a custom image"),
        ),
        None => make_real_provider_image(),
    };
    fs::write(&workspace_png, &image_bytes).unwrap();

    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let home_override = HomeOverride::set(home_root.path());
    let message = AiTextOnlyChatMessage {
        role: "user".into(),
        content: "只读任务。请直接调用 view_image，path=验收 样本.png，不必列目录。工具会给你实际像素，返回后直接用中文回答图像中央四位黑色字符、左上圆形和右下方形的颜色；不要执行其他工具或命令，也不要联网。".into(),
        parts: vec![],
    };
    let trace_root = app.join("diagnostics");
    let trace = crate::commands::ai::chat_diagnostics::ChatTrace::at_root(
        Some(&trace_root),
        "real-provider-view-question",
        Default::default(),
        Some("image-pet"),
        "openai-compatible",
        &model_id,
    );
    let result = trace
        .scope(tokio::time::timeout(
            Duration::from_secs(120),
            super::super::stream_impl(
                &mut cancel,
                &channel,
                "real-provider-view-question",
                "openai-compatible".into(),
                model_id.clone(),
                Some("openai-chat-completions".into()),
                Some(credential_ref.into()),
                Some("required".into()),
                Some(base_url),
                false,
                vec![message],
                Some(&mut guard),
                TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, true, false),
                None,
                Default::default(),
            ),
        ))
        .await;
    result
        .expect("real-provider direct image stream timed out")
        .unwrap();
    trace.finish(&Ok(()));
    let requests = real_provider_requests(&trace_root);
    assert_eq!(requests.len(), 2, "one tool call requires two model turns");
    assert!(requests.iter().all(|body| body["model"] == model_id));
    assert!(requests[0]["tools"].to_string().contains("view_image"));
    assert!(!requests[0].to_string().contains("image-content"));
    assert!(requests[1].to_string().contains("image-content"));
    assert_eq!(
        requests[1]["messages"].as_array().unwrap().last().unwrap()["role"],
        "user"
    );
    drop(home_override);
    guard.finish("completed");

    let mut answer = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            answer.push_str(delta);
        }
    }
    assert!(
        contains_image_code(&answer, &expected_code),
        "answer must read image-only code (expected {expected_code}), got: {answer}"
    );
    assert!(
        answer.contains("红") && answer.contains("蓝"),
        "answer must identify the image colors, got: {answer}"
    );
    assert_eq!(
        fs::read(&workspace_png).unwrap(),
        image_bytes,
        "image file must remain unchanged"
    );

    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 1);
    assert_eq!(operations[0]["tool"], "view_image");
    assert_eq!(operations[0]["ok"], true);
    assert!(!snapshot.to_string().contains("base64"));
    fs::remove_dir_all(app).unwrap();
}

/// ZP-2026-0158 E: real image pixels and an application tool in one task.
/// `view_image` is an image tool, so its success alone does not prove that the
/// separately enabled application-tool contract survived the same model loop.
#[tokio::test]
#[ignore = "acceptance: real image + app tools; requires ZPET_0158_REAL_PROVIDER_KEY"]
async fn authoring_check_and_image_share_a_real_provider_task() {
    let key = std::env::var("ZPET_0158_REAL_PROVIDER_KEY")
        .expect("ZPET_0158_REAL_PROVIDER_KEY is required for real-provider acceptance");
    let model_id = "deepseek-flash";
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));

    let home_root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let credential_dir = home_root.path().join(".zpet");
    fs::create_dir_all(&credential_dir).unwrap();
    let credential_path = credential_dir.join("credentials.json");
    let credential_ref = "ai-connection:0158-real-provider";
    fs::write(
        &credential_path,
        json!({"version": 1, "providers": {
            credential_ref: {"type": "apiKey", "value": key}
        }})
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&credential_dir, fs::Permissions::from_mode(0o700)).unwrap();
        fs::set_permissions(&credential_path, fs::Permissions::from_mode(0o600)).unwrap();
    }

    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let request_id = "real-provider-authoring-image-question";
    let suite_id = "authoring-image-pet";
    let mut guard = assistant::begin_task_at(
        &app,
        suite_id,
        request_id,
        "pet-chat",
        "只读检查作者能力并查看验收图片",
    )
    .unwrap();
    guard.set_test_skills_env(crate::commands::skills::SkillsEnv {
        root: app.join("skills"),
        builtin_root: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills")),
        global_roots: Vec::new(),
    });
    let workspace_png = guard.workspace_path().join("验收 样本.png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let (image_bytes, expected_code) = make_real_provider_image();
    fs::write(&workspace_png, &image_bytes).unwrap();

    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let home_override = HomeOverride::set(home_root.path());
    let message = AiTextOnlyChatMessage {
        role: "user".into(),
        content: "这是只读验收任务。必须先调用应用工具 authoring_check，参数为空对象，不传图像供应商，不做生图；读取就绪检查结果后，再调用 view_image，path=验收 样本.png。两个工具各调用一次，不必列目录。收到实际图片像素后，用中文回答图片中央四位黑色数字、左上圆形和右下方形的颜色，并简短说明已执行作者就绪检查。不要调用其他工具或命令，不要联网搜索，不要制作或安装桌宠。".into(),
        parts: vec![],
    };
    let trace_root = app.join("diagnostics");
    let trace = crate::commands::ai::chat_diagnostics::ChatTrace::at_root(
        Some(&trace_root),
        request_id,
        Default::default(),
        Some(suite_id),
        "openai-compatible",
        model_id,
    );
    trace
        .scope(tokio::time::timeout(
            Duration::from_secs(120),
            super::super::stream_impl(
                &mut cancel,
                &channel,
                request_id,
                "openai-compatible".into(),
                model_id.into(),
                Some("openai-chat-completions".into()),
                Some(credential_ref.into()),
                Some("required".into()),
                Some("https://api.deepseek.com".into()),
                false,
                vec![message],
                Some(&mut guard),
                TurnToolCapabilities::for_chat_turn("pet-chat", true, false, true, false),
                None,
                Default::default(),
            ),
        ))
        .await
        .expect("real-provider authoring + image stream timed out")
        .unwrap();
    trace.finish(&Ok(()));
    drop(home_override);
    guard.finish("completed");

    let requests = real_provider_requests(&trace_root);
    assert!(
        (2..=3).contains(&requests.len()),
        "two tools require at most three model turns"
    );
    assert!(requests.iter().all(|body| body["model"] == model_id));
    let declarations = requests[0]["tools"].to_string();
    assert!(declarations.contains("authoring_check") && declarations.contains("view_image"));
    assert!(!requests[0].to_string().contains("image-content"));
    let final_request = requests.last().unwrap().to_string();
    assert!(
        final_request.contains("readinessVersion"),
        "native app-tool result must reach the model"
    );
    assert!(
        final_request.contains("image-content"),
        "actual image projection must reach the same model task"
    );

    let mut answer = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            answer.push_str(delta);
        }
    }
    assert!(
        contains_image_code(&answer, &expected_code),
        "answer must read image-only code (expected {expected_code}), got: {answer}"
    );
    assert!(
        answer.contains("红") && answer.contains("蓝"),
        "answer must identify image colors, got: {answer}"
    );
    assert_eq!(fs::read(&workspace_png).unwrap(), image_bytes);
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, suite_id)).unwrap();
    let task = &snapshot["tasks"][0];
    assert_eq!(task["id"], request_id);
    assert_eq!(task["status"], "completed");
    assert!(task["approval"].is_null() && task["hostRequest"].is_null());
    let operations = task["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 2);
    assert_eq!(operations[0]["tool"], "authoring_check");
    assert!(pi_transport::APP_TOOL_NAMES.contains(&operations[0]["tool"].as_str().unwrap()));
    assert_eq!(operations[1]["tool"], "view_image");
    assert!(operations.iter().all(|operation| operation["ok"] == true));
    assert!(!snapshot.to_string().contains("base64"));
    eprintln!(
        "ZPET_0158_REAL_RECEIPT: {}",
        json!({"model":model_id,"requestId":request_id,"providerRequests":requests.len(),"tools":["authoring_check","view_image"],"appToolCount":1,"imageProjection":true,"pixelFactsCorrect":true,"sourceImageUnchanged":true})
    );
    drop(guard);
    fs::remove_dir_all(app).unwrap();
}

/// ZP-2026-0159 E: a text-only main model delegates the image to the
/// configured vision route, then continues with the main model's answer.
#[tokio::test]
#[ignore = "acceptance: real text + vision providers; requires ZPET_0159_REAL_PROVIDER_KEY"]
async fn text_main_model_delegates_to_a_real_vision_provider() {
    let Ok(key) = std::env::var("ZPET_0159_REAL_PROVIDER_KEY") else {
        eprintln!("ZPET_0159_REAL_PROVIDER_KEY is not set; skipping real-provider acceptance");
        return;
    };
    let base_url = std::env::var("ZPET_0159_REAL_PROVIDER_BASE_URL")
        .unwrap_or_else(|_| "https://api.deepseek.com".to_string());
    let vision_model = std::env::var("ZPET_0159_REAL_PROVIDER_MODEL")
        .unwrap_or_else(|_| "deepseek-flash".to_string());
    let text_model = std::env::var("ZPET_0159_REAL_PROVIDER_TEXT_MODEL")
        .unwrap_or_else(|_| "deepseek-v4-pro".to_string());
    let pi_resources = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources");
    pi_runtime::use_test_resources(pi_resources);

    let home_root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let credential_dir = home_root.path().join(".zpet");
    fs::create_dir_all(&credential_dir).unwrap();
    let credential_ref = "ai-connection:0159-real-provider";
    let credential_path = credential_dir.join("credentials.json");
    fs::write(
        &credential_path,
        serde_json::json!({"version": 1u8, "providers": {
            credential_ref: { "type": "apiKey", "value": key },
        }})
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&credential_dir, fs::Permissions::from_mode(0o700)).unwrap();
        fs::set_permissions(&credential_path, fs::Permissions::from_mode(0o600)).unwrap();
    }

    let root = tempfile::tempdir_in(std::env::temp_dir()).unwrap();
    let app = root.path().canonicalize().unwrap();
    let mut guard = assistant::begin_task_at(
        &app,
        "image-pet",
        "real-provider-delegated-question",
        "pet-chat",
        "只读分析工作区中的验收图片",
    )
    .unwrap();
    let workspace_png = guard.workspace_path().join("验收 样本.png");
    fs::create_dir_all(workspace_png.parent().unwrap()).unwrap();
    let (image_bytes, expected_code) = make_real_provider_image();
    fs::write(&workspace_png, &image_bytes).unwrap();
    guard.set_image_analysis(Some(crate::commands::ai::ImageAnalysisRoute {
        provider_id: "openai-compatible".into(),
        model_id: vision_model.clone(),
        api_format: "openai-chat-completions".into(),
        base_url: Some(base_url.clone()),
        service_preset_id: None,
        credential_policy: Some("required".into()),
        credential_ref: Some(credential_ref.into()),
    }));

    let (_sender, mut cancel) = watch::channel(false);
    let (sender, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON");
        };
        sender.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let home_override = HomeOverride::set(home_root.path());
    let message = AiTextOnlyChatMessage {
        role: "user".into(),
        content: "只读任务。请分析工作区中的图片“验收 样本.png”，不必列目录。你不能直接看图，请调用 analyze_image；分析返回后直接用中文回答图像中央四位黑色字符、左上圆形和右下方形的颜色。不要执行其他工具或命令，也不要联网。".into(),
        parts: vec![],
    };
    let trace_root = app.join("diagnostics");
    let trace = crate::commands::ai::chat_diagnostics::ChatTrace::at_root(
        Some(&trace_root),
        "real-provider-delegated-question",
        Default::default(),
        Some("image-pet"),
        "openai-compatible",
        &text_model,
    );
    trace
        .scope(tokio::time::timeout(
            Duration::from_secs(120),
            super::super::stream_impl(
                &mut cancel,
                &channel,
                "real-provider-delegated-question",
                "openai-compatible".into(),
                text_model.clone(),
                Some("openai-chat-completions".into()),
                Some(credential_ref.into()),
                Some("required".into()),
                Some(base_url),
                false,
                vec![message],
                Some(&mut guard),
                TurnToolCapabilities::for_chat_turn("pet-quick-input", true, false, false, true),
                None,
                Default::default(),
            ),
        ))
        .await
        .expect("real-provider delegated stream timed out")
        .unwrap();
    trace.finish(&Ok(()));
    let requests = real_provider_requests(&trace_root);
    assert_eq!(requests.len(), 3, "main → one analysis → main");
    assert_eq!(requests[0]["model"], text_model);
    assert_eq!(requests[1]["model"], vision_model);
    assert_eq!(requests[2]["model"], text_model);
    assert!(requests[0]["tools"].to_string().contains("analyze_image"));
    assert!(!requests[0].to_string().contains("image-content"));
    assert!(requests[1].to_string().contains("image-content"));
    assert!(requests[1].get("tools").is_none());
    assert!(!requests[2].to_string().contains("image-content"));
    assert!(requests[2].to_string().contains("analyzed"));
    drop(home_override);
    guard.finish("completed");

    let mut answer = String::new();
    while let Ok(event) = events.try_recv() {
        if let Some(delta) = event["delta"].as_str() {
            answer.push_str(delta);
        }
    }
    assert!(
        contains_image_code(&answer, &expected_code),
        "main model must use delegated image facts (expected {expected_code}), got: {answer}"
    );
    assert!(
        answer.contains("红") && answer.contains("蓝"),
        "main model must preserve delegated colours, got: {answer}"
    );
    assert_eq!(
        fs::read(&workspace_png).unwrap(),
        image_bytes,
        "image file must remain unchanged"
    );
    let snapshot = serde_json::to_value(assistant::test_snapshot(&app, "image-pet")).unwrap();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 1);
    assert_eq!(operations[0]["tool"], "analyze_image");
    assert_eq!(operations[0]["ok"], true);
    assert!(!snapshot.to_string().contains("base64"));
    fs::remove_dir_all(app).unwrap();
}

/// Restores the process HOME when it goes out of scope, including on panic.
struct HomeOverride(Option<std::ffi::OsString>);

impl HomeOverride {
    fn set(path: &Path) -> Self {
        let previous = std::env::var_os("HOME");
        std::env::set_var("HOME", path);
        Self(previous)
    }
}

impl Drop for HomeOverride {
    fn drop(&mut self) {
        match self.0.take() {
            Some(previous) => std::env::set_var("HOME", previous),
            None => std::env::remove_var("HOME"),
        }
    }
}
