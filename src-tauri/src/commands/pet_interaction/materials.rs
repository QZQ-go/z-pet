use super::*;

mod action_text;

/// The WebView acknowledges indices in its cleaned, in-memory action groups.
/// Use the same projection for confirmations and stage descriptions only.
pub(super) fn suite_for_observation(suite: &Value) -> Value {
    let mut copy = suite.clone();
    if let Some(groups) = copy
        .get_mut("actionGroupsV2")
        .and_then(|catalog| catalog.get_mut("groups"))
        .and_then(Value::as_array_mut)
    {
        for group in groups {
            action_text::normalize(group, &suite["clips"]);
        }
    }
    copy
}

pub(super) fn find_group<'a>(suite: &'a Value, group_id: &str) -> Result<&'a Value, &'static str> {
    suite["actionGroupsV2"]["groups"]
        .as_array()
        .and_then(|groups| {
            groups
                .iter()
                .find(|group| group["id"].as_str() == Some(group_id))
        })
        .filter(|group| matches!(group["lifecycle"]["state"].as_str(), None | Some("active")))
        .ok_or("action-unavailable")
}

pub(super) fn find_material<'a>(
    group: &'a Value,
    material_id: &str,
) -> Result<&'a Value, &'static str> {
    group["visual"]["materialPool"]["materials"]
        .as_array()
        .and_then(|materials| {
            materials
                .iter()
                .find(|material| action_text::material_id(material) == Some(material_id))
        })
        .filter(|material| material["enabled"].as_bool().unwrap_or(false))
        .ok_or("material-unavailable")
}

pub(super) fn validate_report_request(
    request: &PetInteractionReportRequest,
) -> Result<(), &'static str> {
    if !bounded_id(&request.suite_id)
        || request.playback_id == 0
        || !bounded_id(&request.version)
        || !bounded_id(&request.interaction_id)
        || !bounded_id(&request.action_group_id)
        || !bounded_id(&request.material_id)
        || request.version.len() > 128
        || request.kind != "touch" && request.kind != "activity"
    {
        return Err("invalid-request");
    }
    if request.clip_id.as_deref().is_some_and(|id| !bounded_id(id)) || request.at_ms > 86_400_000 {
        return Err("invalid-request");
    }
    match request.kind.as_str() {
        "touch"
            if request.touches.is_empty()
                || request.touches.len() > 8
                || request.total == 0
                || request.total > 128
                || request.total.min(8) != request.touches.len() as u32
                || request
                    .touches
                    .iter()
                    .any(|touch| touch != "head" && touch != "body")
                || request.clip_id.is_some()
                || request.at_ms != 0
                || request.completed =>
        {
            Err("invalid-request")
        }
        "activity"
            if !request.touches.is_empty()
                || request.total != 0
                || (request.clip_id.is_none() && request.at_ms != 0) =>
        {
            Err("invalid-request")
        }
        _ => Ok(()),
    }
}

pub(super) fn trigger_selection_contains(selection: &Value, action_group_id: &str) -> bool {
    match selection["type"].as_str() {
        Some("single") => selection["actionGroupId"].as_str() == Some(action_group_id),
        Some("pool") => selection["actionGroupIds"]
            .as_array()
            .is_some_and(|groups| {
                groups
                    .iter()
                    .any(|group| group.as_str() == Some(action_group_id))
            }),
        _ => false,
    }
}

pub(super) fn group_bound_to_trigger(suite: &Value, trigger: &str, action_group_id: &str) -> bool {
    if let Some(routes) = suite["actionRoutes"]["routes"].as_array() {
        return routes.iter().any(|route| {
            route["trigger"]["token"].as_str() == Some(trigger)
                && trigger_selection_contains(&route["selection"], action_group_id)
        });
    }
    if let Some(bindings) = suite["triggerBindings"].as_object() {
        let bound = bindings.get(trigger).and_then(Value::as_str);
        if trigger == "scheduler.free-activity" && bound == Some("scheduler.free-activity.pool") {
            return true;
        }
        return bound == Some(action_group_id);
    }
    suite["actionGroupsV2"]["groups"]
        .as_array()
        .and_then(|groups| {
            groups
                .iter()
                .find(|group| group["id"].as_str() == Some(action_group_id))
        })
        .is_some_and(|group| group["behavior"]["trigger"]["triggerRef"].as_str() == Some(trigger))
}

pub(super) fn touch_trigger(touch: &str) -> Option<&'static str> {
    match touch {
        "head" => Some("pet-click.head"),
        "body" => Some("pet-click.body"),
        _ => None,
    }
}

pub(super) fn activity_material_is_valid(
    suite: &Value,
    group: &Value,
    material: &Value,
    request: &PetInteractionReportRequest,
) -> bool {
    if group["behavior"]["stateGroupId"].as_str() != Some("free-activity")
        || group["visual"]["slotRef"].as_str() != Some("free-activity")
        || !group_bound_to_trigger(suite, "scheduler.free-activity", &request.action_group_id)
    {
        return false;
    }
    match request.clip_id.as_deref() {
        Some(clip_id) => {
            action_text::clip_binding(material) == Some(clip_id)
                && material["clipRef"]["enabled"].as_bool() == Some(true)
                && action_text::clip_duration_ms(&suite["clips"][clip_id])
                    .is_some_and(|duration| request.at_ms <= duration)
        }
        None => request.at_ms == 0,
    }
}

