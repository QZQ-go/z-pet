//! Mirror the local projections in pet-action-lines.ts and pet-action-group-v2.ts.
//! Invalid entries are skipped as a whole before charging the per-list budget.

use super::{clean_text, Value, MAX_TEXT_CODEPOINTS};
use std::collections::{HashMap, HashSet};
use unicode_segmentation::UnicodeSegmentation;

const MAX_SENTENCES: usize = 32;
const MAX_DESCRIPTION_CODEPOINTS: usize = 160;
const MAX_LINE_DURATION_MS: u64 = 3_000;
const ACTIVITY: &str = "scheduler.free-activity";

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Line,
    Description,
}

// ECMAScript String.trim includes BOM and excludes NEXT LINE.
fn trim(value: &str) -> &str {
    value.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

fn id(value: &Value) -> Option<&str> {
    value.as_str().map(trim).filter(|id| !id.is_empty())
}

pub(super) fn material_id(material: &Value) -> Option<&str> {
    let asset = &material["assetRef"];
    if !matches!(asset["type"].as_str(), Some("system" | "user")) {
        return None;
    }
    id(&asset["assetId"])?;
    material["enabled"].as_bool()?;
    id(&material["id"])
}

fn valid_token(value: &str) -> bool {
    let mut bytes = value.bytes();
    bytes.next().is_some_and(|b| b.is_ascii_alphanumeric())
        && bytes.all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b))
}

pub(super) fn clip_binding(material: &Value) -> Option<&str> {
    let reference = &material["clipRef"];
    let id = reference["id"].as_str()?;
    // Disabled materials and clips still occupy their authored indices.
    reference["enabled"].as_bool()?;
    (reference.as_object()?.len() == 2 && id.len() <= 80 && valid_token(id)).then_some(id)
}

fn valid_page(page: &Value) -> bool {
    let Some(asset) = page["assetId"].as_str() else {
        return false;
    };
    if asset.is_empty() || asset.encode_utf16().count() > 256 {
        return false;
    }
    if page["type"] == "system" {
        return true;
    }
    if page["type"] != "user" || asset.contains("..") {
        return false;
    }
    let asset = trim(asset);
    if let Some(name) = asset.strip_prefix("user:upload/") {
        return valid_token(name);
    }
    asset
        .strip_prefix("user:imported/")
        .and_then(|path| path.split_once('/'))
        .is_some_and(|(package, name)| valid_token(package) && valid_token(name))
}

fn valid_digest(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        s.len() == 64
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}

// JSON numbers such as 1.0 are integers in the WebView, too.
fn integer(value: &Value, max: u64) -> Option<u64> {
    let n = value.as_f64()?;
    (n.fract() == 0.0 && n >= 0.0 && n <= max as f64).then_some(n as u64)
}

/// Local clip shape and allocation limits from sanitizePetSuiteClip/readClipShape.
/// The ceiling is the first out-of-range integer millisecond, even at 24 fps.
pub(super) fn clip_duration_ms(clip: &Value) -> Option<u64> {
    const MAX_BYTES: u64 = 64 * 1024 * 1024;
    let valid_pose = match clip["kind"].as_str()? {
        "idle" => valid_digest(&clip["idleSha256"]) && clip.get("entryIdleSha256").is_none(),
        "flip" => {
            clip.get("idleSha256").is_none() && clip.get("entryIdleSha256").is_none_or(valid_digest)
        }
        _ => false,
    };
    if !valid_pose
        || clip["fps"].as_f64()? != 24.0
        || clip["columns"].as_f64()? != 3.0
        || clip["rows"].as_f64()? != 2.0
    {
        return None;
    }
    let width = integer(&clip["width"], 4096 / 3)?;
    let height = integer(&clip["height"], 4096 / 2)?;
    let frames = integer(&clip["frameCount"], 1440)?;
    let pages = clip["pages"].as_array()?;
    let pixels = width * height;
    if pixels == 0
        || frames == 0
        || pages.len() as u64 != frames.div_ceil(6)
        || pixels * 6 * 4 * pages.len().min(2) as u64 > MAX_BYTES
        || pixels.div_ceil(8) * frames > MAX_BYTES
        || !pages.iter().all(valid_page)
    {
        return None;
    }
    let alignment = &clip["alignment"];
    let scale = alignment["scale"].as_f64()?;
    if !(0.0..=width as f64).contains(&alignment["centerX"].as_f64()?)
        || !(0.0..=height as f64).contains(&alignment["baselineY"].as_f64()?)
        || scale <= 0.0
        || scale > 4.0
    {
        return None;
    }
    Some((frames * 1000).div_ceil(24))
}

fn normalize_text(value: &mut Value, max: usize) -> Option<()> {
    let raw = value.as_str()?;
    // Reject control characters even when they occur in the trimmed edges.
    if raw.contains(|c: char| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}')) {
        return None;
    }
    *value = Value::String(clean_text(trim(raw), max)?);
    Some(())
}

fn normalize_reveal_points(cue: &mut Value, start: u64, end: u64) -> Option<()> {
    let graphemes = cue["text"].as_str()?.graphemes(true).count() as u64;
    let points = cue.get_mut("revealPoints")?.as_array_mut()?;
    if points.is_empty() || points.len() as u64 >= graphemes {
        return None;
    }
    let mut previous_index = 0;
    let mut previous_time = start;
    for point in points {
        let index = integer(&point["graphemeIndex"], graphemes - 1)?;
        let time = integer(&point["atMs"], end - 1)?;
        if point.as_object()?.len() != 2 || index <= previous_index || time <= previous_time {
            return None;
        }
        point["graphemeIndex"] = Value::from(index);
        point["atMs"] = Value::from(time);
        previous_index = index;
        previous_time = time;
    }
    Some(())
}

