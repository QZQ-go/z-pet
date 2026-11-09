//! Bounded, read-only handoff of existing generated images. Callers select only
//! an opaque task and a declared slot; private paths and provider URLs never
//! cross the assistant boundary. This module never starts generation.

use crate::commands::assistant::PinnedTextResource;
use image::{ImageFormat, ImageReader, Limits};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::Cursor,
    path::{Path, PathBuf},
};

pub(crate) const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;

pub(crate) struct HatchImage {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
    pub media_type: &'static str,
    pub sha256: String,
    pub stage: &'static str,
}

fn manifest(root: &Path, task_id: &str) -> Result<(PathBuf, Value, Value), &'static str> {
    if !super::task_root::is_safe_hatch_task_id(task_id) {
        return Err("invalid-arguments");
    }
    let task = super::task_root::resolve_hatch_task_dir_in_root(root, task_id)
        .map_err(|_| "hatch-task-not-found")?;
    // Pin the complete task/run ancestry, then refuse symlink parents or files.
    let run_path = task.join("run");
    let run = super::task_root::resolve_hatch_run_dir(
        run_path.to_str().ok_or("hatch-image-unavailable")?,
    )
    .map_err(|_| "hatch-image-unavailable")?;
    if run != task.join("run") {
        return Err("hatch-image-unavailable");
    }
    let read_json = |name: &str| -> Result<Value, &'static str> {
        let bytes = PinnedTextResource::prepare(&run, Path::new(name))
            .and_then(|resource| resource.read(1024 * 1024))
            .map_err(|_| "hatch-image-unavailable")?;
        serde_json::from_slice(&bytes).map_err(|_| "hatch-image-unavailable")
    };
    let request = read_json("zpet_request.json")?;
    if request["format"] != "z-pet-hatch-run" || request["appTaskId"] != task_id {
        return Err("hatch-image-unavailable");
    }
    super::action_plan::validate_run_action_plan(&request)
        .map_err(|_| "hatch-image-unavailable")?;
    let jobs = read_json("jobs.json")?;
    if jobs["format"] != "z-pet-hatch-jobs"
        || jobs["jobs"].as_array().is_none_or(|jobs| jobs.len() > 128)
    {
        return Err("hatch-image-unavailable");
    }
    Ok((run, request, jobs))
}

