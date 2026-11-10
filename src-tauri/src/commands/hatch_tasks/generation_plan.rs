//! Versioned generation intent, separate from package behavior and legacy Hatch runs.
//! Provider adapters must explicitly consume this contract; the legacy CLI must
//! never silently ignore its model, reference order or spending bounds.
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};

use super::{constants::HATCH_REFERENCE_MAX_BYTES, task_root::resolve_required_run_file};

fn invalid() -> String {
    "Invalid hatch generation plan".to_owned()
}
fn object<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, String> {
    let object = value.as_object().ok_or_else(invalid)?;
    if object.len() != keys.len() || object.keys().any(|key| !keys.contains(&key.as_str())) {
        return Err(invalid());
    }
    Ok(object)
}
fn text<'a>(value: &'a Value, max: usize) -> Result<&'a str, String> {
    value
        .as_str()
        .filter(|value| {
            !value.trim().is_empty() && value.len() <= max && !value.chars().any(char::is_control)
        })
        .ok_or_else(invalid)
}
pub(super) fn valid_role(value: &Value) -> bool {
    matches!(
        value.as_str(),
        Some("identity" | "style" | "pose" | "composition" | "detail")
    )
}
pub(crate) fn valid_credential_ref(value: &str) -> bool {
    value.strip_prefix("ai-connection:").is_some_and(|id| {
        !id.is_empty()
            && id.len() <= 128
            && id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
    })
}

const MAX_AI_SETTINGS_BYTES: u64 = 16 * 1024 * 1024;

