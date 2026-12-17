//! Monitor-aware placement. All desktop coordinates are physical pixels;
//! layout dimensions and offsets are logical pixels.

use super::{PetWindowPosition, PetWindowSize};
use serde::{Deserialize, Deserializer, Serialize};

const PLACEMENT_VERSION: u32 = 1;
const MIN_VISIBLE_OVERLAP: f64 = 32.0;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowLayout {
    pub(super) window_size: PetWindowSize,
    pub(super) subject_frame_offset: PetWindowPosition,
    pub(super) subject_frame_size: PetWindowSize,
}

impl WindowLayout {
    pub(super) fn valid(&self) -> bool {
        valid_dimension(self.window_size.width)
            && valid_dimension(self.window_size.height)
            && valid_dimension(self.subject_frame_size.width)
            && valid_dimension(self.subject_frame_size.height)
            && self.subject_frame_offset.x.is_finite()
            && self.subject_frame_offset.y.is_finite()
            && self.subject_frame_offset.x >= 0.0
            && self.subject_frame_offset.y >= 0.0
            && self.subject_frame_offset.x + self.subject_frame_size.width
                <= self.window_size.width + 0.001
            && self.subject_frame_offset.y + self.subject_frame_size.height
                <= self.window_size.height + 0.001
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Rect {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) width: f64,
    pub(super) height: f64,
}

impl Rect {
    fn valid(&self) -> bool {
        valid_coordinate(self.x)
            && valid_coordinate(self.y)
            && valid_dimension(self.width)
            && valid_dimension(self.height)
    }

    fn contains(&self, point: PetWindowPosition) -> bool {
        point.x >= self.x
            && point.y >= self.y
            && point.x <= self.x + self.width
            && point.y <= self.y + self.height
    }

