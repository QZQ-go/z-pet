use super::*;
use crate::commands::{
    ai::loopback_tests::{message, serve_requests_with_body},
    assistant::web_fetch::tests::{redirect, response, Server},
    skills::SkillsEnv,
};
use sha2::{Digest, Sha256};

const PAGE: &str = "http://zpet-fixture.example/reference";
const FINAL_PAGE: &str = "http://zpet-fixture.example/character/";
const IMAGE: &str = "http://zpet-fixture.example/character/portrait.png";
const SKILL: &str = "builtin/zpet-character-production";

pub(super) fn send_model_response(
    socket: &mut std::net::TcpStream,
    turn: usize,
    call: Option<(&str, Value)>,
) {
    let (delta, reason) = if let Some((name, args)) = call {
        (
            json!({"tool_calls":[{"index":0,"id":format!("daily-{turn}"),"type":"function",
                "function":{"name":name,"arguments":args.to_string()}}]}),
            "tool_calls",
        )
    } else {
        (json!({"content":"受控验收完成。"}), "stop")
    };
    let body = format!(
        "data: {}\n\ndata: {}\n\ndata: [DONE]\n\n",
        json!({"choices":[{"delta":delta,"finish_reason":null}]}),
        json!({"choices":[{"delta":{},"finish_reason":reason}]}),
    );
    write!(
        socket,
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
}

fn tool_results(body: &Value) -> Vec<Value> {
    body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["role"] == "tool")
        .map(|item| serde_json::from_str(item["content"].as_str().expect("tool receipt")).unwrap())
        .collect()
}

#[tokio::test]
async fn bundled_worker_app_capabilities_round_trip() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let provider = serve_requests_with_body(2, |turn, request, socket| {
        if turn == 0 {
            assert!(request["tools"]
                .as_array()
                .unwrap()
                .iter()
                .any(|tool| tool["function"]["name"] == "app_list_capabilities"));
            send_model_response(socket, turn, Some(("app_list_capabilities", json!({}))));
        } else {
            let results = tool_results(request);
            assert_eq!(results.len(), 1);
            assert_eq!(results[0]["ok"], true);
            assert!(results[0]["capabilities"].as_array().unwrap().len() > 32);
            send_model_response(socket, turn, None);
        }
    });
    let root = tempfile::tempdir().unwrap();
    let app = root.path().canonicalize().unwrap();
    let question = "查询应用能力";
    let mut guard =
        assistant::begin_task_at(&app, "test-pet", "capability-task", "pet-chat", question)
            .unwrap();
    let (_sender, mut cancel) = watch::channel(false);
    let (event_tx, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON")
        };
        event_tx.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    tokio::time::timeout(
        Duration::from_secs(30),
        stream_request_with_preset(
            &mut cancel,
            &channel,
            "capability-task",
            "fixture-model",
            "fixture-key".into(),
            vec![message(question)],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-chat", true, false, false, false),
            Some(&provider.url),
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        ),
    )
    .await
    .unwrap()
    .unwrap();
    guard.finish("completed");
    let events: Vec<_> = std::iter::from_fn(|| events.try_recv().ok()).collect();
    assert!(events
        .iter()
        .any(|event| event["delta"] == "受控验收完成。"));
    assert_eq!(events.last().unwrap()["type"], "completed");
    provider.finish().await;
}

