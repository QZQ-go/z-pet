import importlib.util
import json
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


MODULE_PATH = Path(__file__).with_name("sample-mac-idle-breathing.py")
SPEC = importlib.util.spec_from_file_location("sample_mac_idle_breathing", MODULE_PATH)
sampler = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sampler)


class SampleMacIdleBreathingTests(unittest.TestCase):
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

    def test_restore_does_not_activate_an_already_visible_window(self):
        proc = Mock(pid=100)
        proc.poll.return_value = None
        with patch.object(sampler, "wait_for_window_state", side_effect=[TimeoutError(), {"onscreen": True}]), \
                patch.object(sampler, "window_state", return_value={"onscreen": True}), \
                patch.object(sampler.subprocess, "run") as activate:
            state = sampler.restore_pet_window("app", Path("profile"), proc, "probe", (392, 512), Queue(), [], 20)

        self.assertEqual(state["recoveryPath"], "system-presence-menu")
        activate.assert_not_called()

    def test_restore_does_not_activate_after_process_exits(self):
        proc = Mock(pid=100)
        proc.poll.side_effect = [None, 1]
        with patch.object(sampler, "wait_for_window_state", side_effect=TimeoutError()), \
                patch.object(sampler, "window_state", return_value={"onscreen": False}), \
                patch.object(sampler.subprocess, "run") as activate:
            with self.assertRaisesRegex(RuntimeError, "exited before single-instance recovery"):
                sampler.restore_pet_window("app", Path("profile"), proc, "probe", (392, 512), Queue(), [], 20)

        activate.assert_not_called()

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

    def test_window_state_matches_hidden_window_by_viewport(self):
        payload = '{"windows":[{"bounds":{"X":10,"Y":20,"Width":392,"Height":512},"onscreen":false}],"cursor":[0,0]}'
        with patch.object(sampler, "capture", return_value=payload.encode("utf-8")):
            state = sampler.window_state("probe", 100, (392, 512))

        self.assertFalse(state["onscreen"])
        self.assertEqual(state["bounds"]["X"], 10)


if __name__ == "__main__":
    unittest.main()
