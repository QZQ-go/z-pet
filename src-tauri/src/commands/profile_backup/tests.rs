use super::*;

fn fixture() -> (tempfile::TempDir, Profile) {
    // macOS 的 temp_dir 位于 /var：用真实路径比较。
    let root = tempfile::tempdir().unwrap();
    let home = root.path().canonicalize().unwrap().join("profile");
    fs::create_dir_all(&home).unwrap();
    (
        root,
        Profile::new(home.clone(), home.join("credentials.json")),
    )
}

fn write(directory: &Path, relative: &str, content: &str) {
    let path = directory.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

fn read(directory: &Path, relative: &str) -> String {
    fs::read_to_string(directory.join(relative)).unwrap()
}

fn seed(profile: &Profile) {
    let home = profile.home();
    write(
        &profile.settings_root(),
        "ai-settings.json",
        r#"{"state":{}}"#,
    );
    write(
        &profile::suite_library_directory(&profile.data_root()),
        "preferences.json",
        r#"{"preferences":{"suiteLibrary":{"suites":[{"actionGroupsV2":{"groups":[{"lines":[
          {"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip","cues":[
            {"atMs":800,"text":"出发"},
            {"atMs":8200,"text":"累了","bubblePlacement":{"center":{"x":-0.2,"y":0.4},"tip":{"x":0.64,"y":0.48}}}
          ]}
        ]}]}}]}}}"#,
    );
    write(&profile.conversations_root(), "attachments/a.png", "png");
    write(&profile.assets_root(), "installed-assets.json", "{}");
    write(&profile.skills_root(), "registry.json", "{}");
    write(
        &profile::assistant_private_directory(&profile.data_root()),
        "abc/state.json",
        "{}",
    );
    write(&home.join("workspace"), "projects/鲸鱼娘/README.md", "工程");
    write(&home.join("workspace-01c550b5d112"), "笔记.md", "专属");
    write(&home.join("data/other-store"), "x.json", "{}");
    write(home, "credentials.json", r#"{"token":"secret"}"#);
    write(home, "data/backups/old/manifest.json", "{}");
}

fn tree(root: &Path, prefix: &str, out: &mut Vec<(String, String)>) {
    let mut skipped = Vec::new();
    let mut files = Vec::new();
    collect(root, prefix, &mut skipped, &mut files).unwrap();
    assert!(skipped.is_empty(), "{skipped:?}");
    for file in files {
        out.push((file.clone(), read(root, &file)));
    }
}

fn export_directory(receipt: &Receipt) -> PathBuf {
    PathBuf::from(&receipt.directory)
}

fn manifest_of(receipt: &Receipt) -> Manifest {
    serde_json::from_slice(&fs::read(export_directory(receipt).join(MANIFEST_FILE)).unwrap())
        .unwrap()
}

