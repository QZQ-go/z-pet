#!/usr/bin/env python3
"""Sample idle breathing drivers under legacy or natural macOS desktop use."""

import argparse
import ctypes
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
from queue import Empty, Queue
import re
from statistics import mean
import subprocess
import sys
from threading import Thread
import time

BUNDLE_ID = "com.qzq.zpet.idle-breathing-experiment"
PREFIX = "ZPET_IDLE_BREATHING "
MODES = ("raf", "waapi", "frozen")
WEBKIT = ("WebContent", "GPU", "Networking")
SCENE_FIELDS = ("viewport", "dpr", "image", "policy")
RUSAGE_INFO_V0 = 0


class Rusage(ctypes.Structure):
    # Layout of struct rusage_info_v0 in the macOS SDK's sys/resource.h.
    _fields_ = [
        ("uuid", ctypes.c_ubyte * 16),
        *((field, ctypes.c_uint64) for field in (
            "user_time", "system_time", "package_idle_wakeups", "interrupt_wakeups",
            "pageins", "wired_size", "resident_size", "physical_footprint",
            "start_time", "exit_time",
        )),
    ]


class ProcessMetrics:
    def __init__(self):
        self.lib = ctypes.CDLL(None, use_errno=True)
        self.lib.proc_pid_rusage.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_void_p)
        self.lib.responsibility_get_pid_responsible_for_pid.argtypes = (ctypes.c_int,)
        timebase = (ctypes.c_uint32 * 2)()
        if self.lib.mach_timebase_info(ctypes.byref(timebase)) != 0:
            raise RuntimeError("mach_timebase_info failed")
        self.timebase = timebase[0] / timebase[1]

    def select(self, host_pid):
        roles = {"z-pet": host_pid}
        for row in capture("/bin/ps", "-ax", "-o", "pid=,comm=").decode().splitlines():
            fields = row.split(maxsplit=1)
            if len(fields) != 2:
                continue
            executable = Path(fields[1]).name
            role = executable.removeprefix("com.apple.WebKit.")
            if executable == role or role not in WEBKIT:
                continue
            pid = int(fields[0])
            if self.lib.responsibility_get_pid_responsible_for_pid(pid) != host_pid:
                continue
            if role in roles:
                raise RuntimeError(f"Multiple WebKit {role} processes assigned to {host_pid}")
            roles[role] = pid
        if "WebContent" not in roles:
            raise RuntimeError(f"WebKit WebContent process not found for {host_pid}")
        return roles

    def snapshot(self, roles):
        rows = {}
        for role, pid in roles.items():
            metrics = Rusage()
            if self.lib.proc_pid_rusage(pid, RUSAGE_INFO_V0, ctypes.byref(metrics)) != 0:
                raise OSError(ctypes.get_errno(), f"proc_pid_rusage failed for {role} ({pid})")
            rows[role] = {
                "startTime": metrics.start_time,
                "cpuMs": (metrics.user_time + metrics.system_time) * self.timebase / 1_000_000,
                "interruptWakeups": metrics.interrupt_wakeups,
                "packageIdleWakeups": metrics.package_idle_wakeups,
            }
        return time.monotonic(), rows


def capture(*args):
    return subprocess.check_output(args, timeout=10)


def gpu_snapshot():
    try:
        registry = plistlib.loads(capture("/usr/sbin/ioreg", "-a", "-r", "-w", "0", "-c", "IOAccelerator"))
    except (OSError, subprocess.SubprocessError, plistlib.InvalidFileException):
        return None
    readings = [
        entry.get("PerformanceStatistics", {}).get("Device Utilization %")
        for entry in registry
    ]
    numeric = [value for value in readings if isinstance(value, (int, float))]
    return numeric[0] if len(numeric) == 1 else None


def window_state(helper, pid, viewport):
    geometry = json.loads(capture(helper, str(pid)))
    matches = [
        window
        for window in geometry["windows"]
        if abs(window["bounds"]["Width"] - viewport[0]) < 2
        and abs(window["bounds"]["Height"] - viewport[1]) < 2
    ]
    if len(matches) != 1:
        raise ValueError("Expected one desktop pet window with the sampled viewport")
    window = matches[0]
    bounds = window["bounds"]
    return {
        **window,
        "cursor": geometry["cursor"],
    }


def visible_window(helper, pid, viewport):
    window = window_state(helper, pid, viewport)
    if not window["onscreen"]:
        raise ValueError("The desktop pet window is hidden during a visible-only sample")
    return window["bounds"]


def read_samples(stdout, events):
    for line in stdout:
        if line.startswith(PREFIX):
            events.put((time.monotonic(), line.removeprefix(PREFIX)))
    events.put(None)


def receive_sample(events, timeout, phase, mode):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            item = events.get(timeout=max(0.01, deadline - time.monotonic()))
        except Empty:
            if phase == "end":
                return None
            raise TimeoutError("No start snapshot. Check the experiment build and its stderr log.") from None
        if item is None:
            raise RuntimeError("Experiment app exited before producing both snapshots")
        _, payload = item
        sample = json.loads(payload)
        if sample.get("phase") != phase:
            continue
        if (
            sample.get("mode") != mode or sample.get("renderer") != mode
            or not sample.get("active") or not sample.get("visible") or not sample.get("image")
        ):
            raise ValueError(f"Expected an active, visible {mode} {phase} snapshot, got {sample}")
        return sample
    if phase == "end":
        return None
    raise TimeoutError("No start snapshot. Check the experiment build and its stderr log.")


