//! Native, single-flight application updater state machine.
//!
//! The renderer only observes snapshots and asks this module to perform an
//! operation.  Update manifests are checked one endpoint at a time so that a
//! failed primary request can be retried against the configured mirror without
//! allowing the updater plugin to silently select a different source.

use std::{
    fs,
    future::Future,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::sync::watch;

use super::{policy, update_quiesce};
mod notices;

#[cfg(any(target_os = "macos", target_os = "windows"))]
use tauri_plugin_updater::{Update, UpdaterExt};

const APP_UPDATE_SNAPSHOT_EVENT: &str = "app-update-snapshot";
const SETTINGS_FILE: &str = "app-update-settings.json";
const INSTALLED_FILE: &str = "app-update-installed.json";
const PENDING_INSTALL_FILE: &str = "app-update-pending.json";
const SETTINGS_VERSION: u8 = 1;
const CHECK_DELAY: Duration = Duration::from_secs(30);
const CHECK_INTERVAL: Duration = Duration::from_secs(12 * 60 * 60);
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const LOW_SPEED_WARMUP: Duration = Duration::from_secs(10);
const LOW_SPEED_WINDOW: Duration = Duration::from_secs(20);
const LOW_SPEED_THRESHOLD: u64 = 128 * 1024;
const NEAR_COMPLETION_BYTES: u64 = 1024 * 1024;
/// Fallback only: the shipped source list lives in `plugins.updater.endpoints`
/// of `tauri.conf.json` so the client and the release checklist share one
/// source of truth. These constants keep the manager usable if a config is
/// missing the list entirely.
///
/// Releases are served by the controlled static manifest on qzq.zone, which
/// points its packages at immutable versioned assets in the release bucket
/// (JD Cloud OSS since ZP-2026-0190, a Gitea release before that). The module
/// only requires a package address to be HTTPS, so moving the bytes to another
/// host is a feed change, not a client release. A second endpoint is not
/// shipped until a mirror actually exists.
const DEFAULT_UPDATE_ENDPOINTS: [&str; 1] = ["https://qzq.zone/z-pet-updates/stable/latest.json"];

/// Ordered update sources read from the same keys the updater plugin itself
/// consumes, so a build override (`tauri build --config`) changes both. The
/// download path makes at most one switch to the next endpoint; with a single
/// endpoint there is nothing to switch to.
fn configured_endpoints(app: &AppHandle) -> Vec<String> {
    endpoints_from_updater_config(app.config().plugins.0.get("updater"))
}

/// The package download client is separate from the plugin's manifest client,
/// so it has to honor the same updater TLS policy. The shipped config keeps
/// every dangerous flag off; only a locally overridden acceptance build turns
/// this on, and `shipping_config_does_not_disable_update_tls_validation`
/// guards that.
fn accepts_invalid_update_certs(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("dangerousAcceptInvalidCerts"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
}

fn endpoints_from_updater_config(updater: Option<&serde_json::Value>) -> Vec<String> {
    let configured = updater
        .and_then(|updater| updater.get("endpoints"))
        .and_then(|endpoints| endpoints.as_array())
        .map(|endpoints| {
            endpoints
                .iter()
                .filter_map(|endpoint| endpoint.as_str())
                .map(str::trim)
                .filter(|endpoint| !endpoint.is_empty())
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if configured.is_empty() {
        DEFAULT_UPDATE_ENDPOINTS
            .iter()
            .map(|endpoint| (*endpoint).to_owned())
            .collect()
    } else {
        configured
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum AppUpdateStatus {
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
    Installing,
    UpToDate,
    Error,
    Unsupported,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppUpdateInfo {
    pub(crate) version: String,
    pub(crate) date: Option<String>,
    pub(crate) notes: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppUpdateProgress {
    pub(crate) downloaded_bytes: u64,
    pub(crate) total_bytes: Option<u64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppUpdateError {
    pub(crate) code: String,
    pub(crate) stage: String,
    pub(crate) retryable: bool,
    pub(crate) message: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppUpdateSnapshot {
    pub(crate) status: AppUpdateStatus,
    pub(crate) current_version: String,
    pub(crate) available: Option<AppUpdateInfo>,
    pub(crate) progress: Option<AppUpdateProgress>,
    pub(crate) error: Option<AppUpdateError>,
    pub(crate) last_checked_at: Option<i64>,
    pub(crate) auto_check_enabled: bool,
}

#[derive(Clone, Debug)]
struct UpdateFailure {
    code: &'static str,
    stage: &'static str,
    retryable: bool,
    message: String,
}

impl UpdateFailure {
    fn new(
        code: &'static str,
        stage: &'static str,
        retryable: bool,
        message: impl Into<String>,
    ) -> Self {
        Self {
            code,
            stage,
            retryable,
            message: message.into(),
        }
    }

    fn error(&self) -> AppUpdateError {
        AppUpdateError {
            code: self.code.to_string(),
            stage: self.stage.to_string(),
            retryable: self.retryable,
            message: self.message.clone(),
        }
    }

    fn command_error(&self) -> String {
        policy::CommandError::new(self.code, self.stage, self.retryable, &self.message).as_json()
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSettings {
    version: u8,
    auto_check: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstalledUpdate {
    version: String,
    installed_at: i64,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingInstall {
    previous_version: String,
    version: String,
}

/// The manifest identity the download path needs: what was announced, the
/// signature to verify against, and where the package comes from.
///
/// This is deliberately free of plugin runtime state so the download state
/// machine (and its regression fixtures) can run without a live app handle.
/// The plugin `Update` handle required for installation is retained
/// separately in [`PendingUpdate::installer`].
#[cfg(any(target_os = "macos", target_os = "windows"))]
#[derive(Clone, Debug)]
struct UpdateManifest {
    version: String,
    target: String,
    signature: String,
    download_url: tauri::Url,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
impl UpdateManifest {
    fn of(update: &Update) -> Self {
        Self {
            version: update.version.clone(),
            target: update.target.clone(),
            signature: update.signature.clone(),
            download_url: update.download_url.clone(),
        }
    }

    /// Mirror identity contract: version, target and signature must all match.
    fn matches(&self, other: &UpdateManifest) -> bool {
        mirror_identity_matches(
            (&self.version, &self.target, &self.signature),
            (&other.version, &other.target, &other.signature),
        )
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct PendingUpdate {
    /// Announcement the download path validates mirrors against.
    manifest: UpdateManifest,
    /// Plugin update handle needed to install the package. Only check results
    /// coming from the live updater environment carry one; download-state
    /// fixtures seed a manifest without an installer.
    installer: Option<Update>,
    bytes: Vec<u8>,
    /// Mirror source resolved from the same configured endpoint list at check
    /// time. `None` when the announcement already came from the last source.
    mirror_endpoint: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum CheckOrigin {
    Manual,
    Automatic,
}

type CheckResult = Result<AppUpdateSnapshot, String>;

struct ActiveCheck {
    origin: CheckOrigin,
    completion: watch::Sender<Option<CheckResult>>,
}

pub(crate) struct AppUpdateManager {
    snapshot: AppUpdateSnapshot,
    check_origin: CheckOrigin,
    active_check: Option<ActiveCheck>,
    schedule: watch::Sender<bool>,
    notices: notices::NoticeHistory,
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    pending_update: Option<PendingUpdate>,
}

impl Default for AppUpdateManager {
    fn default() -> Self {
        Self {
            snapshot: AppUpdateSnapshot {
                status: if is_supported_platform() {
                    AppUpdateStatus::Idle
                } else {
                    AppUpdateStatus::Unsupported
                },
                current_version: String::new(),
                available: None,
                progress: None,
                error: None,
                last_checked_at: None,
                auto_check_enabled: true,
            },
            check_origin: CheckOrigin::Manual,
            active_check: None,
            schedule: watch::Sender::new(true),
            notices: notices::NoticeHistory::default(),
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            pending_update: None,
        }
    }
}

impl AppUpdateManager {
    fn set_auto_check(&mut self, enabled: bool) {
        if self.snapshot.auto_check_enabled != enabled {
            self.snapshot.auto_check_enabled = enabled;
            self.schedule.send_replace(enabled);
        }
        if !enabled
            && self
                .active_check
                .as_ref()
                .is_some_and(|check| check.origin == CheckOrigin::Automatic)
        {
            if self.snapshot.status == AppUpdateStatus::Checking {
                self.snapshot.status = AppUpdateStatus::Idle;
            }
            self.cancel_check();
        }
    }

    fn cancel_check(&mut self) {
        if let Some(check) = self.active_check.take() {
            check
                .completion
                .send_replace(Some(Ok(state_snapshot(self))));
        }
    }

    /// The active network request is separate from the last usable offer.
    /// Manual callers join it and receive the same success or error.
    fn begin_check(&mut self, origin: CheckOrigin) -> bool {
        if origin == CheckOrigin::Automatic && !self.snapshot.auto_check_enabled {
            return false;
        }
        if let Some(active) = &mut self.active_check {
            if origin == CheckOrigin::Manual {
                active.origin = CheckOrigin::Manual;
            }
            return false;
        }
        if matches!(
            self.snapshot.status,
            AppUpdateStatus::Unsupported
                | AppUpdateStatus::Ready
                | AppUpdateStatus::Downloading
                | AppUpdateStatus::Installing
        ) {
            return false;
        }
        self.active_check = Some(ActiveCheck {
            origin,
            completion: watch::Sender::new(None),
        });
        if self.snapshot.available.is_none() {
            self.snapshot.status = AppUpdateStatus::Checking;
            self.snapshot.error = None;
        }
        true
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    fn finish_check(
        &mut self,
        response: Result<Option<(AppUpdateInfo, PendingUpdate)>, UpdateFailure>,
    ) -> CheckResult {
        let check = self.active_check.take().expect("active manifest request");
        let existing = self.snapshot.available.as_ref().map(|info| &info.version);
        let result = match response {
            // A repeated announcement must not reclassify a manual discovery
            // as automatic, or reset the retry state of a failed download.
            Ok(Some((info, _)))
                if check.origin == CheckOrigin::Automatic && existing == Some(&info.version) =>
            {
                self.snapshot.last_checked_at = Some(now_unix_seconds());
                if self.snapshot.status == AppUpdateStatus::Available {
                    self.snapshot.error = None;
                }
                Ok(state_snapshot(self))
            }
            Ok(offer) => {
                self.snapshot.last_checked_at = Some(now_unix_seconds());
                self.snapshot.error = None;
                self.check_origin = check.origin;
                if let Some((info, pending)) = offer {
                    self.snapshot.status = AppUpdateStatus::Available;
                    self.snapshot.available = Some(info);
                    self.pending_update = Some(pending);
                } else {
                    self.snapshot.status = AppUpdateStatus::UpToDate;
                    self.snapshot.available = None;
                    self.pending_update = None;
                }
                Ok(state_snapshot(self))
            }
            Err(error) => {
                if self.snapshot.available.is_none() {
                    self.snapshot.status = AppUpdateStatus::Error;
                    self.snapshot.error = Some(error.error());
                } else if check.origin == CheckOrigin::Manual {
                    self.snapshot.error = Some(error.error());
                }
                Err(error.command_error())
            }
        };
        check.completion.send_replace(Some(result.clone()));
        result
    }
}

fn is_supported_platform() -> bool {
    // A release-mode Tauri dev session still serves the development URL.
    cfg!(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64"),
    )) && !cfg!(debug_assertions)
        && !tauri::is_dev()
}

fn now_unix_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or_default()
}

fn emit_snapshot(app: &AppHandle, state: &AppUpdateManager) {
    let _ = app.emit(APP_UPDATE_SNAPSHOT_EVENT, &state.snapshot);
    if state
        .snapshot
        .progress
        .as_ref()
        .is_none_or(|progress| progress.downloaded_bytes == 0)
    {
        state.emit_notice(app);
    }
}

fn state_snapshot(state: &AppUpdateManager) -> AppUpdateSnapshot {
    state.snapshot.clone()
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, UpdateFailure> {
    crate::profile::app_support::local_data_dir(app)
        .map(|directory| directory.join(SETTINGS_FILE))
        .map_err(|error| {
            UpdateFailure::new(
                "settings-path",
                "settings",
                false,
                format!("Unable to resolve app local data directory: {error}"),
            )
        })
}

fn load_auto_check(app: &AppHandle) -> bool {
    let Ok(path) = settings_path(app) else {
        return true;
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|contents| serde_json::from_str::<UpdateSettings>(&contents).ok())
        .filter(|settings| settings.version == SETTINGS_VERSION)
        .map(|settings| settings.auto_check)
        .unwrap_or(true)
}

fn persist_auto_check(app: &AppHandle, enabled: bool) -> Result<(), UpdateFailure> {
    let path = settings_path(app)?;
    let parent = path.parent().ok_or_else(|| {
        UpdateFailure::new(
            "settings-path",
            "settings",
            false,
            "App local data path has no parent directory",
        )
    })?;
    fs::create_dir_all(parent).map_err(|error| {
        UpdateFailure::new(
            "settings-write",
            "settings",
            true,
            format!("Unable to create app local data directory: {error}"),
        )
    })?;
    let temporary = parent.join(format!(".{SETTINGS_FILE}.{}.tmp", std::process::id()));
    let contents = serde_json::to_vec(&UpdateSettings {
        version: SETTINGS_VERSION,
        auto_check: enabled,
    })
    .map_err(|error| UpdateFailure::new("settings-write", "settings", false, error.to_string()))?;
    fs::write(&temporary, contents).map_err(|error| {
        UpdateFailure::new(
            "settings-write",
            "settings",
            true,
            format!("Unable to write update settings: {error}"),
        )
    })?;
    replace_local_file(&temporary, &path).map_err(|error| {
        UpdateFailure::new(
            "settings-write",
            "settings",
            true,
            format!("Unable to commit update settings: {error}"),
        )
    })
}

fn install_state_directory(app: &AppHandle) -> Result<PathBuf, UpdateFailure> {
    crate::profile::app_support::local_data_dir(app).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to resolve app local data directory: {error}"),
        )
    })
}

fn write_install_state(
    directory: &Path,
    file: &str,
    value: &impl Serialize,
) -> Result<(), UpdateFailure> {
    fs::create_dir_all(directory).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to create app local data directory: {error}"),
        )
    })?;
    let path = directory.join(file);
    let temporary = directory.join(format!(".{file}.{}.tmp", std::process::id()));
    let contents = serde_json::to_vec(value).map_err(|error| {
        UpdateFailure::new("installed-state", "install", false, error.to_string())
    })?;
    fs::write(&temporary, contents).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to write update install state: {error}"),
        )
    })?;
    replace_local_file(&temporary, &path).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to commit update install state: {error}"),
        )
    })
}

fn clear_install_intent(directory: &Path) -> Result<(), UpdateFailure> {
    match fs::remove_file(directory.join(PENDING_INSTALL_FILE)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to clear pending update install: {error}"),
        )),
    }
}

/// Windows' updater launches NSIS and calls process::exit inside install().
/// Persist only an intent beforehand: neither process exit nor a successful
/// installer launch proves that a replacement application actually started.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn invoke_installer_with_intent(
    directory: &Path,
    previous_version: &str,
    version: &str,
    install: impl FnOnce() -> Result<(), UpdateFailure>,
) -> Result<(), UpdateFailure> {
    write_install_state(
        directory,
        PENDING_INSTALL_FILE,
        &PendingInstall {
            previous_version: previous_version.to_string(),
            version: version.to_string(),
        },
    )?;
    if let Err(mut error) = install() {
        if let Err(cleanup_error) = clear_install_intent(directory) {
            error
                .message
                .push_str(&format!("; {}", cleanup_error.message));
        }
        return Err(error);
    }
    Ok(())
}

/// Confirm the pending target only from that version's startup. A cancelled
/// Windows installer, failed replacement, or unrelated manual installation
/// must never advance app-update-installed.json. Keep the intent if committing
/// the confirmation fails so the next startup can retry.
fn confirm_installed_version(
    directory: &Path,
    current_version: &str,
    started_at: i64,
) -> Result<bool, UpdateFailure> {
    let contents = match fs::read(directory.join(PENDING_INSTALL_FILE)) {
        Ok(contents) => contents,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => {
            return Err(UpdateFailure::new(
                "installed-state",
                "install",
                true,
                format!("Unable to read pending update install: {error}"),
            ));
        }
    };
    let pending = match serde_json::from_slice::<PendingInstall>(&contents) {
        Ok(pending) => pending,
        Err(error) => {
            clear_install_intent(directory)?;
            return Err(UpdateFailure::new(
                "installed-state",
                "install",
                false,
                format!("Invalid pending update install: {error}"),
            ));
        }
    };
    if pending.version != current_version || pending.previous_version == pending.version {
        clear_install_intent(directory)?;
        return Ok(false);
    }
    write_install_state(
        directory,
        INSTALLED_FILE,
        &InstalledUpdate {
            version: current_version.to_string(),
            installed_at: started_at,
        },
    )?;
    clear_install_intent(directory)?;
    Ok(true)
}

fn replace_local_file(temporary: &Path, path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    if path.exists() {
        fs::remove_file(path)?;
    }
    fs::rename(temporary, path)
}

pub(crate) async fn initialize(app: &AppHandle) {
    // Debug and unsupported instances must not consume an installed release's
    // intent when they happen to share the same application identifier.
    if is_supported_platform() {
        let result = install_state_directory(app).and_then(|directory| {
            confirm_installed_version(
                &directory,
                &app.package_info().version.to_string(),
                now_unix_seconds(),
            )
        });
        if let Err(error) = result {
            crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
                "app-update-installed-confirm",
                "warn",
                "Unable to confirm installed update",
                Some(&error.message),
                None,
            );
            eprintln!("Unable to confirm installed update: {}", error.message);
        }
    }
    let auto_check = load_auto_check(app);
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let schedule = {
        let mut state = state.lock().await;
        state.snapshot.current_version = app.package_info().version.to_string();
        state.set_auto_check(auto_check);
        if is_supported_platform() {
            state.notices = notices::NoticeHistory::load(app);
            notices::listen(app);
        }
        emit_snapshot(app, &state);
        state.schedule.subscribe()
    };
    if is_supported_platform() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            run_scheduler(schedule, CHECK_DELAY, CHECK_INTERVAL, || async {
                let _ = check_internal(&app, CheckOrigin::Automatic).await;
            })
            .await;
        });
    }
}

