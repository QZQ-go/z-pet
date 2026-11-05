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
pub(super) struct AttachRequest {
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

/// Copies one authorized chat attachment into `<workspace>/authoring/inputs/`.
/// Idempotent for identical content; a different file under the same name is
/// reported as `artifact-conflict` instead of being overwritten.
pub(super) fn attach(
    preferences_root: Option<&Path>,
    workspace: &Path,
    request: &AttachRequest,
) -> Value {
    let (extension, media_type) = match parse_storage_ref(request) {
        Ok(parsed) => parsed,
        Err(code) => return fail(code),
    };
    let Some(root) = preferences_root else {
        return fail("preferences-unavailable");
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
    let file_name = format!("{}.{extension}", request.attachment_id);
    let inputs = workspace.join(INPUTS_DIRECTORY);
    if std::fs::create_dir_all(&inputs).is_err() {
        return fail("artifact-write-failed");
    }
    let target = inputs.join(&file_name);
    if let Ok(existing) = std::fs::read(&target) {
        if sha256_hex(&existing) == sha256 {
            return attached(request, media_type, &file_name, bytes.len(), &sha256);
        }
        return fail("artifact-conflict");
    }
    // Atomic replace: write a bounded temp file beside the target, then rename.
    let temp = inputs.join(format!(".{}.tmp", request.attachment_id));
    if std::fs::write(&temp, &bytes).is_err() || std::fs::rename(&temp, &target).is_err() {
        let _ = std::fs::remove_file(&temp);
        return fail("artifact-write-failed");
    }
    attached(request, media_type, &file_name, bytes.len(), &sha256)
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
        let root = temp.path().join("local");
        let source_dir = root.join("chat/attachments/s1");
        std::fs::create_dir_all(&source_dir).expect("source dir");
        std::fs::write(source_dir.join("attachment-1.png"), b"png-bytes").expect("source");
        let workspace = temp.path().join("workspace");
        let request = request("chat/attachments/s1/attachment-1.png");

        let first = attach(Some(&root), &workspace, &request);
        assert_eq!(first["ok"], json!(true), "{first}");
        assert_eq!(
            first["artifactPath"],
            json!("authoring/inputs/attachment-1.png")
        );
        assert_eq!(first["bytes"], json!(9));
        assert_eq!(first["mediaType"], json!("image/png"));
        let digest = first["sha256"].as_str().expect("sha256").to_owned();
        assert_eq!(digest.len(), 64);

        let again = attach(Some(&root), &workspace, &request);
        assert_eq!(again["sha256"], json!(digest));
        assert!(workspace
            .join("authoring/inputs/attachment-1.png")
            .is_file());

        std::fs::write(source_dir.join("attachment-1.png"), b"other-bytes").expect("replace");
        let conflict = attach(Some(&root), &workspace, &request);
        assert_eq!(conflict["ok"], json!(false));
        assert_eq!(conflict["code"], json!("artifact-conflict"));

        std::fs::remove_file(source_dir.join("attachment-1.png")).expect("remove");
        let missing = attach(Some(&root), &workspace, &request);
        assert_eq!(missing["code"], json!("attachment-not-found"));
        assert_eq!(
            attach(None, &workspace, &request)["code"],
            json!("preferences-unavailable")
        );
    }
}
