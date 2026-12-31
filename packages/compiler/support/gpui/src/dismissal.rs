//! `def.view.boundary` and `def.view.focusScope`: which open layer of a window Escape, a press
//! outside or a focus outside closes, and where the focus goes while a layer is open and after it.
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
    /// It stays where it is.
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

/// What the layer does with the focus of the window.
#[derive(Clone, Copy)]
pub struct Scope {
    pub entry: Entry,
    /// Whether a focus that goes elsewhere comes back.
    pub trap: bool,
    /// Whether Tab goes on from the last stop to the first.
    pub wraps: bool,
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
    previous: Option<FocusHandle>,
}

/// How a frame changed a layer.
enum Change {
    None,
    Opens,
    /// It closes and gives the focus back.
    Returns(FocusHandle),
}

/// What answers a focus that went elsewhere.
enum Answer {
    Dismiss(Dismiss),
    /// The layer of this owner takes the focus again.
    Back(EntityId),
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
    _keys: Subscription,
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
        let own = own.clone();
        let keys = app.intercept_keystrokes(move |event, window, app| {
            // GPUI intercepts for the whole application.
            let Some(stack) = own.upgrade().filter(|_| window.window_handle() == shown_in) else {
                return;
            };
            stack.borrow_mut().press = None;
            let modifiers = event.keystroke.modifiers;
            if event.keystroke.key == "tab"
                && (!modifiers.modified() || modifiers == Modifiers::shift())
            {
                if tab(&stack, modifiers.shift, window, app) {
                    app.stop_propagation();
                }
                return;
            }
            if event.keystroke.key != "escape" {
                return;
            }
            let dismiss = {
                let stack = stack.borrow();
                let top = stack.top(|layer| layer.stacked || layer.escape);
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
            _keys: keys,
        })
    });
    let stacks = &mut app.default_global::<Stacks>().0;
    stacks.retain(|_, stack| stack.strong_count() > 0);
    stacks.insert(shown_in.window_id(), Rc::downgrade(&stack));
    stack
}

