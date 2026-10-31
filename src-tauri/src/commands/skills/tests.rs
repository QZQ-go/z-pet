use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{json, Value};
use sha2::Digest;

use super::constants::*;
use super::discovery::{
    self, apply_name_conflicts, scan_skill_directory, scan_source_root, ScannedSkill,
    SourceScanState, KIND_BUILTIN, KIND_GLOBAL, KIND_IMPORT,
};
use super::frontmatter::{parse_skill_frontmatter, strip_frontmatter_body, valid_skill_name};
use super::state::{ImportRecord, SkillsState};
use super::{
    assemble_snapshot, build_chat_snapshot, project_skill_load, project_skill_read_reference,
    refresh_locked, SkillsEnv,
};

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

    let chat = build_chat_snapshot(&env, &state, Some("suite-1"));
    assert_eq!(chat["skills"][0]["body"], body);
    assert_eq!(chat["skills"][0]["bodyTruncated"], false);
}

#[test]
fn skill_name_validation() {
    assert!(valid_skill_name("banana-image-gen"));
    assert!(valid_skill_name("A_2"));
    assert!(!valid_skill_name("-nope"));
    assert!(!valid_skill_name("no.pe"));
    assert!(!valid_skill_name(&"x".repeat(NAME_MAX_CHARS + 1)));
}

