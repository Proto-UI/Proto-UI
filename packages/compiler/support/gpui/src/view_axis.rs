//! Captured-pointer axis gesture binding for Proto UI GPUI components.
//! Measures real GPUI layout/prepaint bounds and tracks captured mouse and touch
//! drag samples (`start`, `move`, `end`, `cancel`) across the window without
//! owning component logical lifetime or scheduling Proto actions directly.
use crate::{anatomy::Parts, edge_panel};
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    panic::Location,
    rc::{Rc, Weak},
    time::Duration,
};
use web_time::Instant;

/// How far back the speed at release is taken. A contact that rests longer has none.
const SPEED_WINDOW: Duration = Duration::from_millis(80);
/// A shorter way than about one frame has no speed that means something.
const SPEED_SPAN: Duration = Duration::from_millis(8);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AxisMode {
    Horizontal,
    Vertical,
    Both,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AxisActivation {
    Immediate,
    Directional,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AxisContactBasis {
    PreserveStart,
    CancelOnExtentChange,
}

impl AxisContactBasis {
    pub fn named(name: &str) -> Self {
        match name {
            "cancel-on-extent-change" => Self::CancelOnExtentChange,
            _ => Self::PreserveStart,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AxisOptions {
    pub reverse: bool,
    pub disabled: bool,
    pub read_only: bool,
    pub direction_rtl: bool,
    /// The axis, where it follows an input. `None` keeps the declared mode.
    pub vertical: Option<bool>,
    /// Where it follows an input. `None` keeps the declared one.
    pub contact_basis: Option<AxisContactBasis>,
    pub epoch: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AxisSample {
    pub generation: f64,
    pub revision: f64,
    pub phase: &'static str,
    pub reason: &'static str,
    pub ratio_x: f64,
    pub ratio_y: f64,
    pub delta_x: f64,
    pub delta_y: f64,
    pub total_x: f64,
    pub total_y: f64,
    /// Only at `end`, in `total_x` and `total_y` per second.
    pub velocity_x: f64,
    pub velocity_y: f64,
    /// At `start`, the drawn share of an edge panel that this contact has caught on its way. Else -1.
    pub layout_progress: f64,
    /// The place of the part that the contact began on among the origin parts, or -1.
    pub origin_index: f64,
    /// The contact in the region, in logical pixels, whatever the mode and its reversal.
    pub x: f64,
    pub y: f64,
    pub distance_x: f64,
    pub distance_y: f64,
    pub pointer_type: &'static str,
    pub press_count: f64,
    pub alt_key: bool,
    pub ctrl_key: bool,
    pub meta_key: bool,
    pub shift_key: bool,
}

/// A press that a region is about to take.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AxisPress {
    /// In the window.
    pub position: Point<Pixels>,
    /// In the region.
    pub local: Point<Pixels>,
    pub pointer_type: &'static str,
    pub press_count: f64,
    pub modifiers: Modifiers,
}

type Admit = Rc<dyn Fn(&AxisPress, &mut Window, &mut App) -> bool>;

/// GPUI counts the presses of a mouse, but not those of a finger that an element claims.
const TOUCH_PRESS_INTERVAL: Duration = Duration::from_millis(300);
const TOUCH_PRESS_SLOP: f64 = 24.0;

#[derive(Clone, Copy, Debug, PartialEq)]
struct AxisPolicy {
    mode: AxisMode,
    contact_basis: AxisContactBasis,
    flip_x: bool,
    flip_y: bool,
    epoch: Option<f64>,
}

impl AxisPolicy {
    fn new(mode: AxisMode, contact_basis: AxisContactBasis, options: AxisOptions) -> Self {
        let flip_x = options.reverse != (mode != AxisMode::Vertical && options.direction_rtl);
        Self {
            mode,
            contact_basis,
            flip_x,
            flip_y: options.reverse,
            epoch: options.epoch,
        }
    }

    fn matches(self, other: Self) -> bool {
        if self.mode != other.mode
            || self.contact_basis != other.contact_basis
            || self.flip_x != other.flip_x
            || self.flip_y != other.flip_y
        {
            return false;
        }
        match (self.epoch, other.epoch) {
            (None, None) => true,
            (Some(a), Some(b)) => !crate::diff_f64(a, b),
            _ => false,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct AxisRect {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

impl AxisRect {
    fn from_bounds(bounds: Bounds<Pixels>) -> Self {
        Self {
            left: bounds.origin.x.as_f32() as f64,
            top: bounds.origin.y.as_f32() as f64,
            width: bounds.size.width.as_f32() as f64,
            height: bounds.size.height.as_f32() as f64,
        }
    }

    fn valid_for(self, mode: AxisMode) -> bool {
        self.left.is_finite()
            && self.top.is_finite()
            && self.width.is_finite()
            && self.height.is_finite()
            && (mode == AxisMode::Vertical || self.width > 0.0)
            && (mode == AxisMode::Horizontal || self.height > 0.0)
    }
}

/// Places are single precision, so the distance of two parts changes a little when both move.
fn same_extent(a: f64, b: f64) -> bool {
    (a - b).abs() <= f64::from(f32::EPSILON) * a.abs().max(b.abs()).max(1.0) * 16.0
}

fn basis_changed(mode: AxisMode, start: AxisRect, current: AxisRect) -> bool {
    match mode {
        AxisMode::Horizontal => !same_extent(start.width, current.width),
        AxisMode::Vertical => !same_extent(start.height, current.height),
        AxisMode::Both => {
            !same_extent(start.width, current.width) || !same_extent(start.height, current.height)
        }
    }
}

fn way_changed(start: Option<f64>, current: Option<f64>) -> bool {
    !same_extent(start.unwrap_or(0.0), current.unwrap_or(0.0))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum DirectionVerdict {
    Pending,
    Accept,
    Yield,
    Invalid,
}

fn recognize_direction(mode: AxisMode, dx: f64, dy: f64) -> DirectionVerdict {
    let horizontal = mode != AxisMode::Vertical;
    let main = if horizontal { dx.abs() } else { dy.abs() };
    let cross = if horizontal { dy.abs() } else { dx.abs() };
    if !main.is_finite() || !cross.is_finite() {
        return DirectionVerdict::Invalid;
    }
    if cross >= 4.0 && cross >= main {
        return DirectionVerdict::Yield;
    }
    if main >= 4.0 && main > cross {
        DirectionVerdict::Accept
    } else {
        DirectionVerdict::Pending
    }
}

fn ratio(pos: f64, flip: bool) -> f64 {
    let value = if flip { 1.0 - pos } else { pos };
    value.clamp(0.0, 1.0)
}

fn sign(flip: bool) -> f64 {
    if flip {
        -1.0
    } else {
        1.0
    }
}

/// The parts of an anatomy family that determine the travel span: one handle, or the first and the
/// last of the parts that the travel goes along.
pub trait AxisTravelSource: Clone + 'static {
    fn required(&self) -> bool;
    fn measure(&self, app: &App, window: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]>;
    /// The part whose bounds count instead of those of the region that listens.
    fn basis(&self, _: &App, _: WindowId) -> Basis {
        Basis::Region
    }
    /// The parts that a contact can begin on.
    fn origins(&self, _: &App, _: WindowId) -> Places {
        Places::new()
    }
    /// The parts whose sizes together are the whole way of a movement, where that is not the
    /// measured part.
    fn shares(&self, _: &App, _: WindowId) -> Option<Places> {
        None
    }
}

type Places = Vec<(EntityId, Bounds<Pixels>)>;

fn places<P: Clone + PartialEq + 'static>(
    parts: &Option<Entity<Parts<P>>>,
    app: &App,
    window: WindowId,
) -> Places {
    let parts = parts.as_ref();
    parts.map_or_else(Places::new, |parts| parts.read(app).surfaces(window))
}

/// As `of`, where a contact also tells which of some parts it began on.
#[derive(Clone)]
pub struct FromPart<D, P> {
    of: D,
    parts: Option<Entity<Parts<P>>>,
}

pub fn from_part<D, P>(of: D, parts: Option<Entity<Parts<P>>>) -> FromPart<D, P> {
    FromPart { of, parts }
}

impl<D: AxisTravelSource, P: Clone + PartialEq + 'static> AxisTravelSource for FromPart<D, P> {
    fn required(&self) -> bool {
        self.of.required()
    }

    fn measure(&self, app: &App, window: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        self.of.measure(app, window)
    }

    fn basis(&self, app: &App, window: WindowId) -> Basis {
        self.of.basis(app, window)
    }

    fn origins(&self, app: &App, window: WindowId) -> Places {
        places(&self.parts, app, window)
    }

    fn shares(&self, app: &App, window: WindowId) -> Option<Places> {
        self.of.shares(app, window)
    }
}

/// As `of`, where the sizes of some parts together are the whole way of a movement.
#[derive(Clone)]
pub struct ShareOf<D, P> {
    of: D,
    parts: Option<Entity<Parts<P>>>,
}

pub fn share_of<D, P>(of: D, parts: Option<Entity<Parts<P>>>) -> ShareOf<D, P> {
    ShareOf { of, parts }
}

impl<D: AxisTravelSource, P: Clone + PartialEq + 'static> AxisTravelSource for ShareOf<D, P> {
    fn required(&self) -> bool {
        self.of.required()
    }

    fn measure(&self, app: &App, window: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        self.of.measure(app, window)
    }

    fn basis(&self, app: &App, window: WindowId) -> Basis {
        self.of.basis(app, window)
    }

    fn origins(&self, app: &App, window: WindowId) -> Places {
        self.of.origins(app, window)
    }

    fn shares(&self, app: &App, window: WindowId) -> Option<Places> {
        Some(places(&self.parts, app, window))
    }
}

/// What the way of a contact is a share of.
#[derive(Clone, Copy)]
pub enum Basis {
    Region,
    Part(EntityId, Bounds<Pixels>),
    /// The part has no place in this window, so there is nothing to measure.
    Missing,
}

/// The first part of a role, whose bounds a region in another part moves.
#[derive(Clone)]
pub struct OfPart<P>(Option<Entity<Parts<P>>>);

/// What moves the first of `parts`, and is measured by it.
pub fn of_part<P>(parts: Option<Entity<Parts<P>>>) -> OfPart<P> {
    OfPart(parts)
}

impl<P: Clone + PartialEq + 'static> AxisTravelSource for OfPart<P> {
    fn required(&self) -> bool {
        false
    }

    fn measure(&self, _: &App, _: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        None
    }

    fn basis(&self, app: &App, window: WindowId) -> Basis {
        let parts = self.0.as_ref();
        match parts.and_then(|parts| parts.read(app).first_drawn(window)) {
            Some((part, bounds)) => Basis::Part(part, bounds),
            None => Basis::Missing,
        }
    }
}

#[derive(Clone, Copy)]
pub struct NoTravel;

impl AxisTravelSource for NoTravel {
    fn required(&self) -> bool {
        false
    }

    fn measure(&self, _: &App, _: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        None
    }
}

/// An axis that stands in no such family waits: it measures nothing and takes no drag.
impl<P: Clone + PartialEq + 'static> AxisTravelSource for Option<Entity<Parts<P>>> {
    fn required(&self) -> bool {
        true
    }

    fn measure(&self, app: &App, window: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        self.as_ref()?.read(app).end_surfaces(window)
    }
}

/// What other parts say about the way of a contact in this frame.
#[derive(Clone)]
struct Measured {
    travel_required: bool,
    travel: Option<Travel>,
    basis: Basis,
    origins: Places,
    shares: Option<Places>,
}

impl Measured {
    fn of<D: AxisTravelSource>(source: &D, app: &App, window: &Window) -> Self {
        let window = window.window_handle().window_id();
        Self {
            travel_required: source.required(),
            travel: source.measure(app, window).map(|ends| Travel {
                owners: ends.map(|(owner, _)| owner),
                ends: ends.map(|(_, bounds)| AxisRect::from_bounds(bounds)),
            }),
            basis: source.basis(app, window),
            origins: source.origins(app, window),
            shares: source.shares(app, window),
        }
    }

    /// The origin part at a place. Of several it is the one in front, or inside of the other.
    fn origin_at(&self, position: Point<Pixels>) -> f64 {
        let at = |(_, bounds): &(EntityId, Bounds<Pixels>)| bounds.contains(&position);
        self.origins
            .iter()
            .rposition(at)
            .map_or(-1.0, |index| index as f64)
    }

    /// The origin parts and those of the delta basis, which a contact keeps.
    fn parts(&self) -> Rc<[EntityId]> {
        let parts = self.origins.iter().chain(self.shares.iter().flatten());
        parts.map(|(part, _)| *part).collect()
    }

    /// The whole way of a movement, where parts give it. None: they have no size.
    fn way(&self, mode: AxisMode) -> Option<Option<f64>> {
        let Some(parts) = &self.shares else {
            return Some(None);
        };
        let sizes = parts.iter().map(|(_, bounds)| match mode {
            AxisMode::Vertical => bounds.size.height.as_f32() as f64,
            _ => bounds.size.width.as_f32() as f64,
        });
        let way: f64 = sizes.sum();
        (way.is_finite() && way > 0.0 && mode != AxisMode::Both).then_some(Some(way))
    }

    fn geometry(&self, mode: AxisMode, region: AxisRect) -> Option<AxisGeometry> {
        let way = self.way(mode)?;
        let geometry = match self.basis {
            Basis::Region => measured_geometry(mode, region, self.travel_required, self.travel),
            Basis::Part(part, bounds) => {
                let bounds = AxisRect::from_bounds(bounds);
                bounds.valid_for(mode).then_some(AxisGeometry {
                    bounds,
                    travel: Some([part; 2]),
                    way: None,
                })
            }
            Basis::Missing => None,
        };
        geometry.map(|geometry| AxisGeometry { way, ..geometry })
    }
}

#[derive(Clone, Copy)]
struct Travel {
    owners: [EntityId; 2],
    ends: [AxisRect; 2],
}

#[derive(Clone, Copy)]
struct AxisGeometry {
    bounds: AxisRect,
    travel: Option<[EntityId; 2]>,
    /// The whole way of a movement, where that is not the size of `bounds`.
    way: Option<f64>,
}

fn measured_geometry(
    mode: AxisMode,
    root: AxisRect,
    travel_required: bool,
    travel: Option<Travel>,
) -> Option<AxisGeometry> {
    if !root.valid_for(mode) {
        return None;
    }
    if !travel_required {
        return Some(AxisGeometry {
            bounds: root,
            travel: None,
            way: None,
        });
    }
    let Travel { owners, ends } = travel?;
    let mut bounds = root;
    if owners[0] != owners[1] {
        let between = |a: f64, a_size: f64, b: f64, b_size: f64| {
            let (a, b) = (a + a_size / 2.0, b + b_size / 2.0);
            (a.min(b), (a - b).abs())
        };
        let [a, b] = ends;
        match mode {
            AxisMode::Horizontal => {
                (bounds.left, bounds.width) = between(a.left, a.width, b.left, b.width);
            }
            AxisMode::Vertical => {
                (bounds.top, bounds.height) = between(a.top, a.height, b.top, b.height);
            }
            AxisMode::Both => return None,
        }
        return bounds.valid_for(mode).then_some(AxisGeometry {
            bounds,
            travel: Some(owners),
            way: None,
        });
    }
    let handle = ends[0];
    match mode {
        AxisMode::Horizontal => {
            if !handle.width.is_finite() || handle.width <= 0.0 {
                return None;
            }
            bounds.left += handle.width / 2.0;
            bounds.width -= handle.width;
        }
        AxisMode::Vertical => {
            if !handle.height.is_finite() || handle.height <= 0.0 {
                return None;
            }
            bounds.top += handle.height / 2.0;
            bounds.height -= handle.height;
        }
        AxisMode::Both => return None,
    }
    if !bounds.valid_for(mode) {
        return None;
    }
    Some(AxisGeometry {
        bounds,
        travel: Some(owners),
        way: None,
    })
}

/// What stays the same from the press to the release.
#[derive(Clone)]
struct Press {
    generation: u64,
    revision: u64,
    region: AxisRect,
    bounds: AxisRect,
    travel: Option<[EntityId; 2]>,
    way: Option<f64>,
    parts: Rc<[EntityId]>,
    origin_index: f64,
    layout_progress: f64,
    policy: AxisPolicy,
    x: f64,
    y: f64,
    was_active: bool,
    pointer_type: &'static str,
    count: f64,
    modifiers: Modifiers,
}

struct ActiveContact {
    press: Press,
    last_x: f64,
    last_y: f64,
    last: AxisSample,
    trace: SpeedTrace,
}

/// Where a contact was and when its window heard of it: the input of GPUI has no time of its own.
#[derive(Default)]
struct SpeedTrace(VecDeque<(Instant, f64, f64)>);

impl SpeedTrace {
    fn push(&mut self, at: Instant, x: f64, y: f64) {
        self.0.push_back((at, x, y));
        if self.0.len() > 32 {
            self.0.pop_front();
        }
    }

    /// The mean speed of the last 80 ms before the last movement, per second. 0 after a rest.
    fn end(&self, now: Instant, total: f64, along: impl Fn(&(Instant, f64, f64)) -> f64) -> f64 {
        // The end usually repeats the place of the last move, a little later.
        let at = match self.0.back() {
            Some(last) if along(last) == total => last.0,
            _ => now,
        };
        let first = self
            .0
            .iter()
            .find(|sample| at.duration_since(sample.0) <= SPEED_WINDOW);
        let Some(first) = first.filter(|_| now.duration_since(at) <= SPEED_WINDOW) else {
            return 0.0;
        };
        let span = at.duration_since(first.0);
        if span < SPEED_SPAN {
            return 0.0;
        }
        (total - along(first)) / span.as_secs_f64()
    }
}

impl ActiveContact {
    fn open(press: Press) -> Self {
        let last = sample(
            &press,
            "start",
            (press.x, press.y),
            (press.x, press.y),
            press.modifiers,
        );
        Self {
            press,
            last_x: press.x,
            last_y: press.y,
            last,
            trace: SpeedTrace::default(),
        }
    }

    fn follow(
        &mut self,
        phase: &'static str,
        (x, y): (f64, f64),
        modifiers: Modifiers,
        now: Instant,
    ) -> AxisSample {
        self.last = sample(
            &self.press,
            phase,
            (x, y),
            (self.last_x, self.last_y),
            modifiers,
        );
        (self.last_x, self.last_y) = (x, y);
        let (total_x, total_y) = (self.last.total_x, self.last.total_y);
        if phase == "end" {
            self.last.velocity_x = self.trace.end(now, total_x, |sample| sample.1);
            self.last.velocity_y = self.trace.end(now, total_y, |sample| sample.2);
        } else {
            self.trace.push(now, total_x, total_y);
        }
        self.last
    }
}

fn sample(
    press: &Press,
    phase: &'static str,
    (x, y): (f64, f64),
    (last_x, last_y): (f64, f64),
    modifiers: Modifiers,
) -> AxisSample {
    let Press {
        region,
        bounds,
        policy,
        ..
    } = press;
    let horizontal = policy.mode != AxisMode::Vertical;
    let vertical = policy.mode != AxisMode::Horizontal;
    let along_x = |way: f64| {
        if horizontal && way != 0.0 {
            sign(policy.flip_x) * way / press.way.unwrap_or(bounds.width)
        } else {
            0.0
        }
    };
    let along_y = |way: f64| {
        if vertical && way != 0.0 {
            sign(policy.flip_y) * way / press.way.unwrap_or(bounds.height)
        } else {
            0.0
        }
    };
    AxisSample {
        generation: press.generation as f64,
        revision: press.revision as f64,
        phase,
        reason: "",
        ratio_x: if horizontal {
            ratio((x - bounds.left) / bounds.width, policy.flip_x)
        } else {
            0.0
        },
        ratio_y: if vertical {
            ratio((y - bounds.top) / bounds.height, policy.flip_y)
        } else {
            0.0
        },
        delta_x: along_x(x - last_x),
        delta_y: along_y(y - last_y),
        total_x: along_x(x - press.x),
        total_y: along_y(y - press.y),
        velocity_x: 0.0,
        velocity_y: 0.0,
        layout_progress: if phase == "start" {
            press.layout_progress
        } else {
            -1.0
        },
        origin_index: press.origin_index,
        x: x - region.left,
        y: y - region.top,
        distance_x: x - press.x,
        distance_y: y - press.y,
        pointer_type: press.pointer_type,
        press_count: press.count,
        alt_key: modifiers.alt,
        ctrl_key: modifiers.control,
        meta_key: modifiers.platform,
        shift_key: modifiers.shift,
    }
}

struct State {
    mode: AxisMode,
    activation: AxisActivation,
    contact_basis: AxisContactBasis,
    options: AxisOptions,
    generation: u64,
    revision: u64,
    disposed: bool,
    detached: bool,
    attachments: usize,
    current_bounds: Option<AxisRect>,
    window_active: bool,
    pending: Option<Press>,
    contact: Option<ActiveContact>,
    /// The last press of a finger: when, where and which in a row.
    touched: Option<(Instant, f64, f64, f64)>,
    /// The host's say in which presses the region takes.
    admit: Option<Admit>,
}

impl State {
    fn new(mode: AxisMode, activation: AxisActivation, contact_basis: AxisContactBasis) -> Self {
        Self {
            mode,
            activation,
            contact_basis,
            options: AxisOptions::default(),
            generation: 1,
            revision: 0,
            disposed: false,
            detached: false,
            attachments: 0,
            current_bounds: None,
            window_active: false,
            pending: None,
            contact: None,
            touched: None,
            admit: None,
        }
    }

    fn policy(&self) -> AxisPolicy {
        AxisPolicy::new(self.mode, self.contact_basis, self.options)
    }

    fn is_disabled(&self) -> bool {
        self.options.disabled || self.options.read_only
    }

    fn take_cancel(&mut self, reason: &'static str) -> Option<AxisSample> {
        let held = self.contact.take()?;
        Some(AxisSample {
            phase: "cancel",
            reason,
            delta_x: 0.0,
            delta_y: 0.0,
            layout_progress: -1.0,
            ..held.last
        })
    }

    fn check_active_invalidation(
        &self,
        window_active: bool,
        measured: &Measured,
    ) -> Option<&'static str> {
        let held = &self.contact.as_ref()?.press;
        if self.disposed || self.detached {
            return Some("owner-ended");
        }
        if held.was_active && !window_active {
            return Some("blur");
        }
        if self.is_disabled() {
            return Some("disabled");
        }
        if !held.policy.matches(self.policy()) {
            return Some("configuration-changed");
        }
        let Some(bounds) = self.current_bounds else {
            return Some("invalid-geometry");
        };
        if self.generation != held.generation {
            return Some("invalid-geometry");
        }
        let Some(geometry) = measured.geometry(self.mode, bounds) else {
            return Some("invalid-geometry");
        };
        if geometry.travel != held.travel || measured.parts() != held.parts {
            return Some("target-replaced");
        }
        if self.contact_basis == AxisContactBasis::CancelOnExtentChange
            && (basis_changed(self.mode, held.bounds, geometry.bounds)
                || way_changed(held.way, geometry.way))
        {
            return Some("basis-changed");
        }
        None
    }

    fn pending_is_valid(&self, window_active: bool, measured: &Measured) -> bool {
        let Some(pending) = self.pending.as_ref() else {
            return false;
        };
        if self.disposed || self.detached || self.is_disabled() {
            return false;
        }
        if pending.was_active && !window_active {
            return false;
        }
        if !pending.policy.matches(self.policy()) {
            return false;
        }
        let Some(bounds) = self.current_bounds else {
            return false;
        };
        if self.generation != pending.generation {
            return false;
        }
        let Some(geometry) = measured.geometry(self.mode, bounds) else {
            return false;
        };
        if geometry.travel != pending.travel || measured.parts() != pending.parts {
            return false;
        }
        if self.contact_basis == AxisContactBasis::CancelOnExtentChange
            && (basis_changed(self.mode, pending.bounds, geometry.bounds)
                || way_changed(pending.way, geometry.way))
        {
            return false;
        }
        true
    }

    fn open_contact(&mut self, press: Press) -> AxisSample {
        let contact = ActiveContact::open(press);
        let sample = contact.last;
        self.contact = Some(contact);
        sample
    }

    /// Which press in a row a finger makes at this place.
    /// Where the region is, when it can take a press.
    fn free_region(&self, generation: u64) -> Option<AxisRect> {
        let free = !self.disposed
            && !self.detached
            && self.generation == generation
            && !self.is_disabled()
            && self.contact.is_none()
            && self.pending.is_none();
        self.current_bounds.filter(|_| free)
    }

    fn count_touch(&mut self, x: f64, y: f64) -> f64 {
        let now = Instant::now();
        let count = match self.touched {
            Some((at, last_x, last_y, count))
                if now.duration_since(at) <= TOUCH_PRESS_INTERVAL
                    && (x - last_x).hypot(y - last_y) <= TOUCH_PRESS_SLOP =>
            {
                count + 1.0
            }
            _ => 1.0,
        };
        self.touched = Some((now, x, y, count));
        count
    }
}

pub struct ViewAxis(Rc<RefCell<State>>);

impl ViewAxis {
    pub fn new(
        mode: AxisMode,
        activation: AxisActivation,
        contact_basis: AxisContactBasis,
    ) -> Self {
        Self(Rc::new(RefCell::new(State::new(
            mode,
            activation,
            contact_basis,
        ))))
    }

    pub fn publish(&self, options: AxisOptions) {
        let mut state = self.0.borrow_mut();
        if state.disposed {
            return;
        }
        if let Some(vertical) = options.vertical {
            state.mode = if vertical {
                AxisMode::Vertical
            } else {
                AxisMode::Horizontal
            };
        }
        if let Some(contact_basis) = options.contact_basis {
            state.contact_basis = contact_basis;
        }
        state.options = options;
    }

    pub fn dispose(&self) {
        let admit = {
            let mut state = self.0.borrow_mut();
            dispose_state(&mut state);
            state.admit.take()
        };
        drop(admit);
    }

    pub fn handle(&self) -> ViewAxisHandle {
        ViewAxisHandle(self.0.clone())
    }
}

impl Drop for ViewAxis {
    fn drop(&mut self) {
        self.dispose();
    }
}

fn dispose_state(state: &mut State) {
    if state.disposed {
        return;
    }
    state.disposed = true;
    state.generation += 1;
    state.current_bounds = None;
    state.pending = None;
    state.contact = None;
}

/// The gesture that has the mouse. Only the innermost one follows it.
#[derive(Default)]
struct MouseHolder(Weak<RefCell<State>>);

impl Global for MouseHolder {}

#[derive(Clone)]
pub struct ViewAxisHandle(Rc<RefCell<State>>);

impl ViewAxisHandle {
    fn generation(&self) -> u64 {
        self.0.borrow().generation
    }

    /// Asks the host before the region takes a press, while the event is still on its way. A press
    /// it refuses starts no contact and goes on to what lies below: a finger can then scroll.
    pub fn admit(&self, admit: impl Fn(&AxisPress, &mut Window, &mut App) -> bool + 'static) {
        let last = {
            let mut state = self.0.borrow_mut();
            if state.disposed {
                return;
            }
            state.admit.replace(Rc::new(admit))
        };
        // What the last one held can reach this region when it goes.
        drop(last);
    }
}

fn deliver<T: 'static>(
    owner: &WeakEntity<T>,
    app: &mut App,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    sample: AxisSample,
) {
    if let Some(owner) = owner.upgrade() {
        owner.update(app, |view, cx| on_sample(view, cx, sample));
    }
}

struct AxisLease<T: 'static> {
    axis: ViewAxisHandle,
    owner: WeakEntity<T>,
    app: AsyncApp,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
}

impl<T: 'static> Drop for AxisLease<T> {
    fn drop(&mut self) {
        let cancel = {
            let mut state = self.axis.0.borrow_mut();
            state.attachments = state.attachments.saturating_sub(1);
            if state.disposed || state.attachments != 0 {
                return;
            }
            state.detached = true;
            state.current_bounds = None;
            state.pending = None;
            state.take_cancel("owner-ended")
        };
        let Some(sample) = cancel else {
            return;
        };
        let axis = self.axis.clone();
        let owner = self.owner.clone();
        let app = self.app.clone();
        let on_sample = self.on_sample;
        self.app
            .foreground_executor()
            .spawn(async move {
                if axis.0.borrow().disposed {
                    return;
                }
                let _ = app.update(|app| {
                    if let Some(owner) = owner.upgrade() {
                        owner.update(app, |view, cx| on_sample(view, cx, sample));
                    }
                });
            })
            .detach();
    }
}

