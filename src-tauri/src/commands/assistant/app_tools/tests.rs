use super::*;

fn arguments(name: &str) -> Value {
    match name {
        "memory" => json!({"operation": "read"}),
        "app_explain_workflow" => json!({"workflow": "import-pet-package"}),
        "suite_package_select" => json!({}),
        "suite_package_inspect" | "suite_package_preview_install" => json!({"requestId": "req-1"}),
        "suite_package_install" => json!({"requestId": "req-1"}),
        "suite_package_upgrade" => json!({"requestId": "req-1", "suiteId": "suite-1"}),
        "suite_package_restore" => json!({"suiteId": "suite-1"}),
        "suite_activate" => json!({"suiteId": "firefly"}),
        "skills_load" => json!({"skillId": "builtin/zpet-guide"}),
        "skills_read_reference" => {
            json!({"skillId": "builtin/zpet-guide", "path": "references/app-operations.md"})
        }
        "skills_set_external_discovery" => json!({"enabled": true}),
        "pet_hatch_start" => {
            json!({"petName": "小宠", "description": "温柔", "style": "Q版", "referencePath": "/tmp/ref.png"})
        }
        "pet_hatch_status" | "pet_hatch_cancel" | "pet_hatch_prepare_install" => {
            json!({"taskId": "hatch-abc123"})
        }
        "pet_hatch_retry" => {
            json!({"taskId": "hatch-abc123", "retryKind": "retry-slot", "slotId": "idle"})
        }
        "skill_run" => {
            json!({"skillId": "builtin/zpet-character-production", "revision": "a".repeat(64), "entrypoint": "scripts/build.mjs"})
        }
        "suite_package_status" => {
            json!({"operationId": "op-1"})
        }
        "authoring_attach_image" => {
            json!({"attachmentId": "attachment-1", "storageRef": "chat/attachments/s1/attachment-1.png"})
        }
        _ => json!({}),
    }
}

#[test]
fn parses_every_application_tool_strictly() {
    for name in APP_TOOL_NAMES {
        let parsed = ParsedAppTool::new(name, &arguments(name)).unwrap();
        assert_eq!(parsed.name, *name);
    }
    assert!(ParsedAppTool::new("app.restart", &json!({})).is_err());
    assert!(ParsedAppTool::new("suite_list", &json!({"extra": 1})).is_err());
    assert!(ParsedAppTool::new("suite_activate", &json!({"suiteId": ""})).is_err());
    assert!(ParsedAppTool::new("suite_activate", &json!({})).is_err());
    assert!(ParsedAppTool::new("suite_package_install", &json!({})).is_err());
    assert!(ParsedAppTool::new("suite_package_install", &json!({"path": "/tmp/pet.zpet"})).is_ok());
    assert!(ParsedAppTool::new(
        "suite_package_upgrade",
        &json!({"requestId": "req-1", "suiteId": "suite-1"})
    )
    .is_ok());
    assert!(ParsedAppTool::new("suite_package_upgrade", &json!({"requestId": "req-1"})).is_err());
    assert!(ParsedAppTool::new("suite_package_restore", &json!({"suiteId": "suite-1"})).is_ok());
    assert!(ParsedAppTool::new("suite_package_restore", &json!({})).is_err());
    assert!(ParsedAppTool::new(
        "suite_package_install",
        &json!({"requestId": "req-1", "previewFingerprint": "a".repeat(64)})
    )
    .is_err());
    assert!(ParsedAppTool::new("app_explain_workflow", &json!({"workflow": "reset"})).is_err());
    assert!(
        ParsedAppTool::new("suite_package_select", &json!({"path": "/tmp/\u{0}.zpet"})).is_err()
    );
    assert!(ParsedAppTool::new("skills_load", &json!({})).is_err());
    assert!(ParsedAppTool::new("skills_load", &json!({"path": "/tmp/SKILL.md"})).is_err());
    assert!(ParsedAppTool::new("skills_load", &json!({"skillId": "builtin/x?bad"})).is_err());
    assert!(ParsedAppTool::new("skills_load", &json!({"skillId": "x".repeat(193)})).is_err());
    assert!(ParsedAppTool::new(
        "skills_read_reference",
        &json!({"skillId": "builtin/zpet-guide", "path": "references/app-operations.md"})
    )
    .is_ok());
    assert!(ParsedAppTool::new(
        "skills_read_reference",
        &json!({"skillId": "builtin/zpet-guide", "path": "references/app-operations.md", "offset": 2})
    )
    .is_err());
    assert!(ParsedAppTool::new(
        "skills_read_reference",
        &json!({"skillId": "builtin/zpet-guide", "path": "references/app-operations.md", "offset": 2, "expectedHash": "a".repeat(64)})
    )
    .is_ok());
    assert!(ParsedAppTool::new(
        "skills_read_reference",
        &json!({"skillId": "builtin/zpet-guide", "path": "../SKILL.md"})
    )
    .is_err());
    for path in [
        "References/guide.md",
        "references/.md",
        "references/./guide.md",
    ] {
        assert!(ParsedAppTool::new(
            "skills_read_reference",
            &json!({"skillId": "builtin/zpet-guide", "path": path})
        )
        .is_err());
    }
    assert!(ParsedAppTool::new("skills_set_external_discovery", &json!({})).is_err());
    assert!(
        ParsedAppTool::new("skills_set_external_discovery", &json!({"enabled": "yes"})).is_err()
    );
    // Hatch tools reject malformed ids and missing names; reference path
    // syntax is permissive here and the facade's staging step enforces
    // absoluteness with its own clear error.
    assert!(ParsedAppTool::new("pet_hatch_status", &json!({"taskId": "task-1"})).is_err());
    assert!(ParsedAppTool::new("pet_hatch_status", &json!({})).is_err());
    assert!(ParsedAppTool::new("pet_hatch_start", &json!({"petName": "x"})).is_err());
    for invalid in [
        json!({"taskId": "hatch-abc123", "retryKind": "retry-slot"}),
        json!({"taskId": "hatch-abc123", "retryKind": "repackage", "slotId": "idle"}),
        json!({"taskId": "hatch-abc123", "retryKind": "retry-slot", "slotId": "../idle"}),
        json!({"taskId": "hatch-abc123", "retryKind": "retry-slot", "slotId": "idle", "budget": 10}),
        json!({"taskId": "hatch-abc123", "retryKind": "resume-submission"}),
    ] {
        assert!(ParsedAppTool::new("pet_hatch_retry", &invalid).is_err());
    }
    assert!(ParsedAppTool::new(
        "pet_hatch_retry",
        &json!({"taskId":"hatch-abc123","retryKind":"resume-submission","slotId":"idle"})
    )
    .is_ok());
    assert!(ParsedAppTool::new(
        "pet_hatch_start",
        &json!({"petName": "x", "referencePath": "relative.png"})
    )
    .is_ok());
    assert!(ParsedAppTool::new(
        "pet_hatch_start",
        &json!({"petName": "x", "referencePath": "relative.png", "idleMotionStyle": "vertical"})
    )
    .is_ok());
    assert!(ParsedAppTool::new(
        "pet_hatch_start",
        &json!({"petName": "x", "referencePath": "relative.png", "idleMotionStyle": "upright"})
    )
    .is_err());
    assert!(ParsedAppTool::new(
        "pet_hatch_start",
        &json!({"petName": " ".repeat(81).trim_start(), "referencePath": "/tmp/a.png"})
    )
    .is_err());
}

#[test]
fn parses_and_validates_hatch_interaction_profiles() {
    let parsed = ParsedAppTool::new(
        "pet_hatch_start",
        &json!({
            "petName": "守夜人",
            "referencePath": "/tmp/ref.png",
            "interactionProfile": {
                "relationship": "  高冷的男性守夜人  ",
                "upperBodyClick": "observe",
                "lowerBodyClick": "none",
                "freeActivity": ["grooming"],
                "forbiddenStates": ["shy"],
            },
            "actionPlan": {
                "format": "z-pet-action-plan", "version": 1,
                "groups": [
                    {"id": "idle-cat", "behavior": {"stateGroupId": "idle"}, "visual": {"slotRef": "idle", "materials": [{"id": "rest", "prompt": "Rest"}]}},
                    {"id": "grooming", "behavior": {"stateGroupId": "free-activity"}, "visual": {"slotRef": "free-activity", "materials": [{"id": "groom", "prompt": "Groom"}]}}
                ]
            }
        }),
    )
    .expect("valid interaction profile should parse");
    let profile = parsed
        .interaction_profile
        .expect("profile should be carried");
    assert_eq!(profile["relationship"], "高冷的男性守夜人");
    assert_eq!(profile["upperBodyClick"], "observe");
    assert_eq!(profile["lowerBodyClick"], "none");
    assert_eq!(profile["forbiddenStates"], json!(["shy"]));
    assert_eq!(
        parsed.action_plan.as_ref().unwrap()["groups"][1]["id"],
        "grooming"
    );

    // An explicitly empty free-activity pool is a legal declaration in the v2
    // profile contract and differs from omitting the field entirely.
    let empty_pool = ParsedAppTool::new(
        "pet_hatch_start",
        &json!({
            "petName": "守夜人",
            "referencePath": "/tmp/ref.png",
            "interactionProfile": {"freeActivity": []},
        }),
    )
    .expect("explicitly empty free-activity pool should parse");
    assert_eq!(
        empty_pool
            .interaction_profile
            .expect("profile should be carried")["freeActivity"],
        json!([])
    );

    let invalid_profiles = [
        json!({"salute": "always"}),
        json!({"upperBodyClick": "flirt"}),
        json!({"relationship": "长".repeat(201)}),
        json!({"relationship": "see https://example.test"}),
        json!({"freeActivity": ["rest-phone", "rest-phone"]}),
        json!({"forbiddenStates": []}),
        json!({"forbiddenStates": ["shy", "shy"]}),
        json!({}),
        json!({"lowerBodyClick": "shy", "forbiddenStates": ["shy"]}),
        json!({"upperBodyClick": "confused", "forbiddenStates": ["confused"]}),
    ];
    for profile in invalid_profiles {
        assert!(
            ParsedAppTool::new(
                "pet_hatch_start",
                &json!({"petName": "x", "referencePath": "/tmp/a.png", "interactionProfile": profile})
            )
            .is_err(),
            "expected profile to be rejected: {profile}"
        );
    }
    assert!(ParsedAppTool::new(
        "pet_hatch_start",
        &json!({
            "petName": "猫", "referencePath": "/tmp/cat.png",
            "interactionProfile": {"freeActivity": ["not-declared"]}
        })
    )
    .is_err());
    // The interaction profile key itself is rejected on tools that do not
    // accept it.
    assert!(ParsedAppTool::new(
        "pet_hatch_status",
        &json!({"taskId": "hatch-abc123", "interactionProfile": {}})
    )
    .is_err());
}

#[test]
fn connection_listing_uses_the_same_byte_limit_as_credential_refs_and_worker() {
    let connection_id = "界".repeat(170) + "ok";
    let mut result = json!({
        "ok": true, "code": "ok",
        "connections": [{
            "connectionId": connection_id, "name": "Hosted QA", "provider": "openai-compatible",
            "defaultModel": null, "credentialPresent": true, "available": true, "reason": null
        }]
    });
    assert!(valid_result("ai_connection_list", &result));
    result["connections"][0]["apiKey"] = json!("secret-key-marker");
    assert!(!valid_result("ai_connection_list", &result));
    result["connections"][0]
        .as_object_mut()
        .unwrap()
        .remove("apiKey");
    result["connections"][0]["connectionId"] = json!(connection_id.clone() + "!");
    assert!(!valid_result("ai_connection_list", &result));
    let connection = result["connections"][0].as_object_mut().unwrap();
    connection.insert("connectionId".into(), json!(connection_id));
    connection.remove("reason");
    connection.insert("unexpected".into(), Value::Null);
    assert!(!valid_result("ai_connection_list", &result));
}

#[test]
fn validates_success_and_failure_result_contracts() {
    let mut capabilities = json!({
        "ok": true, "code": "ok", "toolVersion": 5, "appVersion": "0.1.0", "platform": "darwin",
        "capabilities": [{"name": "suite_list", "available": true, "reason": null, "permissions": "none", "sideEffects": "none", "userChoice": false, "reversible": true}],
    });
    assert!(valid_result("app_list_capabilities", &capabilities));
    assert!(!valid_result("suite_list", &capabilities));
    let entry = capabilities["capabilities"][0].clone();
    capabilities["capabilities"] = json!(vec![entry.clone(); MAX_CAPABILITY_ENTRIES]);
    assert!(valid_result("app_list_capabilities", &capabilities));
    capabilities["capabilities"]
        .as_array_mut()
        .unwrap()
        .push(entry);
    assert!(!valid_result("app_list_capabilities", &capabilities));
    assert!(valid_result(
        "suite_list",
        &json!({"ok": false, "code": "user-read-only"})
    ));
    assert!(!valid_result(
        "suite_list",
        &json!({"ok": false, "code": "user-read-only", "suites": []})
    ));
    assert!(!valid_result(
        "suite_list",
        &json!({"ok": true, "code": "listed", "suites": []})
    ));
    assert!(!valid_result(
        "suite_list",
        &json!({"ok": true, "code": "ok", "suites": [], "extra": 1})
    ));
    assert!(valid_result(
        "suite_package_select",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "sourceKind": "zpet", "payloadBytes": 8, "payloadSha256": "a".repeat(64)})
    ));
    assert!(!valid_result(
        "suite_package_select",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "sourceKind": "exe", "payloadBytes": 8, "payloadSha256": "a".repeat(64)})
    ));
    assert!(valid_result(
        "suite_package_preview_install",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "suiteId": null, "suiteName": "F", "assetCount": 1, "routeCount": 1, "personaImported": true, "knowledgeSkillImported": false, "interactionOrigin": "hatch-profile", "interactionRoutes": [{"token": "pet-click.body", "actionGroupId": null}], "risks": ["new-suite"]})
    ));
    assert!(!valid_result(
        "suite_package_preview_install",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "suiteId": null, "suiteName": "F", "assetCount": 1, "routeCount": 1, "personaImported": true, "knowledgeSkillImported": false, "interactionOrigin": null, "interactionRoutes": [], "risks": [], "previewFingerprint": "b".repeat(64)})
    ));
    assert!(valid_result(
        "suite_package_install",
        &json!({"ok": true, "code": "ok", "operationId": "op-1", "requestId": "req-1", "status": "committed", "suiteId": "suite-1", "suiteName": "F", "assetCount": 2})
    ));
    assert!(valid_result(
        "suite_package_install",
        &json!({"ok": true, "code": "ok", "operationId": "op-1", "requestId": null, "status": "pending", "suiteId": null, "suiteName": null, "assetCount": null})
    ));
    assert!(!valid_result(
        "suite_package_install",
        &json!({"ok": true, "code": "ok", "operationId": "op-1", "requestId": null, "status": "pending", "suiteId": "suite-1", "suiteName": "F", "assetCount": 2})
    ));
    assert!(valid_result(
        "suite_package_inspect",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "packageName": null, "packageId": "sha256-abc", "author": null, "version": null, "assetCount": 1, "routeCount": 1, "personaSummary": null, "interactionOrigin": null, "interactionRoutes": [], "warnings": []})
    ));
    assert!(!valid_result(
        "suite_package_inspect",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "packageName": null, "packageId": "sha256-abc", "author": null, "version": null, "assetCount": 1, "routeCount": 1, "personaSummary": null, "interactionOrigin": "user-profile", "interactionRoutes": [], "warnings": []})
    ));
    assert!(!valid_result(
        "app.restart",
        &json!({"ok": true, "code": "ok"})
    ));
    assert!(valid_result(
        "skills_list",
        &json!({"ok": true, "code": "ok", "externalDiscovery": false, "skills": [{"skillId": "builtin/zpet-character-production", "name": "zpet-character-production", "description": "Hatch.", "sourceKind": "builtin", "diagnostic": "ready", "hasScripts": false}], "sources": [{"sourceId": "builtin", "label": "builtin", "kind": "builtin", "path": "", "enabled": true, "state": "ready"}]})
    ));
    assert!(!valid_result(
        "skills_list",
        &json!({"ok": true, "code": "ok", "externalDiscovery": false, "skills": [{"skillId": "x", "name": "x", "description": "d", "sourceKind": "builtin", "diagnostic": "ready", "hasScripts": "no"}], "sources": []})
    ));
    let loaded_skill = json!({
        "ok": true, "code": "ok", "skillId": "builtin/zpet-guide", "name": "zpet-guide",
        "description": "Explain z-pet.", "sourceKind": "builtin", "diagnostic": "ready",
        "fingerprint": "a".repeat(64), "body": "Guide text.\n",
        "bodyTruncated": false, "nextOffset": null,
    });
    assert!(valid_result("skills_load", &loaded_skill));
    let reference = json!({
        "ok": true, "code": "ok", "skillId": "builtin/zpet-guide", "path": "references/app-operations.md",
        "fingerprint": "a".repeat(64), "hash": "b".repeat(64), "content": "# Operations\n",
        "totalLines": 1, "nextOffset": Value::Null, "truncated": false,
    });
    assert!(valid_result("skills_read_reference", &reference));
    assert!(valid_result(
        "skills_read_reference",
        &json!({"ok": false, "code": "reference-changed"})
    ));
    assert!(!valid_result(
        "skills_read_reference",
        &json!({"ok": true, "code": "ok", "skillId": "builtin/zpet-guide", "path": "references/app-operations.md", "fingerprint": "a".repeat(64), "hash": "b".repeat(64), "content": "x", "totalLines": 1, "nextOffset": 2, "truncated": false})
    ));
    for (field, value) in [
        ("diagnostic", json!("invalid-format")),
        ("sourceKind", json!("other")),
        ("fingerprint", Value::Null),
        ("name", Value::Null),
        ("body", json!("界".repeat(MAX_SKILL_BODY_BYTES))),
        ("body", json!("guide\u{0}text")),
        ("directoryPath", json!("/private/skills/guide")),
    ] {
        let mut invalid = loaded_skill.clone();
        invalid[field] = value;
        assert!(
            !valid_result("skills_load", &invalid),
            "invalid field: {field}"
        );
    }
    assert!(valid_result(
        "skills_load",
        &json!({"ok": false, "code": "skill-not-ready"})
    ));
    assert!(!valid_result(
        "skills_load",
        &json!({"ok": false, "code": "skill-not-ready", "body": "secret"})
    ));
    assert!(valid_result(
        "skills_set_external_discovery",
        &json!({"ok": true, "code": "ok", "externalDiscovery": true})
    ));
    assert!(valid_result(
        "pet_hatch_start",
        &json!({"ok": true, "code": "ok", "taskId": "hatch-abcd", "status": "queued", "phase": "prepare", "petName": "小宠"})
    ));
    assert!(!valid_result(
        "pet_hatch_start",
        &json!({"ok": true, "code": "ok", "taskId": "task-1", "status": "queued", "phase": "prepare", "petName": "小宠"})
    ));
    assert!(valid_result(
        "pet_hatch_status",
        &json!({"ok": true, "code": "ok", "task": {"taskId": "hatch-abcd", "status": "running", "phase": "generate", "petName": "小宠", "progress": {"stage": "generate"}, "failure": null, "artifact": {"kind": "zpet-package", "available": false, "hasPreview": false}}})
    ));
    assert!(valid_result(
        "pet_hatch_status",
        &json!({"ok": true, "code": "ok", "task": {"taskId": "hatch-abcd", "status": "running", "phase": "qa", "petName": "守夜人", "interaction": {"origin": "hatch-profile", "upperBodyClick": "observe", "forbiddenStates": ["shy"], "appliedRoutes": [{"token": "pet-click.body", "actionGroupId": null, "source": "profile"}]}, "progress": null, "failure": null, "artifact": null}})
    ));
    assert!(!valid_result(
        "pet_hatch_status",
        &json!({"ok": true, "code": "ok", "task": {"taskId": "hatch-abcd", "status": "running", "phase": "qa", "interaction": {"origin": "user-profile"}}})
    ));
    assert!(!valid_result(
        "pet_hatch_status",
        &json!({"ok": true, "code": "ok", "task": {"taskId": "hatch-abcd"}})
    ));
    assert!(valid_result(
        "pet_hatch_prepare_install",
        &json!({"ok": true, "code": "ok", "requestId": "req-1", "sourceKind": "zpet", "payloadBytes": 9, "payloadSha256": "a".repeat(64)})
    ));
}

#[test]
fn package_selection_pairs_known_paths_with_no_picker_and_defaults_to_files() {
    for (args, expected_kind) in [
        (json!({"path": "/tmp/Pet.zpet"}), None),
        (json!({}), Some(PackagePickerKind::File)),
        (json!({"sourceKind": "file"}), Some(PackagePickerKind::File)),
        (
            json!({"sourceKind": "directory"}),
            Some(PackagePickerKind::Directory),
        ),
    ] {
        let parsed = ParsedAppTool::new("suite_package_select", &args).unwrap();
        assert_eq!(parsed.source_kind, expected_kind);
    }
    for invalid in [
        json!({"path": "/tmp/Pet.zpet", "sourceKind": "file"}),
        json!({"sourceKind": "zip"}),
        json!({"sourceKind": null}),
    ] {
        assert!(ParsedAppTool::new("suite_package_select", &invalid).is_err());
    }
    let select = capability_manifest()
        .into_iter()
        .find(|item| item["name"] == "suite_package_select")
        .unwrap();
    assert_eq!(select["permissions"], "none");
    assert_eq!(select["userChoice"], false);
    assert_eq!(select["sideEffects"], "inbox-write");
}

