use std::collections::BTreeMap;

use chrono::NaiveDate;
use regex::{Regex, RegexBuilder};
use serde_json::Value;

use super::PREFIX;

#[derive(Clone, Debug)]
pub(super) enum Target {
    Sessions,
    Session(String),
    Message(String, String),
}

#[derive(Clone, Debug)]
pub(super) struct Search {
    pub pattern: String,
    pub literal: bool,
    pub ignore_case: bool,
    pub expression: Regex,
}

#[derive(Clone, Debug)]
pub(crate) struct Request {
    pub(super) target: Target,
    pub(super) kind: Option<&'static str>,
    pub(super) day: Option<NaiveDate>,
    pub(super) from: Option<NaiveDate>,
    pub(super) to: Option<NaiveDate>,
    pub(super) page: usize,
    pub(super) chunk: usize,
    pub(super) revision: Option<String>,
    pub(super) search: Option<Search>,
    pub(super) limit: usize,
    pub(super) offset: usize,
}

fn invalid<T>() -> Result<T, String> {
    Err("history-invalid-path".into())
}

pub(super) fn encode(text: &str) -> String {
    let mut result = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            result.push(byte as char);
        } else {
            result.push_str(&format!("%{byte:02X}"));
        }
    }
    result
}

fn decode(text: &str) -> Result<String, String> {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return invalid();
            }
            let code = std::str::from_utf8(&bytes[index + 1..index + 3])
                .map_err(|_| "history-invalid-path")?;
            decoded.push(u8::from_str_radix(code, 16).map_err(|_| "history-invalid-path")?);
            index += 3;
        } else {
            if !bytes[index].is_ascii() || bytes[index] == b'+' {
                return invalid();
            }
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    let value = String::from_utf8(decoded).map_err(|_| "history-invalid-path")?;
    if value.contains('\0') || value.chars().any(|ch| ch.is_control()) {
        return invalid();
    }
    Ok(value)
}

fn id(text: &str) -> Result<String, String> {
    let id = decode(text)?;
    if id.is_empty() || id.len() > 256 || id == "." || id == ".." || id.contains(['/', '\\']) {
        return invalid();
    }
    Ok(id)
}

fn number(text: &str, maximum: usize) -> Result<usize, String> {
    if text.is_empty() || !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return invalid();
    }
    text.parse::<usize>()
        .ok()
        .filter(|number| *number <= maximum)
        .ok_or_else(|| "history-invalid-path".into())
}

