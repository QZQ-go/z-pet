#!/usr/bin/env python3
"""Replay NSH pet host fault injections and check its WebView ledger (ZP-2026-0215).

Runs the isolated Tauri + NSH host release bundle one fault at a time and judges
the host's own event stream, the window list and the process table. Recovery
latencies are host-reported capture-release times. The harness cannot post
pointer events, so the last hop (a real click reaching the window below) is left
to a trusted operator; `verify_stall` reports where that check has to start."""

import argparse
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
from queue import Empty, Queue
import subprocess
import sys
from threading import Thread
import time

SAMPLER = Path(__file__).with_name("sample-mac-idle-breathing.py")
SPEC = importlib.util.spec_from_file_location("sample_mac_idle_breathing", SAMPLER)
sampler = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sampler)

HOST, LEDGER, TRIAL = "ZPET_NSH_HOST", "ZPET_WEBVIEW_LEDGER", "ZPET_TRIAL"
# The pet runs alone this long while the process table is watched for WebKit.
PET_ONLY_SECONDS = 10
INPUT_STALL_EXIT_CODE = 86
CLEARED_ENVIRONMENT = (
    "ZPET_NSH_FAULT", "ZPET_NSH_FAULT_DELAY_MS", "ZPET_NSH_FAULT_STALL_MS",
    "ZPET_NSH_ACTION_TRACE", "ZPET_NSH_TRACE_DELAY_MS", "ZPET_NSH_OVERLAY_WINDOW_MODE",
    "ZPET_NSH_STAGE_ORIGIN", "ZPET_IDLE_BREATHING_SAMPLE_MS", "ZPET_IDLE_BREATHING_MODE",
    "ZPET_PET_WINDOW_MODE", "ZPET_DEV_OPEN_CHAT",
)


def host_env(profile, fault=None, delay_ms=None, stall_ms=None):
    env = {
        **os.environ,
        "ZPET_PROFILE_HOME": str(profile),
        "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
        "ZPET_CHAT_DIAGNOSTICS": "off",
        "ZPET_NSH_PET_HOST": "1",
        "ZPET_NSH_OVERLAY": "1",
        "ZPET_TRIAL_HOST_CONTROL": "1",
    }
    for name in CLEARED_ENVIRONMENT:
        env.pop(name, None)
    if fault:
        env["ZPET_NSH_FAULT"] = fault
    if delay_ms is not None:
        env["ZPET_NSH_FAULT_DELAY_MS"] = str(delay_ms)
    if stall_ms is not None:
        env["ZPET_NSH_FAULT_STALL_MS"] = str(stall_ms)
    return env


def is_ready(kind, payload):
    return kind == HOST and payload.get("event") == "ready"


def is_fault(name):
    return lambda kind, payload: kind == HOST and payload.get("event") == "fault" and payload.get("fault") == name


def host_events(events, name):
    return [payload for _, kind, payload in events if kind == HOST and payload.get("event") == name]


def ledger_checkpoints(events, reason):
    return [
        payload for _, kind, payload in events
        if kind == LEDGER and payload.get("event") == "checkpoint" and payload.get("reason") == reason
    ]


def require(condition, message):
    if not condition:
        raise ValueError(message)


