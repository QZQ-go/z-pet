#!/usr/bin/env python3
"""Compare idle breathing arms across isolated macOS release builds.

The WebView experiment serves the rAF, WAAPI and frozen arms. The NSH pet spike
optionally adds its native static and breathing arms."""

import argparse
import ctypes
from datetime import datetime, timezone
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

PREFIX = "ZPET_IDLE_BREATHING "
WEBKIT = ("WebContent", "GPU", "Networking")
SCENE_FIELDS = ("viewport", "dpr", "image", "policy")
RATE_FIELDS = ("cpuMs", "interruptWakeups", "packageIdleWakeups")
RUSAGE_INFO_V0 = 0
# Each engine serves one release .app bundle and the arms it can run. `renderer`
# is the renderer the arm must report; None means the arm's own name.
ENGINES = {
    "nsh": {
        "bundleId": "com.qzq.zpet.nsh.spike",
        "modes": ("nsh-static", "nsh-breathing"),
        "renderer": "nsh",
        "option": "--nsh-app",
    },
    "webkit": {
        "bundleId": "com.qzq.zpet.idle-breathing-experiment",
        "modes": ("raf", "waapi", "frozen"),
        "renderer": None,
        "option": "--app",
    },
}
ARM_ORDER = ("nsh-static", "nsh-breathing", "raf", "waapi", "frozen")
ATTEMPTS = 3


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

    def attribution(self):
        # pid -> (parent pid, executable name, process macOS holds responsible for it)
        rows = {}
        for row in capture("/bin/ps", "-ax", "-o", "pid=,ppid=,comm=").decode().splitlines():
            fields = row.split(maxsplit=2)
            if len(fields) == 3:
                pid = int(fields[0])
                responsible = self.lib.responsibility_get_pid_responsible_for_pid(pid)
                rows[pid] = (int(fields[1]), Path(fields[2]).name, responsible)
        return rows

    def before_launch(self):
        self.existing = set(self.attribution())

    def select(self, host_pid, webkit):
        # The host owns the WebKit processes that appeared since it launched and
        # share its responsible process. An app started from a non-app parent
        # inherits that parent's responsible process, so both are accepted. A
        # native host must not own any.
        attribution = self.attribution()
        owner = attribution[host_pid][2]
        roles = {"host": host_pid}
        for pid, (_, executable, responsible) in attribution.items():
            if pid == host_pid or pid in self.existing or responsible not in (host_pid, owner):
                continue
            role = executable.removeprefix("com.apple.WebKit.")
            if executable == role:
                continue
            if role not in WEBKIT:
                raise ValueError(f"Unexpected WebKit process {executable} for host {host_pid}")
            if not webkit:
                raise ValueError(f"The native host {host_pid} owns WebKit process {executable}")
            if role in roles:
                raise RuntimeError(f"Multiple WebKit {role} processes assigned to {host_pid}")
            roles[role] = pid
        if webkit and "WebContent" not in roles:
            raise RuntimeError(f"WebKit WebContent process not found for {host_pid}")
        return roles

    def children(self, host_pid):
        return sorted(executable for parent, executable, _ in self.attribution().values() if parent == host_pid)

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
                "physFootprint": metrics.physical_footprint,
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


def visible_window(helper, pid, viewport):
    geometry = json.loads(capture(helper, str(pid)))
    if geometry["displayAsleep"]:
        # A sleeping display stops compositing and leaves only a fraction of the
        # cost of a visible window.
        raise Perturbed("The display went to sleep during the sample")
    matches = [
        bounds for bounds in geometry["bounds"]
        if abs(bounds["Width"] - viewport[0]) < 2 and abs(bounds["Height"] - viewport[1]) < 2
    ]
    if len(matches) != 1:
        raise ValueError("Expected one visible desktop pet window with the sampled viewport")
    bounds = matches[0]
    x, y = geometry["cursor"]
    if bounds["X"] <= x < bounds["X"] + bounds["Width"] and bounds["Y"] <= y < bounds["Y"] + bounds["Height"]:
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
            events.put(line.removeprefix(PREFIX))
    events.put(None)


