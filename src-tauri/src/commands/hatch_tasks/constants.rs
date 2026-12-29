use std::time::Duration;

pub(super) const TASK_SNAPSHOT_FORMAT: &str = "z-pet-hatch-task-snapshot";
pub(super) const TASK_SNAPSHOT_VERSION: u8 = 1;
pub(super) const DEFAULT_PROFILE_ID: &str = "neutral-minimal";
pub(super) const ACTION_PLAN_PROFILE_ID: &str = "role-action-plan";
pub(super) const HATCH_TASK_ROOT_DIRECTORY: &str = "hatch-tasks";
pub(super) const HATCH_TASK_PACKAGE_FILE_NAME: &str = "package.zpet";
pub(super) const HATCH_TASK_PACKAGE_MAX_BYTES: u64 =
    crate::commands::suite_package::MAX_SUITE_PACKAGE_FILE_BYTES as u64;
pub(super) const HATCH_TASK_CANCEL_FILE_NAME: &str = "cancel-request.json";
pub(super) const HATCH_TASK_PIPELINE_STATE_FILE_NAME: &str = "pipeline-state.json";
pub(super) const HATCH_TASK_PROGRESS_FILE_NAME: &str = "progress.json";
pub(super) const HATCH_TASK_CANCEL_POLL_INTERVAL: Duration = Duration::from_millis(250);
pub(super) const DEFAULT_HATCH_EXECUTOR_COMMAND: &str = "zpet-hatch";
pub(super) const PACKAGE_PREVIEW_RUN_PATH: &str = "qa/package-preview.webp";
pub(super) const HATCH_REFERENCE_DIRECTORY: &str = "reference";
pub(super) const HATCH_REFERENCE_MAX_BYTES: u64 = 20 * 1024 * 1024;
pub(super) const CLEANUP_TRANSIENT_DIRECTORIES: &[&str] = &["raw", "transparent"];
pub(super) const CLEANUP_TRANSIENT_FILES: &[&str] = &["qa/package-preview.webp"];
pub(super) const HATCH_QA_TRANSIENT_FILES: &[&str] = &[
    "qa/asset-review.json",
    "qa/contact-sheet.png",
    "qa/slot-coverage.json",
    "qa/run-summary.json",
    "qa/package-preview.webp",
];
pub(super) const HATCH_RUN_SUBDIRECTORIES: &[&str] =
    &["prompts", "raw", "transparent", "qa", "final"];