pub(super) fn touch_description(group: &Value, material_id: &str) -> Option<String> {
    let descriptions = group["descriptions"].as_array()?;
    descriptions.iter().find_map(|entry| {
        (entry["materialId"].as_str() == Some(material_id))
            .then(|| entry.get("description").and_then(Value::as_str))
            .flatten()
            .and_then(|text| clean_text(text, 160))
    })
}

pub(super) fn group_description(group: &Value) -> Option<String> {
    let text = clean_text(group["display"]["description"].as_str()?, 240)?;
    if matches!(
        text.as_str(),
        "属于自由活动动作池，按当前套组配置播放。"
            | "用户触发摸头反馈时使用的动作。"
            | "用户触发害羞反馈时使用的动作。"
            | "用户触发电话反馈时使用的动作。"
    ) {
        return None;
    }
    (group["id"].as_str() != Some(&text) && group["display"]["name"].as_str() != Some(&text))
        .then_some(text)
}

pub(super) fn activity_description(
    group: &Value,
    material_id: &str,
    clip_id: Option<&str>,
    at_ms: u64,
    completed: bool,
) -> Option<String> {
    let entries = group["descriptions"]
        .as_array()
        .map_or(&[][..], |entries| entries.as_slice());
    let entry = entries.iter().find(|entry| {
        entry["materialId"].as_str() == Some(material_id)
            && match clip_id {
                Some(clip_id) => entry["clipId"].as_str() == Some(clip_id),
                None => entry.get("clipId").is_none(),
            }
    });
    if let Some(cues) = entry.and_then(|entry| entry["cues"].as_array()) {
        if let Some(description) = cues
            .iter()
            .filter(|cue| cue["atMs"].as_u64().is_some_and(|value| value <= at_ms))
            .max_by_key(|cue| cue["atMs"].as_u64().unwrap_or_default())
            .and_then(|cue| cue["description"].as_str())
            .and_then(|text| clean_text(text, 160))
        {
            return Some(description);
        }
    }
    if clip_id.is_none() || completed {
        touch_description(group, material_id).or_else(|| group_description(group))
    } else {
        None
    }
}

pub(super) fn line_text(
    group: &Value,
    line_index: usize,
    cue_index: Option<usize>,
) -> Result<String, &'static str> {
    let line = group["lines"]
        .as_array()
        .and_then(|lines| lines.get(line_index))
        .ok_or("line-unavailable")?;
    if let Some(cue_index) = cue_index {
        line["cues"]
            .as_array()
            .and_then(|cues| cues.get(cue_index))
            .and_then(|cue| cue["text"].as_str())
            .and_then(|text| clean_text(text, MAX_TEXT_CODEPOINTS))
            .ok_or("line-unavailable")
    } else {
        line["text"]
            .as_str()
            .and_then(|text| clean_text(text, MAX_TEXT_CODEPOINTS))
            .ok_or("line-unavailable")
    }
}

pub(super) fn touch_line_text(
    group: &Value,
    interaction: &InteractionRecord,
    line_index: usize,
    cue_index: Option<usize>,
) -> Result<String, &'static str> {
    if cue_index.is_some() {
        return Err("line-unavailable");
    }
    let line = group["lines"]
        .as_array()
        .and_then(|lines| lines.get(line_index))
        .ok_or("line-unavailable")?;
    if line["trigger"].as_str() != Some(interaction.touch_trigger)
        || line["cues"].is_array()
        || line
            .get("materialId")
            .and_then(Value::as_str)
            .is_some_and(|material_id| material_id != interaction.request.material_id)
    {
        return Err("line-unavailable");
    }
    let repeated =
        interaction.request.touches.iter().rev().nth(1) == interaction.request.touches.last();
    if line["touch"]
        .as_str()
        .is_some_and(|touch| (touch == "single" && repeated) || (touch == "repeat" && !repeated))
    {
        return Err("line-unavailable");
    }
    line_text(group, line_index, None)
}

pub(super) fn activity_line_text(
    group: &Value,
    activity: &ActivityRecord,
    line_index: usize,
    cue_index: Option<usize>,
) -> Result<String, &'static str> {
    let line = group["lines"]
        .as_array()
        .and_then(|lines| lines.get(line_index))
        .ok_or("line-unavailable")?;
    if line["trigger"].as_str() != Some("scheduler.free-activity")
        || line
            .get("materialId")
            .and_then(Value::as_str)
            .is_some_and(|material_id| material_id != activity.request.material_id)
    {
        return Err("line-unavailable");
    }
    match activity.request.clip_id.as_deref() {
        Some(clip_id) => {
            if line["clipId"].as_str() != Some(clip_id)
                || line["materialId"].as_str() != Some(activity.request.material_id.as_str())
            {
                return Err("line-unavailable");
            }
            let cue_index = cue_index.ok_or("line-unavailable")?;
            let cue = line["cues"]
                .as_array()
                .and_then(|cues| cues.get(cue_index))
                .ok_or("line-unavailable")?;
            // A quote cannot have been spoken before its last authored glyph.
            // The WebView confirms the automatic tail only after it is visible.
            let last_point = cue["revealPoints"]
                .as_array()
                .and_then(|points| points.last())
                .unwrap_or(cue);
            if last_point["atMs"]
                .as_u64()
                .is_none_or(|at_ms| at_ms > activity.request.at_ms)
            {
                return Err("line-unavailable");
            }
            line_text(group, line_index, Some(cue_index))
        }
        None => {
            if line["cues"].is_array() || line.get("clipId").is_some() || cue_index.is_some() {
                return Err("line-unavailable");
            }
            line_text(group, line_index, None)
        }
    }
}