#[test]
fn export_lists_every_part_with_hashes_and_leaves_credentials_and_backups_out() {
    let (_root, profile) = fixture();
    seed(&profile);
    let home = profile.home();
    #[cfg(unix)]
    std::os::unix::fs::symlink(home.join("workspace/projects"), home.join("workspace/链接"))
        .unwrap();
    let receipt = export(&profile, &ExportOptions::default()).unwrap();
    let directory = export_directory(&receipt);
    assert!(directory.starts_with(home.join("data/backups")));
    assert!(
        directory
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with("z-pet-profile-20")
                && name.len() == "z-pet-profile-20261128T031500Z-abcdef".len()),
        "{directory:?}"
    );
    assert_eq!(receipt.file_count, 9);
    assert_eq!(
        receipt.parts,
        [
            "settings",
            "suite-library",
            "conversations",
            "assets",
            "skills",
            "assistant-private",
            "workspace",
            "data-other"
        ]
    );
    assert_eq!(receipt.skipped, ["workspace/链接"]);
    let manifest = manifest_of(&receipt);
    assert_eq!(manifest.format, "z-pet-profile-export");
    assert_eq!(manifest.includes_credentials, false);
    assert_eq!(manifest.app_version, env!("CARGO_PKG_VERSION"));
    let paths: Vec<&str> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();
    assert_eq!(
        paths,
        [
            "data/assets/installed-assets.json",
            "data/assistant-private/abc/state.json",
            "data/conversations/attachments/a.png",
            "data/other-store/x.json",
            "data/settings/ai-settings.json",
            "data/skills/registry.json",
            "data/suite-library/preferences.json",
            "workspace-01c550b5d112/笔记.md",
            "workspace/projects/鲸鱼娘/README.md",
        ]
    );
    for file in &manifest.files {
        let (bytes, sha256) = hash_file(&directory.join(DATA_DIRECTORY).join(&file.path)).unwrap();
        assert_eq!((bytes, sha256.as_str()), (file.bytes, file.sha256.as_str()));
    }
    assert!(manifest.files.iter().all(|file| !file.sqlite));
    assert_eq!(
        manifest
            .files
            .iter()
            .map(|file| file.part)
            .collect::<Vec<_>>(),
        [
            Part::Assets,
            Part::AssistantPrivate,
            Part::Conversations,
            Part::DataOther,
            Part::Settings,
            Part::Skills,
            Part::SuiteLibrary,
            Part::Workspace,
            Part::Workspace,
        ]
    );
    assert!(!directory
        .join(DATA_DIRECTORY)
        .join("credentials.json")
        .exists());
    assert!(!paths.iter().any(|path| path.starts_with("data/backups")));
    // 回执最后写入，记录清单哈希；整份导出通过校验。
    let manifest_bytes = fs::read(directory.join(MANIFEST_FILE)).unwrap();
    assert_eq!(
        receipt.manifest_sha256,
        format!("{:x}", Sha256::digest(&manifest_bytes))
    );
    let stored: Receipt =
        serde_json::from_slice(&fs::read(directory.join(RECEIPT_FILE)).unwrap()).unwrap();
    assert_eq!(stored.directory, receipt.directory);
    assert_eq!(stored.manifest_sha256, receipt.manifest_sha256);
    assert_eq!(
        verify(&directory).unwrap().manifest_sha256,
        receipt.manifest_sha256
    );
}

#[test]
fn credentials_are_exported_only_on_request_and_kept_private() {
    let (_root, profile) = fixture();
    seed(&profile);
    let receipt = export(
        &profile,
        &ExportOptions {
            destination: None,
            include_credentials: true,
        },
    )
    .unwrap();
    let directory = export_directory(&receipt);
    let manifest = manifest_of(&receipt);
    assert_eq!(manifest.includes_credentials, true);
    let entry = manifest
        .files
        .iter()
        .find(|file| file.part == Part::Credentials)
        .unwrap();
    assert_eq!(entry.path, "credentials.json");
    assert_eq!(
        read(&directory.join(DATA_DIRECTORY), "credentials.json"),
        r#"{"token":"secret"}"#
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(directory.join(DATA_DIRECTORY).join("credentials.json"))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
    }
    verify(&directory).unwrap();
}

