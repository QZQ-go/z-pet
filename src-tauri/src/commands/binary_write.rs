use std::borrow::Cow;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use tauri::{http::HeaderMap, ipc::InvokeBody};

// Matches tauriFileWriteOptions. The decoded fields are untrusted and still
// go through the corresponding command's path and caller checks.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct FileMetadata {
    pub path: String,
    pub staging_id: Option<String>,
}

pub(super) fn metadata(headers: &HeaderMap) -> Result<FileMetadata, String> {
    headers
        .get("x-zpet-file")
        .and_then(|header| STANDARD.decode(header.as_bytes()).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .ok_or_else(|| "Invalid file write metadata".to_string())
}

// Commands validate the actual length along with their paths, including
// diagnostics. Limit the fallback allocation here before converting any array.
pub(super) fn bytes(body: &InvokeBody, fallback_limit: usize) -> Result<Cow<'_, [u8]>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        // Tauri falls back to postMessage if the custom protocol is blocked.
        // In that case the top-level Uint8Array arrives as a JSON array.
        InvokeBody::Json(value) if value.as_array().is_some_and(|a| a.len() <= fallback_limit) => {
            Vec::<u8>::deserialize(value)
                .map(Cow::Owned)
                .map_err(|_| "Invalid file write bytes".to_string())
        }
        _ => Err("Invalid file write payload or size".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn binary_write_metadata_round_trips_unicode_and_rejects_malformed_headers() {
        let mut headers = HeaderMap::new();
        assert!(metadata(&headers).is_err());
        headers.insert("x-zpet-file", "not base64!".parse().unwrap());
        assert!(metadata(&headers).is_err());
        headers.insert("x-zpet-file", "e30=".parse().unwrap());
        assert!(metadata(&headers).is_err());
        headers.insert(
            "x-zpet-file",
            "eyJwYXRoIjoiQzpcXOWwjyBaIDEwMCVcXOajieiKseWFlC56cGV0In0="
                .parse()
                .unwrap(),
        );
        let file = metadata(&headers).unwrap();
        assert_eq!(file.path, r"C:\小 Z 100%\棉花兔.zpet");
        assert_eq!(file.staging_id, None);
        let staged = STANDARD.encode(br#"{"path":"a.webp","stagingId":"stage-1"}"#);
        headers.insert("x-zpet-file", staged.parse().unwrap());
        let file = metadata(&headers).unwrap();
        assert_eq!(file.path, "a.webp");
        assert_eq!(file.staging_id.as_deref(), Some("stage-1"));
    }

    #[test]
    fn binary_write_borrows_raw_payload_and_bounds_post_message_arrays() {
        let raw = InvokeBody::Raw(vec![0, 128, 255]);
        assert!(matches!(bytes(&raw, 3), Ok(Cow::Borrowed([0, 128, 255]))));
        let fallback = InvokeBody::Json(json!([0, 128, 255]));
        assert_eq!(bytes(&fallback, 3).unwrap().as_ref(), &[0, 128, 255]);
        assert!(bytes(&fallback, 2).is_err());
        for invalid in [
            json!({"bytes":[1]}),
            json!([-1]),
            json!([256]),
            json!(["1"]),
        ] {
            assert!(bytes(&InvokeBody::Json(invalid), 3).is_err());
        }
    }
}
