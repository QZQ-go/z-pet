//! The native image import and crop tools produce independently reviewable
//! assets and immutable provenance receipts in the pet's authoring workspace.
use super::{
    fail, files, images, web_fetch, Directory, OperationSummary, PreparedFileOperation,
    PreparedOperation, TaskGuard,
};
use image::{DynamicImage, GenericImageView, ImageFormat};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{Cursor, Seek, SeekFrom, Write},
    path::Path,
    sync::OnceLock,
};
use tokio::sync::watch;

pub(crate) const IMPORT: &str = "image_import";
pub(crate) const CROP: &str = "image_crop";
pub(super) const CROP_FIELDS: &[&str] = &[
    "path",
    "scope",
    "reason",
    "x",
    "y",
    "width",
    "height",
    "format",
    "expectedHash",
];
const INPUT_PREFIX: &str = "authoring/inputs/";
const MAX_URL: usize = 4096;
const MAX_COORDINATE: u64 = 32 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
const MAX_PROVENANCE_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Region {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

struct Crop {
    region: Region,
    format: ImageFormat,
    expected_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Provenance {
    WebImage {
        requested_url: String,
        final_url: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        source_url: Option<String>,
    },
    LocalCrop {
        source_sha256: String,
        source_path: String,
        region: Region,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        source_receipt: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Receipt {
    version: u8,
    sha256: String,
    bytes: usize,
    width: u32,
    height: u32,
    media_type: String,
    provenance: Provenance,
}

pub(crate) fn is_tool(name: &str) -> bool {
    matches!(name, IMPORT | CROP)
}

fn bounded_text(value: &Value, max: usize) -> Option<&str> {
    value.as_str().filter(|value| {
        !value.trim().is_empty() && value.len() <= max && !value.chars().any(char::is_control)
    })
}

fn sha256(value: &Value) -> Option<&str> {
    value.as_str().filter(|value| valid_hash(value))
}

fn valid_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn coordinates(value: &Value) -> Option<Region> {
    let number = |key, min| {
        value[key]
            .as_u64()
            .filter(|n| *n >= min && *n <= MAX_COORDINATE)
            .map(|n| n as u32)
    };
    Some(Region {
        x: number("x", 0)?,
        y: number("y", 0)?,
        width: number("width", 1)?,
        height: number("height", 1)?,
    })
}

fn format(value: &str) -> Option<ImageFormat> {
    match value {
        "png" => Some(ImageFormat::Png),
        "jpeg" => Some(ImageFormat::Jpeg),
        "webp" => Some(ImageFormat::WebP),
        _ => None,
    }
}

fn media_type(format: ImageFormat) -> &'static str {
    match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::WebP => "image/webp",
        _ => unreachable!("format is from the native image whitelist"),
    }
}

impl Crop {
    fn parse(value: &Value) -> Option<Self> {
        Some(Self {
            region: coordinates(value)?,
            format: match value.get("format") {
                None => ImageFormat::Png,
                Some(value) => format(value.as_str()?)?,
            },
            expected_hash: match value.get("expectedHash") {
                None => None,
                Some(value) => Some(sha256(value)?.to_owned()),
            },
        })
    }
}

pub(crate) fn arguments(name: &str, value: &Value) -> bool {
    let fields = match name {
        IMPORT => &["url", "sourceUrl", "reason"][..],
        CROP => CROP_FIELDS,
        _ => return false,
    };
    let Some(object) = value.as_object() else {
        return false;
    };
    if object.keys().any(|field| !fields.contains(&field.as_str()))
        || value
            .get("reason")
            .is_some_and(|reason| bounded_text(reason, 500).is_none())
    {
        return false;
    }
    match name {
        IMPORT => {
            bounded_text(&value["url"], MAX_URL).is_some()
                && value
                    .get("sourceUrl")
                    .is_none_or(|source| bounded_text(source, MAX_URL).is_some())
        }
        CROP => {
            bounded_text(&value["path"], MAX_URL).is_some()
                && value
                    .get("scope")
                    .is_none_or(|scope| bounded_text(scope, MAX_URL).is_some())
                && Crop::parse(value).is_some()
        }
        _ => false,
    }
}

pub(super) fn user_urls(request: &str) -> Vec<Url> {
    static URL: OnceLock<regex::Regex> = OnceLock::new();
    // Match URL boundaries in pasted text and Markdown links. URL validation
    // remains the responsibility of the same native public network parser.
    URL.get_or_init(|| {
        regex::Regex::new(
            r#"(?i)\bhttps?://(?:\[[0-9a-f:.]+\])?[^\s<>"'`\[\]{}（）【】。，“”《》]*"#,
        )
        .expect("literal regex")
    })
    .find_iter(request)
    .take(64)
    .flat_map(|candidate| {
        let raw = candidate.as_str();
        let mut end = raw.trim_end_matches(['.', ',', ';', '!', '?']);
        let excess = end
            .bytes()
            .filter(|byte| *byte == b')')
            .count()
            .saturating_sub(end.bytes().filter(|byte| *byte == b'(').count());
        for _ in 0..excess {
            let Some(prefix) = end.strip_suffix(')') else {
                break;
            };
            end = prefix;
        }
        [
            web_fetch::public_url(raw).ok(),
            (raw != end)
                .then(|| web_fetch::public_url(end).ok())
                .flatten(),
        ]
        .into_iter()
        .flatten()
    })
    .collect()
}

pub(crate) enum PreparedImageMaterial {
    Import {
        request: web_fetch::PreparedPublicRequest,
        source_url: Option<Url>,
    },
    Crop(PreparedFileOperation),
}

impl TaskGuard {
    pub(crate) async fn authorize_image_material(
        &mut self,
        name: &str,
        args: &Value,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<PreparedImageMaterial, Value> {
        match name {
            CROP => match self.authorize(name, args, cancel).await? {
                PreparedOperation::File(prepared) => Ok(PreparedImageMaterial::Crop(prepared)),
                _ => Err(fail("unsupported-capability")),
            },
            IMPORT => {
                let rejected = |url, code| {
                    self.record_public_request_rejection(web_fetch::PublicTool::Import, url, code);
                    fail(code)
                };
                if !arguments(name, args) {
                    return Err(rejected(None, "invalid-arguments"));
                }
                let url = web_fetch::public_url(args["url"].as_str().unwrap_or_default())
                    .map_err(|code| rejected(None, code))?;
                let source_url = args
                    .get("sourceUrl")
                    .and_then(Value::as_str)
                    .map(web_fetch::public_url)
                    .transpose()
                    .map_err(|code| rejected(Some(&url), code))?;
                let verified = match &source_url {
                    Some(source) => self.public_image_candidate(source, &url),
                    None => self.image_import_user_urls.contains(&url),
                };
                if !verified {
                    return Err(rejected(Some(&url), "image-source-unverified"));
                }
                let request = self
                    .authorize_public_request(web_fetch::PublicTool::Import, url, cancel)
                    .await?;
                Ok(PreparedImageMaterial::Import {
                    request,
                    source_url,
                })
            }
            _ => Err(fail("invalid-arguments")),
        }
    }
}

impl PreparedImageMaterial {
    pub(crate) async fn execute(self, cancel: &mut watch::Receiver<bool>) -> Value {
        match self {
            Self::Crop(operation) => execute_crop(operation, cancel),
            Self::Import {
                request,
                source_url,
            } => {
                request
                    .execute_image(
                        source_url.as_ref(),
                        cancel,
                        |image, workspace, cancelled| {
                            import(workspace, image, source_url.clone(), cancelled)
                        },
                    )
                    .await
            }
        }
    }
}

pub(super) fn execute_crop(
    operation: PreparedFileOperation,
    cancel: &watch::Receiver<bool>,
) -> Value {
    let result = (|| {
        let _lifecycle = crate::commands::suite_lifecycle::read_guard();
        operation.ensure_suite_current()?;
        let context = operation.prepare(&|| *cancel.borrow())?;
        let result = (|| {
            let args = Crop::parse(&operation.parsed.args).ok_or("invalid-arguments")?;
            let path = &operation.parsed.path;
            let (source, hash) = files::read_expected_bytes(
                path,
                operation.target_identity.as_ref(),
                images::MAX_IMAGE_SOURCE_BYTES,
            )?;
            let (bytes, width, height) = crop_pixels(&source, &hash, &args, &|| *cancel.borrow())?;
            // Recheck the permission state under the same lock as publishing
            // so a stop or downgrade can never race a later publication.
            let state = operation.state.lock().map_err(|_| "state-unavailable")?;
            if !state.live(&operation.task_id) {
                return Err("cancelled");
            }
            let active = state.active.get(&operation.task_id).ok_or("cancelled")?;
            if active.read_only {
                return Err("user-read-only");
            }
            if context.permission_revision != active.search_permission_revision {
                return Err("permission-changed");
            }
            let workspace = Directory::open(&context.workspace)?;
            if !workspace
                .identity()
                .same_object(&context.workspace_identity)
            {
                return Err("workspace-changed");
            }
            let source_path = path
                .strip_prefix(&context.workspace)
                .ok()
                .filter(|_| !operation.controlled)
                .map(|relative| {
                    relative
                        .to_string_lossy()
                        .replace(std::path::MAIN_SEPARATOR, "/")
                })
                .unwrap_or_else(|| operation.parsed.audit_path.clone());
            let source_receipt = source_receipt(&workspace, path, &hash);
            publish(
                &workspace,
                CROP,
                &bytes,
                width,
                height,
                args.format,
                Provenance::LocalCrop {
                    source_sha256: hash,
                    source_path,
                    source_receipt,
                    region: args.region,
                },
                &|| *cancel.borrow(),
            )
        })()
        .unwrap_or_else(fail);
        drop(_lifecycle);
        Ok(operation.record(&context, result))
    })();
    result.unwrap_or_else(fail)
}

fn import(
    workspace: &Directory,
    image: web_fetch::FetchedImage,
    source_url: Option<Url>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Value, &'static str> {
    if cancelled() {
        return Err("cancelled");
    }
    let format = images::sniff_format(&image.bytes).ok_or("unsupported-image-format")?;
    if media_type(format) != image.media_type {
        return Err("image-content-type-mismatch");
    }
    let (decoded, orientation) = images::decode_source(&image.bytes, format)?;
    let (width, height) = oriented_dimensions(&decoded, orientation);
    drop(decoded);
    publish(
        workspace,
        IMPORT,
        &image.bytes,
        width,
        height,
        format,
        Provenance::WebImage {
            requested_url: image.requested_url.into(),
            final_url: image.url.into(),
            source_url: source_url.map(Into::into),
        },
        cancelled,
    )
}

fn oriented_dimensions(
    image: &DynamicImage,
    orientation: image::metadata::Orientation,
) -> (u32, u32) {
    use image::metadata::Orientation::{Rotate270, Rotate270FlipH, Rotate90, Rotate90FlipH};
    if matches!(
        orientation,
        Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH
    ) {
        (image.height(), image.width())
    } else {
        image.dimensions()
    }
}

fn crop_pixels(
    source: &[u8],
    hash: &str,
    crop: &Crop,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Vec<u8>, u32, u32), &'static str> {
    if cancelled() {
        return Err("cancelled");
    }
    if crop
        .expected_hash
        .as_deref()
        .is_some_and(|expected| expected != hash)
    {
        return Err("resource-changed");
    }
    let format = images::sniff_format(source).ok_or("unsupported-image-format")?;
    let (mut decoded, orientation) = images::decode_source(source, format)?;
    let (source_width, source_height) = oriented_dimensions(&decoded, orientation);
    let Region {
        x,
        y,
        width,
        height,
    } = crop.region;
    if x.checked_add(width).is_none_or(|end| end > source_width)
        || y.checked_add(height).is_none_or(|end| end > source_height)
    {
        return Err("crop-out-of-bounds");
    }
    if cancelled() {
        return Err("cancelled");
    }
    decoded.apply_orientation(orientation);
    let pixels = decoded.crop_imm(x, y, width, height);
    drop(decoded);
    let image = if crop.format == ImageFormat::Jpeg {
        DynamicImage::ImageRgb8(pixels.into_rgb8())
    } else {
        DynamicImage::ImageRgba8(pixels.into_rgba8())
    };
    let mut encoded = BoundedEncoding::default();
    let result = image.write_to(&mut encoded, crop.format);
    if encoded.exceeded {
        return Err("image-too-large");
    }
    result.map_err(|_| "image-encode-failed")?;
    Ok((encoded.bytes.into_inner(), width, height))
}

#[derive(Default)]
struct BoundedEncoding {
    bytes: Cursor<Vec<u8>>,
    exceeded: bool,
}

impl Write for BoundedEncoding {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if self.bytes.position().saturating_add(bytes.len() as u64) > MAX_OUTPUT_BYTES as u64 {
            self.exceeded = true;
            return Err(std::io::Error::other(
                "encoded image exceeds the artifact limit",
            ));
        }
        self.bytes.write(bytes)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.bytes.flush()
    }
}

impl Seek for BoundedEncoding {
    fn seek(&mut self, position: SeekFrom) -> std::io::Result<u64> {
        self.bytes.seek(position)
    }
}

fn source_receipt(workspace: &Directory, source: &Path, hash: &str) -> Option<String> {
    let file = source.file_name()?.to_str()?;
    if source.parent()? != workspace.path.join("authoring/inputs") {
        return None;
    }
    let receipt = format!("authoring/provenance/{file}.json");
    let (bytes, receipt_hash) =
        files::read_expected_bytes(&workspace.path.join(&receipt), None, MAX_PROVENANCE_BYTES)
            .ok()?;
    let (prefix, _) = file.rsplit_once('.')?;
    let (_, id) = prefix.split_once('-')?;
    if id != receipt_hash {
        return None;
    }
    let value: Receipt = serde_json::from_slice(&bytes).ok()?;
    (value.version == 1 && value.sha256 == hash).then_some(receipt)
}

fn publish(
    workspace: &Directory,
    tool: &str,
    bytes: &[u8],
    width: u32,
    height: u32,
    format: ImageFormat,
    provenance: Provenance,
    cancelled: &dyn Fn() -> bool,
) -> Result<Value, &'static str> {
    if bytes.is_empty() || bytes.len() > MAX_OUTPUT_BYTES {
        return Err("image-too-large");
    }
    if cancelled() {
        return Err("cancelled");
    }
    let receipt = Receipt {
        version: 1,
        sha256: files::hash(bytes),
        bytes: bytes.len(),
        width,
        height,
        media_type: media_type(format).to_owned(),
        provenance,
    };
    let encoded = serde_json::to_vec(&receipt).map_err(|_| "artifact-write-failed")?;
    let extension = format
        .extensions_str()
        .first()
        .ok_or("unsupported-image-format")?;
    let (stem, code) = if tool == IMPORT {
        ("web", "imported")
    } else {
        ("crop", "cropped")
    };
    let file = format!("{stem}-{}.{extension}", files::hash(&encoded));
    let provenance_name = format!("{file}.json");
    let provenance_path = format!("authoring/provenance/{provenance_name}");
    let path = format!("{INPUT_PREFIX}{file}");
    let artist = create_child(workspace, "authoring")?;
    let receipts = create_child(&artist, "provenance")?;
    let inputs = create_child(&artist, "inputs")?;
    // A durable receipt is a prerequisite to publishing the image. An
    // interrupted receipt with no image cannot be handed to view_image or skill_run.
    publish_once(&receipts, &provenance_name, &encoded, cancelled)?;
    publish_once(&inputs, &file, bytes, cancelled)?;
    workspace.validate()?;
    inputs.validate()?;
    receipts.validate()?;
    Ok(json!({
        "ok": true,
        "code": code,
        "artifactPath": path,
        "provenancePath": provenance_path,
        "sha256": receipt.sha256,
        "bytes": receipt.bytes,
        "width": width,
        "height": height,
        "mediaType": receipt.media_type,
        "provenance": receipt.provenance,
    }))
}

