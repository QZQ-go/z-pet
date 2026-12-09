use std::sync::{
    Arc,
    atomic::{AtomicU8, Ordering},
};

use nsh_core::{
    Points, ResizeMode,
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

pub fn set_hit_state() -> Arc<AtomicU8> {
    HIT_STATE
        .get_or_init(|| Arc::new(AtomicU8::new(IDLE_FACE)))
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

fn start_idle_animation(breathing: &AnimatedValue, sway: &AnimatedValue) {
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
    let idle_hit_state = set_hit_state();
    let head_pat_hit_state = idle_hit_state.clone();
    let breathing = animated_value(0.0);
    let sway = animated_value(0.0);
    start_idle_animation(&breathing, &sway);

    let idle_face = move || {
        view()
            .absolute()
            .top(px(0.0))
            .left(px(0.0))
            .w(px(392.0))
            .h(px(512.0))
            .items_center()
            .justify_center()
            .style_with(move |style| {
                style
                    .perspective(px(1_200.0))
                    .rotate_y(deg(if shows_head_pat.get() { 180.0 } else { 0.0 }))
                    .backface_hidden()
            })
            .transition_transform()
            .duration(680.0)
            .ease_bezier(0.22, 1.0, 0.36, 1.0)
            .child(
                image(IDLE)
                    .w(px(392.0))
                    .h(px(512.0))
                    .object_fit(ResizeMode::Contain)
                    .on_press(move |event: &PressEvent| {
                        if event.position.y <= Points(256.0) && !shows_head_pat.get() {
                            shows_head_pat.set(true);
                            is_flipping.set(true);
                            breathing.stop();
                            sway.stop();
                            let hit_state = idle_hit_state.clone();
                            hit_state.store(FLIPPING, Ordering::SeqCst);
                            spawn(async move {
                                timer(std::time::Duration::from_millis(680)).await;
                                is_flipping.set(false);
                                hit_state.store(HEAD_PAT_FACE, Ordering::SeqCst);
                            });
                        }
                    }),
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
            .style_with(move |style| {
                style
                    .perspective(px(1_200.0))
                    .rotate_y(deg(if shows_head_pat.get() { 0.0 } else { 180.0 }))
                    .backface_hidden()
            })
            .transition_transform()
            .duration(680.0)
            .ease_bezier(0.22, 1.0, 0.36, 1.0)
            .child(
                image(HEAD_PAT)
                    .w(px(392.0))
                    .h(px(512.0))
                    .object_fit(ResizeMode::Contain)
                    .on_press(move |event: &PressEvent| {
                        if event.position.y <= Points(256.0) && shows_head_pat.get() {
                            shows_head_pat.set(false);
                            is_flipping.set(true);
                            breathing.stop();
                            sway.stop();
                            let hit_state = head_pat_hit_state.clone();
                            hit_state.store(FLIPPING, Ordering::SeqCst);
                            spawn(async move {
                                timer(std::time::Duration::from_millis(680)).await;
                                is_flipping.set(false);
                                hit_state.store(IDLE_FACE, Ordering::SeqCst);
                                start_idle_animation(&breathing, &sway);
                            });
                        }
                    }),
            )
    };
    let frame = move || {
        view()
            .relative()
            .w(px(392.0))
            .h(px(512.0))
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
            .child(idle_face())
            .child(head_pat_face())
    };
    frame()
}