fn read_slot(
    run: &Path,
    request: &Value,
    jobs: &Value,
    slot_id: &str,
    remaining: &mut u64,
) -> Result<HatchImage, &'static str> {
    if !super::task_root::is_safe_hatch_slot_id(slot_id) {
        return Err("invalid-arguments");
    }
    // Recompute native output names from the validated action plan. A tampered
    // jobs path cannot select another managed resource or an absolute file.
    let groups = request["actionPlan"]["groups"]
        .as_array()
        .ok_or("hatch-image-unavailable")?;
    let mut stem = None;
    for (group_index, group) in groups.iter().enumerate() {
        let group_id = group["id"].as_str().ok_or("hatch-image-unavailable")?;
        for (material_index, material) in group["visual"]["materials"]
            .as_array()
            .ok_or("hatch-image-unavailable")?
            .iter()
            .enumerate()
        {
            let material_id = material["id"].as_str().ok_or("hatch-image-unavailable")?;
            if format!("{group_id}:{material_id}") == slot_id {
                if stem.is_some() {
                    return Err("hatch-image-unavailable");
                }
                stem = Some(format!(
                    "{group_index}-{group_id}--{material_index}-{material_id}"
                ));
            }
        }
    }
    let stem = stem.ok_or("hatch-image-not-found")?;
    let mut matches = jobs["jobs"]
        .as_array()
        .ok_or("hatch-image-unavailable")?
        .iter()
        .filter(|job| job["slot_id"] == slot_id);
    let job = matches.next().ok_or("hatch-image-not-found")?;
    if matches.next().is_some() {
        return Err("hatch-image-unavailable");
    }
    if job["status"] != "completed" {
        return Err("hatch-image-not-ready");
    }
    let (stage, field, relative) = if job["final_exists"] == true {
        ("final", "final_output_path", format!("final/{stem}.webp"))
    } else if job["raw_exists"] == true {
        ("raw", "raw_output_path", format!("raw/{stem}.png"))
    } else {
        return Err("hatch-image-not-ready");
    };
    if job[field] != relative {
        return Err("hatch-image-unavailable");
    }
    let bytes = PinnedTextResource::prepare(run, Path::new(&relative))
        .and_then(|resource| resource.read(MAX_IMAGE_BYTES.min(*remaining)))
        .map_err(|_| "hatch-image-unavailable")?;
    *remaining = remaining.saturating_sub(bytes.len() as u64);
    if bytes.is_empty() || bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("attachment-too-large");
    }
    let mut reader = ImageReader::new(Cursor::new(&bytes))
        .with_guessed_format()
        .map_err(|_| "unsupported-media-type")?;
    let (extension, media_type) = match reader.format() {
        Some(ImageFormat::Png) => ("png", "image/png"),
        Some(ImageFormat::Jpeg) => ("jpg", "image/jpeg"),
        Some(ImageFormat::WebP) => ("webp", "image/webp"),
        _ => return Err("unsupported-media-type"),
    };
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(192 * 1024 * 1024);
    reader.limits(limits);
    let sha256 = format!("{:x}", Sha256::digest(&bytes));
    // Polling still hashes the bounded current bytes. A tiny content-keyed
    // cache avoids decoding unchanged 4K candidates on every status poll.
    static DECODED: std::sync::OnceLock<std::sync::Mutex<std::collections::VecDeque<String>>> =
        std::sync::OnceLock::new();
    let cache = DECODED.get_or_init(Default::default);
    let known = cache
        .lock()
        .map_err(|_| "hatch-image-unavailable")?
        .contains(&sha256);
    if !known {
        let decoded = reader.decode().map_err(|_| "invalid-image")?;
        if decoded.width() == 0 || decoded.height() == 0 {
            return Err("invalid-image");
        }
        if decoded.color().has_alpha() && !decoded.to_rgba8().pixels().any(|pixel| pixel[3] > 8) {
            return Err("invalid-image");
        }
        let mut cache = cache.lock().map_err(|_| "hatch-image-unavailable")?;
        if cache.len() >= 128 {
            cache.pop_front();
        }
        cache.push_back(sha256.clone());
    }
    // Opaque raw candidates remain reviewable after alpha QA needs review.
    Ok(HatchImage {
        bytes,
        extension,
        media_type,
        sha256,
        stage,
    })
}

pub(crate) fn read(root: &Path, task_id: &str, slot_id: &str) -> Result<HatchImage, &'static str> {
    let (run, request, jobs) = manifest(root, task_id)?;
    let mut remaining = MAX_IMAGE_BYTES;
    read_slot(&run, &request, &jobs, slot_id, &mut remaining)
}

