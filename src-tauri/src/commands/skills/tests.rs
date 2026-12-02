use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{json, Value};
use sha2::Digest;

use super::chat::{capture_chat_snapshot, ChatSkillSnapshot};
use super::constants::*;
use super::discovery::{
    self, apply_name_conflicts, scan_skill_directory, scan_source_root, ScannedSkill,
    SourceScanState, KIND_BUILTIN, KIND_GLOBAL, KIND_IMPORT,
};
use super::frontmatter::{parse_skill_frontmatter, strip_frontmatter_body, valid_skill_name};
use super::state::{ImportRecord, SkillsState};
use super::{
    assemble_snapshot, create_chat_skill_snapshot, project_turn_skill_list,
    project_turn_skill_load, project_turn_skill_read_reference, refresh_locked, SkillsEnv,
    GLOBAL_SCAN_COUNT,
};

fn build_chat_snapshot(env: &SkillsEnv, state: &SkillsState, query: Option<&str>) -> Value {
    ChatSkillSnapshot::discover(env, state).explicit_snapshot(env, state, query)
}

fn project_skill_load(env: &SkillsEnv, suite_id: Option<&str>, skill_id: &str) -> Value {
    project_turn_skill_load(env, suite_id, None, skill_id, None, None)
}

fn project_skill_read_reference(
    env: &SkillsEnv,
    suite_id: Option<&str>,
    skill_id: &str,
    path: &str,
    offset: usize,
    limit: usize,
    expected_hash: Option<&str>,
) -> Value {
    project_turn_skill_read_reference(
        env,
        suite_id,
        None,
        skill_id,
        path,
        offset,
        limit,
        expected_hash,
        None,
    )
}

thread_local! {
    // Hold the TempDir handles so they are removed when the test thread exits.
    // `into_path()` would leak every generated directory (600MB per run for the
    // import-bounds case), so keep ownership here instead.
    static TEST_TEMP_DIRS: RefCell<Vec<tempfile::TempDir>> = const { RefCell::new(Vec::new()) };
}

fn temp_dir(tag: &str) -> PathBuf {
    let dir = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let path = dir.path().join(tag);
    TEST_TEMP_DIRS.with(|dirs| dirs.borrow_mut().push(dir));
    path
}

fn write_skill(dir: &std::path::Path, markdown: &str) {
    std::fs::create_dir_all(dir).expect("create skill dir");
    std::fs::write(dir.join(SKILL_ENTRY_FILE), markdown).expect("write SKILL.md");
}

fn env_with(
    builtin_root: Option<PathBuf>,
    global_roots: Vec<(String, PathBuf)>,
) -> (PathBuf, SkillsEnv) {
    let root = temp_dir("skills-env");
    std::fs::create_dir_all(&root).expect("root");
    let env = SkillsEnv {
        root: root.clone(),
        builtin_root,
        global_roots,
    };
    (root, env)
}

#[test]
fn frontmatter_parses_common_subset_and_preserves_unknown() {
    let parsed = parse_skill_frontmatter(
        "---\nname: banana\ndescription: \"Grow bananas.\"\nallowed-tools: Read, Bash\n---\n# Body\n",
    );
    assert_eq!(parsed.name.as_deref(), Some("banana"));
    assert_eq!(parsed.description.as_deref(), Some("Grow bananas."));
    assert_eq!(
        parsed.unknown.get("allowed-tools").map(String::as_str),
        Some("Read, Bash")
    );
}

#[test]
fn frontmatter_rejects_unterminated_blocks() {
    let parsed = parse_skill_frontmatter("---\nname: banana\ndescription: dangling");
    assert!(parsed.name.is_none());
    assert!(parsed.unknown.is_empty());
}

#[test]
fn frontmatter_falls_back_to_empty_without_block() {
    let parsed = parse_skill_frontmatter("# Just docs\n");
    assert!(parsed.name.is_none());
}

#[test]
fn frontmatter_preserves_quoted_whitespace_and_ignores_indented_keys() {
    let parsed = parse_skill_frontmatter(
        "---\r\nname: skill\r\ndescription: \"  padded  \"\r\n  nested: ignored\r\n---\r\n",
    );
    assert_eq!(parsed.description.as_deref(), Some("  padded  "));
    assert!(parsed.unknown.is_empty());
}

#[test]
fn frontmatter_drops_invalid_names_and_over_long_descriptions() {
    let long = "x".repeat(DESCRIPTION_MAX_CHARS + 1);
    let parsed = parse_skill_frontmatter(&format!(
        "---\nname: \"not a name!\"\ndescription: {long}\n---\n"
    ));
    assert!(parsed.name.is_none());
    assert!(parsed.description.is_none());
}

#[test]
fn body_extraction_strips_frontmatter() {
    assert_eq!(
        strip_frontmatter_body("---\nname: x\n---\nbody here"),
        "body here"
    );
    assert_eq!(strip_frontmatter_body("---\n---\n"), "");
    assert_eq!(strip_frontmatter_body("no block"), "no block");
    for newline in ["\n", "\r\n", "\r"] {
        let body = format!("正文{newline}  保留缩进{newline}末行");
        let markdown = format!(
            "---{newline}name: guide{newline}unknown: private metadata{newline}---{newline}{body}"
        );
        assert_eq!(strip_frontmatter_body(&markdown), body);
    }
}

#[test]
fn cr_only_skill_body_stays_stripped_in_assistant_load_and_chat_snapshot() {
    let builtin_root = temp_dir("cr-only-skill");
    let body = "中文正文\r  保留缩进\r末行";
    let markdown =
        format!("---\rname: cr-guide\rdescription: Guide.\runknown: private metadata\r---\r{body}");
    write_skill(&builtin_root.join("cr-guide"), &markdown);
    let (_root, env) = env_with(Some(builtin_root), vec![]);
    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    assert_eq!(snapshot["skills"][0]["diagnostic"], "ready");

    let loaded = project_skill_load(&env, Some("suite-1"), "builtin/cr-guide");
    assert_eq!(loaded["ok"], true);
    assert_eq!(loaded["body"], body);
    assert_eq!(loaded["bodyTruncated"], false);
    assert_eq!(
        loaded["fingerprint"],
        format!("{:x}", sha2::Sha256::digest(markdown.as_bytes()))
    );
    assert!(!loaded["body"]
        .as_str()
        .unwrap()
        .contains("private metadata"));
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_load",
        &loaded
    ));

    let chat = build_chat_snapshot(&env, &state, Some("$cr-guide"));
    assert_eq!(chat["skills"][0]["body"], body);
    assert_eq!(chat["skills"][0]["bodyTruncated"], false);
}

#[test]
fn skill_name_validation() {
    assert!(valid_skill_name("example-image-gen"));
    assert!(valid_skill_name("A_2"));
    assert!(!valid_skill_name("-nope"));
    assert!(!valid_skill_name("no.pe"));
    assert!(!valid_skill_name(&"x".repeat(NAME_MAX_CHARS + 1)));
}

#[test]
fn scan_skill_directory_reports_ready_with_scripts_flag() {
    let base = temp_dir("scan-ready");
    let dir = base.join("example-image-gen");
    let entry = "---\nname: example-image-gen\ndescription: Gen images.\n---\nWorkflow";
    write_skill(&dir, entry);
    std::fs::write(dir.join("run.py"), "#!/usr/bin/env python3\n").expect("script");

    let scanned = scan_skill_directory(&dir, "import/example-image-gen", KIND_IMPORT, "import")
        .expect("scanned");
    assert_eq!(scanned.diagnostic, "ready");
    assert_eq!(scanned.row["hasScripts"], json!(true));
    assert_eq!(scanned.row["name"], json!("example-image-gen"));
    assert_eq!(scanned.row["entryBytes"], json!(entry.len()));
    assert!(scanned.row["fingerprint"]
        .as_str()
        .is_some_and(|hash| hash.len() == 64));
}

#[test]
fn scan_skill_directory_marks_invalid_frontmatter_with_fallback_name() {
    let base = temp_dir("scan-invalid");
    let dir = base.join("My Skill Dir");
    write_skill(&dir, "# no frontmatter\n");

    let scanned = scan_skill_directory(&dir, "global:agents/my-skill-dir", KIND_GLOBAL, "agents")
        .expect("scanned");
    assert_eq!(scanned.diagnostic, "invalid-format");
    assert_eq!(scanned.row["name"], json!("My-Skill-Dir"));
}

