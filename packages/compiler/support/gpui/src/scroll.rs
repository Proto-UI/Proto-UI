//! Single-axis scroll sampling and anchor/position binding for Proto UI GPUI components.
//! Binds a real GPUI `ScrollHandle` to committed scroll inputs without owning the
//! component's logical lifetime or scheduling Proto actions directly.
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::Rc,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrollAxis {
    Vertical,
    Horizontal,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScrollConfig {
    pub preserve_anchor: bool,
    pub position: Option<f64>,
}

impl ScrollConfig {
    fn matches(self, other: Self) -> bool {
        self.preserve_anchor == other.preserve_anchor && same_position(self.position, other.position)
    }
}

fn same_position(a: Option<f64>, b: Option<f64>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => a.to_bits() == b.to_bits(),
        _ => false,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScrollSample {
    pub generation: f64,
    pub revision: f64,
    pub position: f64,
    pub viewport_ratio: f64,
    pub at_start: bool,
    pub at_end: bool,
}

impl ScrollSample {
    fn matches(self, other: Self) -> bool {
        self.generation == other.generation
            && self.revision == other.revision
            && self.position == other.position
            && self.viewport_ratio == other.viewport_ratio
            && self.at_start == other.at_start
            && self.at_end == other.at_end
    }
}

fn clamp_ratio(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

struct State {
    axis: ScrollAxis,
    scroll: ScrollHandle,
    generation: u64,
    revision: u64,
    disposed: bool,
    detached: bool,
    attachments: usize,
    published: Option<ScrollConfig>,
    config: ScrollConfig,
    requested_position: Option<f64>,
    last_range: Option<f64>,
    last_offset: Option<f64>,
    last_viewport: Option<f64>,
    last_children: Option<usize>,
    last_head: Option<(f64, f64)>,
    last_sample: Option<ScrollSample>,
}

impl State {
    fn new(axis: ScrollAxis) -> Self {
        Self {
            axis,
            scroll: ScrollHandle::new(),
            generation: 1,
            revision: 0,
            disposed: false,
            detached: false,
            attachments: 0,
            published: None,
            config: ScrollConfig {
                preserve_anchor: false,
                position: None,
            },
            requested_position: None,
            last_range: None,
            last_offset: None,
            last_viewport: None,
            last_children: None,
            last_head: None,
            last_sample: None,
        }
    }

    fn reset_detached(&mut self) {
        self.published = None;
        self.revision = 0;
        self.requested_position = None;
        self.last_range = None;
        self.last_offset = None;
        self.last_viewport = None;
        self.last_children = None;
        self.last_head = None;
        self.last_sample = None;
    }
}

pub struct ProtoScroll(Rc<RefCell<State>>);

impl ProtoScroll {
    pub fn new(axis: ScrollAxis) -> Self {
        Self(Rc::new(RefCell::new(State::new(axis))))
    }

    pub fn publish(&self, config: ScrollConfig) {
        let mut state = self.0.borrow_mut();
        if state.disposed {
            return;
        }
        if let Some(published) = state.published {
            if published.matches(config) {
                return;
            }
            state.revision += 1;
        }
        state.published = Some(config);
        state.config = config;
        if config.position.is_none() {
            state.requested_position = None;
        }
    }

    pub fn dispose(&self) {
        dispose_state(&mut self.0.borrow_mut());
    }

    pub fn gpui_handle(&self) -> ScrollHandle {
        self.0.borrow().scroll.clone()
    }

    pub fn handle(&self) -> ProtoScrollHandle {
        ProtoScrollHandle(self.0.clone())
    }
}

impl Drop for ProtoScroll {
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
    state.published = None;
    state.requested_position = None;
    state.last_range = None;
    state.last_offset = None;
    state.last_viewport = None;
    state.last_children = None;
    state.last_head = None;
    state.last_sample = None;
}

#[derive(Clone)]
pub struct ProtoScrollHandle(Rc<RefCell<State>>);

impl ProtoScrollHandle {
    fn is_live(&self, generation: u64) -> bool {
        let state = self.0.borrow();
        !state.disposed && !state.detached && state.generation == generation
    }

    fn generation(&self) -> u64 {
        self.0.borrow().generation
    }

    fn dispose(&self) {
        dispose_state(&mut self.0.borrow_mut());
    }

    /// Applies the requested position or anchor adjustment and records the resulting sample.
    /// Returns the sample when it changed since the last one, and whether the offset moved.
    fn observe(&self, generation: u64) -> (Option<ScrollSample>, bool) {
        let mut state = self.0.borrow_mut();
        if state.disposed || state.detached || state.generation != generation {
            return (None, false);
        }
        let scroll = state.scroll.clone();
        let axis = state.axis;
        let (offset, max_offset, viewport) = match axis {
            ScrollAxis::Vertical => (
                -scroll.offset().y.as_f32() as f64,
                scroll.max_offset().y.as_f32() as f64,
                scroll.bounds().size.height.as_f32() as f64,
            ),
            ScrollAxis::Horizontal => (
                -scroll.offset().x.as_f32() as f64,
                scroll.max_offset().x.as_f32() as f64,
                scroll.bounds().size.width.as_f32() as f64,
            ),
        };
        let range = if max_offset.is_finite() && max_offset > 0.0 {
            max_offset
        } else {
            0.0
        };
        let viewport = if viewport.is_finite() && viewport > 0.0 {
            viewport
        } else {
            0.0
        };
        let mut offset = if offset.is_finite() {
            offset.clamp(0.0, range)
        } else {
            0.0
        };
        let mut moved = false;

        // GPUI exposes the scroll root's direct child bounds, not child identities. Use the
        // first child's axis bounds and the direct child count as head-growth evidence: a
        // prepend inserts a direct child at the head, while an append or a viewport resize
        // leaves the head bounds in place (or changes the viewport).
        let head_bounds = scroll.bounds_for_item(0).map(|bounds| match axis {
            ScrollAxis::Vertical => (
                bounds.origin.y.as_f32() as f64,
                bounds.size.height.as_f32() as f64,
            ),
            ScrollAxis::Horizontal => (
                bounds.origin.x.as_f32() as f64,
                bounds.size.width.as_f32() as f64,
            ),
        });
        let children = scroll.children_count();

        let config = state.config;
        if let Some(position) = config.position {
            if position.is_finite() && state.requested_position.map(|p| p.to_bits()) != Some(position.to_bits()) {
                offset = clamp_ratio(position) * range;
                state.requested_position = Some(position);
                moved = true;
            }
        } else {
            state.requested_position = None;
        }

        if !moved && config.preserve_anchor {
            if let (Some(previous_range), Some(previous_offset), Some(previous_viewport)) =
                (state.last_range, state.last_offset, state.last_viewport)
            {
                let grew = range > previous_range + f64::EPSILON;
                let viewport_unchanged = (viewport - previous_viewport).abs() <= 1e-3;
                let offset_unchanged = (offset - previous_offset).abs() <= 1e-3;
                let head_changed = matches!(
                    (state.last_head, head_bounds),
                    (Some((previous_start, previous_size)), Some((start, size)))
                        if (start - previous_start).abs() > 1e-3
                            || (size - previous_size).abs() > 1e-3
                );
                let head_growth = state.last_children.is_some_and(|count| children > count)
                    && head_changed;
                if grew
                    && viewport_unchanged
                    && offset_unchanged
                    && head_growth
                    && previous_offset > 1.0
                    && previous_offset < previous_range - 1.0
                {
                    offset = (offset + (range - previous_range)).clamp(0.0, range);
                    moved = true;
                }
            }
        }

        if moved {
            let point = match axis {
                ScrollAxis::Vertical => point(px(0.0), px(-offset as f32)),
                ScrollAxis::Horizontal => point(px(-offset as f32), px(0.0)),
            };
            scroll.set_offset(point);
        }
        state.last_range = Some(range);
        state.last_offset = Some(offset);
        state.last_viewport = Some(viewport);
        state.last_children = Some(children);
        state.last_head = head_bounds;

        let position = if range > 0.0 {
            clamp_ratio(offset / range)
        } else {
            0.0
        };
        let extent = viewport + range;
        let viewport_ratio = if extent > 0.0 {
            (viewport / extent).clamp(0.0, 1.0)
        } else {
            1.0
        };
        let sample = ScrollSample {
            generation: generation as f64,
            revision: state.revision as f64,
            position,
            viewport_ratio,
            at_start: offset <= 1.0,
            at_end: offset >= range - 1.0,
        };
        if state.last_sample.is_some_and(|last| last.matches(sample)) {
            return (None, moved);
        }
        state.last_sample = Some(sample);
        (Some(sample), moved)
    }
}

struct ScrollLease {
    scroll: ProtoScrollHandle,
}

impl Drop for ScrollLease {
    fn drop(&mut self) {
        let mut state = self.scroll.0.borrow_mut();
        state.attachments = state.attachments.saturating_sub(1);
        if !state.disposed && state.attachments == 0 {
            state.detached = true;
            state.reset_detached();
        }
    }
}

pub fn view_scroll<T: 'static, E: IntoElement>(
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: Option<fn(&mut T, &mut Context<T>, ScrollSample)>,
) -> impl IntoElement {
    ScrollElement {
        element: element.into_element(),
        scroll,
        owner,
        owner_id,
        on_sample,
        settled: false,
    }
}

/// The same for a sample that looks up parts, which the frame places after its layout.
pub fn view_scroll_with_parts<T: 'static, E: IntoElement>(
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: Option<fn(&mut T, &mut Context<T>, ScrollSample)>,
) -> impl IntoElement {
    ScrollElement {
        element: element.into_element(),
        scroll,
        owner,
        owner_id,
        on_sample,
        settled: true,
    }
}

struct ScrollElement<T: 'static, E> {
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: Option<fn(&mut T, &mut Context<T>, ScrollSample)>,
    /// Whether samples wait until the parts of the frame are in order.
    settled: bool,
}

