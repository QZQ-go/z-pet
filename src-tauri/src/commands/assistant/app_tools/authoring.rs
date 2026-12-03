//! Staged readiness for the in-app pet authoring pipeline (ZP-2026-0158 A/B/C/D).
//!
//! Read-only facts only: registry snapshot reads, manifest reads and file
//! existence checks. No process spawn, no generation probe, no dependency
//! install and no secret material ever enters the result.

use serde_json::{json, Value};

use super::LocalContext;

pub(crate) const AUTHORING_READINESS_VERSION: u64 = 4;
pub(crate) const AUTHORING_SKILL_ID: &str = "builtin/zpet-character-production";

/// Frozen phase order shared with `contracts/authoring-readiness.v4.json`.
pub(super) const AUTHORING_PHASES: [&str; 6] = [
    "skill",
    "runtime-managed-python",
    "runtime-node",
    "authoring-component",
    "image-input",
    "image-provider",
];

/// Environment facts collected once per authorize boundary. Plain values keep
/// `execute_local` deterministic so tests pin statuses without touching the
/// real installation.
#[derive(Clone)]
pub(crate) struct AuthoringProbes {
    pub python_status: &'static str,
    pub python_version: Option<String>,
    pub node_status: &'static str,
    pub node_version: Option<String>,
    pub node_source: Option<&'static str>,
    pub component_status: &'static str,
    pub component_version: Option<String>,
    pub provider_status: &'static str,
    pub provider_credential_present: bool,
}

impl AuthoringProbes {
    /// Real read-only probes: managed Python manifest, private Node runtime
    /// manifest, pinned assembler component manifest and provider credential
    /// presence.
    pub(crate) fn probe() -> Self {
        let (python_status, python_version) = crate::commands::python_runtime::fact();
        let (node_status, node_version, node_source) = crate::commands::ai::authoring_node_fact();
        let component = crate::commands::authoring_component::fact();
        let (provider_status, provider_credential_present) = provider_probe();
        Self {
            python_status,
            python_version,
            node_status,
            node_version,
            node_source,
            component_status: component.status,
            component_version: component.version,
            provider_status,
            provider_credential_present,
        }
    }

    /// Everything the environment owns reports unknown; used for the fallback
    /// context so a wiring gap still yields a contract-shaped result instead
    /// of pretending readiness.
    pub(crate) fn undetermined() -> Self {
        Self {
            python_status: "unknown",
            python_version: None,
            node_status: "unknown",
            node_version: None,
            node_source: None,
            component_status: "unknown",
            component_version: None,
            provider_status: "unknown",
            provider_credential_present: false,
        }
    }
}

/// `credentialPresent` only proves stored configuration exists — it is not an
/// auth, reachability or quota check, and values never leave the store. The
/// presence check is strictly read-only: no directory creation, no permission
/// writes.
fn provider_probe() -> (&'static str, bool) {
    match (
        crate::commands::ai::credentials::ai_credential_ref_present(
            crate::commands::ai::credentials::HATCH_PROVIDER_EMAIL_CREDENTIAL_REF,
        ),
        crate::commands::ai::credentials::ai_credential_ref_present(
            crate::commands::ai::credentials::HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
        ),
    ) {
        (Ok(true), Ok(true)) => ("configured", true),
        (Ok(_), Ok(_)) => ("not-configured", false),
        // An unreadable credential store is unknown, not "no configuration".
        _ => ("unknown", false),
    }
}

#[cfg(test)]
pub(super) fn provider_probe_from_file(path: &std::path::Path) -> (&'static str, bool) {
    use crate::commands::ai::credentials::{
        ai_credential_ref_present_from_file, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF,
        HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
    };
    match (
        ai_credential_ref_present_from_file(path, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF),
        ai_credential_ref_present_from_file(path, HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF),
    ) {
        (Ok(true), Ok(true)) => ("configured", true),
        (Ok(_), Ok(_)) => ("not-configured", false),
        _ => ("unknown", false),
    }
}

pub(super) fn validate_image_provider(value: &Value) -> Result<Value, String> {
    let object = value.as_object().ok_or("invalid-image-provider")?;
    if object.len() != 4
        || object.keys().any(|key| {
            !["providerId", "endpoint", "credentialRef", "model"].contains(&key.as_str())
        })
    {
        return Err("invalid-image-provider".to_owned());
    }
    if value["providerId"] != "grsai"
        || value["model"] != "gpt-image-2.5-sunburst"
        || !matches!(
            value["endpoint"].as_str(),
            Some("https://grsai.dakka.com.cn" | "https://grsaiapi.com")
        )
    {
        return Err("unsupported-image-provider".to_owned());
    }
    let credential = value["credentialRef"]
        .as_str()
        .ok_or("invalid-image-provider")?;
    if !crate::commands::hatch_tasks::generation_plan::valid_credential_ref(credential) {
        return Err("invalid-image-provider".to_owned());
    }
    Ok(value.clone())
}

pub(super) fn check_with_provider(context: &LocalContext, provider: Option<&Value>) -> Value {
    let mut result = check(context);
    if let Some(provider) = provider {
        if validate_image_provider(provider).is_err() {
            return super::fail("invalid-arguments");
        }
        let (status, present) = match crate::commands::ai::credentials::ai_credential_ref_present(
            provider["credentialRef"].as_str().unwrap(),
        ) {
            Ok(true) => ("configured", true),
            Ok(false) => ("not-configured", false),
            Err(_) => ("unknown", false),
        };
        result["phases"][5] =
            json!({"phase":"image-provider","status":status,"credentialPresent":present});
    }
    result
}