fn date(text: &str) -> Result<NaiveDate, String> {
    if text.len() != 10
        || !text.bytes().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
    {
        return invalid();
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d").map_err(|_| "history-invalid-path".into())
}

fn flag(text: Option<&String>) -> Result<bool, String> {
    match text.map(String::as_str) {
        None | Some("false") => Ok(false),
        Some("true") => Ok(true),
        _ => invalid(),
    }
}

fn search(pattern: String, literal: bool, ignore_case: bool) -> Result<Search, String> {
    if pattern.trim().is_empty() || pattern.len() > 512 || pattern.chars().any(char::is_control) {
        return Err("history-unsupported-arguments".into());
    }
    let regex = if literal {
        regex::escape(&pattern)
    } else {
        pattern.clone()
    };
    let expression = RegexBuilder::new(&regex)
        .case_insensitive(ignore_case)
        .size_limit(128 * 1024)
        .dfa_size_limit(128 * 1024)
        .build()
        .map_err(|_| "history-unsupported-arguments".to_string())?;
    // Empty matches cannot identify a useful historical fragment.
    if expression.is_match("") {
        return Err("history-unsupported-arguments".into());
    }
    Ok(Search {
        pattern,
        literal,
        ignore_case,
        expression,
    })
}

impl Request {
    pub(crate) fn parse(name: &str, args: &Value) -> Result<Self, String> {
        if !matches!(name, "ls" | "grep" | "read") {
            return Err("history-unsupported-operation".into());
        }
        let args = args.as_object().ok_or("history-unsupported-arguments")?;
        let allowed: &[&str] = match name {
            "ls" => &["path", "limit", "reason"],
            "read" => &["path", "offset", "limit", "reason"],
            _ => &[
                "path",
                "pattern",
                "literal",
                "ignoreCase",
                "context",
                "limit",
                "reason",
            ],
        };
        if args.keys().any(|key| !allowed.contains(&key.as_str())) {
            return Err("history-unsupported-arguments".into());
        }
        if args
            .get("reason")
            .is_some_and(|value| value.as_str().is_none_or(|reason| reason.len() > 500))
        {
            return Err("history-unsupported-arguments".into());
        }
        let path = args
            .get("path")
            .and_then(Value::as_str)
            .ok_or("history-invalid-path")?;
        if path.len() > 4096 || !path.starts_with(PREFIX) || path.contains('#') {
            return invalid();
        }
        let (path, query) = path[PREFIX.len()..]
            .split_once('?')
            .unwrap_or((&path[PREFIX.len()..], ""));
        let target = match path.split('/').collect::<Vec<_>>().as_slice() {
            [""] | ["sessions"] => Target::Sessions,
            ["sessions", session] => Target::Session(id(session)?),
            ["sessions", session, "messages", message] => {
                Target::Message(id(session)?, id(message)?)
            }
            _ => return invalid(),
        };
        let mut options = BTreeMap::new();
        if !query.is_empty() {
            for entry in query.split('&') {
                let (key, value) = entry.split_once('=').ok_or("history-invalid-path")?;
                if ![
                    "kind",
                    "day",
                    "from",
                    "to",
                    "page",
                    "chunk",
                    "revision",
                    "pattern",
                    "literal",
                    "ignoreCase",
                    "size",
                ]
                .contains(&key)
                    || options.insert(key.to_string(), decode(value)?).is_some()
                {
                    return invalid();
                }
            }
        }
        let kind = match options.get("kind").map(String::as_str) {
            Some("companion") => Some("companion"),
            Some("work") => Some("work"),
            None => None,
            _ => return invalid(),
        };
        let day = options.get("day").map(|value| date(value)).transpose()?;
        if day.is_some()
            && (kind != Some("companion")
                || options.contains_key("from")
                || options.contains_key("to"))
        {
            return invalid();
        }
        let from = options.get("from").map(|value| date(value)).transpose()?;
        let to = options.get("to").map(|value| date(value)).transpose()?;
        if to.is_some() && from.is_none() || from.zip(to).is_some_and(|(from, to)| from > to) {
            return invalid();
        }
        let page = options
            .get("page")
            .map(|value| number(value, 1_000_000))
            .transpose()?
            .unwrap_or(0);
        let chunk = options
            .get("chunk")
            .map(|value| number(value, 100_000_000))
            .transpose()?
            .unwrap_or(0);
        let revision = options.get("revision").cloned();
        if revision.as_ref().is_some_and(|value| {
            value.len() != 64
                || !value
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
        }) || (page > 0 || chunk > 0) && revision.is_none()
        {
            return invalid();
        }
        let mut saved_search = options
            .get("pattern")
            .map(|pattern| {
                search(
                    pattern.clone(),
                    flag(options.get("literal"))?,
                    flag(options.get("ignoreCase"))?,
                )
            })
            .transpose()?;
        if saved_search.is_none()
            && (options.contains_key("literal") || options.contains_key("ignoreCase") || chunk > 0)
        {
            return invalid();
        }
        if name == "grep" {
            if args
                .get("context")
                .is_some_and(|value| value.as_u64() != Some(0))
            {
                return Err("history-unsupported-arguments".into());
            }
            let pattern = args
                .get("pattern")
                .and_then(Value::as_str)
                .ok_or("history-unsupported-arguments")?;
            for key in ["literal", "ignoreCase"] {
                if args.get(key).is_some_and(|value| !value.is_boolean()) {
                    return Err("history-unsupported-arguments".into());
                }
            }
            let supplied = search(
                pattern.into(),
                args.get("literal")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                args.get("ignoreCase")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            )?;
            if saved_search.as_ref().is_some_and(|saved| {
                saved.pattern != supplied.pattern
                    || saved.literal != supplied.literal
                    || saved.ignore_case != supplied.ignore_case
            }) {
                return Err("history-unsupported-arguments".into());
            }
            saved_search = Some(supplied);
        }
        if name == "ls" && (!matches!(target, Target::Sessions) || saved_search.is_some())
            || matches!(target, Target::Message(..))
                && (name != "read" || saved_search.is_some() || page > 0)
        {
            return Err("history-unsupported-operation".into());
        }
        if matches!(target, Target::Session(..) | Target::Message(..))
            && name == "read"
            && revision.is_none()
        {
            return invalid();
        }
        let arg_limit = args
            .get("limit")
            .map(|value| {
                value
                    .as_u64()
                    .filter(|value| *value > 0 && *value <= 100_000)
                    .map(|value| value as usize)
                    .ok_or("history-unsupported-arguments")
            })
            .transpose()?;
        let maximum = if saved_search.is_some() {
            10
        } else if name == "ls" || matches!(target, Target::Sessions) {
            20
        } else {
            100_000
        };
        let limit = arg_limit
            .or(options
                .get("size")
                .map(|value| number(value, 100_000))
                .transpose()?)
            .unwrap_or(maximum)
            .min(maximum);
        if limit == 0 {
            return invalid();
        }
        let offset = args
            .get("offset")
            .map(|value| {
                value
                    .as_u64()
                    .filter(|value| *value > 0 && *value <= 100_000_000)
                    .map(|value| value as usize)
                    .ok_or("history-unsupported-arguments")
            })
            .transpose()?
            .unwrap_or(1);
        if saved_search.is_some() && offset != 1 {
            return Err("history-unsupported-arguments".into());
        }
        Ok(Self {
            target,
            kind,
            day,
            from,
            to,
            page,
            chunk,
            revision,
            search: saved_search,
            limit,
            offset,
        })
    }

    pub(super) fn path(&self, revision: &str, page: usize, chunk: usize) -> String {
        let base = match &self.target {
            Target::Sessions => "sessions".into(),
            Target::Session(id) => format!("sessions/{}", encode(id)),
            Target::Message(session, message) => {
                format!("sessions/{}/messages/{}", encode(session), encode(message))
            }
        };
        let mut parameters = vec![format!("revision={revision}")];
        if let Some(kind) = self.kind {
            parameters.push(format!("kind={kind}"));
        }
        if let Some(day) = self.day {
            // The day is the one-day range it stands for; the range itself is
            // never spelled out beside it.
            parameters.push(format!("day={day}"));
        } else {
            if let Some(from) = self.from {
                parameters.push(format!("from={from}"));
            }
            if let Some(to) = self.to {
                parameters.push(format!("to={to}"));
            }
        }
        if page > 0 {
            parameters.push(format!("page={page}"));
        }
        if chunk > 0 {
            parameters.push(format!("chunk={chunk}"));
        }
        if let Some(search) = &self.search {
            parameters.push(format!("pattern={}", encode(&search.pattern)));
            if search.literal {
                parameters.push("literal=true".into());
            }
            if search.ignore_case {
                parameters.push("ignoreCase=true".into());
            }
        }
        if !matches!(self.target, Target::Message(..)) {
            parameters.push(format!("size={}", self.limit));
        }
        format!("{PREFIX}{base}?{}", parameters.join("&"))
    }

    pub(super) fn message_path(&self, session: &str, message: &str, revision: &str) -> String {
        let mut locator = self.clone();
        locator.target = Target::Message(session.into(), message.into());
        locator.search = None;
        locator.path(revision, 0, 0)
    }
}