def receive_initial_snapshot(events, timeout, mode):
    deadline = time.monotonic() + timeout
    pending = []
    while time.monotonic() < deadline:
        try:
            item = events.get(timeout=max(0, min(1, deadline - time.monotonic())))
        except Empty:
            continue
        if item is None:
            raise RuntimeError("Experiment app exited before its initial snapshot")
        received_at, payload = item
        try:
            event = json.loads(payload)
        except json.JSONDecodeError as error:
            raise ValueError(f"Invalid experiment event JSON: {payload}") from error
        event["hostMonotonic"] = received_at
        pending.append(event)
        if (
            event.get("mode") == mode
            and event.get("visible") is True
            and event.get("active") is True
            and event.get("renderer") == mode
            and event.get("viewport")
            and event.get("image")
        ):
            return event, pending
    raise TimeoutError("No initial experiment snapshot. Check the experiment build and its stderr log.")


def sample_processes(proc, helper, metrics, mode, seconds):
    events = Queue()
    Thread(target=read_samples, args=(proc.stdout, events), daemon=True).start()
    begin = receive_sample(events, 25, "start", mode)
    roles = metrics.select(proc.pid)
    initial_time, initial_rows = metrics.snapshot(roles)
    bounds = visible_window(helper, proc.pid, begin["viewport"])

    deadline = initial_time + seconds + 10
    gpu = []
    end = None
    while end is None:
        if time.monotonic() > deadline:
            raise TimeoutError("No end snapshot")
        if visible_window(helper, proc.pid, begin["viewport"]) != bounds:
            raise ValueError("The desktop pet window moved during the sample")
        gpu.append(gpu_snapshot())
        end = receive_sample(events, 1, "end", mode)

    final_time, final_rows = metrics.snapshot(roles)
    if metrics.select(proc.pid) != roles:
        raise ValueError("WebKit process membership changed during the sample")
    if visible_window(helper, proc.pid, begin["viewport"]) != bounds:
        raise ValueError("The desktop pet window moved during the sample")
    if begin["starts"] != end["starts"] or any(begin[key] != end[key] for key in SCENE_FIELDS):
        raise ValueError("Idle breathing was interrupted or scene metadata changed")

    js_duration = (end["timestampMs"] - begin["timestampMs"]) / 1000
    os_duration = final_time - initial_time
    if abs(js_duration - seconds) > 1 or abs(js_duration - os_duration) > 1:
        raise ValueError(f"Sample timing deviated from target ({js_duration:.3f}s JS, {os_duration:.3f}s OS)")

    rates = {}
    for role, final in final_rows.items():
        initial = initial_rows[role]
        if final["startTime"] != initial["startTime"]:
            raise ValueError(f"{role} restarted during the sample")
        rates[role] = {
            key: (final[key] - initial[key]) / os_duration
            for key in ("cpuMs", "interruptWakeups", "packageIdleWakeups")
        }

    scene = {key: begin[key] for key in SCENE_FIELDS}
    gpu_values = [value for value in gpu if value is not None]
    return {
        "mode": mode, "scene": scene, "windowBounds": bounds, "pids": roles,
        "jsSeconds": js_duration, "processSeconds": os_duration,
        "callbacksPerSecond": (end["callbacks"] - begin["callbacks"]) / js_duration,
        "styleWritesPerSecond": (end["styleWrites"] - begin["styleWrites"]) / js_duration,
        "processPerSecond": rates,
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in rates["z-pet"]},
        "gpuDevicePercent": gpu,
        "gpuDevicePercentMean": mean(gpu_values) if gpu_values else None,
        "jsSnapshots": [begin, end],
        "rawProcessCounters": [initial_rows, final_rows],
    }


def run_case(binary, output, helper, metrics, round_number, mode, seconds):
    profile = output / "profile"
    env = {
        **os.environ,
        "ZPET_PROFILE_HOME": str(profile),
        "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
        "ZPET_CHAT_DIAGNOSTICS": "off",
        "ZPET_IDLE_BREATHING_MODE": mode,
        "ZPET_IDLE_BREATHING_SAMPLE_MS": str(round(seconds * 1000)),
    }
    # Use the host's current macOS power setting and verify the effective policy each time.
    env.pop("Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE", None)
    stderr = output / f"{round_number}-{mode}.stderr.log"
    with stderr.open("w") as log, subprocess.Popen(
        [binary], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=log, text=True,
    ) as proc:
        try:
            return sample_processes(proc, helper, metrics, mode, seconds)
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def drain_events(events, collected):
    while True:
        try:
            item = events.get_nowait()
        except Empty:
            return
        if item is None:
            raise RuntimeError("Experiment app exited before sampling completed")
        received_at, payload = item
        try:
            event = json.loads(payload)
        except json.JSONDecodeError as error:
            raise ValueError(f"Invalid experiment event JSON: {payload}") from error
        event["hostMonotonic"] = received_at
        collected.append(event)


def idle_driver_is_active(event, mode):
    snapshot = event.get("snapshot")
    if not isinstance(snapshot, dict):
        snapshot = event
    return (
        snapshot.get("active") is True
        and snapshot.get("mode") == mode
        and snapshot.get("renderer") == mode
    )


