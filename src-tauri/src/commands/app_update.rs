//! Native, single-flight application updater state machine.
//!
//! The renderer only observes snapshots and asks this module to perform an
//! operation.  Update manifests are checked one endpoint at a time so that a
//! failed GitHub request can be retried against the Gitea mirror without
//! allowing the updater plugin to silently select a different source.

use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use super::{policy, update_quiesce};

#[cfg(any(target_os = "macos", target_os = "windows"))]
use tauri_plugin_updater::{Update, UpdaterExt};

const APP_UPDATE_SNAPSHOT_EVENT: &str = "app-update-snapshot";
const SETTINGS_FILE: &str = "app-update-settings.json";
const INSTALLED_FILE: &str = "app-update-installed.json";
const SETTINGS_VERSION: u8 = 1;
const CHECK_DELAY: Duration = Duration::from_secs(30);
const CHECK_INTERVAL: Duration = Duration::from_secs(12 * 60 * 60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const LOW_SPEED_WARMUP: Duration = Duration::from_secs(10);
const LOW_SPEED_WINDOW: Duration = Duration::from_secs(20);
const LOW_SPEED_THRESHOLD: u64 = 128 * 1024;
const NEAR_COMPLETION_BYTES: u64 = 1024 * 1024;
const GITHUB_ENDPOINT: &str = "https://github.com/QZQ/z-pet/releases/latest/download/latest.json";
const GITEA_ENDPOINT: &str =
    "https://qzq.zone/gitea/QZQ/z-pet/releases/latest/download/latest.json";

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

#[derive(Debug)]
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

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct PendingUpdate {
    update: Update,
    bytes: Vec<u8>,
    source: usize,
}

pub(crate) struct AppUpdateManager {
    snapshot: AppUpdateSnapshot,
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
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            pending_update: None,
        }
    }
}

fn is_supported_platform() -> bool {
    cfg!(any(target_os = "macos", target_os = "windows")) && !cfg!(debug_assertions)
}

fn now_unix_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or_default()
}

fn emit_snapshot(app: &AppHandle, snapshot: &AppUpdateSnapshot) {
    let _ = app.emit(APP_UPDATE_SNAPSHOT_EVENT, snapshot.clone());
}

fn state_snapshot(state: &AppUpdateManager) -> AppUpdateSnapshot {
    state.snapshot.clone()
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, UpdateFailure> {
    app.path()
        .app_local_data_dir()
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

fn persist_installed_version(app: &AppHandle, version: &str) -> Result<(), UpdateFailure> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|error| {
            UpdateFailure::new(
                "installed-state",
                "install",
                true,
                format!("Unable to resolve app local data directory: {error}"),
            )
        })?
        .join(INSTALLED_FILE);
    let parent = path.parent().ok_or_else(|| {
        UpdateFailure::new(
            "installed-state",
            "install",
            false,
            "App local data path has no parent directory",
        )
    })?;
    fs::create_dir_all(parent).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to create app local data directory: {error}"),
        )
    })?;
    let temporary = parent.join(format!(".{INSTALLED_FILE}.{}.tmp", std::process::id()));
    let contents = serde_json::to_vec(&InstalledUpdate {
        version: version.to_string(),
        installed_at: now_unix_seconds(),
    })
    .map_err(|error| UpdateFailure::new("installed-state", "install", false, error.to_string()))?;
    fs::write(&temporary, contents).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to write installed update state: {error}"),
        )
    })?;
    replace_local_file(&temporary, &path).map_err(|error| {
        UpdateFailure::new(
            "installed-state",
            "install",
            true,
            format!("Unable to commit installed update state: {error}"),
        )
    })
}

fn replace_local_file(temporary: &Path, path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    if path.exists() {
        fs::remove_file(path)?;
    }
    fs::rename(temporary, path)
}

pub(crate) async fn initialize(app: &AppHandle) {
    let auto_check = load_auto_check(app);
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let snapshot = {
        let mut state = state.lock().await;
        state.snapshot.current_version = app.package_info().version.to_string();
        state.snapshot.auto_check_enabled = auto_check;
        if !is_supported_platform() {
            state.snapshot.status = AppUpdateStatus::Unsupported;
        }
        state_snapshot(&state)
    };
    emit_snapshot(app, &snapshot);
    spawn_scheduler(app.clone());
}

