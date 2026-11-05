//! ZP-2026-0159 D: controlled chat-attachment references
//! (`zpet-attachment:<sessionId>/<attachmentId>`) resolve through the chat
//! database's suite ownership and never widen into arbitrary file access.
use super::*;
use crate::commands::chat_database::history_view;
use rusqlite::{params, Connection};

struct Fixture {
    root: tempfile::TempDir,
    database: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let database = root
            .path()
            .canonicalize()
            .unwrap()
            .join("local-data/chat/chat.sqlite");
        history_view::initialize_test_database(&database).unwrap();
        Self { root, database }
    }

    fn task(&self, id: &str) -> TaskGuard {
        let mut task = begin_task_at(
            &self.root.path().join("app-data"),
            "image-pet",
            id,
            "pet-chat",
            "看看这张附件图",
        )
        .unwrap();
        task.set_test_history(self.database.clone(), history_view::Context::capture());
        task
    }

    /// Bind one PNG attachment to a session owned by `suite_id`.
    fn attach(&self, session: &str, attachment: &str, suite_id: &str, bytes: &[u8]) {
        let connection = Connection::open(&self.database).unwrap();
        connection
            .execute(
                "INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at)
                 VALUES (?1, 'attachment session', 'user-renamed', ?2, 'now', 'now')",
                params![session, suite_id],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO chat_messages (id, session_id, role, content, include_in_ai_history, created_at, sequence)
                 VALUES (?1, ?2, 'user', 'see attachment', 1, 'now', 0)",
                params![format!("{session}-m1"), session],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO chat_attachments (id, session_id, message_id, kind, media_type,
                   display_name, size_bytes, width, height, storage_ref, created_at)
                 VALUES (?1, ?2, ?3, 'image', 'image/png', '附件图.png', ?4, 8, 6, ?5, 'now')",
                params![
                    attachment,
                    session,
                    format!("{session}-m1"),
                    bytes.len() as i64,
                    format!("chat/attachments/{session}/{attachment}.png"),
                ],
            )
            .unwrap();
        let file = self
            .database
            .parent()
            .unwrap()
            .join("attachments")
            .join(session)
            .join(format!("{attachment}.png"));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, bytes).unwrap();
    }
}

fn fixture_png() -> Vec<u8> {
    let image = image::RgbImage::from_fn(8, 6, |x, y| {
        image::Rgb([(x * 30) as u8, (y * 40) as u8, 128])
    });
    let mut bytes = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    bytes
}

async fn view(task: &mut TaskGuard, path: &str) -> (Value, Option<Value>) {
    let (_sender, mut cancel) = watch::channel(false);
    match task
        .authorize("view_image", &json!({"path": path}), &mut cancel)
        .await
    {
        Ok(operation) => {
            let outcome = operation.execute_async(&mut cancel).await;
            let image = outcome.image.map(
                |payload| json!({"mimeType": payload.mime_type, "chars": payload.base64.len()}),
            );
            (outcome.result, image)
        }
        Err(result) => (result, None),
    }
}

#[tokio::test]
async fn attachment_reference_reads_suite_owned_image_without_approval() {
    let fixture = Fixture::new();
    fixture.attach("session-1", "attach-1", "image-pet", &fixture_png());
    let mut task = fixture.task("attachment-view");
    let (result, image) = view(&mut task, "zpet-attachment:session-1/attach-1").await;
    assert_eq!(result["ok"], true, "{result}");
    assert_eq!(result["code"], "viewed");
    // The model-facing identity stays the logical reference, not the store path.
    assert_eq!(result["path"], "zpet-attachment:session-1/attach-1");
    assert!(image.is_some());
    let state = task.state.lock().unwrap();
    // A suite-owned attachment read needs no external-path approval or grant.
    assert!(state.tasks[0].approval.is_none());
    assert!(state.active[&task.id].grants.is_empty());
    assert_eq!(
        state.tasks[0].operations[0].path,
        "zpet-attachment:session-1/attach-1"
    );
    drop(state);
    task.finish("completed");
}

#[tokio::test]
async fn attachment_reference_fails_closed_across_suites_and_unknown_ids() {
    let fixture = Fixture::new();
    fixture.attach(
        "session-other",
        "attach-other",
        "another-pet",
        &fixture_png(),
    );
    let mut task = fixture.task("attachment-foreign");
    // A session owned by another suite is indistinguishable from a missing one.
    let (result, image) = view(&mut task, "zpet-attachment:session-other/attach-other").await;
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "attachment-not-found");
    assert!(image.is_none());
    let (missing, _) = view(&mut task, "zpet-attachment:session-none/attach-none").await;
    assert_eq!(missing["code"], "attachment-not-found");
    // Plain text tools never enter the attachment namespace: the reference
    // stays an unresolvable workspace-relative path for them.
    let (_sender, mut cancel) = watch::channel(false);
    let rejected = task
        .authorize(
            "read",
            &json!({"path": "zpet-attachment:session-other/attach-other"}),
            &mut cancel,
        )
        .await;
    let rejected = match rejected {
        Ok(_) => panic!("text read must not resolve attachment references"),
        Err(result) => result,
    };
    assert_eq!(rejected["ok"], false);
    assert_ne!(rejected["code"], "attachment-not-found");
    task.finish("completed");
}

#[tokio::test]
async fn attachment_reference_rejects_tampered_files_and_deletions() {
    let fixture = Fixture::new();
    fixture.attach("session-2", "attach-2", "image-pet", &fixture_png());
    let store_file = fixture
        .database
        .parent()
        .unwrap()
        .join("attachments/session-2/attach-2.png");
    // Tamper with the stored bytes: magic validation fails closed instead of
    // silently reading whatever now sits at the reference.
    std::fs::write(&store_file, b"not-an-image-anymore").unwrap();
    let mut task = fixture.task("attachment-tampered");
    let (result, image) = view(&mut task, "zpet-attachment:session-2/attach-2").await;
    assert_eq!(result["ok"], false, "{result}");
    assert_eq!(result["code"], "unsupported-image-format");
    assert!(image.is_none());
    task.finish("completed");
    // Delete the file after binding: still one clear terminal state.
    std::fs::remove_file(&store_file).unwrap();
    let mut task = fixture.task("attachment-deleted");
    let (result, _) = view(&mut task, "zpet-attachment:session-2/attach-2").await;
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "attachment-not-found");
    task.finish("completed");
}

#[tokio::test]
async fn analyze_image_accepts_attachment_references_through_the_same_boundary() {
    let fixture = Fixture::new();
    fixture.attach("session-3", "attach-3", "image-pet", &fixture_png());
    let mut task = fixture.task("attachment-analyze");
    // Without a frozen analysis route the reference still resolves and the
    // tool call ends in the one unconfigured terminal code.
    let (_sender, mut cancel) = watch::channel(false);
    let result = match task
        .authorize(
            "analyze_image",
            &json!({"path": "zpet-attachment:session-3/attach-3", "prompt": "图里是什么"}),
            &mut cancel,
        )
        .await
    {
        Ok(operation) => operation.execute_async(&mut cancel).await.result,
        Err(result) => result,
    };
    assert_eq!(result["ok"], false, "{result}");
    assert_eq!(result["code"], "image-analysis-unconfigured");
    let state = task.state.lock().unwrap();
    assert_eq!(
        state.tasks[0].operations[0].path,
        "zpet-attachment:session-3/attach-3"
    );
    drop(state);
    task.finish("completed");
}