    fn overlap(&self, other: Rect) -> (f64, f64) {
        (
            (self.x + self.width).min(other.x + other.width) - self.x.max(other.x),
            (self.y + self.height).min(other.y + other.height) - self.y.max(other.y),
        )
    }
}

pub(super) fn logical_rect(rect: Rect, scale_factor: f64) -> Rect {
    Rect {
        x: rect.x / scale_factor,
        y: rect.y / scale_factor,
        width: rect.width / scale_factor,
        height: rect.height / scale_factor,
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MonitorSnapshot {
    pub(super) name: Option<String>,
    pub(super) bounds: Rect,
    pub(super) work_area: Rect,
    pub(super) scale_factor: f64,
}

impl MonitorSnapshot {
    fn valid(&self) -> bool {
        self.bounds.valid() && self.work_area.valid() && valid_scale(self.scale_factor)
    }
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowState {
    #[serde(default)]
    pub(super) position: Option<PetWindowPosition>,
    // A malformed optional extension must never destroy a usable legacy point.
    #[serde(default, deserialize_with = "deserialize_placement")]
    pub(super) placement: Option<SavedPlacement>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SavedPlacement {
    pub(super) version: u32,
    pub(super) monitor: MonitorSnapshot,
    pub(super) relative_anchor: PetWindowPosition,
    pub(super) layout: WindowLayout,
}

impl SavedPlacement {
    fn valid(&self) -> bool {
        self.version == PLACEMENT_VERSION
            && self.monitor.valid()
            && self.layout.valid()
            && self.relative_anchor.x.is_finite()
            && self.relative_anchor.y.is_finite()
            && (0.0..=1.0).contains(&self.relative_anchor.x)
            && (0.0..=1.0).contains(&self.relative_anchor.y)
    }
}

fn deserialize_placement<'de, D>(deserializer: D) -> Result<Option<SavedPlacement>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value::<SavedPlacement>(value)
        .ok()
        .filter(SavedPlacement::valid))
}

fn valid_coordinate(value: f64) -> bool {
    value.is_finite() && value.abs() <= 100_000.0
}

fn valid_dimension(value: f64) -> bool {
    value.is_finite() && value > 0.0 && value <= 100_000.0
}

fn valid_scale(value: f64) -> bool {
    value.is_finite() && value > 0.0 && value <= 32.0
}

fn sanitize_position(position: PetWindowPosition) -> Option<PetWindowPosition> {
    (valid_coordinate(position.x) && valid_coordinate(position.y)).then_some(PetWindowPosition {
        x: position.x.round(),
        y: position.y.round(),
    })
}

pub(super) fn sanitize_state(mut state: WindowState) -> WindowState {
    state.position = state.position.and_then(sanitize_position);
    state.placement = state.placement.filter(SavedPlacement::valid);
    state
}

fn subject_rect(position: PetWindowPosition, layout: WindowLayout, scale: f64) -> Rect {
    Rect {
        x: position.x + layout.subject_frame_offset.x * scale,
        y: position.y + layout.subject_frame_offset.y * scale,
        width: layout.subject_frame_size.width * scale,
        height: layout.subject_frame_size.height * scale,
    }
}

fn capture_monitor<'a>(
    subject: Rect,
    anchor: PetWindowPosition,
    monitors: &'a [MonitorSnapshot],
) -> Option<&'a MonitorSnapshot> {
    let valid = || monitors.iter().filter(|monitor| monitor.valid());
    valid()
        .find(|monitor| monitor.work_area.contains(anchor))
        .or_else(|| valid().find(|monitor| monitor.bounds.contains(anchor)))
        .or_else(|| {
            valid()
                .filter_map(|monitor| {
                    let (width, height) = monitor.work_area.overlap(subject);
                    (width > 0.0 && height > 0.0).then_some((monitor, width * height))
                })
                .max_by(|(_, a), (_, b)| a.total_cmp(b))
                .map(|(monitor, _)| monitor)
        })
}

pub(super) fn capture_state(
    position: PetWindowPosition,
    layout: Option<WindowLayout>,
    monitors: &[MonitorSnapshot],
    window_scale: f64,
) -> WindowState {
    let mut state = WindowState {
        position: sanitize_position(position),
        placement: None,
    };
    let (Some(position), Some(layout)) = (state.position, layout.filter(WindowLayout::valid))
    else {
        return state;
    };
    if !valid_scale(window_scale) {
        return state;
    }
    let subject = subject_rect(position, layout, window_scale);
    let anchor = PetWindowPosition {
        x: subject.x + subject.width / 2.0,
        y: subject.y + subject.height,
    };
    if let Some(monitor) = capture_monitor(subject, anchor, monitors) {
        state.placement = Some(SavedPlacement {
            version: PLACEMENT_VERSION,
            monitor: monitor.clone(),
            relative_anchor: PetWindowPosition {
                x: ((anchor.x - monitor.work_area.x) / monitor.work_area.width).clamp(0.0, 1.0),
                y: ((anchor.y - monitor.work_area.y) / monitor.work_area.height).clamp(0.0, 1.0),
            },
            layout,
        });
    }
    state
}

// macOS reports each monitor's physical origin using that monitor's scale,
// while a window's origin uses its current scale. Compare in AppKit logical
// desktop coordinates first; raw physical rectangles can overlap at mixed DPI.
#[cfg(any(target_os = "macos", test))]
pub(super) fn capture_state_macos(
    position: PetWindowPosition,
    layout: Option<WindowLayout>,
    monitors: &[MonitorSnapshot],
    window_scale: f64,
) -> WindowState {
    if !valid_scale(window_scale) {
        return WindowState {
            position: sanitize_position(position),
            placement: None,
        };
    }
    let logical_monitors: Vec<_> = monitors
        .iter()
        .map(|monitor| MonitorSnapshot {
            name: monitor.name.clone(),
            bounds: logical_rect(monitor.bounds, monitor.scale_factor),
            work_area: logical_rect(monitor.work_area, monitor.scale_factor),
            scale_factor: 1.0,
        })
        .collect();
    let logical_position = PetWindowPosition {
        x: position.x / window_scale,
        y: position.y / window_scale,
    };
    let mut state = capture_state(logical_position, layout, &logical_monitors, 1.0);
    state.position = sanitize_position(position);
    if let Some(saved) = state.placement.as_mut() {
        if let Some(index) = logical_monitors
            .iter()
            .position(|monitor| *monitor == saved.monitor)
        {
            let subject = subject_rect(logical_position, saved.layout, 1.0);
            let area = logical_monitors[index].work_area;
            saved.relative_anchor = PetWindowPosition {
                x: ((subject.x + subject.width / 2.0 - area.x) / area.width).clamp(0.0, 1.0),
                y: ((subject.y + subject.height - area.y) / area.height).clamp(0.0, 1.0),
            };
            saved.monitor = monitors[index].clone();
            // Canonicalize the absolute point into the selected monitor's scale.
            state.position = sanitize_position(PetWindowPosition {
                x: logical_position.x * saved.monitor.scale_factor,
                y: logical_position.y * saved.monitor.scale_factor,
            });
        }
    }
    state
}

fn same_geometry(a: &MonitorSnapshot, b: &MonitorSnapshot) -> bool {
    a.bounds == b.bounds && a.work_area == b.work_area && a.scale_factor == b.scale_factor
}

fn unique_best_geometry<'a>(
    saved: &MonitorSnapshot,
    candidates: &[&'a MonitorSnapshot],
) -> Option<&'a MonitorSnapshot> {
    // A fixed desktop rectangle survives work-area changes; dimensions plus
    // scale can identify a moved display among differently sized namesakes.
    let score = |monitor: &MonitorSnapshot| {
        if monitor.bounds == saved.bounds {
            2
        } else if monitor.bounds.width == saved.bounds.width
            && monitor.bounds.height == saved.bounds.height
            && monitor.scale_factor == saved.scale_factor
        {
            1
        } else {
            0
        }
    };
    let best = candidates.iter().map(|monitor| score(monitor)).max()?;
    if best == 0 {
        return None;
    }
    let mut matches = candidates
        .iter()
        .copied()
        .filter(|monitor| score(monitor) == best);
    let candidate = matches.next()?;
    matches.next().is_none().then_some(candidate)
}

