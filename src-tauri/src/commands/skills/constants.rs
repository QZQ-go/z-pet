//! Shared budgets and identifiers for the assistant skill registry.
//! Values mirror `src/skills/pet-skill-contract.ts`; changes must move both.

pub(crate) const REGISTRY_FORMAT: &str = "z-pet-skills-registry";
pub(crate) const REGISTRY_VERSION: u64 = 1;
pub(crate) const STATE_FORMAT: &str = "z-pet-skills-registry-state";
pub(crate) const STATE_VERSION: u64 = 1;

pub(crate) const SKILLS_DIRECTORY: &str = "skills";
pub(crate) const STATE_FILE: &str = "registry.json";
pub(crate) const IMPORT_DIRECTORY: &str = "imported";
pub(crate) const SKILL_ENTRY_FILE: &str = "SKILL.md";

pub(crate) const NAME_MAX_CHARS: usize = 96;
pub(crate) const DESCRIPTION_MAX_CHARS: usize = 1024;
pub(crate) const UNKNOWN_FIELD_MAX_CHARS: usize = 1024;
pub(crate) const UNKNOWN_FIELD_MAX_COUNT: usize = 32;
pub(crate) const DETAIL_MAX_CHARS: usize = 200;

pub(crate) const MAX_SKILLS_PER_SOURCE: usize = 256;

pub(crate) const ENTRY_READ_CAP_BYTES: u64 = 256 * 1024;
pub(crate) const CHAT_SNAPSHOT_MAX_SKILLS: usize = 16;
pub(crate) const CHAT_BODY_MAX_BYTES: usize = 64 * 1024;
pub(crate) const CHAT_TOTAL_BODY_BYTES: usize = 256 * 1024;
/// Maximum SKILL.md body returned by the read-only assistant `skills_load`
/// app tool. Keep this below the shared app-tool result budget so metadata
/// remains inside the strict result contract.
pub(crate) const APP_TOOL_BODY_MAX_BYTES: usize = 16 * 1024;

/// Known external global ecosystems. Discovery only touches these roots when
/// the app-level external-source policy is on; the default is off.
pub(crate) const GLOBAL_SOURCE_ECOSYSTEMS: &[&str] =
    &["agents", "codex", "zcode", "openclaw", "claude"];

/// Top-level script markers reported as diagnostics. Informational only:
/// scripts never block import and never grant execution by themselves.
pub(crate) const SCRIPT_EXTENSIONS: &[&str] = &[
    "sh", "bash", "zsh", "fish", "py", "pyw", "rb", "pl", "mjs", "cjs", "js", "ts", "ps1", "bat",
    "cmd",
];

pub(crate) const INVOCATION_OFF: &str = "off";
pub(crate) const INVOCATION_EXPLICIT: &str = "explicit";
pub(crate) const INVOCATION_AUTO: &str = "auto";

pub(crate) fn valid_invocation(value: &str) -> bool {
    matches!(
        value,
        INVOCATION_OFF | INVOCATION_EXPLICIT | INVOCATION_AUTO
    )
}