#[test]
fn scan_skill_directory_flags_missing_declared_path_dependencies() {
    let base = temp_dir("scan-deps");
    let dir = base.join("dep-skill");
    write_skill(
        &dir,
        "---\nname: dep-skill\ndescription: Needs tools.\nrequires: /definitely/not/here/tool.sh\n---\nBody",
    );
    let scanned =
        scan_skill_directory(&dir, "import/dep-skill", KIND_IMPORT, "import").expect("scanned");
    assert_eq!(scanned.diagnostic, "missing-dependency");
    assert!(scanned
        .detail
        .as_deref()
        .is_some_and(|detail| detail.contains("/definitely/not/here/tool.sh")));
}

#[test]
fn scan_source_root_states_and_intra_source_name_conflict() {
    let base = temp_dir("scan-root");
    write_skill(&base.join("a"), "---\nname: clash\ndescription: A.\n---\nA");
    write_skill(&base.join("b"), "---\nname: clash\ndescription: B.\n---\nB");
    // A directory without SKILL.md is not a skill; plain files are ignored.
    std::fs::create_dir_all(base.join("not-a-skill")).expect("dir");
    std::fs::write(base.join("not-a-skill/notes.md"), "not a skill").expect("write");
    std::fs::write(base.join("loose-file.md"), "loose").expect("write");

    let scan = scan_source_root(&base, "global:agents", KIND_GLOBAL, "agents");
    assert_eq!(scan.state, SourceScanState::Ready);
    assert_eq!(scan.skills.len(), 2);
    let first = scan
        .skills
        .iter()
        .find(|skill| skill.row["skillId"] == json!("global:agents/a"))
        .expect("first");
    assert_eq!(first.diagnostic, "ready");
    let second = scan
        .skills
        .iter()
        .find(|skill| skill.row["skillId"] == json!("global:agents/b"))
        .expect("second");
    assert_eq!(second.diagnostic, "name-conflict");
    assert_eq!(second.detail.as_deref(), Some("global:agents/a"));

    let empty = scan_source_root(&base.join("missing"), "global:codex", KIND_GLOBAL, "codex");
    assert_eq!(empty.state, SourceScanState::Unreadable);
}

#[test]
fn cross_source_conflicts_prefer_builtin_then_import() {
    fn row(kind: &str, id: &str, name: &str) -> ScannedSkill {
        ScannedSkill {
            row: json!({"skillId": id, "name": name, "sourceKind": kind}),
            name: name.to_owned(),
            diagnostic: "ready".to_owned(),
            detail: None,
        }
    }
    // Callers order rows by precedence (builtin, import, global); the
    // resolver honors that order.
    let mut skills = vec![
        row(KIND_BUILTIN, "builtin/x", "shared"),
        row(KIND_IMPORT, "import/x", "shared"),
        row(KIND_GLOBAL, "global:agents/x", "shared"),
    ];
    apply_name_conflicts(&mut skills);
    assert_eq!(skills[0].diagnostic, "ready");
    assert_eq!(skills[1].diagnostic, "name-conflict");
    assert_eq!(skills[1].detail.as_deref(), Some("builtin/x"));
    assert_eq!(skills[2].diagnostic, "name-conflict");
    assert_eq!(skills[2].detail.as_deref(), Some("builtin/x"));
}

#[test]
fn production_skill_prefers_builtin_over_same_named_personal_skill() {
    let base = temp_dir("production-skill-sources");
    let builtin_root = base.join("builtin");
    let global_root = base.join("home/.agents/skills");
    let name = "zpet-character-production";
    for (source, body) in [
        (&builtin_root, "App production guide"),
        (&global_root, "Personal production guide"),
    ] {
        let directory = source.join(name);
        write_skill(
            &directory,
            &format!(
                "---\nname: {name}\ndescription: Make and maintain desktop pets.\n---\n{body}"
            ),
        );
        std::fs::create_dir_all(directory.join("references")).expect("references");
        std::fs::write(directory.join("references/tools.md"), body).expect("tools reference");
    }
    let (root, env) = env_with(Some(builtin_root), vec![("agents".to_owned(), global_root)]);
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    refresh_locked(&env, &mut state);
    state.save(&root).expect("persist enabled discovery");

    let snapshot = assemble_snapshot(&env, &state, None);
    let skills = snapshot["skills"].as_array().expect("skill rows");
    assert_eq!(skills.len(), 2);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        "builtin/zpet-character-production"
    );
    assert_eq!(skills[0]["diagnostic"], "ready");
    assert_eq!(
        skills[1]["descriptor"]["skillId"],
        "global:agents/zpet-character-production"
    );
    assert_eq!(skills[1]["diagnostic"], "name-conflict");

    let chat = build_chat_snapshot(&env, &state, Some("$zpet-character-production"));
    let available = chat["skills"].as_array().expect("chat skills");
    assert_eq!(available.len(), 1);
    assert_eq!(available[0]["skillId"], "builtin/zpet-character-production");
    assert_eq!(available[0]["body"], "App production guide");
    assert_eq!(
        project_skill_load(&env, None, "builtin/zpet-character-production")["body"],
        "App production guide"
    );
    assert_eq!(
        project_skill_load(&env, None, "global:agents/zpet-character-production")["code"],
        "skill-not-ready"
    );
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/zpet-character-production",
            "references/tools.md",
            1,
            10,
            None
        )["content"],
        "App production guide"
    );
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "global:agents/zpet-character-production",
            "references/tools.md",
            1,
            10,
            None
        )["code"],
        "skill-not-ready"
    );
}

#[test]
fn state_defaults_and_roundtrip() {
    let root = temp_dir("state-default");
    let state = SkillsState::load(&root);
    assert!(!state.policy.external_discovery);
    assert!(state.imports.is_empty());

    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.imports.push(ImportRecord {
        skill_id: "import/example-image-gen".to_owned(),
        name: "example-image-gen".to_owned(),
        origin_path: "/orig/example-image-gen".to_owned(),
        mode: "copy".to_owned(),
        imported_at: 42,
    });
    state.save(&root).expect("save");

    let loaded = SkillsState::load(&root);
    assert!(loaded.policy.external_discovery);
    assert_eq!(loaded.imports.len(), 1);
}

#[test]
fn state_sanitizes_corrupt_payloads() {
    let root = temp_dir("state-corrupt");
    std::fs::create_dir_all(&root).expect("root");
    std::fs::write(
        root.join(STATE_FILE),
        r#"{"format":"z-pet-skills-registry-state","version":1,"policy":{"externalDiscovery":true},"imports":[{"skillId":"global/evil","name":"x","originPath":"/o","mode":"copy","importedAt":1}],"bindings":{"bad suite":[{"skillId":"","invocation":"auto"}]}}"#,
    )
    .expect("write");

    let state = SkillsState::load(&root);
    assert!(state.policy.external_discovery);
    // Import ids keep the import/ prefix; legacy per-suite bindings are ignored.
    assert!(state.imports.is_empty());
}

#[test]
fn state_unsupported_schema_is_quarantined_and_refuses_overwrite() {
    let root = temp_dir("state-unsupported");
    std::fs::create_dir_all(&root).expect("root");
    let path = root.join(STATE_FILE);
    std::fs::write(
        &path,
        r#"{"format":"future-skills","version":99,"policy":{}}"#,
    )
    .expect("write");

    let state = SkillsState::load(&root);
    assert_eq!(
        state.storage_diagnostic.as_deref(),
        Some("skills-state-unsupported-schema")
    );
    assert!(state.save(&root).is_err());
    assert_eq!(
        std::fs::read_to_string(&path).expect("source preserved"),
        r#"{"format":"future-skills","version":99,"policy":{}}"#
    );
    assert!(std::fs::read_dir(&root)
        .expect("root entries")
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().contains("quarantine")));
}

#[test]
fn state_corruption_stays_blocked_across_restart_and_does_not_grow_quarantine() {
    let root = temp_dir("state-corrupt-restart");
    std::fs::create_dir_all(&root).expect("root");
    let path = root.join(STATE_FILE);
    std::fs::write(&path, b"half-written-json").expect("corrupt source");
    for _ in 0..3 {
        let mut state = SkillsState::load(&root);
        assert_eq!(
            state.storage_diagnostic.as_deref(),
            Some("skills-state-corrupt")
        );
        state.policy.external_discovery = true;
        assert!(state.ensure_writable().is_err());
        assert!(state.save(&root).is_err());
    }
    assert_eq!(
        std::fs::read(&path).expect("source retained"),
        b"half-written-json"
    );
    assert_eq!(
        std::fs::read_dir(&root)
            .expect("entries")
            .flatten()
            .filter(|entry| entry.file_name().to_string_lossy().contains("quarantine"))
            .count(),
        1
    );
    // Even a freshly created default state cannot overwrite invalid storage.
    assert!(SkillsState::default().save(&root).is_err());
}