fn match_monitor<'a>(
    saved: &MonitorSnapshot,
    monitors: &'a [MonitorSnapshot],
) -> Option<&'a MonitorSnapshot> {
    if let Some(exact) = monitors
        .iter()
        .find(|monitor| monitor.valid() && *monitor == saved)
    {
        return Some(exact);
    }
    let name = saved
        .name
        .as_deref()
        .filter(|name| !name.trim().is_empty())?;
    let named: Vec<_> = monitors
        .iter()
        .filter(|monitor| monitor.valid() && monitor.name.as_deref() == Some(name))
        .collect();
    if named.len() == 1 {
        return Some(named[0]);
    }
    unique_best_geometry(saved, &named)
}

fn position_visible(
    position: PetWindowPosition,
    layout: WindowLayout,
    monitor: &MonitorSnapshot,
) -> bool {
    let frame = Rect {
        x: position.x,
        y: position.y,
        width: layout.window_size.width * monitor.scale_factor,
        height: layout.window_size.height * monitor.scale_factor,
    };
    let (width, height) = frame.overlap(monitor.work_area);
    width >= MIN_VISIBLE_OVERLAP.min(frame.width) && height >= MIN_VISIBLE_OVERLAP.min(frame.height)
}

fn clamp_subject_origin(origin: f64, extent: f64, start: f64, available: f64) -> f64 {
    if extent <= available {
        origin.clamp(start, start + available - extent)
    } else {
        // Oversized pets cover the work area instead of panicking on inverted
        // clamp bounds or being pushed completely beyond one screen edge.
        origin.clamp(start + available - extent, start)
    }
}

fn project_position(
    relative_anchor: PetWindowPosition,
    layout: WindowLayout,
    monitor: &MonitorSnapshot,
) -> PetWindowPosition {
    let area = monitor.work_area;
    let scale = monitor.scale_factor;
    let width = layout.subject_frame_size.width * scale;
    let height = layout.subject_frame_size.height * scale;
    let subject_left = clamp_subject_origin(
        area.x + relative_anchor.x * area.width - width / 2.0,
        width,
        area.x,
        area.width,
    );
    let subject_top = clamp_subject_origin(
        area.y + relative_anchor.y * area.height - height,
        height,
        area.y,
        area.height,
    );
    PetWindowPosition {
        x: (subject_left - layout.subject_frame_offset.x * scale).round(),
        y: (subject_top - layout.subject_frame_offset.y * scale).round(),
    }
}