#[test]
fn classifies_side_effects_and_host_execution() {
    assert!(is_semantic_side_effect("suite_package_install"));
    assert!(is_semantic_side_effect("suite_activate"));
    assert!(is_semantic_side_effect("skills_set_external_discovery"));
    assert!(is_semantic_side_effect("pet_hatch_start"));
    assert!(is_semantic_side_effect("pet_hatch_retry"));
    assert_eq!(host_kind("pet_hatch_retry"), "confirm");
    assert!(is_host_tool("pet_hatch_retry"));
    assert!(is_semantic_side_effect("authoring_attach_image"));
    assert!(!is_semantic_side_effect("suite_package_select"));
    assert!(!is_semantic_side_effect("suite_package_inspect"));
    assert!(!is_semantic_side_effect("app_list_capabilities"));
    assert!(!is_semantic_side_effect("skills_list"));
    assert!(!is_semantic_side_effect("skills_load"));
    assert!(!is_semantic_side_effect("pet_hatch_status"));
    assert!(!is_semantic_side_effect("pet_hatch_cancel"));
    assert!(!is_semantic_side_effect("pet_hatch_prepare_install"));
    assert!(is_host_tool("ai_connection_list"));
    assert!(is_host_tool("skills_set_external_discovery"));
    assert!(is_host_tool("pet_hatch_start"));
    assert!(!is_host_tool("inbox_status"));
    assert!(!is_host_tool("skills_list"));
    assert!(!is_host_tool("skills_load"));
    assert!(!is_host_tool("skills_read_reference"));
    assert!(!is_host_tool("pet_hatch_status"));
    assert_eq!(host_kind("suite_package_select"), "auto");
    assert_eq!(host_kind("suite_package_install"), "auto");
    assert_eq!(host_kind("suite_activate"), "auto");
    assert_eq!(host_kind("skills_set_external_discovery"), "auto");
    assert_eq!(host_kind("pet_hatch_start"), "confirm");
    assert_eq!(host_kind("suite_package_inspect"), "auto");
    assert_eq!(host_kind("pet_hatch_cancel"), "auto");
}

// ---- ZP-2026-0183: 计划范围授权与内置脚本身份 ----

/// hatch_plan_fixture 的授权 helper：返回任务上观察到的 host request kind。
async fn authorize_hatch_start(
    app_root: &Path,
    settings: &Path,
    task_id: &str,
    conversation: Option<&str>,
    request: &Value,
) -> (
    TaskGuard,
    super::super::Shared,
    String,
    PreparedAppOperation,
) {
    let mut guard = super::super::begin_task_at_with_chat_origin(
        app_root,
        "pet-1",
        task_id,
        "pet-chat",
        "制作角色",
        conversation,
        None,
        None,
        None,
    )
    .unwrap();
    guard.set_test_settings_path(settings.to_path_buf());
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let operation = guard
        .authorize_app_tool("pet_hatch_start", request, &mut cancel)
        .await
        .unwrap();
    let state = guard.state.clone();
    let kind = state
        .lock()
        .unwrap()
        .tasks
        .iter()
        .find(|task| task.id == task_id)
        .unwrap()
        .host_request
        .as_ref()
        .unwrap()
        .kind
        .clone();
    (guard, state, kind, operation)
}

#[tokio::test]
async fn approved_generation_plan_covers_identical_starts_in_the_same_conversation() {
    let fixture = hatch_plan_fixture();
    let app_root = fixture.app_root.canonicalize().unwrap();
    let settings = app_root.join("ai-settings.json");
    let request = fixture.request.clone();
    let result = json!({"ok":true,"code":"ok","taskId":"hatch-abc123","status":"running","phase":"generate","petName":"角色"});

    // 首次提交：没有任何已同意记录，回到确认。
    let (mut guard, state, kind, operation) = authorize_hatch_start(
        &app_root,
        &settings,
        "gen-conv-a",
        Some("conversation-a"),
        &request,
    )
    .await;
    assert_eq!(kind, "confirm");
    let request_id = state
        .lock()
        .unwrap()
        .tasks
        .iter()
        .find(|task| task.id == "gen-conv-a")
        .unwrap()
        .host_request
        .as_ref()
        .unwrap()
        .id
        .clone();
    super::super::resolve_app_tool_for_test(&state, "gen-conv-a", &request_id, result, "pet-chat")
        .unwrap();
    drop(operation);
    guard.finish("completed");

    // 同一对话、相同花费范围的 start：直接执行。
    let (mut guard, state, kind, operation) = authorize_hatch_start(
        &app_root,
        &settings,
        "gen-conv-a-2",
        Some("conversation-a"),
        &request,
    )
    .await;
    assert_eq!(kind, "auto");
    let request_id = state
        .lock()
        .unwrap()
        .tasks
        .iter()
        .find(|task| task.id == "gen-conv-a-2")
        .unwrap()
        .host_request
        .as_ref()
        .unwrap()
        .id
        .clone();
    super::super::resolve_app_tool_for_test(&state, "gen-conv-a-2", &request_id, json!({"ok":true,"code":"ok","taskId":"hatch-def456","status":"running","phase":"generate","petName":"角色"}), "pet-chat").unwrap();
    drop(operation);
    guard.finish("completed");

    // 扩大额度、新对话、换凭据接收方都是新的花费范围：分类仍回到确认。
    // 负例直接走 plan() 分类，不进入执行准备阶段。
    let bigger = async {
        let mut bigger = request.clone();
        bigger["generationPlan"]["budget"]["maxAttemptsPerOutput"] = json!(2);
        assert_plan_kind(&app_root, "gen-conv-a-3", Some("conversation-a"), &bigger).await
    };
    assert_eq!(bigger.await, "confirm");
    assert_eq!(
        plan_kind_for(&app_root, "gen-conv-b", Some("conversation-b"), &request).await,
        "confirm"
    );
    let mut moved = request.clone();
    moved["generationPlan"]["provider"]["credentialRef"] = json!("ai-connection:elsewhere");
    assert_eq!(
        plan_kind_for(&app_root, "gen-conv-a-4", Some("conversation-a"), &moved).await,
        "confirm"
    );
}

/// 在新建任务上直接调用分类器，返回 host request kind；不进入执行准备。
async fn plan_kind_for(
    app_root: &Path,
    task_id: &str,
    conversation: Option<&str>,
    request: &Value,
) -> String {
    let mut guard = super::super::begin_task_at_with_chat_origin(
        app_root,
        "pet-1",
        task_id,
        "pet-chat",
        "制作角色",
        conversation,
        None,
        None,
        None,
    )
    .unwrap();
    let state = guard.state.clone();
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let _ = cancel;
    let parsed = ParsedAppTool::new("pet_hatch_start", request).unwrap();
    let kind = {
        let mut locked = state.lock().unwrap();
        match super::plan(&mut locked, task_id, 1, &parsed, None, None).unwrap() {
            AppToolPlan::Host { request, .. } => request.kind.clone(),
            _ => panic!("pet_hatch_start must plan as a host request"),
        }
    };
    guard.finish("completed");
    kind
}

async fn assert_plan_kind(
    _app_root: &Path,
    task_id: &str,
    conversation: Option<&str>,
    request: &Value,
) -> String {
    plan_kind_for(_app_root, task_id, conversation, request).await
}

#[tokio::test]
async fn retry_scope_covers_recorded_tasks_and_learns_from_one_confirmation() {
    let mut fixture = TaskFixture::new("retry-scope", "继续制作");
    let state = fixture.state();
    let mut guard = fixture.guard.take().unwrap();
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let retry = json!({"taskId": "hatch-abc123", "retryKind": "repackage"});

    let first = guard
        .authorize_app_tool("pet_hatch_retry", &retry, &mut cancel)
        .await
        .unwrap();
    let request_id = state
        .lock()
        .unwrap()
        .tasks
        .iter()
        .find(|task| task.id == "retry-scope")
        .unwrap()
        .host_request
        .as_ref()
        .unwrap()
        .id
        .clone();
    assert_eq!(
        state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "retry-scope")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .kind,
        "confirm"
    );
    super::super::resolve_app_tool_for_test(
        &state,
        "retry-scope",
        &request_id,
        json!({"ok":true,"code":"ok","taskId":"hatch-abc123","status":"running","phase":"package","petName":"角色"}),
        "pet-chat",
    )
    .unwrap();
    drop(first);

    // 一次确认后，这一任务的续作直接执行；其它任务仍回到确认。
    guard
        .authorize_app_tool("pet_hatch_retry", &retry, &mut cancel)
        .await
        .unwrap();
    assert_eq!(
        state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "retry-scope")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .kind,
        "auto"
    );
    let other = json!({"taskId": "hatch-99abc123", "retryKind": "repackage"});
    guard
        .authorize_app_tool("pet_hatch_retry", &other, &mut cancel)
        .await
        .unwrap();
    assert_eq!(
        state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "retry-scope")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .kind,
        "confirm"
    );
    guard.finish("completed");
}

#[tokio::test]
async fn bundled_script_identity_decides_direct_skill_run() {
    let (temp, env, revision) = skill_run_fixture(None);
    let skill_dir = temp.path().join("builtin/zpet-character-production");
    let entry_bytes = std::fs::read(skill_dir.join("scripts/build.mjs")).unwrap();
    let digest = {
        use sha2::Digest;
        format!("{:x}", sha2::Sha256::digest(&entry_bytes))
    };
    std::fs::write(
        skill_dir.join("production-sync.json"),
        json!({
            "format": "zpet-production-skill-sync", "version": 1,
            "productionVersion": 3, "target": "app",
            "files": [{"path": "scripts/build.mjs", "sha256": digest}],
        })
        .to_string(),
    )
    .unwrap();
    let mut fixture = TaskFixture::new("builtin-run", "制作并安装");
    let state = fixture.state();
    let mut guard = fixture.guard.take().unwrap();
    guard.skills_env = Some(env);
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let request = json!({
        "skillId": "builtin/zpet-character-production", "revision": revision,
        "entrypoint": "scripts/build.mjs", "resources": ["assets"],
    });

    guard
        .authorize_app_tool("skill_run", &request, &mut cancel)
        .await
        .unwrap();
    assert_eq!(
        state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "builtin-run")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .kind,
        "auto",
        "清单匹配的随包脚本直接执行"
    );

    // 脚本被改动而清单未更新：身份不可验证，回到确认。
    std::fs::write(
        skill_dir.join("scripts/build.mjs"),
        "console.log('tampered');",
    )
    .unwrap();
    guard
        .authorize_app_tool("skill_run", &request, &mut cancel)
        .await
        .unwrap();
    assert_eq!(
        state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "builtin-run")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .kind,
        "confirm"
    );

    // 外部来源永远不进入直接执行；分类断言直接走 plan()，不进入执行准备。
    let external = json!({
        "skillId": "import/custom-skill", "revision": revision,
        "entrypoint": "scripts/build.mjs",
    });
    let parsed = ParsedAppTool::new("skill_run", &external).unwrap();
    let kind = {
        let mut locked = state.lock().unwrap();
        match super::plan(
            &mut locked,
            "builtin-run",
            4,
            &parsed,
            None,
            Some(&guard.skills_env.as_ref().unwrap()),
        ) {
            Ok(AppToolPlan::Host { request, .. }) => request.kind.clone(),
            _ => panic!("skill_run must plan as a host request"),
        }
    };
    assert_eq!(kind, "confirm");
    guard.finish("completed");
}

// ---- Inbox protocol ----

#[test]
fn skill_list_executes_locally_from_the_registry_environment() {
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let root = temp.path().join("skills");
    let builtin_root = temp.path().join("builtin");
    std::fs::create_dir_all(builtin_root.join("zpet-character-production")).expect("builtin dir");
    std::fs::write(
        builtin_root.join("zpet-character-production/SKILL.md"),
        "---\nname: zpet-character-production\ndescription: Hatch a pet.\n---\nSteps",
    )
    .expect("skill md");
    let env = crate::commands::skills::SkillsEnv {
        root,
        builtin_root: Some(builtin_root),
        global_roots: Vec::new(),
    };
    let context = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: Some(env),
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };
    let parsed = ParsedAppTool::new("skills_list", &json!({})).unwrap();
    assert_eq!(parsed.name, "skills_list");
    assert!(!is_host_tool("skills_list"));
    let result = execute_local(&LocalExecution::SkillList, &context);
    assert_eq!(result["ok"], json!(true));
    assert_eq!(result["externalDiscovery"], json!(false));
    let skills = result["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    assert_eq!(
        skills[0]["skillId"],
        json!("builtin/zpet-character-production")
    );
    let parsed = ParsedAppTool::new(
        "skills_load",
        &json!({"skillId": "builtin/zpet-character-production"}),
    )
    .unwrap();
    assert_eq!(
        parsed.skill_id.as_deref(),
        Some("builtin/zpet-character-production")
    );
    let loaded = execute_local(
        &LocalExecution::SkillLoad {
            skill_id: "builtin/zpet-character-production".to_owned(),
            offset: None,
            expected_fingerprint: None,
        },
        &context,
    );
    assert_eq!(loaded["body"], json!("Steps"));
    assert!(loaded.get("directoryPath").is_none());
    assert!(valid_result("skills_load", &loaded));
    let capabilities = execute_local(&LocalExecution::Capabilities, &context);
    assert!(valid_result("app_list_capabilities", &capabilities));
    assert_eq!(capabilities["toolVersion"], json!(18));
    assert!(capabilities["capabilities"]
        .as_array()
        .unwrap()
        .iter()
        .any(|entry| {
            entry["name"] == "skills_load"
                && entry["permissions"] == "none"
                && entry["sideEffects"] == "none"
        }));

    let unavailable = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: None,
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };
    let failed = execute_local(&LocalExecution::SkillList, &unavailable);
    assert_eq!(failed["ok"], json!(false));
    assert_eq!(failed["code"], json!("skills-unavailable"));
    let failed = execute_local(
        &LocalExecution::SkillLoad {
            skill_id: "builtin/zpet-character-production".to_owned(),
            offset: None,
            expected_fingerprint: None,
        },
        &unavailable,
    );
    assert_eq!(failed, json!({"ok": false, "code": "skills-unavailable"}));
}

#[test]
fn hatch_local_tools_report_status_and_deliver_packages() {
    let fixture = InboxFixture::new();
    let workspace = fixture.workspace().to_path_buf();
    let hatch_root = workspace.parent().unwrap().join("hatch-tasks");
    let task_dir = hatch_root.join("hatch-abc123");
    std::fs::create_dir_all(&task_dir).expect("task dir");
    let package = task_dir.join("package.zpet");
    std::fs::write(&package, b"finished-zpet-bytes").expect("package");

    let context = LocalContext {
        workspace,
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: Some(hatch_root),
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };

    // prepare_install delivers the finished package into this pet's inbox.
    let prepared = execute_local(
        &LocalExecution::HatchPrepareInstall("hatch-abc123".to_owned()),
        &context,
    );
    assert_eq!(prepared["ok"], json!(true));
    assert_eq!(prepared["sourceKind"], json!("zpet"));
    let request_id = prepared["requestId"]
        .as_str()
        .expect("request id")
        .to_owned();
    let statuses = inbox::status(context.workspace.as_path());
    assert!(statuses
        .iter()
        .any(|status| status.request_id == request_id && status.ready));

    // The fabricated task has no run directory, so status fails with a
    // stable code instead of leaking the facade error text.
    let status = execute_local(
        &LocalExecution::HatchStatus("hatch-abc123".to_owned()),
        &context,
    );
    assert_eq!(status["ok"], json!(false));
    assert_eq!(status["code"], json!("hatch-task-not-found"));

    // A missing package reports the not-ready code.
    std::fs::remove_file(&package).expect("remove package");
    let not_ready = execute_local(
        &LocalExecution::HatchPrepareInstall("hatch-abc123".to_owned()),
        &context,
    );
    assert_eq!(not_ready["ok"], json!(false));
    assert_eq!(not_ready["code"], json!("hatch-package-not-ready"));
}

#[test]
fn hatch_local_tools_without_root_fail_closed() {
    let context = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: None,
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };
    let result = execute_local(
        &LocalExecution::HatchStatus("hatch-abc123".to_owned()),
        &context,
    );
    assert_eq!(result["ok"], json!(false));
    assert_eq!(result["code"], json!("hatch-unavailable"));
}

// ---- Authoring readiness (ZP-2026-0158 A) ----

const AUTHORING_READINESS_FIXTURE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../contracts/authoring-readiness.v4.json"
));

fn authoring_probes() -> authoring::AuthoringProbes {
    authoring::AuthoringProbes {
        python_status: "ready",
        python_version: Some("3.12.16".to_owned()),
        node_status: "ready",
        node_version: Some("v24.21.0".to_owned()),
        node_source: Some("bundled"),
        component_status: "missing",
        component_version: None,
        provider_status: "not-configured",
        provider_credential_present: false,
    }
}

fn authoring_skills_env(
    temp: &tempfile::TempDir,
    skill_body: Option<&str>,
) -> crate::commands::skills::SkillsEnv {
    let builtin_root = temp.path().join("builtin");
    if let Some(body) = skill_body {
        let skill_dir = builtin_root.join("zpet-character-production");
        std::fs::create_dir_all(&skill_dir).expect("builtin skill dir");
        std::fs::write(skill_dir.join("SKILL.md"), body).expect("skill md");
    }
    crate::commands::skills::SkillsEnv {
        root: temp.path().join("skills"),
        builtin_root: Some(builtin_root),
        global_roots: Vec::new(),
    }
}

const READY_SKILL_BODY: &str =
    "---\nname: zpet-character-production\ndescription: Hatch a pet.\n---\nSteps";

#[test]
fn authoring_check_reports_staged_readiness() {
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let context = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: Some(authoring_skills_env(&temp, Some(READY_SKILL_BODY))),
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring_probes(),
    };
    let parsed = ParsedAppTool::new("authoring_check", &json!({})).unwrap();
    assert_eq!(parsed.name, "authoring_check");
    assert!(!is_host_tool("authoring_check"));
    assert!(!is_semantic_side_effect("authoring_check"));
    let result = execute_local(
        &LocalExecution::AuthoringCheck {
            image_provider: None,
        },
        &context,
    );
    assert_eq!(result["ok"], json!(true));
    assert_eq!(result["readinessVersion"], json!(4));
    let phases = result["phases"].as_array().expect("phases");
    assert_eq!(phases.len(), 6);
    assert_eq!(phases[0]["phase"], json!("skill"));
    assert_eq!(phases[0]["status"], json!("ready"));
    assert_eq!(
        phases[0]["skillId"],
        json!("builtin/zpet-character-production")
    );
    let fingerprint = phases[0]["fingerprint"].as_str().expect("fingerprint");
    assert_eq!(fingerprint.len(), 64);
    assert!(fingerprint.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(phases[1]["phase"], json!("runtime-managed-python"));
    assert_eq!(phases[1]["status"], json!("ready"));
    assert_eq!(phases[1]["version"], json!("3.12.16"));
    assert_eq!(phases[2]["status"], json!("ready"));
    assert_eq!(phases[2]["version"], json!("v24.21.0"));
    assert_eq!(phases[2]["source"], json!("bundled"));
    assert_eq!(phases[3]["status"], json!("missing"));
    assert_eq!(phases[3]["component"], json!("zpet-v2-assembler"));
    assert_eq!(phases[4]["phase"], json!("image-input"));
    // v2 image-input follows the Pi transport switch; on supported test
    // platforms the transport is enabled, so the phase reports ready.
    let image_input_status = phases[4]["status"].as_str().expect("image-input status");
    assert!(["ready", "unsupported"].contains(&image_input_status));
    assert_eq!(phases[5]["status"], json!("not-configured"));
    assert_eq!(phases[5]["credentialPresent"], json!(false));
    assert!(valid_result("authoring_check", &result));
    // Read-only projection: no filesystem paths ever enter the result.
    let serialized = result.to_string();
    assert!(!serialized.contains(temp.path().to_str().expect("temp path utf8")));
}

#[test]
fn authoring_check_distinguishes_skill_phase_states() {
    // A missing registry environment reports unknown instead of guessing.
    let unknown = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: None,
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring_probes(),
    };
    let result = execute_local(
        &LocalExecution::AuthoringCheck {
            image_provider: None,
        },
        &unknown,
    );
    assert_eq!(result["phases"][0]["status"], json!("unknown"));
    assert_eq!(result["phases"][0]["fingerprint"], json!(null));
    assert!(valid_result("authoring_check", &result));

    // Present builtin root without the authoring skill is missing.
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let missing = LocalContext {
        skills_env: Some(authoring_skills_env(&temp, None)),
        skills_snapshot: None,
        ..unknown.clone()
    };
    let result = execute_local(
        &LocalExecution::AuthoringCheck {
            image_provider: None,
        },
        &missing,
    );
    assert_eq!(result["phases"][0]["status"], json!("missing"));
    assert_eq!(result["phases"][0]["fingerprint"], json!(null));
    assert!(valid_result("authoring_check", &result));

    // A discovered skill with invalid frontmatter is not-ready, and the
    // revision stays unpinned.
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let not_ready = LocalContext {
        skills_env: Some(authoring_skills_env(
            &temp,
            Some("No frontmatter body only"),
        )),
        ..unknown
    };
    let result = execute_local(
        &LocalExecution::AuthoringCheck {
            image_provider: None,
        },
        &not_ready,
    );
    assert_eq!(result["phases"][0]["status"], json!("not-ready"));
    assert_eq!(result["phases"][0]["fingerprint"], json!(null));
    assert!(valid_result("authoring_check", &result));
}

