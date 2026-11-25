//! Shared host-side image reading for the agent image tools (ZP-2026-0159 A).
//!
//! The reader is read-only and rides the same descriptor-pinned,
//! identity-revalidated file access as text reads. Only PNG / JPEG / WebP
//! are accepted (magic numbers, never extensions); decode and delivery are
//! bounded so a hostile file cannot trade memory or transport for access.
use super::files::{self, Identity};
use base64::Engine;
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageFormat, ImageReader, Limits};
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
const MAX_IMAGE_DECODE_BYTES: u64 = 128 * 1024 * 1024;
const LONG_EDGE_LIMIT: u32 = 2048;
const RETRY_LONG_EDGE: u32 = 1536;

pub(crate) struct ImagePayload {
    pub mime_type: String,
    pub base64: String,
}

pub(super) struct ReadImage {
    pub delivered: DeliveredImage,
    pub source_bytes: usize,
    pub hash: String,
    pub source_width: u32,
    pub source_height: u32,
}

pub(super) struct DeliveredImage {
    pub mime_type: &'static str,
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

pub(super) const IMAGE_TOOL_NAMES: &[&str] = &["view_image", "analyze_image"];

pub(super) fn is_image_tool(name: &str) -> bool {
    IMAGE_TOOL_NAMES.contains(&name)
}

pub(super) fn sniff_format(bytes: &[u8]) -> Option<ImageFormat> {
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

fn encode(delivered: &DynamicImage) -> Result<DeliveredImage, &'static str> {
    // Alpha survives only in PNG; opaque pixels compress far better as JPEG.
    let mut out = Vec::new();
    let mime_type = if delivered.color().has_alpha() {
        delivered
            .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .map_err(|_| "image-encode-failed")?;
        "image/png"
    } else {
        let rgb = delivered.to_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88)
            .encode(
                rgb.as_raw(),
                rgb.width(),
                rgb.height(),
                image::ExtendedColorType::Rgb8,
            )
            .map_err(|_| "image-encode-failed")?;
        "image/jpeg"
    };
    Ok(DeliveredImage {
        mime_type,
        bytes: out,
        width: delivered.width(),
        height: delivered.height(),
    })
}

fn deliver(
    decoded: &DynamicImage,
    source: &[u8],
    source_mime_type: &'static str,
    orientation: image::metadata::Orientation,
) -> Result<DeliveredImage, &'static str> {
    let (width, height) = decoded.dimensions();
    let long_edge = width.max(height);
    // Undersized-and-undamaged files pass through byte-identical: no quality
    // loss and the delivered dimensions equal the source dimensions.
    if orientation == image::metadata::Orientation::NoTransforms
        && long_edge <= LONG_EDGE_LIMIT
        && source.len() <= MAX_DELIVERED_IMAGE_BYTES
    {
        return Ok(DeliveredImage {
            mime_type: source_mime_type,
            bytes: source.to_vec(),
            width,
            height,
        });
    }
    for target in [LONG_EDGE_LIMIT, RETRY_LONG_EDGE] {
        let scaled = if long_edge > target {
            decoded.thumbnail(target, target)
        } else {
            decoded.clone()
        };
        let encoded = encode(&scaled)?;
        if encoded.bytes.len() <= MAX_DELIVERED_IMAGE_BYTES {
            return Ok(encoded);
        }
    }
    Err("image-too-large")
}

fn decode_limits(max_decode_bytes: u64) -> Limits {
    let mut limits = Limits::default();
    limits.max_alloc = Some(max_decode_bytes);
    limits
}

fn check_decode_budget(
    decoder: &impl ImageDecoder,
    max_pixels: u64,
    max_decode_bytes: u64,
) -> Result<(), &'static str> {
    let (width, height) = decoder.dimensions();
    let pixels = u64::from(width)
        .checked_mul(u64::from(height))
        .ok_or("image-too-large")?;
    if width == 0 || height == 0 || pixels > max_pixels || decoder.total_bytes() > max_decode_bytes
    {
        return Err("image-too-large");
    }
    Ok(())
}

fn decode_error(error: image::ImageError) -> &'static str {
    match error {
        image::ImageError::Limits(_) => "image-too-large",
        _ => "invalid-image",
    }
}

fn decode_image(
    bytes: &[u8],
    format: ImageFormat,
    max_pixels: u64,
    max_decode_bytes: u64,
) -> Result<(DynamicImage, image::metadata::Orientation), &'static str> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    reader.limits(decode_limits(max_decode_bytes));
    let mut decoder = reader.into_decoder().map_err(decode_error)?;
    check_decode_budget(&decoder, max_pixels, max_decode_bytes)?;
    let orientation = decoder.orientation().map_err(decode_error)?;
    let decoded = DynamicImage::from_decoder(decoder).map_err(decode_error)?;
    Ok((decoded, orientation))
}

pub(super) fn decode_source(
    bytes: &[u8],
    format: ImageFormat,
) -> Result<(DynamicImage, image::metadata::Orientation), &'static str> {
    decode_image(bytes, format, MAX_IMAGE_PIXELS, MAX_IMAGE_DECODE_BYTES)
}

