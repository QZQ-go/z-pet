use super::*;

#[test]
fn normalizes_single_sentence_or_explicit_silence() {
    assert_eq!(normalize_short_answer(" __SILENT__ ").unwrap(), None);
    assert_eq!(
        normalize_short_answer("嗯，收到！").unwrap(),
        Some("嗯，收到！".into())
    );
    assert_eq!(normalize_short_answer(""), Err("invalid-response"));
    assert_eq!(normalize_short_answer("SILENT"), Err("invalid-response"));
    assert_eq!(
        normalize_short_answer("第一句。第二句"),
        Err("invalid-response")
    );
    assert_eq!(normalize_short_answer("**加粗**"), Err("invalid-response"));
    assert_eq!(
        normalize_short_answer("tool_call: search"),
        Err("invalid-response")
    );
    assert_eq!(normalize_short_answer("一\n句"), Err("invalid-response"));
    assert_eq!(
        normalize_short_answer(&"x".repeat(49)),
        Err("invalid-response")
    );
}

#[test]
fn activity_description_uses_latest_visible_cue_and_completion_fallback() {
    let group = json!({
        "display": {"description": "整段动作"},
        "descriptions": [{"materialId":"ice","clipId":"clip","cues":[
            {"atMs":1000,"description":"看见冰棍"},
            {"atMs":2000,"description":"被冰得缩肩"}
        ]}]
    });
    assert_eq!(
        activity_description(&group, "ice", Some("clip"), 1500, false).as_deref(),
        Some("看见冰棍")
    );
    assert_eq!(
        activity_description(&group, "ice", Some("clip"), 500, false),
        None
    );
    assert_eq!(
        activity_description(&group, "ice", Some("clip"), 500, true).as_deref(),
        Some("整段动作")
    );
}

#[test]
fn report_validation_rejects_unbounded_touch_facts() {
    let request = PetInteractionReportRequest {
        suite_id: "suite".into(),
        version: "v1-a".into(),
        playback_id: 1,
        interaction_id: "interaction".into(),
        action_group_id: "group".into(),
        material_id: "material".into(),
        kind: "touch".into(),
        touches: vec!["head".into(); 9],
        total: 9,
        clip_id: None,
        at_ms: 0,
        completed: false,
    };
    assert_eq!(validate_report_request(&request), Err("invalid-request"));
}

fn touch_request() -> PetInteractionReportRequest {
    PetInteractionReportRequest {
        suite_id: "suite".into(),
        version: "v1-a".into(),
        playback_id: 1,
        interaction_id: "interaction".into(),
        action_group_id: "group".into(),
        material_id: "material".into(),
        kind: "touch".into(),
        touches: vec!["head".into()],
        total: 1,
        clip_id: None,
        at_ms: 0,
        completed: false,
    }
}

#[test]
fn report_validation_rejects_mixed_kind_fields_and_under_count() {
    let mut request = touch_request();
    request.total = 0;
    assert_eq!(validate_report_request(&request), Err("invalid-request"));

    let mut request = touch_request();
    request.touches = vec!["head".into(), "body".into()];
    request.total = 1;
    assert_eq!(validate_report_request(&request), Err("invalid-request"));

    let mut request = touch_request();
    request.clip_id = Some("clip".into());
    assert_eq!(validate_report_request(&request), Err("invalid-request"));

    let mut request = touch_request();
    request.kind = "activity".into();
    request.action_group_id = "activity-group".into();
    request.touches = vec!["head".into()];
    request.total = 1;
    assert_eq!(validate_report_request(&request), Err("invalid-request"));
}

#[test]
fn route_binding_rejects_unbound_touch_and_accepts_only_pool_activity() {
    let suite = json!({
        "triggerBindings": {
            "pet-click.head": "head-group",
            "pet-click.body": null,
            "scheduler.free-activity": "scheduler.free-activity.pool"
        },
        "actionRoutes": {"version": 1, "routes": [
            {"trigger":{"token":"pet-click.head"},"selection":{"type":"single","actionGroupId":"head-group"}},
            {"trigger":{"token":"scheduler.free-activity"},"selection":{"type":"pool","actionGroupIds":["activity-group"],"policy":"shuffle-bag","avoidImmediateRepeat":true}}
        ]},
        "actionGroupsV2": {"groups": [
            {"id":"head-group","behavior":{"trigger":{"triggerRef":"pet-click.head"}}},
            {"id":"unbound","behavior":{"trigger":{"triggerRef":"pet-click.head"}}}
        ]}
    });
    assert!(group_bound_to_trigger(
        &suite,
        "pet-click.head",
        "head-group"
    ));
    assert!(!group_bound_to_trigger(&suite, "pet-click.head", "unbound"));
    assert!(!group_bound_to_trigger(
        &suite,
        "pet-click.body",
        "head-group"
    ));
    assert!(group_bound_to_trigger(
        &suite,
        "scheduler.free-activity",
        "activity-group"
    ));
    assert!(!group_bound_to_trigger(
        &suite,
        "scheduler.free-activity",
        "head-group"
    ));
}

