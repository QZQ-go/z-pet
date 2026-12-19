//! Trial observability for the isolated macOS pet-host experiments (ZP-2026-0215).
//! The WebView ledger counts real WebView attaches and window destroys from
//! process start; the opt-in stdin control lets a sampling harness drive shell
//! presence actions. Both stay dormant unless a trial identifier and explicit
//! environment opt them in.

use std::{
    io::{BufRead, Write},
    sync::{Mutex, OnceLock},
    time::Instant,
};

use serde::Serialize;
use tauri::{Listener, Manager, Runtime};

const LEDGER_PREFIX: &str = "ZPET_WEBVIEW_LEDGER ";
const CONTROL_PREFIX: &str = "ZPET_TRIAL ";
/// Emitted by Tauri from `attach_webview`, after the runtime created the view.
const WEBVIEW_CREATED_EVENT: &str = "tauri://webview-created";
const TRIAL_IDENTIFIER_PREFIX: &str = "com.qzq.zpet.nsh.";
const WEBVIEW_TRIAL_IDENTIFIERS: [&str; 2] =
    ["com.qzq.zpet.idle-breathing-experiment", "com.qzq.zpet.zp0213.webview"];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LedgerSnapshot {
    pub(crate) created: u64,
    pub(crate) destroyed: u64,
    pub(crate) live: u64,
    /// Milliseconds since process start; absent until the first tool window is requested.
    pub(crate) first_tool_window_request_ms: Option<u64>,
    pub(crate) tool_window_requests: u64,
}

#[derive(Debug, Default)]
pub(crate) struct WebViewLedger {
    created: u64,
    destroyed: u64,
    live_labels: Vec<String>,
    first_tool_window_request_ms: Option<u64>,
    tool_window_requests: u64,
}

impl WebViewLedger {
    pub(crate) fn record_created(&mut self) {
        self.created += 1;
    }

    /// Registers a live label; `false` when the label was already live.
    pub(crate) fn track(&mut self, label: &str) -> bool {
        if self.live_labels.iter().any(|live| live == label) {
            return false;
        }
        self.live_labels.push(label.to_owned());
        true
    }

    /// Counts the destroy of a live label; unknown and repeated destroys are ignored.
    pub(crate) fn record_destroyed(&mut self, label: &str) -> bool {
        let Some(index) = self.live_labels.iter().position(|live| live == label) else {
            return false;
        };
        self.live_labels.swap_remove(index);
        self.destroyed += 1;
        true
    }

    /// Returns the snapshot and whether this was the first tool-window request.
    pub(crate) fn tool_window_request(&mut self, at_ms: u64) -> (LedgerSnapshot, bool) {
        self.tool_window_requests += 1;
        let first = self.first_tool_window_request_ms.is_none();
        if first {
            self.first_tool_window_request_ms = Some(at_ms);
        }
        (self.snapshot(), first)
    }

    pub(crate) fn snapshot(&self) -> LedgerSnapshot {
        LedgerSnapshot {
            created: self.created,
            destroyed: self.destroyed,
            live: self.live_labels.len() as u64,
            first_tool_window_request_ms: self.first_tool_window_request_ms,
            tool_window_requests: self.tool_window_requests,
        }
    }
}

struct ProcessLedger {
    started: Instant,
    ledger: Mutex<WebViewLedger>,
}

static LEDGER: OnceLock<ProcessLedger> = OnceLock::new();

fn process_ledger() -> &'static ProcessLedger {
    LEDGER.get_or_init(|| ProcessLedger {
        started: Instant::now(),
        ledger: Mutex::new(WebViewLedger::default()),
    })
}

/// Monotonic milliseconds since the ledger was first touched in this process.
pub(crate) fn since_start_ms() -> u64 {
    process_ledger().started.elapsed().as_millis() as u64
}

fn with_ledger<T>(action: impl FnOnce(&mut WebViewLedger) -> T) -> T {
    let mut ledger = process_ledger()
        .ledger
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    action(&mut ledger)
}

pub(crate) fn webview_ledger_snapshot() -> LedgerSnapshot {
    with_ledger(|ledger| ledger.snapshot())
}

pub(crate) fn is_trial_identifier(identifier: &str) -> bool {
    identifier.starts_with(TRIAL_IDENTIFIER_PREFIX)
        || WEBVIEW_TRIAL_IDENTIFIERS.contains(&identifier)
}

