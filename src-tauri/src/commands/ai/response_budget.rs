//! Shared byte budget for native AI provider HTTP response bodies.
//!
//! Success bodies, error bodies, connection tests and model discovery all use
//! the same limit so no provider response can be read, joined or retained in
//! the desktop process without a bound. Over-budget responses fail with a
//! stable `response-byte-limit` cause code and never retain the full body.

use super::routing::map_ai_http_status;
use super::routing::map_ai_transport_error;
use super::types::AiNativeChatError;

pub(crate) const MAX_RESPONSE_BODY_BYTES: usize = 4 * 1024 * 1024;
pub(crate) const RESPONSE_BYTE_LIMIT: &str = "response-byte-limit";

/// Reads a provider response body with the shared native response budget.
pub(crate) async fn read_bounded_response_body(
    response: reqwest::Response,
) -> Result<String, AiNativeChatError> {
    read_bounded_response_body_with_limit(response, MAX_RESPONSE_BODY_BYTES).await
}

/// Reads a provider response body with an explicit byte limit. A declared
/// `Content-Length` over the limit fails before any body byte is read; chunked
/// or unbounded streams fail as soon as the cumulative size crosses the limit.
pub(crate) async fn read_bounded_response_body_with_limit(
    mut response: reqwest::Response,
    limit: usize,
) -> Result<String, AiNativeChatError> {
    if let Some(content_length) = response.content_length() {
        if content_length as usize > limit {
            return Err(byte_limit_error());
        }
    }

    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| AiNativeChatError::new(map_ai_transport_error(error)))?
    {
        if bytes.len() + chunk.len() > limit {
            return Err(byte_limit_error());
        }
        bytes.extend_from_slice(&chunk);
    }

    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Reads a provider response body for the read-then-classify pattern used by
/// the native provider adapters. When the body exceeds the budget and the
/// status already reports an error, the status-based classification is kept
/// (without the unusable body) so error categories stay recognizable.
pub(crate) async fn read_provider_response_body(
    response: reqwest::Response,
) -> Result<String, AiNativeChatError> {
    let status = response.status();
    match read_bounded_response_body(response).await {
        Ok(body) => Ok(body),
        Err(error) if error.kind == RESPONSE_BYTE_LIMIT && !status.is_success() => Err(
            AiNativeChatError::with_status(map_ai_http_status(status, ""), status.as_u16()),
        ),
        Err(error) => Err(error),
    }
}

pub(crate) fn byte_limit_error() -> AiNativeChatError {
    AiNativeChatError::with_stage(RESPONSE_BYTE_LIMIT, "response-read")
}