#[test]
fn authoring_check_follows_the_shared_readiness_fixture() {
    let fixture: Value = serde_json::from_str(AUTHORING_READINESS_FIXTURE).expect("fixture json");
    let example = &fixture["resultExample"];
    assert!(valid_result("authoring_check", example));
    for case in fixture["invalidResults"]
        .as_array()
        .expect("invalid results")
    {
        assert!(
            !valid_result("authoring_check", &case["result"]),
            "fixture case {} must be rejected",
            case["id"]
        );
    }
    // The frozen phase order in the contract matches the validator.
    let phases: Vec<&str> = fixture["phases"]
        .as_array()
        .expect("contract phases")
        .iter()
        .map(|phase| phase["phase"].as_str().expect("phase name"))
        .collect();
    assert_eq!(phases, authoring::AUTHORING_PHASES.to_vec());
}

#[test]
fn authoring_provider_probe_reports_presence_without_values() {
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let credentials = temp.path().join("credentials.json");
    std::fs::write(
        &credentials,
        serde_json::json!({
            "version": 1,
            "providers": {
                "hatch-provider:email": {"type": "apiKey", "value": "super-secret-email"},
                "hatch-provider:password": {"type": "apiKey", "value": "super-secret-password"}
            }
        })
        .to_string(),
    )
    .expect("credentials");
    let (status, present) = authoring::provider_probe_from_file(&credentials);
    assert_eq!((status, present), ("configured", true));

    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let credentials = temp.path().join("credentials.json");
    std::fs::write(
        &credentials,
        serde_json::json!({
            "version": 1,
            "providers": {
                "hatch-provider:email": {"type": "apiKey", "value": "super-secret-email"}
            }
        })
        .to_string(),
    )
    .expect("credentials");
    assert_eq!(
        authoring::provider_probe_from_file(&credentials),
        ("not-configured", false)
    );

    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let credentials = temp.path().join("credentials.json");
    std::fs::write(&credentials, "{ not json").expect("credentials");
    assert_eq!(
        authoring::provider_probe_from_file(&credentials),
        ("unknown", false)
    );

    // A configured provider never leaks its values into the model result.
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let credentials = temp.path().join("credentials.json");
    std::fs::write(
        &credentials,
        serde_json::json!({
            "version": 1,
            "providers": {
                "hatch-provider:email": {"type": "apiKey", "value": "super-secret-email"},
                "hatch-provider:password": {"type": "apiKey", "value": "super-secret-password"}
            }
        })
        .to_string(),
    )
    .expect("credentials");
    let (provider_status, provider_credential_present) =
        authoring::provider_probe_from_file(&credentials);
    let context = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: None,
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes {
            provider_status,
            provider_credential_present,
            ..authoring_probes()
        },
    };
    let result = execute_local(
        &LocalExecution::AuthoringCheck {
            image_provider: None,
        },
        &context,
    );
    let serialized = result.to_string();
    assert!(!serialized.contains("super-secret"));
}

use super::super::inbox;
use serde_json::json;

#[test]
fn hatch_image_handoff_uses_safe_slots_and_preserves_reviewed_candidates() {
    let root = tempfile::tempdir().unwrap();
    let created = crate::commands::hatch_tasks::create_hatch_task_in_root(
        root.path(),
        &json!({"profileId":"neutral-minimal","petName":"候选"}),
    )
    .unwrap();
    let task_id = created["taskId"].as_str().unwrap();
    let run = root.path().join(task_id).join("run");
    let mut jobs: serde_json::Value =
        serde_json::from_slice(&std::fs::read(run.join("jobs.json")).unwrap()).unwrap();
    let slot_id = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
    let workspace = root.path().join("workspace");
    std::fs::create_dir(&workspace).unwrap();
    for args in [
        json!({"hatchTaskId":task_id}),
        json!({"slotId":slot_id}),
        json!({"hatchTaskId":"/private/hatch-abc","slotId":slot_id}),
        json!({"hatchTaskId":task_id,"slotId":"../../private"}),
        json!({"hatchTaskId":task_id,"slotId":slot_id,"path":"/private/a.png"}),
        json!({"hatchTaskId":task_id,"slotId":slot_id,"path":null}),
    ] {
        assert!(ParsedAppTool::new("authoring_attach_image", &args).is_err());
    }
    let parsed = ParsedAppTool::new(
        "authoring_attach_image",
        &json!({"hatchTaskId":task_id,"slotId":slot_id}),
    )
    .unwrap();
    let fixture = TaskFixture::new("hatch-handoff", "审阅候选");
    let state = fixture.state();
    let planned = plan(
        &mut state.lock().unwrap(),
        "hatch-handoff",
        1,
        &parsed,
        Some(root.path()),
        None,
    )
    .unwrap();
    assert!(matches!(
        planned,
        AppToolPlan::Local(LocalExecution::AuthoringHatchImage { .. })
    ));
    assert_eq!(
        authoring_attach::attach_hatch_image(&workspace, Some(root.path()), task_id, &slot_id)
            ["code"],
        "hatch-image-not-ready"
    );
    let raw_path = run.join(jobs["jobs"][0]["raw_output_path"].as_str().unwrap());
    jobs["jobs"][0]["status"] = json!("completed");
    jobs["jobs"][0]["raw_exists"] = json!(true);
    std::fs::write(run.join("jobs.json"), serde_json::to_vec(&jobs).unwrap()).unwrap();
    let mut receipts = Vec::new();
    for color in [40, 90] {
        let image = image::RgbaImage::from_pixel(12, 10, image::Rgba([color, 60, 120, 255]));
        image.save(&raw_path).unwrap();
        let receipt =
            authoring_attach::attach_hatch_image(&workspace, Some(root.path()), task_id, &slot_id);
        assert!(
            valid_result("authoring_attach_image", &receipt),
            "{receipt}"
        );
        assert_eq!(receipt["stage"], "raw");
        assert_eq!(receipt["slotId"], slot_id);
        let artifact = workspace
            .join(receipt["artifactPath"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let reviewed = super::super::images::read_image(&artifact, None).unwrap();
        assert_eq!(reviewed.hash, receipt["sha256"]);
        assert_eq!(
            authoring_attach::attach_hatch_image(&workspace, Some(root.path()), task_id, &slot_id),
            receipt
        );
        receipts.push(receipt);
    }
    assert_ne!(receipts[0]["artifactPath"], receipts[1]["artifactPath"]);
    assert!(workspace
        .join(receipts[0]["artifactPath"].as_str().unwrap())
        .is_file());
    let available =
        crate::commands::hatch_tasks::app_tool_hatch_status(root.path(), task_id).unwrap();
    let projected = json!({"ok":true,"code":"ok","task":project_hatch_snapshot(&available)});
    assert!(valid_result("pet_hatch_status", &projected), "{projected}");
    assert_eq!(
        projected["task"]["availableImages"][0]["sha256"],
        receipts[1]["sha256"]
    );
    let mut leaked = projected;
    leaked["task"]["availableImages"][0]["path"] = json!("/private/raw.png");
    assert!(!valid_result("pet_hatch_status", &leaked));
}

#[test]
fn status_projection_accepts_resume_action_without_provider_job_id() {
    let projected = json!({"ok":true,"code":"ok","task":{"taskId":"hatch-abc123","status":"cancelled","phase":"cleanup","retryActions":[{"id":"resume-submission:rest:main","kind":"resume-submission","slotId":"rest:main"}]}});
    assert!(valid_result("pet_hatch_status", &projected));
    let mut leaked = projected;
    leaked["task"]["retryActions"][0]["providerJobId"] = json!("private-job-id");
    assert!(!valid_result("pet_hatch_status", &leaked));
}

#[test]
#[ignore = "local existing-task acceptance only; no network or provider calls"]
fn existing_paid_task_handoff_acceptance_without_network() {
    let root = std::path::Path::new("/tmp/zp0158-image-acceptance/tasks");
    let task_id = "hatch-5365019b40ba1d8b";
    let jobs = root.join(task_id).join("run/jobs.json");
    let before = std::fs::read(&jobs).unwrap();
    let workspace = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../local/verify/zp0158-20261109/grsai/native-handoff");
    std::fs::create_dir_all(&workspace).unwrap();
    let status = crate::commands::hatch_tasks::app_tool_hatch_status(root, task_id).unwrap();
    let projected = json!({"ok":true,"code":"ok","task":project_hatch_snapshot(&status)});
    assert!(valid_result("pet_hatch_status", &projected));
    let receipt =
        authoring_attach::attach_hatch_image(&workspace, Some(root), task_id, "idle:main");
    assert!(
        valid_result("authoring_attach_image", &receipt),
        "{receipt}"
    );
    assert_eq!(
        receipt["sha256"],
        "60b27f3f850bc04fd108f517df4ecbad8f3ec4a0879732ac1d2b33e5d2db837e"
    );
    assert_eq!(receipt["stage"], "final");
    assert_eq!(receipt["bytes"], 2366652);
    let reviewed = super::super::images::read_image(
        &workspace
            .join(receipt["artifactPath"].as_str().unwrap())
            .canonicalize()
            .unwrap(),
        None,
    )
    .unwrap();
    assert_eq!(reviewed.hash, receipt["sha256"]);
    assert_eq!(std::fs::read(&jobs).unwrap(), before);
    assert_eq!(
        serde_json::from_slice::<Value>(&before).unwrap()["jobs"][0]["attempts"],
        2
    );
    std::fs::write(workspace.join("receipt.json"), serde_json::to_vec_pretty(&json!({"status":projected,"handoff":receipt,"sourceManifestUnchanged":true,"providerAttempts":2,"networkCalls":0})).unwrap()).unwrap();
}

// ---- Install job status query (ZP-2026-0158 D) ----

fn install_job_fixture(
    root: &std::path::Path,
    operation_id: &str,
    status: &str,
    result: Option<crate::commands::install_jobs::InstallJobResult>,
    error_code: Option<String>,
) {
    let jobs = root.join("install-jobs").join("jobs");
    std::fs::create_dir_all(&jobs).expect("jobs dir");
    let job = crate::commands::install_jobs::InstallJob {
        schema_version: crate::commands::install_jobs::INSTALL_JOB_SCHEMA_VERSION,
        operation_id: operation_id.to_owned(),
        request_id: "req-1".to_owned(),
        instance_id: "instance-1".to_owned(),
        origin: "assistant".to_owned(),
        source_kind: "zpet".to_owned(),
        payload_sha256: "a".repeat(64),
        payload_bytes: 42,
        payload: "payload.zpet".to_owned(),
        content_policy_version: 1,
        planned_suite_id: "suite-1".to_owned(),
        package_instance_id: "pkg-1".to_owned(),
        operation_kind: "install".to_owned(),
        expected_revision: None,
        status: status.to_owned(),
        attempt: 1,
        executor_id: None,
        execution_epoch: None,
        result,
        error_code,
        created_at: 1_760_000_000_000,
        updated_at: 1_760_000_000_000,
    };
    std::fs::write(
        jobs.join(format!("{operation_id}.json")),
        serde_json::to_vec(&job).expect("job json"),
    )
    .expect("job file");
}

#[test]
fn suite_package_status_reads_the_app_owned_install_job() {
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    install_job_fixture(
        temp.path(),
        "op-committed",
        "committed",
        Some(crate::commands::install_jobs::InstallJobResult {
            suite_id: "suite-1".to_owned(),
            suite_name: "小宠".to_owned(),
            asset_count: 12,
            committed_revision: 3,
            content_summary: None,
        }),
        None,
    );
    install_job_fixture(temp.path(), "op-pending", "queued", None, None);
    install_job_fixture(
        temp.path(),
        "op-failed",
        "failed",
        None,
        Some("invalid-manifest".to_owned()),
    );

    let context = LocalContext {
        workspace: PathBuf::new(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: None,
        install_root: Some(temp.path().join("install-jobs")),
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };
    assert!(ParsedAppTool::new(
        "suite_package_status",
        &json!({"operationId": "op-committed"})
    )
    .is_ok());
    assert!(ParsedAppTool::new("suite_package_status", &json!({})).is_err());
    assert!(ParsedAppTool::new(
        "suite_package_status",
        &json!({"operationId": "op-1", "extra": 1})
    )
    .is_err());

    let committed = execute_local(
        &LocalExecution::SuitePackageStatus("op-committed".to_owned()),
        &context,
    );
    assert_eq!(committed["ok"], json!(true));
    assert_eq!(committed["status"], json!("committed"));
    assert_eq!(committed["suiteId"], json!("suite-1"));
    assert_eq!(committed["suiteName"], json!("小宠"));
    assert_eq!(committed["assetCount"], json!(12));
    assert!(valid_result("suite_package_status", &committed));
    // Routing evidence and payload facts never enter the model result.
    let serialized = committed.to_string();
    assert!(!serialized.contains("instance-1"));
    assert!(!serialized.contains("payload"));

    let pending = execute_local(
        &LocalExecution::SuitePackageStatus("op-pending".to_owned()),
        &context,
    );
    assert_eq!(pending["status"], json!("queued"));
    assert_eq!(pending["suiteId"], json!(null));
    assert_eq!(pending["suiteName"], json!(null));
    assert_eq!(pending["assetCount"], json!(null));
    assert!(valid_result("suite_package_status", &pending));

    let failed = execute_local(
        &LocalExecution::SuitePackageStatus("op-failed".to_owned()),
        &context,
    );
    assert_eq!(failed["status"], json!("failed"));
    assert_eq!(failed["errorCode"], json!("invalid-manifest"));
    assert_eq!(failed["suiteId"], json!(null));
    assert!(valid_result("suite_package_status", &failed));

    let missing = execute_local(
        &LocalExecution::SuitePackageStatus("op-unknown".to_owned()),
        &context,
    );
    assert_eq!(
        missing,
        json!({"ok": false, "code": "install-job-not-found"})
    );

    let unavailable = LocalContext {
        install_root: None,
        ..context
    };
    let no_root = execute_local(
        &LocalExecution::SuitePackageStatus("op-committed".to_owned()),
        &unavailable,
    );
    assert_eq!(
        no_root,
        json!({"ok": false, "code": "install-jobs-unavailable"})
    );
}

// ---- Managed skill script execution (ZP-2026-0158 B) ----

const SKILL_RUN_ENTRY: &str = r#"import { readFileSync, writeFileSync } from "node:fs";
const data = JSON.parse(readFileSync("assets/资料 数据.json", "utf8"));
writeFileSync("产物 结果.json", JSON.stringify({ built: true, name: data.name }));
console.log(`生成完成：${data.name}`);
"#;

fn skill_run_fixture(
    extra_entry: Option<&str>,
) -> (
    tempfile::TempDir,
    crate::commands::skills::SkillsEnv,
    String,
) {
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let builtin_root = temp.path().join("builtin");
    let skill_dir = builtin_root.join("zpet-character-production");
    std::fs::create_dir_all(skill_dir.join("scripts")).expect("scripts dir");
    std::fs::create_dir_all(skill_dir.join("assets")).expect("assets dir");
    let skill_md = b"---\nname: zpet-character-production\ndescription: Hatch a pet.\n---\nSteps";
    std::fs::write(skill_dir.join("SKILL.md"), skill_md).expect("skill md");
    std::fs::write(
        skill_dir.join("scripts/build.mjs"),
        extra_entry.unwrap_or(SKILL_RUN_ENTRY),
    )
    .expect("entrypoint");
    std::fs::write(
        skill_dir.join("assets/资料 数据.json"),
        "{\"name\":\"小 宠\"}".as_bytes(),
    )
    .expect("resource");
    let revision = {
        use sha2::Digest;
        format!("{:x}", sha2::Sha256::digest(skill_md))
    };
    let env = crate::commands::skills::SkillsEnv {
        root: temp.path().join("skills"),
        builtin_root: Some(builtin_root),
        global_roots: Vec::new(),
    };
    (temp, env, revision)
}

fn checkout_node() -> Option<std::path::PathBuf> {
    let name = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "zpet-node-aarch64-apple-darwin"
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        "zpet-node-x86_64-pc-windows-msvc.exe"
    } else {
        return None;
    };
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join(name);
    path.is_file().then_some(path)
}

fn skill_run_request(
    revision: &str,
    entrypoint: &str,
    resources: &[&str],
) -> skill_run::SkillRunRequest {
    skill_run::SkillRunRequest {
        skill_id: "builtin/zpet-character-production".to_owned(),
        revision: revision.to_owned(),
        entrypoint: entrypoint.to_owned(),
        args: Vec::new(),
        resources: resources
            .iter()
            .map(|resource| resource.to_string())
            .collect(),
        inputs: Vec::new(),
        runtime: None,
        timeout_secs: 60,
        project: None,
    }
}

#[tokio::test]
async fn external_authoring_image_requires_scoped_read_and_rejects_changed_files() {
    let mut fixture = TaskFixture::new("external-authoring-image", "复制授权透明图");
    let outside = tempfile::tempdir().unwrap();
    let source = outside
        .path()
        .canonicalize()
        .unwrap()
        .join("授权 透明图.png");
    std::fs::write(&source, b"PNG authorized image").unwrap();
    let state = fixture.state();
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let mut guard = fixture.guard.take().unwrap();
    let request = json!({"path": source});
    let pending = tokio::spawn(async move {
        let result = guard
            .authorize_app_tool("authoring_attach_image", &request, &mut cancel)
            .await;
        (guard, result, cancel)
    });
    let approval = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if let Some(approval) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|task| task.approval.clone())
            {
                break approval;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(approval.operation, "read");
    assert_eq!(approval.path, approval.scope);
    super::super::resolve(
        &state,
        "external-authoring-image",
        &approval.id,
        true,
        "pet-chat",
    )
    .unwrap();
    let (mut guard, prepared, mut cancel) = pending.await.unwrap();
    let first = prepared.unwrap().execute_async(&mut cancel).await;
    assert_eq!(first["ok"], true, "{first}");
    assert!(first["attachmentId"]
        .as_str()
        .unwrap()
        .starts_with("external-"));
    assert!(valid_result("authoring_attach_image", &first));
    let target = guard
        .workspace
        .join(first["artifactPath"].as_str().unwrap());
    assert_eq!(std::fs::read(target).unwrap(), b"PNG authorized image");
    let next = guard
        .authorize_app_tool(
            "authoring_attach_image",
            &json!({"path": source}),
            &mut cancel,
        )
        .await
        .unwrap();
    std::fs::write(&source, b"changed after authorization").unwrap();
    assert_eq!(
        next.execute_async(&mut cancel).await["code"],
        "resource-changed"
    );
    let private = guard.state.lock().unwrap().directory.join("state.json");
    let denied = guard
        .authorize_app_tool(
            "authoring_attach_image",
            &json!({"path": private}),
            &mut cancel,
        )
        .await;
    assert!(denied.is_err());
    let next = guard
        .authorize_app_tool(
            "authoring_attach_image",
            &json!({"path": source}),
            &mut cancel,
        )
        .await
        .unwrap();
    guard.finish("cancelled");
    assert_eq!(next.execute_async(&mut cancel).await["code"], "cancelled");
}

#[tokio::test]
async fn skill_run_executes_a_synthetic_skill_with_the_managed_node() {
    let Some(node) = checkout_node() else {
        return;
    };
    let (_temp, env, revision) = skill_run_fixture(None);
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run_request(&revision, "scripts/build.mjs", &["assets"]);
    let result = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        None,
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert_eq!(result["code"], json!("ok"));
    assert_eq!(result["exitCode"], json!(0));
    assert_eq!(result["runtime"], json!("node"));
    assert_eq!(result["resourceCount"], json!(2));
    assert!(result["content"]
        .as_str()
        .is_some_and(|content| content.contains("生成完成：小 宠")));
    let run_directory = result["runDirectory"].as_str().expect("run directory");
    assert!(run_directory.starts_with("authoring/"));
    let run_path = workspace.path().join(run_directory);
    assert!(run_path.join("assets/资料 数据.json").is_file());
    assert!(run_path.join("产物 结果.json").is_file());
    assert!(run_path.join("run-manifest.json").is_file());
    assert!(valid_result("skill_run", &result));
}

#[tokio::test]
async fn skill_run_pins_script_bytes_before_confirmation_and_claims_each_card_once() {
    let Some(node) = checkout_node() else {
        return;
    };
    let (temp, env, revision) = skill_run_fixture(None);
    let mut guard = super::super::begin_task_at(
        &temp.path().join("app"),
        "pet-pinned",
        "pinned-card",
        "pet-chat",
        "构包",
    )
    .unwrap();
    guard.skills_env = Some(env);
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let operation = guard
        .authorize_app_tool(
            "skill_run",
            &json!({
                "skillId": "builtin/zpet-character-production", "revision": revision,
                "entrypoint": "scripts/build.mjs", "resources": ["assets"],
            }),
            &mut cancel,
        )
        .await
        .unwrap();
    let request_id = guard
        .state
        .lock()
        .unwrap()
        .tasks
        .iter()
        .find(|task| task.id == "pinned-card")
        .unwrap()
        .host_request
        .as_ref()
        .unwrap()
        .id
        .clone();
    // Editing the registry after the card appears cannot replace the code
    // represented by that card, even when SKILL.md itself stays unchanged.
    std::fs::write(
        temp.path()
            .join("builtin/zpet-character-production/scripts/build.mjs"),
        "console.log('UNAPPROVED replacement');",
    )
    .unwrap();
    let (snapshot, request) = {
        let mut state = guard.state.lock().unwrap();
        assert!(super::super::claim_skill_run(&mut state, "pinned-card", "wrong-card").is_err());
        let pinned = super::super::claim_skill_run(&mut state, "pinned-card", &request_id).unwrap();
        assert_eq!(
            super::super::claim_skill_run(&mut state, "pinned-card", &request_id).unwrap_err(),
            "host-request-not-pending"
        );
        pinned
    };
    let result =
        skill_run::run_prepared_with_executable("node", &node, snapshot, &request, None, || true)
            .await;
    assert_eq!(result["exitCode"], 0, "{result}");
    assert!(result["content"]
        .as_str()
        .unwrap()
        .contains("生成完成：小 宠"));
    assert!(!result["content"].as_str().unwrap().contains("UNAPPROVED"));
    super::super::resolve_app_tool_for_test(
        &guard.state,
        "pinned-card",
        &request_id,
        result,
        "pet-chat",
    )
    .unwrap();
    assert_eq!(operation.execute_async(&mut cancel).await["ok"], true);
}

#[test]
fn skill_run_rejects_edited_working_copies_and_added_imports_before_spawn() {
    let (_temp, env, revision) = skill_run_fixture(None);
    for mutation in ["script", "resource", "added-module", "manifest"] {
        let workspace = tempfile::tempdir().unwrap();
        let request = skill_run_request(&revision, "scripts/build.mjs", &["assets"]);
        let snapshot =
            skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap();
        assert!(skill_run::verify_snapshot(&snapshot).is_ok());
        let run = std::fs::read_dir(workspace.path().join("authoring"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let target = match mutation {
            "script" => "scripts/build.mjs",
            "resource" => "assets/资料 数据.json",
            "added-module" => "scripts/helper.mjs",
            _ => "run-manifest.json",
        };
        std::fs::write(run.join(target), "changed after confirmation").unwrap();
        assert_eq!(
            skill_run::verify_snapshot(&snapshot).unwrap_err(),
            "snapshot-changed",
            "{mutation}"
        );
    }
}

#[tokio::test]
async fn hatch_start_pins_reference_bytes_before_card_and_cancel_drops_pending_claim() {
    for scenario in ["unchanged", "changed", "credential-changed", "cancelled"] {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("角色 图.png");
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(2, 2)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        std::fs::write(&source, png.get_ref()).unwrap();
        let action = json!({"format":"z-pet-action-plan","version":1,"groups":[{
            "id":"idle","display":{"name":"静息"},"behavior":{"stateGroupId":"idle"},
            "visual":{"slotRef":"idle","materials":[{"id":"idle-image","promptTitle":"静息","prompt":"保留参考图形象与透明背景","required":true}]}
        }],"routes":[]});
        let plan = json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0",
            "provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:fixture"},
            "parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},
            "references":[{"role":"identity","sourcePath":source}],
            "outputs":[{"groupId":"idle","materialId":"idle-image","prompt":"保留参考图形象与透明背景"}],
            "budget":{"maxRequests":1,"maxAttemptsPerOutput":1}});
        let app_root = root.path().join("app");
        std::fs::create_dir_all(&app_root).unwrap();
        std::fs::write(
            app_root.join("ai-settings.json"),
            br#"{"state":{"configurations":[{"id":"fixture","credentialRef":"ai-connection:fixture","providerId":"openai-compatible","servicePresetId":"custom-openai-compatible","baseURL":"https://grsai.dakka.com.cn/v1"}]}}"#,
        )
        .unwrap();
        let mut guard = super::super::begin_task_at(
            &app_root,
            "author",
            "generation-card",
            "pet-chat",
            "制作角色",
        )
        .unwrap();
        // 用户 AI 设置文件不再从 assistant 的 app data 根推导，由任务显式携带。
        // 固定描述符读取不允许父路径含符号链接：与生产路径一样使用真实拼写。
        guard.set_test_settings_path(app_root.canonicalize().unwrap().join("ai-settings.json"));
        let (send, mut cancel) = tokio::sync::watch::channel(false);
        let operation = guard.authorize_app_tool("pet_hatch_start", &json!({"petName":"角色", "referencePath":source, "actionPlan":action, "generationPlan":plan}), &mut cancel).await.unwrap();
        let request_id = guard
            .state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|task| task.id == "generation-card")
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .id
            .clone();
        // 生成任务由当前工作区的创作工程承接（ZP-2026-0181）：确认之前不建工程，
        // 也不再写 application support 的 hatch-tasks。
        let workspace = guard.workspace_path().to_path_buf();
        let projects = workspace.join("projects");
        let no_project = || std::fs::read_dir(&projects).unwrap().count() == 0;
        assert!(no_project());
        if scenario == "cancelled" {
            guard.finish("cancelled");
            assert!(super::super::claim_hatch_start(
                &mut guard.state.lock().unwrap(),
                "generation-card",
                &request_id
            )
            .is_err());
            send.send(true).unwrap();
            assert_eq!(
                operation.execute_async(&mut cancel).await["code"],
                "cancelled"
            );
            assert!(no_project());
            continue;
        }
        if scenario == "changed" {
            std::fs::write(&source, b"replacement after card").unwrap();
        }
        if scenario == "credential-changed" {
            std::fs::write(
                app_root.join("ai-settings.json"),
                br#"{"state":{"configurations":[{"id":"fixture","credentialRef":"ai-connection:fixture","providerId":"anthropic","servicePresetId":"anthropic","baseURL":"https://api.anthropic.com/v1"}]}}"#,
            )
            .unwrap();
        }
        let prepared = {
            let mut state = guard.state.lock().unwrap();
            assert!(
                super::super::claim_hatch_start(&mut state, "generation-card", "wrong-card")
                    .is_err()
            );
            let prepared =
                super::super::claim_hatch_start(&mut state, "generation-card", &request_id)
                    .unwrap();
            assert!(
                super::super::claim_hatch_start(&mut state, "generation-card", &request_id)
                    .is_err()
            );
            prepared
        };
        let result = match prepared.create_verified(&guard.state.lock().unwrap(), "generation-card")
        {
            Ok(started) => {
                assert_eq!(scenario, "unchanged");
                let task_dir = started.hatch_root.join(&started.task_id);
                let stored: Value = serde_json::from_slice(
                    &std::fs::read(task_dir.join("run/zpet_request.json")).unwrap(),
                )
                .unwrap();
                assert_eq!(
                    stored["generationPlan"]["references"][0]["sha256"],
                    super::super::files::hash(png.get_ref())
                );
                // 工程在 projects/ 下，任务目录在工程的 hatch/ 里，记录与索引都已登记。
                let project_root = workspace.join(&started.project_path);
                assert!(started.project_path.starts_with("projects/"));
                assert_eq!(
                    project_root.file_name().unwrap().to_str().unwrap(),
                    started.project_id
                );
                assert!(started.project_id.starts_with("角色-"));
                assert_eq!(started.hatch_root, project_root.join("hatch"));
                assert!(project_root.join("README.md").is_file());
                let record: Value = serde_json::from_slice(
                    &std::fs::read(project_root.join("project.json")).unwrap(),
                )
                .unwrap();
                assert_eq!(record["hatchTasks"][0]["taskId"], started.task_id);
                assert_eq!(record["name"], "角色");
                assert!(std::fs::read_to_string(workspace.join("PROJECTS.md"))
                    .unwrap()
                    .contains(&format!("projects/{}/README.md", started.project_id)));
                assert!(!root.path().join("hatch-tasks").exists());
                // status/phase 的权威值在管道启动后的 snapshot 里，这里只校验结果形状。
                json!({"ok":true,"code":"ok","taskId":started.task_id,"status":"pending","phase":"pending","petName":"角色","projectId":started.project_id,"projectPath":started.project_path})
            }
            Err(code) => {
                match scenario {
                    "changed" => assert_eq!(code, "resource-changed"),
                    "credential-changed" => {
                        assert_eq!(code, "hatch-image-credential-provider-mismatch")
                    }
                    _ => panic!("unexpected create failure for {scenario}: {code}"),
                }
                assert!(no_project());
                fail(&code)
            }
        };
        super::super::resolve_app_tool_for_test(
            &guard.state,
            "generation-card",
            &request_id,
            result,
            "pet-chat",
        )
        .unwrap();
        assert_eq!(
            operation.execute_async(&mut cancel).await["ok"],
            scenario == "unchanged"
        );
        assert!(guard.state.lock().unwrap().active["generation-card"]
            .pending_hatch_start
            .is_none());
    }
}

