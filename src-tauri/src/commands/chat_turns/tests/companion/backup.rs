use super::*;
use crate::commands::profile_backup::{export, restore, ExportOptions, Part, RestoreOptions};
use rusqlite::Connection;

#[test]
fn interrupted_upgrade_and_offline_snapshots_keep_the_two_stores_and_pi_files_together() {
    let temp = tempfile::tempdir().unwrap();
    let profile = |name: &str| {
        let home = temp.path().canonicalize().unwrap().join(name);
        fs::create_dir_all(&home).unwrap();
        Profile::new(home.clone(), home.join("credentials.json"))
    };
    let source = profile("source");
    let root = source.conversations_root();
    fs::create_dir_all(root.join("attachments/a")).unwrap();
    fs::write(root.join("attachments/a/old.png"), b"old").unwrap();
    let memory = Path::new("assistant-private/cat/MEMORY.md");
    fs::create_dir_all(source.data_root().join(memory.parent().unwrap())).unwrap();
    fs::write(source.data_root().join(memory), "keep").unwrap();
    let index = root.join("chat.sqlite");
    let turns = root.join(DATABASE_FILE);
    chat_database::companion_tests::seed_v10(&index);
    Connection::open(&turns).unwrap().execute_batch(
        "CREATE TABLE turn_sessions (conversation_id TEXT PRIMARY KEY NOT NULL, suite_id TEXT NOT NULL, pi_session_id TEXT UNIQUE NOT NULL);
         INSERT INTO turn_sessions VALUES ('a','cat','old-pi');",
    ).unwrap();
    let snapshot = || {
        PathBuf::from(
            export(&source, &ExportOptions::default())
                .unwrap()
                .directory,
        )
    };
    let before = snapshot();
    // Simulate a process exit after only the first schema committed.
    drop(TurnStore::open(&turns).unwrap());
    let host = TurnHost::open(&turns).unwrap();
    today(&host, "2026-12-25");
    let input = draft(&host, "cat", "one");
    let turn = open_turn(&host, &input);
    let file = commit_to_session(
        &host,
        &root,
        &turn,
        &[None, user("Message one"), reply("ok")],
    );
    drop(host);
    // Restart recovers a Pi commit, without issuing another request.
    let host = TurnHost::open(&turns).unwrap();
    assert_eq!(state(&host, &turn.target), TurnState::Succeeded);
    drop(host);
    let after = snapshot();
    let only = RestoreOptions {
        parts: Some(vec![Part::Conversations]),
        ..Default::default()
    };
    for (name, options) in [
        ("full", RestoreOptions::default()),
        ("partial", only.clone()),
    ] {
        let target = profile(name);
        restore(&after, &target, &options).unwrap();
        let restored = target.conversations_root();
        assert_eq!(target.data_root().join(memory).exists(), name == "full");
        assert_eq!(
            fs::read(restored.join("attachments/a/old.png")).unwrap(),
            b"old"
        );
        let pi = Path::new(store::SESSION_DIRECTORY).join(&file);
        assert_eq!(
            fs::read(restored.join(&pi)).unwrap(),
            fs::read(root.join(&pi)).unwrap()
        );
        let host = TurnHost::open(&restored.join(DATABASE_FILE)).unwrap();
        today(&host, "2026-12-25");
        let target = resolve(&host, "cat");
        assert_eq!(target.conversation_id, input.conversation_id);
        assert_eq!(target.model_selection, Some(model("account-a")));
        assert_eq!(target.model_version, 1);
        assert_eq!(state(&host, &turn.target), TurnState::Succeeded);
        let work: String = Connection::open(restored.join("chat.sqlite"))
            .unwrap()
            .query_row(
                "SELECT value FROM chat_meta WHERE key='work_session_id:cat'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(work, "a");
    }
    restore(&before, &source, &only).unwrap();
    assert_eq!(
        fs::read_to_string(source.data_root().join(memory)).unwrap(),
        "keep"
    );
    let marker: String = Connection::open(index)
        .unwrap()
        .query_row(
            "SELECT value FROM chat_meta WHERE key='schema_version'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(marker, "10");
    let db = Connection::open(turns).unwrap();
    assert_eq!(
        db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
    assert_eq!(
        db.query_row("SELECT pi_session_id FROM turn_sessions", [], |row| row
            .get::<_, String>(
            0
        ))
        .unwrap(),
        "old-pi"
    );
    assert!(!root.join(store::SESSION_DIRECTORY).join(file).exists());
}
