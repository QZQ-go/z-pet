//! Real Windows filesystem regressions for the native Pi file broker.
use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(1);
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-windows-files-{}-{} 中文 空格",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        Self(root)
    }
    fn task(&self, name: &str) -> TaskGuard {
        begin_task_at(
            &self.0.join("app"),
            "windows-files",
            name,
            "pet-chat",
            "整理资料",
        )
        .unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
async fn execute(task: &mut TaskGuard, name: &str, args: Value) -> Value {
    let (_send, mut cancel) = watch::channel(false);
    match tokio::time::timeout(
        std::time::Duration::from_secs(5),
        task.authorize(name, &args, &mut cancel),
    )
    .await
    .expect("unexpected permission prompt")
    {
        Ok(operation) => operation.execute(|| false).result,
        Err(result) => result,
    }
}

#[tokio::test]
async fn windows_six_file_tools_handle_unicode_nested_paths_and_durable_backups() {
    let fixture = Fixture::new();
    let mut task = fixture.task("six-file-tools");
    let relative = "中文 目录/工作 报告.json";
    let original = "第一行\n{\"status\":\"draft\"}\n第三行\n";
    let created = execute(
        &mut task,
        "write",
        json!({"path":relative,"content":original}),
    )
    .await;
    assert_eq!(created["code"], "created", "{created}");
    let target = task.workspace_path().join(relative);
    assert_eq!(fs::read_to_string(&target).unwrap(), original);
    assert!(files::inspect(target.parent().unwrap()).unwrap().directory);

    let read = execute(
        &mut task,
        "read",
        json!({"path":relative,"offset":2,"limit":1}),
    )
    .await;
    assert_eq!(read["content"], "{\"status\":\"draft\"}\n", "{read}");
    assert_eq!(read["nextOffset"], 3);
    let listed = execute(&mut task, "ls", json!({})).await;
    assert_eq!(listed["entries"][0]["kind"], "directory", "{listed}");
    let found = execute(&mut task, "find", json!({"pattern":"中文 目录/*.json"})).await;
    assert_eq!(found["entries"].as_array().unwrap().len(), 1, "{found}");
    let searched = execute(
        &mut task,
        "grep",
        json!({"pattern":"DRAFT","ignoreCase":true,"glob":"中文 目录/*.json"}),
    )
    .await;
    assert_eq!(searched["matches"][0]["line"], 2, "{searched}");

    let edited = execute(
        &mut task,
        "edit",
        json!({"path":relative,"edits":[{"oldText":"draft","newText":"完成"}]}),
    )
    .await;
    assert_eq!(edited["code"], "updated", "{edited}");
    assert_eq!(
        fs::read_to_string(edited["backupPath"].as_str().unwrap()).unwrap(),
        original
    );
    let updated = fs::read_to_string(&target).unwrap();
    assert!(updated.contains("完成"));
    let overwritten = execute(
        &mut task,
        "write",
        json!({"path":relative,"content":"最终版本"}),
    )
    .await;
    assert_eq!(overwritten["code"], "updated", "{overwritten}");
    assert_eq!(
        fs::read_to_string(overwritten["backupPath"].as_str().unwrap()).unwrap(),
        updated
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "最终版本");
}

#[tokio::test]
async fn windows_workspace_case_and_drive_prefix_aliases_do_not_request_external_approval() {
    let fixture = Fixture::new();
    let mut task = fixture.task("workspace-alias");
    let workspace = task.workspace_path().to_owned();
    fs::write(workspace.join("MiXeD.txt"), "same file").unwrap();
    let alias = workspace
        .join("mixed.TXT")
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_ascii_uppercase();
    let read = execute(&mut task, "read", json!({"path":alias})).await;
    assert_eq!(read["content"], "same file", "{read}");
    let created = execute(&mut task, "write", json!({"path":format!("{}/NEW DIR/new.txt",workspace.to_string_lossy().trim_start_matches(r"\\?\").to_ascii_uppercase()),"content":"new"})).await;
    assert_eq!(created["code"], "created", "{created}");
}

#[test]
fn windows_rejects_ambiguous_paths_devices_streams_and_parent_traversal() {
    let fixture = Fixture::new();
    for path in [
        r"C:relative.txt",
        r"\rooted.txt",
        r"/rooted.txt",
        r"file.txt:secret",
        r"file.txt::$DATA",
        r"NUL.txt",
        r"COM1",
        r"lpt².log",
        r"CONIN$",
        r"trailing.\file.txt",
        r"trailing \file.txt",
        r"..\outside.txt",
        r"\\.\PIPE\hidden",
        r"\\?\GLOBALROOT\Device\HarddiskVolume1\file.txt",
    ] {
        assert_eq!(
            files::absolute(path, &fixture.0),
            Err("invalid-path"),
            "{path}"
        );
    }
}

#[test]
fn windows_cancelled_creation_removes_the_exact_new_file() {
    let fixture = Fixture::new();
    let target = fixture.0.join("cancelled.txt");
    let calls = AtomicUsize::new(0);
    assert_eq!(
        files::create(&target, "never written", || calls
            .fetch_add(1, Ordering::SeqCst)
            > 0),
        Err("cancelled")
    );
    assert!(!target.exists(), "cancelled create left a partial file");
}

#[tokio::test]
async fn windows_private_roots_and_hardlinks_are_denied_in_full_mode() {
    let fixture = Fixture::new();
    let mut task = fixture.task("private-roots");
    let private = fixture.0.join("Private Credentials");
    fs::create_dir(&private).unwrap();
    let secret = private.join("credentials.json");
    fs::write(&secret, "test-only-secret").unwrap();
    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.private_roots = PrivateRoot::paths(private.clone());
    }
    let alias = secret
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_ascii_uppercase();
    let denied = execute(&mut task, "read", json!({"path":alias})).await;
    assert_eq!(denied["code"], "private-app-data", "{denied}");
    let denied_create = execute(
        &mut task,
        "write",
        json!({"path":private.join("new/note.txt"),"content":"forbidden"}),
    )
    .await;
    assert_eq!(denied_create["code"], "private-app-data", "{denied_create}");
    let scanned = execute(
        &mut task,
        "grep",
        json!({"path":fixture.0,"pattern":"test-only-secret"}),
    )
    .await;
    assert_eq!(scanned["matches"], json!([]), "{scanned}");
    let link = task.workspace_path().join("linked.json");
    fs::hard_link(&secret, &link).unwrap();
    let linked = execute(&mut task, "read", json!({"path":"linked.json"})).await;
    assert_eq!(linked["code"], "hard-link-not-supported", "{linked}");
    assert_eq!(fs::read_to_string(&secret).unwrap(), "test-only-secret");
}

#[tokio::test]
async fn windows_future_private_root_remains_protected_across_drive_prefix_and_case_aliases() {
    let fixture = Fixture::new();
    let mut task = fixture.task("future-private-root");
    let private = fixture.0.join("Future Credentials");
    let ordinary = private
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_owned();
    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.private_roots = PrivateRoot::paths(PathBuf::from(&ordinary));
    }
    let result = execute(
        &mut task,
        "write",
        json!({"path":format!("{}/new.json", ordinary.to_ascii_uppercase()),"content":"forbidden"}),
    )
    .await;
    assert_eq!(result["code"], "private-app-data", "{result}");
    assert!(!private.exists());
}

#[tokio::test]
async fn windows_junctions_are_never_followed_by_file_tools() {
    use std::os::windows::process::CommandExt;
    let fixture = Fixture::new();
    let mut task = fixture.task("junction");
    let outside = fixture.0.join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("secret.txt"), "outside").unwrap();
    let junction = task.workspace_path().join("junction");
    let status = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", "New-Item -ItemType Junction -Path $env:ZPET_TEST_JUNCTION_PATH -Value $env:ZPET_TEST_JUNCTION_TARGET -ErrorAction Stop | Out-Null"])
        .env("ZPET_TEST_JUNCTION_PATH", &junction)
        .env("ZPET_TEST_JUNCTION_TARGET", &outside)
        .creation_flags(0x08000000)
        .status().unwrap();
    assert!(status.success(), "could not create test junction");
    for (tool, args) in [
        ("read", json!({"path":"junction/secret.txt"})),
        ("ls", json!({"path":"junction"})),
        (
            "write",
            json!({"path":"junction/new.txt","content":"forbidden"}),
        ),
    ] {
        let result = execute(&mut task, tool, args).await;
        assert_eq!(
            result["code"], "symlink-or-invalid-directory",
            "{tool}: {result}"
        );
    }
    fs::remove_dir(&junction).unwrap();
    assert!(!outside.join("new.txt").exists());
}