pub(super) fn read_image(
    path: &Path,
    expected: Option<&Identity>,
) -> Result<ReadImage, &'static str> {
    let (bytes, hash) = files::read_expected_bytes(path, expected, MAX_IMAGE_SOURCE_BYTES)?;
    let format = sniff_format(&bytes).ok_or("unsupported-image-format")?;
    let mime_type = match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::WebP => "image/webp",
        _ => return Err("unsupported-image-format"),
    };
    // EXIF orientation applies before any sizing decision so delivered pixels
    // match what a viewer would show.
    let (decoded, orientation) = decode_source(&bytes, format)?;
    let mut decoded = decoded;
    decoded.apply_orientation(orientation);
    let (source_width, source_height) = decoded.dimensions();
    let delivered = deliver(&decoded, &bytes, mime_type, orientation)?;
    if delivered.bytes.len() > MAX_DELIVERED_IMAGE_BYTES {
        return Err("image-too-large");
    }
    Ok(ReadImage {
        delivered,
        source_bytes: bytes.len(),
        hash,
        source_width,
        source_height,
    })
}

/// Metadata-only projection for tool results and the operation journal.
/// `mimeType` and dimensions describe delivered pixels; `hash` and `bytes`
/// describe the original file. Image bytes never enter this object.
pub(super) fn result_value(path: &Path, code: &str, read: &ReadImage) -> Value {
    let mut result = json!({
        "ok": true,
        "code": code,
        "path": path.to_string_lossy(),
        "mimeType": read.delivered.mime_type,
        "hash": read.hash,
        "bytes": read.source_bytes,
        "width": read.delivered.width,
        "height": read.delivered.height,
    });
    if read.delivered.width != read.source_width || read.delivered.height != read.source_height {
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
        mime_type: read.delivered.mime_type.to_string(),
        base64: base64::engine::general_purpose::STANDARD.encode(&read.delivered.bytes),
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

    fn encoded_fixture(width: u32, height: u32, format: ImageFormat, alpha: bool) -> Vec<u8> {
        let image = if alpha {
            DynamicImage::ImageRgba8(image::RgbaImage::from_fn(width, height, |x, y| {
                image::Rgba([(x % 256) as u8, (y % 256) as u8, 128, ((x + y) % 256) as u8])
            }))
        } else {
            DynamicImage::ImageRgb8(image::RgbImage::from_fn(width, height, |x, y| {
                image::Rgb([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8])
            }))
        };
        let mut out = Vec::new();
        image
            .write_to(&mut Cursor::new(&mut out), format)
            .expect("fixture encode");
        out
    }

    fn mime_for(format: ImageFormat) -> &'static str {
        match format {
            ImageFormat::Png => "image/png",
            ImageFormat::Jpeg => "image/jpeg",
            ImageFormat::WebP => "image/webp",
            _ => panic!("unexpected fixture format"),
        }
    }

    fn mime_for_bytes(bytes: &[u8]) -> &'static str {
        match image::guess_format(bytes).expect("encoded delivery format") {
            ImageFormat::Png => "image/png",
            ImageFormat::Jpeg => "image/jpeg",
            ImageFormat::WebP => "image/webp",
            _ => panic!("unexpected delivery format"),
        }
    }

    fn rewrite_png_dimensions(bytes: &mut [u8], width: u32, height: u32) {
        bytes[16..20].copy_from_slice(&width.to_be_bytes());
        bytes[20..24].copy_from_slice(&height.to_be_bytes());
        let mut crc = !0_u32;
        for byte in &bytes[12..29] {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xedb8_8320 & 0_u32.wrapping_sub(crc & 1));
            }
        }
        bytes[29..33].copy_from_slice(&(!crc).to_be_bytes());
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
        let (_temp, root) = fixture_dir();
        let path = root.join("图片 (1).png");
        let body = gradient_png(64, 48);
        std::fs::write(&path, &body).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert_eq!(sniff_format(&body), Some(ImageFormat::Png));
        assert_eq!(read.delivered.mime_type, "image/png");
        assert_eq!((read.delivered.width, read.delivered.height), (64, 48));
        assert_eq!((read.source_width, read.source_height), (64, 48));
        assert_eq!(read.source_bytes, body.len());
        // Byte-identical passthrough keeps the source hash authoritative.
        assert_eq!(read.delivered.bytes, body);
        let result = result_value(&path, "viewed", &read);
        assert_eq!(result["code"], "viewed");
        assert_eq!(result["mimeType"], "image/png");
        assert_eq!(result["bytes"], json!(body.len()));
        assert_eq!(result["hash"], read.hash);
        assert!(result.get("sourceMimeType").is_none());
        assert!(result.get("sourceWidth").is_none());
    }

    #[test]
    fn downscales_oversized_edge_and_reports_both_dimensions() {
        let (_temp, root) = fixture_dir();
        let path = root.join("wide.png");
        let source = gradient_png(4096, 32);
        std::fs::write(&path, &source).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert_eq!(read.source_width, 4096);
        assert!(read.delivered.width <= LONG_EDGE_LIMIT);
        assert_eq!(sniff_format(&source), Some(ImageFormat::Png));
        assert_eq!(read.delivered.mime_type, "image/jpeg");
        assert_eq!(
            mime_for_bytes(&read.delivered.bytes),
            read.delivered.mime_type
        );
        let payload = payload(&read);
        let payload_bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.base64)
            .unwrap();
        assert_eq!(mime_for_bytes(&payload_bytes), payload.mime_type);
        assert_eq!(payload.mime_type, read.delivered.mime_type);
        let result = result_value(&path, "viewed", &read);
        assert_eq!(result["mimeType"], "image/jpeg");
        assert_eq!(result["bytes"], json!(source.len()));
        assert_eq!(result["sourceWidth"], json!(4096));
        assert_ne!(result["width"], result["sourceWidth"]);
    }

    #[test]
    fn reencoding_preserves_alpha_and_passthrough_formats() {
        let (_temp, root) = fixture_dir();
        for format in [ImageFormat::Jpeg, ImageFormat::WebP] {
            let path = root.join(format!("source.{}", format.extensions_str()[0]));
            let source = encoded_fixture(48, 32, format, false);
            std::fs::write(&path, &source).expect("fixture");
            let read = read_image(&path, None).expect("read");
            assert_eq!(sniff_format(&source), Some(format));
            assert_eq!(read.delivered.mime_type, mime_for(format));
            assert_eq!(read.delivered.bytes, source);
            assert_eq!(
                mime_for_bytes(&read.delivered.bytes),
                read.delivered.mime_type
            );
        }

        let path = root.join("alpha.png");
        let source = encoded_fixture(4096, 32, ImageFormat::Png, true);
        assert_eq!(sniff_format(&source), Some(ImageFormat::Png));
        std::fs::write(&path, &source).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert_eq!(read.delivered.mime_type, "image/png");
        assert_eq!(mime_for_bytes(&read.delivered.bytes), "image/png");
        assert!(image::load_from_memory(&read.delivered.bytes)
            .unwrap()
            .color()
            .has_alpha());
    }

    #[test]
    fn reencodes_when_source_exceeds_delivery_budget() {
        let (_temp, root) = fixture_dir();
        let path = root.join("large.png");
        let source_image = image::RgbImage::from_fn(1500, 1500, |x, y| {
            let mut value = x.wrapping_mul(0x9e37_79b9) ^ y.wrapping_mul(0x85eb_ca6b);
            value ^= value >> 16;
            value = value.wrapping_mul(0x7feb_352d);
            value ^= value >> 15;
            image::Rgb([value as u8, (value >> 8) as u8, (value >> 16) as u8])
        });
        let mut source = Vec::new();
        DynamicImage::ImageRgb8(source_image)
            .write_to(&mut Cursor::new(&mut source), ImageFormat::Png)
            .unwrap();
        assert!(source.len() > MAX_DELIVERED_IMAGE_BYTES);
        std::fs::write(&path, &source).expect("fixture");
        let read = read_image(&path, None).expect("read");
        assert!(read.delivered.bytes.len() <= MAX_DELIVERED_IMAGE_BYTES);
        assert_eq!(read.source_bytes, source.len());
        assert_eq!(read.delivered.mime_type, "image/jpeg");
        assert_eq!(
            mime_for_bytes(&read.delivered.bytes),
            read.delivered.mime_type
        );
    }

    #[test]
    fn rejects_fake_image_bytes() {
        let (_temp, root) = fixture_dir();
        let path = root.join("fake.png");
        // Valid PNG signature followed by garbage: the decoder must reject it.
        std::fs::write(
            &path,
            [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13],
        )
        .expect("fixture");
        assert_eq!(read_image(&path, None).err(), Some("invalid-image"));
    }

    #[test]
    fn rejects_oversized_pixel_dimensions() {
        let mut png = gradient_png(1, 1);
        rewrite_png_dimensions(&mut png, MAX_IMAGE_PIXELS as u32 + 1, 1);
        assert_eq!(
            decode_image(
                &png,
                ImageFormat::Png,
                MAX_IMAGE_PIXELS,
                MAX_IMAGE_DECODE_BYTES
            )
            .err(),
            Some("image-too-large")
        );
    }

    #[test]
    fn enforces_decoder_allocation_budget_with_a_small_fixture() {
        let png = gradient_png(8, 8);
        assert_eq!(
            decode_image(&png, ImageFormat::Png, MAX_IMAGE_PIXELS, 1).err(),
            Some("image-too-large")
        );
    }

    #[test]
    fn delivered_budget_keeps_base64_inside_frame_channel() {
        let (_temp, root) = fixture_dir();
        let path = root.join("ok.png");
        std::fs::write(&path, gradient_png(16, 16)).expect("fixture");
        let read = read_image(&path, None).expect("read");
        let payload = payload(&read);
        assert_eq!(payload.mime_type, "image/png");
        // 5 MiB encoded -> at most ~7 MiB base64 characters, under the 8 MiB cap.
        assert!(payload.base64.len() <= 8 * 1024 * 1024);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&payload.base64)
            .unwrap();
        assert_eq!(mime_for_bytes(&bytes), payload.mime_type);
    }
}