/// Assembles readiness v4. It adds the pinned authoring component (slice C);
/// v3 made `runtime-managed-python` ready from its delivered manifest, and v2
/// made `image-input` route-aware (slice D).
pub(super) fn check(context: &LocalContext) -> Value {
    let probes = &context.authoring;
    let skill = match &context.skills_env {
        Some(env) => crate::commands::skills::project_authoring_skill_readiness(
            env,
            context.suite_id.as_deref(),
            context.skills_snapshot.as_deref(),
            AUTHORING_SKILL_ID,
        ),
        None => json!({
            "phase": "skill", "status": "unknown",
            "skillId": AUTHORING_SKILL_ID, "fingerprint": Value::Null,
        }),
    };
    json!({
        "ok": true,
        "code": "ok",
        "readinessVersion": AUTHORING_READINESS_VERSION,
        "phases": [
            skill,
            {
                "phase": "runtime-managed-python",
                "status": probes.python_status,
                "version": probes.python_version.clone(),
            },
            {
                "phase": "runtime-node",
                "status": probes.node_status,
                "version": probes.node_version.clone(),
                "source": probes.node_source,
            },
            {
                "phase": "authoring-component",
                "status": probes.component_status,
                "component": "zpet-v2-assembler",
                "version": probes.component_version.clone(),
            },
            {
                "phase": "image-input",
                "status": if crate::commands::ai::authoring_pi_enabled() {
                    "ready"
                } else {
                    "unsupported"
                },
            },
            {
                "phase": "image-provider",
                "status": probes.provider_status,
                "credentialPresent": probes.provider_credential_present,
            },
        ],
    })
}

/// Strict per-phase validation mirrored by the worker contract and pinned by
/// `contracts/authoring-readiness.v4.json` in the shared fixture tests.
pub(super) fn valid_phase(expected: &str, phase: &Value) -> bool {
    let Some(object) = phase.as_object() else {
        return false;
    };
    if phase["phase"].as_str() != Some(expected) {
        return false;
    }
    let status = || phase["status"].as_str();
    let bounded_version = || {
        phase["version"].is_null()
            || phase["version"]
                .as_str()
                .is_some_and(|version| !version.is_empty() && version.len() <= 32)
    };
    let hex64 = |value: &Value| {
        value.as_str().is_some_and(|hash| {
            hash.len() == 64
                && hash
                    .chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
        })
    };
    match expected {
        "skill" => {
            object.len() == 4
                && phase["skillId"].as_str() == Some(AUTHORING_SKILL_ID)
                && matches!(
                    status(),
                    Some("ready" | "missing" | "not-ready" | "unknown")
                )
                && if status() == Some("ready") {
                    hex64(&phase["fingerprint"])
                } else {
                    phase["fingerprint"].is_null()
                }
        }
        // v3 ships the managed runtime, so `ready` is producible — but only
        // with a version fact. A claimed ready without one stays invalid.
        "runtime-managed-python" => {
            object.len() == 3
                && matches!(
                    status(),
                    Some("ready" | "missing" | "unknown" | "version-mismatch")
                )
                && bounded_version()
                && (status() != Some("ready") || phase["version"].is_string())
        }
        "runtime-node" => {
            object.len() == 4
                && matches!(
                    status(),
                    Some("ready" | "missing" | "unknown" | "version-mismatch")
                )
                && bounded_version()
                && if status() == Some("ready") {
                    matches!(phase["source"].as_str(), Some("bundled" | "explicit"))
                } else {
                    phase["source"].is_null()
                }
        }
        "authoring-component" => {
            let valid_version = bounded_version();
            object.len() == 4
                && phase["component"].as_str() == Some("zpet-v2-assembler")
                && matches!(
                    status(),
                    Some("ready" | "missing" | "unknown" | "invalid" | "version-mismatch")
                )
                && valid_version
                && if matches!(status(), Some("ready" | "version-mismatch")) {
                    phase["version"].is_string()
                } else {
                    phase["version"].is_null()
                }
        }
        // v2 makes the phase route-aware (ZP-2026-0158 D): the Pi transport
        // carries bounded image parts together with application tools on
        // every v6 wire format, so `ready` follows the transport switch.
        "image-input" => object.len() == 2 && matches!(status(), Some("ready" | "unsupported")),
        "image-provider" => {
            object.len() == 3
                && matches!(status(), Some("configured" | "not-configured" | "unknown"))
                && phase["credentialPresent"].is_boolean()
        }
        _ => false,
    }
}

#[cfg(test)]
mod provider_route_tests {
    use super::*;
    #[test]
    fn image_provider_probe_accepts_only_the_reviewed_public_route() {
        let route = json!({"providerId":"grsai","endpoint":"https://grsai.dakka.com.cn","model":"gpt-image-2.5-sunburst","credentialRef":"ai-connection:images"});
        assert_eq!(validate_image_provider(&route).unwrap(), route);
        for (field, value) in [
            ("endpoint", "https://attacker.invalid"),
            ("endpoint", "http://127.0.0.1"),
            ("model", "other-model"),
            ("credentialRef", "hatch-provider:password"),
        ] {
            let mut invalid = route.clone();
            invalid[field] = json!(value);
            assert!(validate_image_provider(&invalid).is_err());
        }
        let mut extra = route;
        extra["apiKey"] = json!("secret");
        assert!(validate_image_provider(&extra).is_err());
    }
}
