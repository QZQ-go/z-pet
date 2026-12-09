use std::sync::{
    Arc, Mutex,
    atomic::{AtomicU8, Ordering},
};
use std::time::Instant;

use nsh_core::{
    Points, ResizeMode, TransformKind,
    element::{asset, assets, image, native_module},
    geometry::px,
    prelude::*,
};

const IDLE: ImageAsset = asset!("xiaoz-idle.webp");
const HEAD_PAT: ImageAsset = asset!("xiaoz-feedback-head-pat.webp");

const IDLE_FACE: u8 = 0;
const HEAD_PAT_FACE: u8 = 1;
const FLIPPING: u8 = 2;
static HIT_STATE: std::sync::OnceLock<Arc<AtomicU8>> = std::sync::OnceLock::new();
static IDLE_EPOCH: std::sync::OnceLock<Arc<Mutex<Instant>>> = std::sync::OnceLock::new();

pub fn set_hit_state() -> Arc<AtomicU8> {
    HIT_STATE
        .get_or_init(|| Arc::new(AtomicU8::new(IDLE_FACE)))
        .clone()
}

pub fn set_idle_epoch() -> Arc<Mutex<Instant>> {
    IDLE_EPOCH
        .get_or_init(|| Arc::new(Mutex::new(Instant::now())))
        .clone()
}

fn sampled_keyframes(
    duration_ms: f32,
    sample_interval_ms: f32,
    value_at: impl Fn(f32) -> f32,
) -> Vec<Keyframe> {
    let sample_count = (duration_ms / sample_interval_ms).ceil() as usize;
    (0..=sample_count)
        .map(|index| {
            let offset = index as f32 / sample_count as f32;
            Keyframe::at(offset, value_at(offset))
        })
        .collect()
}

fn breathing_keyframes() -> Vec<Keyframe> {
    sampled_keyframes(4_800.0, 100.0, |phase| {
        (1.0 - (phase * std::f32::consts::TAU).cos()) * 0.5
    })
}

fn sway_keyframes() -> Vec<Keyframe> {
    sampled_keyframes(5_600.0, 100.0, |phase| {
        (phase * std::f32::consts::TAU).sin()
    })
}

fn start_idle_animation(
    breathing: &AnimatedValue,
    sway: &AnimatedValue,
    idle_epoch: &Arc<Mutex<Instant>>,
) {
    *idle_epoch.lock().expect("idle hit-test epoch lock") = Instant::now();
    breathing.set(0.0);
    sway.set(0.0);
    breathing.keyframes(
        breathing_keyframes(),
        KeyframeTiming::new(4_800.0)
            .easing(Easing::Linear)
            .infinite()
            .frame_rate(60.0),
    );
    sway.keyframes(
        sway_keyframes(),
        KeyframeTiming::new(5_600.0)
            .easing(Easing::Linear)
            .infinite()
            .frame_rate(60.0),
    );
}

#[native_module("nsh-pet-spike/native")]
fn native(registry: &mut Registry) {
    registry.assets(assets!());
    registry.register::<PetStage>();
}

#[component]
pub fn PetStage() -> impl IntoElement {
    let shows_head_pat = signal(false);
    let is_flipping = signal(false);
    let hit_state = set_hit_state();
    let idle_epoch = set_idle_epoch();
    let breathing = animated_value(0.0);
    let sway = animated_value(0.0);
    let flip_angle = animated_value(0.0);
    start_idle_animation(&breathing, &sway, &idle_epoch);

    let idle_face = move || {
        view()
            .absolute()
            .top(px(0.0))
            .left(px(0.0))
            .w(px(392.0))
            .h(px(512.0))
            .items_center()
            .justify_center()
            .backface_hidden()
            .rotate_y(deg(if shows_head_pat.get() { 180.0 } else { 0.0 }))
            .bind_transform(TransformKind::RotateY, &flip_angle)
            .child(
                image(IDLE)
                    .w(px(392.0))
                    .h(px(512.0))
                    .object_fit(ResizeMode::Contain),
            )
    };
    let head_pat_face = move || {
        view()
            .absolute()
            .top(px(0.0))
            .left(px(0.0))
            .w(px(392.0))
            .h(px(512.0))
            .items_center()
            .justify_center()
            .backface_hidden()
            .rotate_y(deg(if shows_head_pat.get() { 0.0 } else { 180.0 }))
            .bind_transform(TransformKind::RotateY, &flip_angle)
            .child(
                image(HEAD_PAT)
                    .w(px(392.0))
                    .h(px(512.0))
                    .object_fit(ResizeMode::Contain),
            )
    };
    let frame = move || {
        view()
            .relative()
            .w(px(392.0))
            .h(px(512.0))
            .perspective(px(1_200.0))
            .pointer_events(move || {
                if is_flipping.get() {
                    PointerEvents::None
                } else {
                    PointerEvents::Auto
                }
            })
            .bind_translate_y(&breathing.interpolate(&[0.0, 1.0], &[0.0, -4.0]))
            .bind_scale(&breathing.interpolate(&[0.0, 1.0], &[1.0, 1.018]))
            .bind_rotate(&sway.interpolate(&[-1.0, 1.0], &[-1.6, 1.6]))
            .on_press(move |event: &PressEvent| {
                if event.position.y > Points(256.0) || is_flipping.get() {
                    return;
                }

                match hit_state.load(Ordering::SeqCst) {
                    IDLE_FACE => {
                        is_flipping.set(true);
                        breathing.stop();
                        sway.stop();
                        hit_state.store(FLIPPING, Ordering::SeqCst);

                        let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
                        let flip_end = flip_angle.timing(180.0, 680.0, easing);
                        let hit_state = hit_state.clone();
                        let flip_angle = flip_angle;
                        let shows_head_pat = shows_head_pat;
                        let is_flipping = is_flipping;
                        spawn(async move {
                            if !flip_end.await {
                                return;
                            }
                            shows_head_pat.set(true);
                            flip_angle.set(0.0);
                            is_flipping.set(false);
                            hit_state.store(HEAD_PAT_FACE, Ordering::SeqCst);
                        });
                    }
                    HEAD_PAT_FACE => {
                        is_flipping.set(true);
                        hit_state.store(FLIPPING, Ordering::SeqCst);

                        let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
                        let flip_end = flip_angle.timing(180.0, 680.0, easing);
                        let hit_state = hit_state.clone();
                        let flip_angle = flip_angle;
                        let shows_head_pat = shows_head_pat;
                        let is_flipping = is_flipping;
                        let breathing = breathing;
                        let sway = sway;
                        let idle_epoch = idle_epoch.clone();
                        spawn(async move {
                            if !flip_end.await {
                                return;
                            }
                            shows_head_pat.set(false);
                            flip_angle.set(0.0);
                            is_flipping.set(false);
                            hit_state.store(IDLE_FACE, Ordering::SeqCst);
                            start_idle_animation(&breathing, &sway, &idle_epoch);
                        });
                    }
                    FLIPPING => {}
                    _ => unreachable!("unexpected pet hit-test state"),
                }
            })
            .child(idle_face())
            .child(head_pat_face())
    };
    frame()
}