#[test]
fn preview_selects_the_first_usable_pool_model_and_preserves_saved_choices() {
    let configuration = |id: &str, base: &str, enabled: bool, added: bool| {
        json!({
            "id": id, "providerId": "openai-compatible", "baseURL": base,
            "authPolicy": "none", "apiFormat": "openai-chat-completions",
            "models": [{"id": "shared", "enabled": enabled, "added": added}]
        })
    };
    let address = "http://127.0.0.1:3100/v1";
    let selection = |id: &str| chat_database::ChatModelSelection {
        configuration_id: id.to_owned(),
        model_id: "shared".into(),
    };
    let mut settings = json!({"state": {
        "configurations": [configuration("other", address, true, true),
            configuration("ordered-first", address, true, true),
            configuration("disabled", address, false, true),
            configuration("discovered", address, true, false),
            configuration("no-address", "", true, true)],
        "modelPoolOrder": [selection("removed"), selection("disabled"), selection("discovered"),
            selection("no-address"), selection("ordered-first"), selection("other")]
    }});

    let preview = resolve_model(&settings, None, false).unwrap();
    assert_eq!(preview.config["id"], "ordered-first");
    let saved = resolve_model(&settings, Some(&selection("other")), false).unwrap();
    assert_eq!(saved.config["id"], "other");
    assert_eq!(
        resolve_model(&settings, Some(&selection("disabled")), false).err(),
        Some("model-unavailable")
    );
    assert_eq!(
        resolve_model(&settings, None, true).err(),
        Some("model-not-selected")
    );

    settings["state"]["modelPoolOrder"] = json!([selection("no-address")]);
    assert_eq!(
        resolve_model(&settings, None, false).err(),
        Some("route-unsupported")
    );
    settings["state"]["modelPoolOrder"] = json!([]);
    assert_eq!(
        resolve_model(&settings, None, false).err(),
        Some("empty-model-pool")
    );
}

#[test]
fn binding_version_tracks_candidate_identity_through_the_first_model_save() {
    let suite = json!({"id":"suite","aiPersona":{"identity":{"name":"小Z"}}});
    let config = json!({
        "providerId":"openai-compatible",
        "servicePresetId":"custom-openai-compatible",
        "baseURL":"http://127.0.0.1:3100/v1",
        "authPolicy":"none",
        "apiFormat":"openai-chat-completions"
    });
    let model = json!({"id":"selected","enabled":true,"apiFormat":"openai-chat-completions"});
    let selection = chat_database::ChatModelSelection {
        configuration_id: "connection".into(),
        model_id: "selected".into(),
    };
    let route = ai::HostedPiRoute::interaction_route(&selection, &config, &model).unwrap();
    let candidate_version =
        binding_version(&suite, "companion-candidate", 0, &model, &route).unwrap();
    let promoted_version =
        binding_version(&suite, "companion-candidate", 1, &model, &route).unwrap();
    assert_eq!(candidate_version, promoted_version);
    assert!(!candidate_version.is_empty());
    assert_ne!(
        candidate_version,
        binding_version(&suite, "different-candidate", 1, &model, &route).unwrap()
    );
    assert_ne!(
        candidate_version,
        binding_version(&suite, "companion-candidate", 2, &model, &route).unwrap()
    );
    let other_account = chat_database::ChatModelSelection {
        configuration_id: "another-connection".into(),
        ..selection
    };
    let other_route =
        ai::HostedPiRoute::interaction_route(&other_account, &config, &model).unwrap();
    assert_ne!(
        candidate_version,
        binding_version(&suite, "companion-candidate", 1, &model, &other_route).unwrap()
    );
}

#[test]
fn touch_prompt_with_empty_history_uses_only_public_persona_and_touch_facts() {
    let suite = json!({
        "aiPersona": {
            "identity": {"name":"小Z", "shortDescription":"公开角色"},
            "soul": {"personality":"活泼", "relationshipToUser":"朋友"},
            "speechStyle": {"tone":"轻快", "exampleLines":["喵"]}
        }
    });
    let group = json!({"display":{"description":"摸头动作"}});
    let messages = touch_messages(&suite, &group, &touch_request(), Vec::new());
    assert_eq!(messages.len(), 2);
    assert!(messages[0].content.contains("小Z"));
    assert!(messages[0].content.contains("公开角色"));
    assert!(messages[1].content.contains("头部"));
}

#[test]
fn first_chat_observation_is_consumed_once_and_fails_closed_on_identity_mismatch() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    activity(&mut state, now, 1);
    let touch = report(&mut state, now, 2);
    let cancel = state
        .start_touch(&touch, "pet-click.head", true, now)
        .unwrap();

    // The first admitted main-chat message interrupts an in-flight short
    // answer before it can be shown, then detaches the available observation.
    state.interrupt();
    assert!(*cancel.borrow());
    assert_eq!(
        state
            .finish_touch(&touch, Ok(Some("迟到短答".into())))
            .status,
        "ignored"
    );
    let mut snapshot = state.detach();
    assert!(!state.has_observations());
    let facts = snapshot.take("binding", ENABLED).unwrap();
    assert!(facts.contains("追蝴蝶"));
    assert!(!facts.contains("迟到短答"));
    assert!(snapshot.take("binding", ENABLED).is_none());

    let mut stale_state = SuiteRuntime::default();
    activity(&mut stale_state, now, 2);
    stale_state.interrupt();
    let mut stale = stale_state.detach();
    assert!(stale.take("changed-binding", ENABLED).is_none());
    assert!(stale.take("binding", ENABLED).is_none());
}

fn local_clip(frames: usize) -> Value {
    let pages: Vec<_> = (0..frames.div_ceil(6))
        .map(|i| json!({"type":"user", "assetId":format!("user:imported/pet/page-{i}")}))
        .collect();
    json!({
        "kind":"flip", "frameCount":frames, "fps":24, "columns":3, "rows":2,
        "width":64, "height":64, "pages":pages,
        "alignment":{"centerX":32,"baselineY":60,"scale":1}
    })
}

