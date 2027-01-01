use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::{
    constants::{
        ACTION_PLAN_PROFILE_ID, DEFAULT_PROFILE_ID, HATCH_REFERENCE_DIRECTORY,
        HATCH_REFERENCE_MAX_BYTES, HATCH_RUN_SUBDIRECTORIES, TASK_SNAPSHOT_VERSION,
    },
    task_root::reject_symlink_path,
    write_hatch_run_json,
};

pub(super) struct HatchCreateRequest {
    pub(super) pet_name: String,
    pub(super) description: String,
    pub(super) style: String,
    pub(super) idle_motion_style: Option<String>,
    pub(super) interaction: Option<Value>,
    pub(super) action_plan: Value,
    pub(super) profile_id: String,
    generation_plan: Option<Value>,
    reference: Option<HatchCreateReference>,
}

struct HatchCreateReference {
    source_path: PathBuf,
}

pub(super) fn read_hatch_create_request(value: &Value) -> Result<HatchCreateRequest, String> {
    let profile_id = value
        .get("profileId")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_PROFILE_ID);
    if profile_id != DEFAULT_PROFILE_ID {
        return Err("Unsupported hatch task profile".to_string());
    }

    let pet_name = value
        .get("petName")
        .and_then(Value::as_str)
        .map(normalize_hatch_task_text)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Hatch task pet name is required".to_string())?;
    if pet_name.len() > 80 || contains_sensitive_hatch_task_text(&pet_name) {
        return Err("Invalid hatch task pet name".to_string());
    }

    let description = optional_hatch_create_text(value.get("description"), 500)?;
    let style = optional_hatch_create_text(value.get("style"), 240)?;
    // Both explicit choices are persisted: the assembler defaults an absent
    // field to vertical, so an author's "sway" must survive the hand-off.
    let idle_motion_style = match value.get("idleMotionStyle") {
        None => None,
        Some(Value::String(value)) if matches!(value.as_str(), "sway" | "vertical") => {
            Some(value.clone())
        }
        _ => return Err("Invalid hatch task idle motion style".to_string()),
    };
    let interaction = match value.get("interactionProfile") {
        None | Some(Value::Null) => None,
        Some(profile) => Some(
            super::interaction::validate_interaction_profile(profile)
                .map_err(|_| "Invalid hatch task interaction profile".to_string())?,
        ),
    };
    let (action_plan, run_profile_id) = match value.get("actionPlan") {
        None => (
            super::action_plan::neutral_minimal_plan(),
            DEFAULT_PROFILE_ID.to_string(),
        ),
        Some(plan) => (
            super::action_plan::validate_action_plan(plan)?,
            ACTION_PLAN_PROFILE_ID.to_string(),
        ),
    };
    if let Some(interaction) = interaction.as_ref() {
        super::action_plan::validate_plan_interaction(interaction, &action_plan)?;
    }
    let reference = read_hatch_create_reference(value.get("reference"))?;
    let generation_plan = value
        .get("generationPlan")
        .map(|plan| super::generation_plan::validate(plan, &action_plan, false))
        .transpose()?;
    if let (Some(plan), Some(reference)) = (&generation_plan, &reference) {
        if plan["references"][0]["sourcePath"].as_str() != reference.source_path.to_str() {
            return Err("Generation plan must include the approved reference first".to_owned());
        }
    }

    Ok(HatchCreateRequest {
        pet_name,
        description,
        style,
        idle_motion_style,
        interaction,
        action_plan,
        profile_id: run_profile_id,
        generation_plan,
        reference,
    })
}

pub(super) fn validate_persisted_idle_motion_style(request: &Value) -> Result<(), String> {
    let Some(value) = request
        .get("pet")
        .and_then(|pet| pet.get("idleMotionStyle"))
    else {
        return Ok(());
    };
    match value.as_str() {
        Some("sway" | "vertical") => Ok(()),
        _ => Err("Hatch task idle motion style is invalid".to_string()),
    }
}