/// `ZPET_WEBVIEW_LEDGER=1` on a trial identifier; the NSH host always qualifies.
pub(crate) fn ledger_enabled(identifier: &str) -> bool {
    is_trial_identifier(identifier)
        && (std::env::var("ZPET_WEBVIEW_LEDGER").as_deref() == Ok("1")
            || identifier.starts_with(TRIAL_IDENTIFIER_PREFIX))
}

/// Must run before the first WebView is attached, i.e. at the top of setup.
pub(crate) fn install<R: Runtime>(app: &tauri::AppHandle<R>) -> bool {
    if !ledger_enabled(&app.config().identifier) {
        return false;
    }
    app.listen(WEBVIEW_CREATED_EVENT, |event| record_created(event.payload()));
    emit(
        LEDGER_PREFIX,
        serde_json::json!({
            "event": "installed",
            "atMs": since_start_ms(),
            "source": "tauri://webview-created + WindowEvent::Destroyed",
        }),
    );
    true
}

fn record_created(payload: &str) {
    let label = serde_json::from_str::<serde_json::Value>(payload)
        .ok()
        .and_then(|value| value["label"].as_str().map(str::to_owned))
        .unwrap_or_default();
    let (snapshot, seq) = with_ledger(|ledger| {
        ledger.record_created();
        if !label.is_empty() {
            ledger.track(&label);
        }
        (ledger.snapshot(), ledger.created)
    });
    emit(
        LEDGER_PREFIX,
        serde_json::json!({
            "event": "created",
            "label": label,
            "seq": seq,
            "atMs": since_start_ms(),
            "live": snapshot.live,
            "created": snapshot.created,
            "destroyed": snapshot.destroyed,
        }),
    );
}

/// Called from the window event handler for every destroyed window.
pub(crate) fn record_destroyed(label: &str) {
    let at_ms = since_start_ms();
    with_ledger(|ledger| {
        if ledger.record_destroyed(label) {
            let snapshot = ledger.snapshot();
            emit(
                LEDGER_PREFIX,
                serde_json::json!({
                    "event": "destroyed",
                    "label": label,
                    "atMs": at_ms,
                    "live": snapshot.live,
                    "created": snapshot.created,
                    "destroyed": snapshot.destroyed,
                }),
            );
        }
    });
}

/// The checkpoint that answers "how many WebViews existed before this request".
pub(crate) fn note_tool_window_request<R: Runtime>(app: &impl Manager<R>) {
    let at_ms = since_start_ms();
    let (snapshot, first) = with_ledger(|ledger| ledger.tool_window_request(at_ms));
    print_checkpoint(
        app,
        if first {
            "first-tool-window-request"
        } else {
            "tool-window-request"
        },
        Some(snapshot),
    );
}

pub(crate) fn print_checkpoint<R: Runtime>(
    app: &impl Manager<R>,
    reason: &str,
    snapshot: Option<LedgerSnapshot>,
) {
    let snapshot = snapshot.unwrap_or_else(|| with_ledger(|ledger| ledger.snapshot()));
    emit(
        LEDGER_PREFIX,
        serde_json::json!({
            "event": "checkpoint",
            "reason": reason,
            "atMs": since_start_ms(),
            "created": snapshot.created,
            "destroyed": snapshot.destroyed,
            "live": snapshot.live,
            "registryLive": app.webview_windows().len(),
            "nativeWebviews": native_webview_count(),
            "firstToolWindowRequestMs": snapshot.first_tool_window_request_ms,
            "toolWindowRequests": snapshot.tool_window_requests,
        }),
    );
}

