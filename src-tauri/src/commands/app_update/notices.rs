//! Presentation acknowledgements never select a release or drive the updater.
use super::{AppUpdateManager, AppUpdateStatus, CheckOrigin};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::PathBuf};
use tauri::{AppHandle, Emitter, Listener, Manager};

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum NoticeEvent {
    Sync,
    Shown { version: String },
    Viewed { version: String },
}

#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
struct NoticeState<'a> {
    version: Option<&'a str>,
    shown: bool,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Acknowledgement {
    Shown,
    Viewed,
}

#[derive(Default)]
pub(super) struct NoticeHistory {
    path: Option<PathBuf>,
    versions: BTreeMap<String, Acknowledgement>,
}

impl NoticeHistory {
    pub(super) fn load(app: &AppHandle) -> Self {
        match crate::profile::app_support::local_data_dir(app) {
            Ok(dir) => Self::from_path(dir.join("app-update-notices.json")),
            Err(_) => Self::default(),
        }
    }

    fn from_path(path: PathBuf) -> Self {
        let versions = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            path: Some(path),
            versions,
        }
    }

    fn record(&mut self, version: &str, acknowledgement: Acknowledgement) {
        let previous = self.versions.get(version);
        if previous == Some(&Acknowledgement::Viewed) || previous == Some(&acknowledgement) {
            return;
        }
        self.versions.insert(version.to_owned(), acknowledgement);
        if let Err(error) = self.save() {
            eprintln!("Failed to persist update notice history: {error}");
        }
    }

    fn save(&self) -> io::Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        let directory = path.parent().expect("notice file has a parent");
        fs::create_dir_all(directory)?;
        let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
        serde_json::to_writer(&mut temporary, &self.versions)?;
        temporary.persist(path)?;
        Ok(())
    }
}

impl AppUpdateManager {
    fn unread_version(&self) -> Option<&str> {
        if self.snapshot.status != AppUpdateStatus::Available {
            return None;
        }
        let version = self.snapshot.available.as_ref()?.version.as_str();
        (self.notices.versions.get(version) != Some(&Acknowledgement::Viewed)).then_some(version)
    }

    fn notice_state(&self) -> NoticeState<'_> {
        let version = self.unread_version().filter(|_| {
            self.check_origin == CheckOrigin::Automatic && self.snapshot.auto_check_enabled
        });
        NoticeState {
            version,
            shown: version.is_some_and(|v| self.notices.versions.contains_key(v)),
        }
    }

    pub(super) fn emit_notice(&self, app: &AppHandle) {
        if self.snapshot.status == AppUpdateStatus::Unsupported {
            return;
        }
        crate::platform::tray::sync_app_update(
            app,
            &self.snapshot.status,
            self.snapshot
                .available
                .as_ref()
                .map(|info| info.version.as_str()),
            self.unread_version().is_some(),
        );
        let _ = app.emit_to("main", "app-update-notice-state", self.notice_state());
    }

    pub(super) fn mark_viewed(&mut self) {
        if let Some(info) = &self.snapshot.available {
            self.notices.record(&info.version, Acknowledgement::Viewed);
        }
    }

    fn apply_notice(&mut self, event: NoticeEvent) -> bool {
        match event {
            NoticeEvent::Sync => {}
            NoticeEvent::Shown { version } if self.notice_state().version == Some(&version) => {
                self.notices.record(&version, Acknowledgement::Shown);
            }
            NoticeEvent::Viewed { version } if self.unread_version() == Some(&version) => {
                self.mark_viewed();
            }
            _ => return false,
        }
        true
    }
}

pub(super) fn listen(app: &AppHandle) {
    let handle = app.clone();
    app.listen("app-update-notice", move |event| {
        let Ok(message) = serde_json::from_str::<NoticeEvent>(event.payload()) else {
            return;
        };
        let app = handle.clone();
        tauri::async_runtime::spawn(async move {
            let manager = app.state::<tauri::async_runtime::Mutex<AppUpdateManager>>();
            let mut state = manager.lock().await;
            if state.apply_notice(message) {
                state.emit_notice(&app);
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::app_update::AppUpdateInfo;

    fn available(path: PathBuf, origin: CheckOrigin, version: &str) -> AppUpdateManager {
        let mut state = AppUpdateManager::default();
        state.snapshot.status = AppUpdateStatus::Available;
        state.snapshot.available = Some(AppUpdateInfo {
            version: version.to_owned(),
            date: None,
            notes: None,
        });
        state.check_origin = origin;
        state.notices = NoticeHistory::from_path(path);
        state
    }

    #[test]
    fn shown_and_viewed_survive_restart_independently_for_each_release() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("notices.json");
        let discover = |version| available(path.clone(), CheckOrigin::Automatic, version);
        let mut state = discover("1.0.1");
        assert!(state.apply_notice(serde_json::from_str(r#"{"kind":"sync"}"#).unwrap()));
        assert_eq!(
            serde_json::to_value(state.notice_state()).unwrap(),
            serde_json::json!({"version":"1.0.1", "shown":false})
        );
        assert!(!path.exists());
        assert!(state
            .apply_notice(serde_json::from_str(r#"{"kind":"shown","version":"1.0.1"}"#).unwrap()));
        let mut restarted = discover("1.0.1");
        assert!(restarted.notice_state().shown);
        assert_eq!(restarted.unread_version(), Some("1.0.1"));
        assert!(restarted
            .apply_notice(serde_json::from_str(r#"{"kind":"viewed","version":"1.0.1"}"#).unwrap()));
        assert!(!restarted.apply_notice(NoticeEvent::Shown {
            version: "1.0.1".into()
        }));
        let viewed = discover("1.0.1");
        assert_eq!(viewed.unread_version(), None);
        assert_eq!(viewed.notice_state().version, None);
        let mut patch = discover("1.0.2");
        assert_eq!(
            patch.notice_state(),
            NoticeState {
                version: Some("1.0.2"),
                shown: false
            }
        );
        patch.mark_viewed();
        assert_eq!(discover("1.0.2").unread_version(), None);
        assert_eq!(discover("1.0.1").unread_version(), None);
    }

    #[test]
    fn only_an_eligible_announcement_can_be_acknowledged() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("notices.json");
        let mut state = available(path.clone(), CheckOrigin::Manual, "1.0.1");
        let shown = || NoticeEvent::Shown {
            version: "1.0.1".into(),
        };
        assert_eq!(state.notice_state().version, None);
        assert!(!state.apply_notice(shown()));
        assert!(!state.apply_notice(NoticeEvent::Viewed {
            version: "1.0.2".into()
        }));
        assert_eq!(state.unread_version(), Some("1.0.1"));
        state.check_origin = CheckOrigin::Automatic;
        state.set_auto_check(false);
        assert_eq!(state.notice_state().version, None);
        assert!(!state.apply_notice(shown()));
        state.set_auto_check(true);
        state.snapshot.status = AppUpdateStatus::Error;
        assert_eq!(state.notice_state().version, None);
        assert!(!state.apply_notice(shown()));
        assert!(!path.exists());
        assert!(serde_json::from_str::<NoticeEvent>(r#"{"kind":"download"}"#).is_err());
    }
}