def current_idle_driver_active(events, mode):
    for event in reversed(events):
        if event.get("mode") == mode and isinstance(event.get("active"), bool):
            return idle_driver_is_active(event, mode)
    return False


def assert_hidden_driver_stopped(events, mode, hidden_finished_at=None, restored_finished_at=None):
    hidden_index = next((index for index, event in enumerate(events)
                         if event.get("event") == "visibility" and event.get("visible") is False), None)
    if hidden_index is None:
        raise ValueError("Missing hidden or restored runtime visibility events")
    hidden = events[hidden_index]
    prior_visible = next((event for event in reversed(events[:hidden_index])
                          if event.get("visible") is True), None)
    if mode == "waapi" and prior_visible and prior_visible.get("active") is True:
        if not isinstance(hidden.get("stops"), int) or hidden["stops"] <= prior_visible["stops"]:
            raise ValueError("WAAPI animation cancellation was not observed when hiding")

    restored = None
    resumed = None
    for event in events[hidden_index:]:
        received_at = event["hostMonotonic"]
        if restored_finished_at is not None and received_at > restored_finished_at:
            break
        visible = event.get("visible") is True
        after_hide_interval = hidden_finished_at is None or received_at >= hidden_finished_at
        restarting = event.get("event") == "driver-start"
        if not visible or not after_hide_interval:
            if restarting or event.get("active") is True:
                raise ValueError("Idle driver ran before the window was shown")
        if resumed is None:
            if mode == "raf" and event.get("callbacks") != hidden.get("callbacks"):
                raise ValueError("rAF callbacks continued before the idle driver resumed")
            if restarting and idle_driver_is_active(event, mode):
                if mode == "waapi" and event.get("targetAnimationCount") != 1:
                    raise ValueError("Expected one WAAPI animation when idle breathing resumed")
                resumed = event
            else:
                if mode == "waapi" and event.get("targetAnimationCount") not in (None, 0):
                    raise ValueError("WAAPI animations remained on the target after hiding")
                if event.get("active") is not False:
                    raise ValueError("Idle driver became active without a driver-start event")
        if visible and after_hide_interval and event.get("event") == "visibility":
            restored = event
        if restored is not None and resumed is not None:
            break
    if restored is None:
        raise ValueError("Missing hidden or restored runtime visibility events")
    if resumed is None:
        raise ValueError(f"The {mode} idle driver did not resume during the restored interval")
    return {"hidden": hidden, "restored": restored, "resumed": resumed}


def wait_for_window_state(proc, helper, viewport, visible, events, collected, timeout, mode=None):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("Experiment app exited while waiting for a window state")
        drain_events(events, collected)
        try:
            state = window_state(helper, proc.pid, viewport)
        except ValueError as error:
            if str(error) != "Expected one desktop pet window with the sampled viewport":
                raise
            time.sleep(0.25)
            continue
        driver_active = mode is None or current_idle_driver_active(collected, mode)
        if state["onscreen"] == visible and driver_active:
            return {**state, "observedAtMonotonic": time.monotonic()}
        time.sleep(0.25)
    expected = "visible" if visible else "hidden"
    suffix = f" and {mode} idle driver active" if mode else ""
    raise TimeoutError(f"Timed out waiting for the {expected} desktop pet window{suffix}")


def restore_pet_window(binary, profile, proc, helper, viewport, events, collected, timeout):
    manual_timeout = min(timeout, 15)
    try:
        state = wait_for_window_state(
            proc, helper, viewport, True, events, collected, manual_timeout,
        )
        state["recoveryPath"] = "system-presence-menu"
        return state
    except TimeoutError:
        if proc.poll() is not None:
            raise RuntimeError("Experiment app exited before the window could be restored") from None
        if window_state(helper, proc.pid, viewport)["onscreen"]:
            state = wait_for_window_state(
                proc, helper, viewport, True, events, collected, timeout,
            )
            state["recoveryPath"] = "system-presence-menu"
            return state
        activation_env = {
            **os.environ,
            "ZPET_PROFILE_HOME": str(profile),
            "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
            "ZPET_CHAT_DIAGNOSTICS": "off",
        }
        for key in (
            "ZPET_IDLE_BREATHING_MODE",
            "ZPET_IDLE_BREATHING_SAMPLE_MS",
            "Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE",
        ):
            activation_env.pop(key, None)
        if proc.poll() is not None:
            raise RuntimeError("Experiment app exited before single-instance recovery") from None
        subprocess.run(
            [str(binary)], env=activation_env, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=20,
        )
        state = wait_for_window_state(
            proc, helper, viewport, True, events, collected, timeout,
        )
        state["recoveryPath"] = "single-instance-activation"
        return state