#[test]
fn state_restart_ignores_interrupted_temp_and_replace_failure_keeps_registry() {
    let root = temp_dir("state-crash-restart");
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.save(&root).expect("save");
    std::fs::write(root.join(".registry.json.interrupted"), b"partial").expect("interrupted temp");
    let loaded = SkillsState::load(&root);
    assert!(loaded.policy.external_discovery);
    assert!(loaded.storage_diagnostic.is_none());
    let blocked_root = temp_dir("state-unwritable-parent");
    std::fs::write(&blocked_root, b"file blocks parent").expect("block root");
    assert!(loaded.save(&blocked_root).is_err());
    assert!(SkillsState::load(&root).policy.external_discovery);
}

#[test]
fn state_corruption_blocks_import_copy_and_remove_before_file_side_effects() {
    let base = tempfile::tempdir().expect("tempdir");
    let root = base.path().join("registry");
    let origin = base.path().join("new-skill");
    write_skill(
        &origin,
        "---\nname: new-skill\ndescription: Ready.\n---\nBody",
    );
    let retained = root.join(IMPORT_DIRECTORY).join("retained");
    write_skill(
        &retained,
        "---\nname: retained\ndescription: Keep.\n---\nKeep body",
    );
    std::fs::write(root.join(STATE_FILE), b"corrupt-registry").expect("corrupt state");
    let mut state = SkillsState::load(&root);
    state.imports.push(super::state::ImportRecord {
        skill_id: "import/retained".to_owned(),
        name: "retained".to_owned(),
        origin_path: origin.to_string_lossy().into_owned(),
        mode: "copy".to_owned(),
        imported_at: 0,
    });
    let error =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").unwrap_err();
    assert!(error.contains("skills-state-corrupt"));
    let error = super::import::remove_import(&mut state, &root, "import/retained").unwrap_err();
    assert!(error.contains("skills-state-corrupt"));
    assert!(retained.join(SKILL_ENTRY_FILE).is_file());
    assert!(!root.join(IMPORT_DIRECTORY).join("new-skill").exists());
    assert_eq!(
        std::fs::read(root.join(STATE_FILE)).unwrap(),
        b"corrupt-registry"
    );
}

#[cfg(unix)]
#[test]
fn state_first_import_creates_private_registry_root_before_save() {
    use std::os::unix::fs::PermissionsExt;
    let base = tempfile::tempdir().expect("tempdir");
    let root = base.path().join("registry");
    let origin = base.path().join("first-skill");
    write_skill(
        &origin,
        "---\nname: first-skill\ndescription: Ready.\n---\nBody",
    );
    let mut state = SkillsState::default();
    super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("import");
    assert_eq!(
        std::fs::metadata(&root).unwrap().permissions().mode() & 0o777,
        0o700
    );
    state.save(&root).expect("save after import");
    assert_eq!(
        std::fs::metadata(root.join(STATE_FILE))
            .unwrap()
            .permissions()
            .mode()
            & 0o777,
        0o600
    );
    assert_eq!(
        SkillsState::load(&root).imports[0].skill_id,
        "import/first-skill"
    );
}

#[cfg(unix)]
#[test]
fn state_private_permissions_and_symlinks_are_guarded() {
    use std::os::unix::fs::PermissionsExt;
    let root = temp_dir("state-private");
    SkillsState::default().save(&root).expect("save");
    assert_eq!(
        std::fs::metadata(&root)
            .expect("root metadata")
            .permissions()
            .mode()
            & 0o777,
        0o700
    );
    assert_eq!(
        std::fs::metadata(root.join(STATE_FILE))
            .expect("file metadata")
            .permissions()
            .mode()
            & 0o777,
        0o600
    );
    let linked = temp_dir("state-linked");
    std::os::unix::fs::symlink(&root, &linked).expect("linked root");
    assert_eq!(
        SkillsState::load(&linked).storage_diagnostic.as_deref(),
        Some("skills-state-unsafe-root")
    );
    assert!(SkillsState::default().save(&linked).is_err());

    let linked_file_root = temp_dir("state-linked-file");
    std::fs::create_dir_all(&linked_file_root).expect("root");
    std::os::unix::fs::symlink(root.join(STATE_FILE), linked_file_root.join(STATE_FILE))
        .expect("linked file");
    assert_eq!(
        SkillsState::load(&linked_file_root)
            .storage_diagnostic
            .as_deref(),
        Some("skills-state-unsafe-file")
    );
    assert!(SkillsState::default().save(&linked_file_root).is_err());
}

#[test]
fn default_policy_never_touches_global_roots() {
    let base = temp_dir("zero-scan");
    let global_root = base.join("home/.agents/skills");
    write_skill(
        &global_root.join("example-image-gen"),
        "---\nname: example-image-gen\ndescription: Gen.\n---\nB",
    );
    let (_root, env) = env_with(None, vec![("agents".to_owned(), global_root)]);

    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));

    assert_eq!(snapshot["format"], json!(REGISTRY_FORMAT));
    assert_eq!(snapshot["skills"].as_array().map(Vec::len), Some(0));
    let agents_source = snapshot["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .find(|source| source["sourceId"] == json!("global:agents"))
        .expect("agents source");
    assert_eq!(agents_source["enabled"], json!(false));
    assert_eq!(agents_source["state"], json!("disabled"));
    // Nothing was scanned, so no skill from the global root is listed even
    // though the directory exists and is readable.
}

#[test]
fn refresh_with_policy_on_discovers_globals_and_disabling_pauses() {
    let base = temp_dir("refresh");
    let global_root = base.join("home/.codex/skills");
    write_skill(
        &global_root.join("codex-skill"),
        "---\nname: codex-skill\ndescription: C.\n---\nBody C",
    );
    let (root, env) = env_with(None, vec![("codex".to_owned(), global_root)]);

    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    refresh_locked(&env, &mut state);
    state.save(&root).expect("save");

    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("global:codex/codex-skill")
    );
    assert!(super::valid_skill_id(
        skills[0]["descriptor"]["skillId"]
            .as_str()
            .expect("skill id")
    ));

    // Disabling the policy keeps the state file but pauses listing.
    let mut state = SkillsState::load(&root);
    state.policy.external_discovery = false;
    refresh_locked(&env, &mut state);
    state.save(&root).expect("save");
    let snapshot = assemble_snapshot(&env, &state, None);
    assert_eq!(snapshot["skills"].as_array().map(Vec::len), Some(0));
}

#[test]
fn builtin_skills_scan_live_and_are_visible() {
    let base = temp_dir("builtin");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("zpet-character-production"),
        "---\nname: zpet-character-production\ndescription: Hatch a pet.\n---\nSteps",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("builtin/zpet-character-production")
    );
}

#[test]
fn assistant_skill_load_is_bounded_and_rejects_disabled_unready_or_hidden_skills() {
    let base = temp_dir("assistant-skill-load");
    let builtin_root = base.join("builtin");
    let large_body = "界".repeat(ENTRY_PAGE_MAX_BYTES);
    let guide_markdown = format!(
        "---\nname: guide\ndescription: Guide.\nunknown: preserved privately\n---\n{large_body}"
    );
    write_skill(&builtin_root.join("guide"), &guide_markdown);
    write_skill(&builtin_root.join("invalid"), "# Invalid skill body");
    write_skill(
        &builtin_root.join("missing-dependency"),
        "---\nname: missing-dependency\ndescription: Depends.\nrequires: /definitely/not/here/tool.sh\n---\nBody",
    );
    let global_root = base.join("global");
    write_skill(
        &global_root.join("external"),
        "---\nname: external\ndescription: External.\n---\nExternal body",
    );
    let (root, env) = env_with(
        Some(builtin_root),
        vec![("agents".to_owned(), global_root.clone())],
    );

    let loaded = project_skill_load(&env, Some("suite-1"), "builtin/guide");
    assert_eq!(loaded["ok"], true);
    assert_eq!(loaded["bodyTruncated"], true);
    let body = loaded["body"].as_str().unwrap();
    assert!(body.len() <= ENTRY_PAGE_MAX_BYTES);
    assert!(body.chars().all(|c| c == '界'));
    assert_eq!(
        loaded["fingerprint"],
        format!("{:x}", sha2::Sha256::digest(guide_markdown.as_bytes()))
    );
    assert!(loaded.get("directoryPath").is_none());
    assert!(loaded.get("unknownFrontmatter").is_none());
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_load",
        &loaded
    ));

    assert_eq!(
        project_skill_load(&env, Some("suite-1"), "builtin/invalid"),
        json!({"ok": false, "code": "skill-not-ready"})
    );
    assert_eq!(
        project_skill_load(&env, Some("suite-1"), "builtin/missing-dependency"),
        json!({"ok": false, "code": "skill-not-ready"})
    );
    assert_eq!(
        project_skill_load(&env, Some("suite-1"), "global:agents/external"),
        json!({"ok": false, "code": "skill-not-found"})
    );
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    refresh_locked(&env, &mut state);
    state.save(&root).unwrap();
    let turn = create_chat_skill_snapshot(&env, Some("suite-1")).expect("turn");
    let load = || {
        project_turn_skill_load(
            &env,
            Some("suite-1"),
            Some(&turn),
            "global:agents/external",
            None,
            None,
        )
    };
    let external = load();
    assert_eq!(external["body"], "External body");
    write_skill(
        &global_root.join("external"),
        "---\nname: external\ndescription: External.\n---\nChanged body",
    );
    assert_eq!(load()["code"], "skill-changed");
    #[cfg(unix)]
    {
        let entry = global_root.join("external").join(SKILL_ENTRY_FILE);
        std::fs::remove_file(&entry).unwrap();
        std::os::unix::fs::symlink("/dev/null", &entry).unwrap();
        assert_eq!(load()["code"], "skill-changed");
        assert_eq!(
            project_skill_load(&env, None, "global:agents/external")["code"],
            "skill-not-found"
        );
    }
}