/// Grsai receives only a credential owned by an explicitly configured
/// OpenAI-compatible connection targeting one of its supported HTTPS hosts.
pub(crate) fn validate_grsai_credential_binding(
    settings_path: &Path,
    credential_ref: &str,
) -> Result<(), String> {
    let connection_id = credential_ref
        .strip_prefix("ai-connection:")
        .filter(|_| valid_credential_ref(credential_ref))
        .ok_or_else(|| "hatch-image-credential-provider-mismatch".to_owned())?;
    let parent = settings_path
        .parent()
        .ok_or_else(|| "hatch-image-provider-settings-unavailable".to_owned())?;
    let name = settings_path
        .file_name()
        .ok_or_else(|| "hatch-image-provider-settings-unavailable".to_owned())?;
    let pinned = crate::commands::assistant::PinnedTextResource::prepare(
        parent,
        Path::new(name),
    )
    .map_err(|_| "hatch-image-provider-settings-unavailable".to_owned())?;
    let bytes = pinned
        .read(MAX_AI_SETTINGS_BYTES)
        .map_err(|_| "hatch-image-provider-settings-unavailable".to_owned())?;
    let settings: Value = serde_json::from_slice(&bytes)
        .map_err(|_| "hatch-image-provider-settings-unavailable".to_owned())?;
    let configurations = settings["state"]["configurations"]
        .as_array()
        .ok_or_else(|| "hatch-image-provider-settings-unavailable".to_owned())?;
    let matches = configurations
        .iter()
        .filter(|configuration| configuration["credentialRef"] == credential_ref)
        .collect::<Vec<_>>();
    if matches.len() != 1 {
        return Err("hatch-image-credential-provider-mismatch".to_owned());
    }
    let configuration = matches[0];
    if configuration["id"] != connection_id
        || configuration["providerId"] != "openai-compatible"
        || configuration
            .get("servicePresetId")
            .is_some_and(|preset| preset != "custom-openai-compatible")
    {
        return Err("hatch-image-credential-provider-mismatch".to_owned());
    }
    let base_url = configuration["baseURL"]
        .as_str()
        .ok_or_else(|| "hatch-image-credential-provider-mismatch".to_owned())?;
    let url = reqwest::Url::parse(base_url)
        .map_err(|_| "hatch-image-credential-provider-mismatch".to_owned())?;
    if url.scheme() != "https"
        || !matches!(url.host_str(), Some("grsai.dakka.com.cn" | "grsaiapi.com"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("hatch-image-credential-provider-mismatch".to_owned());
    }
    Ok(())
}

fn action_outputs(action_plan: &Value) -> Result<HashMap<String, String>, String> {
    let mut outputs = HashMap::new();
    for group in action_plan["groups"].as_array().ok_or_else(invalid)? {
        for material in group["visual"]["materials"]
            .as_array()
            .ok_or_else(invalid)?
        {
            outputs.insert(
                format!(
                    "{}:{}",
                    group["id"].as_str().ok_or_else(invalid)?,
                    material["id"].as_str().ok_or_else(invalid)?
                ),
                material["prompt"].as_str().ok_or_else(invalid)?.to_owned(),
            );
        }
    }
    Ok(outputs)
}

pub(crate) fn validate(value: &Value, action_plan: &Value, stored: bool) -> Result<Value, String> {
    if serde_json::to_vec(value).map_err(|_| invalid())?.len() > 96 * 1024 {
        return Err(invalid());
    }
    object(
        value,
        &[
            "format",
            "version",
            "provider",
            "parameters",
            "packageVersion",
            "references",
            "outputs",
            "budget",
        ],
    )?;
    if value["format"] != "z-pet-generation-plan" || value["version"].as_u64() != Some(1) {
        return Err(invalid());
    }
    let package_version = text(&value["packageVersion"], 64)?;
    if !package_version.as_bytes()[0].is_ascii_alphanumeric()
        || !package_version
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-' | b'+'))
    {
        return Err(invalid());
    }
    object(
        &value["provider"],
        &["id", "model", "endpoint", "credentialRef"],
    )?;
    let provider_id = text(&value["provider"]["id"], 80)?;
    if provider_id != "grsai" {
        return Err(invalid());
    }
    let endpoint = text(&value["provider"]["endpoint"], 2048)?;
    if !matches!(
        endpoint,
        "https://grsai.dakka.com.cn" | "https://grsaiapi.com"
    ) {
        return Err(invalid());
    }
    let url = reqwest::Url::parse(endpoint).map_err(|_| invalid())?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || url.username() != ""
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid());
    }
    let credential = text(&value["provider"]["credentialRef"], 142)?;
    if !valid_credential_ref(credential) {
        return Err(invalid());
    }
    let model = text(&value["provider"]["model"], 240)?;
    if model.contains("://") || model.contains('\\') {
        return Err(invalid());
    }
    object(
        &value["parameters"],
        &["quality", "dimensions", "background", "outputFormat"],
    )?;
    if !matches!(
        value["parameters"]["quality"].as_str(),
        Some("auto" | "low" | "medium" | "high" | "xhigh" | "max")
    ) || value["parameters"]["background"] != "transparent"
        || value["parameters"]["outputFormat"] != "png"
    {
        return Err(invalid());
    }
    let dimensions = text(&value["parameters"]["dimensions"], 16)?;
    let (width, height) = dimensions.split_once('x').ok_or_else(invalid)?;
    let width = width.parse::<u64>().map_err(|_| invalid())?;
    let height = height.parse::<u64>().map_err(|_| invalid())?;
    if width == 0
        || height == 0
        || width > 3840
        || height > 3840
        || width % 16 != 0
        || height % 16 != 0
        || width.max(height) > width.min(height) * 3
        || !(655360..=8294400).contains(&(width * height))
    {
        return Err(invalid());
    }
    if model != "gpt-image-2.5-sunburst" {
        return Err("hatch-image-model-unsupported".to_owned());
    }
    let references = value["references"]
        .as_array()
        .filter(|refs| refs.len() <= 4)
        .ok_or_else(invalid)?;
    for reference in references {
        if stored {
            object(reference, &["role", "path", "sha256", "size_bytes"])?;
            let path = text(&reference["path"], 128)?;
            if !path.starts_with("reference/")
                || path.contains("..")
                || path.contains('\\')
                || path.matches('/').count() != 1
            {
                return Err(invalid());
            }
            let hash = text(&reference["sha256"], 64)?;
            if hash.len() != 64
                || !hash
                    .bytes()
                    .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
            {
                return Err(invalid());
            }
            if !reference["size_bytes"]
                .as_u64()
                .is_some_and(|bytes| bytes > 0 && bytes <= HATCH_REFERENCE_MAX_BYTES)
            {
                return Err(invalid());
            }
        } else {
            object(reference, &["role", "sourcePath"])?;
            let source = text(&reference["sourcePath"], 4096)?;
            if !Path::new(source).is_absolute() {
                return Err(invalid());
            }
        }
        if !valid_role(&reference["role"]) {
            return Err(invalid());
        }
    }
    let outputs = value["outputs"]
        .as_array()
        .filter(|outputs| !outputs.is_empty() && outputs.len() <= 128)
        .ok_or_else(invalid)?;
    let expected = action_outputs(action_plan)?;
    if expected.len() != outputs.len() {
        return Err(invalid());
    }
    let mut ids = HashSet::new();
    for output in outputs {
        object(output, &["groupId", "materialId", "prompt"])?;
        let group = text(&output["groupId"], 80)?;
        let material = text(&output["materialId"], 80)?;
        let id = format!("{group}:{material}");
        if !ids.insert(id.clone())
            || expected.get(&id).map(String::as_str) != output["prompt"].as_str()
        {
            return Err(invalid());
        }
    }
    object(&value["budget"], &["maxRequests", "maxAttemptsPerOutput"])?;
    let requests = value["budget"]["maxRequests"]
        .as_u64()
        .filter(|count| *count >= outputs.len() as u64 && *count <= 256)
        .ok_or_else(invalid)?;
    let attempts = value["budget"]["maxAttemptsPerOutput"]
        .as_u64()
        .filter(|count| (1..=4).contains(count))
        .ok_or_else(invalid)?;
    if requests > outputs.len() as u64 * attempts {
        return Err(invalid());
    }
    Ok(value.clone())
}

