use std::time::Duration;

pub(super) const TASK_SNAPSHOT_FORMAT: &str = "z-pet-hatch-task-snapshot";
pub(super) const TASK_SNAPSHOT_VERSION: u8 = 1;
pub(super) const DEFAULT_PROFILE_ID: &str = "single-image-suite";
pub(super) const HATCH_TASK_ROOT_DIRECTORY: &str = "hatch-tasks";
pub(super) const HATCH_TASK_PACKAGE_FILE_NAME: &str = "package.zpet";
pub(super) const HATCH_TASK_PACKAGE_MAX_BYTES: u64 = 100 * 1024 * 1024;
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
pub(super) const HATCH_SINGLE_IMAGE_SLOTS: &[(&str, &str, bool, &str)] = &[
    ("idle", "触发态-打招呼", true, "active"),
    ("working", "工作态-普通", true, "active"),
    ("rest-phone", "休息态-玩手机", true, "active"),
    ("rest-tiptoe", "休息态-踮脚观察", true, "active"),
    ("rest-popsicle", "休息态-吃冰棍", true, "active"),
    ("rest-looking", "触发态-收到提醒", true, "active"),
    ("feedback-head-pat", "触发态-摸头", true, "active"),
    ("feedback-shy", "触发态-害羞", true, "active"),
    ("feedback-phone-call", "触发态-打电话", true, "active"),
    ("expression", "表情-星星眼", true, "active"),
    ("expression-singing", "表情-唱歌", true, "active"),
    ("expression-crying", "表情-大哭", true, "active"),
    ("expression-angry", "表情-生气", true, "active"),
    ("expression-happy", "表情-开心", true, "active"),
    ("expression-sleepy", "表情-困倦打哈欠", true, "active"),
    ("expression-smug", "表情-得意叉腰", true, "active"),
    ("expression-confused", "表情-疑惑歪头", true, "active"),
    (
        "gallery-working-research",
        "工作态-认真查资料",
        false,
        "gallery-candidate",
    ),
];