/// 处于 WAL 模式、连接未关闭、检查点被关掉的聊天库：已提交的行只存在于 WAL 里。
fn open_chat_database(path: &Path) -> Connection {
    let connection = Connection::open(path).unwrap();
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .unwrap();
    connection
        .pragma_update(None, "wal_autocheckpoint", 0)
        .unwrap();
    connection
        .execute(
            "CREATE TABLE messages (id INTEGER PRIMARY KEY, body TEXT)",
            [],
        )
        .unwrap();
    connection
        .execute(
            "INSERT INTO messages (body) VALUES ('one'), ('two'), ('three')",
            [],
        )
        .unwrap();
    connection
}
fn count_messages(path: &Path) -> i64 {
    let connection = Connection::open(path).unwrap();
    connection
        .query_row("SELECT count(*) FROM messages", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn the_chat_database_is_exported_as_a_consistent_snapshot() {
    let (_root, profile) = fixture();
    seed(&profile);
    let database = profile.conversations_root().join(CHAT_DATABASE_FILE);
    // 连接保持打开：导出期间 WAL 里有已提交、未检查点的内容。
    let connection = open_chat_database(&database);
    assert!(database.with_extension("sqlite-wal").exists());
    let receipt = export(&profile, &ExportOptions::default()).unwrap();
    let manifest = manifest_of(&receipt);
    let entry = manifest
        .files
        .iter()
        .find(|file| file.path == "data/conversations/chat.sqlite")
        .unwrap();
    assert!(entry.sqlite);
    let directory = export_directory(&receipt);
    let snapshot = directory
        .join(DATA_DIRECTORY)
        .join("data/conversations/chat.sqlite");
    assert!(!directory
        .join(DATA_DIRECTORY)
        .join("data/conversations/chat.sqlite-wal")
        .exists());
    assert_eq!(count_messages(&snapshot), 3);
    assert!(sqlite_ok(&snapshot));
    verify(&directory).unwrap();
    drop(connection);
}

fn second_profile(root: &Path) -> Profile {
    let home = root.join("second");
    fs::create_dir_all(&home).unwrap();
    Profile::new(home.clone(), home.join("credentials.json"))
}

#[test]
fn restore_rebuilds_the_profile_keeps_originals_and_needs_opt_in_for_credentials() {
    let (root, profile) = fixture();
    seed(&profile);
    let database = profile.conversations_root().join(CHAT_DATABASE_FILE);
    drop(open_chat_database(&database));
    let receipt = export(
        &profile,
        &ExportOptions {
            destination: None,
            include_credentials: true,
        },
    )
    .unwrap();
    let source = export_directory(&receipt);

    // 另一个 profile：各分区里都是不同的旧内容，另有一个导出里没有的专属工作区。
    let target = second_profile(root.path());
    let target_home = target.home();
    write(&target.settings_root(), "ai-settings.json", "旧设置");
    write(&target.settings_root(), "只在这里.md", "不该被动");
    write(
        &target_home.join("workspace"),
        "projects/旧工程/README.md",
        "旧工程",
    );
    write(
        target_home,
        "workspace-aaaaaaaaaaaa/保留.md",
        "导出里没有的工作区",
    );
    write(target_home, "credentials.json", r#"{"token":"old"}"#);
    let restored = restore(&source, &target, &RestoreOptions::default()).unwrap();
    assert_eq!(restored.verified, true);
    assert_eq!(restored.file_count, 10);
    assert_eq!(
        restored.parts,
        [
            "settings",
            "suite-library",
            "conversations",
            "assets",
            "skills",
            "assistant-private",
            "workspace",
            "data-other"
        ]
    );
    assert_eq!(
        restored.units,
        [
            "data/assets",
            "data/assistant-private",
            "data/conversations",
            "data/other-store",
            "data/settings",
            "data/skills",
            "data/suite-library",
            "workspace-01c550b5d112",
            "workspace"
        ]
    );
    // 导出里的内容原样落位。
    // SQLite 快照是重新整理过的单文件库，与源文件字节不同，按内容另行核对。
    for file in manifest_of(&receipt)
        .files
        .iter()
        .filter(|file| file.part != Part::Credentials && !file.sqlite)
    {
        assert_eq!(
            fs::read(target_home.join(&file.path)).unwrap(),
            fs::read(profile.home().join(&file.path)).unwrap(),
            "{}",
            file.path
        );
    }
    assert_eq!(
        count_messages(&target.conversations_root().join(CHAT_DATABASE_FILE)),
        3
    );
    // 被替换下来的原件进了 pre-restore；导出里没有的工作区保持不动。
    let pre_restore = PathBuf::from(restored.pre_restore.as_deref().unwrap());
    assert!(pre_restore.starts_with(target_home.join("data/backups")));
    assert_eq!(
        read(&pre_restore, "data/settings/ai-settings.json"),
        "旧设置"
    );
    assert_eq!(read(&pre_restore, "data/settings/只在这里.md"), "不该被动");
    assert_eq!(
        read(&pre_restore, "workspace/projects/旧工程/README.md"),
        "旧工程"
    );
    assert_eq!(
        read(target_home, "workspace-aaaaaaaaaaaa/保留.md"),
        "导出里没有的工作区"
    );
    // 凭据默认不恢复，即使导出里有。
    assert_eq!(read(target_home, "credentials.json"), r#"{"token":"old"}"#);
    let receipts: Vec<_> = fs::read_dir(target_home.join("data/backups"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("restore-receipt-"))
        .collect();
    assert_eq!(receipts.len(), 1);

    // 显式选择凭据分区并同意后才恢复凭据。
    assert_eq!(
        restore(
            &source,
            &target,
            &RestoreOptions {
                parts: Some(vec![Part::Credentials]),
                include_credentials: false,
            }
        )
        .err()
        .as_deref(),
        Some("credentials-opt-in-required")
    );
    assert_eq!(read(target_home, "credentials.json"), r#"{"token":"old"}"#);
    let credentials = restore(
        &source,
        &target,
        &RestoreOptions {
            parts: Some(vec![Part::Credentials]),
            include_credentials: true,
        },
    )
    .unwrap();
    assert_eq!(credentials.units, ["credentials.json"]);
    assert_eq!(
        read(target_home, "credentials.json"),
        r#"{"token":"secret"}"#
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(target_home.join("credentials.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    // 目标里没有原件可替换时，不产生 pre-restore 目录。
    fs::create_dir_all(root.path().join("third")).unwrap();
    let fresh = second_profile(&root.path().join("third"));
    assert_eq!(
        restore(
            &source,
            &fresh,
            &RestoreOptions {
                parts: Some(vec![Part::Credentials]),
                include_credentials: true,
            }
        )
        .unwrap()
        .pre_restore,
        None
    );
}

#[test]
fn restoring_one_part_leaves_every_other_part_alone() {
    let (root, profile) = fixture();
    seed(&profile);
    let source = export_directory(&export(&profile, &ExportOptions::default()).unwrap());
    let target = second_profile(root.path());
    let target_home = target.home();
    write(&target.settings_root(), "ai-settings.json", "旧设置");
    write(
        &target.conversations_root(),
        "attachments/旧附件.png",
        "旧附件",
    );
    write(&target.assets_root(), "installed-assets.json", "旧素材");
    let mut before: Vec<(String, String)> = Vec::new();
    tree(&target.settings_root(), "", &mut before);
    let restored = restore(
        &source,
        &target,
        &RestoreOptions {
            parts: Some(vec![Part::Conversations]),
            include_credentials: false,
        },
    )
    .unwrap();
    assert_eq!(restored.units, ["data/conversations"]);
    assert_eq!(restored.parts, ["conversations"]);
    assert_eq!(
        read(&target.conversations_root(), "attachments/a.png"),
        "png"
    );
    assert!(!target
        .conversations_root()
        .join("attachments/旧附件.png")
        .exists());
    let mut after: Vec<(String, String)> = Vec::new();
    tree(&target.settings_root(), "", &mut after);
    assert_eq!(before, after);
    assert_eq!(
        read(&target.assets_root(), "installed-assets.json"),
        "旧素材"
    );
    assert!(!target_home.join("workspace").exists());
    // 导出里没有的分区不能恢复。
    let missing = export(
        &profile,
        &ExportOptions {
            destination: None,
            include_credentials: false,
        },
    )
    .unwrap();
    assert_eq!(
        restore(
            &export_directory(&missing),
            &target,
            &RestoreOptions {
                parts: Some(vec![Part::Credentials]),
                include_credentials: true,
            }
        )
        .err()
        .as_deref(),
        Some("part-not-in-export")
    );
}

#[test]
fn parts_restore_into_a_profile_that_never_had_them() {
    let (root, profile) = fixture();
    seed(&profile);
    let source = export_directory(&export(&profile, &ExportOptions::default()).unwrap());
    // 全新的 profile：任何分区目录都还不存在，凭据文件也不存在。
    fs::create_dir_all(root.path().join("fresh")).unwrap();
    let fresh = second_profile(&root.path().join("fresh"));
    let restored = restore(&source, &fresh, &RestoreOptions::default()).unwrap();
    assert_eq!(restored.verified, true);
    assert_eq!(restored.pre_restore, None);
    assert_eq!(restored.file_count, 9);
    assert_eq!(
        restored.units,
        [
            "data/assets",
            "data/assistant-private",
            "data/conversations",
            "data/other-store",
            "data/settings",
            "data/skills",
            "data/suite-library",
            "workspace-01c550b5d112",
            "workspace"
        ]
    );
    for file in manifest_of(
        &serde_json::from_slice::<Receipt>(&fs::read(source.join(RECEIPT_FILE)).unwrap()).unwrap(),
    )
    .files
    {
        assert_eq!(
            fs::read(fresh.home().join(&file.path)).unwrap(),
            fs::read(profile.home().join(&file.path)).unwrap(),
            "{}",
            file.path
        );
    }
    assert!(!fresh.credentials_file().exists());
    assert!(fs::read_dir(fresh.home().join("data/backups"))
        .unwrap()
        .all(|entry| entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("restore-receipt-")));
    // 专属工作区的单元名必须是宿主生成的形式：即使清单与回执自洽，也不能借恢复写出任意目录。
    let original: Receipt =
        serde_json::from_slice(&fs::read(source.join(RECEIPT_FILE)).unwrap()).unwrap();
    let mut forged = manifest_of(&original);
    let index = forged
        .files
        .iter()
        .position(|file| file.path.starts_with("workspace-01c550b5d112/"))
        .unwrap();
    forged.files[index].path = "workspace-not-an-id/笔记.md".to_owned();
    let tampered = root.path().join("forged");
    copy_tree(&source, &tampered);
    let unit = tampered.join(DATA_DIRECTORY).join("workspace-not-an-id");
    fs::create_dir_all(&unit).unwrap();
    fs::rename(
        tampered
            .join(DATA_DIRECTORY)
            .join("workspace-01c550b5d112/笔记.md"),
        unit.join("笔记.md"),
    )
    .unwrap();
    fs::remove_dir(tampered.join(DATA_DIRECTORY).join("workspace-01c550b5d112")).unwrap();
    let manifest_bytes = serde_json::to_vec_pretty(&forged).unwrap();
    let mut receipt = original.clone();
    receipt.manifest_sha256 = format!("{:x}", Sha256::digest(&manifest_bytes));
    fs::write(tampered.join(MANIFEST_FILE), &manifest_bytes).unwrap();
    fs::write(
        tampered.join(RECEIPT_FILE),
        serde_json::to_vec_pretty(&receipt).unwrap(),
    )
    .unwrap();
    assert!(verify(&tampered).is_ok(), "自洽的伪造导出先通过完整性校验");
    fs::create_dir_all(root.path().join("victim")).unwrap();
    let victim = second_profile(&root.path().join("victim"));
    assert_eq!(
        restore(&tampered, &victim, &RestoreOptions::default())
            .err()
            .as_deref(),
        Some("export-invalid")
    );
    assert!(!victim.home().join("workspace-not-an-id").exists());
    assert!(!victim.home().join("data/settings").exists());
}

#[test]
fn full_and_partial_restores_preclude_a_first_meeting_even_in_an_empty_destination() {
    let (root, profile) = fixture();
    seed(&profile);
    let source = export_directory(&export(&profile, &ExportOptions::default()).unwrap());
    assert!(no_prior_restore(&profile));
    for (name, parts) in [("full", None), ("partial", Some(vec![Part::Settings]))] {
        let home = root.path().join(name);
        fs::create_dir_all(&home).unwrap();
        let destination = second_profile(&home);
        assert!(no_prior_restore(&destination));
        let options = RestoreOptions {
            parts,
            ..RestoreOptions::default()
        };
        restore(&source, &destination, &options).unwrap();
        assert!(!no_prior_restore(&destination));
    }
}

/// 验收要求单独迁移 / 恢复 workspace、suite library、conversation 等分区：每个分区都能
/// 单独恢复，且只落下自己的单元。
#[test]
fn every_part_restores_on_its_own() {
    let (root, profile) = fixture();
    seed(&profile);
    let source = export_directory(&export(&profile, &ExportOptions::default()).unwrap());
    let cases: [(Part, &[&str], &[&str]); 8] = [
        (
            Part::Settings,
            &["data/settings"],
            &["data/settings/ai-settings.json"],
        ),
        (
            Part::SuiteLibrary,
            &["data/suite-library"],
            &["data/suite-library/preferences.json"],
        ),
        (
            Part::Conversations,
            &["data/conversations"],
            &["data/conversations/attachments/a.png"],
        ),
        (
            Part::Assets,
            &["data/assets"],
            &["data/assets/installed-assets.json"],
        ),
        (
            Part::Skills,
            &["data/skills"],
            &["data/skills/registry.json"],
        ),
        (
            Part::AssistantPrivate,
            &["data/assistant-private"],
            &["data/assistant-private/abc/state.json"],
        ),
        (
            Part::Workspace,
            &["workspace-01c550b5d112", "workspace"],
            &[
                "workspace-01c550b5d112/笔记.md",
                "workspace/projects/鲸鱼娘/README.md",
            ],
        ),
        (
            Part::DataOther,
            &["data/other-store"],
            &["data/other-store/x.json"],
        ),
    ];
    for (index, (part, units, files)) in cases.iter().enumerate() {
        fs::create_dir_all(root.path().join(format!("part-{index}"))).unwrap();
        let target = second_profile(&root.path().join(format!("part-{index}")));
        let receipt = restore(
            &source,
            &target,
            &RestoreOptions {
                parts: Some(vec![*part]),
                include_credentials: false,
            },
        )
        .unwrap();
        assert_eq!(receipt.parts, [part.as_str()], "{part:?}");
        assert_eq!(receipt.units, *units, "{part:?}");
        assert_eq!(receipt.file_count, files.len(), "{part:?}");
        let mut present: Vec<String> = Vec::new();
        collect(target.home(), "", &mut Vec::new(), &mut present).unwrap();
        present.retain(|path| !path.starts_with("data/backups/"));
        present.sort();
        assert_eq!(present, *files, "{part:?}");
    }
}

#[test]
fn tampered_exports_are_refused_before_anything_changes() {
    let (root, profile) = fixture();
    seed(&profile);
    let source = export_directory(&export(&profile, &ExportOptions::default()).unwrap());
    let source_receipt: Receipt =
        serde_json::from_slice(&fs::read(source.join(RECEIPT_FILE)).unwrap()).unwrap();
    let target = second_profile(root.path());
    write(&target.settings_root(), "ai-settings.json", "旧设置");
    let mut before: Vec<(String, String)> = Vec::new();
    tree(target.home(), "", &mut before);

    let attempt = |directory: &Path, expected: &str| {
        assert_eq!(
            restore(directory, &target, &RestoreOptions::default())
                .err()
                .as_deref(),
            Some(expected)
        );
        let mut after: Vec<(String, String)> = Vec::new();
        tree(target.home(), "", &mut after);
        assert_eq!(before, after, "{expected}");
        assert!(!target.home().join("data/backups").exists());
    };
    let copy = |name: &str| -> PathBuf {
        let copy = root.path().join(name);
        fs::create_dir(&copy).unwrap();
        for entry in fs::read_dir(&source).unwrap() {
            let entry = entry.unwrap().path();
            let name = entry.file_name().unwrap().to_owned();
            if name == DATA_DIRECTORY {
                copy_tree(&entry, &copy.join(DATA_DIRECTORY));
            } else {
                fs::copy(&entry, copy.join(name)).unwrap();
            }
        }
        copy
    };
    let changed = copy("changed");
    write(
        &changed.join(DATA_DIRECTORY),
        "data/settings/ai-settings.json",
        "被改过",
    );
    attempt(&changed, "integrity-mismatch");
    let extra = copy("extra");
    write(
        &extra.join(DATA_DIRECTORY),
        "data/settings/多出来的.md",
        "x",
    );
    attempt(&extra, "integrity-mismatch");
    let missing = copy("missing");
    fs::remove_file(
        missing
            .join(DATA_DIRECTORY)
            .join("data/settings/ai-settings.json"),
    )
    .unwrap();
    attempt(&missing, "integrity-mismatch");
    let incomplete = copy("incomplete");
    fs::remove_file(incomplete.join(RECEIPT_FILE)).unwrap();
    attempt(&incomplete, "export-incomplete");
    let edited = copy("edited");
    let mut manifest = manifest_of(&source_receipt);
    manifest.total_bytes += 1;
    fs::write(
        edited.join(MANIFEST_FILE),
        serde_json::to_vec_pretty(&manifest).unwrap(),
    )
    .unwrap();
    attempt(&edited, "integrity-mismatch");
    let future = copy("future");
    let mut manifest = manifest_of(&source_receipt);
    manifest.version = 2;
    fs::write(
        future.join(MANIFEST_FILE),
        serde_json::to_vec_pretty(&manifest).unwrap(),
    )
    .unwrap();
    attempt(&future, "export-invalid");
    #[cfg(unix)]
    {
        let linked = copy("linked");
        fs::remove_file(
            linked
                .join(DATA_DIRECTORY)
                .join("data/settings/ai-settings.json"),
        )
        .unwrap();
        std::os::unix::fs::symlink(
            source
                .join(DATA_DIRECTORY)
                .join("data/settings/ai-settings.json"),
            linked
                .join(DATA_DIRECTORY)
                .join("data/settings/ai-settings.json"),
        )
        .unwrap();
        attempt(&linked, "integrity-mismatch");
    }
    assert_eq!(verify(&source).is_ok(), true);
    attempt(&root.path().join("absent"), "export-not-found");
}

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap().path();
        let name = entry.file_name().unwrap().to_owned();
        if entry.is_dir() {
            copy_tree(&entry, &to.join(name));
        } else {
            fs::copy(&entry, to.join(name)).unwrap();
        }
    }
}

#[cfg(unix)]
#[test]
fn rollback_puts_every_replaced_unit_back() {
    let (root, profile) = fixture();
    let home = profile.home();
    write(home, "data/settings/ai-settings.json", "原件");
    write(home, "credentials.json", "旧凭据");
    let pre_restore = home.join("data/backups/pre-restore-test");
    fs::create_dir_all(pre_restore.join("data")).unwrap();
    fs::rename(
        home.join("data/settings"),
        pre_restore.join("data/settings"),
    )
    .unwrap();
    fs::rename(
        home.join("credentials.json"),
        pre_restore.join("credentials.json"),
    )
    .unwrap();
    write(home, "data/settings/ai-settings.json", "新件");
    write(home, "credentials.json", "新凭据");
    rollback(
        &profile,
        home,
        &pre_restore,
        &[
            (
                "data/settings".to_owned(),
                Swapped {
                    had_current: true,
                    moved_in: true,
                },
            ),
            (
                "credentials.json".to_owned(),
                Swapped {
                    had_current: true,
                    moved_in: true,
                },
            ),
            (
                "data/assets".to_owned(),
                Swapped {
                    had_current: false,
                    moved_in: false,
                },
            ),
        ],
    );
    assert_eq!(read(home, "data/settings/ai-settings.json"), "原件");
    assert_eq!(read(home, "credentials.json"), "旧凭据");
    assert!(!pre_restore.exists());
    let _ = root;
}

#[test]
fn the_cli_rejects_bad_arguments_before_touching_the_profile() {
    // 只覆盖参数错误：成功路径会解析真实 profile，不在测试里运行。
    assert_eq!(run_cli(&[]), 2);
    assert_eq!(run_cli(&["--bogus".to_owned()]), 2);
    assert_eq!(run_cli(&["--restore-profile".to_owned()]), 2);
    assert_eq!(
        run_cli(&["--restore-profile".to_owned(), "--parts".to_owned()]),
        2
    );
    assert_eq!(
        run_cli(&[
            "--restore-profile".to_owned(),
            "--parts".to_owned(),
            "nope".to_owned(),
            "x".to_owned()
        ]),
        2
    );
    assert_eq!(
        run_cli(&["--export-profile".to_owned(), "extra".to_owned()]),
        2
    );
    assert_eq!(
        run_cli(&[
            "--export-profile".to_owned(),
            "--parts".to_owned(),
            "settings".to_owned()
        ]),
        2
    );
}
