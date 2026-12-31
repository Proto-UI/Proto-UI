//! `def.view.boundary` and `def.view.focusScope`: which open layer of a window Escape, a press
//! outside or a focus outside closes, which layer is drawn above which, and where the focus goes
//! when a layer opens and closes.
//!
//! The rule is `LayerStack` of `@proto.ui/module-overlay`. Only the top layer is asked. A press on
//! the parts that open it, or in a layer inside it, is not outside.
use crate::anatomy::Parts;
use gpui::*;
use std::{
    cell::RefCell,
    collections::HashMap,
    panic::Location,
    rc::{Rc, Weak},
};

/// What the author asks for in this frame.
#[derive(Clone, Copy)]
pub struct Boundary {
    pub open: bool,
    /// Whether it is visible. A layer that leaves still is, but nothing closes it again.
    pub shown: bool,
    /// Whether it takes part in presses and focus outside. A passive layer leaves them to the one below.
    pub stacked: bool,
    pub escape: bool,
    pub outside_press: bool,
    pub outside_focus: bool,
}

/// Where the focus goes when the layer opens.
#[derive(Clone, Copy, PartialEq)]
pub enum Entry {
    /// To the part that asks for it, else to the first tab stop, or to the layer when it has none.
    First,
    Container,
    Manual,
}

impl Entry {
    pub fn named(name: &str) -> Self {
        match name {
            "container" => Self::Container,
            "manual" => Self::Manual,
            _ => Self::First,
        }
    }
}

/// What the layer does with the focus.
#[derive(Clone, Copy)]
pub struct Scope {
    pub entry: Entry,
    /// Whether a focus that lands outside comes back, unless a later layer has it.
    pub trap: bool,
    /// Whether Tab goes on from the last stop to the first. Without it a trap ends there.
    pub cycles: bool,
    /// Whether what had the focus before gets it back when the layer closes.
    pub restores: bool,
}

/// Parts outside a layer that belong to it.
pub trait Region {
    fn bounds(&self, window: WindowId, app: &App) -> Option<Bounds<Pixels>>;
    fn has_focus(&self, window: &Window, app: &App) -> bool;
    /// Asks the parts to tell where the focus is.
    fn watch(&self, window: &mut Window, app: &mut App);
}

/// The first of these parts.
impl<P: Clone + PartialEq + 'static> Region for Option<Entity<Parts<P>>> {
    fn bounds(&self, window: WindowId, app: &App) -> Option<Bounds<Pixels>> {
        self.as_ref()?.read(app).first_surface(window)
    }
    fn has_focus(&self, window: &Window, app: &App) -> bool {
        self.as_ref()
            .is_some_and(|parts| parts.read(app).first_has_focus(window, app))
    }
    fn watch(&self, window: &mut Window, app: &mut App) {
        let Some(parts) = self else { return };
        if parts.update(app, |parts, _| parts.watch_focus()) {
            window.refresh();
        }
    }
}

type Dismiss = Rc<dyn Fn(&String, &mut Window, &mut App)>;

struct Layer {
    owner: EntityId,
    parent: Option<EntityId>,
    /// Layers that opened later have a higher number.
    opened: u64,
    boundary: Boundary,
    bounds: Bounds<Pixels>,
    regions: Rc<[Box<dyn Region>]>,
    dismiss: Dismiss,
    /// Whether the focus is in the layer.
    area: FocusHandle,
    scope: Option<Scope>,
    /// What had the focus when the layer opened.
    previous: Option<WeakFocusHandle>,
}

/// How the state of a layer has changed.
#[derive(PartialEq)]
enum Change {
    None,
    Opens,
    Closes,
}

/// The place of a layer among those above the window.
struct Order {
    open: bool,
    priority: usize,
}

/// The last press, until a frame has shown what it did.
struct Press {
    owner: Option<EntityId>,
    dismissed: bool,
    ended: bool,
}