def summarize_phase(proc, helper, metrics, roles, mode, phase_name, seconds, visible, viewport,
                    events, collected, check_cursor=True):
    initial_time, initial_rows = metrics.snapshot(roles)
    counters = [{"monotonic": initial_time, "processes": initial_rows}]
    gpu = []
    bounds = None
    deadline = initial_time + seconds

    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"Experiment app exited during {phase_name}")
        drain_events(events, collected)
        state = window_state(helper, proc.pid, viewport)
        if state["onscreen"] != visible:
            raise ValueError(f"The desktop pet visibility changed during {phase_name}")
        bounds = state["bounds"]
        if visible and check_cursor:
            x, y = state["cursor"]
            if bounds["X"] <= x < bounds["X"] + bounds["Width"] and bounds["Y"] <= y < bounds["Y"] + bounds["Height"]:
                raise ValueError(f"The pointer entered the desktop pet window during {phase_name}")
        now = time.monotonic()
        if now - counters[-1]["monotonic"] >= 0.9:
            counter_time, rows = metrics.snapshot(roles)
            counters.append({"monotonic": counter_time, "processes": rows})
            gpu.append({"monotonic": counter_time, "devicePercent": gpu_snapshot()})
        time.sleep(min(0.25, max(0, deadline - now)))

    drain_events(events, collected)
    final_time, final_rows = metrics.snapshot(roles)
    counters.append({"monotonic": final_time, "processes": final_rows})
    if metrics.select(proc.pid) != roles:
        raise ValueError(f"WebKit process membership changed during {phase_name}")
    duration = final_time - initial_time
    if abs(duration - seconds) > 0.5:
        raise ValueError(f"{phase_name} duration deviated from target ({duration:.3f}s vs {seconds:.3f}s)")

    rates = {}
    for role, final in final_rows.items():
        initial = initial_rows[role]
        if final["startTime"] != initial["startTime"]:
            raise ValueError(f"{role} restarted during {phase_name}")
        rates[role] = {
            key: (final[key] - initial[key]) / duration
            for key in ("cpuMs", "interruptWakeups", "packageIdleWakeups")
        }
    gpu_values = [sample["devicePercent"] for sample in gpu if sample["devicePercent"] is not None]
    return {
        "name": phase_name,
        "expectedVisible": visible,
        "startedAtMonotonic": initial_time,
        "finishedAtMonotonic": final_time,
        "seconds": duration,
        "windowBoundsAtEnd": bounds,
        "pids": roles,
        "processPerSecond": rates,
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in rates["z-pet"]},
        "gpuDevicePercent": gpu,
        "gpuDevicePercentMean": mean(gpu_values) if gpu_values else None,
        "activitySegments": activity_segments(collected, initial_time, final_time),
        "automaticActions": summarize_automatic_actions(collected, initial_time, final_time),
        "rawProcessCounters": counters,
    }


def activity_segments(events, started_at, finished_at):
    changes = sorted(
        (event for event in events
         if isinstance(event.get("activity"), dict)
         and event.get("event") in ("activity", "snapshot", "visibility")
         and isinstance(event.get("hostMonotonic"), (int, float))
         and event["hostMonotonic"] <= finished_at),
        key=lambda event: event["hostMonotonic"],
    )
    prior = [event for event in changes if event["hostMonotonic"] < started_at]
    changes = [event for event in changes if event["hostMonotonic"] >= started_at]
    active_state = prior[-1].get("activity", {}) if prior else {}
    cursor = started_at
    segments = []
    for event in changes:
        boundary = min(event["hostMonotonic"], finished_at)
        if boundary > cursor:
            segments.append({**active_state, "seconds": boundary - cursor})
        active_state = event.get("activity", {})
        cursor = boundary
        if cursor >= finished_at:
            break
    if cursor < finished_at:
        segments.append({**active_state, "seconds": finished_at - cursor})
    return segments


def summarize_automatic_actions(events, started_at, finished_at):
    totals = {}
    previous_identity = None
    for segment in activity_segments(events, started_at, finished_at):
        action_id = segment.get("actionId")
        if segment.get("triggerType") != "automatic" or not action_id:
            previous_identity = None
            continue
        identity = (action_id, segment.get("actionLabel"))
        row = totals.setdefault(identity, {
            "actionId": action_id,
            "actionLabel": segment.get("actionLabel"),
            "count": 0,
            "seconds": 0,
        })
        if identity != previous_identity:
            row["count"] += 1
        row["seconds"] += segment["seconds"]
        previous_identity = identity
    return list(totals.values())


def saw_automatic_action_return(events):
    activities = sorted(
        (event for event in events if event.get("event") == "activity"
         and isinstance(event.get("hostMonotonic"), (int, float))),
        key=lambda event: event["hostMonotonic"],
    )
    automatic = next((index for index, event in enumerate(activities)
                      if event.get("activity", {}).get("triggerType") == "automatic"
                      and event.get("activity", {}).get("actionId")), None)
    if automatic is None:
        return False
    returned_to_idle = next((event for event in activities[automatic + 1:]
                             if event.get("activity", {}).get("actionId") is None
                             and event.get("activity", {}).get("mode") == "idle"), None)
    if returned_to_idle is None:
        return False
    return any(
        event.get("event") == "driver-start"
        and event.get("active") is True
        and event.get("renderer") in ("raf", "waapi")
        and event.get("hostMonotonic", 0) >= returned_to_idle.get("hostMonotonic", 0)
        for event in events
    )


