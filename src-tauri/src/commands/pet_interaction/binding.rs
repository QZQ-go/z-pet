use super::*;

fn active_suite<'a>(preferences: &'a Value, suite_id: &str) -> Result<&'a Value, &'static str> {
    if !bounded_id(suite_id) {
        return Err("suite-not-active");
    }
    if preferences["suiteLibrary"]["activeSuiteId"].as_str() != Some(suite_id) {
        return Err("suite-not-active");
    }
    preferences["suiteLibrary"]["suites"]
        .as_array()
        .and_then(|suites| {
            suites
                .iter()
                .find(|suite| suite["id"].as_str() == Some(suite_id))
        })
        .ok_or("suite-not-active")
}

fn load_preferences() -> Result<Value, &'static str> {
    let profile = Profile::detect().map_err(|_| "settings-unavailable")?;
    match preferences::PreferencesStore::new(&profile.data_root()).load() {
        preferences::LoadStatus::Ready { preferences, .. } => Ok(preferences),
        _ => Err("settings-unavailable"),
    }
}

pub(super) fn interaction_flags(preferences: &Value, suite_id: &str) -> Flags {
    let action_lines = preferences["actionLinesEnabled"].as_bool().unwrap_or(true);
    let flags = preferences["petInteractions"][suite_id].as_object();
    let touch = flags
        .and_then(|flags| flags.get("touchAi"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let activity = flags
        .and_then(|flags| flags.get("activityContext"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    Flags {
        action_lines,
        touch,
        activity,
    }
}

fn settings_state(settings: &Value) -> &Value {
    settings
        .get("state")
        .filter(|value| value.is_object())
        .unwrap_or(settings)
}

fn string_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

#[derive(Copy, Clone, Default)]
pub(super) struct Flags {
    pub action_lines: bool,
    pub touch: bool,
    pub activity: bool,
}

pub(super) struct Binding {
    pub suite: Value,
    pub flags: Flags,
    pub target: chat_turns::CompanionTarget,
    pub route: ai::HostedPiRoute,
    pub version: String,
    pub provider_name: String,
    pub model_name: String,
    pub context_window: Option<u32>,
}

pub(super) fn saved_model<'a>(
    settings: &'a Value,
    selection: &chat_database::ChatModelSelection,
) -> Result<(&'a Value, &'a Value), &'static str> {
    let config = settings_state(settings)["configurations"]
        .as_array()
        .and_then(|configs| {
            configs
                .iter()
                .find(|config| config["id"] == selection.configuration_id)
        })
        .filter(|config| config["enabled"] != false)
        .ok_or("model-unavailable")?;
    let model = config["models"]
        .as_array()
        .and_then(|models| {
            models
                .iter()
                .find(|model| model["id"] == selection.model_id)
        })
        .filter(|model| model["enabled"] == true)
        .ok_or("model-unavailable")?;
    Ok((config, model))
}

pub(super) struct InteractionModel<'a> {
    pub config: &'a Value,
    pub model: &'a Value,
    pub route: ai::HostedPiRoute,
}

pub(super) fn resolve_model<'a>(
    settings: &'a Value,
    saved: Option<&chat_database::ChatModelSelection>,
    has_main_chat: bool,
) -> Result<InteractionModel<'a>, &'static str> {
    if let Some(selection) = saved {
        let (config, model) = saved_model(settings, selection)?;
        let route = ai::HostedPiRoute::interaction_route(selection, config, model)?;
        return Ok(InteractionModel {
            config,
            model,
            route,
        });
    }
    if has_main_chat {
        return Err("model-not-selected");
    }

    // Honor the saved model pool order until the first main-chat admission
    // persists a choice. A status read does not assign a companion model.
    let order = settings_state(settings)
        .get("modelPoolOrder")
        .and_then(Value::as_array)
        .filter(|order| !order.is_empty())
        .ok_or("empty-model-pool")?;
    let mut first_blocked = None;
    for selection in order.iter().filter_map(|reference| {
        serde_json::from_value::<chat_database::ChatModelSelection>(reference.clone()).ok()
    }) {
        let Ok((config, model)) = saved_model(settings, &selection) else {
            continue;
        };
        if model["added"].as_bool() == Some(false) {
            continue;
        }
        let route = match ai::HostedPiRoute::interaction_route(&selection, config, model) {
            Ok(route) => route,
            Err(reason) => {
                first_blocked.get_or_insert(reason);
                continue;
            }
        };
        if route.interaction_ready()? {
            return Ok(InteractionModel {
                config,
                model,
                route,
            });
        }
        first_blocked.get_or_insert("missing-credential");
    }
    Err(first_blocked.unwrap_or("model-unavailable"))
}

pub(super) fn binding_version(
    suite: &Value,
    conversation_id: &str,
    model_version: i64,
    model: &Value,
    route: &ai::HostedPiRoute,
) -> Result<String, &'static str> {
    // First admission preserves the candidate ID and saves its initial model
    // at version 1. Carry observations across that step only for the same route.
    let identity = (suite, conversation_id, model_version.max(1), model, route);
    let bytes = serde_json::to_vec(&identity).map_err(|_| "settings-unavailable")?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

pub(super) fn resolve(suite_id: &str) -> Result<Binding, &'static str> {
    let preferences = load_preferences()?;
    let suite = active_suite(&preferences, suite_id)?;
    let target =
        chat_turns::interaction_companion_target(suite_id).map_err(|_| "host-unavailable")?;
    let settings = user_profile::read_settings_for_host().map_err(|_| "settings-unavailable")?;
    let InteractionModel {
        config,
        model,
        route,
    } = resolve_model(&settings, target.model_selection.as_ref(), target.exists)?;
    let context_window = model["contextWindowTokens"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok());
    Ok(Binding {
        version: binding_version(
            suite,
            &target.conversation_id,
            target.model_version,
            model,
            &route,
        )?,
        flags: interaction_flags(&preferences, suite_id),
        // Keep the version tied to the original data, including rejected entries.
        suite: suite_for_observation(suite),
        provider_name: string_field(config, "serviceName")
            .unwrap_or_else(|| route.identity().0.to_owned()),
        model_name: string_field(model, "displayName")
            .or_else(|| string_field(model, "id"))
            .unwrap_or_else(|| route.identity().1.to_owned()),
        route,
        target,
        context_window,
    })
}

pub(super) fn suite_changed(previous: &Value, next: &Value) -> bool {
    let Some(id) = previous["suiteLibrary"]["activeSuiteId"].as_str() else {
        return true;
    };
    active_suite(previous, id) != active_suite(next, id)
}
