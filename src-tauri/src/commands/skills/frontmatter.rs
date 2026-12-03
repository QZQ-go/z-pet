//! Tolerant parser for the common Agent Skill `SKILL.md` frontmatter subset.
//!
//! Only flat `key: value` scalars are understood. `name` and `description`
//! participate in behavior; every other field is preserved verbatim as an
//! opaque string and never feeds a permission decision. This mirrors
//! `parsePetSkillFrontmatter` in `src/skills/pet-skill-contract.ts`.

use std::collections::BTreeMap;

use super::constants::{
    DESCRIPTION_MAX_CHARS, NAME_MAX_CHARS, UNKNOWN_FIELD_MAX_CHARS, UNKNOWN_FIELD_MAX_COUNT,
};

pub(crate) struct ParsedFrontmatter {
    pub(crate) name: Option<String>,
    pub(crate) description: Option<String>,
    pub(crate) unknown: BTreeMap<String, String>,
}

impl ParsedFrontmatter {
    fn empty() -> Self {
        Self {
            name: None,
            description: None,
            unknown: BTreeMap::new(),
        }
    }
}

#[test]
fn frozen_frontmatter_parity_fixture_v1() {
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/skill-frontmatter-parity.v1.json"
    ))
    .unwrap();
    assert_eq!(fixture["version"], 1);
    for entry in fixture["cases"].as_array().unwrap() {
        let description = entry.get("repeatDescription").map(|repeated| {
            repeated["text"]
                .as_str()
                .unwrap()
                .repeat(repeated["count"].as_u64().unwrap() as usize)
        });
        let markdown = description
            .as_ref()
            .map(|text| format!("---\nname: skill\ndescription: {text}\n---"))
            .unwrap_or_else(|| entry["markdown"].as_str().unwrap().to_owned());
        let parsed = parse_skill_frontmatter(&markdown);
        let mut actual = serde_json::json!({"unknown": parsed.unknown});
        if let Some(name) = parsed.name {
            actual["name"] = name.into();
        }
        if let Some(description) = parsed.description {
            actual["description"] = description.into();
        }
        let expected = if entry["expectedRepeat"] == true {
            serde_json::json!({"name": "skill", "description": description, "unknown": {}})
        } else {
            entry["expected"].clone()
        };
        assert_eq!(actual, expected, "fixture case {}", entry["id"]);
    }
}

pub(crate) fn valid_skill_name(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= NAME_MAX_CHARS
        && value
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

fn bounded_text(value: &str, max_chars: usize) -> bool {
    !value.is_empty()
        && value.chars().count() <= max_chars
        && !value.chars().any(|c| c.is_control() && !matches!(c, '\t'))
}

fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

fn unquote_scalar(value: &str) -> &str {
    if value.len() >= 2 {
        let bytes = value.as_bytes();
        let first = bytes[0];
        let last = bytes[bytes.len() - 1];
        if (first == b'"' && last == b'"') || (first == b'\'' && last == b'\'') {
            return &value[1..value.len() - 1];
        }
    }
    value
}

fn trim_scalar(value: &str) -> &str {
    value.trim_matches(|character| {
        matches!(
            character,
            '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
                ..='\u{200a}'
                    | '\u{2028}'
                    | '\u{2029}'
                    | '\u{202f}'
                    | '\u{205f}'
                    | '\u{3000}'
                    | '\u{feff}'
        )
    })
}

pub(crate) fn parse_skill_frontmatter(markdown: &str) -> ParsedFrontmatter {
    let mut result = ParsedFrontmatter::empty();
    let normalized = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines = normalized.split('\n');
    if lines.next().map(trim_scalar) != Some("---") {
        return result;
    }

    let mut closed = false;
    for line in lines {
        if trim_scalar(line) == "---" {
            closed = true;
            break;
        }

        // Top-level keys only: indented lines belong to nested YAML
        // structures outside the supported flat-scalar subset and are
        // skipped, mirroring the TypeScript contract parser.
        if line.starts_with(' ') || line.starts_with('\t') {
            continue;
        }
        let Some(colon) = line.find(':') else {
            continue;
        };
        let key = &line[..colon];
        if !valid_key(key) {
            continue;
        }
        let value = unquote_scalar(trim_scalar(&line[colon + 1..]));
        if key == "name" && result.name.is_none() && valid_skill_name(value) {
            result.name = Some(value.to_owned());
            continue;
        }
        if key == "description"
            && result.description.is_none()
            && bounded_text(value, DESCRIPTION_MAX_CHARS)
        {
            result.description = Some(value.to_owned());
            continue;
        }
        if key != "name"
            && key != "description"
            && result.unknown.len() < UNKNOWN_FIELD_MAX_COUNT
            && bounded_text(value, UNKNOWN_FIELD_MAX_CHARS)
        {
            result.unknown.insert(key.to_owned(), value.to_owned());
        }
    }

    if !closed {
        // Unterminated metadata blocks are treated as absent so callers
        // report `invalid-format` instead of trusting a partial prefix.
        return ParsedFrontmatter::empty();
    }

    result
}

/// Splits the frontmatter block from the markdown body. Returns the body
/// (possibly empty) when a closed frontmatter block leads the document.
pub(crate) fn strip_frontmatter_body(markdown: &str) -> &str {
    let mut lines = markdown.split_inclusive(['\r', '\n']);
    let Some(first) = lines.next() else {
        return markdown;
    };
    if trim_scalar(first) != "---" {
        return markdown;
    }
    let mut consumed = first.len();
    for line in lines {
        consumed += line.len();
        if trim_scalar(line) == "---" {
            let body = &markdown[consumed..];
            return if line.ends_with('\r') {
                body.strip_prefix('\n').unwrap_or(body)
            } else {
                body
            };
        }
    }
    markdown
}
