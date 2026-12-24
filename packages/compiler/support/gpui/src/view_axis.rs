//! Captured-pointer axis gesture binding for Proto UI GPUI components.
//! Measures real GPUI layout/prepaint bounds and tracks captured mouse drag
//! samples (`start`, `move`, `end`, `cancel`) across the window without owning
//! component logical lifetime or scheduling Proto actions directly.
use crate::anatomy::Parts;
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::Rc,
};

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

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AxisOptions {
    pub reverse: bool,
    pub disabled: bool,
    pub read_only: bool,
    pub direction_rtl: bool,
    /// The axis, where it follows an input. `None` keeps the declared mode.
    pub vertical: Option<bool>,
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
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct AxisPolicy {
    mode: AxisMode,
    flip_x: bool,
    flip_y: bool,
    epoch: Option<f64>,
}

impl AxisPolicy {
    fn from_options(mode: AxisMode, options: AxisOptions) -> Self {
        let flip_x = options.reverse != (mode != AxisMode::Vertical && options.direction_rtl);
        Self {
            mode,
            flip_x,
            flip_y: options.reverse,
            epoch: options.epoch,
        }
    }

    fn matches(self, other: Self) -> bool {
        if self.mode != other.mode || self.flip_x != other.flip_x || self.flip_y != other.flip_y {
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

fn same_extent(a: f64, b: f64) -> bool {
    (a - b).abs() <= f64::EPSILON * a.abs().max(b.abs()).max(1.0) * 16.0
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

/// The part of an anatomy family whose one surface determines the travel span.
pub trait AxisTravelSource: Clone + 'static {
    fn required(&self) -> bool;
    fn measure(&self, app: &App, window: WindowId) -> Option<(EntityId, Bounds<Pixels>)>;
}

#[derive(Clone, Copy)]
pub struct NoTravel;

impl AxisTravelSource for NoTravel {
    fn required(&self) -> bool {
        false
    }

    fn measure(&self, _: &App, _: WindowId) -> Option<(EntityId, Bounds<Pixels>)> {
        None
    }
}

impl<P: Clone + PartialEq + 'static> AxisTravelSource for Entity<Parts<P>> {
    fn required(&self) -> bool {
        true
    }

    fn measure(&self, app: &App, window: WindowId) -> Option<(EntityId, Bounds<Pixels>)> {
        self.read(app).only_surface(window)
    }
}

fn travel_measure<D: AxisTravelSource>(
    travel: &D,
    app: &App,
    window: &Window,
) -> Option<(EntityId, AxisRect)> {
    travel
        .measure(app, window.window_handle().window_id())
        .map(|(owner, bounds)| (owner, AxisRect::from_bounds(bounds)))
}

#[derive(Clone, Copy)]
struct AxisGeometry {
    bounds: AxisRect,
    travel: Option<EntityId>,
}

fn measured_geometry(
    mode: AxisMode,
    root: AxisRect,
    travel_required: bool,
    travel: Option<(EntityId, AxisRect)>,
) -> Option<AxisGeometry> {
    if !root.valid_for(mode) {
        return None;
    }
    if !travel_required {
        return Some(AxisGeometry {
            bounds: root,
            travel: None,
        });
    }
    let (owner, handle) = travel?;
    let mut bounds = root;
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
        travel: Some(owner),
    })
}

#[allow(clippy::too_many_arguments)]
fn build_sample(
    mode: AxisMode,
    policy: AxisPolicy,
    generation: u64,
    revision: u64,
    phase: &'static str,
    bounds: AxisRect,
    x: f64,
    y: f64,
    prev_x: f64,
    prev_y: f64,
    first_x: f64,
    first_y: f64,
) -> AxisSample {
    let ratio_x = if mode == AxisMode::Vertical {
        0.0
    } else {
        ratio((x - bounds.left) / bounds.width, policy.flip_x)
    };
    let ratio_y = if mode == AxisMode::Horizontal {
        0.0
    } else {
        ratio((y - bounds.top) / bounds.height, policy.flip_y)
    };
    let (delta_x, delta_y, total_x, total_y) = if phase == "start" {
        (0.0, 0.0, 0.0, 0.0)
    } else {
        (
            if mode == AxisMode::Vertical {
                0.0
            } else {
                sign(policy.flip_x) * (x - prev_x) / bounds.width
            },
            if mode == AxisMode::Horizontal {
                0.0
            } else {
                sign(policy.flip_y) * (y - prev_y) / bounds.height
            },
            if mode == AxisMode::Vertical {
                0.0
            } else {
                sign(policy.flip_x) * (x - first_x) / bounds.width
            },
            if mode == AxisMode::Horizontal {
                0.0
            } else {
                sign(policy.flip_y) * (y - first_y) / bounds.height
            },
        )
    };
    AxisSample {
        generation: generation as f64,
        revision: revision as f64,
        phase,
        reason: "",
        ratio_x,
        ratio_y,
        delta_x,
        delta_y,
        total_x,
        total_y,
    }
}

struct PendingContact {
    generation: u64,
    revision: u64,
    bounds: AxisRect,
    travel: Option<EntityId>,
    policy: AxisPolicy,
    down_x: f64,
    down_y: f64,
    was_active: bool,
}

struct ActiveContact {
    generation: u64,
    revision: u64,
    bounds: AxisRect,
    travel: Option<EntityId>,
    policy: AxisPolicy,
    first_x: f64,
    first_y: f64,
    last_x: f64,
    last_y: f64,
    was_active: bool,
    last: AxisSample,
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
    pending: Option<PendingContact>,
    contact: Option<ActiveContact>,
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
        }
    }

    fn policy(&self) -> AxisPolicy {
        AxisPolicy::from_options(self.mode, self.options)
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
            ..held.last
        })
    }

    fn check_active_invalidation(
        &self,
        window_active: bool,
        travel_required: bool,
        travel: Option<(EntityId, AxisRect)>,
    ) -> Option<&'static str> {
        let held = self.contact.as_ref()?;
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
        let Some(geometry) = measured_geometry(self.mode, bounds, travel_required, travel) else {
            return Some("invalid-geometry");
        };
        if geometry.travel != held.travel {
            return Some("target-replaced");
        }
        if self.contact_basis == AxisContactBasis::CancelOnExtentChange
            && basis_changed(self.mode, held.bounds, geometry.bounds)
        {
            return Some("basis-changed");
        }
        None
    }

    fn pending_is_valid(
        &self,
        window_active: bool,
        travel_required: bool,
        travel: Option<(EntityId, AxisRect)>,
    ) -> bool {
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
        let Some(geometry) = measured_geometry(self.mode, bounds, travel_required, travel) else {
            return false;
        };
        if geometry.travel != pending.travel {
            return false;
        }
        if self.contact_basis == AxisContactBasis::CancelOnExtentChange
            && basis_changed(self.mode, pending.bounds, geometry.bounds)
        {
            return false;
        }
        true
    }

    fn open_contact(
        &mut self,
        generation: u64,
        revision: u64,
        bounds: AxisRect,
        travel: Option<EntityId>,
        policy: AxisPolicy,
        x: f64,
        y: f64,
        was_active: bool,
    ) -> AxisSample {
        let sample = build_sample(
            self.mode, policy, generation, revision, "start", bounds, x, y, x, y, x, y,
        );
        self.contact = Some(ActiveContact {
            generation,
            revision,
            bounds,
            travel,
            policy,
            first_x: x,
            first_y: y,
            last_x: x,
            last_y: y,
            was_active,
            last: sample,
        });
        sample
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
        state.options = options;
    }

    pub fn dispose(&self) {
        dispose_state(&mut self.0.borrow_mut());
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

#[derive(Clone)]
pub struct ViewAxisHandle(Rc<RefCell<State>>);

impl ViewAxisHandle {
    fn generation(&self) -> u64 {
        self.0.borrow().generation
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
    travel: Entity<Parts<P>>,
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
        let travel_required = travel.required();
        window.defer(app, move |window, app| {
            let travel_now = travel_measure(&travel, app, window);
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
                if !state.pending_is_valid(is_active, travel_required, travel_now) {
                    state.pending = None;
                }
                let reason = if was_active && !is_active && state.contact.is_some() {
                    Some("blur")
                } else {
                    state.check_active_invalidation(is_active, travel_required, travel_now)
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
        self.element.paint(
            id,
            inspector,
            bounds,
            &mut layout.0,
            &mut prepaint.0,
            window,
            app,
        );
        let hitbox = prepaint.1.clone();
        let on_sample = self.on_sample;

        let (axis_down, owner_down) = (self.axis.clone(), self.owner.clone());
        let travel_down = self.travel.clone();
        let travel_required_down = travel_down.required();
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
            if phase != DispatchPhase::Bubble
                || event.button != MouseButton::Left
                || !hitbox.is_hovered(window)
                || app.has_active_drag()
            {
                return;
            }
            let x = event.position.x.as_f32() as f64;
            let y = event.position.y.as_f32() as f64;
            if !x.is_finite() || !y.is_finite() {
                return;
            }
            let travel_now = travel_measure(&travel_down, app, window);
            let start_sample = {
                let mut state = axis_down.0.borrow_mut();
                if state.disposed
                    || state.detached
                    || state.generation != generation
                    || state.is_disabled()
                    || state.contact.is_some()
                    || state.pending.is_some()
                {
                    return;
                }
                let Some(bounds) = state.current_bounds else {
                    return;
                };
                let Some(geometry) =
                    measured_geometry(state.mode, bounds, travel_required_down, travel_now)
                else {
                    return;
                };
                let policy = state.policy();
                let was_active = window.is_window_active();
                let revision = state.revision;
                if state.activation == AxisActivation::Directional {
                    state.pending = Some(PendingContact {
                        generation,
                        revision,
                        bounds: geometry.bounds,
                        travel: geometry.travel,
                        policy,
                        down_x: x,
                        down_y: y,
                        was_active,
                    });
                    None
                } else {
                    Some(state.open_contact(
                        generation,
                        revision,
                        geometry.bounds,
                        geometry.travel,
                        policy,
                        x,
                        y,
                        was_active,
                    ))
                }
            };
            if let Some(sample) = start_sample {
                deliver(&owner_down, app, on_sample, sample);
            }
        });

        let (axis_move, owner_move) = (self.axis.clone(), self.owner.clone());
        let travel_move = self.travel.clone();
        let travel_required_move = travel_move.required();
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, app| {
            if phase != DispatchPhase::Capture {
                return;
            }
            if app.has_active_drag() {
                let cancel = {
                    let mut state = axis_move.0.borrow_mut();
                    state.pending = None;
                    state.take_cancel("pointercancel")
                };
                if let Some(sample) = cancel {
                    deliver(&owner_move, app, on_sample, sample);
                }
                return;
            }
            let x = event.position.x.as_f32() as f64;
            let y = event.position.y.as_f32() as f64;
            if !x.is_finite() || !y.is_finite() {
                return;
            }
            let is_active = window.is_window_active();
            let travel_now = travel_measure(&travel_move, app, window);
            let accepted_start = {
                let mut state = axis_move.0.borrow_mut();
                if let Some(pending) = state.pending.as_ref() {
                    if !state.pending_is_valid(is_active, travel_required_move, travel_now) {
                        state.pending = None;
                        return;
                    }
                    match recognize_direction(state.mode, x - pending.down_x, y - pending.down_y) {
                        DirectionVerdict::Pending => return,
                        DirectionVerdict::Yield | DirectionVerdict::Invalid => {
                            state.pending = None;
                            return;
                        }
                        DirectionVerdict::Accept => {
                            let pending = state.pending.take().unwrap();
                            Some(state.open_contact(
                                pending.generation,
                                pending.revision,
                                pending.bounds,
                                pending.travel,
                                pending.policy,
                                pending.down_x,
                                pending.down_y,
                                pending.was_active,
                            ))
                        }
                    }
                } else {
                    None
                }
            };
            if let Some(sample) = accepted_start {
                deliver(&owner_move, app, on_sample, sample);
            }
            let next_sample = {
                let mut state = axis_move.0.borrow_mut();
                if state.contact.is_none() {
                    return;
                }
                if let Some(reason) =
                    state.check_active_invalidation(is_active, travel_required_move, travel_now)
                {
                    state.take_cancel(reason)
                } else {
                    let mode = state.mode;
                    let held = state.contact.as_mut().unwrap();
                    let sample = build_sample(
                        mode,
                        held.policy,
                        held.generation,
                        held.revision,
                        "move",
                        held.bounds,
                        x,
                        y,
                        held.last_x,
                        held.last_y,
                        held.first_x,
                        held.first_y,
                    );
                    held.last_x = x;
                    held.last_y = y;
                    held.last = sample;
                    Some(sample)
                }
            };
            if let Some(sample) = next_sample {
                deliver(&owner_move, app, on_sample, sample);
            }
        });

        let (axis_up, owner_up) = (self.axis.clone(), self.owner.clone());
        let travel_up = self.travel.clone();
        let travel_required_up = travel_up.required();
        window.on_mouse_event(move |event: &MouseUpEvent, phase, window, app| {
            if phase != DispatchPhase::Capture || event.button != MouseButton::Left {
                return;
            }
            let x = event.position.x.as_f32() as f64;
            let y = event.position.y.as_f32() as f64;
            let is_active = window.is_window_active();
            let travel_now = travel_measure(&travel_up, app, window);
            let accepted_start = {
                let mut state = axis_up.0.borrow_mut();
                if state.pending.is_some() {
                    if !x.is_finite()
                        || !y.is_finite()
                        || !state.pending_is_valid(is_active, travel_required_up, travel_now)
                    {
                        state.pending = None;
                        return;
                    }
                    let pending = state.pending.take().unwrap();
                    if recognize_direction(state.mode, x - pending.down_x, y - pending.down_y)
                        == DirectionVerdict::Accept
                    {
                        Some(state.open_contact(
                            pending.generation,
                            pending.revision,
                            pending.bounds,
                            pending.travel,
                            pending.policy,
                            pending.down_x,
                            pending.down_y,
                            pending.was_active,
                        ))
                    } else {
                        return;
                    }
                } else {
                    None
                }
            };
            let mut suppress_click = false;
            if let Some(sample) = accepted_start {
                suppress_click = true;
                deliver(&owner_up, app, on_sample, sample);
            }
            let final_sample = {
                let mut state = axis_up.0.borrow_mut();
                if state.contact.is_none() {
                    return;
                }
                if !x.is_finite() || !y.is_finite() {
                    state.take_cancel("invalid-geometry")
                } else if let Some(reason) =
                    state.check_active_invalidation(is_active, travel_required_up, travel_now)
                {
                    state.take_cancel(reason)
                } else {
                    let mode = state.mode;
                    let held = state.contact.take().unwrap();
                    Some(build_sample(
                        mode,
                        held.policy,
                        held.generation,
                        held.revision,
                        "end",
                        held.bounds,
                        x,
                        y,
                        held.last_x,
                        held.last_y,
                        held.first_x,
                        held.first_y,
                    ))
                }
            };
            if final_sample.is_some() {
                suppress_click = true;
            }
            if suppress_click {
                app.stop_propagation();
                window.refresh();
            }
            if let Some(sample) = final_sample {
                deliver(&owner_up, app, on_sample, sample);
            }
        });
    }
}
