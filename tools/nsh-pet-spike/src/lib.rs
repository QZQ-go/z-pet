use std::sync::{
    Arc, Mutex, OnceLock,
    atomic::{AtomicU8, AtomicU64, Ordering},
};
use std::time::Instant;

use nsh_core::{
    ResizeMode, TransformKind,
    animation::sample_easing,
    element::{asset, assets, image, native_module},
    geometry::px,
    prelude::*,
};

const IDLE: ImageAsset = asset!("xiaoz-idle.webp");
const HEAD_PAT: ImageAsset = asset!("xiaoz-feedback-head-pat.webp");

pub const IDLE_FACE: u8 = 0;
pub const HEAD_PAT_FACE: u8 = 1;
pub const FLIPPING: u8 = 2;
pub const HEAD_TAP_EVENT: &str = "pet-head-tap";
pub const STATIC_MODE: &str = "nsh-static";
static HIT_STATE: OnceLock<Arc<AtomicU8>> = OnceLock::new();
static MOTION_EPOCH: OnceLock<Arc<Mutex<Instant>>> = OnceLock::new();
static STATIC_MOTION: OnceLock<bool> = OnceLock::new();
static MOTION_STARTS: AtomicU64 = AtomicU64::new(0);

pub const OVERLAY_SIZE: (f32, f32) = (320.0, 440.0);
pub const SMALL_SIZE: (f32, f32) = (392.0, 512.0);

// Same bottom-center anchor as resolvePetVisualTransform. In these two fixed
// WebPs the alpha >= 96 bounds end at source rows 1980 and 1981 (exclusive).
pub fn overlay_image_offset(face: u8) -> (f32, f32) {
    let scale = OVERLAY_SIZE.0 / 1529.0;
    let bottom = if face == HEAD_PAT_FACE {
        1981.0
    } else {
        1980.0
    };
    (
        -1.5 * scale,
        OVERLAY_SIZE.1 / 2.0 - (bottom - 1024.0) * scale,
    )
}

/// The standalone spike chooses a single panel mode at startup.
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

const HAPPY_SWAY_PERIOD_MS: f32 = 1_800.0;
const HAPPY_SWAY_X: [(f32, f32); 4] = [(0.0, 0.0), (0.35, 12.0), (0.65, -8.0), (1.0, 0.0)];
const HAPPY_SWAY_TILT: [(f32, f32); 3] = [(0.0, -1.5), (0.5, 1.75), (1.0, -1.5)];
const HAPPY_SWAY_X_EASING: Easing = Easing::Bezier(0.2, 0.8, 0.2, 1.0);
const HAPPY_SWAY_TILT_EASING: Easing = Easing::EaseInOut;

pub fn set_hit_state() -> Arc<AtomicU8> {
    HIT_STATE
        .get_or_init(|| Arc::new(AtomicU8::new(IDLE_FACE)))
        .clone()
}

pub fn motion_epoch() -> Arc<Mutex<Instant>> {
    MOTION_EPOCH
        .get_or_init(|| Arc::new(Mutex::new(Instant::now())))
        .clone()
}

/// Whether `ZPET_IDLE_BREATHING_MODE=nsh-static` holds the pet in its neutral pose,
/// matching the WebView experiment's frozen arm.
pub fn static_motion() -> bool {
    *STATIC_MOTION
        .get_or_init(|| std::env::var("ZPET_IDLE_BREATHING_MODE").as_deref() == Ok(STATIC_MODE))
}

/// How many idle or head-feedback motions have begun. The sampler requires this
/// count to hold between its two snapshots.
pub fn motion_starts() -> u64 {
    MOTION_STARTS.load(Ordering::SeqCst)
}

