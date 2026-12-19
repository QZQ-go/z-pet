#!/usr/bin/env python3
"""Sample idle breathing drivers under legacy or natural macOS desktop use.

The legacy timed protocol compares idle breathing arms across isolated macOS
release builds. The legacy WebView build serves rAF, WAAPI and frozen arms.
ZP-2026-0213 additionally serves rAF at a 30 FPS write cap. The NSH pet spike
optionally adds its native breathing arm. The natural protocol samples rAF and
WAAPI during free desktop activity with real hide and restore transitions.

Sample JSON carries processCpuEnergyProxyNjPerSecond, based on macOS
proc_pid_rusage(RUSAGE_INFO_V6). It is a process CPU-energy proxy only. It does
not include or represent GPU energy, WindowServer attribution, or total system
power. Per-role intervals can be null when the OS does not expose the counter."""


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
from statistics import mean, median
import subprocess
import sys
from threading import Thread
import time

PREFIX = "ZPET_IDLE_BREATHING "
WEBKIT = ("WebContent", "GPU", "Networking")
SCENE_FIELDS = ("viewport", "dpr", "image", "policy")
RATE_FIELDS = ("cpuMs", "interruptWakeups", "packageIdleWakeups")
RUSAGE_INFO_V0 = 0
RUSAGE_INFO_V6 = 6
# Each engine serves one release .app bundle and the arms it can run. `renderer`
# is the renderer the arm must report; None means the arm's own name, except
# `raf30`, which is reported as `raf` with a separate 30 FPS cap.
ENGINES = {
    "nsh": {
        "bundleId": "com.qzq.zpet.nsh.spike",
        "modes": ("nsh-static", "nsh-breathing"),
        "renderer": "nsh",
        "option": "--nsh-app",
    },
    "nsh-host": {
        "bundleId": None,
        "modes": ("nsh-static", "nsh-breathing"),
        "renderer": "nsh",
        "option": "--nsh-host-app",
    },
    "webkit": {
        "bundleId": "com.qzq.zpet.idle-breathing-experiment",
        "modes": ("raf", "waapi", "frozen"),
        "renderer": None,
        "option": "--app",
    },
    "zp0213": {
        "bundleId": "com.qzq.zpet.zp0213.webview",
        "modes": ("raf", "raf30", "waapi", "frozen"),
        "renderer": None,
        "option": "--zp0213-app",
    },
}
ARM_ORDER = ("nsh-static", "nsh-breathing", "raf", "raf30", "waapi", "frozen")
ATTEMPTS = 3
# ZP-2026-0215 lifecycle scenario: one bundle per launch, phases driven through the
# trial stdin control, with the host's own WebView ledger as the transition signal.
LIFECYCLE_ARMS = {
    "nsh-host": ("nsh-breathing", "nsh-static", "nsh-breathing-nohit", "nsh-static-nohit"),
    "zp0213": ("raf", "raf-frozen"),
    "webkit": ("waapi", "waapi-frozen"),
}
# The WebView experiment accepts four driver names; the static arms only differ
# by bundle, so the arm name says which one and the environment gets the driver.
LIFECYCLE_ENV_MODE = {"raf-frozen": "frozen", "waapi-frozen": "frozen"}
NO_HIT_SUFFIX = "-nohit"
# A frozen pose or a disabled hit poll cannot change at runtime: one visible interval.
LIFECYCLE_VISIBLE_ONLY = frozenset({"nsh-static", "nsh-breathing-nohit", "nsh-static-nohit",
                                    "raf-frozen", "waapi-frozen"})
# (subject, reference) arms measured under the same protocol; deltas are per round.
LIFECYCLE_PAIRS = (
    ("nsh-breathing", "raf"), ("nsh-breathing", "waapi"),
    ("nsh-breathing", "nsh-breathing-nohit"), ("nsh-static", "nsh-static-nohit"),
)
LIFECYCLE_METRICS = ("cpuMs", "interruptWakeups", "packageIdleWakeups", "footprintBytes")
LIFECYCLE_WARMUP_SECONDS = 10
OVERLAY_STAGE_SIZE = (320, 440)
OVERLAY_STAGE_BOTTOM_INSET = 36
TRIAL_PREFIXES = ("ZPET_IDLE_BREATHING", "ZPET_WEBVIEW_LEDGER", "ZPET_TRIAL", "ZPET_NSH_HOST")
LEDGER_FIELDS = ("created", "destroyed", "live", "registryLive", "nativeWebviews", "firstToolWindowRequestMs")


def expected_renderer(mode):
    """The raf30 arm uses the rAF driver with a 30 fps write cap."""
    return "raf" if mode == "raf30" else mode


def process_energy_rates(initial_rows, final_rows, duration):
    rates = {}
    for role, final in final_rows.items():
        initial = initial_rows[role]
        start = initial.get("processCpuEnergyProxyNj")
        end = final.get("processCpuEnergyProxyNj")
        rates[role] = (
            (end - start) / duration
            if isinstance(start, int) and isinstance(end, int) and end >= start and duration > 0
            else None
        )
    available = [rate for rate in rates.values() if rate is not None]
    return rates, (sum(available) if available and len(available) == len(rates) else None)


class Perturbed(ValueError):
    """Desktop activity disturbed a sample, so the arm has to be sampled again."""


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


class RusageV6(Rusage):
    # sys/resource.h extends V0 with 30 counters before ri_energy_nj
    # and 15 after it (including reserved fields). The full buffer is
    # required by proc_pid_rusage, even though we only need the energy.
    _fields_ = [
        ("v1_through_pcycles", ctypes.c_uint64 * 30),
        ("energy_nj", ctypes.c_uint64),
        ("remaining", ctypes.c_uint64 * 15),
    ]


SYSTEM_PATHS = ("/System/", "/usr/", "/bin/")


def belongs_to_app(host_pid, pid, parent, path, parents):
    """The host, anything it spawned and Apple services started on its behalf are the
    app's. Anything else in the same responsibility scope belongs to whoever launched
    the host: a terminal, an Agent harness or a helper server that harness started."""
    if pid == host_pid:
        return True
    ancestor, hops = parent, 0
    while ancestor > 1 and hops < 64:
        if ancestor == host_pid:
            return True
        ancestor = parents.get(ancestor, 0)
        hops += 1
    return parent == 1 and path.startswith(SYSTEM_PATHS)