struct Stack {
    layers: Vec<Layer>,
    /// The layers around the element that is being laid out.
    around: Vec<EntityId>,
    opened: u64,
    focused: Option<FocusHandle>,
    press: Option<Press>,
    areas: HashMap<EntityId, FocusHandle>,
    /// The parts of a layer that ask for the focus when it opens.
    entries: HashMap<EntityId, Vec<FocusHandle>>,
    orders: HashMap<EntityId, Order>,
    /// How often layers have opened. Those that open in one frame count as one.
    openings: usize,
    opening: bool,
    /// What had the focus before the last key.
    before: Option<FocusHandle>,
    _keys: [Subscription; 2],
}

type Shared = Rc<RefCell<Stack>>;

#[derive(Default)]
struct Stacks(HashMap<WindowId, Weak<RefCell<Stack>>>);
impl Global for Stacks {}

/// The stack of this window. It lives as long as a layer is drawn.
fn stack(window: &Window, app: &mut App) -> Shared {
    let shown_in = window.window_handle();
    let stacks = &app.default_global::<Stacks>().0;
    if let Some(stack) = stacks.get(&shown_in.window_id()).and_then(Weak::upgrade) {
        return stack;
    }
    let stack = Rc::new_cyclic(|own: &Weak<RefCell<Stack>>| {
        let moved = keep_tab(own.clone(), shown_in, app);
        let own = own.clone();
        let keys = app.intercept_keystrokes(move |event, window, app| {
            // GPUI intercepts for the whole application.
            let Some(stack) = own.upgrade().filter(|_| window.window_handle() == shown_in) else {
                return;
            };
            stack.borrow_mut().press = None;
            stack.borrow_mut().before = window.focused(app);
            if event.keystroke.key != "escape" {
                return;
            }
            let dismiss = {
                let stack = stack.borrow();
                let top = stack.top(|layer| layer.boundary.stacked || layer.boundary.escape);
                let top = top.filter(|top| top.boundary.escape);
                top.map(|top| top.dismiss.clone())
            };
            if let Some(dismiss) = dismiss {
                app.stop_propagation();
                dismiss(&"escape".into(), window, app);
            }
        });
        RefCell::new(Stack {
            layers: vec![],
            around: vec![],
            opened: 0,
            focused: window.focused(app),
            press: None,
            areas: HashMap::new(),
            entries: HashMap::new(),
            orders: HashMap::new(),
            openings: 0,
            opening: false,
            before: None,
            _keys: [keys, moved],
        })
    });
    let stacks = &mut app.default_global::<Stacks>().0;
    stacks.retain(|_, stack| stack.strong_count() > 0);
    stacks.insert(shown_in.window_id(), Rc::downgrade(&stack));
    stack
}

/// Tab stays in the top layer that traps the focus. GPUI has moved the focus when this runs, and has
/// not yet drawn the frame that shows it.
fn keep_tab(own: Weak<RefCell<Stack>>, shown_in: AnyWindowHandle, app: &mut App) -> Subscription {
    app.observe_keystrokes(move |event, window, app| {
        let Some(stack) = own.upgrade().filter(|_| window.window_handle() == shown_in) else {
            return;
        };
        if event.keystroke.key != "tab" {
            return;
        }
        let before = stack.borrow_mut().before.take();
        let Some((area, scope)) = stack.borrow().left(window, app) else {
            return;
        };
        if !scope.cycles {
            let stays = before.filter(|before| area.contains(before, window));
            return window.focus(&stays.unwrap_or(area), app);
        }
        enter(Entry::First, &area, &[], window, app);
        if !event.keystroke.modifiers.shift {
            return;
        }
        let first = window.focused(app);
        let mut last = first.clone();
        loop {
            window.focus_next(app);
            let next = window.focused(app);
            if next == first || next == last || !area.contains_focused(window, app) {
                break;
            }
            last = next;
        }
        window.focus(&last.unwrap_or(area), app);
    })
}