fn spawn_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(CHECK_DELAY).await;
        loop {
            let enabled = {
                let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
                let guard = state.lock().await;
                guard.snapshot.auto_check_enabled
            };
            if enabled {
                let _ = check_internal(&app).await;
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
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
async fn check_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    {
        let mut state = state.lock().await;
        if !is_supported_platform() {
            state.snapshot.status = AppUpdateStatus::Unsupported;
            let snapshot = state_snapshot(&state);
            emit_snapshot(app, &snapshot);
            return Ok(snapshot);
        }
        if matches!(
            state.snapshot.status,
            AppUpdateStatus::Checking | AppUpdateStatus::Downloading | AppUpdateStatus::Installing
        ) {
            return Err(UpdateFailure::new(
                "busy",
                "check",
                true,
                "An update operation is already running",
            )
            .command_error());
        }
        state.snapshot.status = AppUpdateStatus::Checking;
        state.snapshot.error = None;
        state.snapshot.progress = None;
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            state.pending_update = None;
        }
        let snapshot = state_snapshot(&state);
        emit_snapshot(app, &snapshot);
    }

    let endpoints = [GITHUB_ENDPOINT, GITEA_ENDPOINT];
    let mut last_error: Option<UpdateFailure> = None;
    let mut found: Option<(Update, usize)> = None;
    for (index, endpoint) in endpoints.iter().enumerate() {
        match check_source(app, endpoint).await {
            Ok(Some(update)) => {
                found = Some((update, index));
                break;
            }
            Ok(None) => {
                let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
                let mut state = state.lock().await;
                state.snapshot.status = AppUpdateStatus::UpToDate;
                state.snapshot.available = None;
                state.snapshot.last_checked_at = Some(now_unix_seconds());
                state.snapshot.error = None;
                let snapshot = state_snapshot(&state);
                emit_snapshot(app, &snapshot);
                return Ok(snapshot);
            }
            Err(error) => last_error = Some(error),
        }
    }

    let Some((update, source)) = found else {
        let error = last_error.unwrap_or_else(|| {
            UpdateFailure::new(
                "manifest-not-found",
                "check",
                true,
                "No update manifest was found",
            )
        });
        return fail_check(app, error).await;
    };
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Available;
    state.snapshot.available = Some(update_info(&update));
    state.snapshot.progress = None;
    state.snapshot.last_checked_at = Some(now_unix_seconds());
    state.snapshot.error = None;
    // Keep the source index in the snapshot-free manager by retaining the
    // manifest as a zero-byte pending value only after download begins.
    // The next download rechecks this endpoint and validates the mirror.
    state.pending_update = Some(PendingUpdate {
        update,
        bytes: Vec::new(),
        source,
    });
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Ok(snapshot)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn check_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Ok(snapshot)
}

async fn fail_check(app: &AppHandle, error: UpdateFailure) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Error;
    state.snapshot.error = Some(error.error());
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Err(error.command_error())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn mirror_matches(primary: &Update, mirror: &Update) -> bool {
    mirror_identity_matches(
        (&primary.version, &primary.target, &primary.signature),
        (&mirror.version, &mirror.target, &mirror.signature),
    )
}

