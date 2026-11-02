use std::sync::Mutex;
use tauri::Emitter;

#[derive(Default)]
struct ActivationStatus {
    ready: bool,
    pending: bool,
}

/// Plugin callbacks can arrive while Tauri is still creating windows or running setup.
/// Keep early requests until RunEvent::Ready, when shell presence is initialized.
#[derive(Default)]
pub(crate) struct ActivationState(Mutex<ActivationStatus>);

impl ActivationState {
    pub(crate) fn request(&self) -> bool {
        let mut status = self.0.lock().unwrap();
        if status.ready {
            true
        } else {
            status.pending = true;
            false
        }
    }

    pub(crate) fn mark_ready(&self) -> bool {
        let mut status = self.0.lock().unwrap();
        status.ready = true;
        std::mem::take(&mut status.pending)
    }
}

pub(crate) fn show_existing_pet<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Err(error) = super::windowing::dispatch_shell_presence_action(
        app,
        super::windowing::ShellPresenceAction::ShowPet,
    ) {
        // Recoverable degradation: the main app keeps running when the pet
        // cannot be re-shown, so this is a warn, not an error.
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "second-instance-activation",
            "warn",
            "Failed to show pet on second instance launch",
            Some(&error.to_string()),
            None,
        );
        eprintln!("Failed to show pet on second instance launch: {error}");
    }
}

/// Second-instance flag that asks the running app to re-read its AI settings
/// files. Matched only against whole argv elements: argv[0] is the program
/// path, but exact comparison makes scanning the whole slice safe without
/// special-casing it.
pub(crate) const AI_SETTINGS_RELOAD_FLAG: &str = "--reload-ai-settings";

/// Broadcast to every webview when AI_SETTINGS_RELOAD_FLAG is seen. It carries
/// no payload: listeners respond by re-reading settings from disk themselves.
pub(crate) const AI_SETTINGS_RELOAD_EVENT: &str = "ai-settings-reload-requested";

pub(crate) fn requests_ai_settings_reload(argv: &[String]) -> bool {
    argv.iter()
        .any(|argument| argument == AI_SETTINGS_RELOAD_FLAG)
}

/// Second-instance flag used by the external install client after it wrote a
/// complete delivery into the app-scoped drop directory (ZP-2026-0153). The
/// flag carries no payload: the persistent drop directory is authoritative.
pub(crate) const INSTALL_WAKE_FLAG: &str = "--install-wake";

pub(crate) fn requests_install_wake(argv: &[String]) -> bool {
    argv.iter().any(|argument| argument == INSTALL_WAKE_FLAG)
}

/// Ask every window to re-read AI settings. Unlike a plain second launch this
/// never wakes the pet: the sender only wants settings refreshed. If the event
/// fires before any window exists it is simply lost; startup has just read the
/// same files from disk, so that loss is known and accepted, with no buffering.
pub(crate) fn request_ai_settings_reload<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Err(error) = app.emit(AI_SETTINGS_RELOAD_EVENT, ()) {
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "ai-settings-reload-broadcast",
            "warn",
            "Failed to broadcast AI settings reload request",
            Some(&error.to_string()),
            None,
        );
        eprintln!("Failed to broadcast AI settings reload request: {error}");
    }
}

#[cfg(target_os = "windows")]
pub(crate) use windows::StartupGuard;

#[cfg(not(target_os = "windows"))]
pub(crate) struct StartupGuard;

#[cfg(not(target_os = "windows"))]
impl StartupGuard {
    pub(crate) fn acquire(_identifier: &str) -> std::io::Result<Self> {
        Ok(Self)
    }
}