fn bubble_point(point: &Value, min: f64, max: f64) -> Option<(f64, f64)> {
    let fields = point.as_object()?;
    let x = fields.get("x")?.as_f64()?;
    let y = fields.get("y")?.as_f64()?;
    (fields.len() == 2 && (min..=max).contains(&x) && (min..=max).contains(&y)).then_some((x, y))
}

fn validate_bubble_placement(placement: &Value) -> Option<()> {
    let fields = placement.as_object()?;
    let center = bubble_point(fields.get("center")?, -1.0, 2.0)?;
    let tip = bubble_point(fields.get("tip")?, 0.0, 1.0)?;
    (fields.len() == 2 && center != tip).then_some(())
}

type Materials<'a> = HashMap<&'a str, Option<&'a str>>;

fn normalize_entry(
    entry: &mut Value,
    kind: Kind,
    materials: &Materials,
    clips: &Value,
) -> Option<usize> {
    let sequence = entry.get("cues").is_some();
    let allowed: &[&str] = match (kind, sequence) {
        (Kind::Line, false) => &["trigger", "touch", "materialId", "text"],
        (Kind::Line, true) => &["trigger", "materialId", "clipId", "cues"],
        (Kind::Description, false) => &["materialId", "description"],
        (Kind::Description, true) => &["materialId", "clipId", "cues"],
    };
    if entry
        .as_object()?
        .keys()
        .any(|key| !allowed.contains(&key.as_str()))
    {
        return None;
    }
    let (field, max) = match kind {
        Kind::Line => {
            match entry["trigger"].as_str()? {
                ACTIVITY if entry.get("touch").is_none() => (),
                "pet-click.head" | "pet-click.body" if !sequence => {
                    if let Some(touch) = entry.get("touch") {
                        if !matches!(touch.as_str(), Some("single" | "repeat")) {
                            return None;
                        }
                    }
                }
                _ => return None,
            }
            ("text", MAX_TEXT_CODEPOINTS)
        }
        Kind::Description => ("description", MAX_DESCRIPTION_CODEPOINTS),
    };
    let mut clip = None;
    if sequence || kind == Kind::Description || entry.get("materialId").is_some() {
        let material = id(&entry["materialId"])?;
        clip = *materials.get(material)?;
        entry["materialId"] = Value::String(material.to_owned());
    }
    if !sequence {
        normalize_text(entry.get_mut(field)?, max)?;
        return Some(1);
    }
    let clip_id = id(&entry["clipId"])?;
    if clip? != clip_id {
        return None;
    }
    let duration = clip_duration_ms(clips.get(clip_id)?)?;
    entry["clipId"] = Value::String(clip_id.to_owned());
    let cues = entry.get_mut("cues")?.as_array_mut()?;
    if cues.is_empty() || cues.len() > MAX_SENTENCES {
        return None;
    }
    // Walk backwards so the next cue already bounds this cue's reveal points.
    let mut end = duration;
    for cue in cues.iter_mut().rev() {
        let time = integer(&cue["atMs"], duration - 1)?;
        let has_points = kind == Kind::Line && cue.get("revealPoints").is_some();
        let placement = (kind == Kind::Line)
            .then(|| cue.get("bubblePlacement"))
            .flatten();
        if time >= end
            || cue.as_object()?.len()
                != 2 + usize::from(has_points) + usize::from(placement.is_some())
        {
            return None;
        }
        if let Some(placement) = placement {
            validate_bubble_placement(placement)?;
        }
        normalize_text(cue.get_mut(field)?, max)?;
        cue["atMs"] = Value::from(time);
        if has_points {
            normalize_reveal_points(cue, time, end.min(time + MAX_LINE_DURATION_MS))?;
        }
        end = time;
    }
    Some(cues.len())
}

fn normalize_list(
    entries: Option<Value>,
    kind: Kind,
    materials: &Materials,
    clips: &Value,
) -> Option<Value> {
    let Value::Array(mut entries) = entries? else {
        return None;
    };
    let mut count = 0;
    let mut bindings = HashSet::new();
    entries.retain_mut(|entry| {
        let Some(size) = normalize_entry(entry, kind, materials, clips) else {
            return false;
        };
        if count + size > MAX_SENTENCES {
            return false;
        }
        if kind == Kind::Description || entry.get("cues").is_some() {
            let key = (entry["materialId"].clone(), entry["clipId"].clone());
            if !bindings.insert(key) {
                return false;
            }
        }
        count += size;
        true
    });
    (!entries.is_empty()).then_some(Value::Array(entries))
}

pub(super) fn normalize(group: &mut Value, clips: &Value) {
    let Some(fields) = group.as_object_mut() else {
        return;
    };
    let lines = fields.remove("lines");
    let descriptions = fields.remove("descriptions");
    if lines.is_none() && descriptions.is_none() {
        return;
    }
    let mut materials = Materials::new();
    if let Some(pool) = group["visual"]["materialPool"]["materials"].as_array() {
        for material in pool {
            if let Some(id) = material_id(material) {
                materials
                    .entry(id)
                    .or_insert_with(|| clip_binding(material));
            }
        }
    }
    let lines = normalize_list(lines, Kind::Line, &materials, clips);
    let descriptions = normalize_list(descriptions, Kind::Description, &materials, clips);
    if let Some(lines) = lines {
        group["lines"] = lines;
    }
    if let Some(descriptions) = descriptions {
        group["descriptions"] = descriptions;
    }
}