class ProcessMetrics:
    def __init__(self):
        self.lib = ctypes.CDLL(None, use_errno=True)
        self.lib.proc_pid_rusage.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_void_p)
        self.lib.responsibility_get_pid_responsible_for_pid.argtypes = (ctypes.c_int,)
        timebase = (ctypes.c_uint32 * 2)()
        if self.lib.mach_timebase_info(ctypes.byref(timebase)) != 0:
            raise RuntimeError("mach_timebase_info failed")
        self.timebase = timebase[0] / timebase[1]
        self.existing = set()
        self.foreign = {}

    def attribution(self):
        # pid -> (parent pid, executable name, process macOS holds responsible for it,
        # executable path)
        rows = {}
        for row in capture("/bin/ps", "-ax", "-o", "pid=,ppid=,comm=").decode().splitlines():
            fields = row.split(maxsplit=2)
            if len(fields) == 3:
                pid = int(fields[0])
                responsible = self.lib.responsibility_get_pid_responsible_for_pid(pid)
                rows[pid] = (int(fields[1]), Path(fields[2]).name, responsible, fields[2])
        return rows

    def before_launch(self):
        self.existing = set(self.attribution())
        self.foreign = {}

    def select(self, host_pid, webkit, allow_multiple=False, require_webcontent=True):
        # Account for every process macOS assigns to this app after launch.
        # WebKit roles stay explicit, other helpers get a stable per-process
        # role, and a native host is rejected if WebKit appears at all.
        attribution = self.attribution()
        owner = attribution[host_pid][2]
        parents = {pid: row[0] for pid, row in attribution.items()}
        roles = {"host": host_pid}
        process_rows = []
        webkit_pids = {}
        for pid, (parent, executable, responsible, path) in attribution.items():
            if pid == host_pid or pid in self.existing or responsible not in (host_pid, owner):
                continue
            # The sampler's own probes (ps, iostat, the window helper) share this
            # responsibility scope; nothing that belongs to the app has it as parent.
            if parent == os.getpid():
                continue
            if not belongs_to_app(host_pid, pid, parent, path, parents):
                if pid not in self.foreign:
                    print(f"  ignoring {executable} ({pid}): inside the host's responsibility "
                          "scope but started by neither the host nor the system", flush=True)
                self.foreign[pid] = executable
                continue
            if not executable.startswith("com.apple.WebKit."):
                process_rows.append((pid, executable))
                continue
            role = executable.removeprefix("com.apple.WebKit.")
            if role not in WEBKIT:
                raise ValueError(f"Unexpected WebKit process {executable} for host {host_pid}")
            if not webkit:
                raise ValueError(f"The native host {host_pid} owns WebKit process {executable}")
            webkit_pids.setdefault(role, []).append(pid)
        for role, pids in webkit_pids.items():
            if len(pids) > 1 and not allow_multiple:
                raise RuntimeError(f"Multiple WebKit {role} processes assigned to {host_pid}")
            # `WebContent`, then `WebContent:2`... while a closed window's process exits.
            roles.update(zip([role] + [f"{role}:{index}" for index in range(2, len(pids) + 1)], pids))
        helper_counts = {}
        for _, executable in process_rows:
            name = Path(executable).name
            helper_counts[name] = helper_counts.get(name, 0) + 1
        helper_indices = {}
        for pid, executable in process_rows:
            name = Path(executable).name
            helper_indices[name] = helper_indices.get(name, 0) + 1
            suffix = f":{helper_indices[name]}" if helper_counts[name] > 1 else ""
            roles[f"helper:{name}{suffix}"] = pid
        # After the last WebView closes, WebKit keeps its GPU and Networking
        # processes for a while: callers that expect that state relax this.
        if webkit and require_webcontent and "WebContent" not in roles:
            raise RuntimeError(f"WebKit WebContent process not found for {host_pid}")
        return roles

    def children(self, host_pid):
        return sorted(executable for parent, executable, _, _ in self.attribution().values()
                      if parent == host_pid)

    def snapshot(self, roles):
        rows = {}
        for role, pid in roles.items():
            metrics = RusageV6()
            energy_nj = None
            if self.lib.proc_pid_rusage(pid, RUSAGE_INFO_V6, ctypes.byref(metrics)) == 0:
                energy_nj = metrics.energy_nj
            elif self.lib.proc_pid_rusage(pid, RUSAGE_INFO_V0, ctypes.byref(metrics)) != 0:
                raise OSError(ctypes.get_errno(), f"proc_pid_rusage failed for {role} ({pid})")
            rows[role] = {
                "startTime": metrics.start_time,
                "cpuMs": (metrics.user_time + metrics.system_time) * self.timebase / 1_000_000,
                "interruptWakeups": metrics.interrupt_wakeups,
                "packageIdleWakeups": metrics.package_idle_wakeups,
                "physFootprint": metrics.physical_footprint,
                "processCpuEnergyProxyNj": energy_nj,
            }
        return time.monotonic(), rows


def capture(*args):
    return subprocess.check_output(args, timeout=10)


