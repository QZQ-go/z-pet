//! Pin image identities before the generation confirmation card. Confirmation
//! consumes one pending native request and stages only reverified bytes.
use super::super::{files, Suite};
use super::HostRequest;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

const MAX_REFERENCE_BYTES: u64 = 20 * 1024 * 1024;

struct Reference {
    original: PathBuf,
    canonical: PathBuf,
    pinned: files::PinnedTextResource,
    sha256: String,
}

pub(crate) struct PreparedHatchStart {
    request: Value,
    references: Vec<Reference>,
    settings_path: PathBuf,
}

impl PreparedHatchStart {
    pub(in crate::commands::assistant) fn prepare(
        state: &Suite,
        host: &HostRequest,
        settings_path: Option<&Path>,
    ) -> Result<Self, &'static str> {
        let plan = host.generation_plan.as_ref().ok_or("invalid-arguments")?;
        let credential_ref = plan["provider"]["credentialRef"]
            .as_str()
            .ok_or("invalid-arguments")?;
        // 用户 AI 设置属于 profile 的 canonical data，不在 application support 里。
        let settings_path = settings_path.ok_or("provider-settings-unavailable")?;
        crate::commands::hatch_tasks::generation_plan::validate_grsai_credential_binding(
            settings_path,
            credential_ref,
        )
        .map_err(|code| match code.as_str() {
            "hatch-image-credential-provider-mismatch" => "credential-provider-mismatch",
            _ => "provider-settings-unavailable",
        })?;
        let mut request = json!({
            "profileId": "neutral-minimal", "petName": host.pet_name,
            "generationPlan": plan,
        });
        for (key, value) in [
            (
                "description",
                host.hatch_description.as_ref().map(|v| json!(v)),
            ),
            ("style", host.style.as_ref().map(|v| json!(v))),
            ("interactionProfile", host.interaction_profile.clone()),
            ("actionPlan", host.action_plan.clone()),
        ] {
            if let Some(value) = value {
                request[key] = value;
            }
        }
        if let Some(path) = &host.reference_path {
            if plan["references"][0]["sourcePath"].as_str() != Some(path.as_str()) {
                return Err("invalid-arguments");
            }
            request["reference"] = json!({"kind":"image", "sourcePath":path});
        }
        let mut references = Vec::new();
        for reference in plan["references"].as_array().ok_or("invalid-arguments")? {
            let original = files::absolute(
                reference["sourcePath"]
                    .as_str()
                    .ok_or("invalid-arguments")?,
                &state.workspace,
            )?;
            state.permitted_path(&original)?;
            if fs::symlink_metadata(&original)
                .map_err(|_| "resource-not-found")?
                .file_type()
                .is_symlink()
            {
                return Err("resource-out-of-scope");
            }
            let canonical = original.canonicalize().map_err(|_| "resource-not-found")?;
            state.permitted_path(&canonical)?;
            let pinned = files::PinnedTextResource::prepare(
                canonical.parent().ok_or("invalid-path")?,
                Path::new(canonical.file_name().ok_or("invalid-path")?),
            )?;
            let bytes = pinned.read(MAX_REFERENCE_BYTES)?;
            if bytes.is_empty() {
                return Err("invalid-image");
            }
            references.push(Reference {
                original,
                canonical,
                pinned,
                sha256: files::hash(&bytes),
            });
        }
        Ok(Self {
            request,
            references,
            settings_path: settings_path.to_path_buf(),
        })
    }

    /// The source is checked again at confirmation. The fresh run consumes
    /// the checked bytes, so a later source edit cannot change the request.
    pub(crate) fn create_verified(mut self, task_root: &Path) -> Result<Value, String> {
        let credential_ref = self.request["generationPlan"]["provider"]["credentialRef"]
            .as_str()
            .ok_or_else(|| "invalid-arguments".to_owned())?;
        crate::commands::hatch_tasks::generation_plan::validate_grsai_credential_binding(
            &self.settings_path,
            credential_ref,
        )?;
        let mut verified = Vec::new();
        for reference in &self.references {
            if fs::symlink_metadata(&reference.original)
                .map(|info| info.file_type().is_symlink())
                .unwrap_or(true)
                || reference.original.canonicalize().ok().as_ref() != Some(&reference.canonical)
            {
                return Err("resource-changed".to_owned());
            }
            let bytes = reference
                .pinned
                .read(MAX_REFERENCE_BYTES)
                .map_err(str::to_owned)?;
            if files::hash(&bytes) != reference.sha256 {
                return Err("resource-changed".to_owned());
            }
            verified.push(bytes);
        }
        let temporary = tempfile::tempdir().map_err(|_| "reference-stage-failed".to_owned())?;
        let directory = temporary
            .path()
            .canonicalize()
            .map_err(|_| "reference-stage-failed".to_owned())?;
        for (index, (reference, bytes)) in self.references.iter().zip(verified).enumerate() {
            let extension = reference
                .canonical
                .extension()
                .and_then(|v| v.to_str())
                .filter(|value| {
                    matches!(
                        value.to_ascii_lowercase().as_str(),
                        "png" | "jpg" | "jpeg" | "webp"
                    )
                })
                .ok_or("unsupported-image".to_owned())?;
            let path = directory.join(format!("plan-{index}.{extension}"));
            fs::write(&path, bytes).map_err(|_| "reference-stage-failed".to_owned())?;
            self.request["generationPlan"]["references"][index]["sourcePath"] = json!(path);
            if index == 0 && self.request.get("reference").is_some() {
                self.request["reference"]["sourcePath"] = json!(path);
            }
        }
        let created =
            crate::commands::hatch_tasks::create_hatch_task_in_root(task_root, &self.request)?;
        let task_id = created["taskId"]
            .as_str()
            .ok_or("hatch-command-failed".to_owned())?;
        let staged: Value = serde_json::from_slice(
            &fs::read(task_root.join(task_id).join("run/zpet_request.json"))
                .map_err(|_| "reference-stage-failed".to_owned())?,
        )
        .map_err(|_| "reference-stage-failed".to_owned())?;
        for (index, reference) in self.references.iter().enumerate() {
            if staged["generationPlan"]["references"][index]["sha256"].as_str()
                != Some(&reference.sha256)
            {
                return Err("resource-changed".to_owned());
            }
        }
        Ok(created)
    }
}
