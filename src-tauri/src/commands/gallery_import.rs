use base64::Engine;
use serde::Serialize;
use std::{fs, path::Path};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GalleryImportItem {
    id: String,
    name: String,
    original_image_name: String,
    user_image_name: String,
    src: String,
}

const GALLERY_REIMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/素材导出";
const GANYU_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出";
const FIREFLY_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出";

#[tauri::command]
pub(crate) fn reimport_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GALLERY_REIMPORT_DIRECTORY), false)
}

#[tauri::command]
pub(crate) fn reimport_ganyu_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GANYU_SUITE_IMPORT_DIRECTORY), true)
}

#[tauri::command]
pub(crate) fn reimport_firefly_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(FIREFLY_SUITE_IMPORT_DIRECTORY), true)
}

fn import_gallery_items_from_directory(
    directory: &Path,
    webp_only: bool,
) -> Result<Vec<GalleryImportItem>, String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;
    let mut items = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();

        if !path.is_file() || !is_supported_gallery_image(&path) {
            continue;
        }

        let original_image_name = entry.file_name().to_string_lossy().into_owned();
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        let mime_type = infer_image_mime_type(&path)
            .ok_or_else(|| format!("Unsupported image type: {}", path.display()))?;

        if webp_only && mime_type != "image/webp" {
            continue;
        }

        items.push(GalleryImportItem {
            id: format!(
                "gallery-import-{}",
                stable_gallery_id_fragment(&original_image_name)
            ),
            name: format_gallery_item_name(&original_image_name),
            original_image_name,
            user_image_name: String::new(),
            src: format!(
                "data:{};base64,{}",
                mime_type,
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ),
        });
    }

    items.sort_by(|left, right| left.original_image_name.cmp(&right.original_image_name));

    Ok(items)
}

fn format_gallery_item_name(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Uploaded image");

    stem.to_string()
}

fn infer_image_mime_type(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();

    match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn is_supported_gallery_image(path: &Path) -> bool {
    infer_image_mime_type(path).is_some()
}

fn stable_gallery_id_fragment(file_name: &str) -> String {
    let mut value = String::new();

    for character in file_name.chars() {
        if character.is_ascii_alphanumeric() {
            value.push(character.to_ascii_lowercase());
        } else if !value.ends_with('-') {
            value.push('-');
        }
    }

    value.trim_matches('-').to_string()
}