def start_load_probe(seconds):
    # `iostat` reports whole-machine CPU use over one interval as `us sy id`. The
    # arms must not see different load, so every sample records it.
    return subprocess.Popen(
        ["/usr/sbin/iostat", "-C", "-w", str(int(seconds) + 1), "-c", "2"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    )


def load_busy_percent(probe):
    report = probe.communicate(timeout=int(probe.args[3]) + 10)[0].splitlines()
    user, system, _ = (float(value) for value in report[-1].split()[-6:-3])
    return user + system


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


def user_idle_seconds():
    # Seconds since the last keyboard, mouse or trackpad event reached the system.
    output = capture("/usr/sbin/ioreg", "-c", "IOHIDSystem").decode()
    readings = [int(value) for value in re.findall(r'"HIDIdleTime" = (\d+)', output)]
    return max(readings) / 1_000_000_000 if readings else None


def window_state(helper, pid, viewport):
    geometry = json.loads(capture(helper, str(pid)))
    if geometry["displayAsleep"]:
        # A sleeping display stops compositing and leaves only a fraction of the
        # cost of a visible window.
        raise Perturbed("The display went to sleep during the sample")
    matches = [
        window
        for window in geometry["windows"]
        if abs(window["bounds"]["Width"] - viewport[0]) < 2
        and abs(window["bounds"]["Height"] - viewport[1]) < 2
    ]
    if len(matches) != 1:
        raise ValueError("Expected one desktop pet window with the sampled viewport")
    return {**matches[0], "cursor": geometry["cursor"]}


def cursor_inside_window(window):
    bounds = window["bounds"]
    x, y = window["cursor"]
    return (
        bounds["X"] <= x < bounds["X"] + bounds["Width"]
        and bounds["Y"] <= y < bounds["Y"] + bounds["Height"]
    )


def cursor_inside_stage(window, stage):
    x, y, width, height = stage
    bounds, cursor = window["bounds"], window["cursor"]
    return (
        bounds["X"] + x <= cursor[0] < bounds["X"] + x + width
        and bounds["Y"] + y <= cursor[1] < bounds["Y"] + y + height
    )


def visible_window(helper, pid, viewport, stage=None):
    window = window_state(helper, pid, viewport)
    if not window["onscreen"]:
        raise ValueError("The desktop pet window is hidden during a visible-only sample")
    bounds = window["bounds"]
    cursor = window["cursor"]
    if stage is None:
        pointer_hits_pet = cursor_inside_window(window)
    else:
        x, y, width, height = stage
        pointer_hits_pet = (
            bounds["X"] + x <= cursor[0] < bounds["X"] + x + width
            and bounds["Y"] + y <= cursor[1] < bounds["Y"] + y + height
        )
    if pointer_hits_pet:
        raise Perturbed("The pointer entered the sampled desktop pet window")
    return bounds



def process_cputime_ms(pid):
    # Cumulative CPU time of any process; unlike proc_pid_rusage this reads other
    # users' processes too.
    text = capture("/bin/ps", "-p", str(pid), "-o", "cputime=").decode().strip()
    seconds = 0.0
    for part in text.split(":"):  # [[[hours:]minutes:]seconds.hundredths
        seconds = seconds * 60 + float(part)
    return seconds * 1000


def window_server_ms():
    found = subprocess.run(["/usr/bin/pgrep", "-x", "WindowServer"], capture_output=True, text=True)
    return process_cputime_ms(found.stdout.split()[0]) if found.stdout.split() else None


def read_samples(stdout, events):
    for line in stdout:
        if line.startswith(PREFIX):
            events.put((time.monotonic(), line.removeprefix(PREFIX)))
    events.put(None)


def receive_sample(events, timeout, phase, mode, renderer):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            item = events.get(timeout=max(0, deadline - time.monotonic()))
        except Empty:
            break
        if item is None:
            raise RuntimeError("Experiment app exited before producing both snapshots")
        if isinstance(item, tuple) and len(item) == 2:
            received_at, payload = item
        else:
            received_at, payload = time.monotonic(), item
        try:
            sample = json.loads(payload)
        except (TypeError, json.JSONDecodeError) as error:
            raise ValueError(f"Invalid experiment sample: {payload}") from error
        if "phase" not in sample:
            continue
        sample["hostMonotonic"] = received_at
        if (sample.get("phase") != phase or sample.get("mode") != mode or sample.get("renderer") != renderer
                or not sample.get("active") or not sample.get("visible") or not sample.get("image")):
            raise ValueError(f"Expected an active, visible {mode} {phase} snapshot, got {sample}")
        return sample
    if phase == "end":
        return None
    raise TimeoutError("No start snapshot. Check the experiment build and its stderr log.") from None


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


def sample_processes(proc, helper, metrics, mode, seconds, webkit, renderer, overlay_viewport=None):
    events = Queue()
    Thread(target=read_samples, args=(proc.stdout, events), daemon=True).start()
    begin = receive_sample(events, 25, "start", mode, renderer)
    fields = SCENE_FIELDS
    if overlay_viewport is not None:
        fields += ("stage",)
        validate_overlay(begin, overlay_viewport, mode)
    roles = metrics.select(proc.pid, webkit)
    children = metrics.children(proc.pid)
    initial_time, initial_rows = metrics.snapshot(roles)
    window_server = window_server_ms()
    stage = begin.get("stage") if overlay_viewport is not None else None
    bounds = visible_window(helper, proc.pid, begin["viewport"], stage)
    load_probe = start_load_probe(seconds)
    idle_time, idle_before = time.monotonic(), user_idle_seconds()

    deadline = initial_time + seconds + 10
    gpu = []
    end = None
    while end is None:
        if time.monotonic() > deadline:
            raise TimeoutError("No end snapshot")
        if visible_window(helper, proc.pid, begin["viewport"], stage) != bounds:
            raise Perturbed("The desktop pet window moved during the sample")
        gpu.append(gpu_snapshot())
        end = receive_sample(events, 1, "end", mode, renderer)
        idle_elapsed = time.monotonic() - idle_time
        idle_after = user_idle_seconds() if end is not None else None

    final_time, final_rows = metrics.snapshot(roles)
    # WindowServer CPU covers the entire desktop, including other applications.
    final_window_server = window_server_ms()
    window_server_rate = None
    if window_server is not None and final_window_server is not None:
        window_server_rate = (final_window_server - window_server) / (time.monotonic() - initial_time)
    busy_percent = load_busy_percent(load_probe)
    final_roles = metrics.select(proc.pid, webkit)
    if final_roles != roles:
        raise ValueError(
            f"Process membership changed during the sample: {sorted(roles)} became {sorted(final_roles)}")
    if visible_window(helper, proc.pid, begin["viewport"], stage) != bounds:
        raise Perturbed("The desktop pet window moved during the sample")
    if begin["starts"] != end["starts"]:
        raise Perturbed("Idle breathing was interrupted")
    if any(begin[key] != end[key] for key in fields):
        raise ValueError("Scene metadata changed during the sample")
    # With a work-area overlay, unrelated applications can still receive
    # input. Label this condition and keep rejecting moves over the actor.
    desktop_input = idle_after < idle_elapsed if idle_after is not None and idle_before is not None else None
    if desktop_input and overlay_viewport is None:
        raise Perturbed("User input reached the desktop during the sample")

    app_duration = (end["timestampMs"] - begin["timestampMs"]) / 1000
    os_duration = final_time - initial_time
    if abs(app_duration - seconds) > 1 or abs(app_duration - os_duration) > 1:
        raise ValueError(f"Sample timing deviated from target ({app_duration:.3f}s app, {os_duration:.3f}s OS)")

    rates = {}
    for role, final in final_rows.items():
        initial = initial_rows[role]
        if final["startTime"] != initial["startTime"]:
            raise ValueError(f"{role} restarted during the sample")
        rates[role] = {key: (final[key] - initial[key]) / os_duration for key in RATE_FIELDS}

    scene = {key: begin[key] for key in fields}
    gpu_values = [value for value in gpu if value is not None]
    energy_rates, total_energy_rate = process_energy_rates(initial_rows, final_rows, os_duration)
    return {
        "mode": mode, "scene": scene, "windowBounds": bounds, "pids": roles,
        "childProcesses": children,
        "appSeconds": app_duration, "processSeconds": os_duration,
        "callbacksPerSecond": (end["callbacks"] - begin["callbacks"]) / app_duration if webkit else None,
        "styleWritesPerSecond": (end["styleWrites"] - begin["styleWrites"]) / app_duration if webkit else None,
        "processPerSecond": rates,
        "processCpuEnergyProxyNjPerSecond": energy_rates,
        "totalProcessCpuEnergyProxyNjPerSecond": total_energy_rate,
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in RATE_FIELDS},
        "footprintBytes": {role: final["physFootprint"] for role, final in final_rows.items()},
        "totalFootprintBytes": sum(final["physFootprint"] for final in final_rows.values()),
        "systemBusyPercent": busy_percent, "desktopInputObserved": desktop_input,
        "windowServerCpuMsPerSecond": window_server_rate,
        "gpuDevicePercent": gpu,
        "gpuDevicePercentMean": mean(gpu_values) if gpu_values else None,
        "appSnapshots": [begin, end],
        "rawProcessCounters": [initial_rows, final_rows],
    }


def run_case(binary, output, helper, metrics, round_number, mode, seconds, webkit, renderer, attempt, engine, overlay_viewport=None):
    profile = output / "profile"
    env = {
        **os.environ,
        "ZPET_PROFILE_HOME": str(profile),
        "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
        "ZPET_CHAT_DIAGNOSTICS": "off",
        "ZPET_IDLE_BREATHING_MODE": mode,
        "ZPET_IDLE_BREATHING_SAMPLE_MS": str(round(seconds * 1000)),
    }
    if engine == "zp0213":
        env["ZPET_PET_WINDOW_MODE"] = "single-display-overlay"
    else:
        env.pop("ZPET_PET_WINDOW_MODE", None)
    if engine == "nsh" and overlay_viewport is not None:
        env["ZPET_NSH_OVERLAY"] = "1"
    else:
        env.pop("ZPET_NSH_OVERLAY", None)
    if engine == "nsh-host":
        env["ZPET_NSH_PET_HOST"] = "1"
        env["ZPET_NSH_OVERLAY"] = "1"
    else:
        env.pop("ZPET_NSH_PET_HOST", None)
    if engine == "zp0213" and mode == "raf30":
        env["ZPET_IDLE_BREATHING_FPS"] = "30"
    else:
        env.pop("ZPET_IDLE_BREATHING_FPS", None)
    # Use the host's current macOS power setting and verify the effective policy each time.
    env.pop("Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE", None)
    suffix = "" if attempt == 1 else f".attempt{attempt}"
    stderr = output / f"{round_number}-{mode}{suffix}.stderr.log"
    metrics.before_launch()
    with stderr.open("w") as log, subprocess.Popen(
        [binary], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=log, text=True,
    ) as proc:
        try:
            return sample_processes(proc, helper, metrics, mode, seconds, webkit, renderer, overlay_viewport)
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def run_arm(app, apps, output, helper, metrics, round_number, mode, seconds):
    perturbed = output / "perturbed.jsonl"
    for attempt in range(1, ATTEMPTS + 1):
        # Only the sampled app may run, so quit every compared bundle first.
        for other in apps.values():
            assert_closed(other["running"], f"Close {other['name']} before each sample")
        try:
            return run_case(
                app["binary"], output, helper, metrics, round_number, mode, seconds,
                app["webkit"], app["renderer"] or expected_renderer(mode), attempt, app["name"],
                app.get("overlayViewport"),
            )
        except Perturbed as error:
            with perturbed.open("a") as log:
                log.write(json.dumps({
                    "round": round_number, "mode": mode, "attempt": attempt, "error": str(error),
                }) + "\n")
            if attempt == ATTEMPTS:
                raise
            print(f"  {mode} attempt {attempt} perturbed: {error}; sampling it again", flush=True)