def validate_interaction(events, renderer):
    head_mode = "feedback-head-pat"
    body_mode = "feedback-shy"
    activities = [event["activity"] for event in events if event.get("event") == "activity"]
    for label, mode in (("head", head_mode), ("body", body_mode)):
        if not any(activity.get("mode") == mode and activity.get("triggerType") != "automatic"
                   for activity in activities):
            raise ValueError(f"Interaction review did not record {label} click feedback ({mode})")

    # Renderer reports the visual flip on entry to a feedback mode or return to idle.
    feedback_modes = {head_mode, body_mode}
    flip_mode = None
    previous_mode = None
    completed_flip = False
    for activity in activities:
        mode = activity.get("mode")
        transitioning = activity.get("transitioning")
        if transitioning and (mode in feedback_modes or (mode == "idle" and previous_mode in feedback_modes)):
            flip_mode = mode
        elif transitioning is False and flip_mode is not None:
            completed_flip |= flip_mode == mode
            flip_mode = None
        previous_mode = mode
    if renderer == "waapi" and not completed_flip:
        raise ValueError("Interaction review did not record a completed head or body feedback flip")
    last_feedback = max(index for index, event in enumerate(events)
                        if event.get("event") == "activity" and event["activity"].get("mode") in feedback_modes)
    if not any(event.get("event") == "driver-start" and event.get("active") is True
               and event.get("activity", {}).get("mode") == "idle" for event in events[last_feedback + 1:]):
        raise ValueError("Interaction review did not record idle breathing resuming")


def measure_interaction_review(proc, helper, metrics, roles, viewport, events, collected, mode):
    print("Press Return to start interaction review. Click the head, wait for idle breathing, then click the body and wait for idle breathing again. Watch the face flip, then press Return to finish.", flush=True)
    input()
    started_at, initial_rows = metrics.snapshot(roles)
    initial_state = window_state(helper, proc.pid, viewport)
    if not initial_state["onscreen"]:
        raise ValueError("The desktop pet was hidden at the start of interaction review")
    input()
    finished_at, final_rows = metrics.snapshot(roles)
    drain_events(events, collected)
    final_state = window_state(helper, proc.pid, viewport)
    if not final_state["onscreen"]:
        raise ValueError("The desktop pet was hidden during interaction review")
    duration = finished_at - started_at
    rates = {}
    for role, final in final_rows.items():
        initial = initial_rows[role]
        if final["startTime"] != initial["startTime"]:
            raise ValueError(f"{role} restarted during interaction review")
        rates[role] = {
            key: (final[key] - initial[key]) / duration
            for key in ("cpuMs", "interruptWakeups", "packageIdleWakeups")
        }
    interval_events = [
        event for event in collected
        if started_at <= event.get("hostMonotonic", 0) <= finished_at
    ]
    validate_interaction(interval_events, mode)
    if input("Did the flip complete and idle breathing resume smoothly after both clicks? [y/N] ").strip().lower() not in ("y", "yes"):
        raise ValueError("Interaction review did not confirm a smooth flip and return to idle breathing")
    return {
        "name": "click-and-flip-review",
        "startedAtMonotonic": started_at,
        "finishedAtMonotonic": finished_at,
        "seconds": duration,
        "processPerSecond": rates,
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in rates["z-pet"]},
        "rawProcessCounters": [initial_rows, final_rows],
        "events": interval_events,
        "visualReviewPassed": True,
    }


def automatic_action_counts(result):
    visible_phase = next((phase for phase in result["phases"] if phase["name"] == "visible-natural"), None)
    if visible_phase is None:
        return {}
    return {
        action["actionId"]: action["count"]
        for action in visible_phase["automaticActions"]
    }


def compare_action_distribution(raf, waapi):
    raf_counts = automatic_action_counts(raf)
    waapi_counts = automatic_action_counts(waapi)
    return {
        "raf": raf_counts,
        "waapi": waapi_counts,
        "matched": raf_counts == waapi_counts,
        "note": None if raf_counts == waapi_counts else "Action distributions differ. Add a paired sample with the same automatic action sequence.",
    }