#[tokio::test]
async fn bundled_worker_receives_complete_skill_and_escaped_continuations() {
    pi_runtime::use_test_resources(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    let root = tempfile::tempdir().unwrap();
    let app = root.path().canonicalize().unwrap();
    let builtin = app.join("builtin");
    let question = "请读取合成连接手册并核对末尾步骤。";
    let tail = "连接步骤：在测试面板确认绿灯，再输入 ZP0192-CONNECT。";
    let ordinary = format!("{}\n{tail}", "连接abc ".repeat(4_700));
    let escaped = format!("{}{tail}", "\\\"界".repeat(9_500));
    assert!((45 * 1024..48 * 1024).contains(&ordinary.len()));
    let oversized = "界".repeat(90_000);
    for (name, body) in [
        ("ordinary", &ordinary),
        ("escaped", &escaped),
        ("oversized", &oversized),
    ] {
        let directory = builtin.join(name);
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("SKILL.md"),
            format!("---\nname: {name}\ndescription: Synthetic connection guide.\n---\n{body}"),
        )
        .unwrap();
    }
    let mut guard =
        assistant::begin_task_at(&app, "test-pet", "long-skill", "pet-chat", question).unwrap();
    guard.set_test_skills_env(SkillsEnv {
        root: app.join("skills"),
        builtin_root: Some(builtin),
        global_roots: Vec::new(),
    });
    guard.capture_test_skills_snapshot();
    let provider = serve_requests_with_body(5, move |turn, request, socket| {
        let results = tool_results(request);
        let call = match turn {
            0 => Some(("skills_load", json!({"skillId":"builtin/ordinary"}))),
            1 => {
                assert_eq!(results[0]["body"], ordinary);
                assert!(results[0]["body"].as_str().unwrap().ends_with(tail));
                assert!(results[0]["nextOffset"].is_null());
                Some(("skills_load", json!({"skillId":"builtin/escaped"})))
            }
            2 => {
                let first = &results[1];
                assert!(serde_json::to_vec(first).unwrap().len() <= 64 * 1024);
                assert_eq!(
                    first["nextOffset"].as_u64().unwrap() as usize,
                    first["body"].as_str().unwrap().len()
                );
                Some((
                    "skills_load",
                    json!({
                        "skillId":"builtin/escaped",
                        "offset":first["nextOffset"],
                        "expectedFingerprint":first["fingerprint"],
                    }),
                ))
            }
            3 => {
                let second = &results[2];
                assert!(second["nextOffset"].is_null());
                assert_eq!(results[1]["fingerprint"], second["fingerprint"]);
                assert_eq!(
                    format!(
                        "{}{}",
                        results[1]["body"].as_str().unwrap(),
                        second["body"].as_str().unwrap()
                    ),
                    escaped
                );
                Some(("skills_load", json!({"skillId":"builtin/oversized"})))
            }
            _ => {
                let failure = &results[3];
                assert_eq!(failure["ok"], false);
                assert_eq!(failure["code"], "skill-too-large");
                assert!(failure["entryBytes"].as_u64().unwrap() >= oversized.len() as u64);
                assert_eq!(failure["maxEntryBytes"], 256 * 1024);
                None
            }
        };
        send_model_response(socket, turn, call);
    });
    let (_sender, mut cancel) = watch::channel(false);
    let channel = Channel::new(|_| Ok(()));
    tokio::time::timeout(
        Duration::from_secs(30),
        stream_request_with_preset(
            &mut cancel,
            &channel,
            "long-skill",
            "fixture-model",
            "fixture-key".into(),
            vec![message(question)],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-chat", true, false, false, false),
            Some(&provider.url),
            None,
            Some("required"),
            "openai-compatible",
            "openai-chat-completions",
            Default::default(),
        ),
    )
    .await
    .unwrap()
    .unwrap();
    guard.finish("completed");
    provider.finish().await;
}