fn read_hatch_create_reference(
    value: Option<&Value>,
) -> Result<Option<HatchCreateReference>, String> {
    let Some(value) = value else {
        return Ok(None);
    };
    let Some(reference) = value.as_object() else {
        return Ok(None);
    };
    let Some(source_path) = reference
        .get("sourcePath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };
    if source_path.contains('\0') {
        return Err("Invalid hatch task reference image".to_string());
    }

    Ok(Some(HatchCreateReference {
        source_path: PathBuf::from(source_path),
    }))
}

fn optional_hatch_create_text(value: Option<&Value>, max_len: usize) -> Result<String, String> {
    let Some(value) = value else {
        return Ok(String::new());
    };
    let Some(text) = value.as_str() else {
        return Ok(String::new());
    };
    let normalized = normalize_hatch_task_text(text);
    if normalized.len() > max_len || contains_sensitive_hatch_task_text(&normalized) {
        return Err("Invalid hatch task request text".to_string());
    }

    Ok(normalized)
}

fn normalize_hatch_task_text(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(super) fn write_prepared_hatch_run(
    run_dir: &Path,
    task_id: &str,
    request: &HatchCreateRequest,
) -> Result<(), String> {
    fs::create_dir_all(run_dir)
        .map_err(|_| "Hatch task run directory could not be created".to_string())?;
    reject_symlink_path(run_dir, "Hatch task run directory must not be a symlink")?;
    for relative_path in HATCH_RUN_SUBDIRECTORIES {
        let subdir = run_dir.join(relative_path);
        fs::create_dir_all(&subdir)
            .map_err(|_| "Hatch task run directory could not be created".to_string())?;
        reject_symlink_path(&subdir, "Hatch task run directory must not be a symlink")?;
    }
    let reference_manifest = stage_hatch_reference(run_dir, request.reference.as_ref())?;

    let pet_manifest = {
        let mut pet = Map::new();
        pet.insert("name".to_string(), json!(request.pet_name));
        pet.insert("description".to_string(), json!(request.description));
        pet.insert("style".to_string(), json!(request.style));
        if let Some(idle_motion_style) = request.idle_motion_style.as_ref() {
            pet.insert("idleMotionStyle".to_string(), json!(idle_motion_style));
        }
        if let Some(interaction) = request.interaction.as_ref() {
            pet.insert("interaction".to_string(), interaction.clone());
        }
        Value::Object(pet)
    };

    let mut profile_slots = Vec::new();
    let mut prompt_records = Vec::new();
    let mut jobs = Vec::new();
    let groups = request.action_plan["groups"]
        .as_array()
        .expect("validated action plan groups");
    for (group_index, group) in groups.iter().enumerate() {
        let group_id = group["id"].as_str().expect("validated action group id");
        let materials = group["visual"]["materials"]
            .as_array()
            .expect("validated action materials");
        for (material_index, material) in materials.iter().enumerate() {
            let material_id = material["id"].as_str().expect("validated material id");
            let slot_id = format!("{group_id}:{material_id}");
            let prompt_title = material["promptTitle"]
                .as_str()
                .expect("validated prompt title");
            let required = material["required"]
                .as_bool()
                .expect("validated required flag");
            let prompt_path =
                format!("prompts/{group_index}-{group_id}--{material_index}-{material_id}.txt");
            let stem = format!("{group_index}-{group_id}--{material_index}-{material_id}");
            profile_slots.push(json!({"id": slot_id, "prompt_title": prompt_title, "required": required, "binding": "active", "group_id": group_id, "material_id": material_id}));
            prompt_records.push(json!({"slot_id": slot_id, "group_id": group_id, "material_id": material_id, "prompt_title": prompt_title, "prompt_path": prompt_path, "required": required, "binding": "active"}));
            jobs.push(json!({
                "id": format!("{group_id}:{material_id}:1"), "slot_id": slot_id, "group_id": group_id,
                "material_id": material_id, "prompt_title": prompt_title, "prompt_path": prompt_path,
                "binding": "active", "required": required, "repeat_index": 1, "status": "pending", "attempts": 0,
                "raw_output_path": format!("raw/{stem}.png"), "transparent_output_path": format!("transparent/{stem}.webp"),
                "final_output_path": format!("final/{stem}.webp"),
                "repair": {"suggested_action": "generate", "last_error": ""}
            }));
        }
    }

    let mut request_manifest = json!({
        "format": "z-pet-hatch-run",
        "version": TASK_SNAPSHOT_VERSION,
        "pet": pet_manifest,
        "actionPlan": request.action_plan,
        "profile": {
            "id": request.profile_id,
            "asset_mode": "single-image",
            "slots": profile_slots,
        },
        "reference": reference_manifest,
        "prompts": prompt_records,
        "provider": {
            "id": "app-native-cli",
        },
        "paths": {
            "prompts_dir": "prompts",
            "raw_dir": "raw",
            "transparent_dir": "transparent",
            "qa_dir": "qa",
            "final_dir": "final",
            "jobs": "jobs.json",
        },
        "created_by": "z-pet-app",
        "appTaskId": task_id,
    });
    if let Some(plan) = &request.generation_plan {
        let staged = super::generation_plan::stage(run_dir, plan)?;
        request_manifest["generationPlanSha256"] =
            json!(super::generation_plan::fingerprint(&staged)?);
        request_manifest["generationPlan"] = staged;
    }
    let jobs_manifest = json!({
        "format": "z-pet-hatch-jobs",
        "version": TASK_SNAPSHOT_VERSION,
        "profile_id": request.profile_id,
        "jobs": jobs,
    });

    write_hatch_run_json(&run_dir.join("zpet_request.json"), &request_manifest)?;
    write_hatch_run_json(&run_dir.join("jobs.json"), &jobs_manifest)?;
    for (group_index, group) in groups.iter().enumerate() {
        let group_id = group["id"].as_str().expect("validated action group id");
        for (material_index, material) in group["visual"]["materials"]
            .as_array()
            .expect("validated action materials")
            .iter()
            .enumerate()
        {
            let material_id = material["id"].as_str().expect("validated material id");
            let prompt_path = run_dir.join("prompts").join(format!(
                "{group_index}-{group_id}--{material_index}-{material_id}.txt"
            ));
            fs::write(
                prompt_path,
                format!(
                    "{}\n",
                    material["prompt"].as_str().expect("validated prompt")
                ),
            )
            .map_err(|_| "Hatch task prompt file could not be written".to_string())?;
        }
    }

    Ok(())
}

fn stage_hatch_reference(
    run_dir: &Path,
    reference: Option<&HatchCreateReference>,
) -> Result<Value, String> {
    let Some(reference) = reference else {
        return Ok(Value::Null);
    };
    let source = resolve_hatch_reference_source(&reference.source_path)?;
    let file_name = source
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Invalid hatch task reference image".to_string())?
        .to_string();
    let suffix = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .filter(|value| matches!(value.as_str(), "png" | "jpg" | "jpeg" | "webp"))
        .ok_or_else(|| "Unsupported hatch task reference image".to_string())?;
    let metadata = source
        .metadata()
        .map_err(|_| "Hatch task reference image could not be read".to_string())?;
    if metadata.len() == 0 || metadata.len() > HATCH_REFERENCE_MAX_BYTES {
        return Err("Invalid hatch task reference image".to_string());
    }

    let reference_dir = run_dir.join(HATCH_REFERENCE_DIRECTORY);
    fs::create_dir_all(&reference_dir)
        .map_err(|_| "Hatch task reference image could not be staged".to_string())?;
    reject_symlink_path(
        &reference_dir,
        "Hatch task reference directory must not be a symlink",
    )?;
    let staged_path = reference_dir.join(format!("reference.{suffix}"));
    fs::copy(&source, &staged_path)
        .map_err(|_| "Hatch task reference image could not be staged".to_string())?;
    reject_symlink_path(
        &staged_path,
        "Hatch task reference image must not be a symlink",
    )?;
    let sha256 = sha256_file_hex(&staged_path)?;

    Ok(json!({
        "file_name": file_name,
        "path": staged_path
            .strip_prefix(run_dir)
            .map_err(|_| "Hatch task reference image could not be staged".to_string())?
            .to_string_lossy()
            .replace('\\', "/"),
        "sha256": sha256,
        "size_bytes": metadata.len(),
    }))
}

fn resolve_hatch_reference_source(source_path: &Path) -> Result<PathBuf, String> {
    if !source_path.is_absolute() {
        return Err("Hatch task reference image must be absolute".to_string());
    }
    let metadata = source_path
        .symlink_metadata()
        .map_err(|_| "Hatch task reference image was not found".to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("Hatch task reference image must not be a symlink".to_string());
    }
    if !metadata.is_file() {
        return Err("Hatch task reference path must be a file".to_string());
    }

    source_path
        .canonicalize()
        .map_err(|_| "Hatch task reference image could not be resolved".to_string())
}

fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path)
        .map_err(|_| "Hatch task reference image could not be read".to_string())?;
    let mut digest = Sha256::new();
    let mut buffer = [0_u8; 1024 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|_| "Hatch task reference image could not be read".to_string())?;
        if read == 0 {
            break;
        }
        digest.update(&buffer[..read]);
    }

    Ok(format!("{:x}", digest.finalize()))
}

pub(super) fn contains_sensitive_hatch_task_text(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    lower.contains("api key")
        || lower.contains("authorization")
        || lower.contains("bearer ")
        || lower.contains("sk-")
        || lower.contains("file://")
        || lower.contains("blob:")
        || lower.contains("http://")
        || lower.contains("https://")
        || value.contains("/Users/")
        || value.contains("/home/")
        || value.contains("/var/folders/")
        || value.contains(":\\")
}