async fn run_scheduler<F: Future<Output = ()>>(
    mut schedule: watch::Receiver<bool>,
    initial_delay: Duration,
    interval: Duration,
    mut check: impl FnMut() -> F,
) {
    while schedule.wait_for(|enabled| *enabled).await.is_ok() {
        let mut delay = initial_delay;
        loop {
            tokio::select! {
                biased;
                changed = schedule.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    break;
                }
                _ = tokio::time::sleep(delay) => {
                    check().await;
                    delay = interval;
                }
            }
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn check_source(app: &AppHandle, endpoint: &str) -> Result<Option<Update>, UpdateFailure> {
    let url = tauri::Url::parse(endpoint).map_err(|error| {
        UpdateFailure::new("manifest-invalid", "check", false, error.to_string())
    })?;
    let builder = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| UpdateFailure::new("manifest-request", "check", true, error.to_string()))?
        .timeout(Duration::from_secs(30))
        .configure_client(|client| client.connect_timeout(CONNECT_TIMEOUT));
    let updater = builder.build().map_err(|error| {
        UpdateFailure::new("manifest-request", "check", true, error.to_string())
    })?;
    updater
        .check()
        .await
        .map_err(|error| UpdateFailure::new("manifest-request", "check", true, error.to_string()))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn check_source(_app: &AppHandle, _endpoint: &str) -> Result<Option<()>, UpdateFailure> {
    Err(UpdateFailure::new(
        "unsupported",
        "check",
        false,
        "Application updates are only supported on macOS and Windows",
    ))
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn update_info(update: &Update) -> AppUpdateInfo {
    AppUpdateInfo {
        version: update.version.clone(),
        date: update.date.map(|date| date.to_string()),
        notes: update.body.clone(),
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn check_internal(app: &AppHandle, origin: CheckOrigin) -> CheckResult {
    let manager = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let (mut completion, start) = {
        let mut state = manager.lock().await;
        let start = state.begin_check(origin);
        let Some(active) = &state.active_check else {
            return Ok(state_snapshot(&state));
        };
        if start && state.snapshot.status == AppUpdateStatus::Checking {
            emit_snapshot(app, &state);
        }
        (active.completion.subscribe(), start)
    };

    // A download or preference change can supersede this request even as
    // the response arrives. Recheck the same channel under the manager lock
    // before committing, so an old response can never replace a later one.
    tokio::select! {
        _ = completion.changed() => {},
        response = check_endpoints(app), if start => {
            let mut state = manager.lock().await;
            if completion.borrow().is_none() {
                let result = state.finish_check(response);
                emit_snapshot(app, &state);
                return result;
            }
        }
    }
    let result = completion.borrow().clone().expect("check completed");
    result
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn check_endpoints(
    app: &AppHandle,
) -> Result<Option<(AppUpdateInfo, PendingUpdate)>, UpdateFailure> {
    let endpoints = configured_endpoints(app);
    let mut last_error = None;
    for (index, endpoint) in endpoints.iter().enumerate() {
        match check_source(app, endpoint).await {
            Ok(Some(update)) => {
                let info = update_info(&update);
                let pending = PendingUpdate {
                    manifest: UpdateManifest::of(&update),
                    installer: Some(update),
                    bytes: Vec::new(),
                    mirror_endpoint: endpoints.get(index + 1).cloned(),
                };
                return Ok(Some((info, pending)));
            }
            Ok(None) => return Ok(None),
            Err(error) => last_error = Some(error),
        }
    }
    Err(last_error.unwrap_or_else(|| {
        UpdateFailure::new(
            "manifest-not-found",
            "check",
            true,
            "No update manifest was found",
        )
    }))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn check_internal(
    app: &AppHandle,
    _origin: CheckOrigin,
) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &state);
    Ok(snapshot)
}

fn mirror_identity_matches(primary: (&str, &str, &str), mirror: (&str, &str, &str)) -> bool {
    primary == mirror
}

fn observed_rate(downloaded: u64, warmup_downloaded: u64, observed: Duration) -> u64 {
    if observed.is_zero() {
        return 0;
    }
    (downloaded.saturating_sub(warmup_downloaded) as f64 / observed.as_secs_f64()) as u64
}

fn should_switch_for_low_speed(
    total: Option<u64>,
    downloaded: u64,
    warmup_downloaded: u64,
    elapsed: Duration,
) -> bool {
    if elapsed < LOW_SPEED_WARMUP + LOW_SPEED_WINDOW || near_completion(total, downloaded) {
        return false;
    }
    observed_rate(
        downloaded,
        warmup_downloaded,
        elapsed.saturating_sub(LOW_SPEED_WARMUP),
    ) < LOW_SPEED_THRESHOLD
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DownloadVerdict {
    Continue,
    /// The current transfer must be abandoned before the caller retries the mirror.
    SwitchToMirror {
        rate: u64,
    },
}

/// Tracks one package transfer so the low-speed cutoff only ever looks at the
/// post-warmup window.
///
/// A governor only describes the transfer it was created for. Restarting after
/// a failed or low-speed attempt builds a new governor, which is what keeps a
/// restart from inheriting the abandoned attempt's warmup bytes.
#[derive(Debug)]
struct DownloadGovernor {
    started: Instant,
    warmup_downloaded: Option<u64>,
}

impl DownloadGovernor {
    fn new() -> Self {
        Self {
            started: Instant::now(),
            warmup_downloaded: None,
        }
    }

    fn observe(&mut self, downloaded: u64, total: Option<u64>) -> DownloadVerdict {
        self.observe_at(downloaded, total, self.started.elapsed())
    }

    fn observe_at(
        &mut self,
        downloaded: u64,
        total: Option<u64>,
        elapsed: Duration,
    ) -> DownloadVerdict {
        if self.warmup_downloaded.is_none() && elapsed >= LOW_SPEED_WARMUP {
            self.warmup_downloaded = Some(downloaded);
        }
        let Some(warmup_downloaded) = self.warmup_downloaded else {
            return DownloadVerdict::Continue;
        };
        if !should_switch_for_low_speed(total, downloaded, warmup_downloaded, elapsed) {
            return DownloadVerdict::Continue;
        }
        DownloadVerdict::SwitchToMirror {
            rate: observed_rate(
                downloaded,
                warmup_downloaded,
                elapsed.saturating_sub(LOW_SPEED_WARMUP),
            ),
        }
    }
}

fn is_secure_download_url(url: &tauri::Url) -> bool {
    url.scheme() == "https"
}

/// Manager state and snapshot sink bound to one download run.
///
/// Production wires `manager` to the managed Tauri state and `emit` to app
/// events. Tests wire an owned manager and a recorder so [`download_update`]
/// runs the real state machine, including its lock discipline, without a live
/// app handle.
#[cfg(any(target_os = "macos", target_os = "windows"))]
struct UpdateEnv<'a> {
    manager: &'a tauri::async_runtime::Mutex<AppUpdateManager>,
    emit: &'a (dyn Fn(&AppUpdateManager) + Sync),
}

/// One package transfer opened by an [`UpdateEnvironment`].
#[cfg(any(target_os = "macos", target_os = "windows"))]
trait PackageStream: Send {
    fn content_length(&self) -> Option<u64>;
    fn next_chunk(&mut self)
        -> impl Future<Output = Result<Option<Vec<u8>>, UpdateFailure>> + Send;
}

/// Every side effect of the download path except manager state and events:
/// manifest checks, package transfers and the trust decision for a downloaded
/// package. Production talks to live endpoints and the updater key from the
/// effective packaged configuration.
/// tests script sources and verify against fixture keys. The state machine in
/// [`download_update`] is shared by both.
#[cfg(any(target_os = "macos", target_os = "windows"))]
trait UpdateEnvironment: Send {
    type Stream: PackageStream;

    fn check_manifest(
        &mut self,
        endpoint: &str,
    ) -> impl Future<Output = Result<Option<UpdateManifest>, UpdateFailure>> + Send;

    fn open_stream(
        &mut self,
        url: &tauri::Url,
    ) -> impl Future<Output = Result<Self::Stream, UpdateFailure>> + Send;

    fn verify_package(&self, manifest: &UpdateManifest, bytes: &[u8]) -> Result<(), UpdateFailure>;
}

/// Live updater environment backed by the updater plugin and HTTPS transfers.
#[cfg(any(target_os = "macos", target_os = "windows"))]
struct LiveUpdateEnvironment<'a> {
    app: &'a AppHandle,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
impl UpdateEnvironment for LiveUpdateEnvironment<'_> {
    type Stream = HttpPackageStream;

    fn check_manifest(
        &mut self,
        endpoint: &str,
    ) -> impl Future<Output = Result<Option<UpdateManifest>, UpdateFailure>> + Send {
        async move {
            check_source(self.app, endpoint)
                .await
                .map(|found| found.map(|update| UpdateManifest::of(&update)))
        }
    }

    fn open_stream(
        &mut self,
        url: &tauri::Url,
    ) -> impl Future<Output = Result<HttpPackageStream, UpdateFailure>> + Send {
        let accept_invalid_certs = accepts_invalid_update_certs(self.app);
        async move { open_http_stream(url, accept_invalid_certs).await }
    }

    fn verify_package(&self, manifest: &UpdateManifest, bytes: &[u8]) -> Result<(), UpdateFailure> {
        verify_manifest_package(manifest, bytes, self.app)
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct HttpPackageStream {
    response: reqwest::Response,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
impl PackageStream for HttpPackageStream {
    fn content_length(&self) -> Option<u64> {
        self.response.content_length()
    }

    fn next_chunk(
        &mut self,
    ) -> impl Future<Output = Result<Option<Vec<u8>>, UpdateFailure>> + Send {
        async move {
            Ok(self
                .response
                .chunk()
                .await
                .map_err(|error| {
                    UpdateFailure::new("download-request", "download", true, error.to_string())
                })?
                .map(|chunk| chunk.to_vec()))
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn open_http_stream(
    url: &tauri::Url,
    accept_invalid_certs: bool,
) -> Result<HttpPackageStream, UpdateFailure> {
    let client = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .danger_accept_invalid_certs(accept_invalid_certs)
        .build()
        .map_err(|error| {
            UpdateFailure::new("download-request", "download", true, error.to_string())
        })?;
    let response = client.get(url.as_str()).send().await.map_err(|error| {
        UpdateFailure::new("download-request", "download", true, error.to_string())
    })?;
    if !response.status().is_success() {
        let status = response.status();
        return Err(UpdateFailure::new(
            "download-request",
            "download",
            true,
            format!("Update package request failed with HTTP {status}"),
        ));
    }
    Ok(HttpPackageStream { response })
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn download_stream<E: UpdateEnvironment>(
    env: &UpdateEnv<'_>,
    environment: &mut E,
    url: &tauri::Url,
) -> Result<Vec<u8>, UpdateFailure> {
    if !is_secure_download_url(url) {
        return Err(UpdateFailure::new(
            "download-insecure",
            "download",
            false,
            "Update package URL must use HTTPS",
        ));
    }
    let mut response = environment.open_stream(url).await?;
    let total = response.content_length().filter(|bytes| *bytes > 0);
    let mut last_emitted = None::<Instant>;
    let mut governor = DownloadGovernor::new();
    let mut bytes = Vec::new();
    loop {
        let chunk = tokio::time::timeout(Duration::from_secs(30), response.next_chunk())
            .await
            .map_err(|_| {
                UpdateFailure::new(
                    "download-timeout",
                    "download",
                    true,
                    "Update package stalled",
                )
            })??;
        let Some(chunk) = chunk else { break };
        bytes.extend_from_slice(&chunk);
        let downloaded = bytes.len() as u64;
        if let DownloadVerdict::SwitchToMirror { rate } = governor.observe(downloaded, total) {
            // Abandon the current transfer before the caller retries the
            // mirror; dropping the stream recycles the original request.
            drop(response);
            return Err(UpdateFailure::new(
                "download-low-speed",
                "download",
                true,
                format!("Update package throughput is {rate} bytes/s"),
            ));
        }
        {
            // Short lock scope: the guard is released before the next chunk
            // is awaited so manager reads and writes never queue behind a
            // transfer (see the mirror fallback in download_update).
            let mut state = env.manager.lock().await;
            state.snapshot.progress = Some(AppUpdateProgress {
                downloaded_bytes: downloaded,
                total_bytes: total,
            });
            if total == Some(downloaded)
                || last_emitted.is_none_or(|time| time.elapsed() >= PROGRESS_INTERVAL)
            {
                (env.emit)(&state);
                last_emitted = Some(Instant::now());
            }
        }
    }
    Ok(bytes)
}

fn near_completion(total: Option<u64>, downloaded: u64) -> bool {
    total.is_some_and(|total| total.saturating_sub(downloaded) <= NEAR_COMPLETION_BYTES)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct UpdaterTrust {
    pubkey: String,
    require_signed_version: bool,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn updater_trust_from_config(
    updater: Option<&serde_json::Value>,
) -> Result<UpdaterTrust, UpdateFailure> {
    let updater = updater.ok_or_else(|| {
        UpdateFailure::new(
            "signature-invalid",
            "verify",
            false,
            "Updater configuration is missing",
        )
    })?;
    let pubkey = updater
        .get("pubkey")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| {
            UpdateFailure::new(
                "signature-invalid",
                "verify",
                false,
                "Updater public key is missing",
            )
        })?;
    Ok(UpdaterTrust {
        pubkey: pubkey.to_string(),
        require_signed_version: updater
            .get("requireSignedVersion")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false),
    })
}

/// Verifies a downloaded package against the updater public key.
///
/// `pubkey` and `signature` use the same base64-of-minisign-text encoding as
/// `tauri.conf.json` and the `latest.json` manifest. The signed version is read
/// from the signature's trusted comment, which is covered by the signature
/// itself; it is only enforced when `require_signed_version` is set.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn verify_artifact_signature(
    pubkey: &str,
    signature_text_b64: &str,
    bytes: &[u8],
    announced_version: &str,
    require_signed_version: bool,
) -> Result<(), UpdateFailure> {
    let invalid =
        |message: String| UpdateFailure::new("signature-invalid", "verify", false, message);
    let key_text = String::from_utf8(
        base64::engine::general_purpose::STANDARD
            .decode(pubkey)
            .map_err(|error| invalid(error.to_string()))?,
    )
    .map_err(|error| invalid(error.to_string()))?;
    let signature_text = String::from_utf8(
        base64::engine::general_purpose::STANDARD
            .decode(signature_text_b64)
            .map_err(|error| invalid(error.to_string()))?,
    )
    .map_err(|error| invalid(error.to_string()))?;
    let public_key = minisign_verify::PublicKey::decode(&key_text)
        .map_err(|error| invalid(error.to_string()))?;
    let signature = minisign_verify::Signature::decode(&signature_text)
        .map_err(|error| invalid(error.to_string()))?;
    public_key
        .verify(bytes, &signature, true)
        .map_err(|error| invalid(error.to_string()))?;
    if require_signed_version {
        let signed = signature
            .trusted_comment()
            .split('\t')
            .find_map(|field| field.strip_prefix("version:"));
        if signed.is_none_or(|version| {
            version.trim_start_matches('v') != announced_version.trim_start_matches('v')
        }) {
            return Err(UpdateFailure::new(
                "signature-version-mismatch",
                "verify",
                false,
                "Signed update version does not match the manifest",
            ));
        }
    }
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn verify_manifest_package(
    manifest: &UpdateManifest,
    bytes: &[u8],
    app: &AppHandle,
) -> Result<(), UpdateFailure> {
    let trust = updater_trust_from_config(app.config().plugins.0.get("updater"))?;
    verify_artifact_signature(
        &trust.pubkey,
        &manifest.signature,
        bytes,
        &manifest.version,
        trust.require_signed_version,
    )
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn download_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let emit = |state: &AppUpdateManager| emit_snapshot(app, state);
    let env = UpdateEnv {
        manager: state.inner(),
        emit: &emit,
    };
    let mut environment = LiveUpdateEnvironment { app };
    download_update(&env, &mut environment).await
}

/// The download state machine: one primary transfer, at most one switch to a
/// matching mirror, signature verification and the Ready/Error transitions.
#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn download_update<E: UpdateEnvironment>(
    env: &UpdateEnv<'_>,
    environment: &mut E,
) -> Result<AppUpdateSnapshot, String> {
    let (primary, mirror_endpoint) = {
        let mut state = env.manager.lock().await;
        let (manifest, mirror_endpoint) = match state.pending_update.as_ref() {
            Some(pending) => (pending.manifest.clone(), pending.mirror_endpoint.clone()),
            None => {
                return Err(UpdateFailure::new(
                    "no-update",
                    "download",
                    false,
                    "Check for updates first",
                )
                .command_error())
            }
        };
        if matches!(
            state.snapshot.status,
            AppUpdateStatus::Downloading | AppUpdateStatus::Installing
        ) {
            return Err(UpdateFailure::new(
                "busy",
                "download",
                true,
                "An update operation is already running",
            )
            .command_error());
        }
        state.mark_viewed();
        state.snapshot.status = AppUpdateStatus::Downloading;
        state.snapshot.error = None;
        state.snapshot.progress = Some(AppUpdateProgress {
            downloaded_bytes: 0,
            total_bytes: None,
        });
        state.cancel_check();
        (env.emit)(&state);
        (manifest, mirror_endpoint)
    };

    let mut bytes = match download_stream(env, environment, &primary.download_url).await {
        Ok(bytes) => bytes,
        Err(primary_error) if mirror_endpoint.is_some() => {
            let mirror_endpoint = mirror_endpoint.expect("guard checked the mirror endpoint");
            let mirror = match environment.check_manifest(&mirror_endpoint).await {
                Ok(Some(mirror)) => mirror,
                Ok(None) => {
                    return fail_download(
                        env,
                        UpdateFailure::new(
                            "mirror-mismatch",
                            "download",
                            false,
                            "the configured mirror has no matching update",
                        ),
                    )
                    .await
                }
                Err(error) => return fail_download(env, error).await,
            };
            if !mirror.matches(&primary) {
                return fail_download(
                    env,
                    UpdateFailure::new(
                        "mirror-mismatch",
                        "download",
                        false,
                        "the configured mirror version, target, or signature differs from the primary",
                    ),
                )
                .await;
            }
            // Reset the progress in a short lock scope. The guard must be
            // released before the mirror transfer starts: chunk progress and
            // failure handling below both lock the same non-reentrant mutex,
            // so holding it across the await would deadlock the updater and
            // every other manager command (audit finding N1).
            {
                let mut state = env.manager.lock().await;
                state.snapshot.progress = Some(AppUpdateProgress {
                    downloaded_bytes: 0,
                    total_bytes: None,
                });
                (env.emit)(&state);
            }
            let _ = primary_error;
            match download_stream(env, environment, &mirror.download_url).await {
                Ok(bytes) => bytes,
                Err(error) => return fail_download(env, error).await,
            }
        }
        Err(error) => return fail_download(env, error).await,
    };
    if let Err(error) = environment.verify_package(&primary, &bytes) {
        return fail_download(env, error).await;
    }

    let mut state = env.manager.lock().await;
    // Nothing can replace the pending update while a download holds the
    // Downloading status, so the transferred bytes are committed in place.
    if let Some(pending) = state.pending_update.as_mut() {
        pending.bytes = std::mem::take(&mut bytes);
    }
    state.snapshot.status = AppUpdateStatus::Ready;
    state.snapshot.progress = None;
    let snapshot = state_snapshot(&state);
    (env.emit)(&state);
    Ok(snapshot)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn download_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &state);
    Ok(snapshot)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn fail_download(
    env: &UpdateEnv<'_>,
    error: UpdateFailure,
) -> Result<AppUpdateSnapshot, String> {
    let mut state = env.manager.lock().await;
    state.snapshot.status = AppUpdateStatus::Error;
    state.snapshot.error = Some(error.error());
    state.snapshot.progress = None;
    (env.emit)(&state);
    Err(error.command_error())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn install_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let (update, bytes) = {
        let mut state = state.lock().await;
        let Some(pending) = state.pending_update.as_ref() else {
            return Err(UpdateFailure::new(
                "not-ready",
                "install",
                false,
                "Download an update first",
            )
            .command_error());
        };
        let Some(update) = pending.installer.as_ref() else {
            return Err(UpdateFailure::new(
                "not-ready",
                "install",
                false,
                "Update installer handle is unavailable",
            )
            .command_error());
        };
        let update = update.clone();
        let bytes = pending.bytes.clone();
        if !matches!(state.snapshot.status, AppUpdateStatus::Ready) {
            return Err(UpdateFailure::new(
                "not-ready",
                "install",
                false,
                "Update is not ready to install",
            )
            .command_error());
        }
        state.snapshot.status = AppUpdateStatus::Installing;
        state.snapshot.error = None;
        emit_snapshot(app, &state);
        (update, bytes)
    };

    let _guard = match update_quiesce::begin_install(app) {
        Ok(guard) => guard,
        Err(error) => {
            return fail_install(
                app,
                UpdateFailure::new("update-busy", "quiesce", true, error),
            )
            .await
        }
    };
    let directory = match install_state_directory(app) {
        Ok(directory) => directory,
        Err(error) => return fail_install(app, error).await,
    };
    if let Err(error) = invoke_installer_with_intent(
        &directory,
        &app.package_info().version.to_string(),
        &update.version,
        || {
            update.install(&bytes).map_err(|error| {
                UpdateFailure::new("install-failed", "install", true, error.to_string())
            })
        },
    ) {
        return fail_install(app, error).await;
    }
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Installing;
    state.snapshot.available = None;
    state.snapshot.progress = None;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &state);
    // macOS replaces the bundle and returns; Windows exits inside install()
    // and NSIS owns the relaunch. The next package startup confirms success.
    #[cfg(target_os = "macos")]
    app.request_restart();
    Ok(snapshot)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn install_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &state);
    Ok(snapshot)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn fail_install(app: &AppHandle, error: UpdateFailure) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Ready;
    state.snapshot.error = Some(error.error());
    emit_snapshot(app, &state);
    Err(error.command_error())
}

#[tauri::command]
pub(crate) async fn app_update_snapshot(
    window: WebviewWindow,
    state: State<'_, tauri::async_runtime::Mutex<AppUpdateManager>>,
) -> Result<AppUpdateSnapshot, String> {
    policy::require_command_window(&window, "app_update_snapshot")?;
    Ok(state.lock().await.snapshot.clone())
}

#[tauri::command]
pub(crate) async fn app_update_check(
    window: WebviewWindow,
    _state: State<'_, tauri::async_runtime::Mutex<AppUpdateManager>>,
) -> Result<AppUpdateSnapshot, String> {
    policy::require_command_window(&window, "app_update_check")?;
    check_internal(window.app_handle(), CheckOrigin::Manual).await
}

#[tauri::command]
pub(crate) async fn app_update_download(
    window: WebviewWindow,
    _state: State<'_, tauri::async_runtime::Mutex<AppUpdateManager>>,
) -> Result<AppUpdateSnapshot, String> {
    policy::require_command_window(&window, "app_update_download")?;
    download_internal(window.app_handle()).await
}

#[tauri::command]
pub(crate) async fn app_update_install(
    window: WebviewWindow,
    _state: State<'_, tauri::async_runtime::Mutex<AppUpdateManager>>,
) -> Result<AppUpdateSnapshot, String> {
    policy::require_command_window(&window, "app_update_install")?;
    install_internal(window.app_handle()).await
}

#[tauri::command]
pub(crate) async fn app_update_set_auto_check(
    window: WebviewWindow,
    state: State<'_, tauri::async_runtime::Mutex<AppUpdateManager>>,
    enabled: bool,
) -> Result<AppUpdateSnapshot, String> {
    policy::require_command_window(&window, "app_update_set_auto_check")?;
    let mut state = state.lock().await;
    persist_auto_check(window.app_handle(), enabled).map_err(|error| error.command_error())?;
    state.set_auto_check(enabled);
    let snapshot = state_snapshot(&state);
    emit_snapshot(window.app_handle(), &state);
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn installer_intent_precedes_platform_handoff_and_only_target_startup_confirms_it() {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path().join("app-data");
        invoke_installer_with_intent(&directory, "0.2.1", "0.2.2-test.2", || {
            let pending: PendingInstall =
                serde_json::from_slice(&fs::read(directory.join(PENDING_INSTALL_FILE)).unwrap())
                    .unwrap();
            assert_eq!(pending.previous_version, "0.2.1");
            assert_eq!(pending.version, "0.2.2-test.2");
            assert!(
                !directory.join(INSTALLED_FILE).exists(),
                "Windows exits during this call, before returning to the manager"
            );
            Ok(())
        })
        .unwrap();
        assert!(!directory.join(INSTALLED_FILE).exists());
        assert!(confirm_installed_version(&directory, "0.2.2-test.2", 1234).unwrap());
        let installed: serde_json::Value =
            serde_json::from_slice(&fs::read(directory.join(INSTALLED_FILE)).unwrap()).unwrap();
        assert_eq!(installed["version"], "0.2.2-test.2");
        assert_eq!(installed["installedAt"], 1234);
        assert!(!directory.join(PENDING_INSTALL_FILE).exists());
        assert!(!confirm_installed_version(&directory, "0.2.2-test.2", 9999).unwrap());
        let unchanged: serde_json::Value =
            serde_json::from_slice(&fs::read(directory.join(INSTALLED_FILE)).unwrap()).unwrap();
        assert_eq!(
            unchanged, installed,
            "later startups must preserve the receipt"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn synchronous_installer_failure_removes_intent_and_preserves_prior_receipt() {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path();
        fs::write(directory.join(INSTALLED_FILE), b"prior receipt").unwrap();
        let error = invoke_installer_with_intent(directory, "0.2.1", "0.2.2", || {
            Err(UpdateFailure::new(
                "install-failed",
                "install",
                true,
                "installer launch rejected",
            ))
        })
        .unwrap_err();
        assert_eq!(error.code, "install-failed");
        assert!(!directory.join(PENDING_INSTALL_FILE).exists());
        assert_eq!(
            fs::read(directory.join(INSTALLED_FILE)).unwrap(),
            b"prior receipt"
        );
        assert!(!confirm_installed_version(directory, "0.2.2", 1234).unwrap());
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn cancelled_or_unrelated_install_startup_cannot_confirm_a_pending_target() {
        for running_version in ["0.2.1", "0.2.3"] {
            let temporary = tempfile::tempdir().unwrap();
            let directory = temporary.path();
            fs::write(directory.join(INSTALLED_FILE), b"prior receipt").unwrap();
            invoke_installer_with_intent(directory, "0.2.1", "0.2.2", || Ok(())).unwrap();
            assert!(!confirm_installed_version(directory, running_version, 1234).unwrap());
            assert!(!directory.join(PENDING_INSTALL_FILE).exists());
            assert_eq!(
                fs::read(directory.join(INSTALLED_FILE)).unwrap(),
                b"prior receipt"
            );
            assert!(!confirm_installed_version(directory, "0.2.2", 9999).unwrap());
        }
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn install_intent_write_failure_blocks_the_platform_installer() {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path().join("not-a-directory");
        fs::write(&directory, b"keep existing file").unwrap();
        let mut installer_called = false;
        let error = invoke_installer_with_intent(&directory, "0.2.1", "0.2.2", || {
            installer_called = true;
            Ok(())
        })
        .unwrap_err();
        assert_eq!(error.code, "installed-state");
        assert!(!installer_called);
        assert_eq!(fs::read(directory).unwrap(), b"keep existing file");
    }

    #[test]
    fn invalid_pending_state_does_not_create_an_install_receipt() {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path();
        fs::write(directory.join(PENDING_INSTALL_FILE), b"truncated{").unwrap();
        let error = confirm_installed_version(directory, "0.2.2", 1234).unwrap_err();
        assert_eq!(error.code, "installed-state");
        assert!(!directory.join(PENDING_INSTALL_FILE).exists());
        assert!(!directory.join(INSTALLED_FILE).exists());
        write_install_state(
            directory,
            PENDING_INSTALL_FILE,
            &PendingInstall {
                previous_version: "0.2.2".to_owned(),
                version: "0.2.2".to_owned(),
            },
        )
        .unwrap();
        assert!(!confirm_installed_version(directory, "0.2.2", 1234).unwrap());
        assert!(!directory.join(INSTALLED_FILE).exists());
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn confirmation_write_failure_retains_the_intent_for_a_later_startup() {
        let temporary = tempfile::tempdir().unwrap();
        let directory = temporary.path();
        invoke_installer_with_intent(directory, "0.2.1", "0.2.2", || Ok(())).unwrap();
        fs::create_dir(directory.join(INSTALLED_FILE)).unwrap();
        assert!(confirm_installed_version(directory, "0.2.2", 1234).is_err());
        assert!(directory.join(PENDING_INSTALL_FILE).exists());
        fs::remove_dir(directory.join(INSTALLED_FILE)).unwrap();
        assert!(confirm_installed_version(directory, "0.2.2", 9999).unwrap());
        assert!(!directory.join(PENDING_INSTALL_FILE).exists());
    }

    #[test]
    fn initial_state_matches_platform_support() {
        let state = AppUpdateManager::default();
        let expected = if is_supported_platform() {
            AppUpdateStatus::Idle
        } else {
            AppUpdateStatus::Unsupported
        };
        assert_eq!(state.snapshot.status, expected);
    }

    #[tokio::test]
    async fn scheduler_pauses_and_restarts_with_the_short_delay() {
        assert_eq!(CHECK_DELAY, Duration::from_secs(30));
        assert_eq!(CHECK_INTERVAL, Duration::from_secs(12 * 3600));
        let (enabled, changes) = watch::channel(true);
        let (tick, mut ticks) = tokio::sync::mpsc::unbounded_channel();
        let short = Duration::from_millis(10);
        let long = Duration::from_millis(80);
        let started = Instant::now();
        let task = tokio::spawn(run_scheduler(changes, short, long, move || {
            tick.send(Instant::now()).unwrap();
            std::future::ready(())
        }));
        tokio::time::timeout(Duration::from_secs(3), async {
            let first = ticks.recv().await.unwrap();
            assert!(first.duration_since(started) >= short);
            let second = ticks.recv().await.unwrap();
            assert!(second.duration_since(first) >= long);
            enabled.send(false).unwrap();
            assert!(tokio::time::timeout(long * 2, ticks.recv()).await.is_err());
            enabled.send(true).unwrap();
            tokio::time::timeout(long, ticks.recv())
                .await
                .unwrap()
                .unwrap();
            drop(enabled);
            task.await.unwrap();
        })
        .await
        .unwrap();
    }

    #[test]
    fn checks_share_one_request_without_replacing_active_work() {
        let mut manager = AppUpdateManager::default();
        manager.snapshot.status = AppUpdateStatus::Idle;
        assert!(manager.begin_check(CheckOrigin::Automatic));
        manager.set_auto_check(false);
        assert!(manager.active_check.is_none());
        assert_eq!(manager.snapshot.status, AppUpdateStatus::Idle);
        manager.set_auto_check(true);
        assert!(manager.begin_check(CheckOrigin::Automatic));
        assert!(!manager.begin_check(CheckOrigin::Manual));
        assert!(!manager.begin_check(CheckOrigin::Automatic));
        manager.set_auto_check(false);
        assert!(manager.active_check.as_ref().unwrap().origin == CheckOrigin::Manual);
        assert_eq!(manager.snapshot.status, AppUpdateStatus::Checking);
        assert!(manager.snapshot.error.is_none());
        manager.cancel_check();
        manager.set_auto_check(true);
        for status in [
            AppUpdateStatus::Downloading,
            AppUpdateStatus::Ready,
            AppUpdateStatus::Installing,
        ] {
            manager.snapshot.status = status.clone();
            assert!(!manager.begin_check(CheckOrigin::Automatic));
            assert!(!manager.begin_check(CheckOrigin::Manual));
            assert_eq!(manager.snapshot.status, status);
        }
        manager.snapshot.status = AppUpdateStatus::Idle;
        manager.set_auto_check(false);
        assert!(!manager.begin_check(CheckOrigin::Automatic));
        assert!(manager.begin_check(CheckOrigin::Manual));
    }

    #[test]
    fn near_completion_only_suppresses_low_speed_cutoff_for_known_lengths() {
        assert!(near_completion(Some(10 * 1024 * 1024), 9 * 1024 * 1024));
        assert!(!near_completion(Some(10 * 1024 * 1024), 1 * 1024 * 1024));
        assert!(!near_completion(None, 10 * 1024 * 1024));
    }

    #[test]
    fn snapshot_uses_renderer_wire_names() {
        let snapshot = AppUpdateSnapshot {
            status: AppUpdateStatus::UpToDate,
            current_version: "0.1.0".into(),
            available: None,
            progress: Some(AppUpdateProgress {
                downloaded_bytes: 4,
                total_bytes: None,
            }),
            error: None,
            last_checked_at: Some(42),
            auto_check_enabled: true,
        };
        let value = serde_json::to_value(snapshot).unwrap();
        assert_eq!(value["status"], "up-to-date");
        assert_eq!(value["currentVersion"], "0.1.0");
        assert_eq!(value["progress"]["downloadedBytes"], 4);
        assert!(value["progress"]["totalBytes"].is_null());
        assert_eq!(value["lastCheckedAt"], 42);
    }

    #[test]
    fn mirrors_must_match_version_target_and_signature() {
        let primary = ("1.2.3", "darwin-aarch64", "same");
        assert!(mirror_identity_matches(primary, primary));
        assert!(!mirror_identity_matches(
            primary,
            ("1.2.4", "darwin-aarch64", "same")
        ));
        assert!(!mirror_identity_matches(
            primary,
            ("1.2.3", "windows-x86_64", "same")
        ));
        assert!(!mirror_identity_matches(
            primary,
            ("1.2.3", "darwin-aarch64", "other")
        ));
    }

    #[test]
    fn updater_endpoints_come_from_the_shipped_config_with_a_documented_fallback() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let shipped = endpoints_from_updater_config(
            config
                .get("plugins")
                .and_then(|plugins| plugins.get("updater")),
        );
        assert_eq!(
            shipped,
            DEFAULT_UPDATE_ENDPOINTS.map(str::to_owned).to_vec(),
            "tauri.conf.json must stay the single source of truth for update sources"
        );

        let overridden: serde_json::Value = serde_json::from_str(
            r#"{"endpoints":[" https://primary.test/latest.json ", "", 7, "https://mirror.test/latest.json"]}"#,
        )
        .unwrap();
        assert_eq!(
            endpoints_from_updater_config(Some(&overridden)),
            vec![
                "https://primary.test/latest.json".to_owned(),
                "https://mirror.test/latest.json".to_owned(),
            ],
            "a build override must reach the manager, with blanks and non-strings dropped"
        );

        assert_eq!(
            endpoints_from_updater_config(None),
            DEFAULT_UPDATE_ENDPOINTS.map(str::to_owned).to_vec()
        );
        assert_eq!(
            endpoints_from_updater_config(Some(&serde_json::json!({"endpoints": []}))),
            DEFAULT_UPDATE_ENDPOINTS.map(str::to_owned).to_vec()
        );
    }

    #[test]
    fn shipping_config_does_not_disable_update_tls_validation() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let updater = config
            .get("plugins")
            .and_then(|plugins| plugins.get("updater"))
            .expect("updater config present");
        for flag in [
            "dangerousAcceptInvalidCerts",
            "dangerousAcceptInvalidHostnames",
            "dangerousInsecureTransportProtocol",
        ] {
            assert!(
                !updater
                    .get(flag)
                    .and_then(|value| value.as_bool())
                    .unwrap_or(false),
                "{flag} must stay off in the shipping configuration"
            );
        }
    }

    #[test]
    fn low_speed_uses_only_the_post_warmup_window_and_allows_near_completion() {
        let twenty_seconds = Duration::from_secs(20);
        assert_eq!(observed_rate(2_560_000, 0, twenty_seconds), 128_000);
        assert!(should_switch_for_low_speed(
            Some(100 * 1024 * 1024),
            1_000_000,
            900_000,
            LOW_SPEED_WARMUP + LOW_SPEED_WINDOW,
        ));
        assert!(!should_switch_for_low_speed(
            Some(1_000_000),
            900_000,
            0,
            LOW_SPEED_WARMUP + LOW_SPEED_WINDOW,
        ));
        assert!(!should_switch_for_low_speed(
            Some(100 * 1024 * 1024),
            1_000_000,
            900_000,
            LOW_SPEED_WARMUP + LOW_SPEED_WINDOW - Duration::from_secs(1),
        ));
    }

    #[test]
    fn package_downloads_require_https() {
        assert!(is_secure_download_url(
            &tauri::Url::parse("https://updates.example/z-pet.exe").unwrap()
        ));
        assert!(!is_secure_download_url(
            &tauri::Url::parse("http://updates.example/z-pet.exe").unwrap()
        ));
    }

    #[test]
    fn signature_failures_are_non_retryable_and_keep_their_stage() {
        let failure = UpdateFailure::new("signature-invalid", "verify", false, "bad signature");
        let error = failure.error();
        assert_eq!(error.code, "signature-invalid");
        assert_eq!(error.stage, "verify");
        assert!(!error.retryable);
        assert_eq!(error.message, "bad signature");
    }

    #[derive(serde::Deserialize)]
    struct TimelineFixture {
        cases: Vec<TimelineCase>,
    }

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct TimelineCase {
        name: String,
        total_bytes: Option<u64>,
        steps: Vec<TimelineStep>,
        expected: TimelineExpectation,
    }

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct TimelineStep {
        downloaded_bytes: u64,
        elapsed_ms: u64,
    }

    #[derive(serde::Deserialize)]
    struct TimelineExpectation {
        #[serde(rename = "switch")]
        switch_to_mirror: bool,
        rate: Option<u64>,
    }

    #[test]
    fn download_governor_follows_recorded_timelines() {
        let fixture: TimelineFixture = serde_json::from_str(include_str!(
            "../../tests/fixtures/updater/download-timelines.json"
        ))
        .unwrap();
        assert!(!fixture.cases.is_empty());
        for case in fixture.cases {
            let mut governor = DownloadGovernor::new();
            let mut switches: Vec<(usize, u64)> = Vec::new();
            for (index, step) in case.steps.iter().enumerate() {
                if let DownloadVerdict::SwitchToMirror { rate } = governor.observe_at(
                    step.downloaded_bytes,
                    case.total_bytes,
                    Duration::from_millis(step.elapsed_ms),
                ) {
                    switches.push((index, rate));
                }
            }
            let last = case.steps.len() - 1;
            if case.expected.switch_to_mirror {
                assert_eq!(
                    switches.len(),
                    1,
                    "case {} must switch exactly once, got {switches:?}",
                    case.name
                );
                assert_eq!(
                    switches[0].0, last,
                    "case {} switched before the observation window closed",
                    case.name
                );
                assert_eq!(
                    Some(switches[0].1),
                    case.expected.rate,
                    "case {} reported an unexpected rate",
                    case.name
                );
            } else {
                assert!(
                    switches.is_empty(),
                    "case {} switched unexpectedly: {switches:?}",
                    case.name
                );
            }
        }
    }

    #[test]
    fn a_restarted_transfer_cannot_reuse_the_abandoned_attempt() {
        let total = Some(41_943_040u64);
        let mut first = DownloadGovernor::new();
        assert_eq!(
            first.observe_at(10_485_760, total, Duration::from_secs(10)),
            DownloadVerdict::Continue
        );
        assert_eq!(
            first.observe_at(10_588_160, total, Duration::from_secs(30)),
            DownloadVerdict::SwitchToMirror { rate: 5120 }
        );

        let mut restarted = DownloadGovernor::new();
        assert_eq!(
            restarted.observe_at(200_000, total, Duration::from_secs(25)),
            DownloadVerdict::Continue
        );
        assert_eq!(
            restarted.observe_at(210_000, total, Duration::from_secs(30)),
            DownloadVerdict::SwitchToMirror { rate: 500 }
        );
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    mod artifact_signature {
        use super::*;

        const PACKAGE: &[u8] = include_bytes!("../../tests/fixtures/updater/package.bin");
        const TAMPERED: &[u8] = include_bytes!("../../tests/fixtures/updater/package.tampered.bin");
        const PUBKEY: &str = include_str!("../../tests/fixtures/updater/pubkey.b64");
        const SIGNED: &str = include_str!("../../tests/fixtures/updater/package.sig.b64");
        const FOREIGN_KEY: &str =
            include_str!("../../tests/fixtures/updater/package.foreign-key.sig.b64");
        const VERSION_MISMATCH: &str =
            include_str!("../../tests/fixtures/updater/package.version-mismatch.sig.b64");
        const NO_VERSION: &str =
            include_str!("../../tests/fixtures/updater/package.no-version.sig.b64");

        fn failure(result: Result<(), UpdateFailure>) -> UpdateFailure {
            result.expect_err("signature verification should fail")
        }

        #[test]
        fn accepts_a_package_signed_by_the_trusted_key() {
            verify_artifact_signature(PUBKEY, SIGNED, PACKAGE, "0.2.0", true).unwrap();
            verify_artifact_signature(PUBKEY, SIGNED, PACKAGE, "0.2.0", false).unwrap();
        }

        #[test]
        fn rejects_tampered_package_bytes() {
            let error = failure(verify_artifact_signature(
                PUBKEY, SIGNED, TAMPERED, "0.2.0", false,
            ));
            assert_eq!(error.code, "signature-invalid");
            assert!(!error.retryable, "a bad signature must not be retried");
        }

        #[test]
        fn rejects_a_signature_from_another_key() {
            let error = failure(verify_artifact_signature(
                PUBKEY,
                FOREIGN_KEY,
                PACKAGE,
                "0.2.0",
                false,
            ));
            assert_eq!(error.code, "signature-invalid");
            assert!(!error.retryable);
        }

        #[test]
        fn binds_the_signed_version_only_when_required() {
            let error = failure(verify_artifact_signature(
                PUBKEY,
                VERSION_MISMATCH,
                PACKAGE,
                "0.2.0",
                true,
            ));
            assert_eq!(error.code, "signature-version-mismatch");
            assert!(!error.retryable);
            verify_artifact_signature(PUBKEY, VERSION_MISMATCH, PACKAGE, "0.2.0", false).unwrap();

            let error = failure(verify_artifact_signature(
                PUBKEY, NO_VERSION, PACKAGE, "0.2.0", true,
            ));
            assert_eq!(error.code, "signature-version-mismatch");
            verify_artifact_signature(PUBKEY, NO_VERSION, PACKAGE, "0.2.0", false).unwrap();
        }

        #[test]
        fn rejects_malformed_signature_encodings() {
            for signature in ["not base64!", "aGVsbG8=", ""] {
                let error = failure(verify_artifact_signature(
                    PUBKEY, signature, PACKAGE, "0.2.0", false,
                ));
                assert_eq!(error.code, "signature-invalid", "signature {signature:?}");
                assert!(!error.retryable);
            }
        }

        #[test]
        fn packaged_config_points_at_the_shipping_public_key() {
            let config: serde_json::Value =
                serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
            let trust = updater_trust_from_config(
                config
                    .get("plugins")
                    .and_then(|plugins| plugins.get("updater")),
            )
            .unwrap();
            assert!(!trust.pubkey.trim().is_empty());
            let key_text = String::from_utf8(
                base64::engine::general_purpose::STANDARD
                    .decode(&trust.pubkey)
                    .unwrap(),
            )
            .unwrap();
            minisign_verify::PublicKey::decode(&key_text)
                .expect("tauri.conf.json must carry a decodable minisign public key");
            let error = failure(verify_artifact_signature(
                &trust.pubkey,
                SIGNED,
                PACKAGE,
                "0.2.0",
                false,
            ));
            assert_eq!(error.code, "signature-invalid");
        }

        #[test]
        fn packaged_config_override_can_verify_its_matching_signature() {
            let override_config = serde_json::json!({
                "pubkey": PUBKEY,
                "requireSignedVersion": true,
            });
            let trust = updater_trust_from_config(Some(&override_config)).unwrap();

            assert!(trust.require_signed_version);
            verify_artifact_signature(&trust.pubkey, SIGNED, PACKAGE, "0.2.0", true).unwrap();
        }
    }

    /// Regression for the updater mirror fallback holding the manager mutex
    /// across the mirror transfer (N1 in the 2026-10-24 architecture audit).
    ///
    /// These tests drive the real `download_update` state machine over a real
    /// `AppUpdateManager`. Only the network endpoints and the signing trust
    /// are scripted; progress updates, mirror matching, single-source
    /// switching, failure handling and all lock acquisition run through the
    /// production implementation.
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    mod mirror_fallback {
        use super::*;
        use std::collections::VecDeque;
        use std::sync::{Arc, Mutex as StdMutex};

        const PACKAGE: &[u8] = include_bytes!("../../tests/fixtures/updater/package.bin");
        const FIXTURE_PUBKEY: &str = include_str!("../../tests/fixtures/updater/pubkey.b64");
        const FIXTURE_SIGNATURE: &str =
            include_str!("../../tests/fixtures/updater/package.sig.b64");
        const PRIMARY_URL: &str =
            "https://github.example/QZQ/z-pet/releases/download/v0.2.0/z-pet.dmg";
        const MIRROR_URL: &str =
            "https://gitea.example/QZQ/z-pet/releases/download/v0.2.0/z-pet.dmg";
        /// Mirror manifest endpoint the scripted harness hands the download
        /// state machine; production resolves this from the app config.
        const MIRROR_ENDPOINT: &str =
            "https://gitea.example/QZQ/z-pet/releases/latest/download/latest.json";
        const FIRST_CHUNK: usize = 1024;
        /// Every wait has a deadline so a re-introduced lock cycle fails fast
        /// instead of hanging the suite.
        const BOUNDED: Duration = Duration::from_secs(2);
        const OUTCOME_BOUND: Duration = Duration::from_secs(5);

        fn primary_manifest() -> UpdateManifest {
            UpdateManifest {
                version: "0.2.0".into(),
                target: "darwin-aarch64".into(),
                signature: FIXTURE_SIGNATURE.into(),
                download_url: tauri::Url::parse(PRIMARY_URL).unwrap(),
            }
        }

        fn matching_mirror(primary: &UpdateManifest) -> UpdateManifest {
            let mut mirror = primary.clone();
            mirror.download_url = tauri::Url::parse(MIRROR_URL).unwrap();
            mirror
        }

        fn request_failure(message: &str) -> UpdateFailure {
            UpdateFailure::new("download-request", "download", true, message)
        }

        enum StreamStep {
            Bytes(Vec<u8>),
            Fail(UpdateFailure),
            /// Holds the transfer until the test releases it, so observations
            /// can be made while the download is genuinely mid-flight.
            Gate(tokio::sync::oneshot::Receiver<()>),
        }

        struct ScriptedStream {
            total: Option<u64>,
            steps: VecDeque<StreamStep>,
        }

        impl PackageStream for ScriptedStream {
            fn content_length(&self) -> Option<u64> {
                self.total
            }

            fn next_chunk(
                &mut self,
            ) -> impl Future<Output = Result<Option<Vec<u8>>, UpdateFailure>> + Send {
                async move {
                    loop {
                        match self.steps.pop_front() {
                            None => return Ok(None),
                            Some(StreamStep::Bytes(bytes)) => return Ok(Some(bytes)),
                            Some(StreamStep::Fail(error)) => return Err(error),
                            Some(StreamStep::Gate(receiver)) => {
                                receiver.await.map_err(|_| {
                                    request_failure("scripted transfer gate was dropped")
                                })?;
                            }
                        }
                    }
                }
            }
        }

        struct ScriptedEnvironment {
            primary_url: tauri::Url,
            primary_failure: UpdateFailure,
            mirror_check_failure: Option<UpdateFailure>,
            mirror: Option<UpdateManifest>,
            mirror_open_failure: Option<UpdateFailure>,
            mirror_stream: Option<ScriptedStream>,
            checked_endpoints: StdMutex<Vec<String>>,
            opened_urls: StdMutex<Vec<String>>,
        }

        impl ScriptedEnvironment {
            fn primary_fails_to_mirror(mirror: UpdateManifest, stream: ScriptedStream) -> Self {
                Self {
                    primary_url: tauri::Url::parse(PRIMARY_URL).unwrap(),
                    primary_failure: request_failure("primary transfer failed"),
                    mirror_check_failure: None,
                    mirror: Some(mirror),
                    mirror_open_failure: None,
                    mirror_stream: Some(stream),
                    checked_endpoints: StdMutex::default(),
                    opened_urls: StdMutex::default(),
                }
            }

            fn mirror_manifest_fails(error: UpdateFailure) -> Self {
                Self {
                    mirror_check_failure: Some(error),
                    mirror: None,
                    mirror_stream: None,
                    ..Self::primary_fails_to_mirror(
                        matching_mirror(&primary_manifest()),
                        complete_mirror_stream(),
                    )
                }
            }

            fn mirror_open_fails(error: UpdateFailure) -> Self {
                Self {
                    mirror_open_failure: Some(error),
                    mirror_stream: None,
                    ..Self::primary_fails_to_mirror(
                        matching_mirror(&primary_manifest()),
                        complete_mirror_stream(),
                    )
                }
            }

            fn mirror_midstream_fails(first_chunk: Vec<u8>, error: UpdateFailure) -> Self {
                Self::primary_fails_to_mirror(
                    matching_mirror(&primary_manifest()),
                    ScriptedStream {
                        total: Some(PACKAGE.len() as u64),
                        steps: vec![StreamStep::Bytes(first_chunk), StreamStep::Fail(error)].into(),
                    },
                )
            }
        }

        impl UpdateEnvironment for ScriptedEnvironment {
            type Stream = ScriptedStream;

            fn check_manifest(
                &mut self,
                endpoint: &str,
            ) -> impl Future<Output = Result<Option<UpdateManifest>, UpdateFailure>> + Send
            {
                async move {
                    self.checked_endpoints
                        .lock()
                        .unwrap()
                        .push(endpoint.to_string());
                    if let Some(error) = &self.mirror_check_failure {
                        return Err(error.clone());
                    }
                    Ok(self.mirror.clone())
                }
            }

            fn open_stream(
                &mut self,
                url: &tauri::Url,
            ) -> impl Future<Output = Result<ScriptedStream, UpdateFailure>> + Send {
                async move {
                    self.opened_urls.lock().unwrap().push(url.to_string());
                    if *url == self.primary_url {
                        return Err(self.primary_failure.clone());
                    }
                    if let Some(error) = &self.mirror_open_failure {
                        return Err(error.clone());
                    }
                    self.mirror_stream.take().ok_or_else(|| {
                        UpdateFailure::new(
                            "download-request",
                            "download",
                            true,
                            "scripted mirror transfer was already consumed",
                        )
                    })
                }
            }

            fn verify_package(
                &self,
                manifest: &UpdateManifest,
                bytes: &[u8],
            ) -> Result<(), UpdateFailure> {
                // Real minisign verification against the fixture key, so the
                // success path still proves signature handling end to end.
                verify_artifact_signature(
                    FIXTURE_PUBKEY,
                    &manifest.signature,
                    bytes,
                    &manifest.version,
                    false,
                )
            }
        }

        fn complete_mirror_stream() -> ScriptedStream {
            ScriptedStream {
                total: Some(PACKAGE.len() as u64),
                steps: vec![StreamStep::Bytes(PACKAGE.to_vec())].into(),
            }
        }

        fn manager_with_pending(
            primary: &UpdateManifest,
            mirror: Option<&str>,
        ) -> AppUpdateManager {
            let mut manager = AppUpdateManager::default();
            manager.snapshot.status = AppUpdateStatus::Available;
            manager.snapshot.available = Some(AppUpdateInfo {
                version: primary.version.clone(),
                date: None,
                notes: None,
            });
            manager.pending_update = Some(PendingUpdate {
                manifest: primary.clone(),
                installer: None,
                bytes: Vec::new(),
                mirror_endpoint: mirror.map(str::to_owned),
            });
            manager
        }

        #[test]
        fn a_check_preserves_the_downloaded_update_and_install_error() {
            let mut manager = manager_with_pending(&primary_manifest(), None);
            manager.pending_update.as_mut().unwrap().bytes = PACKAGE.to_vec();
            manager.snapshot.status = AppUpdateStatus::Ready;
            manager.snapshot.error = Some(
                UpdateFailure::new("update-busy", "quiesce", true, "Chat is still running").error(),
            );
            let ready = state_snapshot(&manager);

            assert!(!manager.begin_check(CheckOrigin::Manual));
            assert_eq!(state_snapshot(&manager), ready);
            assert_eq!(manager.pending_update.unwrap().bytes, PACKAGE);
        }

        #[test]
        fn refresh_preserves_the_offer_until_the_feed_supplies_a_definitive_result() {
            let primary = primary_manifest();
            let mut state = manager_with_pending(&primary, Some(MIRROR_ENDPOINT));
            let offer = state_snapshot(&state);
            let offline = UpdateFailure::new("manifest-request", "check", true, "offline");
            assert!(state.begin_check(CheckOrigin::Automatic));
            assert_eq!(state.snapshot, offer);
            assert!(state.finish_check(Err(offline.clone())).is_err());
            assert_eq!(state.snapshot, offer);
            assert!(state
                .pending_update
                .as_ref()
                .unwrap()
                .manifest
                .matches(&primary));

            assert!(state.begin_check(CheckOrigin::Automatic));
            assert!(!state.begin_check(CheckOrigin::Manual));
            let joined = state.active_check.as_ref().unwrap().completion.subscribe();
            let result = state.finish_check(Err(offline.clone()));
            assert!(result.is_err());
            assert_eq!(*joined.borrow(), Some(result));
            assert_eq!(state.snapshot.status, AppUpdateStatus::Available);
            assert_eq!(state.snapshot.available, offer.available);
            assert_eq!(state.snapshot.error, Some(offline.error()));
            assert!(state.pending_update.is_some());

            let repeated = manager_with_pending(&primary, None);
            assert!(state.begin_check(CheckOrigin::Automatic));
            state
                .finish_check(Ok(Some((
                    repeated.snapshot.available.unwrap(),
                    repeated.pending_update.unwrap(),
                ))))
                .unwrap();
            assert!(state.check_origin == CheckOrigin::Manual);
            let pending = state.pending_update.as_ref().unwrap();
            assert_eq!(pending.mirror_endpoint.as_deref(), Some(MIRROR_ENDPOINT));

            let mut newer = primary.clone();
            newer.version = "2.0.0".into();
            let replacement = manager_with_pending(&newer, None);
            assert!(state.begin_check(CheckOrigin::Automatic));
            state
                .finish_check(Ok(Some((
                    replacement.snapshot.available.unwrap(),
                    replacement.pending_update.unwrap(),
                ))))
                .unwrap();
            assert_eq!(
                state.snapshot.available.as_ref().unwrap().version,
                newer.version
            );
            assert!(state
                .pending_update
                .as_ref()
                .unwrap()
                .manifest
                .matches(&newer));
            assert!(state.begin_check(CheckOrigin::Automatic));
            state.finish_check(Ok(None)).unwrap();
            assert_eq!(state.snapshot.status, AppUpdateStatus::UpToDate);
            assert!(state.snapshot.available.is_none());
            assert!(state.pending_update.is_none());
        }

        async fn snapshot_with_deadline(
            manager: &tauri::async_runtime::Mutex<AppUpdateManager>,
        ) -> AppUpdateSnapshot {
            let state = tokio::time::timeout(BOUNDED, manager.lock())
                .await
                .expect("manager reads must answer while updater state settles");
            state_snapshot(&state)
        }

        struct Harness {
            manager: Arc<tauri::async_runtime::Mutex<AppUpdateManager>>,
            events: Arc<StdMutex<Vec<AppUpdateSnapshot>>>,
        }

        impl Harness {
            fn new(primary: &UpdateManifest) -> Self {
                Self {
                    manager: Arc::new(tauri::async_runtime::Mutex::new(manager_with_pending(
                        primary,
                        Some(MIRROR_ENDPOINT),
                    ))),
                    events: Arc::new(StdMutex::new(Vec::new())),
                }
            }

            async fn run(
                &self,
                environment: &mut ScriptedEnvironment,
            ) -> Result<AppUpdateSnapshot, String> {
                let events = self.events.clone();
                let sink = move |manager: &AppUpdateManager| {
                    events.lock().unwrap().push(manager.snapshot.clone())
                };
                let outcome = tokio::time::timeout(OUTCOME_BOUND, async {
                    let env = UpdateEnv {
                        manager: self.manager.as_ref(),
                        emit: &sink,
                    };
                    download_update(&env, environment).await
                })
                .await;
                outcome
                    .expect("the download state machine must terminate within the bounded window")
            }

            async fn snapshot(&self) -> AppUpdateSnapshot {
                snapshot_with_deadline(&self.manager).await
            }

            fn emitted(&self) -> Vec<AppUpdateSnapshot> {
                self.events.lock().unwrap().clone()
            }
        }

        #[tokio::test]
        async fn matching_mirror_download_completes_and_keeps_manager_answerable() {
            let primary = primary_manifest();
            let mirror = matching_mirror(&primary);
            let manager = Arc::new(tauri::async_runtime::Mutex::new(manager_with_pending(
                &primary,
                Some(MIRROR_ENDPOINT),
            )));
            let recheck = {
                let mut state = manager.lock().await;
                assert!(state.begin_check(CheckOrigin::Automatic));
                state.active_check.as_ref().unwrap().completion.subscribe()
            };

            let (gate_tx, gate_rx) = tokio::sync::oneshot::channel::<()>();
            let (first_chunk_tx, mut first_chunk_rx) =
                tokio::sync::mpsc::unbounded_channel::<AppUpdateSnapshot>();
            let mut environment = ScriptedEnvironment::primary_fails_to_mirror(
                mirror,
                ScriptedStream {
                    total: Some(PACKAGE.len() as u64),
                    steps: vec![
                        StreamStep::Bytes(PACKAGE[..FIRST_CHUNK].to_vec()),
                        StreamStep::Gate(gate_rx),
                        StreamStep::Bytes(PACKAGE[FIRST_CHUNK..].to_vec()),
                    ]
                    .into(),
                },
            );

            let events: Arc<StdMutex<Vec<AppUpdateSnapshot>>> = Arc::new(StdMutex::new(Vec::new()));
            let recorded = events.clone();
            let sink = move |manager: &AppUpdateManager| {
                let snapshot = &manager.snapshot;
                if snapshot
                    .progress
                    .as_ref()
                    .is_some_and(|progress| progress.downloaded_bytes == FIRST_CHUNK as u64)
                {
                    let _ = first_chunk_tx.send(snapshot.clone());
                }
                recorded.lock().unwrap().push(snapshot.clone());
            };

            let outcome = tokio::time::timeout(OUTCOME_BOUND, async {
                let env = UpdateEnv {
                    manager: manager.as_ref(),
                    emit: &sink,
                };
                let observer_manager = manager.clone();
                let download = download_update(&env, &mut environment);
                let observe_first_chunk = async move {
                    let first_chunk = tokio::time::timeout(BOUNDED, first_chunk_rx.recv())
                        .await
                        .expect(
                            "timed out waiting for the first mirror chunk progress; \
                             the manager lock is likely held across the transfer",
                        )
                        .expect("the progress channel must stay open");
                    assert_eq!(first_chunk.status, AppUpdateStatus::Downloading);
                    // The manager must answer reads while the mirror transfer
                    // is parked between chunks.
                    let snapshot = snapshot_with_deadline(&observer_manager).await;
                    assert_eq!(snapshot.status, AppUpdateStatus::Downloading);
                    assert_eq!(
                        snapshot.progress,
                        Some(AppUpdateProgress {
                            downloaded_bytes: FIRST_CHUNK as u64,
                            total_bytes: Some(PACKAGE.len() as u64),
                        })
                    );
                    gate_tx.send(()).expect("the mirror transfer must be gated");
                };
                let (result, ()) = tokio::join!(download, observe_first_chunk);
                result
            })
            .await
            .expect("the mirrored download must finish within the bounded window");

            let snapshot = outcome.expect("a matching mirror download must succeed");
            assert_eq!(
                recheck.borrow().as_ref().unwrap().as_ref().unwrap().status,
                AppUpdateStatus::Downloading
            );
            assert_eq!(snapshot.status, AppUpdateStatus::Ready);
            assert!(snapshot.progress.is_none());

            let state = tokio::time::timeout(BOUNDED, manager.lock())
                .await
                .expect("the manager must stay answerable after a mirrored download");
            assert_eq!(state.snapshot.status, AppUpdateStatus::Ready);
            let pending = state.pending_update.as_ref().expect("pending update");
            assert_eq!(pending.bytes.as_slice(), &PACKAGE[..]);
            assert_eq!(pending.manifest.version, primary.version);

            let emitted = events.lock().unwrap().clone();
            let progress: Vec<AppUpdateProgress> = emitted
                .iter()
                .filter_map(|snapshot| snapshot.progress.clone())
                .collect();
            assert_eq!(
                progress,
                vec![
                    AppUpdateProgress {
                        downloaded_bytes: 0,
                        total_bytes: None,
                    },
                    AppUpdateProgress {
                        downloaded_bytes: 0,
                        total_bytes: None,
                    },
                    AppUpdateProgress {
                        downloaded_bytes: FIRST_CHUNK as u64,
                        total_bytes: Some(PACKAGE.len() as u64),
                    },
                    AppUpdateProgress {
                        downloaded_bytes: PACKAGE.len() as u64,
                        total_bytes: Some(PACKAGE.len() as u64),
                    },
                ]
            );
            assert_eq!(
                emitted.last().map(|snapshot| snapshot.status.clone()),
                Some(AppUpdateStatus::Ready)
            );

            // One mirror manifest check and exactly two package transfers.
            assert_eq!(
                environment.checked_endpoints.lock().unwrap().as_slice(),
                [MIRROR_ENDPOINT]
            );
            assert_eq!(
                environment.opened_urls.lock().unwrap().as_slice(),
                [PRIMARY_URL, MIRROR_URL]
            );
        }

        #[tokio::test]
        async fn failing_mirror_manifest_is_bounded_retryable_and_then_retries() {
            let primary = primary_manifest();
            let harness = Harness::new(&primary);
            let mut environment = ScriptedEnvironment::mirror_manifest_fails(UpdateFailure::new(
                "manifest-request",
                "check",
                true,
                "mirror manifest unreachable",
            ));

            let error_json = harness
                .run(&mut environment)
                .await
                .expect_err("a failing mirror manifest must fail the download");
            assert!(error_json.contains("manifest-request"));

            let snapshot = harness.snapshot().await;
            assert_eq!(snapshot.status, AppUpdateStatus::Error);
            let error = snapshot.error.expect("error state recorded");
            assert_eq!(error.code, "manifest-request");
            assert!(error.retryable);
            assert!(snapshot.progress.is_none());

            // The same manager accepts a retry, which now succeeds.
            let mut retry = ScriptedEnvironment::primary_fails_to_mirror(
                matching_mirror(&primary),
                complete_mirror_stream(),
            );
            let snapshot = harness.run(&mut retry).await.expect("retry must succeed");
            assert_eq!(snapshot.status, AppUpdateStatus::Ready);
        }

        #[tokio::test]
        async fn failing_mirror_request_is_bounded_retryable_and_then_retries() {
            let primary = primary_manifest();
            let harness = Harness::new(&primary);
            let mut environment =
                ScriptedEnvironment::mirror_open_fails(request_failure("mirror request rejected"));

            let error_json = harness
                .run(&mut environment)
                .await
                .expect_err("a failing mirror request must fail the download");
            assert!(error_json.contains("download-request"));

            let snapshot = harness.snapshot().await;
            assert_eq!(snapshot.status, AppUpdateStatus::Error);
            let error = snapshot.error.expect("error state recorded");
            assert_eq!(error.code, "download-request");
            assert!(error.retryable);
            assert!(snapshot.progress.is_none());

            let mut retry = ScriptedEnvironment::primary_fails_to_mirror(
                matching_mirror(&primary),
                complete_mirror_stream(),
            );
            let snapshot = harness.run(&mut retry).await.expect("retry must succeed");
            assert_eq!(snapshot.status, AppUpdateStatus::Ready);
        }

        #[tokio::test]
        async fn mirror_midstream_failure_is_bounded_retryable_and_then_retries() {
            let primary = primary_manifest();
            let harness = Harness::new(&primary);
            let mut environment = ScriptedEnvironment::mirror_midstream_fails(
                PACKAGE[..FIRST_CHUNK].to_vec(),
                request_failure("mirror connection reset mid transfer"),
            );

            let error_json = harness
                .run(&mut environment)
                .await
                .expect_err("a mid-mirror failure must fail the download");
            assert!(error_json.contains("download-request"));

            let snapshot = harness.snapshot().await;
            assert_eq!(snapshot.status, AppUpdateStatus::Error);
            let error = snapshot.error.expect("error state recorded");
            assert_eq!(error.code, "download-request");
            assert!(error.retryable);
            assert!(snapshot.progress.is_none());
            // The first chunk was reported before the transfer broke.
            assert!(harness.emitted().iter().any(|snapshot| snapshot
                .progress
                .as_ref()
                .is_some_and(|progress| progress.downloaded_bytes == FIRST_CHUNK as u64)));

            let mut retry = ScriptedEnvironment::primary_fails_to_mirror(
                matching_mirror(&primary),
                complete_mirror_stream(),
            );
            let snapshot = harness.run(&mut retry).await.expect("retry must succeed");
            assert_eq!(snapshot.status, AppUpdateStatus::Ready);
        }

        #[tokio::test]
        async fn mismatched_mirror_is_rejected_without_being_downloaded() {
            let primary = primary_manifest();
            let harness = Harness::new(&primary);
            let mut mismatched = matching_mirror(&primary);
            mismatched.version = "0.2.1".into();
            let mut environment =
                ScriptedEnvironment::primary_fails_to_mirror(mismatched, complete_mirror_stream());

            let error_json = harness
                .run(&mut environment)
                .await
                .expect_err("a mismatched mirror must not be installed");
            assert!(error_json.contains("mirror-mismatch"));

            let snapshot = harness.snapshot().await;
            assert_eq!(snapshot.status, AppUpdateStatus::Error);
            let error = snapshot.error.expect("error state recorded");
            assert_eq!(error.code, "mirror-mismatch");
            assert!(!error.retryable);
            // Only the primary transfer was opened; the mirror package was
            // never requested.
            assert_eq!(
                environment.opened_urls.lock().unwrap().as_slice(),
                [PRIMARY_URL]
            );
        }
    }
}