pub fn view_axis<T: 'static, E: IntoElement>(
    element: E,
    axis: ViewAxisHandle,
    options: AxisOptions,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
) -> impl IntoElement {
    AxisElement {
        element: element.into_element(),
        axis,
        options,
        owner,
        owner_id,
        on_sample,
        travel: NoTravel,
    }
}

pub fn view_axis_with_travel<T: 'static, E: IntoElement, P: Clone + PartialEq + 'static>(
    element: E,
    axis: ViewAxisHandle,
    options: AxisOptions,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    travel: Option<Entity<Parts<P>>>,
) -> impl IntoElement {
    AxisElement {
        element: element.into_element(),
        axis,
        options,
        owner,
        owner_id,
        on_sample,
        travel,
    }
}

/// As `view_axis`, for a region whose contact moves the first of `parts` and is measured by it.
pub fn view_axis_of_part<T: 'static, E: IntoElement, P: Clone + PartialEq + 'static>(
    element: E,
    axis: ViewAxisHandle,
    options: AxisOptions,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    parts: Option<Entity<Parts<P>>>,
) -> impl IntoElement {
    AxisElement {
        element: element.into_element(),
        axis,
        options,
        owner,
        owner_id,
        on_sample,
        travel: OfPart(parts),
    }
}

/// As `view_axis`, for a region whose contact `travel` describes.
pub fn view_axis_with<T: 'static, E: IntoElement, D: AxisTravelSource>(
    element: E,
    axis: ViewAxisHandle,
    options: AxisOptions,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    travel: D,
) -> impl IntoElement {
    AxisElement {
        element: element.into_element(),
        axis,
        options,
        owner,
        owner_id,
        on_sample,
        travel,
    }
}