#[test]
fn assistant_reference_reader_is_scoped_hashed_and_paged() {
    let base = temp_dir("assistant-reference-reader");
    let builtin_root = base.join("builtin");
    let skill_dir = builtin_root.join("guide");
    write_skill(
        &skill_dir,
        "---\nname: guide\ndescription: Guide.\n---\nGuide entry",
    );
    std::fs::create_dir_all(skill_dir.join("references/nested")).expect("references");
    std::fs::write(
        skill_dir.join("references/operations.md"),
        "one\ntwo\nthree\n",
    )
    .expect("reference");
    std::fs::write(skill_dir.join("references/nested/notes.txt"), "nested").expect("nested");
    let (_root, env) = env_with(Some(builtin_root.clone()), vec![]);

    let first = project_skill_read_reference(
        &env,
        Some("suite-1"),
        "builtin/guide",
        "references/operations.md",
        1,
        1,
        None,
    );
    assert_eq!(first["ok"], true);
    assert_eq!(first["content"], "one\n");
    assert_eq!(first["totalLines"], 3);
    assert_eq!(first["truncated"], true);
    assert_eq!(first["nextOffset"], 2);
    assert!(first["fingerprint"]
        .as_str()
        .is_some_and(|hash| hash.len() == 64));
    assert!(first["hash"].as_str().is_some_and(|hash| hash.len() == 64));
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_read_reference",
        &first
    ));

    let hash = first["hash"].as_str().expect("resource hash");
    let second = project_skill_read_reference(
        &env,
        Some("suite-1"),
        "builtin/guide",
        "references/operations.md",
        2,
        2,
        Some(hash),
    );
    assert_eq!(second["content"], "two\nthree\n");
    assert_eq!(second["nextOffset"], Value::Null);
    assert_eq!(second["truncated"], false);

    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/operations.md",
            2,
            1,
            None,
        ),
        json!({"ok": false, "code": "expected-hash-required"})
    );
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/operations.md",
            2,
            1,
            Some(&"a".repeat(64)),
        ),
        json!({"ok": false, "code": "reference-changed"})
    );
    for path in [
        "../SKILL.md",
        "/tmp/outside.md",
        "references/../SKILL.md",
        "references/image.png",
    ] {
        let result = project_skill_read_reference(&env, None, "builtin/guide", path, 1, 1, None);
        assert!(!result["ok"].as_bool().unwrap_or(true), "path: {path}");
    }

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink("/tmp", skill_dir.join("references/escape"))
            .expect("escape link");
        std::fs::write("/tmp/zpet-reference-escape.md", "secret").expect("outside");
        let result = project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/escape/zpet-reference-escape.md",
            1,
            1,
            None,
        );
        assert_eq!(result["code"], "reference-out-of-scope");
        let _ = std::fs::remove_file("/tmp/zpet-reference-escape.md");
    }

    std::fs::write(skill_dir.join("references/operations.md"), "changed\n").expect("replace");
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/operations.md",
            2,
            1,
            Some(hash),
        )["code"],
        "reference-changed"
    );
}

#[test]
fn assistant_reference_reader_rejects_large_lines_and_non_utf8() {
    let base = temp_dir("assistant-reference-limits");
    let builtin_root = base.join("builtin");
    let skill_dir = builtin_root.join("guide");
    write_skill(
        &skill_dir,
        "---\nname: guide\ndescription: Guide.\n---\nEntry",
    );
    std::fs::create_dir_all(skill_dir.join("references")).expect("references");
    std::fs::write(
        skill_dir.join("references/long.md"),
        format!("{}\n", "界".repeat(REFERENCE_PAGE_MAX_BYTES)),
    )
    .expect("long");
    let (_root, env) = env_with(Some(builtin_root.clone()), vec![]);
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/long.md",
            1,
            1,
            None,
        )["code"],
        "line-too-large"
    );
    std::fs::write(skill_dir.join("references/long.md"), [0xff, 0xfe]).expect("invalid utf8");
    assert_eq!(
        project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/long.md",
            1,
            1,
            None,
        )["code"],
        "not-utf8-text"
    );
    for control in ['\u{1}', '\u{7f}'] {
        std::fs::write(
            skill_dir.join("references/long.md"),
            format!("text{control}"),
        )
        .expect("control text");
        assert_eq!(
            project_skill_read_reference(
                &env,
                None,
                "builtin/guide",
                "references/long.md",
                1,
                1,
                None,
            ),
            json!({"ok": false, "code": "reference-invalid-content"})
        );
    }
}

#[test]
fn assistant_reference_reader_respects_builtin_and_global_lifecycle() {
    let base = temp_dir("assistant-reference-sources");
    let builtin_root = base.join("builtin");
    let builtin = builtin_root.join("guide");
    let global_root = base.join("global");
    let external = global_root.join("external");
    for (directory, name) in [(&builtin, "guide"), (&external, "external")] {
        write_skill(
            directory,
            &format!("---\nname: {name}\ndescription: Reference guide.\n---\nEntry"),
        );
        std::fs::create_dir_all(directory.join("references")).expect("references");
        std::fs::write(directory.join("references/notes.md"), name).expect("reference");
    }
    let (root, env) = env_with(Some(builtin_root), vec![("agents".to_owned(), global_root)]);
    let read = |skill_id| {
        project_skill_read_reference(&env, None, skill_id, "references/notes.md", 1, 10, None)
    };
    assert_eq!(read("builtin/guide")["content"], "guide");
    assert_eq!(read("global:agents/external")["code"], "skill-not-found");

    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    refresh_locked(&env, &mut state);
    state.save(&root).expect("enable global source");
    let loaded = read("global:agents/external");
    assert_eq!(loaded["ok"], true);
    assert_eq!(loaded["content"], "external");
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_read_reference",
        &loaded
    ));

    state.policy.external_discovery = false;
    state.save(&root).expect("disable global source");
    assert_eq!(read("global:agents/external")["code"], "skill-not-found");
    assert_eq!(read("builtin/guide")["content"], "guide");
    std::fs::remove_dir_all(builtin).expect("remove builtin skill");
    assert_eq!(read("builtin/guide")["code"], "skill-not-found");
}

fn assert_imported_reference_removed(mode: &str) {
    let base = temp_dir("assistant-reference-import");
    let origin = base.join("import-guide");
    write_skill(
        &origin,
        "---\nname: import-guide\ndescription: Imported guide.\n---\nEntry",
    );
    std::fs::create_dir_all(origin.join("references")).expect("references");
    std::fs::write(origin.join("references/notes.md"), "original\n").expect("reference");
    let (root, env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record =
        super::import::import_skill_directory(&mut state, &root, &origin, mode).expect("import");
    state.save(&root).expect("save import");
    let read = || {
        project_skill_read_reference(
            &env,
            None,
            &record.skill_id,
            "references/notes.md",
            1,
            10,
            None,
        )
    };
    let first = read();
    assert_eq!(first["ok"], true);
    assert_eq!(first["content"], "original\n");
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_read_reference",
        &first
    ));

    std::fs::write(origin.join("references/notes.md"), "updated\n").expect("update origin");
    assert_eq!(
        read()["content"],
        if mode == "copy" {
            "original\n"
        } else {
            "updated\n"
        }
    );
    super::import::remove_import(&mut state, &root, &record.skill_id).expect("remove import");
    state.save(&root).expect("save removal");
    assert_eq!(read()["code"], "skill-not-found");
    assert_eq!(
        std::fs::read_to_string(origin.join("references/notes.md")).expect("origin retained"),
        "updated\n"
    );
}

