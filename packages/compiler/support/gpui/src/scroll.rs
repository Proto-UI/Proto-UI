//! Scroll facts, the anchor, moves and the scroll keys of Proto UI GPUI components.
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
/// How long a smooth move takes.
const GLIDE: Duration = Duration::from_millis(300);
const KEY_STEP: f32 = 40.0;
const KEY_PAGE: f32 = 0.875;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrollAxis {
    Vertical,
    Horizontal,
    Both,
}

impl ScrollAxis {
    /// The axis that a handle of the component names.
    pub fn named(name: &str) -> Self {
        if name == "horizontal" { Self::Horizontal } else { Self::Vertical }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Vertical => "vertical",
            Self::Horizontal => "horizontal",
            Self::Both => "both",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ScrollConfig {
    pub axis: ScrollAxis,
    pub preserve_anchor: bool,
    /// Whether the surface stays at its end while its content grows, until it is led away.
    pub follow: bool,
}

/// One axis of a surface. Along an axis that does not scroll these are the first values.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AxisFacts {
    pub position: f64,
    pub visible_ratio: f64,
    pub can_scroll_before: bool,
    pub can_scroll_after: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SurfaceFacts {
    pub axes: &'static str,
    pub scrolling: bool,
    pub horizontal: AxisFacts,
    pub vertical: AxisFacts,
    /// Within one pixel of the end.
    pub at_end: bool,
    pub following: bool,
}

const STILL: AxisFacts = AxisFacts {
    position: 0.0,
    visible_ratio: 1.0,
    can_scroll_before: false,
    can_scroll_after: false,
};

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

/// A place that the component asked for.
#[derive(Clone, Copy)]
struct Move {
    position: f64,
    smooth: bool,
}

/// A smooth move on its way.
#[derive(Clone, Copy)]
struct Glide {
    from: f64,
    position: f64,
    since: Instant,
    /// Where the last step left the surface. Anywhere else, a person has scrolled.
    at: f64,
}

struct State {
    config: ScrollConfig,
    scroll: ScrollHandle,
    generation: u64,
    disposed: bool,
    detached: bool,
    attachments: usize,
    waiting: Option<Move>,
    glide: Option<Glide>,
    following: bool,
    /// The part stopped the following. Only a person or the part itself resumes it.
    paused: bool,
    last_range: Option<f64>,
    last_offset: Option<f64>,
    last_viewport: Option<f64>,
    last_children: Option<usize>,
    last_head: Option<usize>,
    last_facts: Option<SurfaceFacts>,
    last_point: Option<Point<Pixels>>,
    scrolling: bool,
    /// When the surface last moved. A scroll ends this long after it, not after its first move.
    moved_at: Option<Instant>,
    /// The scrollbars that show where the surface is.
    chrome: Option<Chrome>,
}

impl State {
    fn new(config: ScrollConfig) -> Self {
        Self {
            config,
            scroll: ScrollHandle::new(),
            generation: 1,
            disposed: false,
            detached: false,
            attachments: 0,
            waiting: None,
            glide: None,
            following: config.follow,
            paused: false,
            last_range: None,
            last_offset: None,
            last_viewport: None,
            last_children: None,
            last_head: None,
            last_facts: None,
            last_point: None,
            scrolling: false,
            moved_at: None,
            chrome: None,
        }
    }

    fn end_move(&mut self) {
        self.waiting = None;
        self.glide = None;
    }

    /// The surface is at its end now or not, after a move or a new layout.
    fn hear(&mut self, at_end: bool, by_person: bool, moved: bool) {
        if !self.config.follow {
            return;
        }
        if at_end && (by_person || !self.paused) {
            self.following = true;
            self.paused = false;
        } else if !at_end && moved {
            self.following = false;
        }
    }

    fn forget_layout(&mut self) {
        self.last_range = None;
        self.last_offset = None;
        self.last_viewport = None;
        self.last_children = None;
        self.last_head = None;
    }

    fn reset(&mut self) {
        self.end_move();
        self.following = self.config.follow;
        self.paused = false;
        self.forget_layout();
        self.last_facts = None;
        self.last_point = None;
        self.scrolling = false;
    }
}

pub struct ProtoScroll(Rc<RefCell<State>>);

impl ProtoScroll {
    pub fn new(config: ScrollConfig) -> Self {
        Self(Rc::new(RefCell::new(State::new(config))))
    }

    /// Follows the inputs of the component. What was meant for another axis ends.
    pub fn publish(&self, config: ScrollConfig) {
        let mut state = self.0.borrow_mut();
        if state.disposed {
            return;
        }
        if config.axis != state.config.axis {
            state.end_move();
            state.forget_layout();
        }
        state.config = config;
    }

    /// Goes to a place between 0 and 1 in the next frame, or moves there from then on.
    pub fn move_to<T: 'static>(&self, position: f64, smooth: bool, cx: &mut Context<T>) {
        let mut state = self.0.borrow_mut();
        if state.disposed || state.detached {
            return;
        }
        state.glide = None;
        state.waiting = Some(Move {
            position: clamp_ratio(position),
            smooth: smooth && !cx.reduce_motion(),
        });
        cx.notify();
    }

    /// Goes to the end with the next frame and follows it again.
    pub fn to_end<T: 'static>(&self, cx: &mut Context<T>) {
        let mut state = self.0.borrow_mut();
        if state.disposed || state.detached {
            return;
        }
        state.end_move();
        state.following = state.config.follow;
        state.paused = false;
        cx.notify();
    }