def launch_natural_case(binary, output, helper, metrics, round_number, mode, durations, transition_timeout,
                        pilot=False, host_visibility=False, measure_interaction=True):
    profile = output / "profile"
    profile.mkdir(exist_ok=True)
    env = {
        **os.environ,
        "ZPET_PROFILE_HOME": str(profile),
        "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
        "ZPET_CHAT_DIAGNOSTICS": "off",
        "ZPET_IDLE_BREATHING_MODE": mode,
    }
    env.pop("ZPET_IDLE_BREATHING_SAMPLE_MS", None)
    env.pop("Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE", None)
    env.pop("ZPET_IDLE_BREATHING_HOST_CONTROL", None)
    if host_visibility:
        env["ZPET_IDLE_BREATHING_HOST_CONTROL"] = "1"
    stderr = output / f"{round_number}-{mode}.stderr.log"
    events = Queue()
    collected = []
    phases = []
    result_path = output / f"{round_number}-{mode}.json"

    with stderr.open("w") as log, subprocess.Popen(
        [binary], env=env, stdin=subprocess.PIPE if host_visibility else subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=log, text=True, bufsize=1,
    ) as proc:
        Thread(target=read_samples, args=(proc.stdout, events), daemon=True).start()
        try:
            print(f"Round {round_number} {mode}: waiting for the visible idle desktop pet", flush=True)
            initial, initial_events = receive_initial_snapshot(events, transition_timeout, mode)
            collected.extend(initial_events)
            viewport = tuple(initial["viewport"])
            if viewport != (durations["viewportWidth"], durations["viewportHeight"]):
                raise ValueError(f"Initial viewport differs from configured scene: {viewport}")
            state = wait_for_window_state(
                proc, helper, viewport, True, events, collected, transition_timeout, mode,
            )
            roles = metrics.select(proc.pid)
            warmup_end = time.monotonic() + durations["warmup"]
            while time.monotonic() < warmup_end:
                drain_events(events, collected)
                current = window_state(helper, proc.pid, viewport)
                if not current["onscreen"]:
                    raise ValueError("The desktop pet was hidden during the warmup interval")
                time.sleep(min(0.25, max(0, warmup_end - time.monotonic())))

            phases.append(summarize_phase(
                proc, helper, metrics, roles, mode, "visible-natural", durations["visible"], True, viewport,
                events, collected,
            ))

            visible_finished_at = phases[-1]["finishedAtMonotonic"]
            if host_visibility:
                print("Visible interval complete. Hiding through the shell presence action.", flush=True)
                proc.stdin.write("hide\n")
                proc.stdin.flush()
            else:
                print("Visible natural-activity interval complete. Open the pet context menu and select Hide Pet.", flush=True)
            hidden_transition = wait_for_window_state(
                proc, helper, viewport,
                False, events, collected, transition_timeout,
            )
            hidden_transition["hidePath"] = "shell-presence-stdin" if host_visibility else "pet-context-menu"
            phases.append(summarize_phase(
                proc, helper, metrics, roles, mode, "hidden", durations["hidden"], False, viewport,
                events, collected, check_cursor=False,
            ))

            hidden_finished_at = phases[-1]["finishedAtMonotonic"]
            if host_visibility:
                print("Hidden interval complete. Showing through the shell presence action.", flush=True)
                proc.stdin.write("show\n")
                proc.stdin.flush()
                restored_transition = wait_for_window_state(
                    proc, helper, viewport, True, events, collected, transition_timeout,
                )
                restored_transition["recoveryPath"] = "shell-presence-stdin"
            else:
                print("Hidden interval complete. Restore the pet from the menu bar.", flush=True)
                restored_transition = restore_pet_window(
                    binary, profile, proc, helper, viewport, events, collected,
                    transition_timeout,
                )
            phases.append(summarize_phase(
                proc, helper, metrics, roles, mode, "restored", durations["restored"], True, viewport,
                events, collected,
            ))
            visibility_state = assert_hidden_driver_stopped(
                collected, mode, hidden_finished_at, phases[-1]["finishedAtMonotonic"],
            )
            if not pilot and measure_interaction:
                phases.append(measure_interaction_review(
                    proc, helper, metrics, roles, viewport, events, collected, mode,
                ))
            drain_events(events, collected)
            if pilot:
                visible_phase = phases[0]
                interval_events = [
                    event for event in collected
                    if visible_phase["startedAtMonotonic"] <= event.get("hostMonotonic", 0)
                    <= visible_phase["finishedAtMonotonic"]
                ]
                if not saw_automatic_action_return(interval_events):
                    raise ValueError("Pilot did not observe an automatic action and return to idle breathing; increase --pilot-visible-seconds")
            metadata = {
                "status": "complete",
                "pilot": pilot,
                "mode": mode,
                "scene": {
                    "viewport": list(viewport),
                    "dpr": initial.get("dpr"),
                    "image": initial.get("image"),
                    "policy": initial.get("policy"),
                },
                "initialWindow": state,
                "visibilityTransitions": [hidden_transition, restored_transition],
                "operatorTransitionSeconds": {
                    "hide": hidden_transition["observedAtMonotonic"] - visible_finished_at,
                    "restore": restored_transition["observedAtMonotonic"] - hidden_finished_at,
                },
                "visibilityDriverState": visibility_state,
                "pids": roles,
                "phases": phases,
                "events": collected,
            }
            write_json(result_path, metadata)
            return metadata
        except BaseException as error:
            save_incomplete_result(result_path, events, collected, phases, pilot, mode, error)
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def save_incomplete_result(path, events, collected, phases, pilot, mode, error):
    result = {
        "status": "incomplete",
        "pilot": pilot,
        "mode": mode,
        "phases": phases,
        "events": collected,
        "error": f"{type(error).__name__}: {error}",
    }
    try:
        drain_events(events, collected)
    except (RuntimeError, ValueError) as drain_error:
        result["eventDrainError"] = f"{type(drain_error).__name__}: {drain_error}"
    try:
        write_json(path, result)
    except (OSError, TypeError, ValueError) as write_error:
        print(f"Could not save partial sample {path}: {write_error}", file=sys.stderr)


def write_json(path, document):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(document, indent=2) + "\n")
    temporary.replace(path)


def host_metadata():
    displays = plistlib.loads(capture("/usr/sbin/system_profiler", "-xml", "SPDisplaysDataType"))
    return {
        "cpu": capture("/usr/sbin/sysctl", "-n", "machdep.cpu.brand_string").decode().strip(),
        "macOS": capture("/usr/bin/sw_vers", "-productVersion").decode().strip(),
        "macOSBuild": capture("/usr/bin/sw_vers", "-buildVersion").decode().strip(),
        "power": capture("/usr/bin/pmset", "-g", "batt").decode().splitlines()[0],
        "displays": [
            {key: display.get(key) for key in ("_spdisplays_pixels", "_spdisplays_resolution", "spdisplays_main")}
            for group in displays for gpu in group["_items"] for display in gpu.get("spdisplays_ndrvs", [])
        ],
    }