impl Stack {
    /// The top layer that traps the focus, while the focus is neither in it nor in a later layer.
    fn left(&self, window: &Window, app: &App) -> Option<(FocusHandle, Scope)> {
        let top = self.top(|layer| layer.scope.is_some_and(|scope| scope.trap))?;
        let shown = self.layers.iter().filter(|layer| layer.boundary.shown);
        let mut holding =
            shown.filter(|layer| layer.opened > top.opened || layer.owner == top.owner);
        if holding.any(|layer| layer.area.contains_focused(window, app)) {
            return None;
        }
        Some((top.area.clone(), top.scope?))
    }

    /// The place of this layer. One that opens goes above those that are open, with its mask below.
    fn order(&mut self, owner: EntityId, open: bool, above: bool) -> usize {
        let around = self
            .around
            .last()
            .and_then(|around| self.orders.get(around));
        let least = around.map_or(0, |around| around.priority + 1);
        let known = self.orders.get(&owner);
        let priority = match known {
            Some(known) if known.open || !open => known.priority,
            _ => {
                if open && !self.opening {
                    self.openings += 1;
                    self.opening = true;
                }
                least.max(self.openings * 2) + usize::from(above)
            }
        };
        self.orders.insert(owner, Order { open, priority });
        priority
    }

    /// The open layer that opened last, below no other open one, of those that `takes` admits.
    fn top(&self, takes: impl Fn(&Layer) -> bool) -> Option<&Layer> {
        let last = |parent: Option<EntityId>| {
            let open = self.layers.iter().filter(|layer| layer.boundary.open);
            let open = open.filter(|layer| takes(layer));
            open.filter(|layer| parent.is_none() || layer.parent == parent)
                .max_by_key(|layer| layer.opened)
        };
        let mut top = last(None)?;
        while let Some(inner) = last(Some(top.owner)) {
            top = inner;
        }
        Some(top)
    }

    fn within(&self, layer: &Layer, outer: EntityId) -> bool {
        let mut at = Some(layer.owner);
        while let Some(owner) = at.filter(|owner| *owner != outer) {
            let around = self.layers.iter().find(|layer| layer.owner == owner);
            at = around.and_then(|layer| layer.parent);
        }
        at.is_some()
    }

    /// Whether `holds` is true of the top layer or of a visible one in it.
    fn inside(&self, top: &Layer, holds: impl Fn(&Layer) -> bool) -> bool {
        let shown = self.layers.iter().filter(|layer| layer.boundary.shown);
        let mut inside = shown.filter(|layer| self.within(layer, top.owner));
        inside.any(holds)
    }

    /// What a press at this place closes.
    fn pressed(&mut self, at: Point<Pixels>, window: WindowId, app: &App) -> Option<Dismiss> {
        let top = self.top(|layer| layer.boundary.stacked);
        let owner = top.map(|top| top.owner);
        let dismiss = top.filter(|top| top.boundary.outside_press).filter(|top| {
            !self.inside(top, |layer| {
                let regions = layer.regions.iter();
                let mut bounds = regions.filter_map(|region| region.bounds(window, app));
                layer.bounds.contains(&at) || bounds.any(|bounds| bounds.contains(&at))
            })
        });
        let dismiss = dismiss.map(|top| top.dismiss.clone());
        self.press = Some(Press {
            owner,
            dismissed: dismiss.is_some(),
            ended: false,
        });
        dismiss
    }

    /// Whether a frame has just shown the focus in another place, and what that closes.
    fn focused(&mut self, window: &Window, app: &App) -> (bool, Option<Dismiss>) {
        let focused = window.focused(app);
        let moved = self.focused != focused;
        self.focused = focused;
        let press = match &self.press {
            Some(press) if press.ended => self.press.take(),
            press => press.as_ref().map(|press| Press { ..*press }),
        };
        let moved = moved && self.focused.is_some();
        let dismiss = moved.then(|| self.focus_outside(press, window, app));
        (moved, dismiss.flatten())
    }