#[test]
fn activity_material_rejects_disabled_or_overlong_clip() {
    let suite = json!({
        "clips": {"clip": local_clip(24)},
        "triggerBindings": {"scheduler.free-activity": "scheduler.free-activity.pool"},
        "actionRoutes": {"routes": [{"trigger":{"token":"scheduler.free-activity"},"selection":{"type":"pool","actionGroupIds":["activity-group"]}}]}
    });
    let group = json!({
        "behavior": {"stateGroupId":"free-activity"},
        "visual": {"slotRef":"free-activity"}
    });
    let material = json!({"clipRef":{"id":"clip","enabled":true}});
    let mut request = touch_request();
    request.kind = "activity".into();
    request.action_group_id = "activity-group".into();
    request.touches.clear();
    request.total = 0;
    request.clip_id = Some("clip".into());
    request.at_ms = 1_000;
    assert!(activity_material_is_valid(
        &suite, &group, &material, &request
    ));
    request.at_ms = 1_001;
    assert!(!activity_material_is_valid(
        &suite, &group, &material, &request
    ));
    request.at_ms = 0;
    let disabled = json!({"clipRef":{"id":"clip","enabled":false}});
    assert!(!activity_material_is_valid(
        &suite, &group, &disabled, &request
    ));
    request.clip_id = None;
    assert!(activity_material_is_valid(
        &suite, &group, &material, &request
    ));
}

fn authored_suite(lines: Value, descriptions: Value) -> Value {
    json!({
        "clips":{"clip":local_clip(7)},
        "actionGroupsV2":{"version":2,"groups":[{
            "id":"group", "lines":lines, "descriptions":descriptions,
            "visual":{"materialPool":{"materials":[
                {"id":"material","enabled":true},
                {"id":" material ","enabled":true,"assetRef":{"type":"system","assetId":"ice"},
                    "clipRef":{"id":"clip","enabled":true}},
                {"id":"material","enabled":true,"assetRef":{"type":"system","assetId":"other"}},
                {"id":"unused","enabled":false,"assetRef":{"type":"system","assetId":"rest"}}
            ]}}
        }]}
    })
}

#[test]
fn confirmations_use_the_same_compacted_indices_as_the_webview() {
    let raw = authored_suite(
        json!([
            {"trigger":"scheduler.free-activity","text":"未显示","extra":true},
            {"trigger":"scheduler.free-activity","text":"缺素材","materialId":"missing"},
            {"trigger":"scheduler.free-activity","text":"\u{feff} 静图台词　", "materialId":" material "},
            {"trigger":"pet-click.head","touch":"any","text":"坏条件"},
            {"trigger":"pet-click.head","text":"坏控制符\n"},
            {"trigger":"pet-click.head","text":"\u{2028}坏分隔符"},
            {"trigger":"pet-click.head","text":"坏素材","materialId":null},
            {"trigger":"pet-click.head","text":"停用素材仍占序号","materialId":"unused"},
            {"trigger":"pet-click.head","touch":"single","text":" 摸头台词 "}
        ]),
        json!([
            {"materialId":"material","description":"未显示","extra":true},
            {"materialId":" material ","description":" 静图描述 "},
            {"materialId":"material","description":"重复绑定"}
        ]),
    );
    let original = raw.clone();
    let suite = suite_for_observation(&raw);
    assert_eq!(raw, original);
    let group = find_group(&suite, "group").unwrap();
    assert_eq!(group["lines"].as_array().unwrap().len(), 3);
    assert_eq!(group["descriptions"].as_array().unwrap().len(), 1);
    assert_eq!(
        find_material(group, "material").unwrap()["assetRef"]["assetId"],
        "ice"
    );
    assert!(find_material(group, "unused").is_err());

    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let still = PetInteractionReportRequest {
        kind: "activity".into(),
        touches: vec![],
        total: 0,
        ..report(&mut state, now, 1)
    };
    let description = activity_description(group, "material", None, 0, false);
    state.activity(still.clone(), description, now);
    state.confirm(
        &PetInteractionConfirmRequest {
            line_index: Some(0),
            ..confirm(&still)
        },
        &suite,
        "binding",
        ENABLED,
    );
    let touch = report(&mut state, now, 2);
    let _ = state.start_touch(&touch, "pet-click.head", false, now);
    state.confirm(
        &PetInteractionConfirmRequest {
            line_index: Some(2),
            ..confirm(&touch)
        },
        &suite,
        "binding",
        ENABLED,
    );
    let facts = state.take("binding", ENABLED).unwrap();
    let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
    assert_eq!(data[0]["桌宠已说过"], "摸头台词");
    assert_eq!(data[1]["桌宠已说过"], json!(["静图台词"]));
    assert_eq!(data[1]["刚才画面"], "静图描述");
    assert_eq!(data[1]["画面进度"], "静图");
}

