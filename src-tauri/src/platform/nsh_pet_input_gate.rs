//! Platform-neutral input gate for the isolated NSH pet host trial (ZP-2026-0215).
//! The transparent overlay may only capture the pointer while a fresh hit sample
//! says so. AppKit applies the returned transitions and a watchdog thread acts on
//! [`InputGate::stale_capture`]; the decision table is replayed here without AppKit.

use std::time::Instant;

/// A capture older than this is no longer justified by a hit sample.
pub(crate) const STALL_THRESHOLD_MS: u64 = 250;
/// The main thread has this long to apply a forced release before fail-stop.
pub(crate) const RELEASE_GRACE_MS: u64 = 1_000;
/// Watchdog poll interval; it bounds how precisely the two thresholds apply.
pub(crate) const WATCHDOG_POLL_MS: u64 = 50;
/// Distinct process exit code for "input capture could not be released".
pub(crate) const INPUT_STALL_EXIT_CODE: i32 = 86;

static PROCESS_START: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();

/// Monotonic milliseconds since the gate module was first touched in this process.
pub(crate) fn since_start_ms() -> u64 {
    PROCESS_START
        .get_or_init(Instant::now)
        .elapsed()
        .as_millis() as u64
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Transition {
    Capture,
    Release,
    Keep,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ReleaseReason {
    PointerLeft,
    Hidden,
    Shutdown,
    WatchdogStall,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Outcome {
    pub(crate) transition: Transition,
    pub(crate) reason: Option<ReleaseReason>,
}

impl Outcome {
    const KEEP: Outcome = Outcome {
        transition: Transition::Keep,
        reason: None,
    };

    fn release(reason: ReleaseReason) -> Outcome {
        Outcome {
            transition: Transition::Release,
            reason: Some(reason),
        }
    }
}

#[derive(Debug)]
pub(crate) struct InputGate {
    alive: bool,
    visible: bool,
    capturing: bool,
    pointer_down: bool,
    last_update_ms: Option<u64>,
    late_callbacks: u64,
}

impl InputGate {
    pub(crate) const fn new() -> Self {
        Self {
            alive: false,
            visible: false,
            capturing: false,
            pointer_down: false,
            last_update_ms: None,
            late_callbacks: 0,
        }
    }
}

impl Default for InputGate {
    fn default() -> Self {
        Self::new()
    }
}

impl InputGate {
    pub(crate) fn activate(&mut self) {
        self.alive = true;
    }

    pub(crate) fn is_alive(&self) -> bool {
        self.alive
    }

    pub(crate) fn is_capturing(&self) -> bool {
        self.capturing
    }

    pub(crate) fn late_callbacks(&self) -> u64 {
        self.late_callbacks
    }

    /// A fresh hit sample: the pointer is (`on_pet`) or is not on the silhouette.
    pub(crate) fn hit(&mut self, on_pet: bool, at_ms: u64) -> Outcome {
        if !self.alive {
            // A timer or monitor that outlived the surface must never capture.
            self.late_callbacks += 1;
            return Outcome::KEEP;
        }
        if !self.visible {
            return self.release_if_capturing(ReleaseReason::Hidden);
        }
        self.last_update_ms = Some(at_ms);
        if self.pointer_down {
            // A gesture owns the capture until the button comes back up.
            return Outcome::KEEP;
        }
        self.set_capturing(on_pet, ReleaseReason::PointerLeft)
    }

    pub(crate) fn pointer_down(&mut self, down: bool) {
        self.pointer_down = down;
    }

    pub(crate) fn show(&mut self) {
        self.visible = true;
        self.capturing = false;
        self.last_update_ms = None;
    }

    pub(crate) fn hide(&mut self) -> Outcome {
        self.visible = false;
        self.release_if_capturing(ReleaseReason::Hidden)
    }

    /// Nothing may capture after this; later samples count as late callbacks.
    pub(crate) fn shutdown(&mut self) -> Outcome {
        self.alive = false;
        self.visible = false;
        self.release_if_capturing(ReleaseReason::Shutdown)
    }

    /// Capture without a fresh sample for [`STALL_THRESHOLD_MS`].
    pub(crate) fn stale_capture(&self, at_ms: u64) -> bool {
        self.alive
            && self.visible
            && self.capturing
            && self
                .last_update_ms
                .is_none_or(|updated| at_ms.saturating_sub(updated) >= STALL_THRESHOLD_MS)
    }

    /// Age of the newest hit sample, for the recovery log.
    pub(crate) fn update_age_ms(&self, at_ms: u64) -> Option<u64> {
        self.last_update_ms.map(|updated| at_ms.saturating_sub(updated))
    }

    /// The watchdog's decision: drop the capture regardless of the stale sample.
    pub(crate) fn force_release(&mut self) -> Outcome {
        self.release_if_capturing(ReleaseReason::WatchdogStall)
    }

    /// The watchdog's recovery on the main thread, with the sample age at that
    /// moment. A fresh sample that landed first keeps its legitimate capture.
    pub(crate) fn recover(&mut self, at_ms: u64) -> (Option<u64>, Outcome) {
        let age = self.update_age_ms(at_ms);
        let outcome = if self.stale_capture(at_ms) {
            self.force_release()
        } else {
            Outcome::KEEP
        };
        (age, outcome)
    }

    /// Fault injection only: hold the capture without taking a hit sample.
    pub(crate) fn inject_capture(&mut self) {
        self.capturing = self.alive && self.visible;
    }

    fn set_capturing(&mut self, capturing: bool, reason: ReleaseReason) -> Outcome {
        if capturing == self.capturing {
            return Outcome::KEEP;
        }
        self.capturing = capturing;
        if capturing {
            Outcome {
                transition: Transition::Capture,
                reason: None,
            }
        } else {
            Outcome::release(reason)
        }
    }

    fn release_if_capturing(&mut self, reason: ReleaseReason) -> Outcome {
        if self.capturing {
            self.capturing = false;
            Outcome::release(reason)
        } else {
            Outcome::KEEP
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(reason: ReleaseReason) -> Outcome {
        Outcome::release(reason)
    }

    const CAPTURE: Outcome = Outcome {
        transition: Transition::Capture,
        reason: None,
    };

    fn live() -> InputGate {
        let mut gate = InputGate::default();
        gate.activate();
        gate.show();
        gate
    }

    #[test]
    fn a_view_init_failure_never_arms_the_gate() {
        let mut gate = InputGate::default();

        assert_eq!(gate.hit(true, 0), Outcome::KEEP);
        assert!(!gate.is_capturing());
        assert!(!gate.stale_capture(10_000));
        assert_eq!(gate.shutdown(), Outcome::KEEP);
    }

    #[test]
    fn capture_follows_fresh_samples_and_a_gesture_keeps_it() {
        let mut gate = live();

        assert_eq!(gate.hit(true, 100), CAPTURE);
        assert_eq!(gate.hit(true, 116), Outcome::KEEP);
        gate.pointer_down(true);
        assert_eq!(gate.hit(false, 133), Outcome::KEEP);
        assert!(gate.is_capturing());
        gate.pointer_down(false);
        assert_eq!(gate.hit(false, 150), release(ReleaseReason::PointerLeft));
        assert_eq!(gate.hit(false, 166), Outcome::KEEP);
    }

    #[test]
    fn a_stall_is_only_stale_while_capturing() {
        let mut gate = live();
        gate.hit(false, 100);
        assert!(!gate.stale_capture(100 + STALL_THRESHOLD_MS + 5_000));

        gate.hit(true, 200);
        assert!(!gate.stale_capture(200 + STALL_THRESHOLD_MS - 1));
        assert!(gate.stale_capture(200 + STALL_THRESHOLD_MS));
        assert_eq!(gate.update_age_ms(900), Some(700));

        assert_eq!(gate.force_release(), release(ReleaseReason::WatchdogStall));
        assert!(!gate.stale_capture(900));
        assert_eq!(gate.force_release(), Outcome::KEEP);
        // The next fresh sample decides again.
        assert_eq!(gate.hit(false, 950), Outcome::KEEP);
        assert_eq!(gate.hit(true, 966), CAPTURE);
    }

    #[test]
    fn recovery_keeps_a_capture_that_a_fresh_sample_justified() {
        let mut gate = live();
        gate.hit(true, 100);

        assert_eq!(
            gate.recover(116),
            (Some(16), Outcome { transition: Transition::Keep, reason: None })
        );
        assert!(gate.is_capturing());
        assert_eq!(
            gate.recover(100 + STALL_THRESHOLD_MS),
            (Some(STALL_THRESHOLD_MS), release(ReleaseReason::WatchdogStall))
        );
        assert!(!gate.is_capturing());
    }

    #[test]
    fn hiding_and_shutdown_release_but_a_hidden_gate_never_captures() {
        let mut gate = live();
        gate.hit(true, 100);
        assert_eq!(gate.hide(), release(ReleaseReason::Hidden));
        assert_eq!(gate.hit(true, 200), Outcome::KEEP);
        assert!(!gate.is_capturing());
        assert!(!gate.stale_capture(10_000));

        gate.show();
        assert_eq!(gate.hit(true, 300), CAPTURE);
        assert_eq!(gate.shutdown(), release(ReleaseReason::Shutdown));
    }

    #[test]
    fn callbacks_after_shutdown_are_counted_and_never_capture() {
        let mut gate = live();
        gate.hit(true, 100);

        assert_eq!(gate.shutdown(), release(ReleaseReason::Shutdown));
        assert_eq!(gate.hit(true, 200), Outcome::KEEP);
        assert_eq!(gate.hit(true, 216), Outcome::KEEP);
        gate.inject_capture();
        assert!(!gate.is_capturing());
        assert_eq!(gate.hide(), Outcome::KEEP);
        assert_eq!(gate.shutdown(), Outcome::KEEP);
        assert!(!gate.stale_capture(10_000));
        assert_eq!(gate.late_callbacks(), 2);
    }

    #[test]
    fn an_injected_capture_goes_stale_after_the_threshold() {
        let mut gate = live();
        gate.hit(false, 1_000);

        gate.inject_capture();
        assert!(gate.is_capturing());
        assert!(!gate.stale_capture(1_000 + STALL_THRESHOLD_MS - 1));
        assert!(gate.stale_capture(1_000 + STALL_THRESHOLD_MS));
        assert_eq!(gate.force_release(), release(ReleaseReason::WatchdogStall));
    }

    #[test]
    fn thresholds_leave_time_for_the_main_thread_to_acknowledge() {
        assert!(STALL_THRESHOLD_MS < RELEASE_GRACE_MS);
        assert!(WATCHDOG_POLL_MS <= STALL_THRESHOLD_MS / 4);
        assert_ne!(INPUT_STALL_EXIT_CODE, 0);
        let first = since_start_ms();
        assert!(since_start_ms() >= first);
    }
}
