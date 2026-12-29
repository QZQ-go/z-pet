//! Console-only access to the public pet catalog. The renderer selects IDs,
//! never a URL, release checksum, file path, or existing suite to replace.
use std::{io::Cursor, path::Path, sync::OnceLock, time::Duration};

use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::webp::WebPDecoder, ImageDecoder};
use reqwest::{redirect::Policy, Client, Url};
use serde_json::Value;
use tauri::{AppHandle, WebviewWindow};
use tokio::io::{AsyncWrite, AsyncWriteExt, BufWriter};

use super::{assistant::inbox, install_jobs, policy};

const API: &str = "https://pet.qzq.zone/api/v1/public/zpet";
const PAGE_SIZE: u32 = 100;
const MAX_PAGES: u32 = 10;
const MAX_CATALOG_BYTES: u64 = 2 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES: u64 = 64 * 1024;
// Match src/suite/pet-suite-package-format.ts. The install executor still
// validates the actual archive and manifest before committing any assets.
const MAX_ARCHIVE_BYTES: u64 = super::suite_package::MAX_SUITE_PACKAGE_FILE_BYTES as u64;
const SUPPORTED_MANIFEST_VERSIONS: [u64; 2] = [3, 4];
const INVALID_RESPONSE: &str = "hub-invalid-response";
const INVALID_ARGUMENTS: &str = "hub-invalid-arguments";
const NETWORK: &str = "hub-network";
const INTEGRITY: &str = "hub-integrity";
const UNAVAILABLE: &str = "hub-unavailable";

fn valid_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

// Only the official release endpoints may redirect, once, to the hub's
// object storage bucket. Never return or log the temporary signed URL.
fn allowed_redirect(previous: &[Url], url: &Url) -> bool {
    matches!(previous, [source] if source.as_str().starts_with(&format!("{API}/releases/")))
        && url.scheme() == "https"
        && url.host_str() == Some("s3.cn-north-1.jdcloud-oss.com")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.path().starts_with("/qzq-zpet-private/")
}

fn client() -> Result<&'static Client, &'static str> {
    static CLIENT: OnceLock<reqwest::Result<Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .https_only(true)
                .referer(false)
                .connect_timeout(Duration::from_secs(10))
                .read_timeout(Duration::from_secs(120))
                .redirect(Policy::custom(|attempt| {
                    if allowed_redirect(attempt.previous(), attempt.url()) {
                        attempt.follow()
                    } else {
                        attempt.stop()
                    }
                }))
                .build()
        })
        .as_ref()
        .map_err(|_| NETWORK)
}

async fn fetch(
    endpoint: &str,
    limit: u64,
    seconds: u64,
    output: &mut (impl AsyncWrite + Unpin),
) -> Result<u64, &'static str> {
    let mut response = client()?
        .get(format!("{API}/{endpoint}"))
        .timeout(Duration::from_secs(seconds))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    match response.status().as_u16() {
        200 => (),
        404 | 410 => return Err(UNAVAILABLE),
        500..=599 => return Err(NETWORK),
        _ => return Err(INVALID_RESPONSE),
    }
    if response.content_length().is_some_and(|len| len > limit) {
        return Err(INTEGRITY);
    }
    let mut size = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        size += chunk.len() as u64;
        if size > limit {
            return Err(INTEGRITY);
        }
        output.write_all(&chunk).await.map_err(|_| "io-error")?;
    }
    output.flush().await.map_err(|_| "io-error")?;
    Ok(size)
}

async fn catalog(page: u32) -> Result<Value, &'static str> {
    if !(1..=MAX_PAGES).contains(&page) {
        return Err(INVALID_ARGUMENTS);
    }
    let mut bytes = Vec::new();
    fetch(
        &format!("pets?page={page}&page_size={PAGE_SIZE}"),
        MAX_CATALOG_BYTES,
        15,
        &mut bytes,
    )
    .await?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID_RESPONSE)?;
    if !value["error"].is_null()
        || value["meta"]["page"] != page
        || value["meta"]["page_size"] != PAGE_SIZE
        || value["meta"]["total"].as_u64().is_none()
        || value["data"]
            .as_array()
            .is_none_or(|rows| rows.len() > PAGE_SIZE as usize)
    {
        return Err(INVALID_RESPONSE);
    }
    Ok(value)
}

#[tauri::command]
pub(crate) async fn pet_hub_catalog(window: WebviewWindow, page: u32) -> Result<Value, String> {
    policy::require_command_window(&window, "pet_hub_catalog")?;
    Ok(catalog(page).await?)
}