#[test]
fn clip_text_discards_the_whole_bad_sequence_then_keeps_the_first_valid_binding() {
    let line = |cues: Value| json!({"trigger":"scheduler.free-activity", "materialId":"material", "clipId":"clip", "cues":cues});
    let raw = authored_suite(
        json!([
            line(json!([{"atMs":0,"text":"整段作废"},{"atMs":292,"text":"越界"}])),
            line(json!([{"atMs":0,"text":"重复"},{"atMs":0,"text":"重复"}])),
            line(json!([{"atMs":1.5,"text":"非整数"}])),
            line(json!([{"atMs":1,"text":"多余属性","hidden":true}])),
            line(json!([{"atMs":291,"text":" 片尾 "}])),
            line(json!([{"atMs":1,"text":"重复绑定"}]))
        ]),
        json!([
            {"materialId":"material","clipId":"clip","cues":[{"atMs":1,"description":"作废"},{"atMs":0,"description":"逆序"}]},
            {"materialId":"material","clipId":"clip","cues":[{"atMs":0,"description":"作废"},{"atMs":292,"description":"越界"}]},
            {"materialId":"material","clipId":" clip ","cues":[{"atMs":0.0,"description":" 开始 "},{"atMs":291,"description":" 坐下 "}]},
            {"materialId":"material","clipId":"clip","cues":[{"atMs":0,"description":"重复绑定"}]}
        ]),
    );
    let suite = suite_for_observation(&raw);
    let group = find_group(&suite, "group").unwrap();
    assert_eq!(group["lines"].as_array().unwrap().len(), 1);
    assert_eq!(group["descriptions"].as_array().unwrap().len(), 1);
    let stage = |time| activity_description(group, "material", Some("clip"), time, false);
    assert_eq!(stage(290).as_deref(), Some("开始"));
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let mut clip = activity(&mut state, now, 1);
    clip.at_ms = 291;
    state.activity(clip.clone(), stage(291), now);
    let visible = PetInteractionConfirmRequest {
        line_index: Some(0),
        cue_index: Some(0),
        ..confirm(&clip)
    };
    state.confirm(&visible, &suite, "binding", ENABLED);
    let facts = state.take("binding", ENABLED).unwrap();
    let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
    assert_eq!(data[0]["桌宠已说过"], json!(["片尾"]));
    assert_eq!(data[0]["刚才画面"], "坐下");
}

#[test]
fn reveal_points_match_the_package_parser_and_keep_compacted_indices() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../src/suite/pet-action-reveal-points.fixture.json"
    ))
    .unwrap();
    for case in fixture["cases"].as_array().unwrap() {
        let mut cue = fixture["cue"].clone();
        cue["revealPoints"] = case["points"].clone();
        let raw = authored_suite(
            json!([
                {"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip",
                    "cues":[{"atMs":0,"text":"开场"},cue]},
                {"trigger":"pet-click.body","text":"后一句"}
            ]),
            json!([]),
        );
        let suite = suite_for_observation(&raw);
        let group = find_group(&suite, "group").unwrap();
        let valid = case["issue"].is_null();
        let index = usize::from(valid);
        assert_eq!(
            group["lines"].as_array().unwrap().len(),
            index + 1,
            "{case}"
        );
        assert_eq!(line_text(group, index, None).unwrap(), "后一句");
        if valid {
            assert_eq!(line_text(group, 0, Some(1)).unwrap(), "e\u{301}👩🏽‍💻喵。");
            assert_eq!(group["lines"][0]["cues"][1]["revealPoints"], case["points"]);
        }
    }
}

#[test]
fn bubble_placement_matches_the_package_parser_and_keeps_compacted_indices() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../src/suite/pet-action-line-bubble-placement.fixture.json"
    ))
    .unwrap();
    let valid_placement = &fixture["cases"][0]["placement"];
    for case in fixture["cases"].as_array().unwrap() {
        let mut cue = fixture["cue"].clone();
        cue["bubblePlacement"] = case["placement"].clone();
        let raw = authored_suite(
            json!([
                {"trigger":"scheduler.free-activity","text":"静图台词","bubblePlacement":valid_placement},
                {"trigger":"pet-click.head","text":"触摸台词","bubblePlacement":valid_placement},
                {"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip",
                    "cues":[{"atMs":0,"text":"开场"},cue]},
                {"trigger":"pet-click.body","text":"后一句"}
            ]),
            json!([
                {"materialId":"material","description":"静图","bubblePlacement":valid_placement},
                {"materialId":"material","clipId":"clip","cues":[
                    {"atMs":0,"description":"画面","bubblePlacement":valid_placement}]}
            ]),
        );
        let suite = suite_for_observation(&raw);
        let group = find_group(&suite, "group").unwrap();
        let valid = case["issue"].is_null();
        let index = usize::from(valid);
        assert_eq!(
            group["lines"].as_array().unwrap().len(),
            index + 1,
            "{case}"
        );
        assert!(group.get("descriptions").is_none());
        assert_eq!(line_text(group, index, None).unwrap(), "后一句");
        if valid {
            assert_eq!(line_text(group, 0, Some(1)).unwrap(), "抬起头。");
            assert_eq!(group["lines"][0]["cues"][1], cue);

            let now = Instant::now();
            let mut state = SuiteRuntime::default();
            let mut clip = activity(&mut state, now, 1);
            clip.at_ms = 75;
            state.activity(clip.clone(), None, now);
            state.confirm(
                &PetInteractionConfirmRequest {
                    line_index: Some(0),
                    cue_index: Some(1),
                    ..confirm(&clip)
                },
                &suite,
                "binding",
                ENABLED,
            );
            let facts = state.take("binding", ENABLED).unwrap();
            let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
            assert_eq!(data[0]["桌宠已说过"], json!(["抬起头。"]));
            assert!(!facts.contains("bubblePlacement"));
            assert!(!facts.contains("center"));
            assert!(!facts.contains("tip"));
        }
    }
}