fn mirror_identity_matches(
    primary: (&str, &str, &str),
    mirror: (&str, &str, &str),
) -> bool {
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

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn download_stream(app: &AppHandle, url: &tauri::Url) -> Result<Vec<u8>, UpdateFailure> {
    if !is_secure_download_url(url) {
        return Err(UpdateFailure::new(
            "download-insecure",
            "download",
            false,
            "Update package URL must use HTTPS",
        ));
    }
    let client = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
        .map_err(|error| {
            UpdateFailure::new("download-request", "download", true, error.to_string())
        })?;
    let mut response = client.get(url.as_str()).send().await.map_err(|error| {
        UpdateFailure::new("download-request", "download", true, error.to_string())
    })?;
    if !response.status().is_success() {
        let status = response.status();
        drop(response);
        return Err(UpdateFailure::new(
            "download-request",
            "download",
            true,
            format!("Update package request failed with HTTP {status}"),
        ));
    }

    let total = response.content_length();
    let mut governor = DownloadGovernor::new();
    let mut bytes = Vec::new();
    loop {
        let chunk = tokio::time::timeout(Duration::from_secs(30), response.chunk())
            .await
            .map_err(|_| {
                UpdateFailure::new(
                    "download-timeout",
                    "download",
                    true,
                    "Update package stalled",
                )
            })?
            .map_err(|error| {
                UpdateFailure::new("download-request", "download", true, error.to_string())
            })?;
        let Some(chunk) = chunk else { break };
        bytes.extend_from_slice(&chunk);
        let downloaded = bytes.len() as u64;
        if let DownloadVerdict::SwitchToMirror { rate } = governor.observe(downloaded, total) {
            drop(response);
            return Err(UpdateFailure::new(
                "download-low-speed",
                "download",
                true,
                format!("Update package throughput is {rate} bytes/s"),
            ));
        }
        let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
        let mut state = state.lock().await;
        state.snapshot.progress = Some(AppUpdateProgress {
            downloaded_bytes: downloaded,
            total_bytes: total,
        });
        let snapshot = state_snapshot(&state);
        emit_snapshot(app, &snapshot);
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
fn embedded_updater_trust() -> Result<UpdaterTrust, UpdateFailure> {
    let config: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json"))
        .map_err(|error| {
            UpdateFailure::new("signature-invalid", "verify", false, error.to_string())
        })?;
    let updater = &config["plugins"]["updater"];
    let pubkey = updater["pubkey"].as_str().ok_or_else(|| {
        UpdateFailure::new(
            "signature-invalid",
            "verify",
            false,
            "Updater public key is missing",
        )
    })?;
    Ok(UpdaterTrust {
        pubkey: pubkey.to_string(),
        require_signed_version: updater["requireSignedVersion"].as_bool().unwrap_or(false),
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
fn verify_bytes(update: &Update, bytes: &[u8]) -> Result<(), UpdateFailure> {
    let trust = embedded_updater_trust()?;
    verify_artifact_signature(
        &trust.pubkey,
        &update.signature,
        bytes,
        &update.version,
        trust.require_signed_version,
    )
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn download_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let (primary, source) = {
        let mut state = state.lock().await;
        let (primary, source) = match state.pending_update.as_ref() {
            Some(pending) => (pending.update.clone(), pending.source),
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
        state.snapshot.status = AppUpdateStatus::Downloading;
        state.snapshot.error = None;
        state.snapshot.progress = Some(AppUpdateProgress {
            downloaded_bytes: 0,
            total_bytes: None,
        });
        let snapshot = state_snapshot(&state);
        emit_snapshot(app, &snapshot);
        (primary, source)
    };

    let mut update = primary.clone();
    let mut bytes = match download_stream(app, &primary.download_url).await {
        Ok(bytes) => bytes,
        Err(primary_error) if source == 0 => {
            let mirror = match check_source(app, GITEA_ENDPOINT).await {
                Ok(Some(update)) => update,
                Ok(None) => {
                    return fail_download(
                        app,
                        UpdateFailure::new(
                            "mirror-mismatch",
                            "download",
                            false,
                            "Gitea mirror has no matching update",
                        ),
                    )
                    .await
                }
                Err(error) => return fail_download(app, error).await,
            };
            if !mirror_matches(&primary, &mirror) {
                return fail_download(
                    app,
                    UpdateFailure::new(
                        "mirror-mismatch",
                        "download",
                        false,
                        "Gitea mirror version, target, or signature differs from GitHub",
                    ),
                )
                .await;
            }
            update = mirror;
            let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
            let mut state = state.lock().await;
            state.snapshot.progress = Some(AppUpdateProgress {
                downloaded_bytes: 0,
                total_bytes: None,
            });
            let snapshot = state_snapshot(&state);
            emit_snapshot(app, &snapshot);
            let _ = primary_error;
            match download_stream(app, &update.download_url).await {
                Ok(bytes) => bytes,
                Err(error) => return fail_download(app, error).await,
            }
        }
        Err(error) => return fail_download(app, error).await,
    };
    if let Err(error) = verify_bytes(&update, &bytes) {
        return fail_download(app, error).await;
    }

    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.pending_update = Some(PendingUpdate {
        update,
        bytes: std::mem::take(&mut bytes),
        source,
    });
    state.snapshot.status = AppUpdateStatus::Ready;
    state.snapshot.progress = None;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Ok(snapshot)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn download_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Ok(snapshot)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn fail_download(app: &AppHandle, error: UpdateFailure) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Error;
    state.snapshot.error = Some(error.error());
    state.snapshot.progress = None;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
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
        let update = pending.update.clone();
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
        let snapshot = state_snapshot(&state);
        emit_snapshot(app, &snapshot);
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
    if let Err(error) = update.install(&bytes) {
        return fail_install(
            app,
            UpdateFailure::new("install-failed", "install", true, error.to_string()),
        )
        .await;
    }
    if let Err(error) = persist_installed_version(app, &update.version) {
        return fail_install(app, error).await;
    }
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Installing;
    state.snapshot.available = None;
    state.snapshot.progress = None;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    app.request_restart();
    Ok(snapshot)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
async fn install_internal(app: &AppHandle) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Unsupported;
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
    Ok(snapshot)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn fail_install(app: &AppHandle, error: UpdateFailure) -> Result<AppUpdateSnapshot, String> {
    let state = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
    let mut state = state.lock().await;
    state.snapshot.status = AppUpdateStatus::Ready;
    state.snapshot.error = Some(error.error());
    let snapshot = state_snapshot(&state);
    emit_snapshot(app, &snapshot);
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
    check_internal(window.app_handle()).await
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
    persist_auto_check(window.app_handle(), enabled).map_err(|error| error.command_error())?;
    let mut state = state.lock().await;
    state.snapshot.auto_check_enabled = enabled;
    let snapshot = state_snapshot(&state);
    emit_snapshot(window.app_handle(), &snapshot);
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(!mirror_identity_matches(primary, ("1.2.4", "darwin-aarch64", "same")));
        assert!(!mirror_identity_matches(primary, ("1.2.3", "windows-x86_64", "same")));
        assert!(!mirror_identity_matches(primary, ("1.2.3", "darwin-aarch64", "other")));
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
                PUBKEY, FOREIGN_KEY, PACKAGE, "0.2.0", false,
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
        fn embedded_config_points_at_the_shipping_public_key() {
            let trust = embedded_updater_trust().unwrap();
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
    }
}