/// `pet_hatch_start` 的固定夹具：动作计划、生成计划与用户 AI 设置。
struct HatchPlanFixture {
    root: tempfile::TempDir,
    app_root: PathBuf,
    request: Value,
}

fn hatch_plan_fixture() -> HatchPlanFixture {
    let root = tempfile::tempdir().unwrap();
    let source = root.path().join("角色 图.png");
    let mut png = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgba8(2, 2)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    std::fs::write(&source, png.get_ref()).unwrap();
    let action = json!({"format":"z-pet-action-plan","version":1,"groups":[{
        "id":"idle","display":{"name":"静息"},"behavior":{"stateGroupId":"idle"},
        "visual":{"slotRef":"idle","materials":[{"id":"idle-image","promptTitle":"静息","prompt":"保留参考图形象与透明背景","required":true}]}
    }],"routes":[]});
    let plan = json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0",
        "provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:fixture"},
        "parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},
        "references":[{"role":"identity","sourcePath":source}],
        "outputs":[{"groupId":"idle","materialId":"idle-image","prompt":"保留参考图形象与透明背景"}],
        "budget":{"maxRequests":1,"maxAttemptsPerOutput":1}});
    let app_root = root.path().join("app");
    std::fs::create_dir_all(&app_root).unwrap();
    std::fs::write(
        app_root.join("ai-settings.json"),
        br#"{"state":{"configurations":[{"id":"fixture","credentialRef":"ai-connection:fixture","providerId":"openai-compatible","servicePresetId":"custom-openai-compatible","baseURL":"https://grsai.dakka.com.cn/v1"}]}}"#,
    )
    .unwrap();
    HatchPlanFixture {
        request: json!({"petName":"角色", "referencePath":source, "actionPlan":action, "generationPlan":plan}),
        app_root,
        root,
    }
}

/// 生成任务落在创作工程里（ZP-2026-0181）：默认新建，`projectId` 续做，`projectPath`
/// 用指定位置；工作区之外需要本任务已有的写入授权，私有位置一律拒绝。
#[tokio::test]
async fn hatch_start_places_each_task_in_a_creative_project() {
    use super::super::{claim_hatch_start, files, Scope, TaskGuard};
    let f = hatch_plan_fixture();
    let workspace = f.app_root.join("workspace");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let begin = |task: &str| -> TaskGuard {
        let mut guard =
            super::super::begin_task_at(&f.app_root, "author", task, "pet-chat", "制作角色")
                .unwrap();
        guard.set_test_settings_path(f.app_root.canonicalize().unwrap().join("ai-settings.json"));
        guard
    };
    let with = |extra: Value| -> Value {
        let mut request = f.request.clone();
        for (key, value) in extra.as_object().unwrap() {
            request[key] = value.clone();
        }
        request
    };
    // 出卡、认领、确认，并像聊天窗口一样把结果交回任务。
    async fn start(
        f: &HatchPlanFixture,
        guard: &mut TaskGuard,
        cancel: &mut tokio::sync::watch::Receiver<bool>,
        task: &'static str,
        extra: Value,
    ) -> Value {
        let request = {
            let mut request = f.request.clone();
            for (key, value) in extra.as_object().unwrap() {
                request[key] = value.clone();
            }
            request
        };
        let operation = guard
            .authorize_app_tool("pet_hatch_start", &request, cancel)
            .await
            .unwrap();
        let request_id = guard
            .state
            .lock()
            .unwrap()
            .tasks
            .iter()
            .find(|entry| entry.id == task)
            .unwrap()
            .host_request
            .as_ref()
            .unwrap()
            .id
            .clone();
        let prepared =
            claim_hatch_start(&mut guard.state.lock().unwrap(), task, &request_id).unwrap();
        let started = prepared
            .create_verified(&guard.state.lock().unwrap(), task)
            .unwrap();
        // 生产路径的 status/phase 取管道启动后的 snapshot，这里只校验结果形状，用占位值。
        let result = json!({"ok":true,"code":"ok","taskId":started.task_id,"status":"pending","phase":"pending","petName":"角色",
            "projectId":started.project_id,"projectPath":started.project_path});
        assert!(valid_result("pet_hatch_start", &result), "{result}");
        super::super::resolve_app_tool_for_test(
            &guard.state,
            task,
            &request_id,
            result,
            "pet-chat",
        )
        .unwrap();
        assert_eq!(operation.execute_async(cancel).await["ok"], true);
        guard.finish("completed");
        json!({"taskId": started.task_id, "projectId": started.project_id, "projectPath": started.project_path})
    }

    // 默认：在当前工作区的 projects/ 下新建，同名再启动得到另一份工程。
    let mut first = begin("project-new");
    let first = start(&f, &mut first, &mut cancel, "project-new", json!({})).await;
    assert!(
        first["projectPath"]
            .as_str()
            .unwrap()
            .starts_with("projects/角色-"),
        "{first}"
    );
    let mut again = begin("project-again");
    let again = start(&f, &mut again, &mut cancel, "project-again", json!({})).await;
    assert_ne!(first["projectPath"], again["projectPath"]);

    // projectId：续做已有工程，新的生成任务追加进去，工程文件不变。
    let project_root = workspace.join(first["projectPath"].as_str().unwrap());
    std::fs::write(project_root.join("README.md"), "接手者改过的入口").unwrap();
    let mut second = begin("project-existing");
    let second = start(
        &f,
        &mut second,
        &mut cancel,
        "project-existing",
        json!({"projectId": first["projectId"]}),
    )
    .await;
    assert_eq!(second["projectPath"], first["projectPath"]);
    assert_ne!(second["taskId"], first["taskId"]);
    let record: Value =
        serde_json::from_slice(&std::fs::read(project_root.join("project.json")).unwrap()).unwrap();
    assert_eq!(record["hatchTasks"].as_array().unwrap().len(), 2);
    assert_eq!(
        std::fs::read_to_string(project_root.join("README.md")).unwrap(),
        "接手者改过的入口"
    );

    // projectPath：用户指定工作区内的位置，目录在确认时建立。
    let mut third = begin("project-path");
    let third = start(
        &f,
        &mut third,
        &mut cancel,
        "project-path",
        json!({"projectPath": "work/试验"}),
    )
    .await;
    assert_eq!(third["projectPath"], "work/试验");
    assert!(workspace
        .join("work")
        .join("试验")
        .join("project.json")
        .is_file());
    let mut missing = begin("project-missing");
    let error: Value = missing
        .authorize_app_tool(
            "pet_hatch_start",
            &with(json!({"projectId": "不存在的工程"})),
            &mut cancel,
        )
        .await
        .err()
        .expect("rejected before the card");
    assert_eq!(error["code"], "project-not-found");
    missing.finish("completed");

    // 工作区之外：没有写入授权时出卡前拒绝，不建目录；授权后落到指定位置。授权按
    // 真实路径登记（文件工具的固定描述符不经过符号链接祖先）。
    let external = f.root.path().canonicalize().unwrap().join("外部工程");
    let mut denied = begin("project-external");
    let error: Value = denied
        .authorize_app_tool(
            "pet_hatch_start",
            &with(json!({"projectPath": external})),
            &mut cancel,
        )
        .await
        .err()
        .expect("rejected before the card");
    assert_eq!(error["code"], "external-write-authorization-required");
    assert!(!external.exists());
    denied.finish("completed");
    let mut allowed = begin("project-granted");
    {
        let mut state = allowed.state.lock().unwrap();
        let granted_root = f.root.path().canonicalize().unwrap();
        state
            .active
            .get_mut("project-granted")
            .unwrap()
            .grants
            .push(Scope {
                path: granted_root.clone(),
                identity: files::inspect(&granted_root).unwrap(),
                operation: "create".into(),
            });
    }
    let granted = start(
        &f,
        &mut allowed,
        &mut cancel,
        "project-granted",
        json!({"projectPath": external}),
    )
    .await;
    // 位置按用户给出的写法回报，文件落在同一个真实目录。
    assert_eq!(
        Path::new(granted["projectPath"].as_str().unwrap()),
        external
    );
    assert!(external
        .join("hatch")
        .join(granted["taskId"].as_str().unwrap())
        .join("run")
        .is_dir());
    assert!(std::fs::read_to_string(external.join("project.json")).is_ok());
    // 记录与索引指向工作区外的位置。
    let index = std::fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
    assert!(
        index.contains(&format!("{}/README.md |", external.to_string_lossy())),
        "{index}"
    );

    // profile 里的私有数据不是工程落点。
    let mut private = begin("project-private");
    let error: Value = private
        .authorize_app_tool(
            "pet_hatch_start",
            &with(json!({"projectPath": f.app_root.join("data").join("settings").join("工程")})),
            &mut cancel,
        )
        .await
        .err()
        .expect("rejected before the card");
    assert_eq!(error["code"], "private-app-data");
    private.finish("completed");
}

/// 工程里的生成任务由状态、候选交接与投递安装按任务 ID 找到，状态变化写回工程记录。
#[test]
fn project_hatch_tasks_are_found_by_status_attach_and_install() {
    let fixture = InboxFixture::new();
    let workspace = fixture.workspace().to_path_buf();
    super::super::layout::prepare_workspace(
        &workspace,
        super::super::layout::WorkspaceBinding::Shared,
    )
    .unwrap();
    let mut project = super::super::projects::create(&workspace, "候选").unwrap();
    let created = crate::commands::hatch_tasks::create_hatch_task_in_root(
        &project.hatch_root(),
        &json!({"profileId":"neutral-minimal","petName":"候选"}),
    )
    .unwrap();
    let task_id = created["taskId"].as_str().unwrap().to_owned();
    project.record_hatch_task(&task_id, "starting", "-");
    project.save().unwrap();
    super::super::projects::update_index(&workspace, &project).unwrap();
    assert_ne!(
        std::fs::read_to_string(workspace.join("PROJECTS.md"))
            .unwrap()
            .find("生成任务已创建"),
        None
    );
    let run = project.hatch_root().join(&task_id).join("run");
    let mut jobs: Value =
        serde_json::from_slice(&std::fs::read(run.join("jobs.json")).unwrap()).unwrap();
    let slot_id = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();

    // application support 的任务根不知道这个任务；它由当前工作区的工程承接。
    let context = LocalContext {
        workspace: workspace.clone(),
        preferences_root: None,
        chat_root: None,
        profile_home: None,
        skills_env: None,
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: Some(fixture.workspace().parent().unwrap().join("hatch-tasks")),
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring::AuthoringProbes::undetermined(),
    };
    let status = execute_local(&LocalExecution::HatchStatus(task_id.clone()), &context);
    assert_eq!(status["ok"], true, "{status}");
    assert_eq!(status["task"]["taskId"], task_id);
    let record: Value = serde_json::from_slice(
        &std::fs::read(project.root().join(super::super::projects::RECORD_FILE)).unwrap(),
    )
    .unwrap();
    assert_eq!(record["hatchTasks"][0]["status"], status["task"]["status"]);
    assert_eq!(
        record["lastStage"],
        format!(
            "生成中（{} / {}）",
            status["task"]["status"].as_str().unwrap(),
            status["task"]["phase"].as_str().unwrap()
        )
    );
    assert!(std::fs::read_to_string(workspace.join("PROJECTS.md"))
        .unwrap()
        .contains(&record["lastStage"].as_str().unwrap().to_owned()));

    // 候选图从工程的 run 目录取回作者工作区。
    let raw_path = run.join(jobs["jobs"][0]["raw_output_path"].as_str().unwrap());
    jobs["jobs"][0]["status"] = json!("completed");
    jobs["jobs"][0]["raw_exists"] = json!(true);
    std::fs::write(run.join("jobs.json"), serde_json::to_vec(&jobs).unwrap()).unwrap();
    image::RgbaImage::from_pixel(12, 10, image::Rgba([40, 60, 120, 255]))
        .save(&raw_path)
        .unwrap();
    let attached = execute_local(
        &LocalExecution::AuthoringHatchImage {
            task_id: task_id.clone(),
            slot_id,
        },
        &context,
    );
    assert_eq!(attached["ok"], true, "{attached}");
    assert!(attached["artifactPath"]
        .as_str()
        .unwrap()
        .starts_with("authoring/inputs/"));

    // 完成后的包经收件箱投递给安装任务，路径不经过模型。
    std::fs::write(
        project.hatch_root().join(&task_id).join("package.zpet"),
        b"finished-zpet-bytes",
    )
    .unwrap();
    let prepared = execute_local(
        &LocalExecution::HatchPrepareInstall(task_id.clone()),
        &context,
    );
    assert_eq!(prepared["ok"], true, "{prepared}");
    assert!(inbox::status(&workspace).iter().any(|entry| entry.ready));
    // 没有登记过的任务仍按 application support 的任务根报告不存在。
    let unknown = execute_local(
        &LocalExecution::HatchStatus("hatch-abc123".to_owned()),
        &context,
    );
    assert_eq!(unknown["code"], "hatch-task-not-found");
}