def assert_closed(patterns, message):
    # A full path is matched against the whole command line, a bare name against the process name.
    for pattern in patterns:
        options = ["-f"] if "/" in pattern else []
        if subprocess.run(["/usr/bin/pgrep", *options, "-x", pattern], capture_output=True).returncode == 0:
            raise ValueError(message)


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


def wait_for_window_state(proc, helper, viewport, visible, events, collected, timeout, mode=None,
                         drain=None):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("Experiment app exited while waiting for a window state")
        (drain or drain_events)(events, collected)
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


def summarize_phase(proc, helper, metrics, roles, mode, phase_name, seconds, visible, viewport,
                    events, collected, check_cursor=True, stage=None, drain=None,
                    activity=True, retry_perturbations=False, select_multiple=False):
    initial_time, initial_rows = metrics.snapshot(roles)
    perturbed = Perturbed if retry_perturbations else ValueError
    counters = [{"monotonic": initial_time, "processes": initial_rows}]
    gpu = []
    bounds = None
    deadline = initial_time + seconds

    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"Experiment app exited during {phase_name}")
        (drain or drain_events)(events, collected)
        state = window_state(helper, proc.pid, viewport)
        if state["onscreen"] != visible:
            raise perturbed(f"The desktop pet visibility changed during {phase_name}")
        bounds = state["bounds"]
        pointer_on_pet = cursor_inside_stage(state, stage) if stage else cursor_inside_window(state)
        if visible and check_cursor and pointer_on_pet:
            raise perturbed(f"The pointer entered the desktop pet window during {phase_name}")
        now = time.monotonic()
        if now - counters[-1]["monotonic"] >= 0.9:
            counter_time, rows = metrics.snapshot(roles)
            counters.append({"monotonic": counter_time, "processes": rows})
            gpu.append({"monotonic": counter_time, "devicePercent": gpu_snapshot()})
        time.sleep(min(0.25, max(0, deadline - now)))

    (drain or drain_events)(events, collected)
    final_time, final_rows = metrics.snapshot(roles)
    counters.append({"monotonic": final_time, "processes": final_rows})
    # A native host without WebViews must stay without one for the whole phase.
    # A native host without WebViews must stay without one for the whole phase.
    final_roles = metrics.select(proc.pid, True, select_multiple,
                                 require_webcontent="WebContent" in roles)
    if final_roles != roles:
        raise ValueError(
            f"WebKit process membership changed during {phase_name}: {sorted(roles)} became {sorted(final_roles)}")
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
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in rates["host"]},
        "gpuDevicePercent": gpu,
        "gpuDevicePercentMean": mean(gpu_values) if gpu_values else None,
        "activitySegments": activity_segments(collected, initial_time, final_time) if activity else [],
        "automaticActions": summarize_automatic_actions(collected, initial_time, final_time) if activity else [],
        "totalFootprintBytes": sum(row["physFootprint"] for row in final_rows.values()),
        "processCpuEnergyProxyNjPerSecond": process_energy_rates(initial_rows, final_rows, duration)[0],
        "totalProcessCpuEnergyProxyNjPerSecond": process_energy_rates(initial_rows, final_rows, duration)[1],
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
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in rates["host"]},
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
            roles = metrics.select(proc.pid, True)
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
            hidden_transition["hidePath"] = "shell-presence-stdin" if host_visibility else "operator"
            phases.append(summarize_phase(
                proc, helper, metrics, roles, mode, "hidden", durations["hidden"], False, viewport,
                events, collected, check_cursor=False,
            ))

            hidden_finished_at = phases[-1]["finishedAtMonotonic"]
            if host_visibility:
                print("Hidden interval complete. Showing through the shell presence action.", flush=True)
                proc.stdin.write("show\n")
                proc.stdin.flush()
            else:
                print("Hidden interval complete. Restore the pet from the menu bar.", flush=True)
            restored_transition = wait_for_window_state(
                proc, helper, viewport, True, events, collected, transition_timeout,
            )
            restored_transition["recoveryPath"] = "shell-presence-stdin" if host_visibility else "operator"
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


def load_app(path, engine, parser):
    spec = ENGINES[engine]
    app = path.resolve()
    bundle = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    bundle_id_matches = (
        re.fullmatch(r"com\.qzq\.zpet\.nsh\.release\.[a-f0-9]{10}", bundle["CFBundleIdentifier"])
        if engine == "nsh-host"
        else bundle["CFBundleIdentifier"] == spec["bundleId"]
    )
    if not bundle_id_matches:
        parser.error(f"{spec['option']} must point at {spec['bundleId']}, got {bundle['CFBundleIdentifier']}")
    binary = app / "Contents/MacOS" / bundle["CFBundleExecutable"]
    # The native spike is also refused under any other path, because macOS reuses
    # a running process for the same bundle identifier.
    running = [str(binary), binary.name] if engine in ("nsh", "nsh-host") else [str(binary)]
    with binary.open("rb") as executable:
        sha256 = hashlib.file_digest(executable, "sha256").hexdigest()
    return {
        "name": engine, "webkit": engine in ("webkit", "zp0213"), "renderer": spec["renderer"],
        "binary": binary, "running": running, "sha256": sha256,
        "path": str(app), "bundleVersion": bundle["CFBundleShortVersionString"],
    }


