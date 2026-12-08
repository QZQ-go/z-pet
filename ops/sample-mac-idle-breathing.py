#!/usr/bin/env python3
"""Compare the three idle breathing drivers in one isolated macOS release build."""

import argparse
import ctypes
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import plistlib
from queue import Empty, Queue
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


def visible_window(helper, pid, viewport):
    geometry = json.loads(capture(helper, str(pid)))
    matches = [
        bounds for bounds in geometry["bounds"]
        if abs(bounds["Width"] - viewport[0]) < 2 and abs(bounds["Height"] - viewport[1]) < 2
    ]
    if len(matches) != 1:
        raise ValueError("Expected one visible desktop pet window with the sampled viewport")
    bounds = matches[0]
    x, y = geometry["cursor"]
    if bounds["X"] <= x < bounds["X"] + bounds["Width"] and bounds["Y"] <= y < bounds["Y"] + bounds["Height"]:
        raise ValueError("The pointer entered the sampled desktop pet window")
    return bounds


def read_samples(stdout, events):
    for line in stdout:
        if line.startswith(PREFIX):
            events.put(line.removeprefix(PREFIX))
    events.put(None)


def receive_sample(events, timeout, phase, mode):
    try:
        payload = events.get(timeout=timeout)
    except Empty:
        if phase == "end":
            return None
        raise TimeoutError("No start snapshot. Check the experiment build and its stderr log.") from None
    if payload is None:
        raise RuntimeError("Experiment app exited before producing both snapshots")
    sample = json.loads(payload)
    if (
        sample["phase"] != phase or sample["mode"] != mode or sample["renderer"] != mode
        or not sample["active"] or not sample["visible"] or not sample["image"]
    ):
        raise ValueError(f"Expected an active, visible {mode} {phase} snapshot, got {sample}")
    return sample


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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, required=True, help="Isolated experiment release .app bundle")
    parser.add_argument("--output-dir", type=Path, required=True, help="New directory for JSON, stderr logs and an isolated profile")
    parser.add_argument("--seconds", type=float, default=25, help="Duration per arm in seconds (default 25)")
    parser.add_argument("--rounds", type=int, default=3, help="Number of rotating rounds (default 3)")
    args = parser.parse_args()
    if sys.platform != "darwin" or not 2 <= args.seconds <= 300 or args.rounds < 1:
        parser.error("Requires macOS, 2–300 seconds per arm, and at least one round")

    app = args.app.resolve()
    bundle = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if bundle["CFBundleIdentifier"] != BUNDLE_ID:
        parser.error(f"Expected a release experiment app with identifier {BUNDLE_ID}")
    binary = app / "Contents/MacOS" / bundle["CFBundleExecutable"]
    existing = subprocess.run(["/usr/bin/pgrep", "-f", f"^{binary}$"], capture_output=True, text=True)
    if existing.returncode == 0:
        parser.error("Close the experiment app before starting a sample")

    output = args.output_dir.resolve()
    output.mkdir(parents=True)
    (output / "profile").mkdir()
    helper = output / "window-probe"
    subprocess.run([
        "/usr/bin/clang", "-fobjc-arc", "-framework", "CoreGraphics", "-framework", "Foundation",
        Path(__file__).with_name("sample-mac-idle-breathing-window.m"), "-o", helper,
    ], check=True)
    with binary.open("rb") as executable:
        sha256 = hashlib.file_digest(executable, "sha256").hexdigest()
    metadata = {
        **host_metadata(),
        "runStartedAt": datetime.now(timezone.utc).isoformat(),
        "binarySha256": sha256,
        "bundleVersion": bundle["CFBundleShortVersionString"],
        "targetSeconds": args.seconds,
    }
    (output / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")

    metrics = ProcessMetrics()
    reference = None
    for index in range(args.rounds):
        rotation = index % len(MODES)
        for mode in MODES[rotation:] + MODES[:rotation]:
            print(f"Round {index + 1}/{args.rounds} {mode}", flush=True)
            result = run_case(binary, output, helper, metrics, index + 1, mode, args.seconds)
            (output / f"{index + 1}-{mode}.json").write_text(json.dumps(result, indent=2) + "\n")
            conditions = (result["scene"], result["windowBounds"], set(result["pids"]))
            if reference is None:
                reference = conditions
            elif conditions != reference:
                raise ValueError("Scene, native window position or process scope changed between arms")


if __name__ == "__main__":
    main()