fn create_child(parent: &Directory, name: &str) -> Result<Directory, &'static str> {
    parent.create_directory(name)?;
    let directory = Directory::open(&parent.path.join(name))?;
    parent.validate()?;
    Ok(directory)
}

fn publish_once(
    directory: &Directory,
    name: &str,
    bytes: &[u8],
    cancelled: &dyn Fn() -> bool,
) -> Result<(), &'static str> {
    match directory.publish(name, bytes, cancelled) {
        Ok(()) => Ok(()),
        Err("already-exists") => {
            let (existing, _) =
                files::read_expected_bytes(&directory.path.join(name), None, bytes.len())
                    .map_err(|_| "artifact-conflict")?;
            directory.validate()?;
            if existing == bytes {
                Ok(())
            } else {
                Err("artifact-conflict")
            }
        }
        Err(code) => Err(code),
    }
}

pub(super) fn audit_summary(result: &Value) -> OperationSummary {
    OperationSummary {
        source_kind: result["provenance"]["kind"].as_str().map(str::to_owned),
        ..Default::default()
    }
}

pub(crate) fn valid_result(name: &str, value: &Value) -> bool {
    if !is_tool(name) {
        return false;
    }
    let Some(object) = value.as_object() else {
        return false;
    };
    if value
        .get("recordWarning")
        .is_some_and(|warning| warning != "state-write-failed")
    {
        return false;
    }
    if value["ok"] == false {
        return object
            .keys()
            .all(|key| matches!(key.as_str(), "ok" | "code" | "recordWarning"))
            && bounded_text(&value["code"], 80).is_some_and(|code| {
                code.bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
            });
    }
    let tool_shape = match name {
        IMPORT => ("imported", "web-image", "web-"),
        CROP => ("cropped", "local-crop", "crop-"),
        _ => return false,
    };
    let Some(path) = value["artifactPath"]
        .as_str()
        .and_then(|path| path.strip_prefix(INPUT_PREFIX))
    else {
        return false;
    };
    let valid_file_name = path.rsplit_once('.').is_some_and(|(stem, extension)| {
        stem.strip_prefix(tool_shape.2).is_some_and(valid_hash)
            && matches!(
                (extension, value["mediaType"].as_str()),
                ("png", Some("image/png"))
                    | ("jpg" | "jpeg", Some("image/jpeg"))
                    | ("webp", Some("image/webp"))
            )
    });
    if !valid_file_name
        || value["ok"] != true
        || value["code"] != tool_shape.0
        || value["provenancePath"] != format!("authoring/provenance/{path}.json")
        || value["provenance"]["kind"] != tool_shape.1
        || sha256(&value["sha256"]).is_none()
        || !value["bytes"]
            .as_u64()
            .is_some_and(|bytes| (1..=MAX_OUTPUT_BYTES as u64).contains(&bytes))
        || !["width", "height"].iter().all(|key| {
            value[*key]
                .as_u64()
                .is_some_and(|length| (1..=MAX_COORDINATE).contains(&length))
        })
        || object.keys().any(|key| {
            !matches!(
                key.as_str(),
                "ok" | "code"
                    | "artifactPath"
                    | "provenancePath"
                    | "sha256"
                    | "bytes"
                    | "width"
                    | "height"
                    | "mediaType"
                    | "provenance"
                    | "recordWarning"
            )
        })
    {
        return false;
    }
    match serde_json::from_value(value["provenance"].clone()) {
        Ok(Provenance::WebImage {
            requested_url,
            final_url,
            source_url,
        }) => [Some(requested_url), Some(final_url), source_url]
            .into_iter()
            .flatten()
            .all(|url| web_fetch::public_url(&url).is_ok_and(|parsed| parsed.as_str() == url)),
        Ok(Provenance::LocalCrop {
            source_sha256,
            source_path,
            region,
            source_receipt,
        }) => {
            valid_hash(&source_sha256)
                && !source_path.is_empty()
                && source_path.len() <= MAX_URL
                && coordinates(&value["provenance"]["region"]).is_some()
                && value["width"] == region.width
                && value["height"] == region.height
                && source_receipt.is_none_or(|path| {
                    path.strip_prefix("authoring/provenance/")
                        .is_some_and(|file| {
                            file.strip_suffix(".json")
                                .and_then(|file| file.rsplit_once('.'))
                                .is_some_and(|(stem, extension)| {
                                    stem.strip_prefix("web-")
                                        .or_else(|| stem.strip_prefix("crop-"))
                                        .is_some_and(valid_hash)
                                        && matches!(extension, "png" | "jpg" | "jpeg" | "webp")
                                })
                        })
                })
        }
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests;