fn thumbnail_data_uri(bytes: &[u8]) -> Result<String, &'static str> {
    let decoder = WebPDecoder::new(Cursor::new(bytes)).map_err(|_| INVALID_RESPONSE)?;
    let (width, height) = decoder.dimensions();
    if decoder.has_animation() || !(1..=384).contains(&width) || !(1..=384).contains(&height) {
        return Err(INVALID_RESPONSE);
    }
    Ok(format!("data:image/webp;base64,{}", STANDARD.encode(bytes)))
}

async fn preview(release_id: &str, position: u8) -> Result<String, &'static str> {
    if !valid_uuid(release_id) || position >= 6 {
        return Err(INVALID_ARGUMENTS);
    }
    static PREVIEWS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(6);
    let _permit = PREVIEWS.acquire().await.map_err(|_| NETWORK)?;
    let mut bytes = Vec::new();
    fetch(
        &format!("releases/{release_id}/thumbnails/{position}"),
        MAX_THUMBNAIL_BYTES,
        15,
        &mut bytes,
    )
    .await?;
    thumbnail_data_uri(&bytes)
}

#[tauri::command]
pub(crate) async fn pet_hub_preview(
    window: WebviewWindow,
    release_id: String,
    position: u8,
) -> Result<String, String> {
    policy::require_command_window(&window, "pet_hub_preview")?;
    Ok(preview(&release_id, position).await?)
}

#[derive(Debug)]
struct Release {
    sha256: String,
    size: u64,
}

fn select_release(
    page: &Value,
    pet_id: &str,
    release_id: &str,
) -> Result<Option<Release>, &'static str> {
    let Some(pet) = page["data"]
        .as_array()
        .ok_or(INVALID_RESPONSE)?
        .iter()
        .find(|pet| pet["id"] == pet_id && pet["status"] == "published")
    else {
        return Ok(None);
    };
    let release = pet["releases"]
        .as_array()
        .ok_or(INVALID_RESPONSE)?
        .iter()
        .find(|release| release["id"] == release_id && release["status"] == "published")
        .ok_or(UNAVAILABLE)?;
    let size = release["size_bytes"].as_u64().ok_or(INVALID_RESPONSE)?;
    if !release["manifest_version"]
        .as_u64()
        .is_some_and(|version| SUPPORTED_MANIFEST_VERSIONS.contains(&version))
        || !(1..=MAX_ARCHIVE_BYTES).contains(&size)
    {
        return Err("hub-incompatible");
    }
    let sha256 = release["sha256"]
        .as_str()
        .filter(|digest| digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(INVALID_RESPONSE)?;
    Ok(Some(Release {
        sha256: sha256.to_ascii_lowercase(),
        size,
    }))
}

async fn published_release(pet_id: &str, release_id: &str) -> Result<Release, &'static str> {
    // Recheck the published pair at the time of the click, even when the UI
    // used a previously loaded page.
    for page in 1..=MAX_PAGES {
        let value = catalog(page).await?;
        if let Some(release) = select_release(&value, pet_id, release_id)? {
            return Ok(release);
        }
        if u64::from(page * PAGE_SIZE) >= value["meta"]["total"].as_u64().ok_or(INVALID_RESPONSE)? {
            break;
        }
    }
    Err(UNAVAILABLE)
}

async fn download(release_id: &str, size: u64) -> Result<tempfile::TempPath, &'static str> {
    let (file, path) = tempfile::Builder::new()
        .suffix(".zpet")
        .tempfile()
        .map_err(|_| "io-error")?
        .into_parts();
    let mut writer = BufWriter::with_capacity(128 * 1024, tokio::fs::File::from_std(file));
    // Allow larger clip archives to make steady progress at 512 KiB/s.
    // The per-read deadline still releases the transfer lock on stalled reads.
    let timeout_seconds = 120.max(size.div_ceil(512 * 1024));
    let received = fetch(
        &format!("releases/{release_id}/download"),
        size,
        timeout_seconds,
        &mut writer,
    )
    .await?;
    if received != size {
        return Err(INTEGRITY);
    }
    Ok(path)
}

fn queue(
    root: &Path,
    path: &Path,
    pet_id: &str,
    release_id: &str,
    operation_id: &str,
    release: &Release,
) -> Result<install_jobs::SubmittedJob, String> {
    // Bind retries to this exact published pair while keeping asset directory
    // names short on Windows, even for a maximum-length operation ID.
    let identity = format!("{pet_id}:{release_id}:{operation_id}");
    let suffix = &inbox::hash_file_bytes(identity.as_bytes())[..24];
    install_jobs::submit_checked(
        root,
        install_jobs::SubmitRequest {
            operation_id,
            planned_suite_id: &format!("suite-hub-{suffix}"),
            package_instance_id: &format!("hub-{suffix}"),
            operation_kind: "install",
            expected_revision: None,
            expected_payload_sha256: None,
            origin: "console",
            source: path,
        },
        Some((&release.sha256, release.size)),
    )
}