    fn focus_outside(&self, press: Option<Press>, window: &Window, app: &App) -> Option<Dismiss> {
        let top = self.top(|layer| layer.boundary.stacked);
        let top = top.filter(|top| top.boundary.outside_focus)?;
        // A press that closed a layer, or that began under another one, has had its answer.
        if press.is_some_and(|press| press.owner != Some(top.owner) || press.dismissed) {
            return None;
        }
        let inside = self.inside(top, |layer| {
            let mut regions = layer.regions.iter();
            layer.area.contains_focused(window, app)
                || regions.any(|region| region.has_focus(window, app))
        });
        (!inside).then(|| top.dismiss.clone())
    }

    fn show(&mut self, mut layer: Layer) -> Change {
        let mut known = self
            .layers
            .iter_mut()
            .find(|known| known.owner == layer.owner);
        let was_open = known.as_ref().is_some_and(|known| known.boundary.open);
        let opens = layer.boundary.open && !was_open;
        self.opened += u64::from(opens);
        layer.opened = match &mut known {
            Some(known) if !opens => {
                layer.previous = known.previous.take();
                known.opened
            }
            _ => self.opened,
        };
        let change = match layer.boundary.open {
            true if opens => Change::Opens,
            false if was_open => Change::Closes,
            _ => Change::None,
        };
        match known {
            Some(known) => *known = layer,
            None => self.layers.push(layer),
        }
        change
    }
}

/// Asks for the focus when the layer around the view that renders now opens.
pub fn enter_at(part: &FocusHandle, window: &Window, app: &mut App) {
    let stack = stack(window, app);
    let mut stack = stack.borrow_mut();
    let Some(owner) = stack.around.last().copied() else {
        return;
    };
    let parts = stack.entries.entry(owner).or_default();
    if !parts.contains(part) {
        parts.push(part.clone());
    }
}

fn enter(
    entry: Entry,
    area: &FocusHandle,
    parts: &[FocusHandle],
    window: &mut Window,
    app: &mut App,
) {
    if entry == Entry::Manual {
        return;
    }
    window.focus(area, app);
    if entry == Entry::First {
        if let Some(part) = parts.iter().find(|part| area.contains(part, window)) {
            return window.focus(part, app);
        }
        window.focus_next(app);
        if !area.contains_focused(window, app) {
            window.focus(area, app);
        }
    }
}

/// The focus handle that stands for the layer of `owner`.
pub fn area(owner: EntityId, window: &Window, app: &mut App) -> FocusHandle {
    let stack = stack(window, app);
    let area = stack.borrow().areas.get(&owner).cloned();
    area.unwrap_or_else(|| {
        let area = app.focus_handle();
        stack.borrow_mut().areas.insert(owner, area.clone());
        area
    })
}