def validate_resume_metadata(recorded, current):
    for key in (
        "binarySha256", "bundleVersion", "scenario", "naturalProtocol", "pilotVisibleSeconds",
        "cpu", "macOS", "macOSBuild", "power", "displays", "hostVisibility",
    ):
        if recorded.get(key, False) != current.get(key, False):
            raise ValueError(f"Cannot resume with different {key}. Use the original conditions or a new output directory.")


def load_complete_case(path, mode, pilot, measure_interaction=True):
    if not path.exists():
        return None
    result = json.loads(path.read_text())
    if result.get("status") != "complete" or result.get("mode") != mode or result.get("pilot") != pilot:
        return None
    if not pilot and measure_interaction:
        review = next((phase for phase in result["phases"] if phase["name"] == "click-and-flip-review"), None)
        if review is None or review.get("visualReviewPassed") is not True:
            return None
        try:
            validate_interaction(review["events"], mode)
        except ValueError:
            return None
    return result


def preserve_attempt(output, case_names):
    existing = [output / name for name in case_names if (output / name).is_file()]
    if existing:
        attempt = output / "previous-attempts" / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        attempt.mkdir(parents=True)
        for path in existing:
            path.rename(attempt / path.name)


def case_conditions(result):
    return result["scene"], result["initialWindow"]["bounds"], set(result["pids"])


