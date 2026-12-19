import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


MODULE_PATH = Path(__file__).with_name("check-nsh-pet-host.py")
SPEC = importlib.util.spec_from_file_location("check_nsh_pet_host", MODULE_PATH)
checker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(checker)

HOST, LEDGER, TRIAL = checker.HOST, checker.LEDGER, checker.TRIAL
ZEROS = {"created": 0, "destroyed": 0, "live": 0, "registryLive": 0, "nativeWebviews": 0}


def host(event, at_ms=0, **fields):
    return (1.0, HOST, {"event": event, "atMs": at_ms, **fields})


def ledger(event, at_ms=0, **fields):
    return (1.0, LEDGER, {"event": event, "atMs": at_ms, **fields})


def action(name, ok=True, **fields):
    return (1.0, TRIAL, {"event": "action", "action": name, "ok": ok, **fields})


class HostProcessTableTests(unittest.TestCase):
    def test_leftover_webkit_processes_are_read_from_the_sampler_process_table(self):
        # The replay unpacks the sampler's real process table after the host exits.
        real = checker.sampler.ProcessMetrics().attribution()
        self.assertTrue(real)
        self.assertEqual(checker.leftover_webkit_processes(real, -1), [])
        table = {
            100: (1, "z-pet", "owner", "/Applications/z-pet.app/Contents/MacOS/z-pet"),
            101: (1, "com.apple.WebKit.WebContent", 100, "/System/Library/WebKit"),
            102: (1, "com.apple.WebKit.GPU", "owner", "/System/Library/WebKit"),
            103: (100, "node", 100, "/Applications/z-pet.app/Contents/Resources/node"),
        }
        self.assertEqual(checker.leftover_webkit_processes(table, 100), ["com.apple.WebKit.WebContent"])
        # A WebKit process assigned to someone else, or a non-WebKit child, does not count.
        self.assertEqual(checker.leftover_webkit_processes(table, 102), [])
        self.assertEqual(checker.leftover_webkit_processes(table, 103), [])


def ledger_evidence():
    created = [("pet-console", 10_100), ("pet-console", 14_000), ("pet-chat", 16_000), ("pet-quick-input", 18_000)]
    destroyed = [("pet-console", 12_000), ("pet-console", 15_000), ("pet-quick-input", 19_000)]
    final = {"created": 4, "destroyed": 3, "live": 1, "registryLive": 1, "nativeWebviews": 1}
    return {
        "events": [
            ledger("installed", 12),
            ledger("checkpoint", 900, reason="nsh-ready", **ZEROS),
            host("ready", 901),
            ledger("checkpoint", 10_000, reason="first-tool-window-request", **ZEROS),
            *[ledger("created", at_ms, label=label, seq=seq) for seq, (label, at_ms) in enumerate(created, start=1)],
            *[ledger("destroyed", at_ms, label=label) for label, at_ms in destroyed],
            ledger("checkpoint", 19_500, reason="request", **final),
            action("open-console"), action("open-console"), action("close-console"),
            action("quit"),
        ],
        "processRoles": ["host", "helper:SetStoreUpdateService"],
        "petOnlySeconds": 10,
        "steps": [
            ("pet-only", {**ZEROS, "firstToolWindowRequestMs": None}),
            ("console-open", {**ZEROS, "created": 1, "live": 1, "registryLive": 1, "nativeWebviews": 1}),
            ("console-refocus", {**ZEROS, "created": 1, "live": 1, "registryLive": 1, "nativeWebviews": 1}),
            ("chat-closed", {**ZEROS, "created": 3, "destroyed": 2, "live": 1, "registryLive": 1, "nativeWebviews": 1}),
            ("quick-input-closed", {**ZEROS, "created": 4, "destroyed": 3, "live": 1, "registryLive": 1, "nativeWebviews": 1}),
            ("final", final),
        ],
        "exitCode": 0,
        "leftoverWebkitProcesses": [],
    }


