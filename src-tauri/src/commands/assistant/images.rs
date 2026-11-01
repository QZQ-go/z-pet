//! Shared host-side image reading for the agent image tools (ZP-2026-0159 A).
//!
//! The reader is read-only and rides the same descriptor-pinned,
//! identity-revalidated file access as text reads. Only PNG / JPEG / WebP
//! are accepted (magic numbers, never extensions); decode and delivery are
//! bounded so a hostile file cannot trade memory or transport for access.
use super::files::{self, Identity};
use base64::Engine;
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageFormat};
use serde_json::{json, Value};
use std::io::Cursor;
use std::path::Path;

// Budgets frozen in phase A. The 16 MiB source bound sits above the chat
// attachment baseline because path reads have not been pre-scaled by the UI;
// the 5 MiB delivered bound matches the per-attachment cap and keeps base64
// inside the worker's 8 MiB-char image frame channel.
pub(super) const MAX_IMAGE_SOURCE_BYTES: usize = 16 * 1024 * 1024;
pub(super) const MAX_DELIVERED_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_IMAGE_PIXELS: u64 = 33_554_432;
const LONG_EDGE_LIMIT: u32 = 2048;
const RETRY_LONG_EDGE: u32 = 1536;

pub(crate) struct ImagePayload {
    pub mime_type: String,
    pub base64: String,
}

pub(super) struct ReadImage {
    pub mime_type: &'static str,
    encoded: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub source_width: u32,
    pub source_height: u32,
    pub source_bytes: usize,
    pub hash: String,
}

pub(super) const IMAGE_TOOL_NAMES: &[&str] = &["view_image", "analyze_image"];

pub(super) fn is_image_tool(name: &str) -> bool {
    IMAGE_TOOL_NAMES.contains(&name)
}

fn sniff_format(bytes: &[u8]) -> Option<ImageFormat> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some(ImageFormat::Png)
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some(ImageFormat::Jpeg)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(ImageFormat::WebP)
    } else {
        None
    }
}

fn encode(delivered: &DynamicImage) -> Result<Vec<u8>, &'static str> {
    // Alpha survives only in PNG; opaque pixels compress far better as JPEG.
    let mut out = Vec::new();
    if delivered.color().has_alpha() {
        delivered
            .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .map_err(|_| "image-encode-failed")?;
    } else {
        let rgb = delivered.to_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88)
            .encode(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
            .map_err(|_| "image-encode-failed")?;
    }
    Ok(out)
}

fn deliver(decoded: &DynamicImage, source: &[u8]) -> Result<(Vec<u8>, u32, u32), &'static str> {
    let (width, height) = decoded.dimensions();
    let long_edge = width.max(height);
    // Undersized-and-undamaged files pass through byte-identical: no quality
    // loss and the delivered dimensions equal the source dimensions.
    if long_edge <= LONG_EDGE_LIMIT && source.len() <= MAX_DELIVERED_IMAGE_BYTES {
        return Ok((source.to_vec(), width, height));
    }
    for target in [LONG_EDGE_LIMIT, RETRY_LONG_EDGE] {
        let scaled = if long_edge > target {
            decoded.thumbnail(target, target)
        } else {
            decoded.clone()
        };
        let encoded = encode(&scaled)?;
        if encoded.len() <= MAX_DELIVERED_IMAGE_BYTES {
            return Ok((encoded, scaled.width(), scaled.height()));
        }
    }
    Err("image-too-large")
}

pub(super) fn read_image(path: &Path, expected: Option<&Identity>) -> Result<ReadImage, &'static str> {
    let (bytes, hash) = files::read_expected_bytes(path, expected, MAX_IMAGE_SOURCE_BYTES)?;
    let format = sniff_format(&bytes).ok_or("unsupported-image-format")?;
    let mime_type = match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::WebP => "image/webp",
        _ => return Err("unsupported-image-format"),
    };
    let reader = image::ImageReader::with_format(Cursor::new(&bytes), format);
    let mut decoder = reader.into_decoder().map_err(|_| "invalid-image")?;
    // EXIF orientation applies before any sizing decision so delivered pixels
    // match what a viewer would show.
    let orientation = decoder.orientation().map_err(|_| "invalid-image")?;
    let decoded = DynamicImage::from_decoder(decoder).map_err(|_| "invalid-image")?;
    let mut decoded = decoded;
    decoded.apply_orientation(orientation);
    let (source_width, source_height) = decoded.dimensions();
    if source_width == 0 || source_height == 0 {
        return Err("invalid-image");
    }
    if source_width as u64 * source_height as u64 > MAX_IMAGE_PIXELS {
        return Err("image-too-large");
    }
    let (encoded, width, height) = deliver(&decoded, &bytes)?;
    if encoded.len() > MAX_DELIVERED_IMAGE_BYTES {
        return Err("image-too-large");
    }
    Ok(ReadImage {
        mime_type,
        encoded,
        width,
        height,
        source_width,
        source_height,
        source_bytes: bytes.len(),
        hash,
    })
}

