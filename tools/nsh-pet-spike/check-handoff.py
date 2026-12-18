"""Replay the packaged macOS spike. Check bound values, not display cadence."""
import itertools
import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import statistics
import subprocess

ROOT = Path(__file__).resolve().parents[2]
BINARY = ROOT / "local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app/Contents/MacOS/nsh-pet-spike"
PREFIX = "ZPET_NSH_ACTION_TRACE "
EXPECTED = {
    "manual": ["ready", "tap", "landed", "tap", "idle-restored"],
    "auto": ["ready", "tap", "landed", "auto-expiry", "idle-restored"],
    "working": ["ready", "working", "landed", "once-complete", "cancel", "idle-restored"],
    "interrupt": ["ready", "tap", "replace", "cancel", "idle-restored"],
}


def check(mode, path):
    rows = [json.loads(line[len(PREFIX):]) for line in path.read_text().splitlines()
            if line.startswith(PREFIX)]
    frames = [r for r in rows if r["event"] == "frame"]
    events = [r["event"] for r in rows if r["event"] not in ("scene", "frame")]
    if events != EXPECTED[mode]:
        raise ValueError(f"{path}: unexpected sequence {events}")
    images = [k for k, _ in itertools.groupby(f["image"] for f in frames)]
    expected = ["xiaoz-idle.webp"]
    if mode != "working":
        expected.append("xiaoz-feedback-head-pat.webp")
    if mode in ("working", "interrupt"):
        expected.append("xiaoz-working.webp")
    expected.append("xiaoz-idle.webp")
    if images != expected:
        raise ValueError(f"{path}: unexpected visible images {images}")
    turning = [f for f in frames if 0 < f["angle"] < 180]
    if not turning or any(f["hit"] for f in turning):
        raise ValueError(f"{path}: missing flip or enabled input during flip")
    last = 3 if mode == "interrupt" else 2
    idle = [f for f in frames if f["generation"] == last and f["hit"]]
    if (not idle or idle[-1]["ms"] - idle[0]["ms"] < 4800
            or min(f["y"] for f in idle) > -3.99 or max(f["y"] for f in idle) < -0.01
            or any(f["image"] != expected[-1] for f in idle)):
        raise ValueError(f"{path}: incomplete idle recovery")
    if mode != "interrupt" and not any(f["generation"] == 1 and f["hit"] for f in frames):
        raise ValueError(f"{path}: no enabled input after landing")
    gaps = [b["ms"] - a["ms"] for a, b in itertools.pairwise(idle)]
    print(mode, rows[0], events, images, len(turning), "flip samples, idle poll gaps ms",
          round(statistics.median(gaps), 2), round(max(gaps), 2), flush=True)


def resolve_app(app_path):
    if app_path is None:
        return BINARY, [str(BINARY), "nsh-pet-spike"], False
    info = plistlib.loads((app_path / "Contents/Info.plist").read_bytes())
    if not re.fullmatch(r"com\.qzq\.zpet\.nsh\.release\.[a-f0-9]{10}", info["CFBundleIdentifier"]):
        raise SystemExit(f"Unexpected NSH host bundle identifier: {info['CFBundleIdentifier']}")
    binary = app_path / "Contents/MacOS" / info["CFBundleExecutable"]
    return binary, [str(binary)], True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host-app", type=Path, help="isolated Tauri + NSH host release .app bundle")
    args = parser.parse_args()
    binary, running, host = resolve_app(args.host_app)
    for pattern in running:
        command = ["pgrep", "-x", pattern] if "/" not in pattern else ["pgrep", "-f", "-x", pattern]
        if subprocess.run(command, stdout=subprocess.DEVNULL).returncode == 0:
            raise SystemExit("Quit the experiment app before replay.")
    out = ROOT / ("local/qa/zp0214/host-handoff" if host else "local/qa/zp0214")
    out.mkdir(parents=True, exist_ok=True)
    for mode in EXPECTED:
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("ZPET_NSH_", "ZPET_IDLE_BREATHING_"))}
        env.update(ZPET_NSH_OVERLAY="1", ZPET_NSH_ACTION_TRACE=mode)
        if host:
            support = Path.home() / "Library/Application Support" / plistlib.loads(
                (args.host_app / "Contents/Info.plist").read_bytes()
            )["CFBundleIdentifier"]
            profile = support / "profile"
            env.update(
                ZPET_NSH_PET_HOST="1",
                ZPET_PROFILE_HOME=str(profile),
                ZPET_CREDENTIALS_FILE=str(profile / "credentials.json"),
            )
        if mode == "manual":
            env["ZPET_NSH_FEEDBACK_DURATION_MS"] = "2000"
        path = out / f"{mode}.log"
        with path.open("w") as log, subprocess.Popen([binary], env=env, stdout=log) as proc:
            try:
                proc.wait(timeout=12)
                raise RuntimeError(f"{mode} exited unexpectedly ({proc.returncode})")
            except subprocess.TimeoutExpired:
                pass
            finally:
                if proc.poll() is None:
                    proc.terminate()
        check(mode, path)


if __name__ == "__main__":
    main()