/// Stages ordered reference bytes, dropping original source paths. SHA-256 and
/// byte count describe the exact bytes that a provider adapter may send.
pub(super) fn stage(run_dir: &Path, plan: &Value) -> Result<Value, String> {
    use std::io::Read;
    let mut normalized = plan.clone();
    let mut staged = Vec::new();
    fs::create_dir_all(run_dir.join("reference")).map_err(|_| invalid())?;
    super::task_root::reject_symlink_path(
        &run_dir.join("reference"),
        "Hatch reference directory must not be a symlink",
    )?;
    for (index, reference) in plan["references"]
        .as_array()
        .ok_or_else(invalid)?
        .iter()
        .enumerate()
    {
        let source = Path::new(reference["sourcePath"].as_str().ok_or_else(invalid)?);
        let metadata = source.symlink_metadata().map_err(|_| invalid())?;
        if !metadata.is_file()
            || metadata.file_type().is_symlink()
            || metadata.len() == 0
            || metadata.len() > HATCH_REFERENCE_MAX_BYTES
        {
            return Err(invalid());
        }
        let suffix = source
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
            .filter(|suffix| matches!(suffix.as_str(), "png" | "jpg" | "jpeg" | "webp"))
            .ok_or_else(invalid)?;
        let mut bytes = Vec::new();
        fs::File::open(source)
            .map_err(|_| invalid())?
            .take(HATCH_REFERENCE_MAX_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| invalid())?;
        if bytes.is_empty() || bytes.len() as u64 > HATCH_REFERENCE_MAX_BYTES {
            return Err(invalid());
        }
        let mut reader = image::ImageReader::new(std::io::Cursor::new(&bytes))
            .with_guessed_format()
            .map_err(|_| invalid())?;
        if !matches!(
            reader.format(),
            Some(image::ImageFormat::Png | image::ImageFormat::Jpeg | image::ImageFormat::WebP)
        ) {
            return Err(invalid());
        }
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(192 * 1024 * 1024);
        reader.limits(limits);
        reader.decode().map_err(|_| invalid())?;
        let path = format!("reference/plan-{index}.{suffix}");
        fs::write(run_dir.join(&path), &bytes).map_err(|_| invalid())?;
        staged.push(json!({"role": reference["role"], "path": path, "sha256": format!("{:x}", Sha256::digest(&bytes)), "size_bytes": bytes.len()}));
    }
    normalized["references"] = json!(staged);
    Ok(normalized)
}

pub(super) fn fingerprint(plan: &Value) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(plan).map_err(|_| invalid())?)
    ))
}