#[test]
fn scan_skill_directory_reports_ready_with_scripts_flag() {
    let base = temp_dir("scan-ready");
    let dir = base.join("banana-image-gen");
    write_skill(
        &dir,
        "---\nname: banana-image-gen\ndescription: Gen images.\n---\nWorkflow",
    );
    std::fs::write(dir.join("run.py"), "#!/usr/bin/env python3\n").expect("script");

    let scanned = scan_skill_directory(&dir, "import/banana-image-gen", KIND_IMPORT, "import")
        .expect("scanned");
    assert_eq!(scanned.diagnostic, "ready");
    assert_eq!(scanned.row["hasScripts"], json!(true));
    assert_eq!(scanned.row["name"], json!("banana-image-gen"));
    assert_eq!(scanned.row["entryBytes"], json!(64));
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

    let chat = build_chat_snapshot(&env, &state, Some("suite-1"));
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
        skill_id: "import/banana-image-gen".to_owned(),
        name: "banana-image-gen".to_owned(),
        origin_path: "/orig/banana".to_owned(),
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
        &global_root.join("banana-image-gen"),
        "---\nname: banana-image-gen\ndescription: Gen.\n---\nB",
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
    let large_body = "界".repeat(APP_TOOL_BODY_MAX_BYTES);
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
    assert!(body.len() <= APP_TOOL_BODY_MAX_BYTES);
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
    let external = project_skill_load(&env, Some("suite-1"), "global:agents/external");
    assert_eq!(external["body"], "External body");
    write_skill(
        &global_root.join("external"),
        "---\nname: external\ndescription: External.\n---\nChanged body",
    );
    assert_eq!(
        project_skill_load(&env, Some("suite-1"), "global:agents/external"),
        json!({"ok": false, "code": "skill-changed"})
    );
    #[cfg(unix)]
    {
        let entry = global_root.join("external").join(SKILL_ENTRY_FILE);
        std::fs::remove_file(&entry).unwrap();
        std::os::unix::fs::symlink("/dev/null", &entry).unwrap();
        assert_eq!(
            project_skill_load(&env, Some("suite-1"), "global:agents/external"),
            json!({"ok": false, "code": "skill-unavailable"})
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
    assert!(first["fingerprint"].as_str().is_some_and(|hash| hash.len() == 64));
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
        let result = project_skill_read_reference(
            &env,
            None,
            "builtin/guide",
            path,
            1,
            1,
            None,
        );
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
    write_skill(&skill_dir, "---\nname: guide\ndescription: Guide.\n---\nEntry");
    std::fs::create_dir_all(skill_dir.join("references")).expect("references");
    std::fs::write(
        skill_dir.join("references/long.md"),
        format!("{}\n", "界".repeat(APP_TOOL_BODY_MAX_BYTES)),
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
        std::fs::write(skill_dir.join("references/long.md"), format!("text{control}"))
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
        assert!(content.len() <= APP_TOOL_BODY_MAX_BYTES);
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
    let chat = build_chat_snapshot(&env, &state, Some("suite-1"));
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

    let chat = build_chat_snapshot(&env, &state, Some("suite-1"));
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
    assert!(loaded["body"].as_str().unwrap().len() <= APP_TOOL_BODY_MAX_BYTES);
    assert!(crate::commands::assistant::app_tools::valid_result(
        "skills_load",
        &loaded
    ));
}

#[test]
fn chat_snapshot_loads_ready_bodies() {
    let base = temp_dir("chat");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("zpet-character-production"),
        "---\nname: zpet-character-production\ndescription: Hatch.\n---\n## Workflow steps",
    );
    let global_root = base.join("home/.agents/skills");
    write_skill(
        &global_root.join("banana-image-gen"),
        "---\nname: banana-image-gen\ndescription: Gen.\n---\nBanana workflow",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![("agents".to_owned(), global_root)]);

    let mut state = SkillsState::default();
    state.policy.external_discovery = true;
    refresh_locked(&env, &mut state);

    let snapshot = build_chat_snapshot(&env, &state, Some("suite-1"));
    assert_eq!(snapshot["format"], json!("z-pet-skills-chat-snapshot"));
    let skills = snapshot["skills"].as_array().expect("skills");
    // Ready builtin and global skills both load bounded bodies.
    assert_eq!(skills.len(), 2);
    let banana = skills
        .iter()
        .find(|skill| skill["skillId"] == json!("global:agents/banana-image-gen"))
        .expect("banana");
    assert_eq!(banana["body"], json!("Banana workflow"));
    assert_eq!(banana["bodyTruncated"], json!(false));
    let hatch = skills
        .iter()
        .find(|skill| skill["skillId"] == json!("builtin/zpet-character-production"))
        .expect("hatch");
    assert_eq!(hatch["body"], json!("## Workflow steps"));
}

#[test]
fn chat_snapshot_enforces_total_body_budget() {
    let base = temp_dir("chat-budget");
    let builtin_root = base.join("builtin-skills");
    // Bodies below the per-skill cap so only the total budget can overflow.
    let big = "x".repeat(CHAT_BODY_MAX_BYTES - 6_000);
    for index in 0..5 {
        write_skill(
            &builtin_root.join(format!("skill-{index}")),
            &format!("---\nname: skill-{index}\ndescription: S{index}.\n---\n{big}"),
        );
    }
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = build_chat_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 5);
    let total: usize = skills
        .iter()
        .map(|skill| skill["body"].as_str().map(str::len).unwrap_or(0))
        .sum();
    assert!(total <= CHAT_TOTAL_BODY_BYTES);
    // The first four bodies load whole; the fifth only gets the remainder.
    assert_eq!(skills[0]["bodyTruncated"], json!(false));
    let last = skills.last().expect("last");
    assert!(last["body"].as_str().expect("body").len() < big.len());
    assert_eq!(last["bodyTruncated"], json!(true));
}

#[test]
fn chat_snapshot_skips_non_ready_rows_and_stays_within_the_row_cap() {
    let base = temp_dir("chat-rows");
    let builtin_root = base.join("builtin-skills");
    // Every ready skill is paired with an unparsable one: only ready rows may
    // reach the sending boundary, and the row cap must stay above what the
    // WebView index can hold so upstream truncation never decides visibility.
    for index in 0..CHAT_SNAPSHOT_MAX_SKILLS + 2 {
        write_skill(
            &builtin_root.join(format!("ready-{index:02}")),
            &format!("---\nname: ready-{index:02}\ndescription: R{index}.\n---\nBody {index}"),
        );
        write_skill(
            &builtin_root.join(format!("broken-{index:02}")),
            "# no frontmatter\n",
        );
    }
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = build_chat_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), CHAT_SNAPSHOT_MAX_SKILLS);
    assert!(skills.iter().all(|skill| skill["name"]
        .as_str()
        .is_some_and(|name| name.starts_with("ready-"))));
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
    let import_dir = root.join(IMPORT_DIRECTORY).join("banana-image-gen");
    write_skill(
        &import_dir,
        "---\nname: banana-image-gen\ndescription: Gen.\n---\nImported body",
    );

    let mut state = SkillsState::default();
    state.imports.push(ImportRecord {
        skill_id: "import/banana-image-gen".to_owned(),
        name: "banana-image-gen".to_owned(),
        origin_path: "/Users/x/.agents/skills/banana-image-gen".to_owned(),
        mode: "symlink".to_owned(),
        imported_at: 7,
    });

    // Imports stay available with the external policy off.
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("import/banana-image-gen")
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