/// Puts `element`, the surface of the view `owner`, on the stack of its window.
pub fn dismissible<E: IntoElement>(
    element: E,
    owner: EntityId,
    boundary: Boundary,
    scope: Option<Scope>,
    regions: Vec<Box<dyn Region>>,
    dismiss: impl Fn(&String, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let element = element.into_element();
    Dismissible {
        id: element.id().expect("boundary id"),
        element: element.into_any_element(),
        owner,
        boundary,
        scope,
        regions: regions.into(),
        dismiss: Rc::new(dismiss),
    }
}

struct Dismissible {
    id: ElementId,
    element: AnyElement,
    owner: EntityId,
    boundary: Boundary,
    scope: Option<Scope>,
    regions: Rc<[Box<dyn Region>]>,
    dismiss: Dismiss,
}

/// Lives exactly as long as a window keeps drawing the surface.
struct Lease {
    owner: EntityId,
    stack: Shared,
}
impl Drop for Lease {
    fn drop(&mut self) {
        let mut stack = self.stack.borrow_mut();
        stack.layers.retain(|layer| layer.owner != self.owner);
        stack.areas.remove(&self.owner);
        stack.entries.remove(&self.owner);
    }
}

impl Element for Dismissible {
    type RequestLayoutState = (Shared, Option<EntityId>);
    type PrepaintState = FocusHandle;
    fn id(&self) -> Option<ElementId> {
        Some(self.id.clone())
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        None
    }
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let stack = stack(window, app);
        let parent = stack.borrow().around.last().copied();
        stack.borrow_mut().around.push(self.owner);
        let layout = self.element.request_layout(window, app);
        stack.borrow_mut().around.pop();
        (layout, (stack, parent))
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        (stack, _): &mut Self::RequestLayoutState,
        window: &mut Window,
        app: &mut App,
    ) -> FocusHandle {
        let area = area(self.owner, window, app);
        window.set_focus_handle(&area, app);
        if self.boundary.outside_focus {
            for region in self.regions.iter() {
                region.watch(window, app);
            }
        }
        // Lists and cached views are laid out only here.
        stack.borrow_mut().around.push(self.owner);
        self.element.prepaint(window, app);
        stack.borrow_mut().around.pop();
        area
    }
    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        (stack, parent): &mut Self::RequestLayoutState,
        area: &mut FocusHandle,
        window: &mut Window,
        app: &mut App,
    ) {
        let owner = self.owner;
        window.with_element_state(id.expect("boundary id"), |lease: Option<Lease>, _| {
            let lease = lease.unwrap_or_else(|| Lease {
                owner,
                stack: stack.clone(),
            });
            ((), lease)
        });
        let change = stack.borrow_mut().show(Layer {
            owner,
            parent: *parent,
            opened: 0,
            boundary: self.boundary,
            bounds,
            regions: self.regions.clone(),
            dismiss: self.dismiss.clone(),
            area: area.clone(),
            scope: self.scope,
            previous: window.focused(app).map(|focused| focused.downgrade()),
        });
        if let Some(scope) = self.scope.filter(|_| change == Change::Opens) {
            let area = area.clone();
            let parts = stack.borrow().entries.get(&owner).cloned();
            window.defer(app, move |window, app| {
                enter(scope.entry, &area, &parts.unwrap_or_default(), window, app)
            });
        }
        if self.scope.is_some_and(|scope| scope.restores) && change == Change::Closes {
            let area = area.clone();
            let mut stack = stack.borrow_mut();
            let mut layers = stack.layers.iter_mut();
            let closed = layers.find(|layer| layer.owner == owner);
            let previous = closed.and_then(|layer| layer.previous.take());
            window.defer(app, move |window, app| {
                // A focus that has gone on to another place stays there.
                let held = window.focused(app).is_none() || area.contains_focused(window, app);
                if let Some(previous) = previous.and_then(|it| it.upgrade()).filter(|_| held) {
                    window.focus(&previous, app);
                }
            });
        }
        // One of them answers for the whole stack.
        let answers = {
            let stack = Rc::downgrade(stack);
            move || {
                let stack = stack.upgrade()?;
                let first = stack.borrow().layers.first().map(|layer| layer.owner);
                (first == Some(owner)).then_some(stack)
            }
        };
        if let Some(stack) = answers() {
            window.defer(app, move |window, app| {
                let (moved, dismiss) = stack.borrow_mut().focused(window, app);
                if let Some(dismiss) = dismiss {
                    return dismiss(&"focus.outside".into(), window, app);
                }
                let left = stack.borrow().left(window, app).filter(|_| moved);
                if let Some((area, _)) = left {
                    enter(Entry::First, &area, &[], window, app);
                }
            });
        }
        let ends = answers.clone();
        window.on_mouse_event(move |_: &MouseUpEvent, phase, _, _| {
            let Some(stack) = ends().filter(|_| phase == DispatchPhase::Capture) else {
                return;
            };
            if let Some(press) = &mut stack.borrow_mut().press {
                press.ended = true;
            };
        });
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
            if phase != DispatchPhase::Capture {
                return;
            }
            let Some(stack) = answers() else { return };
            let shown_in = window.window_handle().window_id();
            let dismiss = stack.borrow_mut().pressed(event.position, shown_in, app);
            if let Some(dismiss) = dismiss {
                dismiss(&"outside.press".into(), window, app);
            }
        });
        self.element.paint(window, app);
    }
}