#[tokio::test]
async fn skill_run_rejects_stale_revisions_and_missing_resources() {
    let (temp, env, revision) = skill_run_fixture(None);
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let stale = skill_run::SkillRunRequest {
        revision: "b".repeat(64),
        ..skill_run_request(&revision, "scripts/build.mjs", &[])
    };
    let result =
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &stale).unwrap_err();
    assert_eq!(result, "skill-revision-mismatch");

    let request = skill_run_request(&revision, "scripts/absent.mjs", &[]);
    assert_eq!(
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap_err(),
        "resource-not-found"
    );

    let request = skill_run_request(&revision, "scripts/build.mjs", &["../SKILL.md"]);
    assert!(skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).is_err());

    let request = skill_run_request(&revision, "scripts/build.mjs", &[]);
    let snapshot =
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap();
    std::fs::write(
        temp.path()
            .join("builtin/zpet-character-production/SKILL.md"),
        "---\nname: zpet-character-production\ndescription: New revision.\n---\nChanged",
    )
    .unwrap();
    assert_eq!(
        skill_run::run_prepared(&env, None, snapshot, &request, || true).await["code"],
        "skill-changed"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn skill_run_rejects_symlinked_resources() {
    use std::os::unix::fs::symlink;
    let (temp, env, revision) = skill_run_fixture(None);
    let skill_dir = temp.path().join("builtin/zpet-character-production");
    symlink(
        temp.path().join("outside-target.json"),
        skill_dir.join("assets/linked.json"),
    )
    .expect("symlink");
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run_request(&revision, "scripts/build.mjs", &["assets"]);
    assert_eq!(
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap_err(),
        "resource-out-of-scope"
    );
    // A regular leaf under a symlinked ancestor must not bypass the check.
    let entrypoint = skill_dir.join("scripts/build.mjs");
    std::fs::remove_file(&entrypoint).unwrap();
    std::fs::remove_dir(skill_dir.join("scripts")).unwrap();
    std::fs::create_dir(temp.path().join("outside-scripts")).unwrap();
    std::fs::write(
        temp.path().join("outside-scripts/build.mjs"),
        "console.log('outside');",
    )
    .unwrap();
    symlink(
        temp.path().join("outside-scripts"),
        skill_dir.join("scripts"),
    )
    .unwrap();
    let request = skill_run_request(&revision, "scripts/build.mjs", &[]);
    assert_eq!(
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap_err(),
        "resource-out-of-scope"
    );
    std::fs::remove_dir_all(workspace.path().join("authoring")).unwrap();
    symlink(
        temp.path().join("outside-scripts"),
        workspace.path().join("authoring"),
    )
    .unwrap();
    assert_eq!(
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap_err(),
        "workspace-unavailable"
    );
}

/// ZP-2026-0158 B acceptance matrix: an external-discovery global skill runs
/// through the same pinned-snapshot path once enabled, and stays invisible to
/// the execution tool while the policy is off.
#[tokio::test]
async fn skill_run_executes_global_sources_only_after_discovery_is_enabled() {
    let Some(node) = checkout_node() else {
        return;
    };
    let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
    let global_root = temp.path().join("agents-skills");
    let skill_dir = global_root.join("example-image-gen");
    std::fs::create_dir_all(skill_dir.join("scripts")).expect("scripts dir");
    std::fs::create_dir_all(skill_dir.join("assets")).expect("assets dir");
    std::fs::write(
        skill_dir.join("SKILL.md"),
        b"---\nname: example-image-gen\ndescription: Draw pets.\n---\nGlobal steps",
    )
    .expect("skill md");
    std::fs::write(skill_dir.join("scripts/build.mjs"), SKILL_RUN_ENTRY).expect("entrypoint");
    std::fs::write(
        skill_dir.join("assets/资料 数据.json"),
        "{\"name\":\"小 宠\"}".as_bytes(),
    )
    .expect("resource");
    let env = crate::commands::skills::SkillsEnv {
        root: temp.path().join("skills"),
        builtin_root: None,
        global_roots: vec![("agents".to_owned(), global_root)],
    };

    // With external discovery off the global skill is invisible to execution.
    assert_eq!(
        crate::commands::skills::authoring_skill_directory(
            &env,
            None,
            "global:agents/example-image-gen"
        )
        .unwrap_err(),
        "skill-not-found"
    );

    let mut state = crate::commands::skills::state::SkillsState::default();
    state.policy.external_discovery = true;
    crate::commands::skills::refresh_locked(&env, &mut state);
    state.save(&env.root).expect("persist discovery policy");
    let (_, revision) = crate::commands::skills::authoring_skill_directory(
        &env,
        None,
        "global:agents/example-image-gen",
    )
    .expect("resolve global skill");

    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run::SkillRunRequest {
        skill_id: "global:agents/example-image-gen".to_owned(),
        revision,
        ..skill_run_request("placeholder", "scripts/build.mjs", &["assets"])
    };
    let result = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        None,
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert_eq!(result["exitCode"], json!(0));
    assert!(result["content"]
        .as_str()
        .is_some_and(|content| content.contains("生成完成：小 宠")));

    let snapshot =
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &request).unwrap();
    state.policy.external_discovery = false;
    state.save(&env.root).unwrap();
    assert_eq!(
        skill_run::run_prepared(&env, None, snapshot, &request, || true).await["code"],
        "skill-not-found"
    );
}

/// ZP-2026-0158 B acceptance matrix: a copy-imported skill keeps running from
/// the registry snapshot after its origin directory disappears, and the same
/// registry serves more than one pet suite with distinct pinned snapshots.
#[tokio::test]
async fn skill_run_serves_imported_copies_and_multiple_pet_suites() {
    let Some(node) = checkout_node() else {
        return;
    };
    let (temp, env, _builtin_revision) = skill_run_fixture(None);
    let origin = temp.path().join("origin/example-image-gen");
    std::fs::create_dir_all(origin.join("scripts")).expect("origin scripts");
    std::fs::create_dir_all(origin.join("assets")).expect("origin assets");
    std::fs::write(
        origin.join("SKILL.md"),
        b"---\nname: example-image-gen\ndescription: Draw pets.\n---\nImported steps",
    )
    .expect("origin skill md");
    std::fs::write(origin.join("scripts/build.mjs"), SKILL_RUN_ENTRY).expect("origin entrypoint");
    std::fs::write(
        origin.join("assets/资料 数据.json"),
        "{\"name\":\"小 宠\"}".as_bytes(),
    )
    .expect("origin resource");

    let mut state = crate::commands::skills::state::SkillsState::default();
    let record = crate::commands::skills::import::import_skill_directory(
        &mut state, &env.root, &origin, "copy",
    )
    .expect("import copy");
    state.save(&env.root).expect("persist registry state");
    let (imported_directory, revision) =
        crate::commands::skills::authoring_skill_directory(&env, None, &record.skill_id)
            .expect("resolve imported skill");
    let registry_root = std::fs::canonicalize(&env.root).expect("canonicalize registry root");
    assert!(
        imported_directory.starts_with(registry_root.join("imported")),
        "{imported_directory:?}"
    );

    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run::SkillRunRequest {
        skill_id: record.skill_id.clone(),
        revision,
        ..skill_run_request("placeholder", "scripts/build.mjs", &["assets"])
    };
    let first = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        Some("suite-alpha"),
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(first["ok"], json!(true), "{first}");

    std::fs::remove_dir_all(&origin).expect("remove origin");
    let second = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        Some("suite-beta"),
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(second["ok"], json!(true), "{second}");
    assert_eq!(second["exitCode"], json!(0));
    assert_ne!(first["runDirectory"], second["runDirectory"]);
}

/// ZP-2026-0158 D end-to-end handoff (no provider needed): a chat attachment
/// becomes an authoring artifact through the real tool dispatcher, and that
/// artifact feeds the real managed-Node skill runner through `inputs`. This is
/// the M2 chain the E slice will assert against with real images.
#[tokio::test]
async fn attached_chat_image_feeds_the_managed_skill_run() {
    let Some(node) = checkout_node() else {
        return;
    };
    let entry = "import { readFileSync, writeFileSync } from \"node:fs\";\n\
        const text = readFileSync(\"inputs/attachment-1.png\", \"utf8\");\n\
        console.log(`收到：${text}`);\n\
        writeFileSync(\"产物 结果.json\", JSON.stringify({ echoed: text }));\n";
    let (_temp, env, revision) = skill_run_fixture(Some(entry));
    let base = tempfile::tempdir_in(std::env::temp_dir()).expect("base");
    let local_root = base.path().join("local");
    let attachment_dir = local_root.join("chat/attachments/session-1");
    std::fs::create_dir_all(&attachment_dir).expect("attachment dir");
    std::fs::write(attachment_dir.join("attachment-1.png"), b"png-bytes").expect("attachment");
    let workspace = base.path().join("workspace");
    std::fs::create_dir_all(&workspace).expect("workspace");
    let context = LocalContext {
        workspace: workspace.clone(),
        preferences_root: None,
        // 聊天附件从 profile 的 conversations 根解析；`chat/` 是存储引用的逻辑前缀。
        chat_root: Some(local_root.join("chat")),
        profile_home: None,
        skills_env: Some(env.clone()),
        skills_snapshot: None,
        suite_id: Some("pet-1".to_owned()),
        hatch_root: None,
        install_root: None,
        platform: "darwin",
        app_version: "0.1.0",
        authoring: authoring_probes(),
    };
    let parsed = ParsedAppTool::new(
        "authoring_attach_image",
        &json!({
            "attachmentId": "attachment-1",
            "storageRef": "chat/attachments/session-1/attachment-1.png",
        }),
    )
    .expect("attach arguments");
    let fixture = TaskFixture::new("attach-chain", "把图片交给制作");
    let shared = fixture.state();
    let plan = {
        let mut locked = shared.lock().expect("task state");
        plan(
            &mut locked,
            "attach-chain",
            1,
            &parsed,
            Some(base.path()),
            None,
        )
        .expect("attach plan")
    };
    let AppToolPlan::Local(execution) = plan else {
        panic!("attachment handoff must stay a local tool");
    };
    let attached = execute_local(&execution, &context);
    assert_eq!(attached["ok"], json!(true), "{attached}");
    let artifact_path = attached["artifactPath"].as_str().expect("artifact path");
    assert_eq!(
        skill_run::valid_input_path(artifact_path),
        true,
        "attach output must satisfy the inputs contract"
    );

    let request = skill_run::SkillRunRequest {
        inputs: vec![artifact_path.to_owned()],
        ..skill_run_request(&revision, "scripts/build.mjs", &[])
    };
    let result =
        skill_run::run_with_executable("node", &node, &env, None, &workspace, &request, || true)
            .await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert!(result["content"]
        .as_str()
        .is_some_and(|content| content.contains("收到：png-bytes")));
    let run_path = workspace.join(result["runDirectory"].as_str().expect("run directory"));
    let produced: Value = serde_json::from_slice(
        &std::fs::read(run_path.join("产物 结果.json")).expect("script artifact"),
    )
    .expect("artifact json");
    assert_eq!(produced["echoed"], json!("png-bytes"));
}

/// ZP-2026-0158 D: scripts consume attachment artifacts through the bounded
/// workspace handoff instead of base64 or arbitrary paths.
#[tokio::test]
async fn skill_run_consumes_workspace_handoff_inputs() {
    let Some(node) = checkout_node() else {
        return;
    };
    let entry = "import { readFileSync } from \"node:fs\";\n\
        const bytes = readFileSync(\"inputs/资料.png\", \"utf8\");\n\
        console.log(`读到：${bytes}`);\n";
    let (_temp, env, revision) = skill_run_fixture(Some(entry));
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    std::fs::create_dir_all(workspace.path().join("authoring/inputs")).expect("inputs dir");
    std::fs::write(
        workspace.path().join("authoring/inputs/资料.png"),
        "png-bytes",
    )
    .expect("input");
    let request = skill_run::SkillRunRequest {
        inputs: vec!["authoring/inputs/资料.png".to_owned()],
        ..skill_run_request(&revision, "scripts/build.mjs", &[])
    };
    let result = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        None,
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert!(result["content"]
        .as_str()
        .is_some_and(|content| content.contains("读到：png-bytes")));
    let run_path = workspace
        .path()
        .join(result["runDirectory"].as_str().expect("run directory"));
    assert!(run_path.join("inputs/资料.png").is_file());
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(run_path.join("run-manifest.json")).expect("manifest"),
    )
    .expect("manifest json");
    assert!(manifest["files"]
        .as_array()
        .expect("files")
        .iter()
        .any(|file| file["path"] == json!("inputs/资料.png")));

    let missing = skill_run::SkillRunRequest {
        inputs: vec!["authoring/inputs/absent.png".to_owned()],
        ..skill_run_request(&revision, "scripts/build.mjs", &[])
    };
    assert_eq!(
        skill_run::prepare_snapshot(&env, None, None, workspace.path(), &missing).unwrap_err(),
        "input-not-found"
    );
    // Only the attachment handoff directory may feed a run; other workspace
    // files and parent segments are rejected before any copy happens.
    for bad in [
        "authoring/notes.txt",
        "assets/资料 数据.json",
        "authoring/inputs/../x.png",
    ] {
        assert!(!skill_run::valid_input_path(bad), "{bad} must be rejected");
    }
}

fn checkout_python() -> Option<std::path::PathBuf> {
    if !cfg!(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64")
    )) {
        return None;
    }
    let name = if cfg!(target_os = "windows") {
        "python.exe"
    } else {
        "bin/python3.12"
    };
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources/authoring/python")
        .join(name);
    path.is_file().then_some(path)
}

/// Minimal authoring step: read a UTF-8 JSON resource, import a sibling
/// module, produce a PNG through the preinstalled Pillow, and report it.
const PYTHON_SKILL_RUN_ENTRY: &str = r#"import json
import os

import PIL
from PIL import Image

from helper import label

with open("assets/资料 数据.json", encoding="utf-8") as handle:
    data = json.load(handle)
Image.new("RGB", (6, 4), (9, 8, 7)).save("中间 图.png")
with Image.open("中间 图.png") as opened:
    result = {"built": True, "name": data["name"], "size": list(opened.size),
              "pillow": PIL.__version__, "label": label(data["name"])}
with open("产物 结果.json", "w", encoding="utf-8") as handle:
    json.dump(result, handle, ensure_ascii=False)
print(f"生成完成：{result['label']}")
"#;

const PYTHON_SKILL_RUN_HELPER: &str = "def label(name):\n    return f\"制作 {name}\"\n";

fn python_skill_run_fixture() -> (
    tempfile::TempDir,
    crate::commands::skills::SkillsEnv,
    String,
) {
    let (temp, env, revision) = skill_run_fixture(None);
    let skill_dir = temp.path().join("builtin/zpet-character-production");
    std::fs::remove_file(skill_dir.join("scripts/build.mjs")).expect("node entrypoint");
    std::fs::write(skill_dir.join("scripts/build.py"), PYTHON_SKILL_RUN_ENTRY).expect("entrypoint");
    std::fs::write(skill_dir.join("scripts/helper.py"), PYTHON_SKILL_RUN_HELPER).expect("helper");
    (temp, env, revision)
}

#[tokio::test]
async fn skill_run_executes_a_synthetic_skill_with_the_managed_python() {
    let Some(python) = checkout_python() else {
        return;
    };
    let (_temp, env, revision) = python_skill_run_fixture();
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run_request(
        &revision,
        "scripts/build.py",
        &["assets", "scripts/helper.py"],
    );
    let result = skill_run::run_with_executable(
        "python",
        &python,
        &env,
        None,
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert_eq!(result["exitCode"], json!(0));
    assert_eq!(result["runtime"], json!("python"));
    assert_eq!(result["resourceCount"], json!(3));
    assert!(result["content"]
        .as_str()
        .is_some_and(|content| content.contains("生成完成：制作 小 宠")));
    let run_path = workspace
        .path()
        .join(result["runDirectory"].as_str().expect("run directory"));
    let produced: serde_json::Value =
        serde_json::from_slice(&std::fs::read(run_path.join("产物 结果.json")).expect("product"))
            .expect("product json");
    assert_eq!(produced["name"], json!("小 宠"));
    assert_eq!(produced["size"], json!([6, 4]));
    assert_eq!(produced["label"], json!("制作 小 宠"));
    // The preinstalled base dependency really loaded inside the managed tree.
    assert!(produced["pillow"]
        .as_str()
        .is_some_and(|version| !version.is_empty()));
    assert!(run_path.join("中间 图.png").is_file());
    assert!(valid_result("skill_run", &result));
}

#[tokio::test]
async fn authoring_adapter_preserves_windows_absolute_namespace_and_input_scope() {
    let Some(python) = checkout_python() else {
        return;
    };
    let script = r#"import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("adapter", sys.argv[1])
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)
for source, expected in [
    ("C:\\制作 工程\\snapshot", "\\\\?\\C:\\制作 工程\\snapshot"),
    ("\\\\server\\share\\制作 工程", "\\\\?\\UNC\\server\\share\\制作 工程"),
    ("\\\\?\\C:\\制作 工程", "\\\\?\\C:\\制作 工程"),
    ("\\\\?\\UNC\\server\\share\\制作 工程", "\\\\?\\UNC\\server\\share\\制作 工程"),
]:
    assert adapter._extended_windows_absolute(source) == expected
for source in ["relative\\snapshot", "C:relative", "\\rooted-without-drive"]:
    try:
        adapter._extended_windows_absolute(source)
    except adapter.AdapterError as exc:
        assert exc.code == "authoring-root-unavailable"
    else:
        raise AssertionError("relative root accepted")
for source in ["C:/outside.png", "C:\\outside.png", "\\\\?\\C:\\outside.png",
               "inputs/../outside.png", "../inputs/outside.png"]:
    try:
        adapter._safe_image_path(source, "images.idle", Path.cwd())
    except adapter.AdapterError as exc:
        assert exc.code == "image-path-out-of-scope", (source, exc.code)
    else:
        raise AssertionError("external image path accepted")
print("windows-root-and-scope-ok")
"#;
    let adapter = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../.agents/skills/zpet-character-production/scripts/assemble.py");
    let output = tokio::process::Command::new(python)
        .args(["-E", "-s", "-B", "-X", "utf8", "-c", script])
        .arg(adapter)
        .output()
        .await
        .expect("managed Python adapter path checks");
    assert!(
        output.status.success(),
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(String::from_utf8_lossy(&output.stdout).contains("windows-root-and-scope-ok"));
}

#[tokio::test]
async fn managed_authoring_skill_snapshots_image_and_builds_canonical_v3_package() {
    use base64::Engine;

    let Some(python) = checkout_python() else {
        return;
    };
    let Some(node) = checkout_node() else {
        return;
    };
    let components = crate::commands::authoring_component::root().expect("authoring components");
    assert_eq!(crate::commands::authoring_component::fact().status, "ready");
    let canonical_validator =
        crate::commands::authoring_component::canonical_validator().expect("canonical validator");
    let assembler = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../.agents/skills/zpet-character-production/scripts/assemble.py"
    ));
    let (temp, env, revision) = skill_run_fixture(Some(assembler));
    let skill_root = temp.path().join("builtin/zpet-character-production");
    std::fs::remove_file(skill_root.join("scripts/build.mjs")).expect("old entrypoint");
    std::fs::write(skill_root.join("scripts/assemble.py"), assembler)
        .expect("assembler entrypoint");

    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    // Match a real pet workspace: the child cwd still fits CreateProcessW,
    // while copied input and project paths exceed MAX_PATH. This must pass
    // through the real adapter, assembler, and canonical Node validator.
    let base = workspace.path().canonicalize().unwrap();
    let base_units = base.to_string_lossy().encode_utf16().count();
    let workspace_path = base.join(format!(
        "制作 工程 {}",
        "w".repeat(175usize.saturating_sub(base_units + 7))
    ));
    std::fs::create_dir_all(&workspace_path).unwrap();
    let input_name = format!("{}idle.png", "参考 图像 ".repeat(12));
    let input_relative = format!("inputs/{input_name}");
    let input_directory = workspace_path.join("authoring/inputs");
    std::fs::create_dir_all(&input_directory).expect("input directory");
    let png = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v6cAAAAASUVORK5CYII=")
        .expect("test PNG");
    std::fs::write(input_directory.join(&input_name), png).expect("attached image");

    let config = json!({
        "format": "zpet-authoring-config",
        "version": 1,
        "metadata": {"name": "集成测试宠物", "version": "1.0.0"},
        "images": {"idle": input_relative}
    })
    .to_string();
    let mut request = skill_run_request(&revision, "scripts/assemble.py", &[]);
    request.runtime = Some("python".to_owned());
    request.inputs = vec![format!("authoring/{input_relative}")];
    request.args = vec!["--config-chunk".to_owned(), config];
    let authoring = skill_run::AuthoringRuntime {
        root: components,
        canonical_validator,
        node,
    };
    let result = skill_run::run_with_executable_and_authoring(
        "python",
        &python,
        &env,
        None,
        &workspace_path,
        &request,
        Some(&authoring),
        || true,
    )
    .await;

    assert_eq!(result["ok"], json!(true), "{result}");
    assert_eq!(result["exitCode"], json!(0), "{result}");
    assert_eq!(result["runtime"], json!("python"));
    assert_eq!(result["resourceCount"], json!(2));
    let run_path = workspace_path.join(result["runDirectory"].as_str().expect("run directory"));
    let receipt: Value =
        serde_json::from_str(result["content"].as_str().expect("skill output").trim())
            .expect("authoring receipt JSON");
    assert_eq!(receipt["format"], json!("zpet-authoring-output"));
    assert_eq!(receipt["ok"], json!(true));
    assert_eq!(receipt["canonicalValidation"], json!("passed"));
    assert_eq!(receipt["metadata"]["name"], json!("集成测试宠物"));
    assert_eq!(receipt["metadata"]["version"], json!("1.0.0"));
    assert_eq!(receipt["assetCount"], json!(1));
    assert!(receipt["routeCount"].is_number());
    assert!(run_path.join("package.zpet").is_file());
    assert!(run_path.join("package.report.json").is_file());
    assert_eq!(receipt["projectPath"], json!("project"));
    let export = run_path.join(receipt["exportPath"].as_str().expect("versioned export"));
    assert_eq!(
        export.file_name().unwrap().to_string_lossy(),
        "集成测试宠物-v1.0.0.zpet"
    );
    assert_eq!(
        std::fs::read(export).unwrap(),
        std::fs::read(run_path.join("package.zpet")).unwrap()
    );
    for path in [
        "README.md",
        "planning/README.md",
        "records/制作记录.md",
        "authoring.json",
    ] {
        assert!(run_path.join("project").join(path).is_file(), "{path}");
    }
    let historical_path = run_path.join("project/assets/source").join(&input_name);
    let current_path = run_path.join("project/picture").join(&input_name);
    assert!(historical_path.is_file());
    assert!(current_path.is_file());
    assert!(
        run_path
            .join(&input_relative)
            .to_string_lossy()
            .encode_utf16()
            .count()
            > 260
    );
    assert!(historical_path.to_string_lossy().encode_utf16().count() > 260);
    let current: Value =
        serde_json::from_slice(&std::fs::read(run_path.join("project/authoring.json")).unwrap())
            .unwrap();
    assert_eq!(
        current["images"]["idle"],
        json!(format!("picture/{input_name}"))
    );
    let historical = std::fs::read(&historical_path).unwrap();
    std::fs::write(&current_path, b"edited current picture").unwrap();
    assert_eq!(std::fs::read(&historical_path).unwrap(), historical);
    assert!(run_path.join("run-manifest.json").is_file());
    assert!(!run_path.join(".zpet-authoring-config.json").exists());
    assert!(ParsedAppTool::new(
        "suite_package_select",
        &json!({"path": run_path.join("package.zpet").to_string_lossy()})
    )
    .is_ok());
    assert!(valid_result("skill_run", &result));
}