def receive_sample(events, timeout, phase, mode, renderer):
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
        sample["phase"] != phase or sample["mode"] != mode or sample["renderer"] != renderer
        or not sample["active"] or not sample["visible"] or not sample["image"]
    ):
        raise ValueError(f"Expected an active, visible {mode} {phase} snapshot, got {sample}")
    return sample


def sample_processes(proc, helper, metrics, mode, seconds, webkit, renderer):
    events = Queue()
    Thread(target=read_samples, args=(proc.stdout, events), daemon=True).start()
    begin = receive_sample(events, 25, "start", mode, renderer)
    roles = metrics.select(proc.pid, webkit)
    children = metrics.children(proc.pid)
    initial_time, initial_rows = metrics.snapshot(roles)
    load_probe = start_load_probe(seconds)
    window_server = window_server_ms()
    bounds = visible_window(helper, proc.pid, begin["viewport"])
    idle_time, idle_before = time.monotonic(), user_idle_seconds()

    deadline = initial_time + seconds + 10
    gpu = []
    end = None
    while end is None:
        if time.monotonic() > deadline:
            raise TimeoutError("No end snapshot")
        if visible_window(helper, proc.pid, begin["viewport"]) != bounds:
            raise Perturbed("The desktop pet window moved during the sample")
        gpu.append(gpu_snapshot())
        end = receive_sample(events, 1, "end", mode, renderer)
        idle_after = user_idle_seconds() if end is not None else None

    final_time, final_rows = metrics.snapshot(roles)
    busy_percent = load_busy_percent(load_probe)
    # WindowServer composites whatever the arms commit, so its activity shows
    # whether frames reached the display. It serves the whole desktop and cannot
    # be attributed to the sampled app alone.
    final_window_server = window_server_ms()
    window_server_rate = None
    if window_server is not None and final_window_server is not None:
        window_server_rate = (final_window_server - window_server) / (time.monotonic() - initial_time)
    if metrics.select(proc.pid, webkit) != roles:
        raise ValueError("Process membership changed during the sample")
    if visible_window(helper, proc.pid, begin["viewport"]) != bounds:
        raise Perturbed("The desktop pet window moved during the sample")
    if begin["starts"] != end["starts"]:
        raise Perturbed("Idle breathing was interrupted")
    if any(begin[key] != end[key] for key in SCENE_FIELDS):
        raise ValueError("Scene metadata changed during the sample")
    if idle_before is not None and idle_after is not None and idle_after < time.monotonic() - idle_time:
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

    scene = {key: begin[key] for key in SCENE_FIELDS}
    gpu_values = [value for value in gpu if value is not None]
    return {
        "mode": mode, "scene": scene, "windowBounds": bounds, "pids": roles,
        "childProcesses": children,
        "appSeconds": app_duration, "processSeconds": os_duration,
        "callbacksPerSecond": (end["callbacks"] - begin["callbacks"]) / app_duration if webkit else None,
        "styleWritesPerSecond": (end["styleWrites"] - begin["styleWrites"]) / app_duration if webkit else None,
        "processPerSecond": rates,
        "totalPerSecond": {key: sum(row[key] for row in rates.values()) for key in RATE_FIELDS},
        "footprintBytes": {role: final["physFootprint"] for role, final in final_rows.items()},
        "totalFootprintBytes": sum(final["physFootprint"] for final in final_rows.values()),
        "systemBusyPercent": busy_percent,
        "windowServerCpuMsPerSecond": window_server_rate,
        "gpuDevicePercent": gpu,
        "gpuDevicePercentMean": mean(gpu_values) if gpu_values else None,
        "appSnapshots": [begin, end],
        "rawProcessCounters": [initial_rows, final_rows],
    }