def run_natural_protocol(binary, output, helper, metrics, args, durations):
    pilot_durations = {**durations, "visible": args.pilot_visible_seconds, "hidden": 3, "restored": 3}
    for mode in ("raf", "waapi"):
        # The original launcher also wrote pilot-{mode}-{mode}.json while the pilot was running.
        pilot_path = output / f"pilot-{mode}.json"
        previous_path = output / f"pilot-{mode}-{mode}.json"
        if args.resume:
            if (load_complete_case(pilot_path, mode, True)
                    or load_complete_case(previous_path, mode, True)):
                print(f"Pilot {mode} already complete", flush=True)
                continue
            preserve_attempt(output, (pilot_path.name, previous_path.name, f"pilot-{mode}-{mode}.stderr.log",
                                      f"pilot-{mode}.stderr.log"))
        print(f"Pilot round {mode}", flush=True)
        launch_natural_case(binary, output, helper, metrics, "pilot", mode, pilot_durations,
                            args.transition_timeout, pilot=True, host_visibility=args.host_visibility)

    protocol_path = output / "protocol.json"
    if not protocol_path.exists():
        write_json(protocol_path, {"pilotComplete": True, "startedAt": datetime.now(timezone.utc).isoformat()})
        print("Pilot protocol captured an automatic action and complete hide/restore cycle.", flush=True)

    reference = None
    for round_number in range(1, args.rounds + 1):
        order = ("raf", "waapi") if round_number % 2 else ("waapi", "raf")
        summary_path = output / f"{round_number}-action-distribution.json"
        paired_results = {}
        if args.resume:
            paired_results = {
                mode: load_complete_case(output / f"{round_number}-{mode}.json", mode, False, not args.metrics_only)
                for mode in order
            }
        if paired_results and all(paired_results.values()) and (
            case_conditions(paired_results[order[0]]) == case_conditions(paired_results[order[1]])
            and reference in (None, case_conditions(paired_results[order[0]]))
        ):
            print(f"Formal round {round_number}/{args.rounds} already complete", flush=True)
            reference = case_conditions(paired_results[order[0]])
        else:
            preserve_attempt(output, (
                f"{round_number}-raf.json", f"{round_number}-waapi.json", summary_path.name,
                f"{round_number}-raf.stderr.log", f"{round_number}-waapi.stderr.log",
            ))
            paired_results = {}
            for mode in order:
                print(f"Formal round {round_number}/{args.rounds} {mode}", flush=True)
                result = launch_natural_case(binary, output, helper, metrics, round_number, mode,
                                             durations, args.transition_timeout, host_visibility=args.host_visibility,
                                             measure_interaction=not args.metrics_only)
                paired_results[mode] = result
                conditions = case_conditions(result)
                if reference is None:
                    reference = conditions
                elif conditions != reference:
                    raise ValueError("Scene, native window position or process scope changed between arms")
        pair = compare_action_distribution(paired_results["raf"], paired_results["waapi"])
        write_json(summary_path, {"round": round_number, **pair})
        if not pair["matched"]:
            print(pair["note"], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, required=True, help="Isolated experiment release .app bundle")
    parser.add_argument("--output-dir", type=Path, required=True, help="Directory for JSON, stderr logs and an isolated profile")
    parser.add_argument("--seconds", type=float, default=25, help="Duration per arm in seconds (default 25)")
    parser.add_argument("--rounds", type=int, default=3, help="Number of rotating rounds (default 3)")
    parser.add_argument("--scenario", choices=("legacy", "natural"), default="legacy",
                        help="Use the original bounded legacy sample or the natural-activity protocol")
    parser.add_argument("--host-visibility", action="store_true",
                        help="Trigger hide/show through the isolated release host probe")
    parser.add_argument("--metrics-only", action="store_true",
                        help="Collect performance intervals for a separate visual review")
    parser.add_argument("--resume", action="store_true",
                        help="Resume natural sampling with the original output directory and settings")
    parser.add_argument("--pilot-visible-seconds", type=float, default=120,
                        help="Visible natural activity duration for each pilot mode (default 120)")
    parser.add_argument("--visible-seconds", type=float, default=120,
                        help="Visible natural activity duration per formal mode (default 120)")
    parser.add_argument("--hidden-seconds", type=float, default=35,
                        help="Hidden interval duration per formal mode (default 35)")
    parser.add_argument("--restored-seconds", type=float, default=35,
                        help="Restored visible interval duration per formal mode (default 35)")
    parser.add_argument("--transition-timeout", type=float, default=180,
                        help="Maximum wait for scheduled activity or manual visibility transitions (default 180)")
    parser.add_argument("--viewport", type=int, nargs=2, default=(392, 512), metavar=("WIDTH", "HEIGHT"),
                        help="Expected logical desktop-pet viewport (default 392 512)")
    args = parser.parse_args()
    if sys.platform != "darwin" or args.rounds < 1:
        parser.error("Requires macOS and at least one round")
    if (args.resume or args.host_visibility or args.metrics_only) and args.scenario != "natural":
        parser.error("--resume, --host-visibility and --metrics-only require --scenario natural")
    durations = {
        "viewportWidth": args.viewport[0], "viewportHeight": args.viewport[1],
        "warmup": 10, "visible": args.visible_seconds, "hidden": args.hidden_seconds,
        "restored": args.restored_seconds,
    }
    if min(args.viewport) <= 0 or args.transition_timeout < 5:
        parser.error("Viewport dimensions must be positive and transition timeout at least 5 seconds")
    if args.scenario == "legacy" and not 2 <= args.seconds <= 300:
        parser.error("Legacy samples require 2–300 seconds per arm")
    if args.scenario == "natural" and min(
        args.pilot_visible_seconds, args.visible_seconds, args.hidden_seconds,
        args.restored_seconds,
    ) < 2:
        parser.error("Natural protocol phases must be at least 2 seconds")

    app = args.app.resolve()
    bundle = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if bundle["CFBundleIdentifier"] != BUNDLE_ID:
        parser.error(f"Expected a release experiment app with identifier {BUNDLE_ID}")
    binary = app / "Contents/MacOS" / bundle["CFBundleExecutable"]
    existing = subprocess.run(["/usr/bin/pgrep", "-f", f"^{re.escape(str(binary))}$"], capture_output=True, text=True)
    if existing.returncode == 0:
        parser.error("Close the experiment app before starting a sample")

    output = args.output_dir.resolve()
    with binary.open("rb") as executable:
        sha256 = hashlib.file_digest(executable, "sha256").hexdigest()
    metadata = {
        **host_metadata(),
        "runStartedAt": datetime.now(timezone.utc).isoformat(),
        "binarySha256": sha256,
        "bundleVersion": bundle["CFBundleShortVersionString"],
        "scenario": args.scenario,
        "hostVisibility": args.host_visibility,
        "targetSeconds": args.seconds if args.scenario == "legacy" else None,
        "naturalProtocol": durations if args.scenario == "natural" else None,
        "pilotVisibleSeconds": args.pilot_visible_seconds if args.scenario == "natural" else None,
        "transitionTimeoutSeconds": args.transition_timeout if args.scenario == "natural" else None,
    }
    metadata_path = output / "metadata.json"
    if args.resume:
        if not metadata_path.is_file() or not (output / "profile").is_dir():
            parser.error("--resume requires metadata.json and the original isolated profile")
        try:
            validate_resume_metadata(json.loads(metadata_path.read_text()), metadata)
        except (OSError, ValueError) as error:
            parser.error(str(error))
    else:
        output.mkdir(parents=True)
        (output / "profile").mkdir()
        write_json(metadata_path, metadata)

    with (output / ".sampler.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("A sampler is already using this output directory")
        helper = output / "window-probe"
        subprocess.run([
            "/usr/bin/clang", "-fobjc-arc", "-framework", "CoreGraphics", "-framework", "Foundation",
            Path(__file__).with_name("sample-mac-idle-breathing-window.m"), "-o", helper,
        ], check=True)
        metrics = ProcessMetrics()
        if args.scenario == "natural":
            run_natural_protocol(binary, output, helper, metrics, args, durations)
        else:
            run_legacy_protocol(binary, output, helper, metrics, args.rounds, args.seconds)


def run_legacy_protocol(binary, output, helper, metrics, rounds, seconds):
    reference = None
    for index in range(rounds):
        rotation = index % len(MODES)
        for mode in MODES[rotation:] + MODES[:rotation]:
            print(f"Round {index + 1}/{rounds} {mode}", flush=True)
            result = run_case(binary, output, helper, metrics, index + 1, mode, seconds)
            (output / f"{index + 1}-{mode}.json").write_text(json.dumps(result, indent=2) + "\n")
            conditions = (result["scene"], result["windowBounds"], set(result["pids"]))
            if reference is None:
                reference = conditions
            elif conditions != reference:
                raise ValueError("Scene, native window position or process scope changed between arms")


if __name__ == "__main__":
    main()