impl Stack {
    /// The open layer that opened last, below no other open one, of those that `takes` admits.
    fn top(&self, takes: impl Fn(&Boundary) -> bool) -> Option<&Layer> {
        let last = |parent: Option<EntityId>| {
            let open = self.layers.iter().filter(|layer| layer.boundary.open);
            let open = open.filter(|layer| takes(&layer.boundary));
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
        let top = self.top(|layer| layer.stacked);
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

    /// What the focus closes that a frame has just shown in another place.
    fn focused(&mut self, window: &Window, app: &App) -> Option<Answer> {
        let focused = window.focused(app);
        let moved = self.focused != focused;
        self.focused = focused;
        let press = match &self.press {
            Some(press) if press.ended => self.press.take(),
            press => press.as_ref().map(|press| Press { ..*press }),
        };
        self.focused.as_ref().filter(|_| moved)?;
        let trap = self.top(|_| true).filter(|top| top.traps());
        if let Some(trap) = trap.filter(|top| !self.has_focus(top, window, app)) {
            return Some(Answer::Back(trap.owner));
        }
        let top = self.top(|layer| layer.stacked);
        let top = top.filter(|top| top.boundary.outside_focus)?;
        // A press that closed a layer, or that began under another one, has had its answer.
        if press.is_some_and(|press| press.owner != Some(top.owner) || press.dismissed) {
            return None;
        }
        (!self.has_focus(top, window, app)).then(|| Answer::Dismiss(top.dismiss.clone()))
    }

    /// Whether the focus is in this layer, in what belongs to it or in a layer in it.
    fn has_focus(&self, layer: &Layer, window: &Window, app: &App) -> bool {
        self.inside(layer, |layer| {
            let mut regions = layer.regions.iter();
            layer.area.contains_focused(window, app)
                || regions.any(|region| region.has_focus(window, app))
        })
    }

    fn show(&mut self, mut layer: Layer, focused: Option<FocusHandle>) -> Change {
        let on_top = self
            .top(|_| true)
            .is_some_and(|top| top.owner == layer.owner);
        let mut known = self
            .layers
            .iter_mut()
            .find(|known| known.owner == layer.owner);
        let was_open = known.as_ref().is_some_and(|known| known.boundary.open);
        let opens = layer.boundary.open && !was_open;
        self.opened += u64::from(opens);
        layer.opened = match &known {
            Some(known) if !opens => known.opened,
            _ => self.opened,
        };
        layer.previous = match &mut known {
            Some(known) if !opens => known.previous.take(),
            _ => focused,
        };
        let change = if opens {
            Change::Opens
        } else if was_open && !layer.boundary.open {
            let returns = on_top && layer.scope.is_some_and(|scope| scope.restores);
            let previous = layer.previous.take().filter(|_| returns);
            previous.map_or(Change::None, Change::Returns)
        } else {
            Change::None
        };
        match known {
            Some(known) => *known = layer,
            None => self.layers.push(layer),
        }
        change
    }
}

impl Layer {
    fn traps(&self) -> bool {
        self.scope.is_some_and(|scope| scope.trap)
    }
}

/// Moves the focus as Tab does, and keeps it in the layer on top if that asks for it. Returns
/// whether it did.
fn tab(stack: &Shared, back: bool, window: &mut Window, app: &mut App) -> bool {
    let (owner, scope, area) = {
        let stack = stack.borrow();
        let Some(top) = stack.top(|_| true) else {
            return false;
        };
        let Some(scope) = top.scope.filter(|scope| scope.trap || scope.wraps) else {
            return false;
        };
        (top.owner, scope, top.area.clone())
    };
    if !area.contains_focused(window, app) {
        if scope.trap {
            take(stack, owner, window, app);
        }
        return scope.trap;
    }
    // GPUI knows the order of the stops of the whole window. Beyond the last one here come those
    // of the page, and then the first one here.
    let start = window.focused(app);
    let mut passed: Option<FocusHandle> = None;
    loop {
        if back {
            window.focus_prev(app);
        } else {
            window.focus_next(app);
        }
        let now = window.focused(app);
        if now == start {
            return true;
        }
        let inside = area.contains_focused(window, app);
        if inside && (passed.is_none() || scope.wraps) {
            return true;
        }
        if inside || passed.is_some() && passed == now {
            if let Some(start) = &start {
                window.focus(start, app);
            }
            return true;
        }
        passed = passed.or(now);
    }
}

/// Gives the focus to the first stop of the layer of `owner`.
fn take(stack: &Shared, owner: EntityId, window: &mut Window, app: &mut App) {
    let (area, parts) = {
        let stack = stack.borrow();
        let Some(area) = stack.areas.get(&owner).cloned() else {
            return;
        };
        (area, stack.entries.get(&owner).cloned())
    };
    enter(Entry::First, &area, &parts.unwrap_or_default(), window, app);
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
        let layer = Layer {
            owner,
            parent: *parent,
            opened: 0,
            boundary: self.boundary,
            bounds,
            regions: self.regions.clone(),
            dismiss: self.dismiss.clone(),
            area: area.clone(),
            scope: self.scope,
            previous: None,
        };
        let change = stack.borrow_mut().show(layer, window.focused(app));
        match (change, self.scope) {
            (Change::Opens, Some(Scope { entry, .. })) => {
                let area = area.clone();
                let parts = stack.borrow().entries.get(&owner).cloned();
                window.defer(app, move |window, app| {
                    enter(entry, &area, &parts.unwrap_or_default(), window, app)
                });
            }
            (Change::Returns(previous), _) => {
                window.defer(app, move |window, app| window.focus(&previous, app));
            }
            _ => {}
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
                let answer = stack.borrow_mut().focused(window, app);
                match answer {
                    Some(Answer::Dismiss(dismiss)) => dismiss(&"focus.outside".into(), window, app),
                    Some(Answer::Back(owner)) => take(&stack, owner, window, app),
                    None => {}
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