def run_case(binary, output, helper, metrics, round_number, mode, seconds, webkit, renderer, attempt):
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
    suffix = "" if attempt == 1 else f".attempt{attempt}"
    stderr = output / f"{round_number}-{mode}{suffix}.stderr.log"
    metrics.before_launch()
    with stderr.open("w") as log, subprocess.Popen(
        [binary], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=log, text=True,
    ) as proc:
        try:
            return sample_processes(proc, helper, metrics, mode, seconds, webkit, renderer)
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
                app["webkit"], app["renderer"] or mode, attempt,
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
    if bundle["CFBundleIdentifier"] != spec["bundleId"]:
        parser.error(f"{spec['option']} must point at {spec['bundleId']}, got {bundle['CFBundleIdentifier']}")
    binary = app / "Contents/MacOS" / bundle["CFBundleExecutable"]
    # The native spike is also refused under any other path, because macOS reuses
    # a running process for the same bundle identifier.
    running = [str(binary), binary.name] if engine == "nsh" else [str(binary)]
    with binary.open("rb") as executable:
        sha256 = hashlib.file_digest(executable, "sha256").hexdigest()
    return {
        "name": engine, "webkit": engine == "webkit", "renderer": spec["renderer"],
        "binary": binary, "running": running, "sha256": sha256,
        "path": str(app), "bundleVersion": bundle["CFBundleShortVersionString"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, help="Isolated WebView experiment release .app bundle")
    parser.add_argument("--nsh-app", type=Path, help="Packaged NSH pet spike .app bundle")
    parser.add_argument("--output-dir", type=Path, required=True, help="New directory for JSON, stderr logs and an isolated profile")
    parser.add_argument("--arms", help=f"Comma-separated arms to rotate (default: every arm of the given bundles; any of {', '.join(ARM_ORDER)})")
    parser.add_argument("--seconds", type=float, default=25, help="Duration per arm in seconds (default: 25)")
    parser.add_argument("--rounds", type=int, default=3, help="Number of rotating rounds (default: 3)")
    args = parser.parse_args()
    if sys.platform != "darwin" or not 2 <= args.seconds <= 300 or args.rounds < 1:
        parser.error("Requires macOS, 2–300 seconds per arm, and at least one round")
    if args.app is None and args.nsh_app is None:
        parser.error("Pass --app, --nsh-app or both")

    apps = {}
    for engine, path in (("nsh", args.nsh_app), ("webkit", args.app)):
        if path is not None:
            apps[engine] = load_app(path, engine, parser)
    serves = {mode: engine for engine, app in apps.items() for mode in ENGINES[engine]["modes"]}
    arms = args.arms.split(",") if args.arms else [mode for mode in ARM_ORDER if mode in serves]
    if not arms or len(set(arms)) != len(arms) or any(mode not in serves for mode in arms):
        parser.error(f"--arms must list distinct arms the given bundles serve; available: {', '.join(mode for mode in ARM_ORDER if mode in serves)}")
    for app in apps.values():
        assert_closed(app["running"], "Close the experiment apps before starting a sample")

    output = args.output_dir.resolve()
    output.mkdir(parents=True)
    (output / "profile").mkdir()
    helper = output / "window-probe"
    subprocess.run([
        "/usr/bin/clang", "-fobjc-arc", "-framework", "CoreGraphics", "-framework", "Foundation",
        Path(__file__).with_name("sample-mac-idle-breathing-window.m"), "-o", helper,
    ], check=True)
    metadata = {
        **host_metadata(),
        "runStartedAt": datetime.now(timezone.utc).isoformat(),
        "apps": {
            engine: {key: app[key] for key in ("path", "bundleVersion", "sha256")}
            for engine, app in apps.items()
        },
        "arms": arms,
        "targetSeconds": args.seconds,
    }
    (output / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")

    metrics = ProcessMetrics()
    references = {}
    for index in range(args.rounds):
        rotation = index % len(arms)
        for mode in arms[rotation:] + arms[:rotation]:
            print(f"Round {index + 1}/{args.rounds} {mode}", flush=True)
            app = apps[serves[mode]]
            result = run_arm(app, apps, output, helper, metrics, index + 1, mode, args.seconds)
            (output / f"{index + 1}-{mode}.json").write_text(json.dumps(result, indent=2) + "\n")
            conditions = (result["scene"], result["windowBounds"], set(result["pids"]))
            reference = references.setdefault(serves[mode], conditions)
            if conditions != reference:
                raise ValueError("Scene, native window position or process scope changed between arms")
            for other in references.values():
                for key in ("viewport", "dpr"):
                    if other[0][key] != result["scene"][key]:
                        raise ValueError("Viewport or DPR differs between the compared bundles")


if __name__ == "__main__":
    main()
