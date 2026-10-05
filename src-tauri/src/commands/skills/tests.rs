use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{json, Value};

use super::constants::*;
use super::discovery::{
    self, apply_name_conflicts, scan_skill_directory, scan_source_root, ScannedSkill,
    SourceScanState, KIND_BUILTIN, KIND_GLOBAL, KIND_IMPORT,
};
use super::frontmatter::{parse_skill_frontmatter, strip_frontmatter_body, valid_skill_name};
use super::state::{ImportRecord, SkillsState};
use super::{assemble_snapshot, build_chat_snapshot, refresh_locked, SkillsEnv};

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
            builtin: kind == KIND_BUILTIN,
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
    state.set_binding("suite-1", "import/banana-image-gen", INVOCATION_AUTO);
    state.save(&root).expect("save");

    let loaded = SkillsState::load(&root);
    assert!(loaded.policy.external_discovery);
    assert_eq!(loaded.imports.len(), 1);
    assert_eq!(
        loaded.effective_invocation("suite-1", "import/banana-image-gen", false),
        INVOCATION_AUTO
    );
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
    // Import ids must keep the import/ prefix; suite ids must be valid.
    assert!(state.imports.is_empty());
    assert!(state.bindings.is_empty());
}

#[test]
fn effective_invocation_defaults_and_auto_downgrade() {
    let mut state = SkillsState::default();
    // Defaults: builtin=explicit, everything else off.
    assert_eq!(
        state.effective_invocation("s", "builtin/x", true),
        INVOCATION_EXPLICIT
    );
    assert_eq!(
        state.effective_invocation("s", "global:agents/x", false),
        INVOCATION_OFF
    );

    state.policy.external_discovery = true;
    state.set_binding("s", "global:agents/x", INVOCATION_AUTO);
    assert_eq!(
        state.effective_invocation("s", "global:agents/x", false),
        INVOCATION_AUTO
    );

    // External policy off pauses auto routing but keeps explicit calls.
    state.policy.external_discovery = false;
    assert_eq!(
        state.effective_invocation("s", "global:agents/x", false),
        INVOCATION_EXPLICIT
    );
    // Builtin auto stays auto regardless of the external policy.
    state.set_binding("s", "builtin/x", INVOCATION_AUTO);
    assert_eq!(
        state.effective_invocation("s", "builtin/x", true),
        INVOCATION_AUTO
    );

    // An explicit `off` binding persists and disables a builtin skill.
    state.set_binding("s", "builtin/x", INVOCATION_OFF);
    assert_eq!(
        state.effective_invocation("s", "builtin/x", true),
        INVOCATION_OFF
    );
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
    assert_eq!(
        snapshot["invocationBySkill"]
            .as_object()
            .map(|map| map.len()),
        Some(0)
    );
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
    assert_eq!(
        snapshot["invocationBySkill"]["global:codex/codex-skill"],
        json!(INVOCATION_OFF)
    );

    // Disabling the policy keeps the state file but pauses listing.
    let mut state = SkillsState::load(&root);
    state.policy.external_discovery = false;
    refresh_locked(&env, &mut state);
    state.save(&root).expect("save");
    let snapshot = assemble_snapshot(&env, &state, None);
    assert_eq!(snapshot["skills"].as_array().map(Vec::len), Some(0));
}

#[test]
fn builtin_skills_scan_live_and_default_explicit() {
    let base = temp_dir("builtin");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("hatch-pet"),
        "---\nname: hatch-pet\ndescription: Hatch a pet.\n---\nSteps",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, Some("suite-1"));
    let skills = snapshot["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["descriptor"]["skillId"],
        json!("builtin/hatch-pet")
    );
    assert_eq!(
        snapshot["invocationBySkill"]["builtin/hatch-pet"],
        json!(INVOCATION_EXPLICIT)
    );
}

#[test]
fn chat_snapshot_loads_enabled_bodies_and_skips_disabled() {
    let base = temp_dir("chat");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("hatch-pet"),
        "---\nname: hatch-pet\ndescription: Hatch.\n---\n## Workflow steps",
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
    state.set_binding(
        "suite-1",
        "global:agents/banana-image-gen",
        INVOCATION_EXPLICIT,
    );

    let snapshot = build_chat_snapshot(&env, &state, Some("suite-1"));
    assert_eq!(snapshot["format"], json!("z-pet-skills-chat-snapshot"));
    let skills = snapshot["skills"].as_array().expect("skills");
    // Builtin (explicit by default) + the enabled global skill; disabled
    // globals never load bodies.
    assert_eq!(skills.len(), 2);
    let banana = skills
        .iter()
        .find(|skill| skill["skillId"] == json!("global:agents/banana-image-gen"))
        .expect("banana");
    assert_eq!(banana["body"], json!("Banana workflow"));
    assert_eq!(banana["bodyTruncated"], json!(false));
    let hatch = skills
        .iter()
        .find(|skill| skill["skillId"] == json!("builtin/hatch-pet"))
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
fn chat_snapshot_without_suite_returns_empty() {
    let base = temp_dir("chat-nosuite");
    let builtin_root = base.join("builtin-skills");
    write_skill(
        &builtin_root.join("hatch-pet"),
        "---\nname: hatch-pet\ndescription: H.\n---\nB",
    );
    let (_root, env) = env_with(Some(builtin_root), vec![]);

    let state = SkillsState::default();
    let snapshot = build_chat_snapshot(&env, &state, None);
    assert_eq!(snapshot["skills"].as_array().map(Vec::len), Some(0));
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
/// script preservation, nested-YAML tolerance and default-off isolation.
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

    // The chat snapshot loads the real body only when enabled.
    state2.set_binding(
        "suite-1",
        "global:agents/banana-image-gen",
        INVOCATION_EXPLICIT,
    );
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
fn snapshot_includes_invocation_map_only_for_valid_suite() {
    let (_root, env) = env_with(None, vec![]);
    let state = SkillsState::default();
    let snapshot = assemble_snapshot(&env, &state, None);
    assert!(snapshot.get("invocationBySkill").is_some());
    assert_eq!(
        snapshot["invocationBySkill"]
            .as_object()
            .map(|map| map.len()),
        Some(0)
    );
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
fn remove_import_deletes_copies_and_cleans_bindings() {
    let base = temp_dir("import-remove");
    let origin = base.join("gone-skill");
    write_skill(&origin, "---\nname: gone-skill\ndescription: G.\n---\nB");

    let (root, _env) = env_with(None, vec![]);
    let mut state = SkillsState::default();
    let record =
        super::import::import_skill_directory(&mut state, &root, &origin, "copy").expect("import");
    state.set_binding("suite-1", &record.skill_id, INVOCATION_AUTO);
    state.set_binding("suite-2", "builtin/other", INVOCATION_EXPLICIT);

    super::import::remove_import(&mut state, &root, &record.skill_id).expect("remove");
    assert!(!root.join(IMPORT_DIRECTORY).join("gone-skill").exists());
    assert!(origin.join(SKILL_ENTRY_FILE).is_file());
    assert!(state.bindings.get("suite-1").is_none());
    assert_eq!(
        state.bindings.get("suite-2").map(Vec::len),
        Some(1),
        "unrelated bindings survive"
    );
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