fn centered_position(layout: WindowLayout, monitor: &MonitorSnapshot) -> PetWindowPosition {
    // The saved anchor is the subject's bottom center, so its vertical ratio
    // is half a subject height below the center of the monitor work area.
    project_position(
        PetWindowPosition {
            x: 0.5,
            y: 0.5
                + layout.subject_frame_size.height * monitor.scale_factor
                    / (2.0 * monitor.work_area.height),
        },
        layout,
        monitor,
    )
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResolvedPlacement {
    pub(super) position: PetWindowPosition,
    pub(super) scale_factor: Option<f64>,
}

fn resolved(position: PetWindowPosition, monitor: &MonitorSnapshot) -> ResolvedPlacement {
    ResolvedPlacement {
        position,
        scale_factor: Some(monitor.scale_factor),
    }
}

pub(super) fn resolve_placement(
    state: &WindowState,
    layout: Option<WindowLayout>,
    monitors: &[MonitorSnapshot],
    primary_index: usize,
) -> Option<ResolvedPlacement> {
    let state = sanitize_state(state.clone());
    let layout = layout.filter(WindowLayout::valid);
    let primary = monitors
        .get(primary_index)
        .filter(|monitor| monitor.valid())
        .or_else(|| monitors.iter().find(|monitor| monitor.valid()));
    let Some(primary) = primary else {
        // A monitor enumeration failure is not evidence that a point is stale.
        return state.position.map(|position| ResolvedPlacement {
            position,
            scale_factor: None,
        });
    };
    if let Some(saved) = state.placement.as_ref() {
        let target = match_monitor(&saved.monitor, monitors).unwrap_or(primary);
        let current_layout = layout.unwrap_or(saved.layout);
        if same_geometry(&saved.monitor, target) && current_layout == saved.layout {
            if let Some(position) = state.position {
                if position_visible(position, current_layout, target) {
                    return Some(resolved(position, target));
                }
            }
        }
        return Some(resolved(
            project_position(saved.relative_anchor, current_layout, target),
            target,
        ));
    }

    if let Some(position) = state.position {
        let visible_monitor = monitors
            .iter()
            .filter(|monitor| monitor.valid())
            .find(|monitor| {
                if let Some(layout) = layout {
                    position_visible(position, layout, monitor)
                } else {
                    // Setup has no trustworthy window dimensions for old records.
                    // Keep plausible origins until the renderer supplies its layout.
                    let area = monitor.work_area;
                    position.x >= area.x - MIN_VISIBLE_OVERLAP
                        && position.y >= area.y - MIN_VISIBLE_OVERLAP
                        && position.x < area.x + area.width
                        && position.y < area.y + area.height
                }
            });
        if let Some(monitor) = visible_monitor {
            return Some(resolved(position, monitor));
        }
    }
    layout.map(|layout| resolved(centered_position(layout, primary), primary))
}

#[cfg(test)]
fn resolve_position(
    state: &WindowState,
    layout: Option<WindowLayout>,
    monitors: &[MonitorSnapshot],
    primary_index: usize,
) -> Option<PetWindowPosition> {
    resolve_placement(state, layout, monitors, primary_index).map(|placement| placement.position)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn point(x: f64, y: f64) -> PetWindowPosition {
        PetWindowPosition { x, y }
    }

    fn layout() -> WindowLayout {
        WindowLayout {
            window_size: PetWindowSize {
                width: 240.0,
                height: 340.0,
            },
            subject_frame_offset: point(20.0, 20.0),
            subject_frame_size: PetWindowSize {
                width: 200.0,
                height: 300.0,
            },
        }
    }

    fn monitor(name: &str, x: f64, y: f64, width: f64, height: f64, scale: f64) -> MonitorSnapshot {
        MonitorSnapshot {
            name: Some(name.to_string()),
            bounds: Rect {
                x,
                y,
                width,
                height,
            },
            work_area: Rect {
                x,
                y,
                width,
                height,
            },
            scale_factor: scale,
        }
    }

    fn saved(monitors: &[MonitorSnapshot], position: PetWindowPosition, scale: f64) -> WindowState {
        capture_state(position, Some(layout()), monitors, scale)
    }

    fn anchor(position: PetWindowPosition, layout: WindowLayout, scale: f64) -> PetWindowPosition {
        let subject = subject_rect(position, layout, scale);
        point(subject.x + subject.width / 2.0, subject.y + subject.height)
    }

    #[test]
    fn macos_mixed_dpi_monitors_are_selected_in_logical_desktop_space() {
        let monitors = [
            monitor("retina", 0.0, 0.0, 3408.0, 2272.0, 2.0),
            monitor("external", 1704.0, 0.0, 1920.0, 1080.0, 1.0),
        ];
        let position = point(1800.0, 120.0);
        let state = capture_state_macos(position, Some(layout()), &monitors, 1.0);
        assert_eq!(
            state.placement.as_ref().unwrap().monitor.name.as_deref(),
            Some("external")
        );
        let restored = resolve_placement(&state, Some(layout()), &monitors, 0).unwrap();
        assert_eq!(restored.position, position);
        assert_eq!(restored.scale_factor, Some(1.0));
        // A frame whose feet cross to the other screen remains at the same
        // logical desktop point even while the window still reports scale 2.
        let crossing = capture_state_macos(point(3360.0, 240.0), Some(layout()), &monitors, 2.0);
        assert_eq!(crossing.position, Some(point(1680.0, 120.0)));
        assert_eq!(
            crossing.placement.as_ref().unwrap().monitor.name.as_deref(),
            Some("external")
        );
    }

    #[test]
    fn unchanged_monitor_and_layout_restore_exact_physical_position() {
        let monitors = [monitor("retina", 0.0, 0.0, 3408.0, 2272.0, 2.0)];
        let position = point(2894.0, 374.0);
        let state = saved(&monitors, position, 2.0);
        assert_eq!(
            resolve_position(&state, Some(layout()), &monitors, 0),
            Some(position)
        );
        assert_eq!(resolve_position(&state, None, &monitors, 0), Some(position));
    }

    #[test]
    fn resolution_change_preserves_relative_subject_anchor() {
        let original = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = saved(&original, point(680.0, 430.0), 1.0);
        let changed = [monitor("display", 0.0, 0.0, 2400.0, 1600.0, 1.0)];
        let position = resolve_position(&state, Some(layout()), &changed, 0).unwrap();
        assert_eq!(anchor(position, layout(), 1.0), point(1200.0, 1200.0));
    }

    #[test]
    fn work_area_change_projects_inside_new_area() {
        let original = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = saved(&original, point(680.0, 430.0), 1.0);
        let mut changed = original.clone();
        changed[0].work_area = Rect {
            x: 100.0,
            y: 50.0,
            width: 1400.0,
            height: 900.0,
        };
        let position = resolve_position(&state, Some(layout()), &changed, 0).unwrap();
        assert_eq!(anchor(position, layout(), 1.0), point(800.0, 725.0));
    }

    #[test]
    fn dpi_change_uses_target_scale_and_current_window_scale_for_capture() {
        let original = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        // A transitioning window can still report a different DPI from its monitor.
        let state = saved(&original, point(560.0, 110.0), 2.0);
        assert_eq!(
            state.placement.as_ref().unwrap().relative_anchor,
            point(0.5, 0.75)
        );
        let changed = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.5)];
        let position = resolve_position(&state, Some(layout()), &changed, 0).unwrap();
        assert_eq!(position, point(620.0, 270.0));
        assert_eq!(anchor(position, layout(), 1.5), point(800.0, 750.0));
    }

    #[test]
    fn moved_secondary_monitor_keeps_negative_desktop_coordinates() {
        let main = monitor("main", 0.0, 0.0, 1600.0, 1000.0, 1.0);
        let old = [
            main.clone(),
            monitor("side", 1600.0, 0.0, 1600.0, 1000.0, 1.0),
        ];
        let state = saved(&old, point(2280.0, 430.0), 1.0);
        let moved = [main, monitor("side", -1600.0, -200.0, 1600.0, 1000.0, 1.0)];
        let position = resolve_position(&state, Some(layout()), &moved, 0).unwrap();
        assert_eq!(position, point(-920.0, 230.0));
    }

    #[test]
    fn unplugged_monitor_projects_relative_anchor_on_primary() {
        let main = monitor("main", 0.0, 0.0, 1200.0, 900.0, 1.0);
        let old = [
            main.clone(),
            monitor("side", 1200.0, 0.0, 1600.0, 1000.0, 1.0),
        ];
        let state = saved(&old, point(1880.0, 430.0), 1.0);
        let position = resolve_position(&state, Some(layout()), &[main], 0).unwrap();
        assert_eq!(anchor(position, layout(), 1.0), point(600.0, 675.0));
    }

    #[test]
    fn namesakes_match_exact_geometry_before_enumeration_order() {
        let original = [
            monitor("same", 0.0, 0.0, 1600.0, 1000.0, 1.0),
            monitor("same", 1600.0, 0.0, 1600.0, 1000.0, 1.0),
        ];
        let state = saved(&original, point(2280.0, 430.0), 1.0);
        let mut changed = [original[0].clone(), original[1].clone()];
        changed[1].work_area.height = 900.0;
        let position = resolve_position(&state, Some(layout()), &changed, 0).unwrap();
        assert_eq!(anchor(position, layout(), 1.0), point(2400.0, 675.0));
        changed.swap(0, 1);
        assert_eq!(
            resolve_position(&state, Some(layout()), &changed, 1),
            Some(position)
        );
    }

    #[test]
    fn ambiguous_namesakes_fall_back_to_primary_without_guessing() {
        let original = [monitor("same", 1600.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = saved(&original, point(2280.0, 430.0), 1.0);
        let changed = [
            monitor("same", -1600.0, 0.0, 1600.0, 1000.0, 1.0),
            monitor("same", 0.0, 0.0, 1600.0, 1000.0, 1.0),
        ];
        let position = resolve_position(&state, Some(layout()), &changed, 1).unwrap();
        assert_eq!(position, point(680.0, 430.0));
    }

    #[test]
    fn legacy_coordinates_survive_and_upgrade_on_capture() {
        let monitors = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = WindowState {
            position: Some(point(680.0, 430.0)),
            placement: None,
        };
        let position = resolve_position(&state, Some(layout()), &monitors, 0).unwrap();
        assert_eq!(position, state.position.unwrap());
        let upgraded = capture_state(position, Some(layout()), &monitors, 1.0);
        assert!(upgraded.placement.is_some());
    }

    #[test]
    fn missing_or_offscreen_legacy_coordinates_center_with_real_layout_only() {
        let monitors = [monitor("display", -1600.0, 100.0, 1600.0, 1000.0, 2.0)];
        let empty = WindowState::default();
        assert_eq!(resolve_position(&empty, None, &monitors, 0), None);
        let centered = resolve_position(&empty, Some(layout()), &monitors, 0).unwrap();
        assert_eq!(centered, point(-1040.0, 260.0));
        let stale = WindowState {
            position: Some(point(9000.0, 9000.0)),
            placement: None,
        };
        assert_eq!(
            resolve_position(&stale, Some(layout()), &monitors, 0),
            Some(centered)
        );
    }

    #[test]
    fn malformed_or_unknown_metadata_never_discards_legacy_point() {
        let monitors = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let valid = serde_json::to_value(saved(&monitors, point(680.0, 430.0), 1.0)).unwrap();
        let mut unknown_version = valid["placement"].clone();
        unknown_version["version"] = serde_json::json!(99);
        let mut invalid_anchor = valid["placement"].clone();
        invalid_anchor["relativeAnchor"]["x"] = serde_json::json!(1.5);
        let mut invalid_scale = valid["placement"].clone();
        invalid_scale["monitor"]["scaleFactor"] = serde_json::json!(0);
        for invalid in [
            serde_json::json!("broken"),
            serde_json::json!({}),
            unknown_version,
            invalid_anchor,
            invalid_scale,
        ] {
            let value =
                serde_json::json!({ "position": { "x": 680, "y": 430 }, "placement": invalid });
            let decoded: WindowState = serde_json::from_value(value).unwrap();
            assert_eq!(decoded.position, Some(point(680.0, 430.0)));
            assert!(decoded.placement.is_none());
        }
    }

    #[test]
    fn edge_overlap_preserves_positions_without_requiring_the_full_window() {
        let monitors = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        for position in [
            point(1568.0, 100.0),
            point(-208.0, 100.0),
            point(100.0, 968.0),
            point(100.0, -308.0),
        ] {
            let legacy = WindowState {
                position: Some(position),
                placement: None,
            };
            assert_eq!(
                resolve_position(&legacy, Some(layout()), &monitors, 0),
                Some(position)
            );
        }
        let insufficient = WindowState {
            position: Some(point(1569.0, 100.0)),
            placement: None,
        };
        assert_ne!(
            resolve_position(&insufficient, Some(layout()), &monitors, 0),
            insufficient.position
        );
    }

    #[test]
    fn setup_keeps_plausible_legacy_origin_without_bootstrap_size() {
        let monitors = [monitor("retina", 0.0, 0.0, 3408.0, 2272.0, 2.0)];
        let state = WindowState {
            position: Some(point(2894.0, 374.0)),
            placement: None,
        };
        assert_eq!(resolve_position(&state, None, &monitors, 0), state.position);
    }

    #[test]
    fn oversized_subject_covers_work_area_without_invalid_clamp_bounds() {
        let original = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = saved(&original, point(680.0, 430.0), 1.0);
        let tiny = [monitor("display", -100.0, -50.0, 100.0, 100.0, 2.0)];
        let position = resolve_position(&state, Some(layout()), &tiny, 0).unwrap();
        let subject = subject_rect(position, layout(), 2.0);
        assert!(subject.x <= -100.0 && subject.x + subject.width >= 0.0);
        assert!(subject.y <= -50.0 && subject.y + subject.height >= 50.0);
    }

    #[test]
    fn final_layout_reprojects_original_anchor_after_startup_used_saved_layout() {
        let original = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let state = saved(&original, point(680.0, 430.0), 1.0);
        let changed = [monitor("display", 0.0, 0.0, 1200.0, 800.0, 1.0)];
        let startup = resolve_position(&state, None, &changed, 0).unwrap();
        let mut final_layout = layout();
        final_layout.window_size = PetWindowSize {
            width: 440.0,
            height: 640.0,
        };
        final_layout.subject_frame_size = PetWindowSize {
            width: 400.0,
            height: 600.0,
        };
        let final_position = resolve_position(&state, Some(final_layout), &changed, 0).unwrap();
        assert_ne!(startup, final_position);
        assert_eq!(
            anchor(final_position, final_layout, 1.0),
            point(600.0, 600.0)
        );
        assert_eq!(state.placement.unwrap().relative_anchor, point(0.5, 0.75));
    }

    #[test]
    fn capture_uses_largest_subject_overlap_when_anchor_is_outside_all_monitors() {
        let monitors = [
            monitor("left", 0.0, 0.0, 800.0, 500.0, 1.0),
            monitor("right", 800.0, 0.0, 800.0, 500.0, 1.0),
        ];
        let state = saved(&monitors, point(660.0, 400.0), 1.0);
        let placement = state.placement.unwrap();
        assert_eq!(placement.monitor.name.as_deref(), Some("left"));
        assert_eq!(placement.relative_anchor.y, 1.0);
    }

    #[test]
    fn invalid_capture_inputs_keep_only_valid_legacy_coordinates() {
        let monitors = [monitor("display", 0.0, 0.0, 1600.0, 1000.0, 1.0)];
        let mut invalid = layout();
        invalid.subject_frame_size.width = f64::NAN;
        let state = capture_state(point(20.4, 30.6), Some(invalid), &monitors, 1.0);
        assert_eq!(state.position, Some(point(20.0, 31.0)));
        assert!(state.placement.is_none());
        assert!(capture_state(point(20.0, 30.0), Some(layout()), &[], 1.0)
            .placement
            .is_none());
        assert!(
            capture_state(point(f64::INFINITY, 30.0), Some(layout()), &monitors, 1.0)
                .position
                .is_none()
        );
    }
}