pub(crate) fn available(root: &Path, task_id: &str) -> Result<(Vec<Value>, bool), &'static str> {
    let (run, request, jobs) = manifest(root, task_id)?;
    let mut remaining = 64 * 1024 * 1024;
    let mut images = Vec::new();
    let mut considered = 0;
    let mut truncated = false;
    for job in jobs["jobs"].as_array().ok_or("hatch-image-unavailable")? {
        if job["status"] != "completed"
            || (job["raw_exists"] != true && job["final_exists"] != true)
        {
            continue;
        }
        if considered >= 16 || remaining < MAX_IMAGE_BYTES {
            truncated = true;
            break;
        }
        considered += 1;
        let Some(slot) = job["slot_id"].as_str() else {
            continue;
        };
        if let Ok(image) = read_slot(&run, &request, &jobs, slot, &mut remaining) {
            images.push(json!({"slotId": slot, "stage": image.stage, "bytes": image.bytes.len(), "sha256": image.sha256, "mediaType": image.media_type}));
        }
    }
    Ok((images, truncated))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn fixture() -> (tempfile::TempDir, String, PathBuf, Value) {
        let root = tempfile::tempdir().unwrap();
        let created = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"profileId":"neutral-minimal","petName":"review"}),
        )
        .unwrap();
        let id = created["taskId"].as_str().unwrap().to_owned();
        let run = root.path().join(&id).join("run");
        let jobs = serde_json::from_slice(&fs::read(run.join("jobs.json")).unwrap()).unwrap();
        (root, id, run, jobs)
    }

    fn image(format: ImageFormat, alpha: u8) -> Vec<u8> {
        let image = image::RgbaImage::from_pixel(16, 12, image::Rgba([20, 70, 120, alpha]));
        let mut bytes = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut bytes, format)
            .unwrap();
        bytes.into_inner()
    }

    fn save(run: &Path, jobs: &Value) {
        fs::write(run.join("jobs.json"), serde_json::to_vec(jobs).unwrap()).unwrap();
    }

    #[test]
    fn only_existing_generated_slots_are_available_and_final_is_preferred() {
        let (root, id, run, mut jobs) = fixture();
        let slot = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
        assert!(available(root.path(), &id).unwrap().0.is_empty());
        assert_eq!(
            read(root.path(), &id, &slot).err(),
            Some("hatch-image-not-ready")
        );
        assert!(read(root.path(), "../private", &slot).is_err());
        assert!(read(root.path(), "hatch-abcdef", &slot).is_err());
        assert!(read(root.path(), &id, "unknown:slot").is_err());
        let raw = image(ImageFormat::Png, 255);
        fs::write(
            run.join(jobs["jobs"][0]["raw_output_path"].as_str().unwrap()),
            &raw,
        )
        .unwrap();
        jobs["jobs"][0]["raw_exists"] = json!(true);
        // Existence alone, including interrupted submission, grants no image.
        for status in ["pending", "queued", "running", "submitting", "failed"] {
            jobs["jobs"][0]["status"] = json!(status);
            save(&run, &jobs);
            assert!(available(root.path(), &id).unwrap().0.is_empty());
            assert!(read(root.path(), &id, &slot).is_err());
        }
        jobs["jobs"][0]["status"] = json!("completed");
        save(&run, &jobs);
        let candidate = read(root.path(), &id, &slot).unwrap();
        assert_eq!(candidate.stage, "raw");
        assert_eq!(candidate.bytes, raw); // Opaque candidate is valid for review.
        let (list, truncated) = available(root.path(), &id).unwrap();
        assert!(!truncated);
        assert_eq!(list[0]["sha256"], candidate.sha256);
        assert_eq!(list[0]["slotId"], slot);
        assert_eq!(list[0]["bytes"], raw.len());
        assert_eq!(list[0].as_object().unwrap().len(), 5);
        assert!(!serde_json::to_string(&list)
            .unwrap()
            .contains(root.path().to_str().unwrap()));
        let final_bytes = image(ImageFormat::WebP, 80);
        fs::write(
            run.join(jobs["jobs"][0]["final_output_path"].as_str().unwrap()),
            &final_bytes,
        )
        .unwrap();
        jobs["jobs"][0]["final_exists"] = json!(true);
        save(&run, &jobs);
        let final_image = read(root.path(), &id, &slot).unwrap();
        assert_eq!(final_image.stage, "final");
        assert_eq!(final_image.bytes, final_bytes);
        assert_ne!(final_image.sha256, candidate.sha256);
    }

    #[test]
    fn arbitrary_paths_corrupt_oversized_and_unfinished_images_are_refused() {
        let (root, id, run, mut jobs) = fixture();
        let slot = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
        jobs["jobs"][0]["status"] = json!("completed");
        jobs["jobs"][0]["raw_exists"] = json!(true);
        let relative = jobs["jobs"][0]["raw_output_path"]
            .as_str()
            .unwrap()
            .to_owned();
        for path in [
            "/private/credentials.png",
            "../../private.png",
            "reference/source.png",
        ] {
            jobs["jobs"][0]["raw_output_path"] = json!(path);
            save(&run, &jobs);
            assert_eq!(
                read(root.path(), &id, &slot).err(),
                Some("hatch-image-unavailable")
            );
        }
        jobs["jobs"][0]["raw_output_path"] = json!(relative);
        save(&run, &jobs);
        assert!(read(root.path(), &id, &slot).is_err());
        for bytes in [
            b"corrupt image".to_vec(),
            image(ImageFormat::Png, 0),
            vec![1; MAX_IMAGE_BYTES as usize + 1],
        ] {
            fs::write(run.join(&relative), bytes).unwrap();
            assert!(read(root.path(), &id, &slot).is_err());
            assert!(available(root.path(), &id).unwrap().0.is_empty());
        }
        fs::write(run.join(&relative), image(ImageFormat::Png, 255)).unwrap();
        let duplicate = jobs["jobs"][0].clone();
        jobs["jobs"].as_array_mut().unwrap().push(duplicate);
        save(&run, &jobs);
        assert!(read(root.path(), &id, &slot).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn private_root_directory_and_file_links_are_refused() {
        use std::os::unix::fs::symlink;
        let (root, id, run, mut jobs) = fixture();
        let outside = tempfile::tempdir().unwrap();
        let source = outside.path().join("private.png");
        fs::write(&source, image(ImageFormat::Png, 255)).unwrap();
        let slot = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
        let relative = jobs["jobs"][0]["raw_output_path"]
            .as_str()
            .unwrap()
            .to_owned();
        jobs["jobs"][0]["status"] = json!("completed");
        jobs["jobs"][0]["raw_exists"] = json!(true);
        save(&run, &jobs);
        symlink(&source, run.join(&relative)).unwrap();
        assert!(read(root.path(), &id, &slot).is_err());
        fs::remove_file(run.join(&relative)).unwrap();
        fs::remove_dir(run.join("raw")).unwrap();
        symlink(outside.path(), run.join("raw")).unwrap();
        assert!(read(root.path(), &id, &slot).is_err());
        let root_link = outside.path().join("hatch-root");
        symlink(root.path(), &root_link).unwrap();
        assert!(read(&root_link, &id, &slot).is_err());
    }

    #[test]
    fn status_budget_is_explicit_and_does_not_block_direct_slot_handoff() {
        let root = tempfile::tempdir().unwrap();
        let mut plan = super::super::action_plan::neutral_minimal_plan();
        let material = plan["groups"][0]["visual"]["materials"][0].clone();
        plan["groups"][0]["visual"]["materials"] = json!((0..16)
            .map(|index| {
                let mut material = material.clone();
                material["id"] = json!(format!("image-{index}"));
                material
            })
            .collect::<Vec<_>>());
        let mut other = plan["groups"][0].clone();
        other["id"] = json!("other");
        other["behavior"]["stateGroupId"] = json!("expression");
        other["visual"]["slotRef"] = json!("expression");
        other["visual"]["materials"] = json!([material]);
        plan["groups"].as_array_mut().unwrap().push(other);
        let created = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"many","actionPlan":plan}),
        )
        .unwrap();
        let id = created["taskId"].as_str().unwrap();
        let run = root.path().join(id).join("run");
        let mut jobs: Value =
            serde_json::from_slice(&fs::read(run.join("jobs.json")).unwrap()).unwrap();
        for job in jobs["jobs"].as_array_mut().unwrap() {
            job["status"] = json!("completed");
            job["raw_exists"] = json!(true);
            fs::write(
                run.join(job["raw_output_path"].as_str().unwrap()),
                image(ImageFormat::Png, 255),
            )
            .unwrap();
        }
        save(&run, &jobs);
        let (images, truncated) = available(root.path(), id).unwrap();
        assert_eq!(images.len(), 16);
        assert!(truncated);
        assert!(read(root.path(), id, "other:idle-image").is_ok());
    }
}