#[test]
fn reveal_points_end_before_the_next_cue_or_three_seconds() {
    for (next, point, valid) in [
        (40, 39, true),
        (40, 40, false),
        (4000, 3009, true),
        (4000, 3010, false),
    ] {
        let mut raw = authored_suite(
            json!([{"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip",
                "cues":[{"atMs":10,"text":"喵呜","revealPoints":[{"graphemeIndex":1.0,"atMs":point}]},
                    {"atMs":next,"text":"下一句"}]}]),
            json!([{"materialId":"material","clipId":"clip","cues":[
                {"atMs":10,"description":"静坐","revealPoints":[{"graphemeIndex":1,"atMs":point}]}]}]),
        );
        raw["clips"]["clip"] = local_clip(120);
        let suite = suite_for_observation(&raw);
        let group = find_group(&suite, "group").unwrap();
        assert_eq!(group.get("lines").is_some(), valid, "{point}");
        assert!(group.get("descriptions").is_none());
        if valid {
            assert_eq!(
                group["lines"][0]["cues"][0]["revealPoints"][0]["graphemeIndex"],
                1
            );
        }
    }
}

#[test]
fn broken_clip_or_reference_discards_only_the_affected_sequence() {
    let raw = authored_suite(
        json!([
            {"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip","cues":[{"atMs":0,"text":"片中"}]},
            {"trigger":"scheduler.free-activity","materialId":"material","text":"静图"}
        ]),
        json!([{"materialId":"material","clipId":"clip","cues":[{"atMs":0,"description":"片中"}]}]),
    );
    for (pointer, bad) in [
        ("/clips/clip/pages/0/assetId", json!("user:upload/../bad")),
        ("/clips/clip/columns", json!(2)),
        ("/clips/clip/alignment/scale", json!(0)),
        ("/clips/clip/kind", json!("idle")),
        ("/clips/clip/frameCount", json!(6)),
        (
            "/actionGroupsV2/groups/0/visual/materialPool/materials/1/clipRef",
            json!({"id":"clip","enabled":true,"extra":0}),
        ),
    ] {
        let mut damaged = raw.clone();
        *damaged.pointer_mut(pointer).unwrap() = bad;
        let suite = suite_for_observation(&damaged);
        let group = find_group(&suite, "group").unwrap();
        assert_eq!(line_text(group, 0, None).unwrap(), "静图", "{pointer}");
        assert!(group.get("descriptions").is_none(), "{pointer}");
    }
}

#[test]
fn lines_and_descriptions_charge_codepoints_and_sequence_sizes_separately() {
    let mut lines = vec![json!({"trigger":"pet-click.head","text":"🐈".repeat(48)}); 31];
    lines.push(json!({"trigger":"pet-click.body","text":"🐈".repeat(49)}));
    lines.push(
        json!({"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip",
        "cues":[{"atMs":0,"text":"超额"},{"atMs":1,"text":"超额"}]}),
    );
    lines.push(
        json!({"trigger":"scheduler.free-activity","materialId":"material","clipId":"clip",
        "cues":[{"atMs":0,"text":"最后一句"}]}),
    );
    lines.push(json!({"trigger":"pet-click.body","text":"超额"}));
    let raw = authored_suite(
        Value::Array(lines),
        json!([
            {"materialId":"material","description":"🐈".repeat(161)},
            {"materialId":"material","description":"🐈".repeat(160)}
        ]),
    );
    let suite = suite_for_observation(&raw);
    let group = find_group(&suite, "group").unwrap();
    assert_eq!(group["lines"].as_array().unwrap().len(), 32);
    assert_eq!(line_text(group, 31, Some(0)).unwrap(), "最后一句");
    assert_eq!(touch_description(group, "material"), Some("🐈".repeat(160)));
}

#[test]
fn confirmation_rejects_future_cues_and_wrong_trigger_lines() {
    let group = json!({"lines": [
        {"trigger":"pet-click.head","text":"摸头"},
        {"trigger":"pet-click.body","text":"身体"},
        {"trigger":"scheduler.free-activity","materialId":"ice","clipId":"clip","cues":[{"atMs":800,"text":"未来"}]}
    ]});
    let mut request = touch_request();
    request.material_id = "ice".into();
    let mut state = SuiteRuntime::default();
    let now = Instant::now();
    request.version = state.issue("version", ENABLED, now);
    let _ = state.start_touch(&request, "pet-click.head", false, now);
    let interaction = state.interaction.as_ref().unwrap();
    assert_eq!(
        touch_line_text(&group, interaction, 0, None).unwrap(),
        "摸头"
    );
    assert!(touch_line_text(&group, interaction, 1, None).is_err());
    request.clip_id = Some("clip".into());
    request.at_ms = 500;
    request.playback_id += 1;
    request.version = state.issue("version", ENABLED, now);
    state.activity(request, None, now);
    assert!(activity_line_text(&group, state.activity.as_ref().unwrap(), 2, Some(0)).is_err());
}

const ENABLED: Flags = Flags {
    action_lines: true,
    touch: true,
    activity: true,
};

fn report(state: &mut SuiteRuntime, now: Instant, id: u64) -> PetInteractionReportRequest {
    PetInteractionReportRequest {
        version: state.issue("binding", ENABLED, now),
        interaction_id: format!("interaction-{id}"),
        playback_id: id,
        ..touch_request()
    }
}

fn cancel(request: &PetInteractionReportRequest) -> PetInteractionCancelRequest {
    PetInteractionCancelRequest {
        suite_id: request.suite_id.clone(),
        interaction_id: request.interaction_id.clone(),
        playback_id: request.playback_id,
        fallback: false,
    }
}

fn confirm(request: &PetInteractionReportRequest) -> PetInteractionConfirmRequest {
    PetInteractionConfirmRequest {
        suite_id: request.suite_id.clone(),
        interaction_id: request.interaction_id.clone(),
        playback_id: request.playback_id,
        line_index: None,
        cue_index: None,
    }
}

