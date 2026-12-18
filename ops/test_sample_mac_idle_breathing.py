import ctypes
import importlib.util
import json
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch


MODULE_PATH = Path(__file__).with_name("sample-mac-idle-breathing.py")
SPEC = importlib.util.spec_from_file_location("sample_mac_idle_breathing", MODULE_PATH)
sampler = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sampler)


class SampleMacIdleBreathingTests(unittest.TestCase):
    def test_nsh_host_is_a_separate_isolated_native_sampler_arm(self):
        self.assertEqual(sampler.ENGINES["nsh-host"]["renderer"], "nsh")
        self.assertEqual(sampler.ENGINES["nsh-host"]["modes"], ("nsh-static", "nsh-breathing"))
        self.assertIsNone(sampler.ENGINES["nsh-host"]["bundleId"])

    def test_native_process_scope_includes_app_assigned_helpers(self):
        metrics = sampler.ProcessMetrics.__new__(sampler.ProcessMetrics)
        metrics.existing = set()
        metrics.attribution = lambda: {
            100: (1, "/Applications/z-pet.app/Contents/MacOS/z-pet", "owner-1"),
            101: (100, "/Applications/z-pet.app/Contents/MacOS/zpet-node", "owner-1"),
        }
        self.assertEqual(
            metrics.select(100, False),
            {"host": 100, "helper:zpet-node": 101},
        )

    def test_native_process_scope_rejects_any_webkit_child(self):
        metrics = sampler.ProcessMetrics.__new__(sampler.ProcessMetrics)
        metrics.existing = set()
        metrics.attribution = lambda: {
            100: (1, "/Applications/z-pet.app/Contents/MacOS/z-pet", "owner-1"),
            101: (100, "com.apple.WebKit.WebContent", "owner-1"),
        }
        with self.assertRaisesRegex(ValueError, "owns WebKit"):
            metrics.select(100, False)

    def test_zp0213_renderer_and_energy_schema(self):
        self.assertEqual(sampler.ENGINES["zp0213"]["bundleId"], "com.qzq.zpet.zp0213.webview")
        self.assertIn("raf30", sampler.ENGINES["zp0213"]["modes"])
        self.assertEqual(sampler.expected_renderer("raf30"), "raf")
        self.assertEqual(sampler.expected_renderer("waapi"), "waapi")
        self.assertEqual(sampler.RusageV6.energy_nj.offset, 336)
        self.assertEqual(ctypes.sizeof(sampler.RusageV6), 464)
        rates, total = sampler.process_energy_rates(
            {"host": {"processCpuEnergyProxyNj": 100}, "WebContent": {"processCpuEnergyProxyNj": 40}},
            {"host": {"processCpuEnergyProxyNj": 250}, "WebContent": {"processCpuEnergyProxyNj": 100}},
            5,
        )
        self.assertEqual(rates, {"host": 30, "WebContent": 12})
        self.assertEqual(total, 42)

    def test_energy_rate_is_null_when_counter_is_unavailable(self):
        self.assertEqual(
            sampler.process_energy_rates(
                {"host": {"processCpuEnergyProxyNj": None}},
                {"host": {"processCpuEnergyProxyNj": None}},
                5,
            ),
            ({"host": None}, None),
        )

    def test_legacy_sample_ignores_driver_events_before_phase(self):
        events = Queue()
        sampler.read_samples([
            sampler.PREFIX + json.dumps({"event": "driver-start", "mode": "raf30"}),
            sampler.PREFIX + json.dumps({
                "phase": "start", "mode": "raf30", "renderer": "raf",
                "active": True, "visible": True, "image": {"width": 1},
            }),
        ], events)
        sample = sampler.receive_sample(events, 1, "start", "raf30", "raf")
        self.assertGreater(sample["hostMonotonic"], 0)

    def test_overlay_scene_requires_matching_motion_and_bounds_except_for_arm_fps(self):
        def result(mode, source, fps, x):
            scene = {
                "viewport": [1920, 956], "dpr": 2, "stage": [x, 480, 320, 440],
                "policy": {"targetFps": fps, "translateYPx": 4},
                "image": {"src": source, "width": 1529, "height": 2048},
            }
            sampler.validate_overlay(scene, (1920, 956), mode)
            return sampler.overlay_conditions({"scene": scene, "windowBounds": {}}, cross_engine=True)

        a = result("waapi", "web", 60, 800)
        sampler.compare_overlay(a, result("raf30", "web", 30, 800.5))
        sampler.compare_overlay(a, result("nsh-breathing", "native", 60, 800))
        with self.assertRaisesRegex(ValueError, "geometry changed"):
            sampler.compare_overlay(a, result("raf", "web", 60, 802))
        with self.assertRaisesRegex(ValueError, "Expected 30 FPS"):
            result("raf30", "web", 60, 800)

    def test_product_scene_signature_matches_small_and_overlay_arms_without_matching_viewport(self):
        policy = {
            "targetFps": 60, "translateYPx": 4, "rotateDeg": 1.6,
            "scaleAmplitude": 0.018, "breatheCycleMs": 4800,
        }
        small = {
            "viewport": [392, 512], "dpr": 2,
            "image": {"src": "tauri://small", "width": 1529, "height": 2048},
            "policy": dict(policy),
        }
        overlay = {
            "viewport": [1920, 967], "dpr": 2.0,
            "image": {"src": "xiaoz-idle.webp", "width": 1529, "height": 2048},
            "policy": dict(policy), "stage": [800, 491, 320, 440],
        }
        self.assertEqual(
            sampler.product_scene_signature(small),
            sampler.product_scene_signature(overlay),
        )
        self.assertNotEqual(small["viewport"], overlay["viewport"])
        overlay["policy"]["translateYPx"] = 6
        self.assertNotEqual(
            sampler.product_scene_signature(small),
            sampler.product_scene_signature(overlay),
        )

    def test_overlay_cursor_may_rest_only_outside_stage(self):
        viewport = (1920, 956)
        state = {"bounds": {"X": 0, "Y": 30, "Width": 1920, "Height": 956},
                 "onscreen": True, "cursor": [801, 509]}
        stage = [800, 480, 320, 440]
        with patch.object(sampler, "window_state", return_value=state):
            self.assertEqual(sampler.visible_window("probe", 100, viewport, stage), state["bounds"])
            state["cursor"] = [801, 510]
            with self.assertRaisesRegex(sampler.Perturbed, "pointer entered"):
                sampler.visible_window("probe", 100, viewport, stage)

    def test_overlay_environment_preserves_small_windows_and_selects_30_fps_only_for_raf30(self):
        viewport = (1920, 956)
        with (
            TemporaryDirectory() as directory,
            patch.object(sampler.subprocess, "Popen") as popen,
            patch.object(sampler, "sample_processes"),
        ):
            for engine, mode, size in (
                ("zp0213", "raf30", viewport), ("zp0213", "raf", viewport),
                ("webkit", "raf", None), ("nsh", "nsh-breathing", viewport),
                ("nsh", "nsh-breathing", None),
                ("nsh-host", "nsh-breathing", viewport),
            ):
                sampler.run_case(
                    "binary", Path(directory), "helper", MagicMock(), 1, mode, 5,
                    engine not in ("nsh", "nsh-host"), sampler.expected_renderer(mode), 1, engine, size,
                )
                env = popen.call_args.kwargs["env"]
                self.assertEqual(env.get("ZPET_IDLE_BREATHING_FPS"), "30" if mode == "raf30" else None)
                self.assertEqual(env.get("ZPET_PET_WINDOW_MODE"),
                                 "single-display-overlay" if engine == "zp0213" else None)
                self.assertEqual(env.get("ZPET_NSH_OVERLAY"), "1" if engine == "nsh-host" or (engine == "nsh" and size) else None)
                self.assertEqual(env.get("ZPET_NSH_PET_HOST"), "1" if engine == "nsh-host" else None)

    def test_activity_segments_count_automatic_action_once_until_idle_returns(self):
        events = [
            {"event": "snapshot", "hostMonotonic": 0, "activity": {"mode": "idle", "actionId": None}},
            {"event": "activity", "hostMonotonic": 1, "activity": {
                "mode": "free-activity", "actionId": "wave", "actionLabel": "Wave",
                "triggerType": "automatic",
            }},
            {"event": "activity", "hostMonotonic": 2, "activity": {
                "mode": "free-activity", "actionId": "wave", "actionLabel": "Wave",
                "triggerType": "automatic", "transitioning": True,
            }},
            {"event": "activity", "hostMonotonic": 3, "activity": {"mode": "idle", "actionId": None}},
            {"event": "driver-start", "hostMonotonic": 3.1, "active": True, "renderer": "waapi"},
        ]

        self.assertTrue(sampler.saw_automatic_action_return(events))
        self.assertEqual(
            sampler.summarize_automatic_actions(events, 0, 4),
            [{"actionId": "wave", "actionLabel": "Wave", "count": 1, "seconds": 2}],
        )

    def test_visibility_assertion_requires_idle_driver_stop_and_restore(self):
        events = [
            {"event": "visibility", "hostMonotonic": 1, "visible": True, "active": True,
             "renderer": "raf", "callbacks": 10, "stops": 0},
            {"event": "visibility", "hostMonotonic": 2, "visible": False, "active": False,
             "renderer": None, "callbacks": 12, "stops": 1, "targetAnimationCount": 0},
            {"event": "visibility", "hostMonotonic": 5, "visible": True, "active": False,
             "callbacks": 12, "activity": {"triggerType": "automatic"}},
            {"event": "driver-start", "hostMonotonic": 6, "visible": True, "active": True,
             "mode": "raf", "renderer": "raf", "callbacks": 12, "stops": 1},
        ]

        state = sampler.assert_hidden_driver_stopped(events, "raf", 4, 7)
        self.assertFalse(state["restored"]["active"])
        self.assertEqual(state["hidden"]["callbacks"], state["resumed"]["callbacks"])

        events[-1]["callbacks"] = 13
        with self.assertRaisesRegex(ValueError, "rAF callbacks continued"):
            sampler.assert_hidden_driver_stopped(events, "raf", 4, 7)
        with self.assertRaisesRegex(ValueError, "did not resume during the restored interval"):
            sampler.assert_hidden_driver_stopped(events, "raf", 4, 5.5)

    def test_visibility_assertion_rejects_a_driver_start_while_hidden(self):
        events = [
            {"event": "visibility", "hostMonotonic": 2, "visible": False, "active": False, "callbacks": 12},
            {"event": "driver-start", "hostMonotonic": 3, "visible": True, "active": True,
             "mode": "raf", "renderer": "raf", "callbacks": 12},
            {"event": "visibility", "hostMonotonic": 5, "visible": True, "active": True, "callbacks": 12},
        ]
        with self.assertRaisesRegex(ValueError, "before the window was shown"):
            sampler.assert_hidden_driver_stopped(events, "raf", 4, 7)

        events[1].update(hostMonotonic=4.5, visible=False)
        with self.assertRaisesRegex(ValueError, "before the window was shown"):
            sampler.assert_hidden_driver_stopped(events, "raf", 4, 7)

    def test_visibility_assertion_requires_waapi_cancellation(self):
        events = [
            {"event": "visibility", "hostMonotonic": 1, "visible": True, "active": True,
             "renderer": "waapi", "stops": 0},
            {"event": "visibility", "hostMonotonic": 2, "visible": False, "active": False,
             "renderer": None, "stops": 1, "targetAnimationCount": 0},
            {"event": "driver-start", "hostMonotonic": 4.9, "visible": True, "active": True,
             "mode": "waapi", "renderer": "waapi", "targetAnimationCount": 1},
            {"event": "visibility", "hostMonotonic": 5, "visible": True, "active": True,
             "renderer": "waapi", "stops": 1},
        ]

        sampler.assert_hidden_driver_stopped(events, "waapi")
        events[1]["stops"] = 0
        with self.assertRaisesRegex(ValueError, "cancellation was not observed"):
            sampler.assert_hidden_driver_stopped(events, "waapi")

    def test_initial_snapshot_retains_events_emitted_before_snapshot(self):
        events = Queue()
        events.put((1.0, '{"event":"activity","activity":{"mode":"idle"}}'))
        events.put((2.0, '{"event":"snapshot","mode":"raf","active":true,"visible":true,"renderer":"raf","viewport":[392,512],"image":{"width":1}}'))

        snapshot, pending = sampler.receive_initial_snapshot(events, 1, "raf")

        self.assertEqual(snapshot["hostMonotonic"], 2.0)
        self.assertEqual([event["event"] for event in pending], ["activity", "snapshot"])

    def test_partial_result_retains_original_error_after_app_exit(self):
        events = Queue()
        events.put((1.0, '{"event":"activity"}'))
        events.put(None)
        with TemporaryDirectory() as directory:
            path = Path(directory) / "partial.json"
            sampler.save_incomplete_result(path, events, [], [], True, "raf", TimeoutError("original"))
            result = json.loads(path.read_text())

        self.assertEqual(result["error"], "TimeoutError: original")
        self.assertIn("Experiment app exited", result["eventDrainError"])
        self.assertEqual(result["events"], [{"event": "activity", "hostMonotonic": 1.0}])

    def test_interaction_requires_both_click_targets_and_waapi_flip(self):
        head = {"event": "activity", "activity": {"mode": "feedback-head-pat", "transitioning": True}}
        landed = {"event": "activity", "activity": {"mode": "feedback-head-pat", "transitioning": False}}
        body = {"event": "activity", "activity": {
            "mode": "feedback-shy", "actionId": "custom-template", "triggerType": "manual", "transitioning": False,
        }}
        idle = {"event": "driver-start", "active": True, "activity": {"mode": "idle"}}
        sampler.validate_interaction([head, landed, body, idle], "waapi")
        sampler.validate_interaction([landed, body, idle], "raf")

        with self.assertRaisesRegex(ValueError, "body click feedback"):
            sampler.validate_interaction([head, landed, idle], "waapi")
        with self.assertRaisesRegex(ValueError, "completed head or body feedback flip"):
            sampler.validate_interaction([landed, body, idle], "waapi")
        with self.assertRaisesRegex(ValueError, "idle breathing resuming"):
            sampler.validate_interaction([landed, idle, body], "raf")

    def test_resume_preserves_half_pair_and_reuses_verified_pair(self):
        args = SimpleNamespace(resume=True, host_visibility=False, metrics_only=False, pilot_visible_seconds=120, transition_timeout=180, rounds=2)
        activities = [
            {"event": "activity", "activity": {"mode": "feedback-head-pat", "transitioning": True}},
            {"event": "activity", "activity": {"mode": "feedback-head-pat", "transitioning": False}},
            {"event": "activity", "activity": {"mode": "feedback-shy", "transitioning": False}},
            {"event": "driver-start", "active": True, "activity": {"mode": "idle"}},
        ]

        def formal_result(mode):
            return {
                "status": "complete", "pilot": False, "mode": mode,
                "scene": {}, "initialWindow": {"bounds": {}}, "pids": {"z-pet": 100},
                "phases": [{"name": "visible-natural", "automaticActions": []}, {
                    "name": "click-and-flip-review", "visualReviewPassed": True, "events": activities,
                }],
            }

        with TemporaryDirectory() as directory:
            output = Path(directory)
            for mode in ("raf", "waapi"):
                sampler.write_json(output / f"pilot-{mode}.json", {"status": "complete", "pilot": True, "mode": mode})
                sampler.write_json(output / f"1-{mode}.json", formal_result(mode))
            sampler.write_json(output / "2-waapi.json", formal_result("waapi"))
            with patch.object(sampler, "launch_natural_case", side_effect=lambda *args, **kwargs: formal_result(args[5])) as launch:
                sampler.run_natural_protocol("app", output, "probe", None, args, {})

            self.assertEqual([(call.args[4], call.args[5]) for call in launch.call_args_list], [(2, "waapi"), (2, "raf")])
            self.assertEqual(len(list((output / "previous-attempts").glob("*/2-waapi.json"))), 1)
            self.assertTrue((output / "1-action-distribution.json").is_file())

    def test_resume_rejects_changed_binary_or_display(self):
        metadata = {
            "binarySha256": "same-build", "bundleVersion": "1", "scenario": "natural",
            "naturalProtocol": {}, "pilotVisibleSeconds": 120, "cpu": "Apple Silicon",
            "macOS": "27", "macOSBuild": "1", "power": "AC", "displays": [{"resolution": "1920x1080"}],
        }
        sampler.validate_resume_metadata(metadata, metadata)
        with self.assertRaisesRegex(ValueError, "different binarySha256"):
            sampler.validate_resume_metadata(metadata, {**metadata, "binarySha256": "new-build"})
        with self.assertRaisesRegex(ValueError, "different displays"):
            sampler.validate_resume_metadata(metadata, {**metadata, "displays": []})

    def test_legacy_sample_rejects_cursor_inside_the_pet(self):
        state = {"bounds": {"X": 10, "Y": 20, "Width": 392, "Height": 512}, "onscreen": True, "cursor": [10, 20]}
        with patch.object(sampler, "window_state", return_value=state):
            with self.assertRaisesRegex(ValueError, "pointer entered"):
                sampler.visible_window("probe", 100, (392, 512))

    def test_window_state_matches_hidden_window_by_viewport(self):
        payload = ('{"windows":[{"bounds":{"X":10,"Y":20,"Width":392,"Height":512},"onscreen":false}],'
                   '"cursor":[0,0],"displayAsleep":false}')
        with patch.object(sampler, "capture", return_value=payload.encode("utf-8")):
            state = sampler.window_state("probe", 100, (392, 512))

        self.assertFalse(state["onscreen"])
        self.assertEqual(state["bounds"]["X"], 10)

    def test_window_state_treats_a_sleeping_display_as_perturbed(self):
        payload = ('{"windows":[{"bounds":{"X":10,"Y":20,"Width":392,"Height":512},"onscreen":true}],'
                   '"cursor":[0,0],"displayAsleep":true}')
        with patch.object(sampler, "capture", return_value=payload.encode("utf-8")):
            with self.assertRaisesRegex(sampler.Perturbed, "display went to sleep"):
                sampler.window_state("probe", 100, (392, 512))


if __name__ == "__main__":
    unittest.main()
