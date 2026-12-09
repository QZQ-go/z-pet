import importlib.util
from pathlib import Path
from queue import Queue
import unittest
from unittest.mock import patch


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
            {"event": "visibility", "hostMonotonic": 5, "visible": True, "active": True,
             "renderer": "raf", "callbacks": 12, "stops": 1},
        ]

        state = sampler.assert_hidden_driver_stopped(events, "raf")
        self.assertEqual(state["hidden"]["callbacks"], state["restored"]["callbacks"])

        events[-1]["callbacks"] = 13
        with self.assertRaisesRegex(ValueError, "rAF callbacks continued"):
            sampler.assert_hidden_driver_stopped(events, "raf")

    def test_visibility_assertion_requires_waapi_cancellation(self):
        events = [
            {"event": "visibility", "hostMonotonic": 1, "visible": True, "active": True,
             "renderer": "waapi", "stops": 0},
            {"event": "visibility", "hostMonotonic": 2, "visible": False, "active": False,
             "renderer": None, "stops": 1, "targetAnimationCount": 0},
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
        self.assertEqual([event["event"] for event in pending], ["activity", "activity", "snapshot"])

    def test_window_state_matches_hidden_window_by_viewport(self):
        payload = '{"windows":[{"bounds":{"X":10,"Y":20,"Width":392,"Height":512},"onscreen":false}],"cursor":[0,0]}'
        with patch.object(sampler, "capture", return_value=payload.encode("utf-8")):
            state = sampler.window_state("probe", 100, (392, 512))

        self.assertFalse(state["onscreen"])
        self.assertEqual(state["bounds"]["X"], 10)


if __name__ == "__main__":
    unittest.main()