fn activity(state: &mut SuiteRuntime, now: Instant, id: u64) -> PetInteractionReportRequest {
    let request = PetInteractionReportRequest {
        kind: "activity".into(),
        touches: Vec::new(),
        total: 0,
        clip_id: Some("clip".into()),
        ..report(state, now, id)
    };
    assert_eq!(
        state
            .activity(request.clone(), Some("追蝴蝶".into()), now)
            .status,
        "recorded"
    );
    request
}

#[test]
fn cooldown_is_per_pet_and_counts_failures_but_not_fallbacks() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let first = report(&mut state, now, 1);
    let _receiver = state
        .start_touch(&first, "pet-click.head", true, now)
        .unwrap();
    assert_eq!(
        state.finish_touch(&first, Err("request-timeout")).status,
        "fallback"
    );
    state.cancel(cancel(&first), now);
    let early = now + TOUCH_COOLDOWN - Duration::from_millis(1);
    let second = report(&mut state, early, 2);
    assert_eq!(
        state
            .start_touch(&second, "pet-click.head", true, early)
            .unwrap_err(),
        "fallback"
    );
    assert_eq!(
        state
            .start_touch(&second, "pet-click.head", true, early)
            .unwrap_err(),
        "ignored"
    );
    let mut other = SuiteRuntime::default();
    let pet_b = report(&mut other, early, 2);
    assert!(other
        .start_touch(&pet_b, "pet-click.head", true, early)
        .is_ok());
    let ready = now + TOUCH_COOLDOWN;
    state.clear_disabled(Flags::default());
    let third = report(&mut state, ready, 3);
    let receiver = state
        .start_touch(&third, "pet-click.head", true, ready)
        .unwrap();
    state.cancel(cancel(&second), ready);
    assert_eq!(
        state.finish_touch(&first, Ok(Some("晚到".into()))).status,
        "ignored"
    );
    assert!(!*receiver.borrow());
    assert_eq!(state.finish_touch(&third, Ok(None)).status, "silent");
}

#[test]
fn canceled_or_taken_work_cannot_publish_late_answers() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let first = report(&mut state, now, 1);
    state.cancel(cancel(&first), now);
    assert!(state
        .start_touch(&first, "pet-click.head", true, now)
        .is_err());
    let second = report(&mut state, now, 2);
    let receiver = state
        .start_touch(&second, "pet-click.head", true, now)
        .unwrap();
    state.interrupt();
    assert!(*receiver.borrow());
    assert_eq!(
        state
            .finish_touch(&second, Ok(Some("未上屏".into())))
            .status,
        "ignored"
    );
    state.confirm(&confirm(&second), &Value::Null, "binding", ENABLED);
    let facts = state.take("binding", ENABLED).unwrap();
    assert!(facts.contains("头部"));
    assert!(!facts.contains("未上屏"));
    assert!(state.take("binding", ENABLED).is_none());
    let clip = activity(&mut state, now, 3);
    assert!(state.take("binding", ENABLED).unwrap().contains("追蝴蝶"));
    assert_eq!(
        state
            .activity(clip.clone(), Some("扑空".into()), now)
            .status,
        "ignored"
    );
    let expired = now + OBSERVATION_TTL;
    let next = activity(&mut state, now, 4);
    state.expire(expired);
    assert_eq!(
        state.activity(next, Some("扑空".into()), expired).status,
        "ignored"
    );
    assert!(state.take("binding", ENABLED).is_none());
}

#[test]
fn local_fallback_cannot_confirm_an_unseen_model_reply() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let first = report(&mut state, now, 1);
    let _receiver = state
        .start_touch(&first, "pet-click.head", true, now)
        .unwrap();
    assert_eq!(
        state.finish_touch(&first, Ok(Some("模型".into()))).status,
        "reply"
    );
    state.cancel(
        PetInteractionCancelRequest {
            fallback: true,
            ..cancel(&first)
        },
        now,
    );
    let suite = json!({"actionGroupsV2":{"groups":[{"id":"group","lines":[{"trigger":"pet-click.head","text":"本地"}]}]}});
    let local = PetInteractionConfirmRequest {
        line_index: Some(0),
        ..confirm(&first)
    };
    state.confirm(&local, &suite, "binding", ENABLED);
    state.confirm(&confirm(&first), &suite, "binding", ENABLED);
    let facts = state.take("binding", ENABLED).unwrap();
    assert!(facts.contains("本地"));
    assert!(!facts.contains("模型"));
}

#[test]
fn confirmed_lines_keep_same_words_at_distinct_times_and_close_on_completion() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    let mut clip = activity(&mut state, now, 1);
    let suite = json!({"actionGroupsV2":{"groups":[{"id":"group","lines":[
        {"trigger":"scheduler.free-activity","clipId":"clip","materialId":"material",
        "cues":[{"atMs":0,"text":"哇"},{"atMs":500,"text":"哇"},{"atMs":600,"text":"未到"}]}]}]}});
    let mut seen = PetInteractionConfirmRequest {
        line_index: Some(0),
        cue_index: Some(0),
        ..confirm(&clip)
    };
    state.confirm(&seen, &suite, "binding", ENABLED);
    state.confirm(&seen, &suite, "binding", ENABLED);
    seen.cue_index = Some(1);
    state.confirm(&seen, &suite, "binding", ENABLED);
    clip.at_ms = 500;
    let changed = PetInteractionReportRequest {
        material_id: "other".into(),
        ..clip.clone()
    };
    assert_eq!(state.activity(changed, None, now).status, "ignored");
    assert_eq!(state.activity(clip.clone(), None, now).status, "recorded");
    state.confirm(&seen, &suite, "binding", ENABLED);
    clip.completed = true;
    let quote = "她说“扑空”";
    assert_eq!(
        state.activity(clip.clone(), Some(quote.into()), now).status,
        "recorded"
    );
    assert_eq!(
        state.activity(clip, Some("晚到".into()), now).status,
        "ignored"
    );
    let facts = state.take("binding", ENABLED).unwrap();
    let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
    assert_eq!(data[0]["桌宠已说过"], json!(["哇", "哇"]));
    assert_eq!(data[0]["刚才画面"], quote);
    assert_eq!(data[0]["画面进度"], "短片已播完");
}