class HostProcess:
    """The release host with trial output on stdout and the control on stdin."""

    def __init__(self, binary, output, name, env, metrics):
        self.name, self.output = name, output
        self.log = (output / f"{name}.stderr.log").open("w")
        metrics.before_launch()
        self.proc = subprocess.Popen(
            [binary], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=self.log, text=True, bufsize=1,
        )
        self.launched_at = time.monotonic()
        self.events, self.collected = Queue(), []
        # Set once the reader saw the end of stdout.
        self.ended = False
        Thread(target=sampler.read_trial_output, args=(self.proc.stdout, self.events), daemon=True).start()

    def collect(self):
        while not self.ended:
            try:
                item = self.events.get_nowait()
            except Empty:
                return
            if item is None:
                self.ended = True
            else:
                self.collected.append(item)

    def pump(self, seconds):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline and self.proc.poll() is None:
            time.sleep(0.05)
            self.collect()

    def wait_for(self, predicate, timeout, what):
        deadline = time.monotonic() + timeout
        while True:
            self.collect()
            for received_at, kind, payload in self.collected:
                if predicate(kind, payload):
                    return received_at, payload
            if self.proc.poll() is not None:
                if self.ended:
                    # Output already written is still judged after the host exited.
                    raise RuntimeError(
                        f"{self.name}: the host exited (code {self.proc.returncode}) before {what}")
                # The reader may still be draining the pipe.
                time.sleep(0.05)
                continue
            if time.monotonic() >= deadline:
                raise TimeoutError(f"{self.name}: timed out waiting for {what}")
            time.sleep(0.02)

    def control(self, command, expect_ok=True):
        """One stdin command; returns the acknowledgement even when it reports a failure."""
        try:
            return sampler.control(self.proc, self.events, self.collected, command)
        except ValueError:
            if expect_ok:
                raise
            _, _, action = self.collected[-1]
            return action

    def ledger(self):
        return sampler.ledger_checkpoint(self.proc, self.events, self.collected)

    def quit(self):
        self.control("quit")
        return self.proc.wait(timeout=20)

    def close(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        self.collect()
        # Keep whatever the host said, also when a case fails midway.
        sampler.write_json(self.output / f"{self.name}.events.json", [list(item) for item in self.collected])
        self.log.close()


def pet_windows(helper, pid):
    return json.loads(sampler.capture(helper, str(pid)))["windows"]


def leftover_webkit_processes(attribution, pid):
    """WebKit processes macOS still assigns to the exited host, from the sampler's table."""
    return sorted(
        executable for _, (parent, executable, responsible, _) in attribution.items()
        if (responsible == pid or parent == pid) and executable.startswith("com.apple.WebKit.")
    )


def case_ledger(binary, output, metrics, helper):
    """Pet only, then every tool window: what the host created, kept and destroyed."""
    host = HostProcess(binary, output, "ledger", host_env(output / "profile"), metrics)
    try:
        _, ready = host.wait_for(is_ready, 60, "the ready event")
        pid = host.proc.pid
        # External audit of the pet-only interval: macOS must never attribute a
        # WebKit process to the host before the first tool window is requested.
        deadline, roles = time.monotonic() + PET_ONLY_SECONDS, set()
        while time.monotonic() < deadline:
            roles.update(metrics.select(pid, False))
            host.pump(0.05)
        steps = [("pet-only", host.ledger())]
        host.control("open-console")
        host.wait_for(
            lambda kind, payload: kind == LEDGER and payload.get("event") == "created"
            and payload.get("label") == "pet-console",
            30, "the console WebView",
        )
        host.pump(1.0)
        steps.append(("console-open", host.ledger()))
        host.control("open-console")
        host.pump(1.0)
        steps.append(("console-refocus", host.ledger()))
        host.control("close-console")
        host.wait_for(
            lambda kind, payload: kind == LEDGER and payload.get("event") == "destroyed"
            and payload.get("label") == "pet-console",
            30, "the console destroy",
        )
        host.control("open-console")
        host.wait_for(
            lambda kind, payload: kind == LEDGER and payload.get("event") == "created"
            and payload.get("label") == "pet-console",
            30, "the recreated console WebView",
        )
        host.pump(1.0)
        host.control("close-console")
        host.pump(1.0)
        host.control("open-chat")
        host.wait_for(
            lambda kind, payload: kind == LEDGER and payload.get("event") == "created"
            and payload.get("label") == "pet-chat",
            30, "the chat WebView",
        )
        host.pump(1.0)
        host.control("close-chat")
        host.pump(1.0)
        steps.append(("chat-closed", host.ledger()))
        host.control("open-quick-input")
        host.wait_for(
            lambda kind, payload: kind == LEDGER and payload.get("event") == "created"
            and payload.get("label") == "pet-quick-input",
            30, "the quick input WebView",
        )
        host.pump(1.0)
        host.control("close-quick-input")
        host.pump(1.0)
        steps.append(("final", host.ledger()))
        exit_code = host.quit()
        host.collect()
        time.sleep(3)
        leftover = leftover_webkit_processes(metrics.attribution(), pid)
        return {
            "ready": ready,
            "petOnlySeconds": PET_ONLY_SECONDS,
            "processRoles": sorted(roles),
            "steps": steps,
            "exitCode": exit_code,
            "leftoverWebkitProcesses": leftover,
            "events": host.collected,
        }
    finally:
        host.close()


def verify_ledger(evidence):
    """The zero-WebView claim and the per-window lifecycle, from the host's ledger."""
    events = evidence["events"]
    ready = host_events(events, "ready")
    require(len(ready) == 1, f"expected one ready event, got {len(ready)}")
    zeros = ("created", "destroyed", "live", "registryLive", "nativeWebviews")
    at_ready = ledger_checkpoints(events, "nsh-ready")
    require(len(at_ready) == 1, "missing the nsh-ready checkpoint")
    require(all(at_ready[0].get(key) == 0 for key in zeros),
            f"WebViews existed when the pet became ready: {at_ready[0]}")
    first = ledger_checkpoints(events, "first-tool-window-request")
    require(len(first) == 1, "missing the first-tool-window-request checkpoint")
    require(all(first[0].get(key) == 0 for key in zeros),
            f"WebViews existed before the first tool window request: {first[0]}")
    require(first[0]["atMs"] >= at_ready[0]["atMs"], "the tool window was requested before the pet was ready")
    require(not any(role.startswith(("WebContent", "GPU", "Networking")) for role in evidence["processRoles"]),
            f"WebKit processes ran during the pet-only interval: {evidence['processRoles']}")

    created = [payload for _, kind, payload in events if kind == LEDGER and payload.get("event") == "created"]
    destroyed = [payload for _, kind, payload in events if kind == LEDGER and payload.get("event") == "destroyed"]
    require([payload["seq"] for payload in created] == list(range(1, len(created) + 1)),
            "created sequence is not contiguous")
    require(created[0]["label"] == "pet-console", f"the first WebView was {created[0]['label']}")
    require(created[0]["atMs"] >= first[0]["atMs"], "a WebView was created before the tool window request")
    labels = [payload["label"] for payload in created]
    require(labels.count("pet-console") == 2, f"expected the console to be created twice, got {labels}")
    require(sorted(labels) == ["pet-chat", "pet-console", "pet-console", "pet-quick-input"],
            f"unexpected WebView labels {labels}")
    closed = [payload["label"] for payload in destroyed]
    require(sorted(closed) == ["pet-console", "pet-console", "pet-quick-input"],
            f"unexpected destroyed labels {closed}; the chat window is hidden, not destroyed")
    steps = dict(evidence["steps"])
    require(steps["console-open"]["live"] == 1 and steps["console-refocus"]["created"] == 1,
            "refocusing the console created another WebView")
    # The chat window is hidden on close, so its WebView is kept.
    require((steps["chat-closed"]["created"], steps["chat-closed"]["destroyed"], steps["chat-closed"]["live"]) == (3, 2, 1),
            f"the hidden chat WebView was not kept: {steps['chat-closed']}")
    final = steps["final"]
    # Only the hidden chat WebView remains.
    require(final["live"] == final["created"] - final["destroyed"] == 1,
            f"unexpected final counts {final}")
    require(final["registryLive"] == final["live"] == final["nativeWebviews"],
            f"ledger, Tauri registry and AppKit view tree disagree: {final}")
    actions = [payload for _, kind, payload in events if kind == TRIAL and payload.get("event") == "action"]
    require(all(payload.get("ok") is True for payload in actions), "a trial control command failed")
    require(evidence["exitCode"] == 0, f"the host exited with {evidence['exitCode']}")
    require(not evidence["leftoverWebkitProcesses"], f"WebKit processes outlived the host: {evidence['leftoverWebkitProcesses']}")
    return {
        "webviewsBeforeFirstToolWindow": {key: first[0][key] for key in zeros},
        "petReadyAtMs": at_ready[0]["atMs"],
        "firstToolWindowRequestAtMs": first[0]["atMs"],
        "petOnlyAuditSeconds": evidence["petOnlySeconds"],
        "processRoles": evidence["processRoles"],
        "created": [(payload["label"], payload["atMs"]) for payload in created],
        "destroyed": [(payload["label"], payload["atMs"]) for payload in destroyed],
        "finalWebviews": {key: final[key] for key in zeros},
        "exitCode": evidence["exitCode"],
    }


def case_view_init(binary, output, metrics):
    """The surface is built and then fails: nothing may remain to capture input."""
    host = HostProcess(binary, output, "view-init", host_env(output / "profile", "view-init"), metrics)
    try:
        try:
            exit_code = host.proc.wait(timeout=40)
        except subprocess.TimeoutExpired:
            raise ValueError("the host kept running after the injected view-init failure") from None
        host.collect()
        return {"exitCode": exit_code, "secondsToExit": time.monotonic() - host.launched_at,
                "events": host.collected,
                "stderr": (output / "view-init.stderr.log").read_text()[-4000:]}
    finally:
        host.close()


def verify_view_init(evidence):
    events = evidence["events"]
    require(not host_events(events, "ready"), "the host reported ready after a view-init failure")
    faults = host_events(events, "fault")
    require(len(faults) == 1 and faults[0]["fault"] == "view-init",
            f"missing the view-init fault event: {faults}")
    require(faults[0]["outcome"] == "torn-down" and faults[0]["capturing"] is False,
            f"the failed surface was not torn down: {faults[0]}")
    shutdowns = host_events(events, "shutdown")
    require(len(shutdowns) == 1 and shutdowns[0]["capturing"] is False,
            f"capture was not released during teardown: {shutdowns}")
    require(not host_events(events, "capture"), "the failed surface captured the pointer")
    require(evidence["exitCode"] != 0, "the host exited successfully after a view-init failure")
    return {
        "outcome": "process-exited",
        "exitCode": evidence["exitCode"],
        "captureEverEnabled": False,
        "secondsToExit": evidence["secondsToExit"],
    }


def case_assets_missing(binary, output, metrics, helper):
    """No texture loads: the view never becomes ready and must not capture."""
    host = HostProcess(binary, output, "assets-missing",
                       host_env(output / "profile", "assets-missing"), metrics)
    try:
        _, ready = host.wait_for(is_ready, 60, "the ready event")
        pid = host.proc.pid
        windows_before = [window for window in pet_windows(helper, pid) if window["onscreen"]]
        host.wait_for(lambda kind, payload: kind == HOST and payload.get("event") == "view-unready",
                      20, "the view-unready event")
        host.pump(2.0)
        windows_after = [window for window in pet_windows(helper, pid) if window["onscreen"]]
        ledger = host.ledger()
        exit_code = host.quit()
        host.collect()
        return {
            "ready": ready, "onscreenWindowsBefore": len(windows_before),
            "onscreenWindowsAfter": len(windows_after), "ledger": ledger,
            "exitCode": exit_code, "events": host.collected,
            "engineReportedLoadFailure": "Failed to load xiaoz-idle.webp"
            in (output / "assets-missing.stderr.log").read_text(),
        }
    finally:
        host.close()


def verify_assets_missing(evidence):
    events = evidence["events"]
    require(evidence["onscreenWindowsBefore"] >= 1, "the overlay was never shown")
    unready = host_events(events, "view-unready")
    require(len(unready) == 1 and unready[0]["outcome"] == "hidden",
            f"missing the view-unready outcome: {unready}")
    ready = host_events(events, "ready")
    require(len(ready) == 1, "expected one ready event")
    require(0 < unready[0]["atMs"] - ready[0]["atMs"] <= 10_000,
            f"the unready view was hidden after {unready[0]['atMs'] - ready[0]['atMs']} ms")
    require(evidence["onscreenWindowsAfter"] == 0,
            f"{evidence['onscreenWindowsAfter']} windows stayed onscreen after the view was hidden")
    require(not host_events(events, "capture"), "a view without textures captured the pointer")
    require(evidence["engineReportedLoadFailure"], "the engine did not report the missing texture")
    require(evidence["exitCode"] == 0, f"the host exited with {evidence['exitCode']}")
    return {
        "outcome": "overlay-hidden",
        "hiddenAfterReadyMs": unready[0]["atMs"] - ready[0]["atMs"],
        "captureEverEnabled": False,
        "hostStayedUsable": True,
        "exitCode": evidence["exitCode"],
    }


def case_hit_stall(binary, output, metrics, stall_ms):
    """Hit updates stop while the panel captures; the main thread is blocked too."""
    fault = "hit-stall-blocked" if stall_ms is not None else "hit-stall"
    name = f"{fault}-{stall_ms}" if stall_ms is not None else fault
    host = HostProcess(binary, output, name, host_env(output / "profile", fault, stall_ms=stall_ms),
                       metrics)
    try:
        fault_at, _ = host.wait_for(is_fault("hit-stall"), 40, "the hit-stall injection")
        if stall_ms == 3000:
            exit_code = host.proc.wait(timeout=20)
            host.collect()
        else:
            host.pump(max(stall_ms or 2000, 2000) / 1000 + 1.5)
            exit_code = host.quit()
            host.collect()
        return {"faultObservedAt": fault_at, "hostExitedAt": time.monotonic(), "stallMs": stall_ms,
                "exitCode": exit_code, "events": host.collected}
    finally:
        host.close()


def verify_stall(evidence, expect_fail_stop):
    events = evidence["events"]
    faults = host_events(events, "fault")
    injected = [payload for payload in faults if payload.get("fault") == "hit-stall"]
    require(len(injected) == 1 and injected[0]["capturing"] is True,
            f"the stall did not start from a capturing panel: {injected}")
    fault = injected[0]
    require(len(host_events(events, "recover-request")) == 1, "the watchdog did not request a release")
    # An unqualified hit-stall uses the host's default stall length.
    require(fault["stallMs"] == (evidence["stallMs"] or 2000),
            f"injected {fault['stallMs']} ms, requested {evidence['stallMs']} ms")
    fail_stops = host_events(events, "fail-stop")
    resumed = [payload for payload in faults if payload.get("fault") == "main-resumed"]
    if expect_fail_stop:
        require(len(fail_stops) == 1 and fail_stops[0]["reason"] == "input-release-unconfirmed",
                f"missing the fail-stop: {fail_stops}")
        require(evidence["exitCode"] == INPUT_STALL_EXIT_CODE,
                f"fail-stop exit code was {evidence['exitCode']}")
        require(not host_events(events, "recover"), "a release was applied although the main thread was blocked")
        return {
            "outcome": "fail-stop",
            "captureHeldUntilProcessExitMs": fail_stops[0]["atMs"] - fault["atMs"],
            "processExitObservedAfterFaultSeconds": evidence["hostExitedAt"] - evidence["faultObservedAt"],
            "exitCode": evidence["exitCode"],
        }
    require(not fail_stops, "the host fail-stopped although its main thread stayed responsive")
    recovers = host_events(events, "recover")
    require(len(recovers) == 1 and recovers[0]["reason"] == "watchdog-stall",
            f"missing the watchdog recovery: {recovers}")
    released = [payload for payload in host_events(events, "release")
                if payload.get("reason") == "watchdog-stall"]
    require(len(released) == 1, f"the watchdog release was not applied: {released}")
    require(evidence["exitCode"] == 0, f"the host exited with {evidence['exitCode']}")
    result = {
        "outcome": "released-on-main-thread",
        "captureReleasedAfterFaultMs": recovers[0]["atMs"] - fault["atMs"],
        "staleAgeAtReleaseMs": recovers[0]["ageMs"],
        # Informational: only a hand moving the mouse yields this end-to-end proof.
        "lowerLayerMouseMovedAfterFaultMs": [
            payload["afterFaultMs"] for payload in host_events(events, "lower-layer-input")
        ],
        "exitCode": evidence["exitCode"],
    }
    if resumed:
        # A blocked main thread applies the queued release only once it resumes.
        require(recovers[0]["atMs"] >= resumed[0]["atMs"],
                "the release was applied while the main thread was blocked")
        result["mainResumedAfterFaultMs"] = resumed[0]["atMs"] - fault["atMs"]
    return result


def case_late_callback(binary, output, metrics, helper):
    """Timers keep firing after the surface was torn down."""
    host = HostProcess(binary, output, "late-callback",
                       host_env(output / "profile", "late-callback"), metrics)
    try:
        _, ready = host.wait_for(is_ready, 60, "the ready event")
        pid = host.proc.pid
        host.pump(1.4)
        late_before = len(host_events(host.collected, "late-callback"))
        host.control("shutdown-surface")
        host.wait_for(lambda kind, payload: kind == HOST and payload.get("event") == "shutdown",
                      10, "the shutdown event")
        host.pump(2.2)
        onscreen = [window for window in pet_windows(helper, pid) if window["onscreen"]]
        resurrect = host.control("show", expect_ok=False)
        ledger = host.ledger()
        exit_code = host.quit()
        host.collect()
        return {
            "ready": ready, "lateBeforeShutdown": late_before,
            "onscreenWindowsAfterShutdown": len(onscreen), "showAfterShutdown": resurrect,
            "ledger": ledger, "exitCode": exit_code, "events": host.collected,
        }
    finally:
        host.close()


def verify_late_callback(evidence):
    events = evidence["events"]
    late = host_events(events, "late-callback")
    require(evidence["lateBeforeShutdown"] == 0, "late callbacks were reported before the shutdown")
    require(len(late) >= 4, f"expected late timer and show callbacks, got {len(late)}")
    require(all(payload["ignored"] is True for payload in late), "a late callback was not ignored")
    require(all(payload.get("capturing") is False for payload in late if payload["source"] == "timer"),
            "a late timer tick captured the pointer")
    require({payload["source"] for payload in late} == {"timer", "show"},
            f"missing late callback sources: {[payload['source'] for payload in late]}")
    require(all(payload.get("error") == "NSH pet surface is unavailable"
               for payload in late if payload["source"] == "show"), "a late show reached the surface")
    shutdown = host_events(events, "shutdown")
    require(len(shutdown) == 1, f"expected one shutdown event, got {len(shutdown)}")
    require(evidence["onscreenWindowsAfterShutdown"] == 0, "the closed panel stayed onscreen")
    require(evidence["showAfterShutdown"].get("ok") is False,
            "a show request resurrected the destroyed surface")
    require(evidence["ledger"]["live"] == 0, "the shutdown created a WebView")
    require(evidence["exitCode"] == 0, f"the host exited with {evidence['exitCode']}")
    return {
        "outcome": "ignored-and-unavailable",
        "lateCallbacksIgnored": len(late),
        "showAfterShutdown": evidence["showAfterShutdown"],
        "exitCode": evidence["exitCode"],
    }


CASES = (
    ("ledger", lambda binary, output, metrics, helper: case_ledger(binary, output, metrics, helper), verify_ledger),
    ("view-init", lambda binary, output, metrics, helper: case_view_init(binary, output, metrics), verify_view_init),
    ("assets-missing", lambda binary, output, metrics, helper: case_assets_missing(binary, output, metrics, helper),
     verify_assets_missing),
    ("hit-stall", lambda binary, output, metrics, helper: case_hit_stall(binary, output, metrics, None),
     lambda evidence: verify_stall(evidence, expect_fail_stop=False)),
    ("hit-stall-blocked-600", lambda binary, output, metrics, helper: case_hit_stall(binary, output, metrics, 600),
     lambda evidence: verify_stall(evidence, expect_fail_stop=False)),
    ("hit-stall-blocked-3000", lambda binary, output, metrics, helper: case_hit_stall(binary, output, metrics, 3000),
     lambda evidence: verify_stall(evidence, expect_fail_stop=True)),
    ("late-callback", lambda binary, output, metrics, helper: case_late_callback(binary, output, metrics, helper),
     verify_late_callback),
)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--nsh-host-app", type=Path, required=True,
                        help="isolated Tauri + NSH host release .app bundle")
    parser.add_argument("--output-dir", type=Path, required=True,
                        help="Directory for JSON evidence and stderr logs")
    parser.add_argument("--case", action="append", choices=[name for name, _, _ in CASES],
                        help="Replay only this case (repeatable; default: every case)")
    args = parser.parse_args()
    if sys.platform != "darwin":
        parser.error("Requires macOS")
    app = sampler.load_app(args.nsh_host_app, "nsh-host", parser)
    sampler.assert_closed(app["running"], "Quit the NSH host before replaying faults")

    output = args.output_dir.resolve()
    output.mkdir(parents=True)
    (output / "profile").mkdir()
    helper = output / "window-probe"
    subprocess.run([
        "/usr/bin/clang", "-fobjc-arc", "-framework", "CoreGraphics", "-framework", "Foundation",
        str(Path(sampler.__file__).with_name("sample-mac-idle-breathing-window.m")), "-o", str(helper),
    ], check=True)
    metrics = sampler.ProcessMetrics()
    summary = {
        **sampler.host_metadata(),
        "runStartedAt": datetime.now(timezone.utc).isoformat(),
        "app": {key: app[key] for key in ("path", "bundleVersion", "sha256")},
        "inputStallExitCode": INPUT_STALL_EXIT_CODE,
        "latencySemantics": (
            "captureReleasedAfterFaultMs: host time from the injected stall to the applied "
            "setIgnoresMouseEvents(true); the window below can receive input from the next pointer event. "
            "This harness cannot post pointer events, so real click routing is verified by an operator."
        ),
        "cases": {},
    }
    failed = False
    for name, run, verify in CASES:
        if args.case and name not in args.case:
            continue
        print(f"Replaying {name}", flush=True)
        try:
            evidence = run(app["binary"], output, metrics, helper)
            sampler.write_json(output / f"{name}.json", evidence)
            result = verify(evidence)
        except Exception as error:  # a failed case must not hide the others
            failed = True
            summary["cases"][name] = {"status": "failed", "error": f"{type(error).__name__}: {error}"}
            print(f"  FAILED: {error}", flush=True)
            continue
        summary["cases"][name] = {"status": "passed", **result}
        print(f"  passed: {json.dumps(result, ensure_ascii=False)}", flush=True)
    sampler.write_json(output / "summary.json", summary)
    print(json.dumps(summary["cases"], indent=2, ensure_ascii=False))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
