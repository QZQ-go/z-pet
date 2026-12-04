use serde_json::{json, Value};
use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
    thread,
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

const SESSION: &str = "webview";
const TURN: &str = "turn-1";
const FIRST: &str = "first fragment";
const FULL: &str = "first fragment second fragment";
const UNSAVED: &str = "unsaved final fragment";
const COUNTER_CALL: &str = "spike-counter-call";

struct Host {
    worker: Child,
    stdin: ChildStdin,
    timeline: Vec<Value>,
    pi_session: Option<Value>,
    scenario: &'static str,
    body: String,
    pauses: usize,
    destroyed: bool,
    stopped: bool,
}

impl Host {
    fn record(&mut self, frame: Value) {
        self.timeline.push(frame);
    }

    fn send(&mut self, action: &str) -> Result<(), String> {
        let command = json!({
            "type": action, "scenario": self.scenario, "sessionId": SESSION, "turnId": TURN,
        });
        writeln!(self.stdin, "{command}")
            .and_then(|()| self.stdin.flush())
            .map_err(|error| error.to_string())
    }

    fn receive(&mut self, event: &Value) -> Result<(), String> {
        let mut receipt_event = event.clone();
        if let Some(fields) = receipt_event.as_object_mut() {
            // The WebView receipt needs event order and identity. The history probe covers entries.
            fields.remove("messages");
            fields.remove("entries");
        }
        self.record(receipt_event);
        require(event["pid"] == self.worker.id(), "worker PID changed")?;
        match event["type"].as_str() {
            Some("ready") => {}
            Some("error") => return Err(event.to_string()),
            _ => {
                require(
                    event["sessionId"] == SESSION && event["turnId"] == TURN,
                    "worker turn changed",
                )?;
            }
        }
        match event["type"].as_str() {
            Some("turn-started") => {
                require(
                    event["piSessionId"].as_str().is_some(),
                    "missing Pi session ID",
                )?;
                self.pi_session = Some(event["piSessionId"].clone());
            }
            Some("text-delta") => self
                .body
                .push_str(event["delta"].as_str().ok_or("missing text delta")?),
            Some("stream-paused") => self.pauses += 1,
            Some("turn-finished") => {
                require(
                    event["status"] == "stopped"
                        && event["idle"] == true
                        && event["modelCalls"] == 1
                        && event["final"]["stopReason"] == "aborted",
                    "worker failed to stop the original model call",
                )?;
                self.stopped = true;
            }
            _ => {}
        }
        Ok(())
    }

    fn wait_for_crash(&mut self, event: &Value) -> Result<(), String> {
        match event["type"].as_str() {
            Some("tool-approval-requested") => {
                require(event["toolCallId"] == COUNTER_CALL, "unexpected approval")?;
                self.record(json!({"type": "host-approved", "toolCallId": COUNTER_CALL}));
                self.send("approve")?;
            }
            Some("stream-paused") => {
                require(
                    event["call"] == 2
                        && self.body == UNSAVED
                        && self.timeline.iter().any(|frame| {
                            frame["type"] == "tool-execution-ended"
                                && frame["toolCallId"] == COUNTER_CALL
                                && frame["isError"] == false
                        }),
                    "missing the post-tool crash checkpoint",
                )?;
                self.record(json!({"type": "crash-checkpoint", "body": self.body}));
                // The supervisor kills this process group while the provider is still paused.
                println!("{}", self.receipt());
            }
            _ => {}
        }
        Ok(())
    }

    fn receipt(&self) -> Value {
        json!({
            "probe": "pi-session-spike-webview",
            "hostPid": std::process::id(),
            "pid": self.worker.id(),
            "sessionId": SESSION,
            "piSessionId": self.pi_session,
            "scenario": self.scenario,
            "turnId": TURN,
            "timeline": self.timeline,
        })
    }
}

fn require(test: bool, error: &'static str) -> Result<(), String> {
    if test {
        Ok(())
    } else {
        Err(error.into())
    }
}

fn open_window(app: &AppHandle, view: &str) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(
        app,
        view,
        WebviewUrl::App(format!("index.html?view={view}").into()),
    )
    .title(format!("Z-Pet Pi session probe — {view}"))
    .incognito(true)
    .focused(false)
    .build()
}

fn fail(app: &AppHandle, error: &str) {
    let state = app.state::<Mutex<Host>>();
    eprintln!(
        "Pi WebView probe failed: {error}\n{}",
        state.lock().unwrap().receipt()
    );
    app.exit(1);
}

#[tauri::command]
fn quick_submit(window: WebviewWindow, state: State<'_, Mutex<Host>>) -> Result<(), String> {
    require(window.label() == "quick", "expected quick input WebView")?;
    let mut host = state.lock().unwrap();
    host.record(json!({"type": "quick-submit", "label": "quick"}));
    host.send("start")
}

#[tauri::command]
fn attach_turn(window: WebviewWindow, state: State<'_, Mutex<Host>>) -> Result<Value, String> {
    require(window.label() == "control", "expected new control WebView")?;
    let mut host = state.lock().unwrap();
    require(
        host.destroyed && host.pauses == 1 && host.body == FIRST,
        "missing first pause after destroy",
    )?;
    let snapshot =
        json!({"pid": host.worker.id(), "sessionId": SESSION, "turnId": TURN, "body": host.body});
    host.record(json!({"type": "control-attached", "label": "control", "snapshot": snapshot}));
    Ok(snapshot)
}

