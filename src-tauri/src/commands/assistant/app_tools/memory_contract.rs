//! Request and result validation for task-scoped memory tools.
use serde_json::Value;

pub(super) const RESULT_FIELDS: &[&str] = &["ok", "code", "content", "revision", "used", "limit"];

/// The model can choose only an operation on the task's suite, never a path
/// or suite identity. All write fields are validated before classifying effects.
#[derive(Clone, Debug)]
pub(crate) struct MemoryToolCall {
    pub operation: String,
    pub expected_revision: Option<u64>,
    pub content: Option<String>,
    pub target: Option<String>,
}
impl MemoryToolCall {
    pub(super) fn parse(args: &Value) -> Result<Self, &'static str> {
        let fields: &[&str] = match args["operation"].as_str() {
            Some("read") => &["operation"],
            Some("add") => &["operation", "expectedRevision", "content"],
            Some("patch") => &["operation", "expectedRevision", "target", "content"],
            Some("remove") => &["operation", "expectedRevision", "target"],
            _ => return Err("invalid-arguments"),
        };
        let object = args.as_object().ok_or("invalid-arguments")?;
        if object.len() != fields.len() || object.keys().any(|key| !fields.contains(&key.as_str()))
        {
            return Err("invalid-arguments");
        }
        let operation = args["operation"].as_str().unwrap().to_owned();
        let expected_revision = if operation == "read" {
            None
        } else {
            Some(
                args["expectedRevision"]
                    .as_u64()
                    .filter(|revision| *revision <= 9_007_199_254_740_991)
                    .ok_or("invalid-arguments")?,
            )
        };
        let text = |field: &str| -> Result<Option<String>, &'static str> {
            if !fields.contains(&field) {
                return Ok(None);
            }
            let value = args[field].as_str().ok_or("invalid-arguments")?;
            if value.chars().count() > 4000
                || value.chars().any(|character| {
                    character.is_control() && !matches!(character, '\n' | '\r' | '\t')
                })
                || ((field == "target" || operation == "add") && value.trim().is_empty())
            {
                return Err("invalid-arguments");
            }
            Ok(Some(value.to_owned()))
        };
        Ok(Self {
            expected_revision,
            content: text("content")?,
            target: text("target")?,
            operation,
        })
    }
}

pub(super) fn valid_success(value: &Value) -> bool {
    value["content"].as_str().is_some_and(|content| {
        content.chars().count() <= 4000
            && !content
                .chars()
                .any(|character| character.is_control() && !matches!(character, '\n' | '\r' | '\t'))
            && value["used"].as_u64() == Some(content.chars().count() as u64)
    }) && value["revision"]
        .as_u64()
        .is_some_and(|revision| revision <= 9_007_199_254_740_991)
        && value["limit"] == 4000
}