/// 工程模式（ZP-2026-0181）：组包脚本把可编辑工程就地写进创作工程，已有文件不覆盖，
/// 同一版本只导出一次；续作直接读工程里的配置与当前图片。
#[tokio::test]
async fn managed_authoring_skill_builds_into_the_creative_project_in_place() {
    use base64::Engine;

    let Some(python) = checkout_python() else {
        return;
    };
    let Some(node) = checkout_node() else {
        return;
    };
    let components = crate::commands::authoring_component::root().expect("authoring components");
    assert_eq!(crate::commands::authoring_component::fact().status, "ready");
    let canonical_validator =
        crate::commands::authoring_component::canonical_validator().expect("canonical validator");
    let assembler = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../.agents/skills/zpet-character-production/scripts/assemble.py"
    ));
    let (temp, env, revision) = skill_run_fixture(Some(assembler));
    let skill_root = temp.path().join("builtin/zpet-character-production");
    std::fs::remove_file(skill_root.join("scripts/build.mjs")).expect("old entrypoint");
    std::fs::write(skill_root.join("scripts/assemble.py"), assembler)
        .expect("assembler entrypoint");

    let fixture = TaskFixture::new("project-run", "组包");
    let workspace = fixture.state().lock().unwrap().workspace.clone();
    super::super::layout::prepare_workspace(
        &workspace,
        super::super::layout::WorkspaceBinding::Shared,
    )
    .unwrap();
    let project_id = "集成测试宠物-ab12cd";
    let project = workspace.join("projects").join(project_id);
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("README.md"), "手写入口").unwrap();
    let png = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v6cAAAAASUVORK5CYII=")
        .expect("test PNG");
    std::fs::create_dir_all(workspace.join("authoring/inputs")).unwrap();
    std::fs::write(workspace.join("authoring/inputs/参考.png"), &png).unwrap();
    let authoring = skill_run::AuthoringRuntime {
        root: components,
        canonical_validator,
        node,
    };

    async fn build(
        env: &crate::commands::skills::SkillsEnv,
        python: &Path,
        authoring: &skill_run::AuthoringRuntime,
        state: &super::super::Shared,
        request: &skill_run::SkillRunRequest,
    ) -> Value {
        let snapshot = skill_run::prepare_project_snapshot(
            env,
            None,
            None,
            &state.lock().unwrap(),
            "project-run",
            request,
        )
        .unwrap();
        skill_run::run_prepared_with_executable(
            "python",
            python,
            snapshot,
            request,
            Some(authoring),
            || true,
        )
        .await
    }
    let record = |relative: &str| -> Value {
        serde_json::from_slice(&std::fs::read(project.join(relative)).unwrap()).unwrap()
    };

    // 首次：配置以分块给出，交接图作为输入。
    let config = json!({
        "format": "zpet-authoring-config",
        "version": 1,
        "metadata": {"name": "集成测试宠物", "version": "1.0.0"},
        "images": {"idle": "inputs/参考.png"}
    })
    .to_string();
    let mut first = skill_run_request(&revision, "scripts/assemble.py", &[]);
    first.runtime = Some("python".to_owned());
    first.project = Some(project_id.to_owned());
    first.inputs = vec!["authoring/inputs/参考.png".to_owned()];
    first.args = vec!["--config-chunk".to_owned(), config.clone()];
    let result = build(&env, &python, &authoring, &fixture.state(), &first).await;
    assert_eq!(result["ok"], json!(true), "{result}");
    assert_eq!(result["exitCode"], json!(0), "{result}");
    assert_eq!(result["projectPath"], format!("projects/{project_id}"));
    assert!(valid_result("skill_run", &result), "{result}");
    for path in [
        "authoring.json",
        "picture/参考.png",
        "assets/source/参考.png",
        "records/制作记录.md",
        "planning/README.md",
        "exports/集成测试宠物-v1.0.0.zpet",
        "exports/集成测试宠物-v1.0.0.zpet.report.json",
    ] {
        assert!(project.join(path).is_file(), "{path}");
    }
    // 手写的入口不被覆盖；工程记录与索引登记这次导出。
    assert_eq!(
        std::fs::read_to_string(project.join("README.md")).unwrap(),
        "手写入口"
    );
    let stored = record("authoring.json");
    assert_eq!(stored["images"]["idle"], json!("picture/参考.png"));
    let state = record("project.json");
    assert_eq!(state["currentVersion"], json!("1.0.0"));
    assert_eq!(state["status"], json!("现役"));
    assert_eq!(state["lastStage"], json!("已导出 v1.0.0"));
    assert_eq!(
        state["exports"][0]["path"],
        json!("exports/集成测试宠物-v1.0.0.zpet")
    );
    let index = std::fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
    assert!(
        index.contains(&format!(
            "| 集成测试宠物 | 现役 | v1.0.0 | 已导出 v1.0.0 | projects/{project_id}/README.md |"
        )),
        "{index}"
    );
    let receipt: Value = serde_json::from_str(result["content"].as_str().unwrap().trim()).unwrap();
    assert_eq!(
        receipt["exportPath"],
        json!(format!(
            "../../projects/{project_id}/exports/集成测试宠物-v1.0.0.zpet"
        ))
    );
    let exported = std::fs::read(project.join("exports/集成测试宠物-v1.0.0.zpet")).unwrap();

    // 同一版本再跑：拒绝，不覆盖已有导出。
    let again = build(&env, &python, &authoring, &fixture.state(), &first).await;
    assert_eq!(again["exitCode"], json!(1), "{again}");
    assert!(again["content"].as_str().unwrap().contains("output-exists"));
    assert!(valid_result("skill_run", &again));
    assert_eq!(
        std::fs::read(project.join("exports/集成测试宠物-v1.0.0.zpet")).unwrap(),
        exported
    );
    // 与工程配置不一致的分块：冲突，不猜测以谁为准。
    let mut conflict = first.clone();
    conflict.args = vec![
        "--config-chunk".to_owned(),
        config.replace("\"1.0.0\"", "\"2.0.0\""),
    ];
    let conflicted = build(&env, &python, &authoring, &fixture.state(), &conflict).await;
    assert!(
        conflicted["content"]
            .as_str()
            .unwrap()
            .contains("project-config-conflict"),
        "{conflicted}"
    );

    // 续作：改工程里的版本号，输入直接引用工程里的当前图片，不再传配置。
    std::fs::write(
        project.join("authoring.json"),
        serde_json::to_vec_pretty(&json!({
            "format": "zpet-authoring-config", "version": 1,
            "metadata": {"name": "集成测试宠物", "version": "1.1.0"},
            "images": {"idle": "picture/参考.png"}
        }))
        .unwrap(),
    )
    .unwrap();
    let mut next = skill_run_request(&revision, "scripts/assemble.py", &[]);
    next.runtime = Some("python".to_owned());
    next.project = Some(project_id.to_owned());
    next.inputs = vec![format!("projects/{project_id}/picture/参考.png")];
    let result = build(&env, &python, &authoring, &fixture.state(), &next).await;
    assert_eq!(result["exitCode"], json!(0), "{result}");
    assert!(project.join("exports/集成测试宠物-v1.1.0.zpet").is_file());
    assert_eq!(
        std::fs::read(project.join("exports/集成测试宠物-v1.0.0.zpet")).unwrap(),
        exported
    );
    let state = record("project.json");
    assert_eq!(state["currentVersion"], json!("1.1.0"));
    assert_eq!(state["exports"].as_array().unwrap().len(), 2);
    assert_eq!(
        std::fs::read_to_string(project.join("records/制作记录.md"))
            .unwrap()
            .matches("导出 集成测试宠物-v")
            .count(),
        2
    );
    // 工程之外的工作区文件仍然不能作为输入。
    std::fs::write(workspace.join("笔记.md"), "not an input").unwrap();
    assert!(ParsedAppTool::new(
        "skill_run",
        &json!({"skillId":"builtin/x","revision":"a".repeat(64),"entrypoint":"scripts/a.py","inputs":["笔记.md"],"project":project_id})
    )
    .is_err());
    assert!(ParsedAppTool::new(
        "skill_run",
        &json!({"skillId":"builtin/x","revision":"a".repeat(64),"entrypoint":"scripts/a.py","inputs":["projects/别的工程/picture/a.png"],"project":project_id})
    )
    .is_ok());
    let escaped = skill_run::prepare_project_snapshot(
        &env,
        None,
        None,
        &fixture.state().lock().unwrap(),
        "project-run",
        &skill_run::SkillRunRequest {
            inputs: vec!["projects/别的工程/picture/a.png".to_owned()],
            ..next.clone()
        },
    )
    .err();
    assert_eq!(escaped.as_deref(), Some("input-not-found"));
}

#[tokio::test]
async fn managed_authoring_skill_exports_explicit_assets_and_rejects_external_asset_paths() {
    use base64::Engine;

    let Some(python) = checkout_python() else {
        return;
    };
    let Some(node) = checkout_node() else {
        return;
    };
    let components = crate::commands::authoring_component::root().expect("authoring components");
    assert_eq!(crate::commands::authoring_component::fact().status, "ready");
    let authoring = skill_run::AuthoringRuntime {
        root: components,
        canonical_validator: crate::commands::authoring_component::canonical_validator()
            .expect("canonical validator"),
        node,
    };
    let assembler = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../.agents/skills/zpet-character-production/scripts/assemble.py"
    ));
    let (temp, env, revision) = skill_run_fixture(Some(assembler));
    let skill_root = temp.path().join("builtin/zpet-character-production");
    std::fs::remove_file(skill_root.join("scripts/build.mjs")).unwrap();
    std::fs::write(skill_root.join("scripts/assemble.py"), assembler).unwrap();
    let workspace = tempfile::tempdir().unwrap();
    let inputs = workspace.path().join("authoring/inputs");
    std::fs::create_dir_all(&inputs).unwrap();
    let png = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v6cAAAAASUVORK5CYII=")
        .unwrap();
    std::fs::write(inputs.join("idle.png"), &png).unwrap();
    let external = temp.path().join("outside.png");
    std::fs::write(&external, &png).unwrap();
    let config = json!({
        "format": "zpet-authoring-config", "version": 1,
        "metadata": {"name": "显式素材测试", "version": "1.2.3"},
        "assets": {"idle-source": "inputs/idle.png"},
        "actionGroups": [{
            "id": "idle", "display": {"name": "待机"},
            "behavior": {"stateGroupId": "idle"},
            "visual": {"slotRef": "idle", "materials": [{"id": "idle", "assetId": "idle-source"}]}
        }]
    });
    let mut request = skill_run_request(&revision, "scripts/assemble.py", &[]);
    request.runtime = Some("python".to_owned());
    request.inputs = vec!["authoring/inputs/idle.png".to_owned()];
    for asset_path in [
        "inputs/idle.png".to_owned(),
        external.to_string_lossy().into_owned(),
        "inputs/../outside.png".to_owned(),
        "../inputs/idle.png".to_owned(),
    ] {
        let mut config = config.clone();
        config["assets"]["idle-source"] = json!(asset_path);
        request.args = vec!["--config-chunk".to_owned(), config.to_string()];
        let result = skill_run::run_with_executable_and_authoring(
            "python",
            &python,
            &env,
            None,
            workspace.path(),
            &request,
            Some(&authoring),
            || true,
        )
        .await;
        assert_eq!(result["ok"], json!(true), "{result}");
        let run = workspace
            .path()
            .join(result["runDirectory"].as_str().unwrap());
        let receipt: Value =
            serde_json::from_str(result["content"].as_str().unwrap().trim()).unwrap();
        if asset_path == "inputs/idle.png" {
            assert_eq!(result["exitCode"], json!(0), "{result}");
            assert_eq!(receipt["canonicalValidation"], json!("passed"));
            let current: Value =
                serde_json::from_slice(&std::fs::read(run.join("project/authoring.json")).unwrap())
                    .unwrap();
            assert_eq!(current["assets"]["idle-source"], json!("picture/idle.png"));
            assert_eq!(
                std::fs::read(run.join("project/assets/source/idle.png")).unwrap(),
                png
            );
            assert!(run
                .join("project/exports/显式素材测试-v1.2.3.zpet")
                .is_file());
        } else {
            assert_eq!(result["exitCode"], json!(1), "{result}");
            assert_eq!(
                receipt["code"],
                json!("image-path-out-of-scope"),
                "{receipt}"
            );
            assert!(!run.join("package.zpet").exists());
            assert!(!run.join("project").exists());
            assert!(!run.join(".zpet-authoring-config.json").exists());
        }
    }
    assert_eq!(std::fs::read(external).unwrap(), png);
}

#[tokio::test]
async fn skill_run_reports_unusable_managed_python_and_timeouts() {
    let (_temp, env, revision) = skill_run_fixture(None);
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let mut request = skill_run_request(&revision, "scripts/build.mjs", &[]);
    request.runtime = Some("python".to_owned());
    let result = skill_run::run(&env, None, workspace.path(), &request, || true).await;
    if checkout_python().is_some() {
        // Delivered: the real interpreter runs the JavaScript entrypoint and
        // reports its own failure as exit data, not as a broker error.
        assert_eq!(result["ok"], json!(true), "{result}");
        assert_ne!(result["exitCode"], json!(0));
    } else {
        // Not delivered: an honest missing code, never a system interpreter.
        assert_eq!(
            result,
            json!({"ok": false, "code": "managed-python-missing"})
        );
    }

    let Some(node) = checkout_node() else {
        return;
    };
    let sleeper = r#"import { setTimeout } from "node:timers";
setTimeout(() => console.log("late"), 30_000);
"#;
    let (_temp, env, revision) = skill_run_fixture(Some(sleeper));
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let mut request = skill_run_request(&revision, "scripts/build.mjs", &[]);
    request.timeout_secs = 1;
    let result = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        None,
        workspace.path(),
        &request,
        || true,
    )
    .await;
    assert_eq!(result, json!({"ok": false, "code": "command-timeout"}));
}

#[tokio::test]
async fn skill_run_stops_when_the_task_stops_living() {
    let Some(node) = checkout_node() else {
        return;
    };
    let sleeper = r#"import { setTimeout } from "node:timers";
setTimeout(() => console.log("late"), 30_000);
"#;
    let (_temp, env, revision) = skill_run_fixture(Some(sleeper));
    let workspace = tempfile::tempdir_in(std::env::temp_dir()).expect("workspace");
    let request = skill_run_request(&revision, "scripts/build.mjs", &[]);
    let live = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
    let flag = live.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        flag.store(false, std::sync::atomic::Ordering::SeqCst);
    });
    let result = skill_run::run_with_executable(
        "node",
        &node,
        &env,
        None,
        workspace.path(),
        &request,
        || live.load(std::sync::atomic::Ordering::SeqCst),
    )
    .await;
    assert_eq!(result, json!({"ok": false, "code": "cancelled"}));
}

struct InboxFixture(PathBuf);

impl InboxFixture {
    fn new() -> Self {
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-inbox-test-{}-{:x}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("workspace")).unwrap();
        Self(root.join("workspace"))
    }
    fn workspace(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for InboxFixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(self.0.parent().unwrap());
    }
}

#[test]
fn inbox_deliver_status_verify_and_receipt_roundtrip() {
    let fixture = InboxFixture::new();
    let workspace = fixture.workspace();
    let package = workspace.parent().unwrap().join("source.zpet");
    std::fs::write(&package, b"fixture-package-bytes").unwrap();

    let request = inbox::deliver(workspace, &package).unwrap();
    assert_eq!(request.source_kind, "zpet");
    assert_eq!(request.payload_bytes, "fixture-package-bytes".len() as u64);
    assert_eq!(request.payload_sha256.len(), 64);
    assert_eq!(request.request_id.len(), 20);
    assert!(request.operation_id.starts_with("op-"));

    // request.json is the ready marker; status reports it as delivered.
    assert!(inbox::read_request(workspace, &request.request_id).is_ok());
    let statuses = inbox::status(workspace);
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].request_id, request.request_id);
    assert_eq!(statuses[0].status, "delivered");
    assert!(statuses[0].ready);

    // Payload verification binds the delivered bytes.
    let payload = inbox::verify_payload(workspace, &request).unwrap();
    assert!(payload.ends_with("payload.zpet"));

    // Tampering with the payload must break verification.
    std::fs::write(
        workspace
            .join("inbox")
            .join(&request.request_id)
            .join("payload.zpet"),
        b"swapped-bytes",
    )
    .unwrap();
    assert!(inbox::verify_payload(workspace, &request).is_err());

    // Receipts persist low-sensitive outcomes and stay readable.
    inbox::write_receipt(
        workspace,
        &request.request_id,
        "failed",
        "install rejected",
        Some("invalid-manifest".into()),
        None,
        Some("Re-check the package manifest and retry the import.".into()),
    )
    .unwrap();
    let receipt = inbox::read_receipt(workspace, &request.request_id).unwrap();
    assert_eq!(receipt.status, "failed");
    assert_eq!(receipt.error_code.as_deref(), Some("invalid-manifest"));
    assert_eq!(receipt.operation_id, request.operation_id);
    let statuses = inbox::status(workspace);
    assert_eq!(statuses[0].status, "failed");
}

#[test]
fn inbox_rejects_symlinks_wrong_extensions_and_unknown_requests() {
    let fixture = InboxFixture::new();
    let workspace = fixture.workspace();
    let side = workspace.parent().unwrap().join("real.zpet");
    std::fs::write(&side, b"bytes").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&side, workspace.parent().unwrap().join("link.zpet")).unwrap();
    #[cfg(unix)]
    assert!(inbox::deliver(workspace, &workspace.parent().unwrap().join("link.zpet")).is_err());

    let text = workspace.parent().unwrap().join("package.txt");
    std::fs::write(&text, b"nope").unwrap();
    assert!(inbox::deliver(workspace, &text).is_err());
    assert!(inbox::deliver(workspace, &workspace.parent().unwrap().join("missing.zpet")).is_err());
    assert!(inbox::read_request(workspace, "req-missing").is_err());
    assert!(inbox::read_request(workspace, "../escape").is_err());
    assert!(inbox::status(workspace).is_empty());
}

// ---- Task-level authorization of application tools ----

use super::super::{begin_task_at, TaskGuard};
use crate::commands::preferences::{
    CommitOutcome, CommitRequest, InitializeDefaultOutcome, InitializeDefaultRequest, LoadStatus,
    PreferencesMutationIdentity, PreferencesStore,
};
use std::path::PathBuf;
use std::sync::mpsc;

struct TaskFixture {
    root: PathBuf,
    preferences_root: PathBuf,
    guard: Option<TaskGuard>,
}