async fn drive(
    app: &Path,
    fixture: &Server,
    search: Option<&assistant::web_search::tests::Server>,
    model_base: &str,
    question: &str,
    vision: bool,
) -> (std::path::PathBuf, Value, Vec<String>) {
    let resources = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources");
    pi_runtime::use_test_resources(resources.clone());
    let env = SkillsEnv {
        root: app.join("skills"),
        builtin_root: Some(resources.join("skills")),
        global_roots: Vec::new(),
    };
    let mut guard =
        assistant::begin_task_at(app, "daily-pet", "daily-task", "pet-chat", question).unwrap();
    guard.set_test_skills_env(env.clone());
    guard.set_test_public_endpoint(fixture.endpoint.clone());
    if let Some(search) = search {
        guard.set_test_search_endpoint(search.endpoint.clone());
    }
    let workspace = guard.workspace_path().to_owned();
    let (_sender, mut cancel) = watch::channel(false);
    let (event_tx, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(body) = body else {
            panic!("expected JSON")
        };
        event_tx.send(serde_json::from_str(&body).unwrap()).unwrap();
        Ok(())
    });
    let done = AtomicBool::new(false);
    let run = async {
        let result = stream_request_with_preset(
            &mut cancel,
            &channel,
            "daily-task",
            "fixture-model",
            "fixture-key".into(),
            vec![message(question)],
            false,
            Some(&mut guard),
            TurnToolCapabilities::for_chat_turn("pet-chat", true, false, vision, false),
            Some(model_base),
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
    let host = async {
        let mut approvals = Vec::new();
        let mut ran_skill = false;
        while !done.load(Ordering::SeqCst) {
            let snapshot =
                serde_json::to_value(assistant::test_snapshot(app, "daily-pet")).unwrap();
            let task = &snapshot["tasks"][0];
            if let Some(operation) = task["approval"]["operation"].as_str() {
                approvals.push(operation.to_owned());
                assert!(assistant::test_resolve_pending(app, "daily-pet", true));
                // Approval state clears when the woken native operation resumes.
                while !done.load(Ordering::SeqCst) {
                    let next =
                        serde_json::to_value(assistant::test_snapshot(app, "daily-pet")).unwrap();
                    if next["tasks"][0]["approval"]["id"] != task["approval"]["id"] {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
            } else if let Some(id) = task["hostRequest"]["id"].as_str() {
                if !ran_skill {
                    assert_eq!(task["hostRequest"]["tool"], "skill_run");
                    let result = assistant::test_execute_pending_skill(
                        app,
                        &env,
                        "daily-pet",
                        "daily-task",
                        id,
                    )
                    .await
                    .unwrap();
                    assert_eq!(result["exitCode"], 0, "{result}");
                    ran_skill = true;
                }
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        approvals
    };
    let (result, approvals) =
        tokio::time::timeout(Duration::from_secs(90), async { tokio::join!(run, host) })
            .await
            .unwrap();
    result.unwrap();
    guard.finish("completed");
    let snapshot = serde_json::to_value(assistant::test_snapshot(app, "daily-pet")).unwrap();
    let task = snapshot["tasks"][0].clone();
    assert_eq!(task["status"], "completed");
    let operations = task["operations"].as_array().unwrap();
    assert!(
        operations.iter().all(|operation| operation["ok"] == true),
        "{task}"
    );
    let events: Vec<_> = std::iter::from_fn(|| events.try_recv().ok()).collect();
    assert_eq!(events.last().unwrap()["type"], "completed");
    assert_eq!(
        events
            .iter()
            .filter(
                |event| event["type"] == "chat-execution-ended" && event["outcome"] == "succeeded"
            )
            .count(),
        operations.len()
    );
    (workspace, task, approvals)
}

fn search_fixture(url: &str) -> assistant::web_search::tests::Server {
    let text =
        format!("Title: Fixture character\nURL: {url}\nPublished: N/A\nHighlights:\nIndex teaser.");
    let search_envelope =
        json!({"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":text}]}});
    assistant::web_search::tests::Server::new(
        200,
        format!("event: message\r\ndata: {search_envelope}\r\n\r\n"),
        Duration::ZERO,
    )
}

#[tokio::test]
#[ignore = "acceptance: build bundled Pi runtime first; all HTTP uses bounded loopback fixtures"]
async fn bundled_worker_daily_public_research() {
    let root = tempfile::tempdir().unwrap();
    let app = root.path().canonicalize().unwrap();
    let search = search_fixture(PAGE);
    let public = Server::start(vec![
        redirect(FINAL_PAGE),
        response("text/html", b"<title>Fixture character</title><main>Field notes confirm a warm gold lantern.</main>"),
    ]);
    let provider = serve_requests_with_body(4, |turn, request, socket| {
        let results = tool_results(request);
        let call = match turn {
            0 => Some(("web_search", json!({"query":"fixture character notes"}))),
            1 => {
                let source = &results[0]["sources"][0]["url"];
                assert_eq!(source, PAGE);
                Some(("web_fetch", json!({"url":source})))
            }
            2 => {
                assert_eq!(results[1]["url"], FINAL_PAGE);
                assert_eq!(results[1]["requestedUrl"], PAGE);
                assert_eq!(results[1]["status"], 200);
                assert_eq!(results[1]["truncated"], false);
                assert_eq!(results[1]["images"], json!([]));
                assert!(results[1]["content"]
                    .as_str()
                    .unwrap()
                    .contains("warm gold lantern"));
                Some((
                    "write",
                    json!({"path":"summary.md","content": format!("{}\n\nSource: {}\n", results[1]["content"].as_str().unwrap(), results[1]["url"].as_str().unwrap())}),
                ))
            }
            _ => {
                assert_eq!(results[2]["ok"], true);
                None
            }
        };
        send_model_response(socket, turn, call);
    });
    let (workspace, task, approvals) = drive(
        &app,
        &public,
        Some(&search),
        &provider.url,
        "查找并核对公开资料，保存摘要和来源。",
        false,
    )
    .await;
    let summary = fs::read_to_string(workspace.join("summary.md")).unwrap();
    assert!(summary.contains("warm gold lantern") && summary.contains(FINAL_PAGE));
    assert_eq!(approvals, ["search", "fetch"]);
    assert_eq!(task["operations"][1]["tool"], "web_fetch");
    assert!(!task.to_string().contains("warm gold lantern"));
    provider.finish().await;
    public.finish(2);
}

#[tokio::test]
#[ignore = "acceptance: bundled Pi, managed Python and authoring component; no external HTTP"]
async fn bundled_worker_daily_image_to_validated_pet() {
    let root = tempfile::tempdir().unwrap();
    let app = root.path().canonicalize().unwrap();
    let image = image::RgbaImage::from_fn(96, 96, |x, y| {
        if (22..74).contains(&x) && (20..74).contains(&y) {
            image::Rgba([245, 145, 75, 255])
        } else {
            image::Rgba([0, 0, 0, 0])
        }
    });
    let mut image_bytes = std::io::Cursor::new(Vec::new());
    image
        .write_to(&mut image_bytes, image::ImageFormat::Png)
        .unwrap();
    let image_bytes = image_bytes.into_inner();
    let source_hash = format!("{:x}", Sha256::digest(&image_bytes));
    let search = search_fixture(FINAL_PAGE);
    let public = Server::start(vec![
        response("text/html", b"<title>Fixture character</title><main><img src='portrait.png' alt='Lantern character standing'></main>"),
        response("image/png", &image_bytes),
    ]);
    let provider_hash = source_hash.clone();
    let provider = serve_requests_with_body(9, move |turn, request, socket| {
        let results = tool_results(request);
        let call = match turn {
            0 => Some((
                "web_search",
                json!({"query":"fixture lantern character portrait"}),
            )),
            1 => {
                let source = &results[0]["sources"][0]["url"];
                assert_eq!(source, FINAL_PAGE);
                Some(("web_fetch", json!({"url":source})))
            }
            2 => {
                assert_eq!(results[1]["images"][0]["url"], IMAGE);
                Some((
                    "image_import",
                    json!({"url":results[1]["images"][0]["url"],"sourceUrl":results[1]["url"]}),
                ))
            }
            3 => {
                assert_eq!(results[2]["sha256"], provider_hash);
                Some(("view_image", json!({"path":results[2]["artifactPath"]})))
            }
            4 => {
                assert_eq!(results[3]["code"], "viewed");
                assert_eq!(results[3]["hash"], provider_hash);
                Some((
                    "image_crop",
                    json!({"path":results[2]["artifactPath"],"x":8,"y":8,"width":80,"height":80,
                    "expectedHash":results[3]["hash"]}),
                ))
            }
            5 => {
                assert_eq!(results[4]["code"], "cropped");
                assert_eq!(results[4]["width"], 80);
                Some(("view_image", json!({"path":results[4]["artifactPath"]})))
            }
            6 => {
                assert_eq!(results[5]["hash"], results[4]["sha256"]);
                assert!(request["messages"].to_string().contains("data:image/"));
                Some(("skills_load", json!({"skillId":SKILL})))
            }
            7 => {
                let artifact = results[4]["artifactPath"].as_str().unwrap();
                let config = json!({
                    "format":"zpet-authoring-config","version":1,
                    "metadata":{"id":"daily-lantern","name":"验收灯灵","version":"1.0.0"},
                    "images":{"idle":artifact.strip_prefix("authoring/").unwrap()}
                });
                Some((
                    "skill_run",
                    json!({"skillId":SKILL,"revision":results[6]["fingerprint"],
                    "entrypoint":"scripts/assemble.py","runtime":"python","inputs":[artifact],
                    "args":["--config-chunk",config.to_string()]}),
                ))
            }
            _ => {
                assert_eq!(results[7]["exitCode"], 0, "{}", results[7]);
                assert!(
                    results[7]["content"]
                        .as_str()
                        .unwrap()
                        .contains("\"canonicalValidation\":\"passed\""),
                    "{}",
                    results[7]
                );
                None
            }
        };
        send_model_response(socket, turn, call);
    });
    let (workspace, _, approvals) = drive(
        &app,
        &public,
        Some(&search),
        &provider.url,
        "从公开资料导入灯灵立绘，检查并裁切后，制作并校验桌宠包。",
        true,
    )
    .await;
    assert_eq!(approvals, ["search", "fetch", "import-image"]);
    let requests: Vec<_> = provider.request.try_iter().collect();
    let receipts = tool_results(&requests.last().unwrap().1);
    let original = workspace.join(receipts[2]["artifactPath"].as_str().unwrap());
    let crop = workspace.join(receipts[4]["artifactPath"].as_str().unwrap());
    assert_eq!(fs::read(original).unwrap(), image_bytes);
    let crop_bytes = fs::read(&crop).unwrap();
    assert_eq!(
        format!("{:x}", Sha256::digest(&crop_bytes)),
        receipts[4]["sha256"]
    );
    assert_eq!(
        image::open(crop).unwrap().into_rgba8(),
        image::imageops::crop_imm(&image, 8, 8, 80, 80).to_image()
    );
    let provenance = workspace.join(receipts[4]["provenancePath"].as_str().unwrap());
    let saved: Value = serde_json::from_slice(&fs::read(provenance).unwrap()).unwrap();
    assert_eq!(saved["sha256"], receipts[4]["sha256"]);
    let run = workspace.join(receipts[7]["runDirectory"].as_str().unwrap());
    let package = fs::read(run.join("package.zpet")).unwrap();
    let validation: Value =
        serde_json::from_slice(&fs::read(run.join("package.report.json")).unwrap()).unwrap();
    assert_eq!(validation["canonicalValidation"], "passed");
    assert_eq!(
        validation["sha256"],
        format!("{:x}", Sha256::digest(&package))
    );
    assert!(validation["assetCount"].as_u64().unwrap() > 0);
    provider.finish().await;
    public.finish(2);
}