class CheckNshPetHostTests(unittest.TestCase):
    def test_environment_enables_the_trial_and_only_the_requested_fault(self):
        with patch.dict(checker.os.environ, {"ZPET_NSH_FAULT": "late-callback", "ZPET_IDLE_BREATHING_MODE": "nsh-static",
                                             "ZPET_DEV_OPEN_CHAT": "1"}):
            env = checker.host_env(Path("/tmp/p"))
            self.assertEqual(env["ZPET_NSH_PET_HOST"], "1")
            self.assertEqual(env["ZPET_NSH_OVERLAY"], "1")
            self.assertEqual(env["ZPET_TRIAL_HOST_CONTROL"], "1")
            self.assertNotIn("ZPET_NSH_FAULT", env)
            self.assertNotIn("ZPET_IDLE_BREATHING_MODE", env)
            self.assertNotIn("ZPET_DEV_OPEN_CHAT", env)
            self.assertEqual(env["ZPET_PROFILE_HOME"], "/tmp/p")
            self.assertEqual(env["ZPET_CREDENTIALS_FILE"], "/tmp/p/credentials.json")
            env = checker.host_env(Path("/tmp/p"), "hit-stall-blocked", delay_ms=500, stall_ms=600)
            self.assertEqual(env["ZPET_NSH_FAULT"], "hit-stall-blocked")
            self.assertEqual(env["ZPET_NSH_FAULT_DELAY_MS"], "500")
            self.assertEqual(env["ZPET_NSH_FAULT_STALL_MS"], "600")
            self.assertNotIn("ZPET_NSH_FAULT_STALL_MS", checker.host_env(Path("/tmp/p"), "view-init"))

    def test_ledger_passes_when_no_webview_precedes_the_first_tool_window(self):
        result = checker.verify_ledger(ledger_evidence())
        self.assertEqual(result["webviewsBeforeFirstToolWindow"], ZEROS)
        self.assertEqual(result["firstToolWindowRequestAtMs"], 10_000)
        self.assertEqual(result["petReadyAtMs"], 900)
        self.assertEqual(result["created"][0], ("pet-console", 10_100))
        self.assertEqual(result["finalWebviews"]["live"], 1)
        self.assertEqual(result["processRoles"], ["host", "helper:SetStoreUpdateService"])
        self.assertEqual(result["petOnlyAuditSeconds"], 10)

    def test_ledger_rejects_a_webview_before_the_request_or_during_the_pet_only_interval(self):
        evidence = ledger_evidence()
        evidence["events"][3] = ledger("checkpoint", 10_000, reason="first-tool-window-request",
                                       **{**ZEROS, "created": 1, "live": 1})
        with self.assertRaisesRegex(ValueError, "before the first tool window request"):
            checker.verify_ledger(evidence)

        evidence = ledger_evidence()
        evidence["processRoles"] = ["host", "WebContent"]
        with self.assertRaisesRegex(ValueError, "pet-only interval"):
            checker.verify_ledger(evidence)

        evidence = ledger_evidence()
        evidence["events"][3] = ledger("checkpoint", 800, reason="first-tool-window-request", **ZEROS)
        with self.assertRaisesRegex(ValueError, "before the pet was ready"):
            checker.verify_ledger(evidence)

    def test_ledger_rejects_a_hidden_chat_that_was_destroyed_or_disagreeing_counts(self):
        evidence = ledger_evidence()
        evidence["events"].insert(-1, ledger("destroyed", 17_000, label="pet-chat"))
        with self.assertRaisesRegex(ValueError, "unexpected destroyed labels"):
            checker.verify_ledger(evidence)

        evidence = ledger_evidence()
        final = dict(evidence["steps"][-1][1], registryLive=2)
        evidence["steps"][-1] = ("final", final)
        with self.assertRaisesRegex(ValueError, "disagree"):
            checker.verify_ledger(evidence)

        evidence = ledger_evidence()
        evidence["exitCode"] = 1
        with self.assertRaisesRegex(ValueError, "exited with 1"):
            checker.verify_ledger(evidence)

    def test_view_init_must_leave_nothing_that_captures(self):
        evidence = {"events": [host("shutdown", 400, capturing=False, released=False),
                               host("fault", 401, fault="view-init", outcome="torn-down", capturing=False)],
                    "exitCode": 101, "secondsToExit": 0.8, "stderr": ""}
        result = checker.verify_view_init(evidence)
        self.assertEqual(result, {"outcome": "process-exited", "exitCode": 101,
                                  "captureEverEnabled": False, "secondsToExit": 0.8})
        with self.assertRaisesRegex(ValueError, "reported ready"):
            checker.verify_view_init({**evidence, "events": evidence["events"] + [host("ready", 300)]})
        with self.assertRaisesRegex(ValueError, "captured"):
            checker.verify_view_init({**evidence, "events": evidence["events"] + [host("capture", 350)]})

    def test_missing_textures_hide_the_overlay_without_capturing(self):
        evidence = {
            "events": [host("ready", 500, fault="assets-missing"), host("view-unready", 5_500, outcome="hidden")],
            "onscreenWindowsBefore": 1, "onscreenWindowsAfter": 0, "engineReportedLoadFailure": True,
            "exitCode": 0,
        }
        result = checker.verify_assets_missing(evidence)
        self.assertEqual(result["hiddenAfterReadyMs"], 5_000)
        self.assertEqual(result["outcome"], "overlay-hidden")
        with self.assertRaisesRegex(ValueError, "captured"):
            checker.verify_assets_missing({**evidence, "events": evidence["events"] + [host("capture", 900)]})
        with self.assertRaisesRegex(ValueError, "stayed onscreen"):
            checker.verify_assets_missing({**evidence, "onscreenWindowsAfter": 1})

    def stall_evidence(self, stalled, blocked=None):
        events = [host("fault", 3_000, fault="hit-stall", blocked=blocked is not None, stallMs=stalled, capturing=True),
                  host("recover-request", 3_260, ageMs=260)]
        if blocked:
            events += [host("fault", 3_000 + blocked, fault="main-resumed"),
                       host("release", 3_002 + blocked, reason="watchdog-stall"),
                       host("recover", 3_002 + blocked, reason="watchdog-stall", ageMs=blocked + 4)]
        else:
            events += [host("release", 3_271, reason="watchdog-stall"),
                       host("recover", 3_271, reason="watchdog-stall", ageMs=272)]
        return {"events": events, "stallMs": blocked, "exitCode": 0}

    def test_a_stall_on_a_live_main_thread_releases_the_capture(self):
        result = checker.verify_stall(self.stall_evidence(2_000), expect_fail_stop=False)
        self.assertEqual(result["captureReleasedAfterFaultMs"], 271)
        self.assertEqual(result["staleAgeAtReleaseMs"], 272)
        self.assertNotIn("mainResumedAfterFaultMs", result)
        # A parked pointer leaves the end-to-end observation empty.
        self.assertEqual(result["lowerLayerMouseMovedAfterFaultMs"], [])
        evidence = self.stall_evidence(2_000)
        evidence["events"].append(host("lower-layer-input", 3_900, source="global-mouse-moved", afterFaultMs=900))
        self.assertEqual(checker.verify_stall(evidence, expect_fail_stop=False)["lowerLayerMouseMovedAfterFaultMs"], [900])
        with self.assertRaisesRegex(ValueError, r"injected 1000 ms, requested None ms"):
            checker.verify_stall(self.stall_evidence(1_000), expect_fail_stop=False)

    def test_a_blocked_main_thread_releases_once_it_resumes(self):
        result = checker.verify_stall(self.stall_evidence(600, blocked=600), expect_fail_stop=False)
        self.assertEqual(result["mainResumedAfterFaultMs"], 600)
        self.assertEqual(result["captureReleasedAfterFaultMs"], 602)
        evidence = self.stall_evidence(600, blocked=600)
        evidence["events"][2:] = [host("recover", 3_500, reason="watchdog-stall", ageMs=500),
                                  host("release", 3_500, reason="watchdog-stall"),
                                  host("fault", 3_600, fault="main-resumed")]
        with self.assertRaisesRegex(ValueError, "while the main thread was blocked"):
            checker.verify_stall(evidence, expect_fail_stop=False)

    def test_an_unconfirmed_release_stops_the_process_with_the_stall_exit_code(self):
        evidence = {
            "events": [host("fault", 3_000, fault="hit-stall", blocked=True, stallMs=3000, capturing=True),
                       host("recover-request", 3_260, ageMs=260),
                       host("fail-stop", 4_260, reason="input-release-unconfirmed", staleSinceMs=3_260)],
            "stallMs": 3000, "exitCode": 86, "faultObservedAt": 10.0, "hostExitedAt": 11.4,
        }
        result = checker.verify_stall(evidence, expect_fail_stop=True)
        self.assertEqual(result["captureHeldUntilProcessExitMs"], 1_260)
        self.assertAlmostEqual(result["processExitObservedAfterFaultSeconds"], 1.4)
        with self.assertRaisesRegex(ValueError, "exit code was 0"):
            checker.verify_stall({**evidence, "exitCode": 0}, expect_fail_stop=True)
        with self.assertRaisesRegex(ValueError, "although the main thread was blocked"):
            checker.verify_stall({**evidence, "events": evidence["events"] + [
                host("recover", 4_000, reason="watchdog-stall", ageMs=1_000)]}, expect_fail_stop=True)
        with self.assertRaisesRegex(ValueError, "fail-stopped"):
            checker.verify_stall(evidence, expect_fail_stop=False)

    def test_late_callbacks_are_ignored_and_the_surface_stays_unavailable(self):
        late = [host("late-callback", 9_500, source="timer", ignored=True, capturing=False, count=1),
                host("late-callback", 9_500, source="show", ignored=True, error="NSH pet surface is unavailable"),
                host("late-callback", 10_000, source="timer", ignored=True, capturing=False, count=2),
                host("late-callback", 10_000, source="show", ignored=True, error="NSH pet surface is unavailable")]
        evidence = {
            "events": [host("ready", 900), host("shutdown", 9_000, capturing=False), *late],
            "lateBeforeShutdown": 0, "onscreenWindowsAfterShutdown": 0,
            "showAfterShutdown": {"ok": False, "error": "NSH pet surface is unavailable"},
            "ledger": {"live": 0}, "exitCode": 0,
        }
        result = checker.verify_late_callback(evidence)
        self.assertEqual(result["lateCallbacksIgnored"], 4)
        self.assertEqual(result["outcome"], "ignored-and-unavailable")
        with self.assertRaisesRegex(ValueError, "was not ignored"):
            checker.verify_late_callback({**evidence, "events": [
                *evidence["events"][:2], host("late-callback", 9_100, source="timer", ignored=False), *late]})
        with self.assertRaisesRegex(ValueError, "resurrected"):
            checker.verify_late_callback({**evidence, "showAfterShutdown": {"ok": True}})
        with self.assertRaisesRegex(ValueError, "captured"):
            checker.verify_late_callback({**evidence, "events": [
                *evidence["events"], host("late-callback", 10_500, source="timer", ignored=True, capturing=True)]})


if __name__ == "__main__":
    unittest.main()