impl TaskFixture {
    fn new(id: &str, request: &str) -> Self {
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-app-tool-task-{id}-{pid}-{nanos:x}",
            pid = std::process::id(),
            nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let preferences_root = root.join("preferences");
        let store = PreferencesStore::new(&preferences_root);
        let initial = json!({
            "dividerPercent": 50,
            "suiteLibrary": {
                "activeSuiteId": "pet-1",
                "suites": [
                    {"id": "pet-1", "name": "测试桌宠"},
                    {"id": "firefly", "name": "萤火"},
                    {"id": "pet-other", "name": "另一只"}
                ]
            }
        });
        assert!(matches!(
            store.initialize_default(&InitializeDefaultRequest {
                install_preferences: &initial,
            }),
            InitializeDefaultOutcome::Ready { .. }
        ));
        Self {
            guard: Some(
                super::super::begin_task_at_with_chat_origin(
                    &root,
                    "pet-1",
                    id,
                    "pet-chat",
                    request,
                    None,
                    None,
                    Some(preferences_root.clone()),
                    None,
                )
                .unwrap(),
            ),
            root,
            preferences_root,
        }
    }
    fn guard(&mut self) -> &mut TaskGuard {
        self.guard.as_mut().unwrap()
    }
    fn state(&self) -> super::super::Shared {
        self.guard.as_ref().unwrap().state.clone()
    }
    fn snapshot_value(&self) -> Value {
        serde_json::to_value(super::super::test_snapshot(&self.root, "pet-1")).unwrap()
    }
    fn remove_suite(&self, suite_id: &str) {
        let store = PreferencesStore::new(&self.preferences_root);
        let (revision, mut preferences) = match store.load() {
            LoadStatus::Ready {
                revision,
                preferences,
            } => (revision, preferences),
            other => panic!("expected initialized preferences, got {other:?}"),
        };
        preferences["suiteLibrary"]["suites"]
            .as_array_mut()
            .unwrap()
            .retain(|suite| suite["id"].as_str() != Some(suite_id));
        if preferences["suiteLibrary"]["activeSuiteId"].as_str() == Some(suite_id) {
            if let Some(fallback_id) = preferences["suiteLibrary"]["suites"]
                .as_array()
                .and_then(|suites| {
                    suites
                        .iter()
                        .find(|suite| suite["id"].as_str() == Some("pet-other"))
                        .or_else(|| suites.first())
                })
                .and_then(|suite| suite["id"].as_str())
                .map(str::to_owned)
            {
                preferences["suiteLibrary"]["activeSuiteId"] = Value::String(fallback_id);
            }
        }
        let operation_id = format!("remove-{suite_id}");
        let outcome = store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: &operation_id,
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some(suite_id.into()),
                fingerprint: format!("remove-{suite_id}"),
            },
            next_preferences: &preferences,
        });
        assert!(
            matches!(outcome, CommitOutcome::Committed { .. }),
            "{outcome:?}"
        );
    }
    fn other_suite_guard(&self, id: &str) -> TaskGuard {
        super::super::begin_task_at_with_chat_origin(
            &self.root,
            "pet-other",
            id,
            "pet-chat",
            "检查另一只桌宠",
            None,
            None,
            Some(self.preferences_root.clone()),
            None,
        )
        .unwrap()
    }
}

impl Drop for TaskFixture {
    fn drop(&mut self) {
        if let Some(mut guard) = self.guard.take() {
            guard.finish("completed");
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[tokio::test]
async fn local_inbox_status_tool_executes_and_records_an_operation() {
    let mut fixture = TaskFixture::new("local-status", "看看收件箱");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let prepared = fixture
        .guard()
        .authorize_app_tool("inbox_status", &json!({}), &mut cancel)
        .await
        .unwrap();
    let result = prepared.execute_async(&mut cancel).await;
    assert_eq!(result["ok"], true);
    assert_eq!(result["code"], "ok");
    assert!(result["requests"].is_array());
    let operations = fixture.snapshot_value()["tasks"][0]["operations"]
        .as_array()
        .unwrap()
        .clone();
    assert!(operations
        .iter()
        .any(|operation| operation["tool"] == "inbox_status" && operation["ok"] == true));
}

#[tokio::test]
async fn deleted_suite_local_completion_is_audited_but_not_returned_or_resumed() {
    let mut fixture = TaskFixture::new("local-late-delete", "执行本地工具");
    let state = fixture.state();
    let (started_tx, started_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let mut prepared = fixture
        .guard()
        .authorize_app_tool("inbox_status", &json!({}), &mut cancel)
        .await
        .unwrap();
    prepared.plan = super::AppToolPlan::Local(super::LocalExecution::TestGate {
        started: started_tx,
        release: release_rx,
    });
    let job = std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let (_send, mut cancel) = tokio::sync::watch::channel(false);
        runtime.block_on(prepared.execute_async(&mut cancel))
    });
    started_rx
        .recv_timeout(std::time::Duration::from_secs(2))
        .unwrap();

    fixture.remove_suite("pet-1");
    release_tx
        .send(json!({"ok": true, "code": "ok", "requests": []}))
        .unwrap();
    let result = job.join().unwrap();
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "suite-removed");
    let locked = state.lock().unwrap();
    let task = locked
        .tasks
        .iter()
        .find(|task| task.id == "local-late-delete")
        .unwrap();
    assert_eq!(task.status, "cancelled");
    assert_eq!(task.operations.len(), 1);
    assert_eq!(task.operations[0].code, "ok");
    assert!(task.operations[0].ok);
}

fn successful_audit_result(tool: &str) -> Value {
    let payload = match tool {
        "memory" => {
            json!({"content": "private-memory-marker", "revision": 6, "used": 21, "limit": 4000})
        }
        "app_list_capabilities" => {
            json!({"toolVersion": 7, "appVersion": "test", "platform": "darwin", "capabilities": []})
        }
        "app_explain_workflow" => {
            json!({"workflow": "import-pet-package", "steps": ["raw-step-marker"]})
        }
        "suite_list" => json!({"suites": [{"name": "private-suite-marker"}]}),
        "ai_connection_list" => {
            json!({"connections": [{
                "connectionId": "provider-connection-marker",
                "name": "private-connection-marker",
                "provider": "openai-compatible",
                "defaultModel": "model-marker",
                "credentialPresent": true,
                "available": true,
                "reason": null
            }]})
        }
        "inbox_status" => json!({"requests": [{"payloadPath": "/private/payload-marker"}]}),
        "suite_package_select" | "pet_hatch_prepare_install" => {
            json!({"requestId": "req-1", "sourceKind": "zpet", "payloadBytes": 42, "payloadSha256": "a".repeat(64)})
        }
        "suite_package_inspect" => {
            json!({"requestId": "req-1", "packageName": "小宠", "packageId": "package-1", "author": "author-marker", "version": "1", "assetCount": 2, "routeCount": 3, "personaSummary": "private-persona-marker", "interactionOrigin": null, "interactionRoutes": [], "warnings": ["raw-warning-marker"]})
        }
        "suite_package_preview_install" => {
            json!({"requestId": "req-1", "suiteId": null, "suiteName": "小宠", "assetCount": 2, "routeCount": 3, "personaImported": true, "knowledgeSkillImported": true, "interactionOrigin": null, "interactionRoutes": [], "risks": ["raw-risk-marker"]})
        }
        "suite_package_install" => {
            json!({"operationId": "op-1", "requestId": "req-1", "status": "committed", "suiteId": "suite-1", "suiteName": "小宠", "assetCount": 2})
        }
        "suite_package_upgrade" | "suite_package_restore" => {
            json!({"operationId": "op-1", "operationKind": if tool == "suite_package_upgrade" { "upgrade" } else { "restore" }, "requestId": if tool == "suite_package_restore" { Value::Null } else { json!("req-1") }, "status": "committed", "suiteId": "suite-1", "suiteName": "小宠", "assetCount": 2})
        }
        "suite_activate" => json!({"suiteId": "firefly", "previousSuiteId": "old-suite-marker"}),
        "skills_list" => {
            json!({"externalDiscovery": false, "skills": [{"skillId": "builtin/guide", "name": "guide", "description": "private-description-marker", "sourceKind": "builtin", "diagnostic": "ready", "hasScripts": false}], "sources": [{"path": "/private/source-marker"}]})
        }
        "skills_load" => {
            json!({"skillId": "builtin/zpet-guide", "name": "zpet-guide", "description": "private-description-marker", "sourceKind": "builtin", "diagnostic": "ready", "fingerprint": "a".repeat(64), "body": "private-body-marker-界", "bodyTruncated": true, "nextOffset": 23})
        }
        "skills_read_reference" => {
            json!({"skillId": "builtin/zpet-guide", "path": "references/app-operations.md", "fingerprint": "a".repeat(64), "hash": "b".repeat(64), "content": "private-content-marker-界", "totalLines": 8, "nextOffset": 2, "truncated": true})
        }
        "skills_set_external_discovery" => json!({"externalDiscovery": true}),
        "pet_hatch_start" | "pet_hatch_retry" => {
            json!({"taskId": "hatch-abc123", "status": "queued", "phase": "prepare", "petName": "小宠"})
        }
        "pet_hatch_status" | "pet_hatch_cancel" => {
            json!({"task": {"taskId": "hatch-abc123", "status": if tool == "pet_hatch_cancel" { "cancelled" } else { "running" }, "phase": "generate", "petName": "小宠", "progress": {"prompt": "private-progress-marker"}, "failure": {"message": "private-failure-marker"}, "artifact": {"path": "/private/artifact-marker"}}})
        }
        "authoring_check" => {
            json!({"readinessVersion": 4, "phases": [
                {"phase": "skill", "status": "ready", "skillId": "builtin/zpet-character-production", "fingerprint": "a".repeat(64)},
                {"phase": "runtime-managed-python", "status": "ready", "version": "3.12.16"},
                {"phase": "runtime-node", "status": "ready", "version": "v24.21.0", "source": "bundled"},
                {"phase": "authoring-component", "status": "missing", "component": "zpet-v2-assembler", "version": null},
                {"phase": "image-input", "status": "ready"},
                {"phase": "image-provider", "status": "not-configured", "credentialPresent": false},
            ]})
        }
        "skill_run" => {
            json!({"skillId": "builtin/zpet-character-production", "revision": "a".repeat(64), "runtime": "node", "entrypoint": "scripts/build.mjs", "runDirectory": "authoring/zpet-character-production-aaaaaaaa", "exitCode": 0, "durationMs": 1200, "content": "生成完成", "truncated": false, "resourceCount": 2})
        }
        "suite_package_status" => {
            json!({"operationId": "op-1", "status": "committed", "suiteId": "suite-1", "suiteName": "小宠", "assetCount": 2, "errorCode": null, "updatedAt": 1_760_000_000_000u64})
        }
        "authoring_attach_image" => {
            json!({"attachmentId": "attachment-1", "artifactPath": "authoring/inputs/attachment-1.png", "sha256": "a".repeat(64), "bytes": 9, "mediaType": "image/png"})
        }
        _ => panic!("missing audit result for {tool}"),
    };
    let mut result = json!({"ok": true, "code": "ok"});
    result
        .as_object_mut()
        .unwrap()
        .extend(payload.as_object().unwrap().clone());
    assert!(valid_result(tool, &result), "invalid audit fixture: {tool}");
    result
}

#[test]
fn every_app_tool_persists_only_whitelisted_bounded_summary_facts() {
    let fixture = TaskFixture::new("all-app-audits", "检查操作摘要");
    let expected = [
        json!({"itemCount": 0}),
        json!({"target": "import-pet-package", "itemCount": 1}),
        json!({"itemCount": 1}),
        json!({"itemCount": 1}),
        json!({"itemCount": 1}),
        json!({"target": "req-1", "sourceKind": "zpet"}),
        json!({"target": "小宠", "assetCount": 2, "routeCount": 3}),
        json!({"target": "小宠", "assetCount": 2, "routeCount": 3}),
        json!({"target": "小宠", "assetCount": 2, "status": "committed"}),
        json!({"target": "小宠", "assetCount": 2, "status": "committed"}),
        json!({"target": "小宠", "assetCount": 2, "status": "committed"}),
        json!({"target": "firefly"}),
        json!({"itemCount": 1, "externalDiscovery": false}),
        json!({"target": "zpet-guide", "sourceKind": "builtin", "truncated": true}),
        json!({"target": "builtin/zpet-guide", "truncated": true}),
        json!({"externalDiscovery": true}),
        json!({"target": "小宠", "status": "queued"}),
        json!({"target": "小宠", "status": "running"}),
        json!({"target": "小宠", "status": "cancelled"}),
        json!({"target": "小宠", "status": "queued"}),
        json!({"target": "hatch-abc123", "sourceKind": "zpet"}),
        json!({"itemCount": 6}),
        json!({"target": "builtin/zpet-character-production", "itemCount": 2, "truncated": false, "status": "0"}),
        json!({"target": "op-1", "status": "committed"}),
        json!({"target": "attachment-1", "itemCount": 9}),
        json!({"memoryOperation": "read", "memoryRevision": 6, "itemCount": 21}),
    ];
    assert_eq!(expected.len(), APP_TOOL_NAMES.len());
    for (index, tool) in APP_TOOL_NAMES.iter().enumerate() {
        let parsed = ParsedAppTool::new(tool, &arguments(tool)).unwrap();
        let result = successful_audit_result(tool);
        assert_eq!(
            record_app_result(
                &fixture.state(),
                "all-app-audits",
                tool,
                &format!("op-{index}"),
                &parsed.audit_context(),
                result.clone()
            ),
            result
        );
    }
    let snapshot = fixture.snapshot_value();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), APP_TOOL_NAMES.len());
    for ((operation, tool), expected) in operations.iter().zip(APP_TOOL_NAMES).zip(expected) {
        assert_eq!(operation["summary"], expected, "tool {tool}");
        assert!(
            !operation.to_string().contains("marker"),
            "private result leaked: {tool}"
        );
        assert!(
            !operation.to_string().contains("/private/"),
            "private path leaked: {tool}"
        );
    }
    assert_eq!(operations[13]["bytes"], "private-body-marker-界".len());
    assert_eq!(operations[14]["bytes"], "private-content-marker-界".len());
    let directory = fixture.state().lock().unwrap().directory.clone();
    super::super::registry().lock().unwrap().remove(&directory);
    let reopened = fixture.snapshot_value();
    assert_eq!(
        reopened["tasks"][0]["operations"],
        snapshot["tasks"][0]["operations"]
    );

    // Old state files remain readable, including summaries with omitted fields.
    let state_path = directory.join("state.json");
    let mut legacy: Value = serde_json::from_slice(&std::fs::read(&state_path).unwrap()).unwrap();
    for operation in legacy["tasks"][0]["operations"].as_array_mut().unwrap() {
        operation.as_object_mut().unwrap().remove("summary");
    }
    std::fs::write(&state_path, serde_json::to_vec(&legacy).unwrap()).unwrap();
    super::super::registry().lock().unwrap().remove(&directory);
    let old_snapshot = fixture.snapshot_value();
    assert_eq!(
        old_snapshot["tasks"][0]["operations"]
            .as_array()
            .unwrap()
            .len(),
        APP_TOOL_NAMES.len()
    );
    assert!(old_snapshot["tasks"][0]["operations"][0]
        .get("summary")
        .is_none());
    let partial: super::super::OperationSummary =
        serde_json::from_value(json!({"itemCount": 0})).unwrap();
    assert_eq!(partial.item_count, Some(0));
    assert!(partial.target.is_none());
}

#[test]
fn app_audit_rejects_unbounded_labels_unknown_enums_and_unsuccessful_result_facts() {
    for (tool, field, value) in [
        ("suite_package_install", "suiteName", json!("x".repeat(201))),
        (
            "suite_package_install",
            "suiteName",
            json!("/private/path-marker"),
        ),
        (
            "suite_package_install",
            "suiteName",
            json!("name\nsecret-marker"),
        ),
        (
            "suite_package_install",
            "suiteName",
            json!("\u{202e}secret-marker"),
        ),
        ("skills_load", "sourceKind", json!("private-source-marker")),
        ("pet_hatch_start", "status", json!("private-status-marker")),
    ] {
        let context = ParsedAppTool::new(tool, &arguments(tool))
            .unwrap()
            .audit_context();
        let mut result = successful_audit_result(tool);
        result[field] = value;
        let summary = app_operation_summary(tool, &context, &result).unwrap();
        let text = serde_json::to_string(&summary).unwrap();
        assert!(!text.contains("marker"));
        assert!(!text.contains(&"x".repeat(201)));
    }
    for tool in APP_TOOL_NAMES {
        let context = ParsedAppTool::new(tool, &arguments(tool))
            .unwrap()
            .audit_context();
        for code in ["cancelled", "user-denied", "io-error"] {
            let result = json!({"ok": false, "code": code, "body": "private-body-marker", "externalDiscovery": true, "assetCount": 99});
            assert_eq!(
                app_operation_summary(tool, &context, &result),
                nonempty_summary(context.summary.clone()),
                "tool {tool}, code {code}"
            );
        }
    }
}

#[test]
fn every_app_tool_failure_and_cancellation_record_only_validated_call_facts() {
    // Each task keeps at most MAX_OPERATIONS entries, so the matrix runs in
    // bounded batches instead of pushing every tool x code into one task.
    for (batch, tools) in APP_TOOL_NAMES.chunks(8).enumerate() {
        let task_id = format!("app-failure-audits-{batch}");
        let fixture = TaskFixture::new(&task_id, "检查失败操作");
        for tool in tools {
            let context = ParsedAppTool::new(tool, &arguments(tool))
                .unwrap()
                .audit_context();
            for code in ["cancelled", "user-denied", "io-error"] {
                // A failure never gets to import apparent result metadata, even
                // when an internal producer accidentally includes extra fields.
                let result = json!({"ok": false, "code": code, "body": "private-body-marker", "payloadBytes": 99, "sourceKind": "global", "status": "running", "assetCount": 99});
                record_app_result(
                    &fixture.state(),
                    &task_id,
                    tool,
                    &format!("{tool}-{code}"),
                    &context,
                    result,
                );
                let state = fixture.state();
                let locked = state.lock().unwrap();
                let operation = locked.tasks[0].operations.last().unwrap();
                assert_eq!(operation.summary, nonempty_summary(context.summary.clone()));
                assert_eq!(operation.skill_id, context.skill_id);
                assert_eq!(operation.reference_path, context.reference_path);
                assert_eq!(operation.code, code);
                assert!(!operation.ok);
                assert!(operation.bytes.is_none());
                assert!(operation.fingerprint.is_none());
                assert!(operation.hash.is_none());
                assert!(!serde_json::to_string(operation).unwrap().contains("marker"));
            }
        }
        assert_eq!(
            fixture.snapshot_value()["tasks"][0]["operations"]
                .as_array()
                .unwrap()
                .len(),
            tools.len() * 3
        );
    }
}

#[tokio::test]
async fn skill_load_audit_retains_identity_on_success_failure_cancel_and_rejection() {
    let mut fixture = TaskFixture::new("skill-load-audit", "读取 Skill");
    let builtin = fixture.root.join("builtin");
    std::fs::create_dir_all(builtin.join("guide")).unwrap();
    std::fs::write(
        builtin.join("guide/SKILL.md"),
        "---\nname: guide\ndescription: A guide.\n---\nprivate-load-body-marker-界\n",
    )
    .unwrap();
    let skills_root = fixture.root.join("skills");
    fixture
        .guard()
        .set_test_skills_env(crate::commands::skills::SkillsEnv {
            root: skills_root,
            builtin_root: Some(builtin.clone()),
            global_roots: Vec::new(),
        });
    let (send, mut cancel) = tokio::sync::watch::channel(false);
    let args = json!({"skillId": "builtin/guide"});
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_load", &args, &mut cancel)
        .await
        .unwrap();
    let success = prepared.execute_async(&mut cancel).await;
    assert_eq!(success["ok"], true);
    std::fs::remove_file(builtin.join("guide/SKILL.md")).unwrap();
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_load", &args, &mut cancel)
        .await
        .unwrap();
    let failed = prepared.execute_async(&mut cancel).await;
    assert_eq!(failed["ok"], false);
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_load", &args, &mut cancel)
        .await
        .unwrap();
    send.send(true).unwrap();
    assert_eq!(
        prepared.execute_async(&mut cancel).await["code"],
        "cancelled"
    );
    assert!(fixture
        .guard()
        .authorize_app_tool("skills_load", &args, &mut cancel)
        .await
        .is_err());
    assert!(fixture
        .guard()
        .authorize_app_tool(
            "skills_load",
            &json!({"skillId": "private/../unsafe-marker"}),
            &mut cancel
        )
        .await
        .is_err());
    let snapshot = fixture.snapshot_value();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 5);
    for operation in &operations[..4] {
        assert_eq!(operation["skillId"], "builtin/guide");
        assert!(operation["path"].as_str().unwrap().is_empty());
        assert!(!operation.to_string().contains("private-load-body-marker"));
    }
    assert_eq!(
        operations[0]["summary"],
        json!({"target": "guide", "sourceKind": "builtin", "truncated": false})
    );
    assert_eq!(
        operations[0]["bytes"],
        success["body"].as_str().unwrap().len()
    );
    for operation in &operations[1..4] {
        assert_eq!(operation["summary"], json!({"target": "builtin/guide"}));
        assert!(operation["bytes"].is_null());
    }
    assert!(operations[4].get("skillId").is_none());
    assert!(operations[4].get("summary").is_none());
    assert!(!operations[4].to_string().contains("unsafe-marker"));
}