/// Draws `element`, the surface of the view `owner`, above the rest of the window and above every
/// layer that opened before it. `above` puts a surface over the mask that opens with it.
pub fn in_front(
    element: impl IntoElement,
    owner: EntityId,
    open: bool,
    above: bool,
) -> impl IntoElement {
    InFront {
        element: Some(element.into_any_element()),
        owner,
        open,
        above,
    }
}

/// The place that `in_front` gave the surface of `owner` in this frame.
pub fn priority(owner: EntityId, window: &Window, app: &mut App) -> usize {
    let stack = stack(window, app);
    let stack = stack.borrow();
    stack.orders.get(&owner).map_or(0, |order| order.priority)
}

struct InFront {
    element: Option<AnyElement>,
    owner: EntityId,
    open: bool,
    above: bool,
}

/// Lives as long as a window keeps drawing the surface.
struct Place {
    owner: EntityId,
    stack: Shared,
}
impl Drop for Place {
    fn drop(&mut self) {
        self.stack.borrow_mut().orders.remove(&self.owner);
    }
}

impl Element for InFront {
    type RequestLayoutState = (Shared, usize);
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> {
        Some(("layer", self.owner).into())
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        None
    }
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let stack = stack(window, app);
        let priority = stack.borrow_mut().order(self.owner, self.open, self.above);
        if stack.borrow().opening {
            let stack = stack.clone();
            window.defer(app, move |_, _| stack.borrow_mut().opening = false);
        }
        let element = self.element.as_mut().expect("layer");
        (element.request_layout(window, app), (stack, priority))
    }
    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        (stack, priority): &mut Self::RequestLayoutState,
        window: &mut Window,
        _: &mut App,
    ) {
        let owner = self.owner;
        window.with_element_state(id.expect("layer id"), |place: Option<Place>, _| {
            let stack = stack.clone();
            ((), place.unwrap_or_else(|| Place { owner, stack }))
        });
        let element = self.element.take().expect("layer");
        window.defer_draw(element, window.element_offset(), *priority, None);
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        _: &mut (),
        _: &mut Window,
        _: &mut App,
    ) {
    }
}

/// `element`, the root of a view, which tells when the focus of its window goes to another place.
/// It is on no stack: a press or a key closes nothing.
pub fn focus_outside<E: IntoElement>(
    element: E,
    report: impl Fn(&(), &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let element = element.into_element();
    Observed {
        id: element.id().expect("boundary id"),
        element: element.into_any_element(),
        report: Rc::new(report),
    }
}

struct Observed {
    id: ElementId,
    element: AnyElement,
    report: Rc<dyn Fn(&(), &mut Window, &mut App)>,
}

/// Where the focus was in the last frame, and the area that is not outside.
#[derive(Clone)]
struct Seen {
    area: FocusHandle,
    focused: Rc<RefCell<Option<FocusHandle>>>,
}

impl Element for Observed {
    type RequestLayoutState = ();
    type PrepaintState = Seen;
    fn id(&self) -> Option<ElementId> {
        Some(self.id.clone())
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        None
    }
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, ()) {
        (self.element.request_layout(window, app), ())
    }
    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) -> Seen {
        let seen = window.with_element_state(id.expect("boundary id"), |seen, window| {
            let seen: Seen = seen.unwrap_or_else(|| Seen {
                area: app.focus_handle(),
                focused: Rc::new(RefCell::new(window.focused(app))),
            });
            (seen.clone(), seen)
        });
        window.set_focus_handle(&seen.area, app);
        self.element.prepaint(window, app);
        seen
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        seen: &mut Seen,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.paint(window, app);
        let (seen, report) = (seen.clone(), self.report.clone());
        // The areas of this frame are known when it is drawn.
        window.defer(app, move |window, app| {
            let focused = window.focused(app);
            let before = seen.focused.replace(focused.clone());
            if focused.is_some() && before != focused && !seen.area.contains_focused(window, app) {
                report(&(), window, app);
            }
        });
    }
}