    /// Stays here until a person scrolls to the end or `to_end` is called.
    pub fn pause_following<T: 'static>(&self, cx: &mut Context<T>) {
        let mut state = self.0.borrow_mut();
        if state.disposed || state.detached {
            return;
        }
        state.following = false;
        state.paused = state.config.follow;
        cx.notify();
    }

    /// `element` with the overflow of an axis that can change.
    pub fn overflow<E: StatefulInteractiveElement>(&self, element: E) -> E {
        match self.0.borrow().config.axis {
            ScrollAxis::Vertical => element.overflow_y_scroll(),
            ScrollAxis::Horizontal => element.overflow_x_scroll(),
            ScrollAxis::Both => element.overflow_scroll(),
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
                (state.config.axis, state.scroll.clone())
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
    state.reset();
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

    /// Takes a step of a move, or keeps the anchor. Returns whether the surface must be drawn
    /// again at its new place, and whether the move goes on.
    fn settle(&self, now: Instant) -> (bool, bool) {
        let mut state = self.state.borrow_mut();
        let scroll = state.scroll.clone();
        let across = state.config.axis == ScrollAxis::Horizontal;
        let along = |at: Point<Pixels>| (if across { at.x } else { at.y }).as_f32() as f64;
        let size = scroll.bounds().size;
        let whole = |value: f64| if value.is_finite() { value.max(0.0) } else { 0.0 };
        let range = whole(along(scroll.max_offset()));
        let viewport = whole((if across { size.width } else { size.height }).as_f32() as f64);
        let before = whole(-along(scroll.offset())).min(range);
        let mut offset = before;
        let children = scroll.children_count();
        let at_end = |offset: f64| range - offset <= 1.0;

        let led = viewport > 0.0
            && state
                .last_offset
                .is_some_and(|last| (last.min(range) - offset).abs() > 0.5);
        if led {
            state.hear(at_end(offset), true, true);
        }
        if state.glide.is_some_and(|glide| (glide.at.min(range) - offset).abs() > 0.5) {
            state.glide = None;
        }
        // A surface without a box keeps the place that it was asked for.
        let asked = if viewport > 0.0 {
            state.waiting.take()
        } else {
            None
        };
        if let Some(Move { position, smooth }) = asked {
            if smooth && (position * range - offset).abs() > 0.5 {
                state.glide = Some(Glide { from: offset, position, since: now, at: offset });
                // The next steps say when it is at the end again.
                state.following = false;
            } else {
                offset = position * range;
                state.hear(at_end(offset), false, true);
            }
        } else if state.following && viewport > 0.0 {
            offset = range;
        } else if let (true, Some(last_range), Some(last_offset), Some(last_viewport)) = (
            state.config.preserve_anchor && state.glide.is_none(),
            state.last_range,
            state.last_offset,
            state.last_viewport,
        ) {
            let head_growth = state.last_children.is_some_and(|count| children > count)
                && self.displaced.is_some()
                && self.displaced == state.last_head;
            if range > last_range + f64::EPSILON
                && (viewport - last_viewport).abs() <= 1e-3
                && (offset - last_offset).abs() <= 1e-3
                && head_growth
                && last_offset > 1.0
                && last_offset < last_range - 1.0
            {
                offset = (offset + (range - last_range)).clamp(0.0, range);
            }
        }
        if let Some(mut glide) = state.glide {
            let part = now.saturating_duration_since(glide.since).as_secs_f64() / GLIDE.as_secs_f64();
            let left = (1.0 - part.min(1.0)).powi(3);
            offset = glide.position * range + (glide.from - glide.position * range) * left;
            glide.at = offset;
            state.glide = (part < 1.0).then_some(glide);
        }
        if state.glide.is_none() && viewport > 0.0 {
            state.hear(at_end(offset), false, false);
        }
        if offset != before {
            let mut to = scroll.offset();
            *(if across { &mut to.x } else { &mut to.y }) = px(-offset as f32);
            scroll.set_offset(to);
        }
        state.last_range = Some(range);
        state.last_offset = Some(offset);
        state.last_viewport = Some(viewport);
        state.last_children = Some(children);
        state.last_head = self.head;
        (offset != before, state.glide.is_some())
    }

    /// The facts when they changed since the last ones.
    fn observe(&self, now: Instant) -> Option<SurfaceFacts> {
        let mut state = self.state.borrow_mut();
        let (offset, range) = (state.scroll.offset(), state.scroll.max_offset());
        let view = state.scroll.bounds().size;
        if state.last_point.is_some_and(|last| last != offset) {
            state.scrolling = true;
            state.moved_at = Some(now);
        }
        state.last_point = Some(offset);
        let axis = state.config.axis;
        let facts = SurfaceFacts {
            axes: axis.name(),
            scrolling: state.scrolling,
            at_end: match axis {
                ScrollAxis::Horizontal => range.x + offset.x <= px(1.0),
                _ => range.y + offset.y <= px(1.0),
            },
            following: state.following,
            horizontal: if axis == ScrollAxis::Vertical {
                STILL
            } else {
                axis_facts(offset.x, range.x, view.width)
            },
            vertical: if axis == ScrollAxis::Horizontal {
                STILL
            } else {
                axis_facts(offset.y, range.y, view.height)
            },
        };
        if state.last_facts == Some(facts) {
            return None;
        }
        state.last_facts = Some(facts);
        Some(facts)
    }
}

type OnFacts<T> = Option<fn(&mut T, &mut Context<T>, SurfaceFacts)>;

fn report<T: 'static>(
    scroll: &ProtoScrollHandle,
    generation: u64,
    owner: &WeakEntity<T>,
    on_facts: OnFacts<T>,
    window: &Window,
    app: &mut App,
) {
    if !scroll.is_live(generation) {
        return;
    }
    let Some(owner) = owner.upgrade() else {
        scroll.dispose();
        return;
    };
    let now = app.background_executor().now();
    let (moved, goes_on) = scroll.settle(now);
    let chrome = scroll.state.borrow().chrome.clone();
    if let Some(chrome) = chrome {
        chrome.sync(app);
    }
    if goes_on {
        let owner = owner.entity_id();
        window.on_next_frame(move |_, app| app.notify(owner));
    } else if moved {
        app.notify(owner.entity_id());
    }
    let Some(on_facts) = on_facts else {
        return;
    };
    let was_scrolling = scroll.state.borrow().scrolling;
    let facts = scroll.observe(now);
    let started = !was_scrolling && scroll.state.borrow().scrolling;
    if !started && facts.is_none() {
        return;
    }
    owner.update(app, |view, cx| {
        if let Some(facts) = facts {
            on_facts(view, cx, facts);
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
                        if let Some(facts) = scroll.observe(now) {
                            on_facts(view, cx, facts);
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
            state.reset();
        }
    }
}

/// A surface that scrolls. Its component hears the facts that it reads.
pub fn view_scroll<T: 'static, E: IntoElement>(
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
        on_facts,
    }
}

