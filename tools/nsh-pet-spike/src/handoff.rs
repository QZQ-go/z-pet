//! Resolved targets for the isolated spike. The host owns hold times and leases.
//! Both the UI and the deterministic NSH Graph tests consume these same tracks.
use nsh_core::prelude::{Easing, Keyframe, KeyframeTiming, Timing};

pub const FLIP_MS: u64 = 680;
const EASE: Easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
pub const FLIP: Timing = Timing::new(FLIP_MS as f32, EASE).frame_rate(60.0);
const SETTLE: Timing = Timing::new(160.0, EASE).frame_rate(60.0);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Material {
    Idle,
    HeadPat,
    Working,
}

impl Material {
    pub fn file(self) -> &'static str {
        match self {
            Self::Idle => "xiaoz-idle.webp",
            Self::HeadPat => "xiaoz-feedback-head-pat.webp",
            Self::Working => "xiaoz-working.webp",
        }
    }

    pub fn offset(self) -> (f32, f32) {
        // Centers of alpha >= 96 bounds, with the bottom row exclusive.
        let (center, bottom) = match self {
            Self::Idle => (766.0, 1980.0),
            Self::HeadPat => (766.0, 1981.0),
            Self::Working => (766.0, 1988.0),
        };
        let scale = super::OVERLAY_SIZE.0 / 1529.0;
        (
            (764.5 - center) * scale,
            super::OVERLAY_SIZE.1 / 2.0 - (bottom - 1024.0) * scale,
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Target {
    Idle,
    HeadPat,
    Working { lease: u64 },
}

impl Target {
    pub fn material(self) -> Material {
        match self {
            Self::Idle => Material::Idle,
            Self::HeadPat => Material::HeadPat,
            Self::Working { .. } => Material::Working,
        }
    }

    pub fn tap(self) -> Self {
        if self == Self::HeadPat {
            Self::Idle
        } else {
            Self::HeadPat
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Handoff {
    pub faces: [Material; 2],
    pub target: Target,
    pub generation: u64,
    pub side: usize,
    pub flipping: bool,
    pub once: bool,
}

impl Default for Handoff {
    fn default() -> Self {
        Self {
            faces: [Material::Idle, Material::HeadPat],
            target: Target::Idle,
            generation: 0,
            side: 0,
            flipping: false,
            once: false,
        }
    }
}

pub fn visible_side(angle: f32) -> usize {
    usize::from(angle >= 90.0)
}

impl Handoff {
    pub fn tap_target(self, generation: u64) -> Option<Target> {
        (!self.flipping && self.generation == generation).then(|| self.target.tap())
    }

    // Reserve the generation before reading the UI thread. Two replacements
    // can arrive in one turn, or the old flip may already have queued its end.
    pub fn begin(&mut self, target: Target) -> bool {
        if self.target == target {
            return false;
        }
        self.target = target;
        self.generation += 1;
        self.flipping = true;
        self.once = false;
        true
    }

    pub fn aim(&mut self, generation: u64, angle: f32) -> bool {
        if !self.flipping || self.generation != generation || !(0.0..=180.0).contains(&angle) {
            return false;
        }
        let visible = visible_side(angle);
        self.side = if self.faces[visible] == self.target.material() {
            visible
        } else {
            1 - visible
        };
        self.faces[self.side] = self.target.material();
        // Reversing to the still-visible working face preserves its lease.
        // Its old pop settles in place instead of replaying the entry.
        self.once = self.side != visible && matches!(self.target, Target::Working { .. });
        true
    }

    pub fn land(&mut self, generation: u64) -> bool {
        if self.generation != generation || !self.flipping {
            return false;
        }
        self.flipping = false;
        true
    }

    pub fn complete_once(&mut self, generation: u64) -> bool {
        if self.generation != generation || !self.once {
            return false;
        }
        self.once = false;
        true
    }

    pub fn can_expire(self, generation: u64) -> bool {
        self.generation == generation && self.target == Target::HeadPat
    }
}

pub enum Track {
    Set(f32),
    To(f32, Timing),
    Frames(Vec<Keyframe>, KeyframeTiming),
}

pub type Tracks = [Track; 4]; // local X, stage Y, scale, clockwise tilt
pub const NEUTRAL: [f32; 4] = [0.0, 0.0, 1.0, 0.0];

pub fn settle(to: Target) -> Tracks {
    let mut pose = NEUTRAL;
    if to == Target::HeadPat {
        pose[3] = -1.5;
    }
    pose.map(|value| Track::To(value, SETTLE))
}

fn frames(points: &[(f32, f32)], ms: f32, easing: Easing, repeat: bool) -> Track {
    Track::Frames(
        points.iter().map(|&(t, v)| Keyframe::at(t, v)).collect(),
        KeyframeTiming::new(ms)
            .easing(easing)
            .iterations(if repeat { None } else { Some(1) })
            .frame_rate(60.0),
    )
}

pub fn base(frozen: bool) -> Tracks {
    if frozen {
        return NEUTRAL.map(Track::Set);
    }
    fn cycle(count: usize, value: impl Fn(f32) -> f32) -> Track {
        let points = (0..=count)
            .map(|i| {
                let phase = i as f32 / count as f32;
                (
                    phase,
                    value(if i == count {
                        0.0
                    } else {
                        phase * std::f32::consts::TAU
                    }),
                )
            })
            .collect::<Vec<_>>();
        frames(&points, count as f32 * 100.0, Easing::Linear, true)
    }
    [
        Track::Set(0.0),
        cycle(48, |a| -2.0 * (1.0 - a.cos())),
        cycle(48, |a| 1.0 + 0.009 * (1.0 - a.cos())),
        cycle(56, |a| a.sin() * 1.6),
    ]
}

// Start the destination's action on the hidden face at request time, as
// pet-runtime-renderer does. Only idle waits for landing to start breathing.
pub fn entry(target: Target) -> Tracks {
    use Track::Set;
    match target {
        Target::Idle => NEUTRAL.map(Set),
        Target::HeadPat => [
            frames(
                &[(0.0, 0.0), (0.35, 12.0), (0.65, -8.0), (1.0, 0.0)],
                1800.0,
                Easing::Bezier(0.2, 0.8, 0.2, 1.0),
                true,
            ),
            Set(0.0),
            Set(1.0),
            frames(
                &[(0.0, -1.5), (0.5, 1.75), (1.0, -1.5)],
                1800.0,
                Easing::EaseInOut,
                true,
            ),
        ],
        Target::Working { .. } => {
            // expression-angry-pop: alert-pop ends first, micro-tilt owns
            // the 900ms once completion, independent of the presence lease.
            let alert = Easing::Bezier(0.16, 1.0, 0.3, 1.0);
            [
                Set(0.0),
                frames(
                    &[(0.0, 16.0), (0.38, -28.0), (0.72, 4.0), (1.0, 0.0)],
                    780.0,
                    alert,
                    false,
                ),
                frames(
                    &[(0.0, 0.92), (0.38, 1.1), (0.72, 0.985), (1.0, 1.0)],
                    780.0,
                    alert,
                    false,
                ),
                frames(&[(0.0, 0.0), (0.4, -4.0), (1.0, 0.0)], 900.0, EASE, false),
            ]
        }
    }
}