def validate_resume_metadata(recorded, current):
    for key in (
        "binarySha256", "bundleVersion", "scenario", "naturalProtocol", "pilotVisibleSeconds",
        "cpu", "macOS", "macOSBuild", "power", "displays", "hostVisibility",
        "targetSeconds", "lifecycle",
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


def validate_overlay(sample, viewport, mode):
    if list(viewport) != sample["viewport"]:
        raise ValueError(f"Expected overlay viewport {viewport}, got {sample['viewport']}")
    stage = sample.get("stage")
    if not (isinstance(stage, list) and len(stage) == 4
            and all(isinstance(v, (int, float)) for v in stage)):
        raise ValueError("Expected overlay stage [x,y,width,height]")
    x, y, width, height = stage
    if not (0 <= x < x + width <= viewport[0] and 0 <= y < y + height <= viewport[1]):
        raise ValueError("Overlay stage does not fit the sampled viewport")
    expected_fps = 30 if mode == "raf30" else 60
    if sample["policy"].get("targetFps") != expected_fps:
        raise ValueError(f"Expected {expected_fps} FPS policy for {mode}")


def overlay_conditions(result, cross_engine=False):
    # Snapshot validation has already checked the target for each arm.
    scene = dict(result["scene"])
    scene["policy"] = {k: v for k, v in scene["policy"].items() if k != "targetFps"}
    if cross_engine:
        # Asset URLs are different for bundled NSH and Tauri resources.
        scene["image"] = {k: scene["image"][k] for k in ("width", "height")}
    stage = scene.pop("stage")
    return scene, result["windowBounds"], stage


def compare_overlay(reference, current):
    if current[:2] != reference[:2] or any(abs(a - b) > 1 for a, b in zip(current[2], reference[2])):
        raise ValueError("Overlay scene, window or pet geometry changed between arms")


def product_scene_signature(scene):
    """Scene facts that remain matched between the small-window A and overlay C arms."""
    policy = dict(scene["policy"])
    policy.pop("targetFps", None)
    image = scene["image"]
    return scene["dpr"], (image["width"], image["height"]), policy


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


def overlay_stage(viewport):
    """Subject rectangle of a work-area overlay: centered, 36 points above the bottom."""
    width, height = viewport
    stage_width, stage_height = OVERLAY_STAGE_SIZE
    return (
        max((width - stage_width) / 2, 0), max(height - stage_height - OVERLAY_STAGE_BOTTOM_INSET, 0),
        stage_width, stage_height,
    )


def read_trial_output(stdout, events):
    # (monotonic, prefix, payload) per trial line; None marks the end of the stream.
    for line in stdout:
        for prefix in TRIAL_PREFIXES:
            if line.startswith(prefix + " "):
                try:
                    payload = json.loads(line[len(prefix) + 1:])
                except json.JSONDecodeError:
                    continue
                events.put((time.monotonic(), prefix, payload))
                break
    events.put(None)


def drain_trial_events(events, collected):
    while True:
        try:
            item = events.get_nowait()
        except Empty:
            return
        if item is None:
            raise RuntimeError("The host closed stdout before the lifecycle scenario completed")
        collected.append(item)


def wait_for_event(proc, events, collected, start, predicate, timeout, what):
    deadline = time.monotonic() + timeout
    while True:
        for index in range(start, len(collected)):
            _, kind, payload = collected[index]
            if predicate(kind, payload):
                return collected[index]
        if proc.poll() is not None:
            raise RuntimeError(f"The host exited while waiting for {what}")
        if time.monotonic() >= deadline:
            raise TimeoutError(f"Timed out waiting for {what}")
        try:
            item = events.get(timeout=0.25)
        except Empty:
            continue
        if item is None:
            raise RuntimeError(f"The host closed stdout while waiting for {what}")
        collected.append(item)


def control(proc, events, collected, command, timeout=20):
    """One trial stdin command; returns once the host confirms it on the main thread."""
    start = len(collected)
    proc.stdin.write(f"{command}\n")
    proc.stdin.flush()
    _, _, action = wait_for_event(
        proc, events, collected, start,
        lambda kind, payload: kind == "ZPET_TRIAL" and payload.get("event") == "action"
        and payload.get("action") == command,
        timeout, f"the {command} acknowledgement",
    )
    if action.get("ok") is not True:
        raise ValueError(f"Trial control {command} failed: {action.get('error')}")
    return action


def ledger_checkpoint(proc, events, collected):
    """The host's own WebView counts right now; also proves the control path is alive."""
    start = len(collected)
    control(proc, events, collected, "ledger")
    _, _, checkpoint = wait_for_event(
        proc, events, collected, start,
        lambda kind, payload: kind == "ZPET_WEBVIEW_LEDGER" and payload.get("event") == "checkpoint"
        and payload.get("reason") == "request",
        20, "a ledger checkpoint",
    )
    return {key: checkpoint.get(key) for key in LEDGER_FIELDS}


def lifecycle_env(engine, mode, profile):
    env = {
        **os.environ,
        "ZPET_PROFILE_HOME": str(profile),
        "ZPET_CREDENTIALS_FILE": str(profile / "credentials.json"),
        "ZPET_CHAT_DIAGNOSTICS": "off",
        "ZPET_IDLE_BREATHING_MODE": LIFECYCLE_ENV_MODE.get(mode, mode),
        "ZPET_TRIAL_HOST_CONTROL": "1",
        "ZPET_WEBVIEW_LEDGER": "1",
    }
    for name in (
        "ZPET_IDLE_BREATHING_SAMPLE_MS", "ZPET_IDLE_BREATHING_FPS", "ZPET_IDLE_BREATHING_HOST_CONTROL",
        "Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE", "ZPET_DEV_OPEN_CHAT",
        "ZPET_NSH_FAULT", "ZPET_NSH_FAULT_DELAY_MS", "ZPET_NSH_FAULT_STALL_MS",
    ):
        env.pop(name, None)
    if engine == "zp0213":
        env["ZPET_PET_WINDOW_MODE"] = "single-display-overlay"
    else:
        env.pop("ZPET_PET_WINDOW_MODE", None)
    if engine == "nsh-host":
        env["ZPET_NSH_PET_HOST"] = env["ZPET_NSH_OVERLAY"] = "1"
    else:
        env.pop("ZPET_NSH_PET_HOST", None)
        env.pop("ZPET_NSH_OVERLAY", None)
    return env


def select_host_roles(metrics, host_pid):
    # Whatever WebKit processes the host owns now: a pet-only NSH host owns
    # none, a host that just closed its last WebView may still own GPU and Networking.
    try:
        return metrics.select(host_pid, True, allow_multiple=True)
    except RuntimeError as error:
        if "WebContent process not found" not in str(error):
            raise
        return metrics.select(host_pid, True, allow_multiple=True, require_webcontent=False)


def wait_for_stable_roles(metrics, host_pid, settle_seconds, timeout=30):
    # Closing a tool window ends its WebContent process a moment later.
    deadline, stable_since, previous = time.monotonic() + timeout, time.monotonic(), None
    while time.monotonic() < deadline:
        roles = select_host_roles(metrics, host_pid)
        if roles != previous:
            stable_since, previous = time.monotonic(), roles
        if time.monotonic() - stable_since >= settle_seconds:
            return roles
        time.sleep(0.5)
    raise TimeoutError("WebKit process membership did not settle after a tool window closed")


def is_membership_drift(error):
    # WebKit may replace a process right after a window opens; an exited helper
    # surfaces as a failed rusage read.
    return "membership changed" in str(error) or isinstance(error, OSError)


def measure_with_retry(measure, on_retry):
    """Measures one interval again when the process set drifted, at most ATTEMPTS times."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return measure()
        except (ValueError, OSError) as error:
            if attempt == ATTEMPTS or not is_membership_drift(error):
                raise
            on_retry(attempt, error)


def launch_lifecycle_case(binary, output, helper, metrics, round_number, arm, app, args):
    profile = output / "profile"
    env = lifecycle_env(app["name"], arm, profile)
    viewport = tuple(app.get("overlayViewport") or (392, 512))
    stage = overlay_stage(viewport) if app.get("overlayViewport") is not None else None
    seconds, settle = args.seconds, args.settle_seconds
    stderr = output / f"{round_number}-{arm}.stderr.log"
    result_path = output / f"{round_number}-{arm}.json"
    events, collected, phases, transitions = Queue(), [], [], []

    def drain():
        drain_trial_events(events, collected)

    def pause(duration):
        deadline = time.monotonic() + duration
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                raise RuntimeError(f"The host exited during the {arm} lifecycle")
            drain()
            time.sleep(min(0.25, max(0.0, deadline - time.monotonic())))

    def note_drift(name, attempt, error):
        with (output / "perturbed.jsonl").open("a") as log:
            log.write(json.dumps({
                "round": round_number, "arm": arm, "phase": name, "attempt": attempt,
                "error": str(error)[:600],
            }) + "\n")
        print(f"  {arm} {name} attempt {attempt} drifted: {str(error)[:160]}; measuring again", flush=True)
        pause(settle)

    pet_roles = lambda: select_host_roles(metrics, host_pid)
    # A freshly opened or closed tool window is followed by WebKit process churn.
    tool_roles = lambda: wait_for_stable_roles(metrics, host_pid, settle)

    def measure(name, visible, roles, cursor=True):
        webviews = ledger_checkpoint(proc, events, collected)
        phase = measure_with_retry(
            lambda: summarize_phase(
                proc, helper, metrics, roles(), None, name, seconds, visible, viewport, events, collected,
                check_cursor=cursor, stage=stage, drain=drain_trial_events, activity=False,
                retry_perturbations=True, select_multiple=True,
            ),
            lambda attempt, error: note_drift(name, attempt, error),
        )
        phase["webviews"] = webviews
        phases.append(phase)

    def transition(action, visible_after):
        started = time.monotonic()
        control(proc, events, collected, action)
        state = wait_for_window_state(
            proc, helper, viewport, visible_after, events, collected, args.transition_timeout,
            drain=drain_trial_events,
        )
        transitions.append({
            "action": action, "secondsToState": state["observedAtMonotonic"] - started,
        })

    metrics.before_launch()
    with stderr.open("w") as log, subprocess.Popen(
        [binary], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=log, text=True, bufsize=1,
    ) as proc:
        host_pid = proc.pid
        Thread(target=read_trial_output, args=(proc.stdout, events), daemon=True).start()
        launched_at = time.monotonic()
        try:
            wait_for_event(
                proc, events, collected, 0,
                lambda kind, payload: kind == "ZPET_WEBVIEW_LEDGER" and payload.get("event") == "installed",
                args.transition_timeout, "the WebView ledger",
            )
            if app["name"] == "nsh-host":
                _, _, ready = wait_for_event(
                    proc, events, collected, 0,
                    lambda kind, payload: kind == "ZPET_NSH_HOST" and payload.get("event") == "ready",
                    args.transition_timeout, "the native pet ready event",
                )
                # A mis-wired environment would otherwise be measured as a valid arm.
                expected = lifecycle_arm_premise(arm)
                reported = {key: ready.get(key) for key in expected}
                if reported != expected:
                    raise ValueError(f"The {arm} arm started as {reported}, expected {expected}")
            state = wait_for_window_state(
                proc, helper, viewport, True, events, collected, args.transition_timeout,
                drain=drain_trial_events,
            )
            launch_to_visible = state["observedAtMonotonic"] - launched_at
            pause(LIFECYCLE_WARMUP_SECONDS)
            measure("visible-idle", True, pet_roles)
            if arm not in LIFECYCLE_VISIBLE_ONLY:
                transition("hide", False)
                measure("hidden", False, pet_roles, cursor=False)
                transition("show", True)
                measure("restored", True, pet_roles)
                for tool, pet_visible in (("console", True), ("chat", False)):
                    transition(f"open-{tool}", pet_visible)
                    measure(f"{tool}-open", pet_visible, tool_roles, cursor=pet_visible)
                    transition(f"close-{tool}", True)
                    measure(f"{tool}-closed", True, tool_roles)
            ledger_checkpoint(proc, events, collected)
            drain()
            host_events = [payload for _, kind, payload in collected if kind == "ZPET_NSH_HOST"]
            control(proc, events, collected, "quit")
            exit_code = proc.wait(timeout=20)
        except BaseException as error:
            try:
                drain()
            except RuntimeError:
                pass
            write_json(result_path, {
                "status": "incomplete", "arm": arm, "engine": app["name"], "phases": phases,
                "transitions": transitions, "events": collected,
                "error": f"{type(error).__name__}: {error}",
            })
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
    time.sleep(2)
    leftover = sorted(
        executable for _, (parent, executable, responsible, _) in metrics.attribution().items()
        if (responsible == host_pid or parent == host_pid) and not executable.startswith("z-pet")
    )
    result = {
        "status": "complete",
        "arm": arm,
        "engine": app["name"],
        "viewport": list(viewport),
        "stage": stage,
        "binarySha256": app["sha256"],
        "bundleVersion": app["bundleVersion"],
        "launchToVisibleSeconds": launch_to_visible,
        "hostEvents": host_events,
        "transitions": transitions,
        "phases": phases,
        "exitCode": exit_code,
        "leftoverProcesses": leftover,
        "foreignProcessesIgnored": sorted(set(metrics.foreign.values())),
        "events": collected,
    }
    write_json(result_path, result)
    return result


def run_lifecycle_arm(app, output, helper, metrics, round_number, arm, args):
    for attempt in range(1, ATTEMPTS + 1):
        assert_closed(app["running"], f"Close {app['name']} before each sample")
        try:
            return launch_lifecycle_case(app["binary"], output, helper, metrics, round_number, arm, app, args)
        except Perturbed as error:
            with (output / "perturbed.jsonl").open("a") as log:
                log.write(json.dumps({
                    "round": round_number, "arm": arm, "attempt": attempt, "error": str(error),
                }) + "\n")
            if attempt == ATTEMPTS:
                raise
            print(f"  {arm} attempt {attempt} perturbed: {error}; sampling it again", flush=True)


def lifecycle_totals(phase):
    return {
        "cpuMs": phase["totalPerSecond"]["cpuMs"],
        "interruptWakeups": phase["totalPerSecond"]["interruptWakeups"],
        "packageIdleWakeups": phase["totalPerSecond"]["packageIdleWakeups"],
        "footprintBytes": phase["totalFootprintBytes"],
        "energyProxyNjPerSecond": phase["totalProcessCpuEnergyProxyNjPerSecond"],
        "webviews": phase.get("webviews"),
        "seconds": phase["seconds"],
    }


def spread(values):
    if not values:
        return None
    return {"median": median(values), "min": min(values), "max": max(values), "rounds": len(values)}


def summarize_lifecycle(output, arms, rounds, recorded_apps=None):
    rows, binaries = {}, {}
    for arm in arms:
        for round_number in range(1, rounds + 1):
            path = output / f"{round_number}-{arm}.json"
            if not path.is_file():
                continue
            result = json.loads(path.read_text())
            if result.get("status") == "complete":
                binaries.setdefault(arm, set()).add(
                    result.get("binarySha256")
                    or (recorded_apps or {}).get(result.get("engine"), {}).get("sha256"))
                rows.setdefault(arm, {})[round_number] = {
                    phase["name"]: lifecycle_totals(phase) for phase in result["phases"]
                }
    summary = {"arms": {}, "binaries": {arm: sorted(values) for arm, values in binaries.items()},
               "pairedDeltas": {}}
    for arm, rounds_rows in rows.items():
        summary["arms"][arm] = {
            name: {
                **{metric: spread([ph[name][metric] for ph in rounds_rows.values() if name in ph
                                   and ph[name][metric] is not None]) for metric in LIFECYCLE_METRICS},
                "webviews": sorted(
                    {json.dumps(ph[name]["webviews"], sort_keys=True) for ph in rounds_rows.values() if name in ph}
                ),
            }
            for name in sorted({name for ph in rounds_rows.values() for name in ph})
        }
    for subject, reference in LIFECYCLE_PAIRS:
        if subject not in rows or reference not in rows:
            continue
        # Only phases both arms measured in the same round are paired.
        names = sorted({name for number in sorted(rows[subject]) if number in rows[reference]
                        for name in rows[subject][number] if name in rows[reference][number]})
        paired = {}
        for name in names:
            deltas = {}
            for metric in LIFECYCLE_METRICS:
                values = [
                    rows[subject][number][name][metric] - rows[reference][number][name][metric]
                    for number in sorted(rows[subject])
                    if number in rows[reference] and name in rows[reference][number]
                    and rows[subject][number][name][metric] is not None
                    and rows[reference][number][name][metric] is not None
                ]
                deltas[metric] = {
                    "perRound": values, "rounds": len(values),
                    "sameSign": bool(values) and (all(value > 0 for value in values) or all(value < 0 for value in values)),
                }
            paired[name] = deltas
        summary["pairedDeltas"][f"{subject} - {reference}"] = paired
    return summary


def format_lifecycle_summary(summary):
    lines = ["arm | phase | cpu ms/s | interrupt/s | pkg-idle/s | footprint MB | webviews created/destroyed/live/native"]
    for arm, phases in summary["arms"].items():
        for name, metrics in phases.items():
            def cell(metric, scale=1.0):
                value = metrics[metric]
                return "n/a" if value is None else (
                    f"{value['median'] * scale:.2f} ({value['min'] * scale:.2f}–{value['max'] * scale:.2f})"
                )
            views = sorted({
                tuple(json.loads(item).get(key) for key in ("created", "destroyed", "live", "nativeWebviews"))
                for item in metrics["webviews"]
            })
            webviews = ", ".join(
                "/".join("-" if value is None else str(value) for value in view) for view in views
            ) or "-"
            lines.append(
                f"{arm} | {name} | {cell('cpuMs')} | {cell('interruptWakeups')} | "
                f"{cell('packageIdleWakeups')} | {cell('footprintBytes', 1 / 1048576)} | {webviews}"
            )
    for arm, hashes in summary.get("binaries", {}).items():
        lines.append(f"{arm} | bundle sha256 {', '.join(value or 'unknown' for value in hashes)}")
    return "\n".join(lines)


def lifecycle_arm_premise(arm):
    """What the host must report at ready for an arm to measure what its name says."""
    return {"frozen": arm.startswith("nsh-static"), "hitUpdates": not arm.endswith(NO_HIT_SUFFIX)}


def complete_lifecycle_case(path, arm, args, app, recorded_apps):
    """Whether a finished case matches this run's bundle, arm, geometry and interval length.

    A phase records its measured duration, which overshoots the target by a sample.
    A case written before the bundle hash was recorded trusts the metadata of its run."""
    if not path.is_file():
        return False
    result = json.loads(path.read_text())
    recorded = result.get("binarySha256") or recorded_apps.get(result.get("engine"), {}).get("sha256")
    return (recorded == app["sha256"]
            and result.get("status") == "complete" and result.get("arm") == arm
            and result.get("viewport") == list(app.get("overlayViewport") or (392, 512))
            and bool(result.get("phases"))
            and all(abs(phase["seconds"] - args.seconds) < 2 for phase in result["phases"]))


def run_lifecycle_protocol(apps, output, helper, metrics, args, recorded_apps=None):
    recorded_apps = recorded_apps or {}
    serves = {arm: engine for engine, app in apps.items() if engine != "nsh" for arm in LIFECYCLE_ARMS[engine]}
    arms = (args.lifecycle_arms.split(",") if args.lifecycle_arms
            else [arm for engine in ("nsh-host", "zp0213", "webkit") if engine in apps for arm in LIFECYCLE_ARMS[engine]])
    if not arms or len(set(arms)) != len(arms) or any(arm not in serves for arm in arms):
        raise ValueError(f"--lifecycle-arms must list distinct arms the given bundles serve; available: {', '.join(serves)}")
    groups = ([arm for arm in arms if arm not in LIFECYCLE_VISIBLE_ONLY],
              [arm for arm in arms if arm in LIFECYCLE_VISIBLE_ONLY])
    for index in range(args.rounds):
        for group in groups:
            rotation = index % len(group) if group else 0
            for arm in group[rotation:] + group[:rotation]:
                if args.resume and complete_lifecycle_case(
                        output / f"{index + 1}-{arm}.json", arm, args, apps[serves[arm]], recorded_apps):
                    print(f"Round {index + 1}/{args.rounds} {arm} already complete", flush=True)
                    continue
                print(f"Round {index + 1}/{args.rounds} {arm}", flush=True)
                run_lifecycle_arm(apps[serves[arm]], output, helper, metrics, index + 1, arm, args)
    summary = summarize_lifecycle(output, arms, args.rounds, recorded_apps)
    write_json(output / "lifecycle-summary.json", summary)
    print(format_lifecycle_summary(summary), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    # The legacy and natural protocols take one WebView bundle (both serve `raf`);
    # lifecycle arm names are unique, so all three bundles may rotate together.
    parser.add_argument("--app", type=Path, help="Legacy WebView experiment release .app bundle")
    parser.add_argument("--zp0213-app", type=Path,
                        help="ZP-2026-0213 WebView release .app bundle (legacy and lifecycle protocols, set --viewport)")
    parser.add_argument("--nsh-app", type=Path, help="Packaged NSH pet spike .app bundle (legacy protocol only)")
    parser.add_argument("--nsh-host-app", type=Path,
                        help="Isolated Tauri + NSH host release .app bundle (legacy and lifecycle protocols)")
    parser.add_argument("--output-dir", type=Path, required=True, help="Directory for JSON, stderr logs and an isolated profile")
    parser.add_argument("--arms", help=f"Comma-separated legacy arms to rotate (default: every arm of the given bundles; any of {', '.join(ARM_ORDER)})")
    parser.add_argument("--seconds", type=float, default=25, help="Legacy duration per arm in seconds (default 25)")
    parser.add_argument("--rounds", type=int, default=3, help="Number of rotating rounds (default 3)")
    parser.add_argument("--scenario", choices=("legacy", "natural", "lifecycle"), default="legacy",
                        help="Use the original bounded legacy sample, the natural-activity protocol, "
                             "or the ZP-2026-0215 lifecycle phases (pet only, hidden, restored, tool windows)")
    parser.add_argument("--lifecycle-arms",
                        help=f"Comma-separated lifecycle arms (default: every arm of the given bundles; any of {', '.join(sorted({arm for arms in LIFECYCLE_ARMS.values() for arm in arms}))})")
    parser.add_argument("--settle-seconds", type=float, default=5,
                        help="Settle time after each tool-window transition in the lifecycle scenario (default 5)")
    parser.add_argument("--host-visibility", action="store_true",
                        help="Trigger hide/show through the isolated release host probe")
    parser.add_argument("--metrics-only", action="store_true",
                        help="Collect performance intervals for a separate visual review")
    parser.add_argument("--resume", action="store_true",
                        help="Keep finished cases and sample the rest with the original output directory and settings")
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
    if (args.host_visibility or args.metrics_only) and args.scenario != "natural":
        parser.error("--host-visibility and --metrics-only require --scenario natural")
    if args.resume and args.scenario == "legacy":
        parser.error("--resume requires --scenario natural or lifecycle")
    if args.scenario == "natural" and (args.nsh_app is not None or args.nsh_host_app is not None or args.zp0213_app is not None):
        parser.error("The NSH bundles and the ZP-2026-0213 bundle do not participate in the natural protocol")
    if args.lifecycle_arms is not None and args.scenario != "lifecycle":
        parser.error("--lifecycle-arms requires --scenario lifecycle")
    if args.scenario != "lifecycle" and args.app is not None and args.zp0213_app is not None:
        parser.error("--app and --zp0213-app are mutually exclusive outside --scenario lifecycle")
    if args.scenario == "lifecycle" and args.nsh_app is not None:
        parser.error("The standalone NSH spike does not participate in the lifecycle protocol")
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
    if args.scenario == "lifecycle" and args.settle_seconds < 0:
        parser.error("Lifecycle settle time cannot be negative")

    apps = {}
    for engine, path in (("nsh", args.nsh_app), ("nsh-host", args.nsh_host_app), ("webkit", args.app), ("zp0213", args.zp0213_app)):
        if path is not None:
            apps[engine] = load_app(path, engine, parser)
            if engine == "nsh-host" or (args.zp0213_app and engine != "webkit"):
                # The NSH host and the ZP-2026-0213 overlay share the overlay
                # geometry; --app always keeps its small window.
                apps[engine]["overlayViewport"] = args.viewport
    serves = {mode: engine for engine, app in apps.items() for mode in ENGINES[engine]["modes"]}
    arms = args.arms.split(",") if args.arms else [mode for mode in ARM_ORDER if mode in serves]
    if args.scenario == "legacy" and (
        not arms or len(set(arms)) != len(arms) or any(mode not in serves for mode in arms)
    ):
        parser.error(f"--arms must list distinct arms the given bundles serve; available: {', '.join(mode for mode in ARM_ORDER if mode in serves)}")
    for app in apps.values():
        assert_closed(app["running"], "Close the experiment apps before starting a sample")

    if not apps:
        parser.error("Pass at least one experiment bundle (--app, --zp0213-app, --nsh-app or --nsh-host-app)")
    output = args.output_dir.resolve()
    webkit_app = apps.get("zp0213") or apps.get("webkit") or apps["nsh-host"]
    metadata = {
        **host_metadata(),
        "runStartedAt": datetime.now(timezone.utc).isoformat(),
        "binarySha256": webkit_app["sha256"],
        "bundleVersion": webkit_app["bundleVersion"],
        "scenario": args.scenario,
        "hostVisibility": args.host_visibility,
        "targetSeconds": args.seconds if args.scenario != "natural" else None,
        "lifecycle": ({"viewport": list(args.viewport), "settleSeconds": args.settle_seconds}
                      if args.scenario == "lifecycle" else None),
        "naturalProtocol": durations if args.scenario == "natural" else None,
        "pilotVisibleSeconds": args.pilot_visible_seconds if args.scenario == "natural" else None,
        "transitionTimeoutSeconds": args.transition_timeout if args.scenario == "natural" else None,
        "arms": arms if args.scenario == "legacy" else None,
        "apps": {
            engine: {key: app[key] for key in ("path", "bundleVersion", "sha256")}
            for engine, app in apps.items()
        },
        "measurementSemantics": {
            "processCpuEnergyProxyNjPerSecond": (
                "proc_pid_rusage RUSAGE_INFO_V6 energy_nj delta divided by duration; process CPU-energy proxy only, not GPU or total-system energy; null if unavailable"
            ),
        },
    }
    metadata_path = output / "metadata.json"
    if args.resume:
        if not metadata_path.is_file() or not (output / "profile").is_dir():
            parser.error("--resume requires metadata.json and the original isolated profile")
        try:
            recorded = json.loads(metadata_path.read_text())
            validate_resume_metadata(recorded, metadata)
        except (OSError, ValueError) as error:
            parser.error(str(error))
        # Every case records its own bundle; the metadata follows the bundles of this run.
        recorded_apps = recorded.get("apps", {})
        metadata["runStartedAt"] = recorded.get("runStartedAt", metadata["runStartedAt"])
        write_json(metadata_path, metadata)
    else:
        recorded_apps = {}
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
            run_natural_protocol(webkit_app["binary"], output, helper, metrics, args, durations)
        elif args.scenario == "lifecycle":
            run_lifecycle_protocol(apps, output, helper, metrics, args, recorded_apps)
        else:
            run_legacy_protocol(
                apps, serves, arms, output, helper, metrics, args.rounds, args.seconds,
                product_comparison=(args.app is not None and args.nsh_host_app is not None
                                    and args.zp0213_app is None),
                overlay_viewport=args.viewport,
            )


def run_legacy_protocol(apps, serves, arms, output, helper, metrics, rounds, seconds,
                        product_comparison=False, overlay_viewport=None):
    references = {}
    common_overlay = None
    for index in range(rounds):
        rotation = index % len(arms)
        for mode in arms[rotation:] + arms[:rotation]:
            print(f"Round {index + 1}/{rounds} {mode}", flush=True)
            result = run_arm(apps[serves[mode]], apps, output, helper, metrics, index + 1, mode, seconds)
            (output / f"{index + 1}-{mode}.json").write_text(json.dumps(result, indent=2) + "\n")
            engine = serves[mode]
            roles = set(result["pids"])
            if "zp0213" in apps:
                current = overlay_conditions(result)
                reference, _ = references.setdefault(engine, (current, roles))
                compare_overlay(reference, current)
                common = overlay_conditions(result, cross_engine=True)
                if common_overlay is None:
                    common_overlay = common
                compare_overlay(common_overlay, common)
            else:
                conditions = (result["scene"], result["windowBounds"], roles)
                reference = references.setdefault(engine, conditions)
                if conditions != reference:
                    raise ValueError("Scene, native window position or process scope changed between arms")
                if product_comparison:
                    expected_viewport = overlay_viewport if engine == "nsh-host" else (392, 512)
                    if tuple(result["scene"]["viewport"]) != tuple(expected_viewport):
                        raise ValueError(
                            f"Expected {engine} product viewport {tuple(expected_viewport)}, "
                            f"got {result['scene']['viewport']}"
                        )
                for other in references.values():
                    for key in (("dpr",) if product_comparison else ("viewport", "dpr")):
                        if other[0][key] != result["scene"][key]:
                            raise ValueError("Viewport or DPR differs between the compared bundles")
                    if product_comparison and product_scene_signature(other[0]) != product_scene_signature(result["scene"]):
                        raise ValueError("Image, DPR or breathing policy differs between the product comparison arms")


if __name__ == "__main__":
    main()