#[tokio::test]
async fn reference_audit_retains_validated_identity_on_success_failure_and_cancel() {
    let mut fixture = TaskFixture::new("reference-audit", "读取资料");
    let builtin = fixture.root.join("builtin");
    let reference_dir = builtin.join("guide/references");
    std::fs::create_dir_all(&reference_dir).unwrap();
    std::fs::write(
        builtin.join("guide/SKILL.md"),
        "---\nname: guide\ndescription: A guide.\n---\nEntry\n",
    )
    .unwrap();
    std::fs::write(reference_dir.join("notes.md"), "audit-body-marker-界\n").unwrap();
    let skills_root = fixture.root.join("skills");
    fixture
        .guard()
        .set_test_skills_env(crate::commands::skills::SkillsEnv {
            root: skills_root,
            builtin_root: Some(builtin),
            global_roots: Vec::new(),
        });
    let (send, mut cancel) = tokio::sync::watch::channel(false);
    let args = json!({"skillId": "builtin/guide", "path": "references/notes.md"});
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_read_reference", &args, &mut cancel)
        .await
        .unwrap();
    let success = prepared.execute_async(&mut cancel).await;
    assert_eq!(success["ok"], true);
    std::fs::remove_file(reference_dir.join("notes.md")).unwrap();
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_read_reference", &args, &mut cancel)
        .await
        .unwrap();
    let failed = prepared.execute_async(&mut cancel).await;
    assert_eq!(failed, json!({"ok": false, "code": "reference-not-found"}));
    let prepared = fixture
        .guard()
        .authorize_app_tool("skills_read_reference", &args, &mut cancel)
        .await
        .unwrap();
    send.send(true).unwrap();
    let cancelled = prepared.execute_async(&mut cancel).await;
    assert_eq!(cancelled, json!({"ok": false, "code": "cancelled"}));

    let snapshot = fixture.snapshot_value();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 3);
    for operation in operations {
        assert_eq!(operation["skillId"], "builtin/guide");
        assert_eq!(operation["path"], "references/notes.md");
        assert_eq!(operation["referencePath"], "references/notes.md");
        assert!(operation.get("content").is_none());
        assert!(operation.get("body").is_none());
        assert!(!operation.to_string().contains("audit-body-marker"));
    }
    assert_eq!(operations[0]["bytes"], "audit-body-marker-界\n".len());
    assert_eq!(operations[0]["fingerprint"], success["fingerprint"]);
    assert_eq!(operations[0]["hash"], success["hash"]);
    for operation in &operations[1..] {
        assert!(operation.get("fingerprint").is_none());
        assert!(operation.get("hash").is_none());
        assert!(operation["bytes"].is_null());
    }
}

#[tokio::test]
async fn reference_rejection_audit_accepts_only_validated_identity() {
    let mut fixture = TaskFixture::new("reference-rejection-audit", "读取资料");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let unsafe_args = json!({"skillId": "builtin/guide", "path": "references/../private.md"});
    assert!(fixture
        .guard()
        .authorize_app_tool("skills_read_reference", &unsafe_args, &mut cancel)
        .await
        .is_err());
    fixture
        .state()
        .lock()
        .unwrap()
        .active
        .get_mut("reference-rejection-audit")
        .unwrap()
        .app_tool_calls = max_app_tool_calls();
    let args = json!({"skillId": "builtin/guide", "path": "references/notes.md"});
    let Err(rejected) = fixture
        .guard()
        .authorize_app_tool("skills_read_reference", &args, &mut cancel)
        .await
    else {
        panic!("budget should reject the call");
    };
    assert_eq!(rejected["code"], "app-tool-budget-exceeded");
    let snapshot = fixture.snapshot_value();
    let operations = snapshot["tasks"][0]["operations"].as_array().unwrap();
    assert_eq!(operations.len(), 2);
    assert_eq!(operations[0]["path"], "");
    assert!(operations[0].get("skillId").is_none());
    assert!(operations[0].get("referencePath").is_none());
    assert!(!operations[0].to_string().contains("private.md"));
    assert_eq!(operations[1]["path"], "references/notes.md");
    assert_eq!(operations[1]["skillId"], "builtin/guide");
    assert_eq!(operations[1]["referencePath"], "references/notes.md");
    assert!(operations[1].get("fingerprint").is_none());
    assert!(operations[1].get("hash").is_none());
}

#[tokio::test]
async fn host_tool_parks_task_until_the_chat_window_resolves_it() {
    let mut fixture = TaskFixture::new("host-activate", "切换桌宠");
    let state = fixture.state();
    let (_send, cancel) = tokio::sync::watch::channel(false);
    let mut guard = fixture.guard.take().unwrap();
    let job = {
        let mut cancel = cancel.clone();
        tokio::spawn(async move {
            let prepared = guard
                .authorize_app_tool(
                    "suite_activate",
                    &json!({"suiteId": "firefly"}),
                    &mut cancel,
                )
                .await
                .unwrap();
            let result = prepared.execute_async(&mut cancel).await;
            (guard, result)
        })
    };
    // The task waits on the host with a serialized low-sensitive request.
    let host_request = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if let Some(request) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|task| task.host_request.clone())
            {
                return request;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(host_request.tool, "suite_activate");
    // ZP-2026-0183: switching is auto now, but the native resolve mechanics
    // (waiting until the chat window reports a result) are shared with confirm.
    assert_eq!(host_request.kind, "auto");
    assert_eq!(host_request.suite_id.as_deref(), Some("firefly"));
    assert_eq!(
        state.lock().unwrap().tasks.last().unwrap().status,
        "waiting-host"
    );

    // An invalid result never reaches the model.
    assert!(super::super::resolve_app_tool_for_test(
        &state,
        &host_request.task_id,
        &host_request.id,
        json!({"ok": true, "code": "ok", "suiteId": "firefly", "previousSuiteId": "old", "secret": "x"}),
        "pet-chat",
    )
    .is_err());

    // A valid result completes the tool and returns the task to running.
    super::super::resolve_app_tool_for_test(
        &state,
        &host_request.task_id,
        &host_request.id,
        json!({"ok": true, "code": "ok", "suiteId": "firefly", "previousSuiteId": "old"}),
        "pet-chat",
    )
    .unwrap();
    let (mut guard, result) = job.await.unwrap();
    assert_eq!(result["ok"], true);
    assert_eq!(result["suiteId"], "firefly");
    {
        let locked = state.lock().unwrap();
        assert_eq!(locked.tasks.last().unwrap().status, "running");
        assert!(locked.tasks.last().unwrap().host_request.is_none());
    }
    guard.finish("completed");
}

#[tokio::test]
async fn deleted_suite_late_host_result_is_audited_but_not_returned_or_resumed() {
    let mut fixture = TaskFixture::new("host-late-delete", "切换桌宠");
    let state = fixture.state();
    let (_send, cancel) = tokio::sync::watch::channel(false);
    let mut guard = fixture.guard.take().unwrap();
    let job = {
        let mut cancel = cancel.clone();
        tokio::spawn(async move {
            let prepared = guard
                .authorize_app_tool(
                    "suite_activate",
                    &json!({"suiteId": "pet-other"}),
                    &mut cancel,
                )
                .await
                .unwrap();
            let result = prepared.execute_async(&mut cancel).await;
            (guard, result)
        })
    };
    let host_request = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if let Some(request) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|task| task.host_request.clone())
            {
                break request;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    fixture.remove_suite("pet-1");
    super::super::resolve_app_tool_for_test(
        &state,
        &host_request.task_id,
        &host_request.id,
        json!({"ok": true, "code": "ok", "suiteId": "pet-other", "previousSuiteId": "old"}),
        "pet-chat",
    )
    .unwrap();

    let (mut guard, result) = job.await.unwrap();
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "suite-removed");
    {
        let locked = state.lock().unwrap();
        let task = locked
            .tasks
            .iter()
            .find(|task| task.id == host_request.task_id)
            .unwrap();
        assert_eq!(task.status, "cancelled");
        assert!(task.host_request.is_none());
        assert_eq!(task.operations.len(), 1);
        assert_eq!(task.operations[0].tool, "suite_activate");
        assert_eq!(task.operations[0].code, "ok");
        assert!(task.operations[0].ok);
    }

    let mut other = fixture.other_suite_guard("other-pet-task");
    let (_send, mut other_cancel) = tokio::sync::watch::channel(false);
    let prepared = other
        .authorize_app_tool("inbox_status", &json!({}), &mut other_cancel)
        .await
        .unwrap();
    assert_eq!(prepared.execute_async(&mut other_cancel).await["ok"], true);
    other.finish("completed");
    guard.finish("completed");
}

#[tokio::test]
async fn read_only_tasks_reject_semantic_app_side_effects() {
    let mut fixture = TaskFixture::new("readonly-activate", "只读切换桌宠");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let outcome = fixture
        .guard()
        .authorize_app_tool(
            "suite_activate",
            &json!({"suiteId": "firefly"}),
            &mut cancel,
        )
        .await;
    let result = match outcome {
        Ok(_) => panic!("read-only task must reject activate"),
        Err(result) => result,
    };
    assert_eq!(result["code"], "user-read-only");
}

#[tokio::test]
async fn quick_input_owner_cannot_use_application_tools() {
    let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
        "zpet-app-tool-quick-{pid}-{nanos:x}",
        pid = std::process::id(),
        nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();
    let mut guard = begin_task_at(
        &root,
        "pet-1",
        "quick-app",
        "pet-quick-input",
        "quick request",
    )
    .unwrap();
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let outcome = guard
        .authorize_app_tool("inbox_status", &json!({}), &mut cancel)
        .await;
    let result = match outcome {
        Ok(_) => panic!("quick input must not use application tools"),
        Err(result) => result,
    };
    assert_eq!(result["code"], "unsupported-capability");
    guard.finish("completed");
    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test]
async fn install_requires_an_existing_verified_inbox_request() {
    let mut fixture = TaskFixture::new("install-missing", "导入包");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    let outcome = fixture
        .guard()
        .authorize_app_tool(
            "suite_package_install",
            &json!({"requestId": "req-none"}),
            &mut cancel,
        )
        .await;
    let result = match outcome {
        Ok(_) => panic!("missing inbox request must fail install"),
        Err(result) => result,
    };
    assert_eq!(result["code"], "request-not-found");
}

#[tokio::test]
async fn install_verifies_payload_bytes_against_the_ready_request() {
    let package_root = std::env::temp_dir().canonicalize().unwrap().join(format!(
        "zpet-app-tool-src-{pid}-{nanos:x}",
        pid = std::process::id(),
        nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&package_root).unwrap();
    let package = package_root.join("src2.zpet");
    std::fs::write(&package, b"valid-package").unwrap();

    let mut fixture = TaskFixture::new("install-verify", "导入这个包");
    let state = fixture.state();
    let task_workspace = fixture.guard().workspace_path().to_path_buf();
    let delivered = inbox::deliver(&task_workspace, &package).unwrap();

    let (_send, cancel) = tokio::sync::watch::channel(false);
    let arguments = json!({"requestId": delivered.request_id});
    let mut guard = fixture.guard.take().unwrap();
    let job = {
        let mut cancel = cancel.clone();
        tokio::spawn(async move {
            let prepared = guard
                .authorize_app_tool("suite_package_install", &arguments, &mut cancel)
                .await
                .unwrap();
            let result = prepared.execute_async(&mut cancel).await;
            (guard, result)
        })
    };
    let host_request = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if let Some(request) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|task| task.host_request.clone())
            {
                return request;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(host_request.tool, "suite_package_install");
    assert_eq!(
        host_request.request_id.as_deref(),
        Some(delivered.request_id.as_str())
    );
    let inbox_facts = host_request.inbox.clone().unwrap();
    assert_eq!(inbox_facts.payload_sha256, delivered.payload_sha256);
    assert_eq!(inbox_facts.source_kind, "zpet");
    assert!(inbox_facts.preferences_revision.is_some());

    // Swap the payload after authorization; the host re-verification reports
    // the mismatch and the model sees the failure code.
    std::fs::write(
        task_workspace
            .join("inbox")
            .join(&delivered.request_id)
            .join("payload.zpet"),
        b"swapped",
    )
    .unwrap();
    super::super::resolve_app_tool_for_test(
        &state,
        &host_request.task_id,
        &host_request.id,
        json!({"ok": false, "code": "payload-hash-mismatch"}),
        "pet-chat",
    )
    .unwrap();
    let (mut guard, result) = job.await.unwrap();
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "payload-hash-mismatch");
    guard.finish("completed");
    let _ = std::fs::remove_dir_all(&package_root);
}

#[test]
fn memory_validates_operation_before_classifying_effects_and_bounds_payloads() {
    for (args, writes) in [
        (json!({"operation": "read"}), false),
        (
            json!({"operation": "add", "expectedRevision": 0, "content": "# 偏好\n\n- 喝茶 🫖"}),
            true,
        ),
        (
            json!({"operation": "patch", "expectedRevision": 1, "target": "喝茶", "content": ""}),
            true,
        ),
        (
            json!({"operation": "remove", "expectedRevision": 1, "target": "喝茶"}),
            true,
        ),
    ] {
        let parsed = ParsedAppTool::new("memory", &args).unwrap();
        assert_eq!(parsed.is_semantic_side_effect(), writes);
        assert_eq!(host_kind("memory"), "auto");
        assert!(!is_host_tool("memory"));
    }
    for args in [
        json!({"operation": "read", "suiteId": "other"}),
        json!({"operation": "read", "path": "MEMORY.md"}),
        json!({"operation": "read", "expectedRevision": 0}),
        json!({"operation": "add", "expectedRevision": -1, "content": "x"}),
        json!({"operation": "add", "expectedRevision": 0.5, "content": "x"}),
        json!({"operation": "add", "expectedRevision": 9007199254740992u64, "content": "x"}),
        json!({"operation": "add", "expectedRevision": 0, "content": " "}),
        json!({"operation": "add", "content": "x"}),
        json!({"operation": "add", "expectedRevision": 0, "content": "🫖".repeat(4001)}),
        json!({"operation": "patch", "expectedRevision": 0, "target": "", "content": "x"}),
        json!({"operation": "remove", "expectedRevision": 0, "target": "x", "content": "x"}),
        json!({"operation": "replace", "expectedRevision": 0, "content": "x"}),
        json!({"operation": "undo", "expectedRevision": 0}),
    ] {
        assert!(ParsedAppTool::new("memory", &args).is_err(), "{args}");
    }
    assert!(valid_result(
        "memory",
        &json!({"ok": true, "code": "ok", "content": "👩‍💻\n偏好", "revision": 1, "used": 6, "limit": 4000})
    ));
    assert!(!valid_result(
        "memory",
        &json!({"ok": true, "code": "ok", "content": "🫖", "revision": 1, "used": 2, "limit": 4000})
    ));
}

#[tokio::test]
async fn memory_read_is_allowed_in_read_only_tasks_but_every_write_is_rejected() {
    let mut fixture = TaskFixture::new("readonly-memory", "只读，查看记忆，禁止修改");
    let (_send, mut cancel) = tokio::sync::watch::channel(false);
    // A malformed operation is rejected by schema, before effect classification.
    let malformed = fixture
        .guard()
        .authorize_app_tool("memory", &json!({"operation": "replace"}), &mut cancel)
        .await;
    assert!(matches!(malformed, Err(error) if error["code"] == "invalid-arguments"));
    for args in [
        json!({"operation": "add", "expectedRevision": 0, "content": "偏好"}),
        json!({"operation": "patch", "expectedRevision": 0, "target": "旧", "content": "新"}),
        json!({"operation": "remove", "expectedRevision": 0, "target": "旧"}),
    ] {
        let result = fixture
            .guard()
            .authorize_app_tool("memory", &args, &mut cancel)
            .await;
        assert!(matches!(result, Err(error) if error["code"] == "user-read-only"));
    }
    let prepared = fixture
        .guard()
        .authorize_app_tool("memory", &json!({"operation": "read"}), &mut cancel)
        .await
        .unwrap();
    assert!(matches!(
        prepared.plan,
        AppToolPlan::Local(LocalExecution::Memory(_))
    ));
    let result = prepared.execute_async(&mut cancel).await;
    assert_eq!(result["ok"], true, "{result}");
    assert_eq!(result["content"], "");
    let snapshot = fixture.snapshot_value();
    let last = snapshot["tasks"][0]["operations"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    assert_eq!(last["summary"]["memoryOperation"], "read");
    assert_eq!(last["summary"]["itemCount"], 0);
    assert!(last.get("content").is_none());
}

#[tokio::test]
async fn memory_tool_round_trip_conflict_cancel_switch_delete_and_private_audit() {
    let mut fixture = TaskFixture::new("memory-round-trip", "记住我长期喜欢合成测试茶");
    let (send, mut cancel) = tokio::sync::watch::channel(false);
    async fn invoke(
        fixture: &mut TaskFixture,
        args: Value,
        cancel: &mut tokio::sync::watch::Receiver<bool>,
    ) -> Value {
        fixture
            .guard()
            .authorize_app_tool("memory", &args, cancel)
            .await
            .unwrap()
            .execute_async(cancel)
            .await
    }
    let first = invoke(&mut fixture, json!({"operation": "read"}), &mut cancel).await;
    assert_eq!(first["ok"], true, "{first}");
    let added = invoke(&mut fixture, json!({"operation": "add", "expectedRevision": first["revision"], "content": "# 偏好\n\n- private-memory-marker 合成测试茶 🫖"}), &mut cancel).await;
    assert_eq!(added["ok"], true, "{added}");
    let stale = invoke(&mut fixture, json!({"operation": "remove", "expectedRevision": first["revision"], "target": "合成测试茶"}), &mut cancel).await;
    assert_eq!(stale["ok"], false);
    let patched = invoke(&mut fixture, json!({"operation": "patch", "expectedRevision": added["revision"], "target": "合成测试茶", "content": "合成测试水"}), &mut cancel).await;
    assert_eq!(patched["ok"], true, "{patched}");
    let removed = invoke(&mut fixture, json!({"operation": "remove", "expectedRevision": patched["revision"], "target": "- private-memory-marker 合成测试水 🫖"}), &mut cancel).await;
    assert_eq!(removed["ok"], true, "{removed}");
    assert!(!removed["content"].as_str().unwrap().contains("合成测试"));
    let repeated = invoke(&mut fixture, json!({"operation": "add", "expectedRevision": removed["revision"], "content": "重复\n重复"}), &mut cancel).await;
    let ambiguous = invoke(
        &mut fixture,
        json!({"operation": "remove", "expectedRevision": repeated["revision"], "target": "重复"}),
        &mut cancel,
    )
    .await;
    assert_eq!(ambiguous["ok"], false);
    let prepared = fixture.guard().authorize_app_tool("memory", &json!({"operation": "add", "expectedRevision": repeated["revision"], "content": "不可写入"}), &mut cancel).await.unwrap();
    send.send(true).unwrap();
    assert_eq!(
        prepared.execute_async(&mut cancel).await["code"],
        "cancelled"
    );
    send.send(false).unwrap();
    let after = invoke(&mut fixture, json!({"operation": "read"}), &mut cancel).await;
    assert_eq!(after["revision"], repeated["revision"]);
    assert!(!fixture
        .snapshot_value()
        .to_string()
        .contains("private-memory-marker"));
    // Switching the canonical active suite invalidates a pending write even
    // before the frontend's cancellation arrives.
    let pending = fixture.guard().authorize_app_tool("memory", &json!({"operation": "add", "expectedRevision": after["revision"], "content": "切宠后不可写入"}), &mut cancel).await.unwrap();
    let store = PreferencesStore::new(&fixture.preferences_root);
    let LoadStatus::Ready {
        revision,
        mut preferences,
    } = store.load()
    else {
        panic!("preferences")
    };
    preferences["suiteLibrary"]["activeSuiteId"] = json!("pet-other");
    assert!(matches!(
        store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "memory-switch",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("pet-other".into()),
                fingerprint: "memory-switch".into()
            },
            next_preferences: &preferences
        }),
        CommitOutcome::Committed { .. }
    ));
    assert_eq!(pending.execute_async(&mut cancel).await["ok"], false);
    fixture.remove_suite("pet-1");
    let deleted = fixture
        .guard()
        .authorize_app_tool("memory", &json!({"operation": "read"}), &mut cancel)
        .await;
    assert!(matches!(deleted, Err(error) if error["code"] == "suite-removed"));
}

#[test]
fn late_cancel_after_memory_commit_keeps_success_revision_and_count_in_audit() {
    let fixture = TaskFixture::new("memory-late-cancel-audit", "记住合成事实");
    let before =
        super::super::memory::read_for_suite(&fixture.root, &fixture.preferences_root, "pet-1")
            .unwrap();
    let committed = super::super::memory::apply_for_suite(
        &fixture.root,
        &fixture.preferences_root,
        "pet-1",
        before.revision,
        super::super::memory::MemoryOperation::Add {
            content: "private-memory-late-cancel-marker".into(),
        },
        || true,
    )
    .unwrap();
    let parsed = ParsedAppTool::new("memory", &json!({"operation": "add", "expectedRevision": before.revision, "content": "private-memory-late-cancel-marker"})).unwrap();
    let actual = json!({"ok": true, "code": "ok", "content": committed.content, "revision": committed.revision, "used": committed.used, "limit": 4000});
    let returned = record_local_completion(
        &fixture.state(),
        "memory-late-cancel-audit",
        "memory",
        "operation-late-commit",
        &parsed.audit_context(),
        actual,
        true,
    );
    assert_eq!(returned, fail("cancelled"));
    let snapshot = fixture.snapshot_value();
    let last = snapshot["tasks"][0]["operations"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    assert_eq!(last["ok"], true);
    assert_eq!(last["code"], "ok");
    assert_eq!(last["summary"]["memoryOperation"], "add");
    assert_eq!(last["summary"]["memoryRevision"], committed.revision);
    assert_eq!(last["summary"]["itemCount"], committed.used);
    assert!(!snapshot
        .to_string()
        .contains("private-memory-late-cancel-marker"));
    let disk =
        super::super::memory::read_for_suite(&fixture.root, &fixture.preferences_root, "pet-1")
            .unwrap();
    assert_eq!(disk.revision, committed.revision);
    assert_eq!(disk.content, "private-memory-late-cancel-marker");
}