struct ScrollElement<T: 'static, E> {
    element: E,
    scroll: ProtoScrollHandle,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_facts: OnFacts<T>,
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
                    let mut state = self.scroll.state.borrow_mut();
                    if !state.disposed {
                        if state.attachments == 0 && state.detached {
                            state.generation += 1;
                            state.detached = false;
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
        let on_facts = self.on_facts;
        let prepainted = Rc::new(Cell::new(false));
        let reached_prepaint = prepainted.clone();
        let look = move |window: &mut Window, app: &mut App| {
            // A hidden ancestor runs request_layout but skips prepaint and paint. Keep a place
            // that was asked for until the scroll handle has real geometry.
            if reached_prepaint.get() {
                report(&scroll, generation, &owner, on_facts, window, app);
            }
        };
        if on_facts.is_some() {
            // Who hears the facts can look up parts. They settle in callbacks that prepaint has
            // yet to defer.
            window.defer(app, move |window, app| window.defer(app, look));
        } else {
            window.defer(app, look);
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
        let on_facts = self.on_facts;
        let generation = scroll.generation();
        window.on_mouse_event(move |_event: &ScrollEvent, phase, window, app| {
            if phase != DispatchPhase::Bubble {
                return;
            }
            let scroll = scroll.clone();
            let owner = owner.clone();
            window.defer(app, move |window, app| {
                report(&scroll, generation, &owner, on_facts, window, app);
            });
        });
    }
}