#[tauri::command]
fn resume_turn(
    window: WebviewWindow,
    state: State<'_, Mutex<Host>>,
    body: String,
) -> Result<(), String> {
    require(
        window.label() == "control" && body == FIRST,
        "control failed to render snapshot",
    )?;
    let mut host = state.lock().unwrap();
    host.record(json!({"type": "control-rendered-snapshot", "body": body}));
    host.send("resume")
}

#[tauri::command]
fn stop_turn(
    window: WebviewWindow,
    state: State<'_, Mutex<Host>>,
    session_id: String,
    turn_id: String,
    body: String,
) -> Result<(), String> {
    require(
        window.label() == "control" && session_id == SESSION && turn_id == TURN,
        "invalid stop identity",
    )?;
    let mut host = state.lock().unwrap();
    require(
        host.pauses == 2 && body == FULL && body == host.body,
        "control failed to render live update",
    )?;
    host.record(json!({"type": "control-stop", "label": "control", "sessionId": session_id, "turnId": turn_id, "body": body}));
    host.send("abort")
}

#[tauri::command]
fn confirm_stopped(
    window: WebviewWindow,
    state: State<'_, Mutex<Host>>,
    body: String,
) -> Result<(), String> {
    let mut host = state.lock().unwrap();
    require(
        window.label() == "control" && host.stopped && body == FULL,
        "control failed to observe stop result",
    )?;
    host.record(json!({"type": "control-observed-stopped", "body": body}));
    println!("{}", host.receipt());
    drop(host);
    window.app_handle().exit(0);
    Ok(())
}

#[tauri::command]
fn probe_error(app: AppHandle, error: String) {
    fail(&app, &error);
}

fn forward_event(app: &AppHandle, event: Value) -> Result<(), String> {
    let state = app.state::<Mutex<Host>>();
    let mut host = state.lock().unwrap();
    host.receive(&event)?;

    if host.scenario == "crash" {
        host.wait_for_crash(&event)?;
    } else if event["type"] == "stream-paused" && host.pauses == 1 {
        require(host.body == FIRST, "unexpected first fragment")?;
        let quick = app
            .get_webview_window("quick")
            .ok_or("quick input missing before destroy")?;
        host.record(
            json!({"type": "destroy-requested", "label": "quick", "api": "WebviewWindow::destroy"}),
        );
        drop(host);
        quick.destroy().map_err(|error| error.to_string())?;
    } else if host.destroyed {
        drop(host);
        app.emit_to("control", "worker-update", &event)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args_os().skip(1).map(PathBuf::from).collect();
    let [node, script, profile, temp, mode] = args.as_slice() else {
        return Err("expected Node, worker, temporary profile, temp root and mode".into());
    };
    let scenario = match mode.to_str() {
        Some("reconnect") => "paused",
        Some("crash") => "crash",
        _ => return Err("expected reconnect or crash mode".into()),
    };
    let home = profile.join("home");
    fs::create_dir(&home)?;
    let mut worker = Command::new(node)
        .arg(script)
        .current_dir(profile)
        .env_clear()
        .env("HOME", &home)
        .env("USERPROFILE", &home)
        .env("TMPDIR", temp)
        .env("ZPET_PROFILE_HOME", profile)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let stdin = worker.stdin.take().expect("piped worker stdin");
    let stdout = worker.stdout.take().expect("piped worker stdout");

    tauri::Builder::default()
        .manage(Mutex::new(Host {
            worker,
            stdin,
            timeline: Vec::new(),
            pi_session: None,
            scenario,
            body: String::new(),
            pauses: 0,
            destroyed: false,
            stopped: false,
        }))
        .invoke_handler(tauri::generate_handler![
            quick_submit,
            attach_turn,
            resume_turn,
            stop_turn,
            confirm_stopped,
            probe_error
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            open_window(app.handle(), "quick")?;
            let handle = app.handle().clone();
            thread::spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let result = line
                        .map_err(|error| error.to_string())
                        .and_then(|line| {
                            serde_json::from_str(&line).map_err(|error| error.to_string())
                        })
                        .and_then(|event| forward_event(&handle, event));
                    if let Err(error) = result {
                        fail(&handle, &error);
                        return;
                    }
                }
                if !handle.state::<Mutex<Host>>().lock().unwrap().stopped {
                    fail(&handle, "worker exited before reaching the stop result");
                }
            });
            let handle = app.handle().clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_secs(20));
                fail(&handle, "timed out awaiting the WebView probe outcome");
            });
            Ok(())
        })
        .build(tauri::generate_context!())?
        .run(|app, event| match event {
            RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } if label == "quick" => {
                let absent = app.get_webview_window("quick").is_none();
                let state = app.state::<Mutex<Host>>();
                let mut host = state.lock().unwrap();
                host.destroyed = absent;
                host.record(
                    json!({"type": "window-destroyed", "label": label, "registered": !absent}),
                );
                drop(host);
                if !absent {
                    fail(
                        app,
                        "quick WebView still registered after native destruction",
                    );
                } else if let Err(error) = open_window(app, "control") {
                    fail(app, &error.to_string());
                }
            }
            RunEvent::ExitRequested {
                api, code: None, ..
            } => api.prevent_exit(),
            RunEvent::Exit => {
                let state = app.state::<Mutex<Host>>();
                let mut host = state.lock().unwrap();
                let _ = host.worker.kill();
                let _ = host.worker.wait();
            }
            _ => {}
        });
    Ok(())
}