/// Phase 5 acceptance against the real local skill repository
/// (`~/.agents/skills/banana-image-gen`): copy/symlink import semantics,
/// script preservation, nested-YAML tolerance, default-off source isolation,
/// and automatic global routing after the source is enabled.
#[test]
#[ignore = "acceptance: requires the real ~/.agents/skills/banana-image-gen directory"]
fn real_directory_acceptance_banana_image_gen() {
    let origin = std::path::Path::new("/Users/qzq/.agents/skills/banana-image-gen");
    if !origin.join(SKILL_ENTRY_FILE).is_file() {
        // Presence is machine-specific; absence skips instead of failing.
        return;
    }

    // Discovery reports the real skill as ready with scripts present.
    let scanned = discovery::scan_skill_directory(
        origin,
        "global:agents/banana-image-gen",
        KIND_GLOBAL,
        "agents",
    )
    .expect("real skill should scan");
    assert_eq!(scanned.diagnostic, "ready");
    assert_eq!(scanned.row["name"], json!("banana-image-gen"));
    assert_eq!(scanned.row["hasScripts"], json!(true));
    let description = scanned.row["description"].as_str().expect("description");
    assert!(description.contains("Banana Pro"));

    // Copy import keeps scripts and nested content as an independent snapshot.
    let global_root = origin.parent().expect("global root").to_path_buf();
    let (root, env) = env_with(None, vec![("agents".to_owned(), global_root.clone())]);
    let mut state = SkillsState::default();
    let copied = super::import::import_skill_directory(&mut state, &root, origin, "copy")
        .expect("copy import should succeed");
    assert_eq!(copied.skill_id, "import/banana-image-gen");
    assert!(root
        .join(IMPORT_DIRECTORY)
        .join("banana-image-gen")
        .join("scripts")
        .is_dir());

    // Symlink import follows later edits in the origin.
    let linked = super::import::import_skill_directory(&mut state, &root, origin, "symlink")
        .expect("symlink import should succeed");
    assert_eq!(linked.skill_id, "import/banana-image-gen-2");

    // With the default (off) policy, the snapshot lists imports but no
    // global rows and never reports the global source as scanned.
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let ids: Vec<&str> = snapshot["skills"]
        .as_array()
        .expect("skills")
        .iter()
        .filter_map(|skill| skill["descriptor"]["skillId"].as_str())
        .collect();
    assert!(ids.contains(&"import/banana-image-gen"));
    assert!(!ids.iter().any(|id| id.starts_with("global:")));
    let agents_source = snapshot["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .find(|source| source["sourceId"] == json!("global:agents"))
        .expect("agents source");
    assert_eq!(agents_source["state"], json!("disabled"));

    // Enabling discovery with the real global root finds the real skill.
    let (root2, env2) = env_with(None, vec![("agents".to_owned(), global_root)]);
    let mut state2 = SkillsState::default();
    state2.policy.external_discovery = true;
    refresh_locked(&env2, &mut state2);
    let snapshot2 = assemble_snapshot(&env2, &state2, Some("suite-1"));
    assert!(snapshot2["skills"]
        .as_array()
        .expect("skills")
        .iter()
        .any(|skill| skill["descriptor"]["skillId"] == json!("global:agents/banana-image-gen")));

    // The chat snapshot loads the real body through the global auto default.
    let chat = build_chat_snapshot(&env2, &state2, Some("suite-1"));
    let row = chat["skills"]
        .as_array()
        .expect("chat skills")
        .iter()
        .find(|skill| skill["skillId"] == json!("global:agents/banana-image-gen"))
        .expect("banana chat row");
    let body = row["body"].as_str().expect("body");
    assert!(!body.is_empty());
    assert!(!body.contains("---\nname: banana-image-gen"));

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
    let origin = base.join("banana-image-gen");
    write_skill(
        &origin,
        "---\nname: banana-image-gen\ndescription: Gen.\n---\nOrigin body",
    );
    std::fs::create_dir_all(origin.join("scripts")).expect("scripts dir");
    std::fs::write(origin.join("scripts/run.sh"), "#!/bin/sh\necho hi\n").expect("script");
    std::fs::create_dir_all(origin.join("refs")).expect("refs");
    std::fs::write(origin.join("refs/notes.md"), "notes").expect("notes");

    let (root, env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("import");
    assert_eq!(record.skill_id, "import/banana-image-gen");
    assert_eq!(record.mode, "copy");
    assert_eq!(state.imports.len(), 1);

    // The snapshot keeps scripts and nested references verbatim.
    let copied = root.join(IMPORT_DIRECTORY).join("banana-image-gen");
    assert!(copied.join("SKILL.md").is_file());
    assert!(copied.join("scripts/run.sh").is_file());
    assert!(copied.join("refs/notes.md").is_file());

    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("import/banana-image-gen")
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