#[test]
fn assistant_reference_reader_copy_import_is_invalid_after_removal() {
    assert_imported_reference_removed("copy");
}

#[cfg(unix)]
#[test]
fn assistant_reference_reader_link_import_is_invalid_after_removal() {
    assert_imported_reference_removed("symlink");
}

#[test]
fn assistant_reference_reader_multibyte_pages_make_progress_and_reassemble() {
    let base = temp_dir("assistant-reference-multibyte");
    let builtin_root = base.join("builtin");
    let skill_dir = builtin_root.join("guide");
    write_skill(
        &skill_dir,
        "---\nname: guide\ndescription: Guide.\n---\nEntry",
    );
    std::fs::create_dir_all(skill_dir.join("references")).expect("references");
    let source: String = (0..10)
        .map(|line| format!("{line}:{}\n", "界".repeat(1800)))
        .collect();
    std::fs::write(skill_dir.join("references/notes.md"), &source).expect("reference");
    let (_root, env) = env_with(Some(builtin_root), vec![]);
    let expected_hash = format!("{:x}", sha2::Sha256::digest(source.as_bytes()));
    let mut offset = 1;
    let mut combined = String::new();
    let mut pages = 0;
    loop {
        let page = project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            "references/notes.md",
            offset,
            10,
            (offset > 1).then_some(expected_hash.as_str()),
        );
        assert_eq!(page["ok"], true);
        assert_eq!(page["hash"], expected_hash);
        assert_eq!(page["totalLines"], 10);
        assert!(crate::commands::assistant::app_tools::valid_result(
            "skills_read_reference",
            &page
        ));
        let content = page["content"].as_str().expect("page content");
        assert!(!content.is_empty());
        assert!(content.len() <= REFERENCE_PAGE_MAX_BYTES);
        assert!(content.ends_with('\n'));
        combined.push_str(content);
        pages += 1;
        assert!(pages <= 10, "pagination must make progress");
        if page["truncated"] == false {
            assert_eq!(page["nextOffset"], Value::Null);
            break;
        }
        let next = page["nextOffset"].as_u64().expect("next offset") as usize;
        assert_eq!(next, offset + content.lines().count());
        assert!(next > offset);
        offset = next;
    }
    assert_eq!(pages, 4);
    assert_eq!(combined, source);
}

