use nsh_core::{
    ResizeMode, TransformKind,
    element::{AnimationEnd, asset, assets, image, native_module},
    geometry::px,
    prelude::*,
};
use std::{
    sync::{
        OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
pub mod handoff;
pub mod pose;
use handoff::{
    FLIP, Handoff, Material, NEUTRAL, Target, Track, Tracks, base, entry, settle, visible_side,
};

pub const HEAD_TAP_EVENT: &str = "pet-head-tap";
pub const POSE_COMPONENT: &str = "ZPetPose";
pub const STATIC_MODE: &str = "nsh-static";
/// Appended to a mode by the host's diagnostic arm that never polls hit updates.
pub const NO_HIT_SUFFIX: &str = "-nohit";
static MOTION_STARTS: AtomicU64 = AtomicU64::new(0);
pub const OVERLAY_SIZE: (f32, f32) = (320.0, 440.0);
pub const SMALL_SIZE: (f32, f32) = (392.0, 512.0);

pub fn overlay_window_mode() -> bool {
    static OVERLAY: OnceLock<bool> = OnceLock::new();
    *OVERLAY.get_or_init(|| {
        std::env::var("ZPET_NSH_OVERLAY").as_deref() == Ok("1")
            && std::env::var("ZPET_NSH_OVERLAY_WINDOW_MODE").as_deref() != Ok("small-window")
    })
}

pub fn stage_size() -> (f32, f32) {
    if overlay_window_mode() {
        OVERLAY_SIZE
    } else {
        SMALL_SIZE
    }
}

/// Whether `mode` freezes the pose. The hit-poll suffix does not change the motion.
pub fn is_static_mode(mode: &str) -> bool {
    mode.strip_suffix(NO_HIT_SUFFIX).unwrap_or(mode) == STATIC_MODE
}

pub fn static_motion() -> bool {
    static FROZEN: OnceLock<bool> = OnceLock::new();
    *FROZEN.get_or_init(|| {
        std::env::var("ZPET_IDLE_BREATHING_MODE").is_ok_and(|mode| is_static_mode(&mode))
    })
}

pub fn motion_starts() -> u64 {
    MOTION_STARTS.load(Ordering::Relaxed)
}

#[derive(Clone, Copy)]
struct Face([AnimatedValue; 4]);

impl Face {
    fn play(self, tracks: Tracks) -> Option<AnimationEnd> {
        let mut last = None;
        for (node, track) in self.0.into_iter().zip(tracks) {
            match track {
                Track::Set(v) => node.set(v),
                Track::To(v, timing) => {
                    node.timing_with(v, timing);
                }
                Track::Frames(keys, timing) => {
                    last = Some(node.keyframes(keys, timing));
                }
            }
        }
        last
    }

    fn breathe(self) {
        MOTION_STARTS.fetch_add(1, Ordering::Relaxed);
        self.play(base(static_motion()));
    }
}

#[derive(Clone, Copy)]
struct Stage {
    status: Signal<Handoff>,
    angle: AnimatedValue,
    faces: [Face; 2],
    ready: Signal<bool>,
    trace: Option<Replay>,
}

impl Stage {
    fn tap(self) {
        let current = self.status.get();
        if let Some(target) = current.tap_target(current.generation) {
            self.submit(target, "tap");
        }
    }

    fn submit(self, target: Target, reason: &'static str) {
        let mut state = self.status.get();
        let interrupted = state.flipping;
        if !self.ready.get() || !state.begin(target) {
            return;
        }
        self.status.set(state);
        self.log(reason);
        schedule_expiry(self, state);
        if interrupted {
            self.angle.stop();
            let angle = self.angle.value();
            spawn(async move {
                self.start(state.generation, angle.await);
            });
        } else {
            self.start(state.generation, state.side as f32 * 180.0);
        }
    }

    fn start(self, generation: u64, angle: f32) {
        let mut current = self.status.get();
        if !current.aim(generation, angle) {
            return;
        }
        self.status.set(current);
        let side = current.side;
        let visible = visible_side(angle);
        let target = current.target;
        let end = if side != visible {
            // Starting timing directly replaces the old driver at its live
            // value. Never stop and asynchronously read individual channels.
            self.faces[visible].play(settle(Target::Idle));
            if target != Target::Idle {
                MOTION_STARTS.fetch_add(1, Ordering::Relaxed);
            }
            self.faces[side].play(entry(target))
        } else {
            self.faces[1 - side].play(NEUTRAL.map(Track::Set));
            self.faces[side].play(settle(target));
            None
        };
        let flip = self.angle.timing_with(side as f32 * 180.0, FLIP);
        if current.once
            && let Some(once) = end
        {
            spawn(async move {
                if !once.await {
                    return;
                }
                let mut state = self.status.get();
                if state.complete_once(generation) {
                    self.status.set(state);
                    if !state.flipping {
                        self.faces[side].breathe();
                    }
                    self.log("once-complete");
                }
            });
        }
        spawn(async move {
            if !flip.await {
                return;
            }
            let mut state = self.status.get();
            if !state.land(generation) {
                return;
            }
            self.status.set(state);
            if state.target == Target::Idle
                || (matches!(state.target, Target::Working { .. }) && !state.once)
            {
                self.faces[side].breathe();
            } else if side == visible_side(angle) {
                // A return was cancelled before the edge.
                self.faces[side].play(entry(state.target));
            }
            if self.trace == Some(Replay::Manual)
                && state.target == Target::HeadPat
                && generation == 1
            {
                let ms = delay_ms("ZPET_NSH_TRACE_RETURN_AFTER_MS", 0..=10000).unwrap_or(490);
                set_timeout(Duration::from_millis(ms), move || {
                    if self.status.get().can_expire(generation) {
                        self.tap();
                    }
                });
            }
            self.log(if state.target == Target::Idle {
                "idle-restored"
            } else {
                "landed"
            });
        });
    }

    fn log(self, event: &str) {
        if self.trace.is_some() {
            let state = self.status.get();
            println!(
                "ZPET_NSH_ACTION_TRACE {{\"event\":\"{event}\",\"generation\":{},\"target\":\"{}\",\"side\":{},\"once\":{}}}",
                state.generation,
                state.target.material().file(),
                state.side,
                state.once
            );
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Replay {
    Manual,
    Hold,
    Auto,
    Interrupt,
    Working,
    Observe,
}

pub fn replay() -> Option<Replay> {
    if std::env::var_os("ZPET_IDLE_BREATHING_SAMPLE_MS").is_some() {
        return None;
    }
    match std::env::var("ZPET_NSH_ACTION_TRACE").as_deref() {
        Ok("hold") => Some(Replay::Hold),
        Ok("manual") => Some(Replay::Manual),
        Ok("auto") => Some(Replay::Auto),
        Ok("interrupt") => Some(Replay::Interrupt),
        Ok("working") => Some(Replay::Working),
        Ok("observe") => Some(Replay::Observe),
        _ => None,
    }
}

fn delay_ms(name: &str, range: std::ops::RangeInclusive<u64>) -> Option<u64> {
    std::env::var(name)
        .ok()?
        .parse()
        .ok()
        .filter(|ms| range.contains(ms))
}

// Stand-in for the host scheduler. A loop has no implicit completion.
fn schedule_expiry(stage: Stage, current: Handoff) {
    if current.target != Target::HeadPat {
        return;
    }
    let duration = delay_ms("ZPET_NSH_FEEDBACK_DURATION_MS", 1000..=60000)
        .or_else(|| matches!(stage.trace, Some(Replay::Auto | Replay::Interrupt)).then_some(2000));
    if let Some(ms) = duration {
        set_timeout(Duration::from_millis(ms), move || {
            if stage.status.get().can_expire(current.generation) {
                stage.submit(Target::Idle, "auto-expiry");
            }
        });
    }
}

fn schedule_replay(stage: Stage, trace: Replay) {
    let start = delay_ms("ZPET_NSH_TRACE_DELAY_MS", 0..=30000).unwrap_or(2400);
    let at = |offset, event: fn(Stage)| {
        set_timeout(Duration::from_millis(start + offset), move || event(stage));
    };
    match trace {
        Replay::Observe => {}
        Replay::Auto | Replay::Hold => at(0, Stage::tap),
        Replay::Manual => {
            at(0, Stage::tap);
            at(1, Stage::tap);
            at(340, Stage::tap);
        }
        Replay::Working => {
            at(0, |s| s.submit(Target::Working { lease: 1 }, "working"));
            at(340, |s| s.submit(Target::Working { lease: 1 }, "repeat"));
            at(2100, |s| s.submit(Target::Idle, "cancel"));
        }
        Replay::Interrupt => {
            at(0, Stage::tap);
            at(340, |s| s.submit(Target::Working { lease: 1 }, "replace"));
            at(680, |s| s.submit(Target::Working { lease: 1 }, "repeat"));
            at(800, |s| s.submit(Target::Idle, "cancel"));
            at(2600, |s| s.submit(Target::Idle, "repeat"));
        }
    }
}

#[native_module("nsh-pet-spike/native")]
fn native(registry: &mut Registry) {
    registry.assets(assets!());
    registry.register::<PetStage>();
}

#[component]
pub fn PetStage() -> impl IntoElement {
    let (width, height) = stage_size();
    let trace = replay();
    let stage = Stage {
        status: signal(Handoff::default()),
        angle: animated_value(0.0),
        faces: std::array::from_fn(|_| Face(NEUTRAL.map(animated_value))),
        ready: signal(false),
        trace,
    };
    on_host_event(HEAD_TAP_EVENT, move |data| {
        if data.as_u64() == Some(stage.status.get().generation) {
            stage.tap();
        }
    });

    let loaded = stored(0u8);
    let extended = matches!(trace, Some(Replay::Working | Replay::Interrupt));
    let mut card = view()
        .relative()
        .w(px(width))
        .h(px(height))
        .perspective(px(1200.0))
        .pointer_events(move || {
            if !stage.ready.get() || stage.status.get().flipping {
                PointerEvents::None
            } else {
                PointerEvents::Auto
            }
        })
        .window_drag(!overlay_window_mode());

    // The native component receives property changes in the same AppKit
    // frame as the bound transforms. It has no drawing or event handlers.
    let mut probe = nsh_core::element::native(POSE_COMPONENT)
        .absolute()
        .w(px(1.0))
        .h(px(1.0))
        .pointer_events(PointerEvents::None)
        .bind_animated_prop("angle", &stage.angle)
        .prop("frame", move || {
            let s = stage.status.get();
            nsh_core::JsonValue::from(vec![
                nsh_core::JsonValue::from(s.generation),
                (!stage.ready.get() || s.flipping).into(),
                s.faces[0].file().into(),
                s.faces[1].file().into(),
                s.side.into(),
            ])
        });
    for (side, face) in stage.faces.into_iter().enumerate() {
        let [x, y, scale, tilt] = face.0;
        for (key, node) in ["x", "y", "scale", "tilt"].into_iter().zip(face.0) {
            probe = probe.bind_animated_prop(&format!("{side}{key}"), &node);
        }
        let mut layer = view()
            .relative()
            .w(px(width))
            .h(px(height))
            .bind_translate_y(&y)
            .bind_scale(&scale)
            .bind_rotate(&tilt)
            .bind_translate_x(&x);
        for (i, (material, asset)) in [
            (Material::Idle, asset!("xiaoz-idle.webp")),
            (Material::HeadPat, asset!("xiaoz-feedback-head-pat.webp")),
            (Material::Working, asset!("xiaoz-working.webp")),
        ]
        .into_iter()
        .enumerate()
        {
            // With two fixed targets only one image is needed on each face.
            if !extended && side != i {
                continue;
            }
            let offset = if overlay_window_mode() {
                material.offset()
            } else {
                (0.0, 0.0)
            };
            let bit = 1 << (side * 3 + i);
            layer = layer.child(
                image(asset)
                    .absolute()
                    .top(px(offset.1))
                    .left(px(offset.0))
                    .w(px(width))
                    .h(px(height))
                    .object_fit(ResizeMode::Contain)
                    .opacity(move || {
                        if stage.status.get().faces[side] == material {
                            1.0_f32
                        } else {
                            0.0
                        }
                    })
                    .on_error(move |message: &str| {
                        stage.ready.set(false);
                        loaded.with(|mask| *mask &= !bit);
                        eprintln!("Failed to load {}: {message}", material.file());
                    })
                    .on_load(move |_: &Size<DevicePixels>| {
                        let all = loaded.with(|mask| {
                            *mask |= bit;
                            *mask == if extended { 0b111111 } else { 0b010001 }
                        });
                        if all && !stage.ready.get() {
                            stage.ready.set(true);
                            stage.faces[0].breathe();
                            if let Some(trace) = trace {
                                stage.log("ready");
                                schedule_replay(stage, trace);
                            }
                        }
                    }),
            );
        }
        card = card.child(
            view()
                .absolute()
                .top(px(0.0))
                .left(px(0.0))
                .w(px(width))
                .h(px(height))
                .backface_hidden()
                .rotate_y(deg(180.0 * side as f32))
                .bind_transform(TransformKind::RotateY, &stage.angle)
                .child(layer),
        );
    }
    card.child(probe)
}