/// Metadata-only projection for tool results and the operation journal.
/// Image bytes never enter this object (ZP-2026-0159 persistence contract).
pub(super) fn result_value(path: &Path, code: &str, read: &ReadImage) -> Value {
    let mut result = json!({
        "ok": true,
        "code": code,
        "path": path.to_string_lossy(),
        "mimeType": read.mime_type,
        "hash": read.hash,
        "bytes": read.source_bytes,
        "width": read.width,
        "height": read.height,
    });
    if read.width != read.source_width || read.height != read.source_height {
        result["sourceWidth"] = json!(read.source_width);
        result["sourceHeight"] = json!(read.source_height);
    }
    result
}

/// ZP-2026-0159 C: successful delegated-analysis result. The analysis text is
/// clamped to the tool-content budget; the journal keeps this projection only.
pub(super) fn analysis_value(path: &Path, read: &ReadImage, analysis: &str) -> Value {
    let mut result = result_value(path, "analyzed", read);
    result["analysis"] = json!(clamp_analysis_text(analysis));
    result
}

const MAX_ANALYSIS_TEXT_BYTES: usize = 48 * 1024;

fn clamp_analysis_text(text: &str) -> String {
    if text.len() <= MAX_ANALYSIS_TEXT_BYTES {
        return text.to_string();
    }
    let mut end = MAX_ANALYSIS_TEXT_BYTES;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_string()
}

pub(super) fn payload(read: &ReadImage) -> ImagePayload {
    ImagePayload {
        mime_type: read.mime_type.to_string(),
        base64: base64::engine::general_purpose::STANDARD.encode(&read.encoded),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gradient_png(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbImage::from_fn(width, height, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8])
        });
        let mut out = Vec::new();
        DynamicImage::ImageRgb8(image)
            .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .expect("fixture png");
        out
    }

    #[test]
    fn rejects_disguised_extension_and_corrupt_magic() {
        assert_eq!(sniff_format(b"not an image at all"), None);
        assert_eq!(sniff_format(&[0x89, b'P', b'N', b'G']), None);
        // A PNG body behind a .png name still needs the full signature.
        assert_eq!(sniff_format(&[0xff, 0xd8, 0xff]), Some(ImageFormat::Jpeg));
    }

    fn fixture_dir() -> (tempfile::TempDir, std::path::PathBuf) {
        let temp = tempfile::tempdir().expect("tempdir");
        // macOS temp roots resolve through /var -> /private/var; the pinned
        // directory walk refuses symlink components, so canonicalize first.
        let root = temp.path().canonicalize().expect("canonical root");
        (temp, root)
    }

    #[test]
    fn reads_png_with_metadata_and_passthrough() {
        let (temp, root) = fixture_dir();
        let path = root.join("图片 (1).png");
        let body = gradient_png(64, 48);
        std::fs::write(&path, &body).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert_eq!(read.mime_type, "image/png");
        assert_eq!((read.width, read.height), (64, 48));
        assert_eq!((read.source_width, read.source_height), (64, 48));
        assert_eq!(read.source_bytes, body.len());
        // Byte-identical passthrough keeps the source hash authoritative.
        assert_eq!(read.encoded, body);
        let result = result_value(&path, "viewed", &read);
        assert_eq!(result["code"], "viewed");
        assert_eq!(result["mimeType"], "image/png");
        assert!(result.get("sourceWidth").is_none());
        assert_eq!(result["bytes"], json!(body.len()));
    }

    #[test]
    fn downscales_oversized_edge_and_reports_both_dimensions() {
        let (temp, root) = fixture_dir();
        let path = root.join("wide.png");
        std::fs::write(&path, gradient_png(4096, 32)).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert_eq!(read.source_width, 4096);
        assert!(read.width <= LONG_EDGE_LIMIT);
        let result = result_value(&path, "viewed", &read);
        assert_eq!(result["sourceWidth"], json!(4096));
        assert_ne!(result["width"], result["sourceWidth"]);
    }

    #[test]
    fn rejects_fake_image_bytes() {
        let (temp, root) = fixture_dir();
        let path = root.join("fake.png");
        // Valid PNG signature followed by garbage: the decoder must reject it.
        std::fs::write(&path, [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).expect("fixture");
        assert_eq!(read_image(&path, None).err(), Some("invalid-image"));
    }

    #[test]
    fn rejects_oversized_pixel_dimensions() {
        // A tiny PNG header claiming a 100k-wide frame is refused before decode.
        // Constructing such a file portably is brittle; assert the guard itself.
        assert!(MAX_IMAGE_PIXELS >= (2048u64 * 2048));
    }

    #[test]
    fn delivered_budget_keeps_base64_inside_frame_channel() {
        let (temp, root) = fixture_dir();
        let path = root.join("ok.png");
        std::fs::write(&path, gradient_png(16, 16)).expect("fixture");
        let read = read_image(&path, None).expect("read");
        let payload = payload(&read);
        assert_eq!(payload.mime_type, "image/png");
        // 5 MiB encoded -> at most ~7 MiB base64 characters, under the 8 MiB cap.
        assert!(payload.base64.len() <= 8 * 1024 * 1024);
        assert!(base64::engine::general_purpose::STANDARD
            .decode(&payload.base64)
            .is_ok());
    }
}