/// `WKWebView` instances attached to this process's windows and views. Main thread only.
fn native_webview_count() -> Option<usize> {
    #[cfg(target_os = "macos")]
    {
        use objc2::runtime::AnyClass;
        use objc2_app_kit::{NSApplication, NSView};
        use objc2_foundation::{NSClassFromString, NSObjectProtocol, NSString};

        fn count(view: &NSView, class: &AnyClass) -> usize {
            usize::from(view.isKindOfClass(class))
                + view
                    .subviews()
                    .iter()
                    .map(|subview| count(&subview, class))
                    .sum::<usize>()
        }
        let mtm = objc2::MainThreadMarker::new()?;
        let class = NSClassFromString(&NSString::from_str("WKWebView"))?;
        let application = NSApplication::sharedApplication(mtm);
        Some(
            application
                .windows()
                .iter()
                .map(|window| window.contentView().map_or(0, |view| count(&view, class)))
                .sum(),
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub(crate) fn emit(prefix: &str, value: serde_json::Value) {
    let mut stdout = std::io::stdout().lock();
    let _ = writeln!(stdout, "{prefix}{value}");
    let _ = stdout.flush();
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TrialCommand {
    Hide,
    Show,
    OpenConsole,
    OpenChat,
    OpenQuickInput,
    CloseConsole,
    CloseChat,
    CloseQuickInput,
    Ledger,
    ShutdownSurface,
    Quit,
}

const TRIAL_COMMANDS: [(&str, TrialCommand); 11] = [
    ("hide", TrialCommand::Hide),
    ("show", TrialCommand::Show),
    ("open-console", TrialCommand::OpenConsole),
    ("open-chat", TrialCommand::OpenChat),
    ("open-quick-input", TrialCommand::OpenQuickInput),
    ("close-console", TrialCommand::CloseConsole),
    ("close-chat", TrialCommand::CloseChat),
    ("close-quick-input", TrialCommand::CloseQuickInput),
    ("ledger", TrialCommand::Ledger),
    ("shutdown-surface", TrialCommand::ShutdownSurface),
    ("quit", TrialCommand::Quit),
];

pub(crate) fn parse_trial_command(line: &str) -> Option<TrialCommand> {
    let line = line.trim();
    TRIAL_COMMANDS
        .iter()
        .find(|(name, _)| *name == line)
        .map(|(_, command)| *command)
}

impl TrialCommand {
    fn label(self) -> &'static str {
        TRIAL_COMMANDS
            .iter()
            .find(|(_, command)| *command == self)
            .map_or("unknown", |(name, _)| *name)
    }
}

/// `ZPET_TRIAL_HOST_CONTROL=1` on a trial identifier reads one command per stdin line.
pub(crate) fn spawn_trial_host_control<R: Runtime>(app: &tauri::AppHandle<R>) -> bool {
    if std::env::var("ZPET_TRIAL_HOST_CONTROL").as_deref() != Ok("1") {
        return false;
    }
    if !is_trial_identifier(&app.config().identifier) {
        eprintln!("ZPET_TRIAL_HOST_CONTROL=1 requires an isolated trial identifier.");
        return false;
    }
    emit(
        CONTROL_PREFIX,
        serde_json::json!({
            "event": "control-ready",
            "commands": TRIAL_COMMANDS.iter().map(|(name, _)| *name).collect::<Vec<_>>(),
        }),
    );
    let app = app.clone();
    let worker = std::thread::Builder::new()
        .name("trial-host-control".into())
        .spawn(move || {
            for line in std::io::stdin().lock().lines() {
                let line = match line {
                    Ok(line) => line,
                    Err(error) => {
                        eprintln!("Trial host control stdin failed: {error}");
                        break;
                    }
                };
                let command = match parse_trial_command(&line) {
                    Some(command) => command,
                    None => {
                        emit(
                            CONTROL_PREFIX,
                            serde_json::json!({
                                "event": "action", "action": line.trim(), "ok": false,
                                "error": "unknown command",
                            }),
                        );
                        continue;
                    }
                };
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    // `Quit` exits inside `execute`, so the result line is written first.
                    if matches!(command, TrialCommand::Quit) {
                        emit(
                            CONTROL_PREFIX,
                            serde_json::json!({
                                "event": "action", "action": command.label(),
                                "atMs": since_start_ms(), "ok": true,
                            }),
                        );
                    }
                    let result = execute(&handle, command);
                    if !matches!(command, TrialCommand::Quit) {
                        emit(
                            CONTROL_PREFIX,
                            serde_json::json!({
                                "event": "action",
                                "action": command.label(),
                                "atMs": since_start_ms(),
                                "ok": result.is_ok(),
                                "error": result.err(),
                            }),
                        );
                    }
                }) {
                    eprintln!("Trial host control dispatch failed: {error}");
                    break;
                }
            }
        });
    match worker {
        Ok(_) => true,
        Err(error) => {
            eprintln!("Trial host control thread failed: {error}");
            false
        }
    }
}

fn execute<R: Runtime>(app: &tauri::AppHandle<R>, command: TrialCommand) -> Result<(), String> {
    use crate::platform::windowing::{
        PET_CHAT_WINDOW_LABEL, PET_CONSOLE_WINDOW_LABEL, PET_QUICK_INPUT_WINDOW_LABEL,
        ShellPresenceAction, dispatch_shell_presence_action,
    };
    let close = |label: &str| {
        app.get_webview_window(label)
            .ok_or_else(|| format!("{label} is not open"))?
            .close()
            .map_err(|error| error.to_string())
    };
    match command {
        TrialCommand::Hide => dispatch_shell_presence_action(app, ShellPresenceAction::HidePet),
        TrialCommand::Show => dispatch_shell_presence_action(app, ShellPresenceAction::ShowPet),
        TrialCommand::OpenConsole => {
            dispatch_shell_presence_action(app, ShellPresenceAction::OpenConsole)
        }
        TrialCommand::OpenChat => dispatch_shell_presence_action(app, ShellPresenceAction::OpenChat),
        TrialCommand::OpenQuickInput => crate::platform::windowing::open_quick_input_surface(app),
        TrialCommand::CloseConsole => close(PET_CONSOLE_WINDOW_LABEL),
        TrialCommand::CloseChat => close(PET_CHAT_WINDOW_LABEL),
        TrialCommand::CloseQuickInput => close(PET_QUICK_INPUT_WINDOW_LABEL),
        TrialCommand::Ledger => {
            print_checkpoint(app, "request", None);
            Ok(())
        }
        TrialCommand::ShutdownSurface => shutdown_surface(),
        TrialCommand::Quit => dispatch_shell_presence_action(app, ShellPresenceAction::Quit),
    }
}

/// Tears the native pet surface down while the host keeps running, so late
/// callbacks can be replayed against a destroyed surface.
#[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
fn shutdown_surface() -> Result<(), String> {
    crate::platform::nsh_pet_surface::is_initialized()
        .then(|| crate::platform::nsh_pet_surface::shutdown())
        .ok_or_else(|| "The native pet surface is not running.".to_string())
}

#[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
fn shutdown_surface() -> Result<(), String> {
    Err("This build has no native pet surface.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty() -> LedgerSnapshot {
        LedgerSnapshot {
            created: 0,
            destroyed: 0,
            live: 0,
            first_tool_window_request_ms: None,
            tool_window_requests: 0,
        }
    }

    #[test]
    fn ledger_counts_every_attach_and_only_live_destroys() {
        let mut ledger = WebViewLedger::default();
        assert_eq!(ledger.snapshot(), empty());

        ledger.record_created();
        assert!(ledger.track("pet-console"));
        ledger.record_created();
        assert!(ledger.track("pet-chat"));
        assert!(!ledger.track("pet-chat"));
        assert_eq!(ledger.snapshot().live, 2);

        assert!(!ledger.record_destroyed("main"));
        assert!(ledger.record_destroyed("pet-console"));
        assert!(!ledger.record_destroyed("pet-console"));
        assert_eq!(ledger.snapshot().created, 2);
        assert_eq!(ledger.snapshot().destroyed, 1);
        assert_eq!(ledger.snapshot().live, 1);
    }

    #[test]
    fn the_first_tool_window_request_is_a_checkpoint() {
        let mut ledger = WebViewLedger::default();
        let (snapshot, first) = ledger.tool_window_request(1_234);
        assert!(first);
        assert_eq!(snapshot.first_tool_window_request_ms, Some(1_234));
        assert_eq!(snapshot.tool_window_requests, 1);

        ledger.record_created();
        assert!(ledger.track("pet-console"));
        let (snapshot, first) = ledger.tool_window_request(2_000);
        assert!(!first);
        assert_eq!(snapshot.first_tool_window_request_ms, Some(1_234));
        assert_eq!(snapshot.tool_window_requests, 2);
        assert_eq!((snapshot.created, snapshot.live), (1, 1));
    }

    #[test]
    fn only_trial_identifiers_opt_in() {
        assert!(is_trial_identifier("com.qzq.zpet.nsh.agent.53441d718b"));
        assert!(is_trial_identifier("com.qzq.zpet.idle-breathing-experiment"));
        assert!(is_trial_identifier("com.qzq.zpet.zp0213.webview"));
        assert!(!is_trial_identifier("com.qzq.zpet"));
        assert!(!is_trial_identifier("com.qzq.zpet.agent.53441d718b"));
        assert!(ledger_enabled("com.qzq.zpet.nsh.release.0123456789"));
        assert!(!ledger_enabled("com.qzq.zpet"));
    }

    #[test]
    fn every_control_line_maps_to_exactly_one_action() {
        for (name, command) in TRIAL_COMMANDS {
            assert_eq!(parse_trial_command(&format!("  {name}\r\n")), Some(command));
            assert_eq!(command.label(), name);
        }
        assert_eq!(parse_trial_command(""), None);
        assert_eq!(parse_trial_command("focus"), None);
    }
}