#[test]
fn interrupting_a_pinned_line_only_keeps_whole_quotes_for_the_next_chat() {
    let suite = json!({"actionGroupsV2":{"groups":[{"id":"group","lines":[
        {"trigger":"scheduler.free-activity","clipId":"clip","materialId":"material","cues":[
            {"atMs":1000,"text":"喵！蝴蝶，等等我～"},
            {"atMs":7334,"text":"喵呜……","revealPoints":[
                {"graphemeIndex":1,"atMs":7834},{"graphemeIndex":3,"atMs":8625}
            ]}
        ]}
    ]}]}});
    for (at_ms, stage) in [(7750, "扑空坐下"), (8625, "委屈地抬眼")] {
        let mut state = SuiteRuntime::default();
        let now = Instant::now();
        let mut clip = activity(&mut state, now, 1);
        let mut seen = PetInteractionConfirmRequest {
            line_index: Some(0),
            cue_index: Some(0),
            ..confirm(&clip)
        };
        clip.at_ms = 1834;
        state.activity(clip.clone(), Some("看见蝴蝶".into()), now);
        state.confirm(&seen, &suite, "binding", ENABLED);
        clip.at_ms = at_ms;
        state.activity(clip.clone(), Some(stage.into()), now);
        seen.cue_index = Some(1);
        // Neither premature nor duplicate acknowledgements can add a quote.
        state.confirm(&seen, &suite, "binding", ENABLED);
        state.confirm(&seen, &suite, "binding", ENABLED);
        state.cancel(cancel(&clip), now);
        state.confirm(&seen, &suite, "binding", ENABLED);
        let facts = state.take("binding", ENABLED).unwrap();
        let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
        assert_eq!(data[0]["刚才画面"], stage);
        let mut expected = vec!["喵！蝴蝶，等等我～"];
        if at_ms == 8625 {
            expected.push("喵呜……");
        }
        assert_eq!(data[0]["桌宠已说过"], json!(expected));
        assert!(state.take("binding", ENABLED).is_none());
    }
}

#[test]
fn interrupting_a_chase_keeps_the_current_phase_and_no_unseen_ending() {
    let mut state = SuiteRuntime::default();
    let now = Instant::now();
    let mut request = activity(&mut state, now, 1);
    request.at_ms = 3000;
    state.activity(request.clone(), Some("正在追蝴蝶".into()), now);
    state.interrupt();
    request.at_ms = 8000;
    state.activity(request, Some("扑空了".into()), now);
    let facts = state.take("binding", ENABLED).unwrap();
    let data: Value = serde_json::from_str(facts.lines().nth(1).unwrap()).unwrap();
    assert_eq!(data[0]["画面进度"], "短片进行中，后续未知");
    assert_eq!(data[0]["刚才画面"], "正在追蝴蝶");
    assert_eq!(data[0]["桌宠已说过"], json!([]));
}

#[test]
fn disabled_feature_only_discards_its_own_facts_but_wrong_binding_discards_both() {
    for (touch, activity_enabled, version) in [
        (true, false, "binding"),
        (false, true, "binding"),
        (true, true, "other"),
    ] {
        let now = Instant::now();
        let mut state = SuiteRuntime::default();
        let first = report(&mut state, now, 1);
        let _receiver = state
            .start_touch(&first, "pet-click.head", true, now)
            .unwrap();
        state.finish_touch(&first, Ok(Some("收到".into())));
        state.confirm(&confirm(&first), &Value::Null, "binding", ENABLED);
        state.cancel(cancel(&first), now);
        activity(&mut state, now, 2);
        state.clear_disabled(Flags {
            touch,
            activity: activity_enabled,
            ..ENABLED
        });
        let facts = state.take(version, ENABLED).unwrap_or_default();
        assert_eq!(facts.contains("收到"), touch && version == "binding");
        assert_eq!(
            facts.contains("追蝴蝶"),
            activity_enabled && version == "binding"
        );
    }
}

