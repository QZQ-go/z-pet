//! Install gate used by the native updater.
//!
//! The guard is intentionally small and synchronous: callers acquire it
//! before invoking the platform installer, and dropping it releases the
//! install reservation. Active AI streams, hatch pipelines and chat handoffs
//! reject the reservation while they still own work in the host.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::AppHandle;

use super::{ai, chat_event_relay, chat_turns, hatch_tasks};

static INSTALL_ACTIVE: AtomicBool = AtomicBool::new(false);

pub(crate) struct InstallGuard;

pub(crate) fn is_install_active() -> bool {
    INSTALL_ACTIVE.load(Ordering::Acquire)
}

pub(crate) fn begin_install(_app: &AppHandle) -> Result<InstallGuard, String> {
    if INSTALL_ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("update-busy: another install is already preparing".to_string());
    }
    if ai::has_active_streams()
        || chat_turns::has_active_turns()
        || hatch_tasks::has_active_pipeline()
        || chat_event_relay::has_active_handoffs()
    {
        INSTALL_ACTIVE.store(false, Ordering::Release);
        return Err(
            "update-busy: active AI stream, hatch pipeline, or chat handoff is still running"
                .to_string(),
        );
    }
    Ok(InstallGuard)
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALL_ACTIVE.store(false, Ordering::Release);
    }
}
