//! Bounded, host-owned implementations of the Pi file operation surface.
use super::*;
use regex::{Regex, RegexBuilder};

const TEXT_RESULT: usize = 48 * 1024;
fn integer(args: &Value, key: &str, default: u64, max: u64) -> files::Result<usize> {
    match args.get(key) {
        None => Ok(default as usize),
        Some(v) => v
            .as_u64()
            .filter(|v| *v > 0 && *v <= max)
            .map(|v| v as usize)
            .ok_or("invalid-arguments"),
    }
}
pub(super) fn validate(name: &str, args: &Value) -> files::Result<()> {
    if let Some(v) = args.get("reason") {
        if !v.is_string() {
            return Err("invalid-arguments");
        }
    }
    match name {
        "read" => {
            integer(args, "offset", 1, 100_000_000)?;
            integer(args, "limit", 2000, 100_000)?;
        }
        "ls" | "grep" | "find" => {
            integer(args, "limit", 200, 1000)?;
        }
        "bash" | "exec_start" => {
            let command = args["command"].as_str().ok_or("invalid-arguments")?;
            if command.is_empty() || command.len() > 32 * 1024 || command.contains('\0') {
                return Err("invalid-arguments");
            }
            integer(args, "timeout", 120, 600)?;
        }
        "edit" => {
            let edits = args["edits"]
                .as_array()
                .filter(|v| !v.is_empty() && v.len() <= 100)
                .ok_or("invalid-arguments")?;
            let mut size = 0;
            for edit in edits {
                let object = edit.as_object().ok_or("invalid-arguments")?;
                if object
                    .keys()
                    .any(|k| !matches!(k.as_str(), "oldText" | "newText"))
                {
                    return Err("invalid-arguments");
                }
                let old = edit["oldText"]
                    .as_str()
                    .filter(|v| !v.is_empty())
                    .ok_or("invalid-arguments")?;
                let new = edit["newText"].as_str().ok_or("invalid-arguments")?;
                if old.contains('\0') || new.contains('\0') {
                    return Err("not-utf8-text");
                }
                size += old.len() + new.len();
            }
            if size > files::MAX_WRITE {
                return Err("content-too-large");
            }
        }
        _ => {}
    }
    if matches!(name, "grep" | "find") {
        let pattern = args["pattern"]
            .as_str()
            .filter(|v| !v.is_empty() && v.len() <= 4096)
            .ok_or("invalid-arguments")?;
        if name == "find" {
            glob(pattern)?;
        } else {
            for key in ["ignoreCase", "literal"] {
                if args.get(key).is_some_and(|v| !v.is_boolean()) {
                    return Err("invalid-arguments");
                }
            }
            if args
                .get("context")
                .is_some_and(|v| v.as_u64().is_none_or(|v| v > 20))
            {
                return Err("invalid-arguments");
            }
            grep_regex(args)?;
            if let Some(v) = args.get("glob") {
                glob(v.as_str().ok_or("invalid-arguments")?)?;
            }
        }
    }
    Ok(())
}
fn grep_regex(args: &Value) -> files::Result<Regex> {
    let pattern = args["pattern"].as_str().ok_or("invalid-arguments")?;
    let pattern = if args["literal"] == true {
        regex::escape(pattern)
    } else {
        pattern.to_owned()
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(args["ignoreCase"] == true)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|_| "invalid-pattern")
}
fn glob(pattern: &str) -> files::Result<Regex> {
    if pattern.is_empty() || pattern.len() > 4096 {
        return Err("invalid-pattern");
    }
    let mut regex = String::from("^");
    let mut chars = pattern.chars().peekable();
    let mut braces = 0;
    while let Some(c) = chars.next() {
        match c {
            '*' if chars.peek() == Some(&'*') => {
                chars.next();
                if chars.peek() == Some(&'/') {
                    chars.next();
                    regex.push_str("(?:.*/)?");
                } else {
                    regex.push_str(".*");
                }
            }
            '*' => regex.push_str("[^/]*"),
            '?' => regex.push_str("[^/]"),
            '[' => {
                regex.push('[');
                if chars.peek() == Some(&'!') {
                    chars.next();
                    regex.push('^');
                }
                let mut closed = false;
                for c in chars.by_ref() {
                    if c == ']' {
                        closed = true;
                        regex.push(']');
                        break;
                    }
                    if c == '\\' {
                        regex.push('\\');
                    }
                    regex.push(c);
                }
                if !closed {
                    return Err("invalid-pattern");
                }
            }
            '{' => {
                braces += 1;
                regex.push_str("(?:");
            }
            '}' if braces > 0 => {
                braces -= 1;
                regex.push(')');
            }
            ',' if braces > 0 => regex.push('|'),
            '\\' => {
                regex.push_str(&regex::escape(
                    &chars.next().ok_or("invalid-pattern")?.to_string(),
                ));
            }
            c => regex.push_str(&regex::escape(&c.to_string())),
        }
    }
    if braces != 0 {
        return Err("invalid-pattern");
    }
    regex.push('$');
    Regex::new(&regex).map_err(|_| "invalid-pattern")
}
fn allowed(path: &Path, context: &ExecutionContext) -> bool {
    if context.private_roots.iter().any(|root| {
        root.contains_outside_workspace(path, &context.workspace, &context.workspace_identity)
    }) {
        return false;
    }
    (!within(path, &context.home, &context.home_identity)
        || within(path, &context.workspace, &context.workspace_identity))
        && !context
            .denials
            .iter()
            .any(|d| within(path, &d.path, &d.identity))
}
pub(super) fn execute(
    parsed: &Parsed,
    identity: Option<&Identity>,
    context: &ExecutionContext,
    cancel: &impl Fn() -> bool,
) -> files::Result<Value> {
    if cancel() {
        return Err("cancelled");
    }
    match parsed.tool.as_str() {
        "read" | "read_text_file" => {
            let (text, hash) = files::read_expected(&parsed.path, identity)?;
            if parsed.tool == "read_text_file" {
                if text.len() > files::MAX_TEXT {
                    return Err("content-too-large");
                }
                return Ok(
                    json!({"ok":true,"code":"read","path":parsed.path,"content":text,"hash":hash}),
                );
            }
            let offset = integer(&parsed.args, "offset", 1, 100_000_000)?;
            let limit = integer(&parsed.args, "limit", 2000, 100_000)?;
            let lines: Vec<_> = text.split_inclusive('\n').collect();
            if offset > lines.len() + 1 {
                return Err("offset-out-of-range");
            }
            let mut content = String::new();
            let mut count = 0;
            for line in lines.iter().skip(offset - 1).take(limit) {
                if cancel() {
                    return Err("cancelled");
                }
                if content.len() + line.len() > TEXT_RESULT
                    || serde_json::to_vec(&format!("{content}{line}"))
                        .map_or(true, |v| v.len() > TEXT_RESULT)
                {
                    if count == 0 {
                        return Err("line-too-large");
                    }
                    break;
                }
                content.push_str(line);
                count += 1;
            }
            let truncated = offset - 1 + count < lines.len();
            let mut result = json!({"ok":true,"code":"read","path":parsed.path,"content":content,"hash":hash,"totalLines":lines.len(),"truncated":truncated,"bytes":text.len()});
            if truncated {
                result["nextOffset"] = json!(offset + count);
            }
            Ok(result)
        }
        "create_text_file" | "write" | "edit" | "update_text_file" => {
            let (content, expected) = if parsed.tool == "edit" {
                let (original, hash) = files::read_expected(&parsed.path, identity)?;
                let mut replacements = Vec::new();
                for edit in parsed.args["edits"].as_array().ok_or("invalid-arguments")? {
                    let old = edit["oldText"].as_str().ok_or("invalid-arguments")?;
                    let positions: Vec<_> = original
                        .char_indices()
                        .filter_map(|(i, _)| original[i..].starts_with(old).then_some(i))
                        .take(2)
                        .collect();
                    if positions.is_empty() {
                        return Err("edit-not-found");
                    }
                    if positions.len() != 1 {
                        return Err("edit-ambiguous");
                    }
                    replacements.push((
                        positions[0],
                        positions[0] + old.len(),
                        edit["newText"].as_str().ok_or("invalid-arguments")?,
                    ));
                }
                replacements.sort_by_key(|v| v.0);
                if replacements.windows(2).any(|v| v[0].1 > v[1].0) {
                    return Err("edit-overlap");
                }
                let mut updated = original;
                for (start, end, new) in replacements.into_iter().rev() {
                    updated.replace_range(start..end, new);
                }
                (updated, hash)
            } else if parsed.operation == "update" && parsed.tool == "write" {
                let (_, hash) = files::read_expected(&parsed.path, identity)?;
                (parsed.content.clone(), hash)
            } else {
                (parsed.content.clone(), parsed.expected.clone())
            };
            if content.len() > files::MAX_WRITE {
                return Err("content-too-large");
            }
            if parsed.operation == "create" {
                if parsed.tool == "write" {
                    files::create_parents(&parsed.path, cancel)?;
                }
                files::create(&parsed.path, &content, cancel)?;
                Ok(json!({"ok":true,"code":"created","path":parsed.path,"bytes":content.len()}))
            } else {
                files::update_expected(
                    &parsed.path,
                    &content,
                    &expected,
                    &context.backup,
                    identity,
                    cancel,
                )?;
                Ok(
                    json!({"ok":true,"code":"updated","path":parsed.path,"bytes":content.len(),"backupPath":context.backup}),
                )
            }
        }
        "ls" | "grep" | "find" | "list_directory" | "search_text" => scan(parsed, context, cancel),
        "bash" => Err("async-execution-required"),
        _ => Err("unsupported-tool"),
    }
}
fn scan(
    parsed: &Parsed,
    context: &ExecutionContext,
    cancel: &impl Fn() -> bool,
) -> files::Result<Value> {
    let searching = matches!(parsed.tool.as_str(), "grep" | "search_text");
    let finding = parsed.tool == "find";
    let legacy = matches!(parsed.tool.as_str(), "list_directory" | "search_text");
    let limit = integer(
        &parsed.args,
        "limit",
        if searching { 100 } else { 200 },
        1000,
    )?;
    let pattern = if finding {
        Some(glob(
            parsed.args["pattern"].as_str().ok_or("invalid-arguments")?,
        )?)
    } else if let Some(v) = parsed.args["glob"].as_str() {
        Some(glob(v)?)
    } else {
        None
    };
    let regex = if parsed.tool == "grep" {
        Some(grep_regex(&parsed.args)?)
    } else {
        None
    };
    let context_lines = parsed.args["context"].as_u64().unwrap_or(0) as usize;
    let mut stack = vec![(parsed.path.clone(), 0)];
    let mut rows = Vec::new();
    let mut scanned = 0;
    let mut bytes = 0;
    let mut response_bytes = 0;
    let mut truncated = false;
    'scan: while let Some((path, depth)) = stack.pop() {
        if cancel() {
            return Err("cancelled");
        }
        if depth > 20 {
            truncated = true;
            continue;
        }
        if !allowed(&path, context) {
            continue;
        }
        let metadata = files::inspect(&path)?;
        if metadata.directory {
            let dir = Directory::open(&path)?;
            for name in dir.entries()?.into_iter().rev() {
                scanned += 1;
                if scanned > files::MAX_SCAN {
                    truncated = true;
                    break 'scan;
                }
                let child = path.join(&name);
                if !allowed(&child, context) {
                    continue;
                }
                let Ok(info) = files::inspect(&child) else {
                    continue;
                };
                if info.directory && (searching || finding || parsed.recursive) {
                    stack.push((child.clone(), depth + 1));
                }
                if searching && !info.directory {
                    stack.push((child, depth + 1));
                    continue;
                }
                if searching || (legacy && !info.directory && !files::text_path(&child)) {
                    continue;
                }
                let relative = child
                    .strip_prefix(&parsed.path)
                    .unwrap_or(&child)
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/");
                if pattern
                    .as_ref()
                    .is_some_and(|p| !p.is_match(&relative) && !p.is_match(&name))
                {
                    continue;
                }
                let row = json!({"path":child,"name":name,"kind":if info.directory {"directory"} else {"file"},"bytes":if info.directory {0} else {info.len}});
                response_bytes += serde_json::to_vec(&row).map_or(TEXT_RESULT, |v| v.len());
                if response_bytes > TEXT_RESULT {
                    truncated = true;
                    break 'scan;
                }
                rows.push(row);
                if rows.len() >= limit {
                    truncated = true;
                    break 'scan;
                }
            }
            dir.validate()?;
        } else if searching {
            if legacy && !files::text_path(&path) {
                continue;
            }
            let relative = path
                .strip_prefix(&parsed.path)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace(std::path::MAIN_SEPARATOR, "/");
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            if pattern
                .as_ref()
                .is_some_and(|p| !p.is_match(&relative) && !p.is_match(&name))
            {
                continue;
            }
            if metadata.len as usize + bytes > files::MAX_SCAN_BYTES {
                truncated = true;
                continue;
            }
            let Ok((content, _)) = files::read_expected(&path, Some(&metadata)) else {
                continue;
            };
            bytes += content.len();
            let lines: Vec<_> = content.lines().collect();
            for (i, text) in lines.iter().enumerate() {
                if cancel() {
                    return Err("cancelled");
                }
                let matched = regex.as_ref().map_or_else(
                    || text.to_lowercase().contains(&parsed.query.to_lowercase()),
                    |r| r.is_match(text),
                );
                if !matched {
                    continue;
                }
                for row_index in
                    i.saturating_sub(context_lines)..=(i + context_lines).min(lines.len() - 1)
                {
                    let excerpt: String = lines[row_index].chars().take(1000).collect();
                    let row = json!({"path":path,"line":row_index+1,"text":excerpt});
                    response_bytes += serde_json::to_vec(&row).map_or(TEXT_RESULT, |v| v.len());
                    if response_bytes > TEXT_RESULT {
                        truncated = true;
                        break 'scan;
                    }
                    rows.push(row);
                    if rows.len() >= limit {
                        truncated = true;
                        break 'scan;
                    }
                }
            }
        } else {
            return Err("not-directory");
        }
    }
    Ok(if searching {
        json!({"ok":true,"code":"searched","path":parsed.path,"matches":rows,"truncated":truncated})
    } else {
        json!({"ok":true,"code":"listed","path":parsed.path,"entries":rows,"truncated":truncated})
    })
}

/// Host-side image tool execution (ZP-2026-0159). The shared reader owns
/// authorization-inherited access, magic validation and bounded decode; the
/// metadata JSON and the image payload leave through separate channels.
pub(super) fn execute_image(
    parsed: &Parsed,
    identity: Option<&Identity>,
    cancel: &impl Fn() -> bool,
) -> files::Result<super::ToolOutcome> {
    if cancel() {
        return Err("cancelled");
    }
    let read = super::images::read_image(&parsed.path, identity)?;
    if cancel() {
        return Err("cancelled");
    }
    match parsed.tool.as_str() {
        "view_image" => Ok(super::ToolOutcome {
            result: super::images::result_value(&parsed.path, "viewed", &read),
            image: Some(super::images::payload(&read)),
        }),
        // Phase C wires the delegated analysis model; until then the tool is
        // never declared to the model, and a stray call fails with one clear
        // terminal code instead of guessing or silently reading for nothing.
        _ => Err("unsupported-tool"),
    }
}