#[test]
fn bundled_project_guide_is_visible_without_external_discovery() {
    let builtin_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills");
    let (_root, env) = env_with(Some(builtin_root), vec![]);
    let state = SkillsState::default();
    assert!(!state.policy.external_discovery);
    let registry = assemble_snapshot(&env, &state, Some("suite-1"));
    let mut bundled_ids: Vec<&str> = registry["skills"]
        .as_array()
        .unwrap()
        .iter()
        .map(|skill| skill["descriptor"]["skillId"].as_str().unwrap())
        .collect();
    bundled_ids.sort_unstable();
    assert_eq!(
        bundled_ids,
        vec!["builtin/zpet-character-production", "builtin/zpet-guide"]
    );
    let chat = build_chat_snapshot(&env, &state, Some("$character-context"));
    let production = chat["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["skillId"] == "builtin/zpet-character-production")
        .expect("unified production guide is ready and visible");
    assert_eq!(production["bodyTruncated"], false);
    assert!(production["body"]
        .as_str()
        .unwrap()
        .contains("references/tools-app.md"));
    let chat = build_chat_snapshot(&env, &state, Some("$chat-history"));
    let guide = chat["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["skillId"] == "builtin/zpet-guide")
        .expect("bundled guide is ready and visible");
    assert_eq!(guide["bodyTruncated"], false);
    assert!(guide["body"]
        .as_str()
        .unwrap()
        .contains("references/skills-and-storage.md"));
    assert!(guide["body"]
        .as_str()
        .unwrap()
        .contains("skills_read_reference"));
}

#[test]
fn bundled_guide_is_discoverable_and_loads_the_send_boundary_body() {
    let builtin_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills");
    let global_root = temp_dir("history-disabled-global");
    write_skill(
        &global_root.join("chat-history"),
        "---\nname: chat-history\ndescription: External conflict.\n---\nExternal body",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![("agents".to_owned(), global_root)]);
    let state = SkillsState::default();
    assert!(!state.policy.external_discovery);

    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let entry = snapshot["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["descriptor"]["skillId"] == "builtin/zpet-guide")
        .expect("bundled guide is discovered even when global sources are off");
    assert_eq!(entry["diagnostic"], "ready");
    assert_eq!(entry["descriptor"]["name"], "zpet-guide");
    assert_eq!(entry["descriptor"]["sourceKind"], "builtin");
    assert_eq!(entry["descriptor"]["hasScripts"], false);

    let chat = build_chat_snapshot(&env, &state, Some("$chat-history"));
    let guide = chat["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["skillId"] == "builtin/zpet-guide")
        .expect("ready skill enters the sending snapshot");
    let loaded = project_skill_load(&env, Some("suite-1"), "builtin/zpet-guide");
    assert_eq!(loaded["ok"], true);
    assert_eq!(guide["bodyTruncated"], false);
    assert_eq!(loaded["bodyTruncated"], false);
    assert_eq!(loaded["fingerprint"], guide["fingerprint"]);
    assert_eq!(loaded["body"], guide["body"]);
    assert!(!loaded["body"].as_str().unwrap().is_empty());
    assert!(loaded["body"].as_str().unwrap().len() <= REFERENCE_PAGE_MAX_BYTES);
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_load",
        &loaded
    ));
}

#[test]
fn chat_snapshot_keeps_all_ready_rows_and_only_reads_explicit_selection() {
    let global = temp_dir("chat-catalog");
    for index in 0..101 {
        write_skill(
            &global.join(format!("ready-{index:03}")),
            &format!("---\nname: ready-{index:03}\ndescription: R{index}.\n---\nBody {index}"),
        );
        write_skill(
            &global.join(format!("broken-{index:03}")),
            "# no frontmatter\n",
        );
    }
    let (root, env) = env_with(None, vec![("agents".into(), global.clone())]);
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.save(&root).unwrap();
    let no_token = build_chat_snapshot(&env, &state, None);
    let rows = no_token["skills"].as_array().unwrap();
    assert_eq!(rows.len(), 101);
    assert!(rows.iter().all(|row| row.get("body").is_none()));

    let explicit = build_chat_snapshot(
        &env,
        &state,
        Some("Use $missing then $ready-096 or $ready-000."),
    );
    assert_eq!(explicit["selectedToken"], "ready-096");
    assert_eq!(explicit["selectedSkillId"], "global:agents/ready-096");
    let bodies: Vec<_> = explicit["skills"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|skill| skill.get("body").and_then(Value::as_str))
        .collect();
    assert_eq!(bodies, ["Body 96"]);
}

#[test]
fn explicit_body_has_bounded_utf16_prefix_with_unmodified_whitespace() {
    let global = temp_dir("chat-explicit-large");
    let body = format!("  {}末段", "🔧".repeat(CHAT_BODY_MAX_CHARS / 2));
    write_skill(
        &global.join("long"),
        &format!("---\r\nname: long\r\ndescription: Guide.\r\n---\r\n{body}"),
    );
    let (root, env) = env_with(None, vec![("agents".into(), global)]);
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.save(&root).unwrap();
    let snapshot = build_chat_snapshot(&env, &state, Some("$long"));
    let row = &snapshot["skills"][0];
    let prefix = row["body"].as_str().unwrap();
    assert_eq!(prefix.encode_utf16().count(), CHAT_BODY_MAX_CHARS);
    assert!(prefix.starts_with("  "));
    assert!(body.starts_with(prefix));
    assert_eq!(row["bodyTruncated"], true);
}

#[test]
fn chat_snapshot_without_suite_still_exposes_visible_skills() {
    let base = temp_dir("chat-nosuite");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("zpet-character-production"),
        "---\nname: zpet-character-production\ndescription: H.\n---\nB",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = build_chat_snapshot(&env, &state, None);
    assert_eq!(snapshot["skills"].as_array().map(Vec::len), Some(1));
}

#[test]
fn import_sources_scan_live_and_follow_records() {
    let (root, env) = env_with(None, vec![]);
    let import_dir = root.join(IMPORT_DIRECTORY).join("example-image-gen");
    write_skill(
        &import_dir,
        "---\nname: example-image-gen\ndescription: Gen.\n---\nImported body",
    );

    let mut state = SkillsState::default();
    state.imports.push(ImportRecord {
        skill_id: "import/example-image-gen".to_owned(),
        name: "example-image-gen".to_owned(),
        origin_path: "/Users/x/.agents/skills/example-image-gen".to_owned(),
        mode: "symlink".to_owned(),
        imported_at: 7,
    });

    // Imports stay available with the external policy off.
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("import/example-image-gen")
    );
    let import_source = snapshot["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .find(|source| source["kind"] == json!("import"))
        .expect("import source");
    assert_eq!(import_source["enabled"], json!(true));
    assert_eq!(import_source["state"], json!("ready"));
}

#[test]
fn unknown_frontmatter_is_preserved_verbatim() {
    let parsed =
        parse_skill_frontmatter("---\nname: s\ndescription: d\nzcode-extra: keep me\n---\n");
    let mut unknown = BTreeMap::new();
    unknown.insert("zcode-extra".to_owned(), "keep me".to_owned());
    assert_eq!(parsed.unknown, unknown);
}

#[test]
fn read_entry_capped_reports_truncation() {
    let base = temp_dir("capped");
    std::fs::create_dir_all(&base).expect("root");
    let path = base.join("big.md");
    std::fs::write(&path, vec![b'a'; 100]).expect("write");
    let (bytes, total, truncated) = discovery::read_entry_capped(&path, 50).expect("read");
    assert_eq!(bytes.len(), 50);
    assert_eq!(total, 100);
    assert!(truncated);
}

/// Exercise import and discovery against an isolated on-disk skill.
#[cfg(unix)]
#[test]
fn external_skill_directory_import_and_discovery() {
    let global_root = temp_dir("external-skills");
    let origin = global_root.join("example-image-gen");
    write_skill(
        &origin,
        "---\nname: example-image-gen\ndescription: Generate sample images.\nmetadata:\n  format: png\n---\nImage workflow",
    );
    let scripts = origin.join("scripts");
    std::fs::create_dir(&scripts).expect("scripts");
    std::fs::write(scripts.join("draw.py"), "# Example script\n").expect("write script");

    // Discovery reports the skill as ready with scripts present.
    let scanned = discovery::scan_skill_directory(
        &origin,
        "global:agents/example-image-gen",
        KIND_GLOBAL,
        "agents",
    )
    .expect("skill should scan");
    assert_eq!(scanned.diagnostic, "ready");
    assert_eq!(scanned.row["name"], json!("example-image-gen"));
    assert_eq!(scanned.row["hasScripts"], json!(true));
    let description = scanned.row["description"].as_str().expect("description");
    assert_eq!(description, "Generate sample images.");

    // Copy import keeps scripts and nested content as an independent snapshot.
    let (root, env) = env_with(None, vec![("agents".to_owned(), global_root.clone())]);
    let mut state = SkillsState::default();
    let copied = super::import::import_skill_directory(&mut state, &root, &origin, "copy")
        .expect("copy import should succeed");
    assert_eq!(copied.skill_id, "import/example-image-gen");
    assert!(root
        .join(IMPORT_DIRECTORY)
        .join("example-image-gen/scripts/draw.py")
        .is_file());

    // The same skill may also be imported by symlink.
    let linked = super::import::import_skill_directory(&mut state, &root, &origin, "symlink")
        .expect("symlink import should succeed");
    assert_eq!(linked.skill_id, "import/example-image-gen-2");

    // With the default (off) policy, the snapshot lists imports but no
    // global rows and never reports the global source as scanned.
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let ids: Vec<&str> = snapshot["skills"]
        .as_array()
        .expect("skills")
        .iter()
        .filter_map(|skill| skill["descriptor"]["skillId"].as_str())
        .collect();
    assert!(ids.contains(&"import/example-image-gen"));
    assert!(!ids.iter().any(|id| id.starts_with("global:")));
    let agents_source = snapshot["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .find(|source| source["sourceId"] == json!("global:agents"))
        .expect("agents source");
    assert_eq!(agents_source["state"], json!("disabled"));

    // Enabling discovery finds the global skill.
    let (root2, env2) = env_with(None, vec![("agents".to_owned(), global_root)]);
    let mut state2 = SkillsState::default();
    state2.policy.external_discovery = true;
    refresh_locked(&env2, &mut state2);
    let snapshot2 = assemble_snapshot(&env2, &state2, Some("suite-1"));
    assert!(snapshot2["skills"]
        .as_array()
        .expect("skills")
        .iter()
        .any(|skill| skill["descriptor"]["skillId"] == json!("global:agents/example-image-gen")));

    // The chat snapshot loads the body through the global auto default.
    let chat = build_chat_snapshot(&env2, &state2, Some("$example-image-gen"));
    let row = chat["skills"]
        .as_array()
        .expect("chat skills")
        .iter()
        .find(|skill| skill["skillId"] == json!("global:agents/example-image-gen"))
        .expect("image skill chat row");
    let body = row["body"].as_str().expect("body");
    assert!(!body.is_empty());
    assert!(!body.contains("---\nname: example-image-gen"));

    let _ = std::fs::remove_dir_all(root);
    let _ = std::fs::remove_dir_all(root2);
}

#[test]
fn snapshot_does_not_include_per_skill_invocation_state() {
    let (_root, env) = env_with(None, vec![]);
    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, None);
    assert!(snapshot.get("invocationBySkill").is_none());
    let _ = Value::Null; // keep serde_json::Value import meaningful
}

#[test]
fn import_copy_creates_bounded_snapshot_and_scans() {
    let base = temp_dir("import-copy");
    let origin = base.join("example-image-gen");
    write_skill(
        &origin,
        "---\nname: example-image-gen\ndescription: Gen.\n---\nOrigin body",
    );
    std::fs::create_dir_all(origin.join("scripts")).expect("scripts dir");
    std::fs::write(origin.join("scripts/run.sh"), "#!/bin/sh\necho hi\n").expect("script");
    std::fs::create_dir_all(origin.join("refs")).expect("refs");
    std::fs::write(origin.join("refs/notes.md"), "notes").expect("notes");

    let (root, env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("import");
    assert_eq!(record.skill_id, "import/example-image-gen");
    assert_eq!(record.mode, "copy");
    assert_eq!(state.imports.len(), 1);

    // The snapshot keeps scripts and nested references verbatim.
    let copied = root.join(IMPORT_DIRECTORY).join("example-image-gen");
    assert!(copied.join("SKILL.md").is_file());
    assert!(copied.join("scripts/run.sh").is_file());
    assert!(copied.join("refs/notes.md").is_file());

    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("import/example-image-gen")
    );
    assert_eq!(skills[0]["descriptor"]["hasScripts"], json!(true));
    assert_eq!(skills[0]["diagnostic"], json!("ready"));
}

#[cfg(unix)]
#[test]
fn import_symlink_follows_origin_and_removal_never_touches_origin() {
    let base = temp_dir("import-symlink");
    let origin = base.join("live-skill");
    write_skill(
        &origin,
        "---\nname: live-skill\ndescription: Live.\n---\nLive body",
    );

    let (root, env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record = super::import::import_skill_directory(&mut state, &root, &origin, "symlink")
        .expect("import");
    assert_eq!(record.mode, "symlink");

    // Edits in the origin flow into scans (symlink follows the source).
    std::fs::write(
        origin.join(SKILL_ENTRY_FILE),
        "---\nname: live-skill\ndescription: Live v2.\n---\nUpdated",
    )
    .expect("update");
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    assert_eq!(
        snapshot["skills"][0]["descriptor"]["description"],
        json!("Live v2.")
    );

    // Removing the import deletes only the link.
    super::import::remove_import(&mut state, &root, &record.skill_id).expect("remove");
    assert!(!root.join(IMPORT_DIRECTORY).join("live-skill").exists());
    assert!(origin.join(SKILL_ENTRY_FILE).is_file());
    assert!(state.imports.is_empty());
}

#[test]
fn import_rejects_non_skill_directories_and_duplicates_slugs() {
    let base = temp_dir("import-reject");
    let not_skill = base.join("plain-dir");
    std::fs::create_dir_all(&not_skill).expect("dir");
    std::fs::write(not_skill.join("readme.txt"), "no skill here").expect("write");

    let (root, _env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let error = super::import::import_skill_directory(&mut state, &root, &not_skill, "copy")
        .expect_err("not a skill");
    assert_eq!(error, "not-a-skill-directory");

    // Same directory name imported twice gets a deduplicated slug.
    let origin = base.join("dupe");
    write_skill(&origin, "---\nname: dupe\ndescription: D.\n---\nB");
    let first =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("first");
    let second =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("second");
    assert_eq!(first.skill_id, "import/dupe");
    assert_eq!(second.skill_id, "import/dupe-2");
    assert!(root.join(IMPORT_DIRECTORY).join("dupe").is_dir());
    assert!(root.join(IMPORT_DIRECTORY).join("dupe-2").is_dir());
}

#[test]
fn remove_import_deletes_copies() {
    let base = temp_dir("import-remove");
    let origin = base.join("gone-skill");
    write_skill(&origin, "---\nname: gone-skill\ndescription: G.\n---\nB");

    let (root, _env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("import");
    super::import::remove_import(&mut state, &root, &record.skill_id).expect("remove");
    assert!(!root.join(IMPORT_DIRECTORY).join("gone-skill").exists());
    assert!(origin.join(SKILL_ENTRY_FILE).is_file());
}

#[test]
fn import_copy_enforces_size_bounds() {
    let base = temp_dir("import-bounds");
    let origin = base.join("big-skill");
    write_skill(&origin, "---\nname: big-skill\ndescription: B.\n---\nB");
    std::fs::write(origin.join("blob.bin"), vec![0u8; 600 * 1024 * 1024]).expect("blob");

    let (root, _env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let error = super::import::import_skill_directory(&mut state, &root, &origin, "copy")
        .expect_err("too large");
    assert_eq!(error, "import-too-large");
}

fn global_test_profile(global: &std::path::Path) -> (PathBuf, SkillsEnv, SkillsState) {
    let (root, env) = env_with(None, vec![("agents".into(), global.to_owned())]);
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.save(&root).unwrap();
    (root, env, state)
}

fn global_markdown(name: &str, description: &str, body: &str) -> String {
    format!("---\nname: {name}\ndescription: {description}\n---\n{body}")
}

fn global_scan_calls() -> usize {
    GLOBAL_SCAN_COUNT.with(std::cell::Cell::get)
}

#[test]
fn send_boundary_refreshes_old_profiles_and_isolates_concurrent_turns() {
    let global = temp_dir("live-globals");
    let guide = global.join("guide");
    let (root, env, mut state) = global_test_profile(&global);
    write_skill(&guide, &global_markdown("guide", "Old guide.", "Old body"));
    refresh_locked(&env, &mut state);
    state.save(&root).unwrap();
    let before = std::fs::read(root.join(STATE_FILE)).unwrap();
    let start_scans = global_scan_calls();
    let captured = |query| {
        let result =
            capture_chat_snapshot(&env, "pet-chat".into(), Some("suite-1".into()), query).unwrap();
        let id = result["snapshotId"].as_str().unwrap();
        assert!(super::take_chat_skill_snapshot(id, "pet-quick-input", Some("suite-1")).is_none());
        assert!(super::take_chat_skill_snapshot(id, "pet-chat", Some("suite-2")).is_none());
        let turn = super::take_chat_skill_snapshot(id, "pet-chat", Some("suite-1")).unwrap();
        assert!(super::take_chat_skill_snapshot(id, "pet-chat", Some("suite-1")).is_none());
        (result, turn)
    };
    let (first, turn_one) = captured(Some("$guide"));
    assert_eq!(first["skills"][0]["body"], "Old body");

    write_skill(&guide, &global_markdown("guide", "New guide.", "New body"));
    write_skill(
        &global.join("extra"),
        &global_markdown("extra", "Extra guide.", "Extra body"),
    );
    let (second, turn_two) = captured(Some("Use $missing and then $guide"));
    assert_eq!(second["skills"].as_array().unwrap().len(), 2);
    assert_eq!(second["skills"][1]["description"], "New guide.");
    assert_eq!(second["skills"][1]["body"], "New body");
    let list =
        |turn: &ChatSkillSnapshot| project_turn_skill_list(&env, Some("suite-1"), Some(turn));
    let load = |turn: &ChatSkillSnapshot| {
        project_turn_skill_load(
            &env,
            Some("suite-1"),
            Some(turn),
            "global:agents/guide",
            None,
            None,
        )
    };
    assert_eq!(list(&turn_one)["skills"][0]["description"], "Old guide.");
    assert_eq!(list(&turn_two)["skills"][1]["description"], "New guide.");
    assert_eq!(load(&turn_one)["code"], "skill-changed");
    let second_load = load(&turn_two);
    assert_eq!(
        second_load["fingerprint"],
        second["skills"][1]["fingerprint"]
    );
    assert_eq!(second_load["body"], second["skills"][1]["body"]);
    assert_eq!(global_scan_calls() - start_scans, 2);

    write_skill(
        &guide,
        &global_markdown("renamed", "Renamed guide.", "Renamed body"),
    );
    let (renamed, _) = captured(Some("$guide or $renamed"));
    assert_eq!(renamed["selectedToken"], "renamed");
    assert_eq!(renamed["skills"][1]["body"], "Renamed body");
    std::fs::rename(&guide, global.join("renamed")).unwrap();
    let (directory_renamed, _) = captured(Some("$renamed"));
    assert_eq!(
        directory_renamed["selectedSkillId"],
        "global:agents/renamed"
    );
    std::fs::remove_dir_all(global.join("renamed")).unwrap();
    let (removed, _) = captured(Some("$renamed"));
    assert!(removed.get("selectedSkillId").is_none());
    assert_eq!(removed["skills"].as_array().unwrap().len(), 1);
    assert_eq!(global_scan_calls() - start_scans, 5);
    assert_eq!(std::fs::read(root.join(STATE_FILE)).unwrap(), before);
}

#[test]
fn first_read_rechecks_ready_version_once_and_honors_disabling() {
    let global = temp_dir("live-recovery");
    let guide = global.join("guide");
    let missing = global.join("missing");
    let (root, env, mut state) = global_test_profile(&global);
    for (path, name) in [(&guide, "guide"), (&missing, "missing")] {
        write_skill(path, &global_markdown(name, "Old description.", "Old body"));
    }
    let start_scans = global_scan_calls();
    let turn = create_chat_skill_snapshot(&env, None).unwrap();
    let load = |name| project_turn_skill_load(&env, None, Some(&turn), name, None, None);

    let fresh = global_markdown("guide", "New description.", "New body");
    let stage = guide.join("new.md");
    std::fs::write(&stage, &fresh).unwrap();
    std::fs::rename(stage, guide.join(SKILL_ENTRY_FILE)).unwrap();
    std::fs::remove_file(missing.join(SKILL_ENTRY_FILE)).unwrap();
    let recovered = load("global:agents/guide");
    assert_eq!(recovered["description"], "New description.");
    assert_eq!(recovered["body"], "New body");
    assert_eq!(
        recovered["fingerprint"],
        format!("{:x}", sha2::Sha256::digest(fresh.as_bytes()))
    );
    assert_eq!(load("global:agents/missing")["code"], "skill-not-found");
    write_skill(
        &missing,
        &global_markdown("missing", "Restored.", "Restored body"),
    );
    assert_eq!(load("global:agents/missing")["code"], "skill-not-found");
    assert_eq!(global_scan_calls() - start_scans, 2);

    state.policy.external_discovery = false;
    state.save(&root).unwrap();
    assert_eq!(
        load("global:agents/guide")["code"],
        "external-discovery-disabled"
    );
    let disabled_list = project_turn_skill_list(&env, None, Some(&turn));
    assert_eq!(disabled_list["externalDiscovery"], false);
    assert!(disabled_list["skills"].as_array().unwrap().is_empty());
    assert_eq!(disabled_list["sources"][1]["state"], "disabled");
    refresh_locked(&env, &mut state);
    let disabled_turn = create_chat_skill_snapshot(&env, None).unwrap();
    assert_eq!(
        project_turn_skill_load(
            &env,
            None,
            Some(&disabled_turn),
            "global:agents/guide",
            None,
            None
        )["code"],
        "skill-not-found"
    );
    assert_eq!(global_scan_calls() - start_scans, 2);
}

#[test]
fn recovery_rechecks_name_precedence_and_preserves_other_sources() {
    let global = temp_dir("recovery-precedence-global");
    let builtin = temp_dir("recovery-precedence-builtin");
    let unavailable = temp_dir("recovery-unavailable");
    let guide = global.join("guide");
    write_skill(
        &guide,
        &global_markdown("guide", "Old description.", "Old body"),
    );
    let (root, env) = env_with(
        Some(builtin.clone()),
        vec![
            ("unavailable".into(), unavailable),
            ("agents".into(), global),
        ],
    );
    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    state.save(&root).unwrap();
    let turn = create_chat_skill_snapshot(&env, None).unwrap();
    assert_eq!(
        project_turn_skill_list(&env, None, Some(&turn))["sources"][1]["state"],
        "unreadable"
    );
    write_skill(
        &guide,
        &global_markdown("guide", "New description.", "New body"),
    );
    write_skill(
        &builtin.join("guide"),
        &global_markdown("guide", "Builtin description.", "Builtin body"),
    );
    assert_eq!(
        project_turn_skill_load(&env, None, Some(&turn), "global:agents/guide", None, None)["code"],
        "skill-not-ready"
    );
    let next_turn = create_chat_skill_snapshot(&env, None).unwrap();
    assert_eq!(
        project_turn_skill_load(&env, None, Some(&next_turn), "builtin/guide", None, None)["body"],
        "Builtin body"
    );
}

#[test]
fn entry_body_pages_fit_json_budget_and_bind_the_revision() {
    let global = temp_dir("entry-pages");
    let ordinary = format!("{}\n唯一连接步骤 LAST-GUIDE", "界文abc".repeat(5_200));
    let high_escape = format!("  {}  ", r#"\"界"#.repeat(38_000));
    write_skill(
        &global.join("ordinary"),
        &global_markdown("ordinary", "Practice guide.", &ordinary),
    );
    let large = global.join("large");
    write_skill(
        &large,
        &global_markdown("large", &r#"\""#.repeat(350), &high_escape),
    );
    let over_cap = "字".repeat(ENTRY_READ_CAP_BYTES as usize / 3 + 100);
    write_skill(
        &global.join("over-cap"),
        &global_markdown("over-cap", "Oversize.", &over_cap),
    );
    let (_root, env, state) = global_test_profile(&global);
    let turn = create_chat_skill_snapshot(&env, None).unwrap();
    let load = |skill_id, offset, fingerprint| {
        project_turn_skill_load(&env, None, Some(&turn), skill_id, offset, fingerprint)
    };
    let ordinary_page = load("global:agents/ordinary", None, None);
    assert_eq!(ordinary_page["body"], ordinary);
    assert_eq!(ordinary_page["bodyTruncated"], false);
    assert!(ordinary_page["nextOffset"].is_null());

    let first = load("global:agents/large", None, None);
    let fingerprint = first["fingerprint"].as_str().unwrap();
    let mut offset = None;
    let mut reconstructed = String::new();
    let mut pages = 0;
    loop {
        let page = if offset.is_none() {
            first.clone()
        } else {
            load("global:agents/large", offset, Some(fingerprint))
        };
        assert_eq!(page["ok"], true);
        assert_eq!(page["fingerprint"], fingerprint);
        let body = page["body"].as_str().unwrap();
        assert!(body.len() <= ENTRY_PAGE_MAX_BYTES);
        assert!(serde_json::to_vec(&page).unwrap().len() <= APP_TOOL_RESULT_MAX_BYTES);
        assert!(crate::commands::assistant::app_tools::valid_result(
            "skills_load",
            &page
        ));
        reconstructed.push_str(body);
        pages += 1;
        match page["nextOffset"].as_u64() {
            Some(next_offset) => {
                assert_eq!(next_offset as usize, reconstructed.len());
                offset = Some(next_offset as usize);
            }
            None => break,
        }
    }
    assert!(pages > 1);
    assert_eq!(reconstructed, high_escape);
    assert_eq!(
        load("global:agents/large", Some(5), Some(fingerprint))["code"],
        "offset-out-of-range"
    );
    write_skill(&large, &global_markdown("large", "Fixed.", &high_escape));
    assert_eq!(
        load(
            "global:agents/large",
            first["nextOffset"].as_u64().map(|offset| offset as usize),
            Some(fingerprint)
        )["code"],
        "skill-changed"
    );

    let restarted = load("global:agents/large", None, None);
    assert_eq!(restarted["description"], "Fixed.");
    assert_ne!(restarted["fingerprint"], fingerprint);
    assert_eq!(
        load("global:agents/large", Some(0), Some(fingerprint))["code"],
        "skill-changed"
    );
    let fresh_fingerprint = restarted["fingerprint"].as_str().unwrap();
    let fresh_offset = restarted["nextOffset"]
        .as_u64()
        .map(|offset| offset as usize);
    write_skill(
        &large,
        &global_markdown("large", "Changed again.", &high_escape),
    );
    assert_eq!(
        load("global:agents/large", fresh_offset, Some(fresh_fingerprint))["code"],
        "skill-changed"
    );
    assert_eq!(
        load("global:agents/large", None, None)["code"],
        "skill-changed"
    );

    let exceeded = load("global:agents/over-cap", None, None);
    assert_eq!(exceeded["code"], "skill-too-large");
    assert_eq!(exceeded["maxEntryBytes"], ENTRY_READ_CAP_BYTES);
    assert!(exceeded["entryBytes"].as_u64().unwrap() > ENTRY_READ_CAP_BYTES);
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_load",
        &exceeded
    ));
    let explicit = build_chat_snapshot(&env, &state, Some("$over-cap"));
    let over = explicit["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["name"] == "over-cap")
        .unwrap();
    assert_eq!(over["bodyError"], "skill-too-large");
    assert!(over.get("body").is_none());
}

#[test]
fn list_budget_retains_two_hundred_callable_ids() {
    let global = temp_dir("full-model-list");
    let description = format!("{} search phrase", "x".repeat(900));
    for index in 0..200 {
        let name = format!("guide-{index:03}");
        write_skill(
            &global.join(&name),
            &global_markdown(&name, &description, "Guide."),
        );
    }
    let (_root, env, _) = global_test_profile(&global);
    let turn = create_chat_skill_snapshot(&env, None).unwrap();
    let result = project_turn_skill_list(&env, None, Some(&turn));
    assert!(serde_json::to_vec(&result).unwrap().len() <= APP_TOOL_RESULT_MAX_BYTES);
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_list",
        &result
    ));
    assert_eq!(result["skills"].as_array().unwrap().len(), 200);
    assert_eq!(result["skills"][199]["skillId"], "global:agents/guide-199");
}

#[test]
#[ignore = "manual same-host send-boundary comparison"]
fn benchmark_skill_send_snapshot_50_and_200() {
    use std::time::Instant;

    fn legacy_send_boundary(env: &SkillsEnv) -> Value {
        let state = SkillsState::load(&env.root);
        let registry = assemble_snapshot(env, &state, None);
        let mut total = 256 * 1024usize;
        let mut rows = Vec::new();
        for skill in registry["skills"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|skill| skill["diagnostic"] == "ready")
            .take(48)
        {
            let descriptor = &skill["descriptor"];
            let entry = std::path::Path::new(descriptor["directoryPath"].as_str().unwrap())
                .join(SKILL_ENTRY_FILE);
            let (raw, _, capped) = discovery::read_entry_capped(&entry, 64 * 1024).unwrap();
            let markdown = String::from_utf8_lossy(&raw);
            let body = strip_frontmatter_body(&markdown).trim_start();
            let kept = super::truncate_utf8(body, total);
            total -= kept.len();
            rows.push(json!({
                "skillId": descriptor["skillId"], "name": descriptor["name"],
                "description": descriptor["description"], "sourceKind": descriptor["sourceKind"],
                "fingerprint": descriptor["fingerprint"], "body": kept,
                "bodyTruncated": capped || kept.len() < body.len(),
            }));
        }
        json!({"format": "z-pet-skills-chat-snapshot", "version": 1, "skills": rows})
    }

    fn timed(call: impl FnOnce() -> Value) -> f64 {
        let started = Instant::now();
        let result = call();
        std::hint::black_box(serde_json::to_vec(&result).unwrap());
        started.elapsed().as_secs_f64() * 1000.0
    }

    fn median(mut run: impl FnMut() -> f64) -> f64 {
        let mut samples: Vec<_> = (0..9).map(|_| run()).collect();
        samples.sort_by(f64::total_cmp);
        samples[samples.len() / 2]
    }

    for count in [50, 200] {
        let global = temp_dir("skill-performance");
        let markdown_body = "Guide body with Chinese 示例 and JSON boundary.\n".repeat(80);
        for index in 0..count {
            let name = format!("guide-{index:03}");
            write_skill(
                &global.join(&name),
                &global_markdown(&name, "A representative Skill.", &markdown_body),
            );
        }
        let (root, env, mut state) = global_test_profile(&global);
        refresh_locked(&env, &mut state);
        state.save(&root).unwrap();
        let query = format!("$guide-{:03}", count - 1);
        let previous = || legacy_send_boundary(&env);
        let current =
            || capture_chat_snapshot(&env, "pet-chat".into(), None, Some(&query)).unwrap();
        let previous_first = timed(previous);
        let current_first = timed(current);
        let previous_warm = median(|| timed(previous));
        let current_warm = median(|| timed(current));
        eprintln!("skills={count}, first-send ms old={previous_first:.2} current={current_first:.2}, warm median ms old={previous_warm:.2} current={current_warm:.2}");
    }
}