#[test]
fn reads_only_successful_visible_pairs_and_public_persona() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE chat_sessions(id TEXT,suite_id TEXT,current_message_id TEXT,archived_at TEXT);
        CREATE TABLE chat_messages(id TEXT,session_id TEXT,parent_id TEXT,role TEXT,status TEXT,include_in_ai_history INTEGER,content TEXT);
        CREATE TABLE chat_attachments(message_id TEXT);
        INSERT INTO chat_sessions VALUES('main','pet','a6',NULL);
        INSERT INTO chat_attachments VALUES('u4');
        INSERT INTO chat_messages VALUES('old','main','u6','assistant','completed',1,'替代分支');").unwrap();
    for i in 1..=6 {
        db.execute(
            "INSERT INTO chat_messages VALUES(?1,'main',?2,'user',NULL,1,?1)",
            [format!("u{i}"), format!("a{}", i - 1)],
        )
        .unwrap();
        db.execute(
            "INSERT INTO chat_messages VALUES(?1,'main',?2,'assistant',?3,1,?1)",
            rusqlite::params![
                format!("a{i}"),
                format!("u{i}"),
                if i == 5 { "failed" } else { "completed" }
            ],
        )
        .unwrap();
    }
    assert!(recent_pairs(&db, "wrong", "main").unwrap().is_empty());
    let pairs = recent_pairs(&db, "pet", "main").unwrap();
    assert_eq!(pairs, [2, 3, 6].map(|i| (format!("u{i}"), format!("a{i}"))));
    db.execute(
        "UPDATE chat_messages SET content=?1 WHERE id='a6'",
        ["🐱".repeat(2000)],
    )
    .unwrap();
    let latest = recent_pairs(&db, "pet", "main").unwrap();
    assert_eq!(latest.len(), 1);
    assert_eq!(
        latest[0].0.chars().count() + latest[0].1.chars().count(),
        1200
    );
    let suite = json!({"aiPersona":{"identity":{"name":"小Z", "avatarSrc":"private-image"},"memorySummary":"private-memory"}});
    let messages = touch_messages(&suite, &Value::Null, &touch_request(), pairs);
    assert!(messages[0].content.contains("小Z"));
    assert!(!messages[0].content.contains("private"));
    assert_eq!(messages.len(), 8);
}

#[test]
fn resolves_saved_upstream_model_and_rejects_other_services_and_disabled_connections() {
    let mut config = json!({"providerId":"openai-compatible","id":"connection","servicePresetId":"custom-openai-compatible",
        "baseURL":"http://127.0.0.1:3100/v1", "authPolicy":"none", "apiFormat":"openai-responses",
        "models":[{"id":"selected", "enabled":true, "apiFormat":"openai-chat-completions","upstreamModelId":"actual"}]});
    let selection = chat_database::ChatModelSelection {
        configuration_id: "connection".into(),
        model_id: "selected".into(),
    };
    let route =
        ai::HostedPiRoute::interaction_route(&selection, &config, &config["models"][0]).unwrap();
    assert_eq!(route.identity(), ("openai-compatible", "actual"));
    assert_eq!(
        serde_json::to_value(&route).unwrap()["apiFormat"],
        "openai-chat-completions"
    );
    config["baseURL"] = json!("http://127.0.0.1:3101/v1");
    assert!(
        route
            != ai::HostedPiRoute::interaction_route(&selection, &config, &config["models"][0])
                .unwrap()
    );
    config["enabled"] = json!(false);
    assert!(saved_model(&json!({"state":{"configurations":[config]}}), &selection).is_err());
}

#[test]
fn disabling_activity_preserves_an_in_flight_touch_and_interrupt_only_seals() {
    let now = Instant::now();
    let mut state = SuiteRuntime::default();
    activity(&mut state, now, 1);
    let request = report(&mut state, now, 2);
    state.clear_disabled(Flags {
        activity: false,
        ..ENABLED
    });
    let answer = state
        .start_touch(&request, "pet-click.head", true, now)
        .unwrap();
    state.clear_disabled(Flags {
        activity: false,
        ..ENABLED
    });
    assert!(!*answer.borrow());
    assert_eq!(
        state.finish_touch(&request, Ok(Some("收到".into()))).status,
        "reply"
    );
    state.confirm(&confirm(&request), &Value::Null, "binding", ENABLED);
    state.interrupt();
    state.interrupt();
    let facts = state.take("binding", ENABLED).unwrap();
    assert!(facts.contains("收到"));
    assert!(!facts.contains("追蝴蝶"));
}

#[test]
fn provider_defaults_match_the_same_saved_endpoint_only() {
    let config = json!({"providerId":"openrouter","id":"connection"});
    let selection = chat_database::ChatModelSelection {
        configuration_id: "connection".into(),
        model_id: "selected".into(),
    };
    let route = ai::HostedPiRoute::interaction_route(&selection, &config, &Value::Null).unwrap();
    let mut submitted = json!({ "providerId":"openrouter", "modelId":"selected", "selectedModelId":"selected",
        "credentialRef":"ai-connection:connection" });
    let default_route: ai::HostedPiRoute = serde_json::from_value(submitted.clone()).unwrap();
    assert!(default_route.matches_interaction_route(&route));
    submitted["baseUrl"] = json!("https://other.invalid/v1");
    let other: ai::HostedPiRoute = serde_json::from_value(submitted).unwrap();
    assert!(!other.matches_interaction_route(&route));
}

#[test]
fn main_webview_cannot_send_history_or_quoted_text() {
    let report = json!({"kind":"activity", "suiteId":"pet", "interactionId":"id", "version":"version",
        "playbackId":1,"actionGroupId":"group","materialId":"material", "atMs":0});
    assert!(serde_json::from_value::<PetInteractionReportRequest>(report.clone()).is_ok());
    for field in [
        "baseUrl",
        "apiKey",
        "history",
        "tools",
        "description",
        "text",
        "messages",
    ] {
        let mut invalid = report.clone();
        invalid[field] = json!("external");
        assert!(serde_json::from_value::<PetInteractionReportRequest>(invalid).is_err());
    }
    assert!(serde_json::from_value::<ai::HostedPiTurnContext>(
        json!({"desktopObservation":"external"})
    )
    .is_err());
    assert!(serde_json::from_value::<ai::HostedPiTurnContext>(
        json!({"modelRequestOptions":{"desktopObservation":"external"}})
    )
    .is_err());
}
