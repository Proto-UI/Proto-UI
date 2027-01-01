//! Scroll sampling, anchor and position binding, and the scroll keys for Proto UI GPUI components.
//! Binds a real GPUI `ScrollHandle` to committed scroll inputs without owning the
//! component's logical lifetime or scheduling Proto actions directly.
use crate::scroll_chrome::Chrome;
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::Rc,
    time::Duration,
};
use web_time::Instant;

/// How long the offset rests before `scrolling` ends. The Web host waits as long.
const SCROLL_END: Duration = Duration::from_millis(120);
const KEY_STEP: f32 = 40.0;
const KEY_PAGE: f32 = 0.875;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrollAxis {
    Vertical,
    Horizontal,
    Both,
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

/// One axis of a surface that scrolls both ways.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AxisFacts {
    pub position: f64,
    pub visible_ratio: f64,
    pub can_scroll_before: bool,
    pub can_scroll_after: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SurfaceFacts {
    pub scrolling: bool,
    pub horizontal: AxisFacts,
    pub vertical: AxisFacts,
}

fn axis_facts(offset: Pixels, range: Pixels, viewport: Pixels) -> AxisFacts {
    let finite = |value: Pixels| {
        let value = value.as_f32() as f64;
        if value.is_finite() { value.max(0.0) } else { 0.0 }
    };
    let (range, viewport) = (finite(range), finite(viewport));
    let offset = finite(-offset).min(range);
    let extent = viewport + range;
    AxisFacts {
        position: if range > 0.0 { offset / range } else { 0.0 },
        visible_ratio: if extent > 0.0 { viewport / extent } else { 1.0 },
        can_scroll_before: offset > 0.0,
        can_scroll_after: offset < range,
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
    last_head: Option<usize>,
    last_sample: Option<ScrollSample>,
    last_facts: Option<SurfaceFacts>,
    last_point: Option<Point<Pixels>>,
    scrolling: bool,
    /// When the surface last moved. A scroll ends this long after it, not after its first move.
    moved_at: Option<Instant>,
    /// The scrollbars that show where the surface is.
    chrome: Option<Chrome>,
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
            last_facts: None,
            last_point: None,
            scrolling: false,
            moved_at: None,
            chrome: None,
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
        self.last_facts = None;
        self.last_point = None;
        self.scrolling = false;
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

    /// The scroll keys, as a browser gives them to a scroll container that holds the focus: arrows,
    /// Page Up, Page Down, Home and End. A key with a modifier, a key that something inside has
    /// taken and an axis with nothing to scroll are left alone.
    pub fn keys(&self, owner: EntityId) -> impl Fn(&KeyDownEvent, &mut Window, &mut App) + 'static {
        let state = self.0.clone();
        move |event, window, app| {
            if window.default_prevented() || event.keystroke.modifiers.modified() {
                return;
            }
            let (axis, scroll) = {
                let state = state.borrow();
                if state.disposed {
                    return;
                }
                (state.axis, state.scroll.clone())
            };
            let Some(offset) = key_offset(axis, &scroll, &event.keystroke.key) else {
                return;
            };
            if offset != scroll.offset() {
                scroll.set_offset(offset);
                app.notify(owner);
            }
            window.prevent_default();
            app.stop_propagation();
        }
    }

    pub fn handle(&self) -> ProtoScrollHandle {
        ProtoScrollHandle {
            state: self.0.clone(),
            head: None,
            displaced: None,
        }
    }
}

/// Where a key takes the surface, or `None` when the key is not for it.
fn key_offset(axis: ScrollAxis, scroll: &ScrollHandle, key: &str) -> Option<Point<Pixels>> {
    let (range, view, mut to) = (scroll.max_offset(), scroll.bounds().size, scroll.offset());
    let down = axis != ScrollAxis::Horizontal && range.y > px(0.0);
    let across = axis != ScrollAxis::Vertical && range.x > px(0.0);
    let page = view.height * KEY_PAGE;
    match key {
        "up" if down => to.y += px(KEY_STEP),
        "down" if down => to.y -= px(KEY_STEP),
        "pageup" if down => to.y += page,
        "pagedown" if down => to.y -= page,
        "home" if down => to.y = px(0.0),
        "end" if down => to.y = -range.y,
        "left" if across => to.x += px(KEY_STEP),
        "right" if across => to.x -= px(KEY_STEP),
        "home" if across => to.x = px(0.0),
        "end" if across => to.x = -range.x,
        _ => return None,
    }
    to.x = to.x.clamp(-range.x.max(px(0.0)), px(0.0));
    to.y = to.y.clamp(-range.y.max(px(0.0)), px(0.0));
    Some(to)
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
    state.last_facts = None;
    state.last_point = None;
    state.scrolling = false;
}

#[derive(Clone)]
pub struct ProtoScrollHandle {
    state: Rc<RefCell<State>>,
    head: Option<usize>,
    displaced: Option<usize>,
}

impl ProtoScrollHandle {
    // 编译器为每个直接子项分配稳定的声明序号。仅记录本帧实际出现的子项，
    // 等可见布局完成再提交首项，避免隐藏帧覆盖锚点。
    pub fn child<E>(&mut self, site: usize, child: E) -> E {
        if self.head.is_none() {
            self.head = Some(site);
        } else if self.state.borrow().last_head == Some(site) {
            self.displaced = Some(site);
        }
        child
    }

    pub fn optional_child<E>(&mut self, site: usize, child: Option<E>) -> Option<E> {
        child.map(|child| self.child(site, child))
    }

    pub(crate) fn gpui_handle(&self) -> ScrollHandle {
        self.state.borrow().scroll.clone()
    }

    /// Whether a view still shows the surface.
    pub(crate) fn is_shown(&self) -> bool {
        let state = self.state.borrow();
        !state.disposed && !state.detached
    }

    /// The scrollbars follow the surface from now on.
    pub(crate) fn lead(&self, chrome: &Chrome) {
        self.state.borrow_mut().chrome = Some(chrome.clone());
    }

    fn is_live(&self, generation: u64) -> bool {
        let state = self.state.borrow();
        !state.disposed && !state.detached && state.generation == generation
    }

    fn generation(&self) -> u64 {
        self.state.borrow().generation
    }

    fn dispose(&self) {
        dispose_state(&mut self.state.borrow_mut());
    }

    /// Applies the requested position or anchor adjustment and records the resulting sample.
    /// Returns the sample when it changed since the last one, and whether the offset moved.
    fn observe(&self, generation: u64) -> (Option<ScrollSample>, bool) {
        let mut state = self.state.borrow_mut();
        if state.disposed || state.detached || state.generation != generation {
            return (None, false);
        }
        let scroll = state.scroll.clone();
        let axis = state.axis;
        let (offset, max_offset, viewport) = match axis {
            ScrollAxis::Vertical | ScrollAxis::Both => (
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
                let head_growth = state.last_children.is_some_and(|count| children > count)
                    && self.displaced.is_some()
                    && self.displaced == state.last_head;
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
                ScrollAxis::Vertical | ScrollAxis::Both => point(px(0.0), px(-offset as f32)),
                ScrollAxis::Horizontal => point(px(-offset as f32), px(0.0)),
            };
            scroll.set_offset(point);
        }
        state.last_range = Some(range);
        state.last_offset = Some(offset);
        state.last_viewport = Some(viewport);
        state.last_children = Some(children);
        state.last_head = self.head;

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

/// What a scroll element reports to its component.
trait Report: Sized + 'static {
    /// The report when it changed since the last one, and whether the offset was moved.
    fn observe(scroll: &ProtoScrollHandle, generation: u64, now: Instant) -> (Option<Self>, bool);
}

impl Report for ScrollSample {
    fn observe(scroll: &ProtoScrollHandle, generation: u64, _: Instant) -> (Option<Self>, bool) {
        scroll.observe(generation)
    }
}

impl Report for SurfaceFacts {
    fn observe(scroll: &ProtoScrollHandle, generation: u64, now: Instant) -> (Option<Self>, bool) {
        if !scroll.is_live(generation) {
            return (None, false);
        }
        let mut state = scroll.state.borrow_mut();
        let (offset, range) = (state.scroll.offset(), state.scroll.max_offset());
        let view = state.scroll.bounds().size;
        if state.last_point.is_some_and(|last| last != offset) {
            state.scrolling = true;
            state.moved_at = Some(now);
        }
        state.last_point = Some(offset);
        let facts = SurfaceFacts {
            scrolling: state.scrolling,
            horizontal: axis_facts(offset.x, range.x, view.width),
            vertical: axis_facts(offset.y, range.y, view.height),
        };
        if state.last_facts == Some(facts) {
            return (None, false);
        }
        state.last_facts = Some(facts);
        (Some(facts), false)
    }
}

type OnReport<T, R> = Option<fn(&mut T, &mut Context<T>, R)>;

fn report<T: 'static, R: Report>(
    scroll: &ProtoScrollHandle,
    generation: u64,
    owner: &WeakEntity<T>,
    on_report: OnReport<T, R>,
    app: &mut App,
) {
    if !scroll.is_live(generation) {
        return;
    }
    let Some(owner) = owner.upgrade() else {
        scroll.dispose();
        return;
    };
    let chrome = scroll.state.borrow().chrome.clone();
    if let Some(chrome) = chrome {
        chrome.sync(app);
    }
    let was_scrolling = scroll.state.borrow().scrolling;
    let (sample, moved) = R::observe(scroll, generation, app.background_executor().now());
    let started = !was_scrolling && scroll.state.borrow().scrolling;
    if !moved && !started && (sample.is_none() || on_report.is_none()) {
        return;
    }
    owner.update(app, |view, cx| {
        if let (Some(on_report), Some(sample)) = (on_report, sample) {
            on_report(view, cx, sample);
        }
        if moved {
            cx.notify();
        }
        if started {
            let scroll = scroll.clone();
            cx.spawn(async move |owner, cx| {
                loop {
                    let moved_at = scroll.state.borrow().moved_at;
                    let now = cx.background_executor().now();
                    let rested = moved_at.map_or(SCROLL_END, |at| now.saturating_duration_since(at));
                    if rested < SCROLL_END {
                        cx.background_executor().timer(SCROLL_END - rested).await;
                    }
                    if !scroll.is_live(generation) {
                        return;
                    }
                    if scroll.state.borrow().moved_at != moved_at {
                        continue;
                    }
                    scroll.state.borrow_mut().scrolling = false;
                    let updated = owner.update(cx, |view, cx| {
                        let now = cx.background_executor().now();
                        let (sample, _) = R::observe(&scroll, generation, now);
                        if let (Some(on_report), Some(sample)) = (on_report, sample) {
                            on_report(view, cx, sample);
                        }
                    });
                    // The last look can find a move that no frame has shown yet.
                    if updated.is_err() || !scroll.state.borrow().scrolling {
                        return;
                    }
                }
            })
            .detach();
        }
    });
}

struct ScrollLease {
    scroll: ProtoScrollHandle,
}

impl Drop for ScrollLease {
    fn drop(&mut self) {
        let mut state = self.scroll.state.borrow_mut();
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

/// A surface that scrolls both ways and reports its facts.
pub fn view_scroll_surface<T: 'static, E: IntoElement>(
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_facts: Option<fn(&mut T, &mut Context<T>, SurfaceFacts)>,
) -> impl IntoElement {
    ScrollElement {
        element: element.into_element(),
        scroll,
        owner,
        owner_id,
        on_sample: on_facts,
        settled: false,
    }
}

struct ScrollElement<T: 'static, E, R> {
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: OnReport<T, R>,
    /// Whether samples wait until the parts of the frame are in order.
    settled: bool,
}

impl<T: 'static, E: Element, R: Report> Element for ScrollElement<T, E, R> {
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
                    let mut state = self.scroll.state.borrow_mut();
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
            if reached_prepaint.get() {
                report(&scroll, generation, &owner, on_sample, app);
            }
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
            window.defer(app, move |_, app| {
                report(&scroll, generation, &owner, on_sample, app);
            });
        });
    }
}