struct AxisElement<T: 'static, E, D> {
    element: E,
    axis: ViewAxisHandle,
    options: AxisOptions,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    travel: D,
}

impl<T: 'static, E: Element, D: AxisTravelSource> Element for AxisElement<T, E, D> {
    type RequestLayoutState = (E::RequestLayoutState, Rc<Cell<Option<AxisRect>>>, u64);
    type PrepaintState = (E::PrepaintState, Hitbox);

    fn id(&self) -> Option<ElementId> {
        self.element
            .id()
            .or_else(|| Some(("proto-view-axis", self.owner_id).into()))
    }

    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }

    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role()
    }

    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
    }

    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element
            .a11y_synthetic_children(&mut prepaint.0, builder);
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let generation = window.with_element_state(
            id.expect("view axis id"),
            |lease: Option<AxisLease<T>>, window| {
                let lease = lease.unwrap_or_else(|| {
                    let mut state = self.axis.0.borrow_mut();
                    if !state.disposed {
                        if state.attachments == 0 && state.detached {
                            state.generation += 1;
                            state.detached = false;
                        }
                        state.attachments += 1;
                        state.window_active = window.is_window_active();
                    }
                    AxisLease {
                        axis: self.axis.clone(),
                        owner: self.owner.clone(),
                        app: app.to_async(),
                        on_sample: self.on_sample,
                    }
                });
                let generation = self.axis.generation();
                (generation, lease)
            },
        );
        {
            let mut state = self.axis.0.borrow_mut();
            if !state.disposed {
                state.options = self.options;
            }
        }
        let painted = Rc::new(Cell::new(None));
        let axis = self.axis.clone();
        let owner = self.owner.clone();
        let on_sample = self.on_sample;
        let observed = painted.clone();
        let travel = self.travel.clone();
        window.defer(app, move |window, app| {
            let measured = Measured::of(&travel, app, window);
            let cancel = {
                let mut state = axis.0.borrow_mut();
                if state.disposed || state.detached || state.generation != generation {
                    return;
                }
                let is_active = window.is_window_active();
                let was_active = state.window_active;
                state.window_active = is_active;
                state.current_bounds = observed.get();
                if was_active && !is_active {
                    state.pending = None;
                }
                if !state.pending_is_valid(is_active, &measured) {
                    state.pending = None;
                }
                let reason = if was_active && !is_active && state.contact.is_some() {
                    Some("blur")
                } else {
                    state.check_active_invalidation(is_active, &measured)
                };
                reason.and_then(|why| state.take_cancel(why))
            };
            if let Some(sample) = cancel {
                deliver(&owner, app, on_sample, sample);
            }
        });
        let (layout_id, inner) = self.element.request_layout(id, inspector, window, app);
        (layout_id, (inner, painted, generation))
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        app: &mut App,
    ) -> Self::PrepaintState {
        let rect = AxisRect::from_bounds(bounds);
        layout.1.set(Some(rect));
        {
            let mut state = self.axis.0.borrow_mut();
            if !state.disposed && state.generation == layout.2 {
                state.current_bounds = Some(rect);
            }
        }
        let hitbox = window.insert_hitbox(bounds, HitboxBehavior::Normal);
        (
            self.element
                .prepaint(id, inspector, bounds, &mut layout.0, window, app),
            hitbox,
        )
    }

    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        let rect = AxisRect::from_bounds(bounds);
        layout.1.set(Some(rect));
        let generation = layout.2;
        {
            let mut state = self.axis.0.borrow_mut();
            if !state.disposed && state.generation == generation {
                state.current_bounds = Some(rect);
            }
        }
        let tracker = Rc::new(Tracker {
            axis: self.axis.clone(),
            owner: self.owner.clone(),
            travel: self.travel.clone(),
            on_sample: self.on_sample,
            generation,
        });

        // GPUI offers a press to the listeners in the reverse of their order. This one comes before
        // those of the element, so that a gesture or a control inside gets the press first.
        let (down, hitbox) = (tracker.clone(), prepaint.1.clone());
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble
                && event.button == MouseButton::Left
                && hitbox.is_hovered(window)
                && !app.has_active_drag()
                && !down.mouse_taken(app)
            {
                let count = Some(event.click_count as f64);
                down.press(event.position, event.modifiers, "mouse", count, window, app);
            }
        });

        self.element.paint(
            id,
            inspector,
            bounds,
            &mut layout.0,
            &mut prepaint.0,
            window,
            app,
        );

        let moved = tracker.clone();
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, app| {
            if phase != DispatchPhase::Capture || moved.touching() {
                return;
            }
            // Without a button the release went somewhere else, such as to another window.
            if app.has_active_drag() || event.pressed_button.is_none() {
                moved.cancel("pointercancel", app);
            } else {
                moved.follow(event.position, event.modifiers, window, app);
            }
        });

        let up = tracker.clone();
        window.on_mouse_event(move |event: &MouseUpEvent, phase, window, app| {
            if phase == DispatchPhase::Capture
                && event.button == MouseButton::Left
                && !up.touching()
            {
                up.release(event.position, event.modifiers, window, app);
            }
        });

        // GPUI offers a finger only at its press. A gesture that waits for a direction would take
        // the tap and the scroll of every finger that does not follow the axis, so it leaves them.
        if self.axis.0.borrow().activation == AxisActivation::Directional {
            return;
        }
        let hitbox = prepaint.1.clone();
        window.on_mouse_event(move |event: &TouchDragEvent, phase, window, app| {
            let modifiers = window.modifiers();
            if event.phase == TouchPhase::Started {
                if phase == DispatchPhase::Bubble
                    && !window.default_prevented()
                    && hitbox.is_hovered_at(event.position, window)
                    && tracker.press(event.position, modifiers, "touch", None, window, app)
                {
                    window.prevent_default();
                    app.stop_propagation();
                }
                return;
            }
            if phase != DispatchPhase::Capture || !tracker.touching() {
                return;
            }
            app.stop_propagation();
            match event.phase {
                TouchPhase::Moved => tracker.follow(event.position, modifiers, window, app),
                TouchPhase::Ended => tracker.release(event.position, modifiers, window, app),
                _ => tracker.cancel("pointercancel", app),
            }
        });
    }
}