impl<T: 'static, E: Element> Element for ScrollElement<T, E> {
    type RequestLayoutState = (E::RequestLayoutState, Rc<Cell<bool>>);
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element
            .id()
            .or_else(|| Some(("proto-view-scroll", self.owner_id).into()))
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
        self.element.a11y_synthetic_children(prepaint, builder);
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let generation = window.with_element_state(
            id.expect("view scroll id"),
            |lease: Option<ScrollLease>, _| {
                let lease = lease.unwrap_or_else(|| {
                    let mut state = self.scroll.0.borrow_mut();
                    if !state.disposed {
                        if state.attachments == 0 && state.detached {
                            state.generation += 1;
                            state.detached = false;
                            state.reset_detached();
                        }
                        state.attachments += 1;
                    }
                    ScrollLease {
                        scroll: self.scroll.clone(),
                    }
                });
                let generation = self.scroll.generation();
                (generation, lease)
            },
        );
        let scroll = self.scroll.clone();
        let owner = self.owner.clone();
        let on_sample = self.on_sample;
        let prepainted = Rc::new(Cell::new(false));
        let reached_prepaint = prepainted.clone();
        let sample = move |_: &mut Window, app: &mut App| {
            // A hidden ancestor runs request_layout but skips prepaint and paint. Keep the
            // position request pending until the scroll handle has real geometry.
            if !reached_prepaint.get() || !scroll.is_live(generation) {
                return;
            }
            let Some(owner_entity) = owner.upgrade() else {
                scroll.dispose();
                return;
            };
            let (sample, moved) = scroll.observe(generation);
            if !moved && (sample.is_none() || on_sample.is_none()) {
                return;
            }
            owner_entity.update(app, |view, cx| {
                if let Some(on_sample) = on_sample {
                    if let Some(sample) = sample {
                        on_sample(view, cx, sample);
                    }
                }
                if moved {
                    cx.notify();
                }
            });
        };
        if self.settled {
            // The parts settle in callbacks that prepaint has yet to defer.
            window.defer(app, move |window, app| window.defer(app, sample));
        } else {
            window.defer(app, sample);
        }
        let (layout_id, inner) = self.element.request_layout(id, inspector, window, app);
        (layout_id, (inner, prepainted))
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
        layout.1.set(true);
        self.element
            .prepaint(id, inspector, bounds, &mut layout.0, window, app)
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
        layout.1.set(true);
        self.element
            .paint(id, inspector, bounds, &mut layout.0, prepaint, window, app);
        let scroll = self.scroll.clone();
        let owner = self.owner.clone();
        let on_sample = self.on_sample;
        let generation = scroll.generation();
        window.on_mouse_event(move |_event: &ScrollEvent, phase, window, app| {
            if phase != DispatchPhase::Bubble {
                return;
            }
            let scroll = scroll.clone();
            let owner = owner.clone();
            window.defer(app, move |_window, app| {
                if !scroll.is_live(generation) {
                    return;
                }
                let Some(owner_entity) = owner.upgrade() else {
                    scroll.dispose();
                    return;
                };
                let (sample, moved) = scroll.observe(generation);
                if !moved && (sample.is_none() || on_sample.is_none()) {
                    return;
                }
                owner_entity.update(app, |view, cx| {
                    if let Some(on_sample) = on_sample {
                        if let Some(sample) = sample {
                            on_sample(view, cx, sample);
                        }
                    }
                    if moved {
                        cx.notify();
                    }
                });
            });
        });
    }
}
