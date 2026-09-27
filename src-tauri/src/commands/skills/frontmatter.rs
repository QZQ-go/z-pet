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
        && value.len() <= max_chars
        && !value
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t'))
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

pub(crate) fn parse_skill_frontmatter(markdown: &str) -> ParsedFrontmatter {
    let mut result = ParsedFrontmatter::empty();
    let mut lines = markdown.split('\n');
    if lines.next().map(str::trim) != Some("---") {
        return result;
    }

    let mut closed = false;
    for line in lines {
        if line.trim() == "---" {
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
        let value = unquote_scalar(line[colon + 1..].trim()).trim();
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
            result
                .unknown
                .insert(key.to_owned(), value.to_owned());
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
    let mut lines = markdown.split('\n');
    if lines.next().map(str::trim) != Some("---") {
        return markdown;
    }
    let mut consumed = markdown.find('\n').map(|index| index + 1).unwrap_or(0);
    for line in lines {
        let line_len = line.len();
        if line.trim() == "---" {
            let body_start = consumed + line_len;
            return markdown.get(body_start..).map(str::trim_start).unwrap_or("");
        }
        consumed += line_len + 1;
    }
    markdown
}