#[tauri::command]
pub(crate) async fn pet_hub_install(
    app: AppHandle,
    window: WebviewWindow,
    pet_id: String,
    release_id: String,
    operation_id: String,
) -> Result<install_jobs::InstallJobSummary, String> {
    policy::require_command_window(&window, "pet_hub_install")?;
    if !valid_uuid(&pet_id) || !valid_uuid(&release_id) || !install_jobs::is_valid_id(&operation_id)
    {
        return Err(INVALID_ARGUMENTS.to_owned());
    }
    // Bound in-flight package storage and serialize retries that may have
    // arrived from a reopened console while the first transfer was running.
    static TRANSFER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let transfer = TRANSFER.lock().await;
    let root = install_jobs::install_root(&app)?;
    let release = tokio::time::timeout(
        Duration::from_secs(25),
        published_release(&pet_id, &release_id),
    )
    .await
    .map_err(|_| NETWORK)??;
    let path = download(&release_id, release.size).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let _transfer = transfer;
        let submitted = queue(&root, &path, &pet_id, &release_id, &operation_id, &release)?;
        Ok(install_jobs::finish_submission(&app, submitted))
    })
    .await
    .map_err(|_| "io-error")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PET: &str = "60000000-0000-4000-8000-000000000001";
    const RELEASE: &str = "60000000-0000-4000-8000-000000000002";

    #[test]
    fn commands_are_exclusive_to_the_console() {
        for command in ["pet_hub_catalog", "pet_hub_preview", "pet_hub_install"] {
            assert!(policy::authorize_command(command, "pet-console").is_ok());
            for label in ["main", "pet-chat", "pet-lab", "pet-story", "remote"] {
                assert!(policy::authorize_command(command, label).is_err());
            }
        }
    }

    #[tokio::test]
    async fn only_known_request_shapes_reach_the_network() {
        assert!(valid_uuid(RELEASE));
        assert!(!valid_uuid("not-an-id"));
        assert!(!valid_uuid("60000000-0000-4000/8000-000000000002"));
        assert_eq!(preview("../", 0).await.unwrap_err(), INVALID_ARGUMENTS);
        assert_eq!(preview(RELEASE, 6).await.unwrap_err(), INVALID_ARGUMENTS);
        assert_eq!(catalog(0).await.unwrap_err(), INVALID_ARGUMENTS);
        assert_eq!(catalog(MAX_PAGES + 1).await.unwrap_err(), INVALID_ARGUMENTS);
    }

    #[test]
    fn allows_one_release_redirect_to_the_official_https_bucket() {
        let request = Url::parse(&format!("{API}/releases/{RELEASE}/download")).unwrap();
        let destination =
            Url::parse("https://s3.cn-north-1.jdcloud-oss.com/qzq-zpet-private/releases/a.zpet")
                .unwrap();
        let source = std::slice::from_ref(&request);
        assert!(allowed_redirect(source, &destination));
        for url in [
            "http://s3.cn-north-1.jdcloud-oss.com/qzq-zpet-private/x",
            "https://s3.cn-north-1.jdcloud-oss.com/other/x",
            "https://other.example.org/qzq-zpet-private/x",
            "https://s3.cn-north-1.jdcloud-oss.com:8443/qzq-zpet-private/x",
        ] {
            assert!(!allowed_redirect(source, &Url::parse(url).unwrap()));
        }
        assert!(!allowed_redirect(
            &[Url::parse(&format!("{API}/pets")).unwrap()],
            &destination
        ));
        assert!(!allowed_redirect(
            &[request, destination.clone()],
            &destination
        ));
    }

    #[test]
    fn thumbnails_must_be_bounded_webp_images() {
        use image::{codecs::webp::WebPEncoder, ExtendedColorType};
        assert_eq!(thumbnail_data_uri(b"other").unwrap_err(), INVALID_RESPONSE);
        for width in [1, 385] {
            let mut bytes = Vec::new();
            WebPEncoder::new_lossless(&mut bytes)
                .encode(
                    &vec![0; width as usize * 4],
                    width,
                    1,
                    ExtendedColorType::Rgba8,
                )
                .unwrap();
            let result = thumbnail_data_uri(&bytes);
            if width == 1 {
                assert_eq!(
                    result.unwrap(),
                    format!("data:image/webp;base64,{}", STANDARD.encode(&bytes))
                );
            } else {
                assert_eq!(result.unwrap_err(), INVALID_RESPONSE);
            }
        }
    }

    #[test]
    fn only_published_matching_compatible_releases_can_be_installed() {
        const CLIP_RELEASE: &str = "60000000-0000-4000-8000-000000000003";
        let page = json!({"data": [{
            "id": PET,
            "status": "published",
            "releases": [{
                "id": RELEASE,
                "status": "published",
                "manifest_version": 3,
                "size_bytes": 12,
                "sha256": "a".repeat(64)
            }, {
                "id": CLIP_RELEASE,
                "status": "published",
                "manifest_version": 4,
                "size_bytes": 520 * 1024 * 1024,
                "sha256": "b".repeat(64)
            }]
        }]});
        assert_eq!(
            select_release(&page, PET, RELEASE).unwrap().unwrap().size,
            12
        );
        assert_eq!(
            select_release(&page, PET, CLIP_RELEASE)
                .unwrap()
                .unwrap()
                .size,
            520 * 1024 * 1024
        );
        assert!(select_release(&page, RELEASE, PET).unwrap().is_none());
        assert_eq!(select_release(&page, PET, PET).unwrap_err(), UNAVAILABLE);
        let mut hidden = page.clone();
        hidden["data"][0]["status"] = json!("withdrawn");
        assert!(select_release(&hidden, PET, RELEASE).unwrap().is_none());
        for (field, value, error) in [
            ("status", json!("draft"), UNAVAILABLE),
            ("size_bytes", json!(0), "hub-incompatible"),
            (
                "size_bytes",
                json!(MAX_ARCHIVE_BYTES + 1),
                "hub-incompatible",
            ),
            ("manifest_version", json!(2), "hub-incompatible"),
            ("manifest_version", json!(5), "hub-incompatible"),
            ("manifest_version", json!("4"), "hub-incompatible"),
            ("sha256", json!("z".repeat(64)), INVALID_RESPONSE),
        ] {
            let mut changed = page.clone();
            changed["data"][0]["releases"][0][field] = value;
            assert_eq!(select_release(&changed, PET, RELEASE).unwrap_err(), error);
        }
    }

    #[test]
    fn verifies_digest_and_size_before_enqueue_and_keeps_retry_identity() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let path = root.join("sample.zpet");
        let contents = b"package";
        std::fs::write(&path, contents).unwrap();
        let mut release = Release {
            sha256: inbox::hash_file_bytes(contents),
            size: contents.len() as u64 + 1,
        };
        let submit = |release: &Release| queue(root, &path, PET, RELEASE, "hub-01", release);
        assert_eq!(submit(&release).err().unwrap(), INTEGRITY);
        release.size -= 1;
        std::fs::write(&path, b"changed").unwrap();
        assert_eq!(submit(&release).err().unwrap(), INTEGRITY);
        assert!(install_jobs::list(root).is_empty());
        std::fs::write(&path, contents).unwrap();
        let job = submit(&release).unwrap();
        assert!(job.created);
        assert_eq!(job.job.status, "queued");
        assert_eq!(job.job.origin, "console");
        assert_eq!(job.job.operation_kind, "install");
        assert_eq!(job.job.payload_sha256, release.sha256);
        assert!(!submit(&release).unwrap().created);
        assert_eq!(
            queue(root, &path, PET, PET, "hub-01", &release)
                .err()
                .unwrap(),
            "operation-identity-mismatch"
        );
        assert_eq!(install_jobs::list(root).len(), 1);
    }

    #[tokio::test]
    #[ignore = "uses the public catalog and counts one actual package download"]
    async fn live_catalog_thumbnail_and_verified_download_into_a_temporary_queue() {
        let page = catalog(1).await.unwrap();
        let pet = &page["data"][0];
        let pet_id = pet["id"].as_str().unwrap();
        let release_id = pet["releases"][0]["id"].as_str().unwrap();
        assert!(valid_uuid(pet_id) && valid_uuid(release_id));
        let release = published_release(pet_id, release_id).await.unwrap();
        let uri = preview(release_id, 0).await.unwrap();
        assert!(uri.starts_with("data:image/webp;base64,"));
        let path = download(release_id, release.size).await.unwrap();
        let original = path.to_path_buf();
        let root = tempfile::tempdir().unwrap();
        let submitted =
            queue(root.path(), &path, pet_id, release_id, "hub-live", &release).unwrap();
        drop(path);
        assert!(!original.exists());
        assert_eq!(submitted.job.payload_sha256, release.sha256);
        assert_eq!(submitted.job.payload_bytes, release.size);
        assert_eq!(submitted.job.status, "queued");
    }
}