#[cfg(target_os = "windows")]
mod windows {
    use std::io;
    use windows_sys::Win32::{
        Foundation::{
            CloseHandle, HANDLE, WAIT_ABANDONED, WAIT_FAILED, WAIT_OBJECT_0, WAIT_TIMEOUT,
        },
        System::Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject},
    };

    /// Serialize Builder::build until the plugin's IPC window exists. In plugin 2.4.5,
    /// finding its mutex before its window would otherwise allow the new process to run.
    /// A raw HANDLE also keeps this guard on its owning thread, as Windows requires.
    pub(crate) struct StartupGuard(HANDLE);

    impl StartupGuard {
        pub(crate) fn acquire(identifier: &str) -> io::Result<Self> {
            Self::acquire_with_timeout(identifier, 30_000)
        }

        fn acquire_with_timeout(identifier: &str, timeout_ms: u32) -> io::Result<Self> {
            let name: Vec<u16> = format!("{identifier}-startup")
                .encode_utf16()
                .chain(Some(0))
                .collect();
            let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }

            let result = unsafe { WaitForSingleObject(handle, timeout_ms) };
            if matches!(result, WAIT_OBJECT_0 | WAIT_ABANDONED) {
                return Ok(Self(handle));
            }

            let error = if result == WAIT_FAILED {
                io::Error::last_os_error()
            } else if result == WAIT_TIMEOUT {
                io::Error::new(
                    io::ErrorKind::TimedOut,
                    "another z-pet process is still starting",
                )
            } else {
                io::Error::other(format!("unexpected startup mutex wait result: {result}"))
            };
            unsafe { CloseHandle(handle) };
            Err(error)
        }
    }

    impl Drop for StartupGuard {
        fn drop(&mut self) {
            unsafe {
                ReleaseMutex(self.0);
                CloseHandle(self.0);
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::{AtomicUsize, Ordering};

        fn unique_identifier() -> String {
            static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
            format!(
                "com.qzq.zpet.startup-test.{}.{}",
                std::process::id(),
                NEXT_ID.fetch_add(1, Ordering::Relaxed)
            )
        }

        #[test]
        fn startup_guard_excludes_other_starters_until_dropped() {
            let identifier = unique_identifier();
            let guard = StartupGuard::acquire(&identifier).unwrap();
            let contender_id = identifier.clone();
            let error = std::thread::spawn(move || {
                StartupGuard::acquire_with_timeout(&contender_id, 0)
                    .err()
                    .unwrap()
            })
            .join()
            .unwrap();
            assert_eq!(error.kind(), io::ErrorKind::TimedOut);

            drop(guard);
            std::thread::spawn(move || {
                let _guard = StartupGuard::acquire_with_timeout(&identifier, 0).unwrap();
            })
            .join()
            .unwrap();
        }

        #[test]
        fn startup_guard_recovers_when_previous_owner_exits() {
            let identifier = unique_identifier();
            let abandoned_id = identifier.clone();
            let abandoned_handle = std::thread::spawn(move || {
                let guard = StartupGuard::acquire(&abandoned_id).unwrap();
                let handle = guard.0 as usize;
                std::mem::forget(guard);
                handle
            })
            .join()
            .unwrap();

            let recovered = StartupGuard::acquire_with_timeout(&identifier, 0);
            unsafe { CloseHandle(abandoned_handle as HANDLE) };
            assert!(
                recovered.is_ok(),
                "failed to recover abandoned startup mutex"
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};

    #[test]
    fn ai_settings_reload_flag_matches_exact_argv_element() {
        let argv = vec![
            "/Applications/z-pet.app/Contents/MacOS/z-pet".to_string(),
            "--reload-ai-settings".to_string(),
        ];
        assert!(requests_ai_settings_reload(&argv));
    }

    #[test]
    fn ai_settings_reload_flag_absent_from_ordinary_launch() {
        let argv = vec![
            "/Applications/z-pet.app/Contents/MacOS/z-pet".to_string(),
            "--check-pi-runtime".to_string(),
        ];
        assert!(!requests_ai_settings_reload(&argv));
        assert!(!requests_ai_settings_reload(&[]));
    }

    #[test]
    fn ai_settings_reload_flag_never_matches_substring_or_near_miss() {
        let argv = vec![
            "/opt/bin/--reload-ai-settings-wrapper/z-pet".to_string(),
            "--reload-ai-settings=now".to_string(),
            "--reload-ai-setting".to_string(),
            "-reload-ai-settings".to_string(),
        ];
        assert!(!requests_ai_settings_reload(&argv));
    }

    #[test]
    fn ai_settings_reload_flag_matches_among_mixed_arguments() {
        let argv = vec![
            "/usr/local/bin/z-pet".to_string(),
            String::new(),
            "--flag=value".to_string(),
            "positional".to_string(),
            "--reload-ai-settings".to_string(),
        ];
        assert!(requests_ai_settings_reload(&argv));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_smoke_shortcut_id_matches_native_handler() {
        let shortcut: tauri_plugin_global_shortcut::Shortcut =
            crate::platform::shortcuts::SYSTEM_PRESENCE_SHORTCUT
                .parse()
                .unwrap();
        // ops/pi/inspect-installed-windows.ps1 posts this ID to the CI process's
        // shortcut HWND to exercise a real shell hide without global keystrokes.
        assert_eq!(shortcut.id(), 0x90022);
    }

    #[test]
    fn install_wake_flag_matches_exact_argv_element() {
        let argv = vec![
            "/Applications/z-pet.app/Contents/MacOS/z-pet".to_string(),
            "--install-wake".to_string(),
        ];
        assert!(requests_install_wake(&argv));
        assert!(!requests_install_wake(&[
            "--install-wake=req-1".to_string()
        ]));
        assert!(!requests_install_wake(&[]));
    }

    #[test]
    fn early_activation_waits_for_ready_and_coalesces_repeated_requests() {
        let state = ActivationState::default();
        assert!(!state.request());
        assert!(!state.request());
        assert!(state.mark_ready());
        assert!(!state.mark_ready());
        assert!(state.request());
    }

    #[test]
    fn ordinary_startup_does_not_force_pet_visible() {
        assert!(!ActivationState::default().mark_ready());
    }

    #[test]
    fn request_racing_with_ready_is_handled_exactly_once() {
        for _ in 0..32 {
            let state = Arc::new(ActivationState::default());
            let barrier = Arc::new(Barrier::new(2));
            let request_state = state.clone();
            let request_barrier = barrier.clone();
            let request = std::thread::spawn(move || {
                request_barrier.wait();
                request_state.request()
            });
            barrier.wait();
            let pending = state.mark_ready();
            let immediate = request.join().unwrap();
            assert_ne!(pending, immediate);
        }
    }
}