/// One drawn region and where its samples go.
struct Tracker<T: 'static, D> {
    axis: ViewAxisHandle,
    owner: WeakEntity<T>,
    travel: D,
    on_sample: fn(&mut T, &mut Context<T>, AxisSample),
    generation: u64,
}

fn place(position: Point<Pixels>) -> Option<(f64, f64)> {
    let (x, y) = (position.x.as_f32() as f64, position.y.as_f32() as f64);
    (x.is_finite() && y.is_finite()).then_some((x, y))
}

impl<T: 'static, D: AxisTravelSource> Tracker<T, D> {
    fn deliver(&self, app: &mut App, sample: Option<AxisSample>) {
        if let Some(sample) = sample {
            deliver(&self.owner, app, self.on_sample, sample);
        }
    }

    /// Whether another gesture has the mouse.
    fn mouse_taken(&self, app: &App) -> bool {
        app.try_global::<MouseHolder>()
            .and_then(|holder| holder.0.upgrade())
            .is_some_and(|holder| {
                !Rc::ptr_eq(&holder, &self.axis.0) && holder.borrow().contact.is_some()
            })
    }

    fn take_mouse(&self, app: &mut App) {
        app.set_global(MouseHolder(Rc::downgrade(&self.axis.0)));
    }

    fn touching(&self) -> bool {
        let state = self.axis.0.borrow();
        let held = state.contact.as_ref();
        held.is_some_and(|held| held.press.pointer_type == "touch")
    }

    fn cancel(&self, reason: &'static str, app: &mut App) {
        let cancel = {
            let mut state = self.axis.0.borrow_mut();
            state.pending = None;
            state.take_cancel(reason)
        };
        self.deliver(app, cancel);
    }

    /// Whether the press belongs to this gesture.
    fn press(
        &self,
        position: Point<Pixels>,
        modifiers: Modifiers,
        pointer_type: &'static str,
        count: Option<f64>,
        window: &mut Window,
        app: &mut App,
    ) -> bool {
        let Some((x, y)) = place(position) else {
            return false;
        };
        let (asked, admit) = {
            let mut state = self.axis.0.borrow_mut();
            let Some(region) = state.free_region(self.generation) else {
                return false;
            };
            let press = AxisPress {
                position,
                local: point(px((x - region.left) as f32), px((y - region.top) as f32)),
                pointer_type,
                press_count: count.unwrap_or_else(|| state.count_touch(x, y)),
                modifiers,
            };
            (press, state.admit.clone())
        };
        if admit.is_some_and(|admit| !admit(&asked, window, app)) {
            return false;
        }
        let measured = Measured::of(&self.travel, app, window);
        let caught = match measured.basis {
            Basis::Part(part, _) => part,
            _ => self.owner.entity_id(),
        };
        let layout_progress = edge_panel::progress(caught, app).unwrap_or(-1.0);
        let start = {
            let mut state = self.axis.0.borrow_mut();
            // The host can have ended the region while it answered.
            if state.free_region(self.generation).is_none() {
                return false;
            }
            let Some(region) = state.current_bounds else {
                return false;
            };
            let Some(geometry) = measured.geometry(state.mode, region) else {
                return false;
            };
            let press = Press {
                generation: self.generation,
                revision: state.revision,
                region: match measured.basis {
                    Basis::Part(_, bounds) => AxisRect::from_bounds(bounds),
                    _ => region,
                },
                layout_progress,
                bounds: geometry.bounds,
                travel: geometry.travel,
                way: geometry.way,
                parts: measured.parts(),
                origin_index: measured.origin_at(position),
                policy: state.policy(),
                x,
                y,
                was_active: window.is_window_active(),
                pointer_type,
                count: asked.press_count,
                modifiers,
            };
            if state.activation == AxisActivation::Directional {
                state.pending = Some(press);
                None
            } else {
                Some(state.open_contact(press))
            }
        };
        if start.is_some() && pointer_type == "mouse" {
            self.take_mouse(app);
        }
        self.deliver(app, start);
        true
    }

    fn follow(
        &self,
        position: Point<Pixels>,
        modifiers: Modifiers,
        window: &Window,
        app: &mut App,
    ) {
        let Some((x, y)) = place(position) else {
            return;
        };
        let active = window.is_window_active();
        let measured = Measured::of(&self.travel, app, window);
        let taken = self.mouse_taken(app);
        let start = {
            let mut state = self.axis.0.borrow_mut();
            if let Some(press) = state.pending.clone() {
                if taken || !state.pending_is_valid(active, &measured) {
                    state.pending = None;
                    return;
                }
                match recognize_direction(state.mode, x - press.x, y - press.y) {
                    DirectionVerdict::Pending => return,
                    DirectionVerdict::Yield | DirectionVerdict::Invalid => {
                        state.pending = None;
                        return;
                    }
                    DirectionVerdict::Accept => {
                        state.pending = None;
                        Some(state.open_contact(press))
                    }
                }
            } else {
                None
            }
        };
        // Only the mouse waits for a direction.
        if start.is_some() {
            self.take_mouse(app);
        }
        self.deliver(app, start);
        let now = app.background_executor().now();
        let next = {
            let mut state = self.axis.0.borrow_mut();
            match state.check_active_invalidation(active, &measured) {
                Some(reason) => state.take_cancel(reason),
                None => state
                    .contact
                    .as_mut()
                    .map(|held| held.follow("move", (x, y), modifiers, now)),
            }
        };
        self.deliver(app, next);
    }

    fn release(
        &self,
        position: Point<Pixels>,
        modifiers: Modifiers,
        window: &mut Window,
        app: &mut App,
    ) {
        let place = place(position);
        let active = window.is_window_active();
        let measured = Measured::of(&self.travel, app, window);
        let taken = self.mouse_taken(app);
        let start = {
            let mut state = self.axis.0.borrow_mut();
            if let Some(press) = state.pending.clone() {
                let valid = !taken && state.pending_is_valid(active, &measured);
                state.pending = None;
                match place {
                    Some((x, y))
                        if valid
                            && recognize_direction(state.mode, x - press.x, y - press.y)
                                == DirectionVerdict::Accept =>
                    {
                        Some(state.open_contact(press))
                    }
                    _ => return,
                }
            } else {
                None
            }
        };
        let started = start.is_some();
        self.deliver(app, start);
        let now = app.background_executor().now();
        let last = {
            let mut state = self.axis.0.borrow_mut();
            let reason = state.check_active_invalidation(active, &measured);
            match (place, reason) {
                (None, _) => state.take_cancel("invalid-geometry"),
                (_, Some(reason)) => state.take_cancel(reason),
                (Some((x, y)), None) => state
                    .contact
                    .take()
                    .map(|mut held| held.follow("end", (x, y), modifiers, now)),
            }
        };
        if started || last.is_some() {
            app.stop_propagation();
            window.refresh();
        }
        self.deliver(app, last);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn several_parts_give_the_way_between_the_middles_of_the_outer_two() {
        let part = |left: f64| AxisRect {
            left,
            top: 0.,
            width: 40.,
            height: 20.,
        };
        let root = AxisRect {
            left: 0.,
            top: 0.,
            width: 130.,
            height: 20.,
        };
        let way = |ids: [u64; 2], ends| {
            let owners = ids.map(EntityId::from);
            let travel = Some(Travel { owners, ends });
            let bounds = measured_geometry(AxisMode::Horizontal, root, true, travel)?.bounds;
            Some((bounds.left, bounds.width))
        };
        assert_eq!(way([1, 2], [part(10.), part(90.)]), Some((30., 80.)));
        assert_eq!(way([1, 2], [part(90.), part(10.)]), Some((30., 80.)));
        assert_eq!(way([1, 1], [part(10.); 2]), Some((20., 90.)));
        assert_eq!(way([1, 2], [part(10.); 2]), None);
    }
}
