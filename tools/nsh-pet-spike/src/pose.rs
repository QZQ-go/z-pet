//! AppKit-side mirror of NSH's bound values. All mutations and pointer reads
//! happen on the main thread, with no additional animation clock.
use nsh_core::JsonValue;
use nsh_pet_spike::{
    POSE_COMPONENT,
    handoff::{Material, visible_side},
    replay,
};
use nsh_platform_macos::{AppView, NativeComponent};
use objc2::{MainThreadMarker, rc::Retained};
use objc2_app_kit::NSView;
use std::{cell::Cell, rc::Rc, time::Instant};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    pub generation: u64,
    pub blocked: bool,
    pub side: usize,
    pub faces: [Material; 2],
    pub angle: f32,
    pub poses: [[f64; 4]; 2],
}

impl Default for Frame {
    fn default() -> Self {
        Self {
            generation: 0,
            blocked: true,
            side: 0,
            faces: [Material::Idle, Material::HeadPat],
            angle: f32::NAN,
            poses: [[f64::NAN; 4]; 2],
        }
    }
}

impl Frame {
    pub fn hit(self) -> Option<(Material, [f64; 4])> {
        let pose = *self.poses.get(self.side)?;
        if self.blocked
            || self.angle != 180.0 * self.side as f32
            || !pose.iter().all(|v| v.is_finite())
            || pose[2] <= 0.0
        {
            return None;
        }
        Some((self.faces[self.side], pose))
    }

    fn metadata(&mut self, data: &JsonValue) -> Option<()> {
        let material = |i: usize| {
            [Material::Idle, Material::HeadPat, Material::Working]
                .into_iter()
                .find(|m| Some(m.file()) == data[i].as_str())
        };
        self.generation = data[0].as_u64()?;
        self.side = usize::try_from(data[4].as_u64()?).ok().filter(|&v| v < 2)?;
        self.faces = [material(2)?, material(3)?];
        self.blocked = data[1].as_bool()?;
        Some(())
    }

    pub fn log(self, ms: f64) {
        if !self.angle.is_finite() {
            return;
        }
        let side = visible_side(self.angle);
        let [x, y, scale, tilt] = self.poses[side];
        if !self.poses[side].iter().all(|v| v.is_finite()) {
            return;
        }
        println!(
            "ZPET_NSH_ACTION_TRACE {{\"event\":\"frame\",\"ms\":{ms:.2},\"generation\":{},\"angle\":{:.4},\"side\":{side},\"image\":\"{}\",\"x\":{x:.4},\"y\":{y:.4},\"tilt\":{tilt:.4},\"scale\":{scale:.6},\"hit\":{}}}",
            self.generation,
            self.angle,
            self.faces[side].file(),
            self.hit().is_some()
        );
    }
}

struct Monitor {
    view: Retained<NSView>,
    frame: Rc<Cell<Frame>>,
}

impl NativeComponent for Monitor {
    fn view(&self) -> Retained<NSView> {
        self.view.clone()
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        if name != "frame" {
            return;
        }
        let mut frame = self.frame.get();
        if value.and_then(|v| frame.metadata(v)).is_none() {
            frame.blocked = true;
        }
        self.frame.set(frame);
    }

    fn set_animated_number(&mut self, name: &str, value: f64) {
        let mut frame = self.frame.get();
        if name == "angle" {
            frame.angle = value as f32;
        } else if let Some((side, key)) = name.split_at_checked(1) {
            let side = match side {
                "0" => 0,
                "1" => 1,
                _ => return,
            };
            let channel = match key {
                "x" => 0,
                "y" => 1,
                "scale" => 2,
                "tilt" => 3,
                _ => return,
            };
            frame.poses[side][channel] = value;
        }
        self.frame.set(frame);
    }
}

impl Drop for Monitor {
    fn drop(&mut self) {
        self.frame.set(Frame::default());
    }
}

pub fn register(surface: &AppView, mtm: MainThreadMarker) -> Rc<Cell<Frame>> {
    let frame = Rc::new(Cell::new(Frame::default()));
    let shared = frame.clone();
    surface.register_component(
        POSE_COMPONENT,
        Rc::new(move |_| {
            Box::new(Monitor {
                view: NSView::new(mtm),
                frame: shared.clone(),
            })
        }),
    );
    frame
}

pub fn trace(frame: Rc<Cell<Frame>>) -> impl Fn() {
    let enabled = replay().is_some();
    let previous = Cell::new(Frame::default());
    let start = Instant::now();
    move || {
        if enabled {
            let current = frame.get();
            if previous.replace(current) != current {
                current.log(start.elapsed().as_secs_f64() * 1000.0);
            }
        }
    }
}
