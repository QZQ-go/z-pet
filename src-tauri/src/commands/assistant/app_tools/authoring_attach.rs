//! `authoring_attach_image` (ZP-2026-0158 D): hands one authorized chat
//! attachment into the current pet authoring workspace as a verifiable
//! artifact. The chat attachment store keeps strict storageRef rules; this
//! module re-validates the identity here, reads the bounded source and writes
//! an atomic copy under `authoring/inputs/` so scripts can consume it without
//! the model ever seeing base64 payloads or private asset paths.

use std::path::Path;

use serde_json::{json, Value};

use super::fail;
const MAX_ATTACHMENT_BYTES: u64 = 8 * 1024 * 1024;
const INPUTS_DIRECTORY: &str = "authoring/inputs";
const MEDIA_TYPES: &[(&str, &str)] = &[
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("webp", "image/webp"),
];

/// Parsed request identity. Both fields are validated by the tool argument
/// parser; matching them against each other is done here.
pub(crate) struct AttachRequest {
    pub attachment_id: String,
    pub storage_ref: String,
}

fn media_type_for(extension: &str) -> Option<&'static str> {
    MEDIA_TYPES
        .iter()
        .find(|(known, _)| *known == extension)
        .map(|(_, media)| *media)
}

/// Re-validates the storageRef shape: `chat/attachments/<session>/<id>.<ext>`
/// with the leaf file name pinned to this attachment id and a whitelisted
/// image extension. No absolute paths, no parent segments.
fn parse_storage_ref(request: &AttachRequest) -> Result<(String, &'static str), &'static str> {
    let Some(rest) = request.storage_ref.strip_prefix("chat/attachments/") else {
        return Err("invalid-storage-ref");
    };
    if rest.is_empty() || rest.contains('\\') || rest.contains('\0') {
        return Err("invalid-storage-ref");
    }
    let mut segments = rest.split('/');
    let (Some(session), Some(file), None) = (segments.next(), segments.next(), segments.next())
    else {
        return Err("invalid-storage-ref");
    };
    if session.is_empty() || file.is_empty() || session == "." || session == ".." {
        return Err("invalid-storage-ref");
    }
    let expected_prefix = format!("{}.", request.attachment_id);
    let Some(extension) = file.strip_prefix(&expected_prefix) else {
        return Err("attachment-mismatch");
    };
    let extension = extension.to_ascii_lowercase();
    let Some(media_type) = media_type_for(&extension) else {
        return Err("unsupported-media-type");
    };
    Ok((extension, media_type))
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    format!("{:x}", sha2::Sha256::digest(bytes))
}

/// Caller must hold a scoped native read authorization and descriptor-pinned
/// bytes. No source absolute path is included in the public artifact receipt.
pub(crate) fn attach_external_bytes(workspace: &Path, source: &Path, bytes: &[u8]) -> Value {
    let Some(extension) = source
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
    else {
        return fail("unsupported-media-type");
    };
    let Some(media_type) = media_type_for(&extension) else {
        return fail("unsupported-media-type");
    };
    if bytes.is_empty() || bytes.len() as u64 > MAX_ATTACHMENT_BYTES {
        return fail("attachment-too-large");
    }
    let hash = sha256_hex(bytes);
    let id = format!("external-{}", &hash[..32]);
    let request = AttachRequest {
        attachment_id: id,
        storage_ref: String::new(),
    };
    write_artifact(workspace, &request, &extension, media_type, bytes, &hash)
}

/// The native hatch resolver supplies already bounded, decoded bytes from a
/// declared task slot. No path from the tool arguments is consumed here.
pub(super) fn attach_hatch_image(
    workspace: &Path,
    root: Option<&Path>,
    task_id: &str,
    slot_id: &str,
) -> Value {
    let Some(root) = root else {
        return fail("hatch-unavailable");
    };
    match crate::commands::hatch_tasks::authoring_images::read(root, task_id, slot_id) {
        Ok(image) => {
            let request = AttachRequest {
                attachment_id: format!("hatch-{}", &image.sha256[..32]),
                storage_ref: String::new(),
            };
            let mut receipt = write_artifact(
                workspace,
                &request,
                image.extension,
                image.media_type,
                &image.bytes,
                &image.sha256,
            );
            if receipt["ok"] == true {
                receipt["slotId"] = json!(slot_id);
                receipt["stage"] = json!(image.stage);
            }
            receipt
        }
        Err(code) => fail(code),
    }
}

fn write_artifact(
    workspace: &Path,
    request: &AttachRequest,
    extension: &str,
    media_type: &str,
    bytes: &[u8],
    sha256: &str,
) -> Value {
    use std::io::Write;
    let file_name = format!("{}.{extension}", request.attachment_id);
    let inputs = workspace.join(INPUTS_DIRECTORY);
    if std::fs::create_dir_all(&inputs).is_err() {
        return fail("artifact-write-failed");
    }
    let Ok(workspace_root) = std::fs::canonicalize(workspace) else {
        return fail("artifact-write-failed");
    };
    let Ok(inputs_root) = std::fs::canonicalize(&inputs) else {
        return fail("artifact-write-failed");
    };
    if inputs_root != workspace_root.join(INPUTS_DIRECTORY) {
        return fail("artifact-write-failed");
    }
    let inputs = inputs_root;
    let target = inputs.join(&file_name);
    if let Ok(metadata) = std::fs::symlink_metadata(&target) {
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return fail("artifact-conflict");
        }
        return match super::super::files::read_expected_bytes(
            &target,
            None,
            MAX_ATTACHMENT_BYTES as usize,
        ) {
            Ok((existing, _)) if sha256_hex(&existing) == sha256 => {
                attached(request, media_type, &file_name, bytes.len(), sha256)
            }
            _ => fail("artifact-conflict"),
        };
    }
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let temp = inputs.join(format!(
        ".{}-{}-{}.tmp",
        request.attachment_id,
        std::process::id(),
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let outcome = (|| -> std::io::Result<()> {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        // Publish complete bytes without replacing a concurrently-created
        // artifact. Hard links are local to the same managed directory.
        std::fs::hard_link(&temp, &target)
    })();
    let _ = std::fs::remove_file(temp);
    if let Err(error) = outcome {
        return fail(if error.kind() == std::io::ErrorKind::AlreadyExists {
            "artifact-conflict"
        } else {
            "artifact-write-failed"
        });
    }
    attached(request, media_type, &file_name, bytes.len(), sha256)
}

/// Copies one authorized chat attachment into `<workspace>/authoring/inputs/`.
/// Idempotent for identical content; a different file under the same name is
/// reported as `artifact-conflict` instead of being overwritten.
pub(super) fn attach(chat_root: Option<&Path>, workspace: &Path, request: &AttachRequest) -> Value {
    let (extension, media_type) = match parse_storage_ref(request) {
        Ok(parsed) => parsed,
        Err(code) => return fail(code),
    };
    let Some(root) = chat_root else {
        return fail("chat-unavailable");
    };
    let source = match crate::commands::chat_database::authoring_attachment_read_path(
        root,
        &request.storage_ref,
    ) {
        Ok(path) => path,
        Err(_) => return fail("attachment-not-found"),
    };
    let metadata = match std::fs::metadata(&source) {
        Ok(metadata) if metadata.is_file() => metadata,
        _ => return fail("attachment-not-found"),
    };
    if metadata.len() == 0 || metadata.len() > MAX_ATTACHMENT_BYTES {
        return fail("attachment-too-large");
    }
    let bytes = match std::fs::read(&source) {
        Ok(bytes) if bytes.len() as u64 <= MAX_ATTACHMENT_BYTES => bytes,
        _ => return fail("attachment-too-large"),
    };
    let sha256 = sha256_hex(&bytes);
    write_artifact(workspace, request, &extension, media_type, &bytes, &sha256)
}

fn attached(
    request: &AttachRequest,
    media_type: &str,
    file_name: &str,
    bytes: usize,
    sha256: &str,
) -> Value {
    json!({
        "ok": true, "code": "ok",
        "attachmentId": request.attachment_id,
        "artifactPath": format!("{INPUTS_DIRECTORY}/{file_name}"),
        "sha256": sha256,
        "bytes": bytes,
        "mediaType": media_type,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(storage_ref: &str) -> AttachRequest {
        AttachRequest {
            attachment_id: "attachment-1".to_owned(),
            storage_ref: storage_ref.to_owned(),
        }
    }

    #[test]
    fn storage_refs_pin_the_attachment_identity() {
        assert_eq!(
            parse_storage_ref(&request("chat/attachments/s1/attachment-1.png")),
            Ok(("png".to_owned(), "image/png"))
        );
        for bad in [
            "chat/attachments/s1/attachment-2.png",
            "chat/attachments/s1/attachment-1.gif",
            "/abs/chat/attachments/s1/attachment-1.png",
            "chat/attachments/../attachment-1.png",
            "chat/attachments/s1/attachment-1.png/../x",
        ] {
            assert!(parse_storage_ref(&request(bad)).is_err(), "{bad}");
        }
    }

    #[test]
    fn attach_is_bounded_idempotent_and_conflict_safe() {
        let temp = tempfile::tempdir().expect("tempdir");
        // `chat_root` 是 profile 的 conversations 根；`chat/` 只是存储引用的逻辑前缀。
        let conversations_root = temp.path().join("conversations");
        let source_dir = conversations_root.join("attachments/s1");
        std::fs::create_dir_all(&source_dir).expect("source dir");
        std::fs::write(source_dir.join("attachment-1.png"), b"png-bytes").expect("source");
        let workspace = temp.path().join("workspace");
        let request = request("chat/attachments/s1/attachment-1.png");

        let first = attach(Some(&conversations_root), &workspace, &request);
        assert_eq!(first["ok"], json!(true), "{first}");
        assert_eq!(
            first["artifactPath"],
            json!("authoring/inputs/attachment-1.png")
        );
        assert_eq!(first["bytes"], json!(9));
        assert_eq!(first["mediaType"], json!("image/png"));
        let digest = first["sha256"].as_str().expect("sha256").to_owned();
        assert_eq!(digest.len(), 64);

        let again = attach(Some(&conversations_root), &workspace, &request);
        assert_eq!(again["sha256"], json!(digest));
        assert!(workspace
            .join("authoring/inputs/attachment-1.png")
            .is_file());

        std::fs::write(source_dir.join("attachment-1.png"), b"other-bytes").expect("replace");
        let conflict = attach(Some(&conversations_root), &workspace, &request);
        assert_eq!(conflict["ok"], json!(false));
        assert_eq!(conflict["code"], json!("artifact-conflict"));

        std::fs::remove_file(source_dir.join("attachment-1.png")).expect("remove");
        let missing = attach(Some(&conversations_root), &workspace, &request);
        assert_eq!(missing["code"], json!("attachment-not-found"));
        assert_eq!(
            attach(None, &workspace, &request)["code"],
            json!("chat-unavailable")
        );
    }
}