/// Existing runs without this field keep legacy semantics. Once present, both
/// the plan and its material/reference bytes must continue to match.
pub(super) fn validate_run(run_dir: &Path, request: &Value) -> Result<(), String> {
    let Some(plan) = request.get("generationPlan") else {
        return Ok(());
    };
    validate(plan, &request["actionPlan"], true)?;
    if request["generationPlanSha256"].as_str() != Some(fingerprint(plan)?.as_str()) {
        return Err(invalid());
    }
    for reference in plan["references"].as_array().ok_or_else(invalid)? {
        let path =
            resolve_required_run_file(run_dir, reference["path"].as_str().ok_or_else(invalid)?)?;
        let metadata = path.metadata().map_err(|_| invalid())?;
        if metadata.len() != reference["size_bytes"].as_u64().ok_or_else(invalid)? {
            return Err(invalid());
        }
        let bytes = fs::read(path).map_err(|_| invalid())?;
        if reference["sha256"].as_str() != Some(format!("{:x}", Sha256::digest(bytes)).as_str()) {
            return Err(invalid());
        }
    }
    let prompts = request["prompts"].as_array().ok_or_else(invalid)?;
    if prompts.len() != plan["outputs"].as_array().ok_or_else(invalid)?.len() {
        return Err(invalid());
    }
    let mut prompt_ids = HashSet::new();
    for prompt in prompts {
        let group_id = prompt["group_id"].as_str().ok_or_else(invalid)?;
        let material_id = prompt["material_id"].as_str().ok_or_else(invalid)?;
        if !prompt_ids.insert(format!("{group_id}:{material_id}")) {
            return Err(invalid());
        }
        let output = plan["outputs"]
            .as_array()
            .ok_or_else(invalid)?
            .iter()
            .find(|output| output["groupId"] == group_id && output["materialId"] == material_id)
            .ok_or_else(invalid)?;
        let path = resolve_required_run_file(
            run_dir,
            prompt["prompt_path"].as_str().ok_or_else(invalid)?,
        )?;
        if path.metadata().map_err(|_| invalid())?.len() > 8193 {
            return Err(invalid());
        }
        let actual = fs::read_to_string(path).map_err(|_| invalid())?;
        if actual != format!("{}\n", output["prompt"].as_str().ok_or_else(invalid)?) {
            return Err(invalid());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn plan(action: &Value) -> Value {
        let outputs: Vec<Value> = action["groups"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|group| {
                group["visual"]["materials"].as_array().unwrap().iter().map(|material| json!({
                "groupId": group["id"], "materialId": material["id"], "prompt": material["prompt"]
            })).collect::<Vec<_>>()
            })
            .collect();
        json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0","provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:acceptance-images"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[],"outputs":outputs,"budget":{"maxRequests":2,"maxAttemptsPerOutput":2}})
    }

    fn write_settings(root: &Path, configurations: Value) -> PathBuf {
        let path = root.canonicalize().unwrap().join("ai-settings.json");
        fs::write(
            &path,
            serde_json::to_vec(&json!({"state":{"configurations":configurations}})).unwrap(),
        )
        .unwrap();
        path
    }

    fn grsai_connection() -> Value {
        json!({
            "id":"image-connection",
            "credentialRef":"ai-connection:image-connection",
            "providerId":"openai-compatible",
            "servicePresetId":"custom-openai-compatible",
            "baseURL":"https://grsai.dakka.com.cn/v1"
        })
    }

    #[test]
    fn grsai_credential_requires_a_unique_connection_pinned_to_a_supported_endpoint() {
        let root = tempfile::tempdir().unwrap();
        let settings = write_settings(root.path(), json!([grsai_connection()]));
        assert!(validate_grsai_credential_binding(
            &settings,
            "ai-connection:image-connection"
        )
        .is_ok());

        for configuration in [
            {
                let mut value = grsai_connection();
                value["providerId"] = json!("anthropic");
                value
            },
            {
                let mut value = grsai_connection();
                value["baseURL"] = json!("https://api.anthropic.com/v1");
                value
            },
            {
                let mut value = grsai_connection();
                value["servicePresetId"] = json!("openai");
                value
            },
            {
                let mut value = grsai_connection();
                value["id"] = json!("different-connection");
                value
            },
        ] {
            let settings = write_settings(root.path(), json!([configuration]));
            assert_eq!(
                validate_grsai_credential_binding(
                    &settings,
                    "ai-connection:image-connection"
                )
                .unwrap_err(),
                "hatch-image-credential-provider-mismatch"
            );
        }

        let settings = write_settings(
            root.path(),
            json!([grsai_connection(), grsai_connection()]),
        );
        assert_eq!(
            validate_grsai_credential_binding(
                &settings,
                "ai-connection:image-connection"
            )
            .unwrap_err(),
            "hatch-image-credential-provider-mismatch"
        );
        assert_eq!(
            validate_grsai_credential_binding(&root.path().join("missing.json"), "ai-connection:image-connection")
                .unwrap_err(),
            "hatch-image-provider-settings-unavailable"
        );
        fs::write(root.path().join("ai-settings.json"), b"broken").unwrap();
        assert_eq!(
            validate_grsai_credential_binding(
                &root.path().join("ai-settings.json"),
                "ai-connection:image-connection"
            )
            .unwrap_err(),
            "hatch-image-provider-settings-unavailable"
        );
    }

    #[test]
    fn generation_plan_freezes_full_prompt_model_and_budget() {
        let action = super::super::action_plan::neutral_minimal_plan();
        let valid = plan(&action);
        assert_eq!(validate(&valid, &action, false).unwrap(), valid);
        for invalid_plan in [
            {
                let mut value = valid.clone();
                value["outputs"][0]["prompt"] = json!("just a title");
                value
            },
            {
                let mut value = valid.clone();
                value["provider"]["apiKey"] = json!("secret");
                value
            },
            {
                let mut value = valid.clone();
                value["provider"]["endpoint"] = json!("https://attacker.invalid");
                value
            },
            {
                let mut value = valid.clone();
                value["budget"]["maxRequests"] = json!(3);
                value
            },
            {
                let mut value = valid.clone();
                value["budget"]["maxAttemptsPerOutput"] = json!(0);
                value
            },
            {
                let mut value = valid.clone();
                value["version"] = json!(2);
                value
            },
            {
                let mut value = valid.clone();
                value["packageVersion"] = json!(".hidden");
                value
            },
        ] {
            assert!(validate(&invalid_plan, &action, false).is_err());
        }
    }

    #[test]
    fn generation_plan_stages_ordered_role_references_and_detects_changed_bytes() {
        let root = tempfile::tempdir().unwrap();
        let run_dir = root.path().join("run");
        fs::create_dir_all(&run_dir).unwrap();
        let run_dir = run_dir.canonicalize().unwrap();
        let identity = root.path().join("角色 图.png");
        let style = root.path().join("style.webp");
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(2, 2)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let mut webp = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(3, 2)
            .write_to(&mut webp, image::ImageFormat::WebP)
            .unwrap();
        fs::write(&identity, png.get_ref()).unwrap();
        fs::write(&style, webp.get_ref()).unwrap();
        let action = super::super::action_plan::neutral_minimal_plan();
        let mut input = plan(&action);
        input["references"] = json!([
            {"role":"identity","sourcePath":identity},
            {"role":"style","sourcePath":style},
        ]);
        validate(&input, &action, false).unwrap();
        let staged = stage(&run_dir, &input).unwrap();
        assert_eq!(staged["references"][0]["role"], "identity");
        assert_eq!(staged["references"][1]["role"], "style");
        assert!(!serde_json::to_string(&staged)
            .unwrap()
            .contains(root.path().to_str().unwrap()));
        validate(&staged, &action, true).unwrap();
        let output = &staged["outputs"][0];
        fs::create_dir_all(run_dir.join("prompts")).unwrap();
        fs::write(
            run_dir.join("prompts/idle.txt"),
            format!("{}\n", output["prompt"].as_str().unwrap()),
        )
        .unwrap();
        let request = json!({"actionPlan":action,"generationPlan":staged,"generationPlanSha256":fingerprint(&staged).unwrap(),"prompts":[{"group_id":output["groupId"],"material_id":output["materialId"],"prompt_path":"prompts/idle.txt"}]});
        validate_run(&run_dir, &request).unwrap();
        fs::write(
            run_dir.join(staged["references"][0]["path"].as_str().unwrap()),
            b"replacement",
        )
        .unwrap();
        assert!(validate_run(&run_dir, &request).is_err());
    }

    #[test]
    fn generation_plan_rechecks_approval_fingerprint_and_actual_prompt_files() {
        let root = tempfile::tempdir().unwrap();
        let action = super::super::action_plan::neutral_minimal_plan();
        let input = plan(&action);
        let snapshot = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"生成验收","generationPlan":input}),
        )
        .unwrap();
        let task_dir = root
            .path()
            .join(snapshot["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run_dir = task_dir.join("run");
        let request = super::super::read_required_run_json(&run_dir, "zpet_request.json").unwrap();
        validate_run(&run_dir, &request).unwrap();
        let mut changed = request.clone();
        changed["generationPlan"]["provider"]["model"] = json!("changed-model");
        assert!(validate_run(&run_dir, &changed).is_err());
        fs::write(
            run_dir.join(request["prompts"][0]["prompt_path"].as_str().unwrap()),
            b"changed prompt\n",
        )
        .unwrap();
        assert!(super::super::get_hatch_task_status_from_resolved_task_dir(&task_dir).is_err());
    }

    #[test]
    fn generation_plan_preserves_legacy_runs_without_inventing_new_intent() {
        let root = tempfile::tempdir().unwrap();
        assert!(validate_run(
            root.path(),
            &json!({"format":"z-pet-hatch-run","version":1})
        )
        .is_ok());
    }
}