fn note_motion_start(motion_epoch: &Mutex<Instant>) {
    *motion_epoch.lock().expect("pet hit-test epoch lock") = Instant::now();
    MOTION_STARTS.fetch_add(1, Ordering::SeqCst);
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

fn sample_sway_channel(frames: &[(f32, f32)], easing_samples: &[f32], phase: f32) -> f32 {
    let segment = frames
        .windows(2)
        .find(|frames| phase <= frames[1].0)
        .expect("happy sway phase is within the keyframes");
    let (start, from) = segment[0];
    let (end, to) = segment[1];
    let index = ((phase - start) / (end - start)) * (easing_samples.len() - 1) as f32;
    let before = easing_samples[index.floor() as usize];
    let after = easing_samples[index.ceil() as usize];
    let progress = before + (after - before) * index.fract();
    from + (to - from) * progress
}

pub fn happy_sway_motion(elapsed_ms: f32) -> (f64, f64) {
    static X_EASING_SAMPLES: OnceLock<Vec<f32>> = OnceLock::new();
    static TILT_EASING_SAMPLES: OnceLock<Vec<f32>> = OnceLock::new();
    let phase = elapsed_ms.rem_euclid(HAPPY_SWAY_PERIOD_MS) / HAPPY_SWAY_PERIOD_MS;
    let x_samples = X_EASING_SAMPLES.get_or_init(|| sample_easing(HAPPY_SWAY_X_EASING, 129));
    let tilt_samples =
        TILT_EASING_SAMPLES.get_or_init(|| sample_easing(HAPPY_SWAY_TILT_EASING, 129));
    (
        f64::from(sample_sway_channel(&HAPPY_SWAY_X, x_samples, phase)),
        f64::from(sample_sway_channel(&HAPPY_SWAY_TILT, tilt_samples, phase)),
    )
}

fn start_idle_animation(
    breathing: &AnimatedValue,
    sway: &AnimatedValue,
    motion_epoch: &Mutex<Instant>,
) {
    note_motion_start(motion_epoch);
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

fn settle_idle_animation(breathing: &AnimatedValue, sway: &AnimatedValue) {
    let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
    breathing.timing(0.0, 160.0, easing);
    sway.timing(0.0, 160.0, easing);
}

fn start_happy_sway(
    horizontal_sway: &AnimatedValue,
    head_tilt: &AnimatedValue,
    motion_epoch: &Mutex<Instant>,
) {
    note_motion_start(motion_epoch);
    horizontal_sway.set(0.0);
    head_tilt.set(-1.5);
    horizontal_sway.keyframes(
        HAPPY_SWAY_X.map(|(offset, value)| Keyframe::at(offset, value)),
        KeyframeTiming::new(HAPPY_SWAY_PERIOD_MS)
            .easing(HAPPY_SWAY_X_EASING)
            .infinite()
            .frame_rate(60.0),
    );
    head_tilt.keyframes(
        HAPPY_SWAY_TILT.map(|(offset, value)| Keyframe::at(offset, value)),
        KeyframeTiming::new(HAPPY_SWAY_PERIOD_MS)
            .easing(HAPPY_SWAY_TILT_EASING)
            .infinite()
            .frame_rate(60.0),
    );
}

fn settle_happy_sway(horizontal_sway: &AnimatedValue, head_tilt: &AnimatedValue) {
    let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
    horizontal_sway.timing(0.0, 160.0, easing);
    head_tilt.timing(-1.5, 160.0, easing);
}

fn begin_idle_motion(
    breathing: &AnimatedValue,
    sway: &AnimatedValue,
    motion_epoch: &Mutex<Instant>,
) {
    if static_motion() {
        note_motion_start(motion_epoch);
        breathing.set(0.0);
        sway.set(0.0);
        return;
    }
    start_idle_animation(breathing, sway, motion_epoch);
}

#[native_module("nsh-pet-spike/native")]
fn native(registry: &mut Registry) {
    registry.assets(assets!());
    registry.register::<PetStage>();
}

#[component]
pub fn PetStage() -> impl IntoElement {
    let (width, height) = stage_size();
    let head_pat_offset = if overlay_window_mode() {
        overlay_image_offset(HEAD_PAT_FACE)
    } else {
        (0.0, 0.0)
    };
    let idle_offset = if overlay_window_mode() {
        overlay_image_offset(IDLE_FACE)
    } else {
        (0.0, 0.0)
    };
    let is_flipping = signal(false);
    let hit_state = set_hit_state();
    let motion_epoch = motion_epoch();
    let breathing = animated_value(0.0);
    let sway = animated_value(0.0);
    let happy_sway_x = animated_value(0.0);
    let happy_sway_tilt = animated_value(-1.5);
    let flip_angle = animated_value(0.0);
    begin_idle_motion(&breathing, &sway, &motion_epoch);

    let idle_face = move || {
        view()
            .absolute()
            .top(px(0.0))
            .left(px(0.0))
            .w(px(width))
            .h(px(height))
            .items_center()
            .justify_center()
            .backface_hidden()
            .bind_transform(TransformKind::RotateY, &flip_angle)
            .child(
                image(IDLE)
                    .relative()
                    .top(px(idle_offset.1))
                    .left(px(idle_offset.0))
                    .w(px(width))
                    .h(px(height))
                    .object_fit(ResizeMode::Contain),
            )
    };
    let head_pat_face = move || {
        view()
            .absolute()
            .top(px(0.0))
            .left(px(0.0))
            .w(px(width))
            .h(px(height))
            .items_center()
            .justify_center()
            .backface_hidden()
            .rotate_y(deg(180.0))
            .bind_transform(TransformKind::RotateY, &flip_angle)
            .child(
                view()
                    .relative()
                    .w(px(width))
                    .h(px(height))
                    .bind_translate_x(&happy_sway_x)
                    .child(
                        image(HEAD_PAT)
                            .relative()
                            .top(px(head_pat_offset.1))
                            .left(px(head_pat_offset.0))
                            .w(px(width))
                            .h(px(height))
                            .object_fit(ResizeMode::Contain)
                            .bind_rotate(&happy_sway_tilt),
                    ),
            )
    };
    let tap_epoch = motion_epoch.clone();
    on_host_event(HEAD_TAP_EVENT, move |_| {
        if is_flipping.get() {
            return;
        }

        match hit_state.load(Ordering::SeqCst) {
            IDLE_FACE => {
                is_flipping.set(true);
                breathing.stop();
                sway.stop();
                settle_idle_animation(&breathing, &sway);
                hit_state.store(FLIPPING, Ordering::SeqCst);

                let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
                let flip_end = flip_angle.timing(180.0, 680.0, easing);
                let hit_state = hit_state.clone();
                let is_flipping = is_flipping;
                let happy_sway_x = happy_sway_x;
                let happy_sway_tilt = happy_sway_tilt;
                let motion_epoch = tap_epoch.clone();
                spawn(async move {
                    if !flip_end.await {
                        return;
                    }
                    start_happy_sway(&happy_sway_x, &happy_sway_tilt, &motion_epoch);
                    hit_state.store(HEAD_PAT_FACE, Ordering::SeqCst);
                    is_flipping.set(false);
                });
            }
            HEAD_PAT_FACE => {
                is_flipping.set(true);
                happy_sway_x.stop();
                happy_sway_tilt.stop();
                settle_happy_sway(&happy_sway_x, &happy_sway_tilt);
                hit_state.store(FLIPPING, Ordering::SeqCst);

                let easing = Easing::Bezier(0.22, 1.0, 0.36, 1.0);
                let flip_end = flip_angle.timing(360.0, 680.0, easing);
                let hit_state = hit_state.clone();
                let flip_angle = flip_angle;
                let is_flipping = is_flipping;
                let breathing = breathing;
                let sway = sway;
                let happy_sway_x = happy_sway_x;
                let happy_sway_tilt = happy_sway_tilt;
                let motion_epoch = tap_epoch.clone();
                spawn(async move {
                    if !flip_end.await {
                        return;
                    }
                    flip_angle.set(0.0);
                    happy_sway_x.set(0.0);
                    happy_sway_tilt.set(-1.5);
                    begin_idle_motion(&breathing, &sway, &motion_epoch);
                    hit_state.store(IDLE_FACE, Ordering::SeqCst);
                    is_flipping.set(false);
                });
            }
            FLIPPING => {}
            _ => unreachable!("unexpected pet hit-test state"),
        }
    });

    view()
        .relative()
        .w(px(width))
        .h(px(height))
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
        .window_drag(!overlay_window_mode())
        .child(idle_face())
        .child(head_pat_face())
}
