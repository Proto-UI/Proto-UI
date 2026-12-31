//! `def.view.boundary`: which open layer of a window Escape or a press outside closes.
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
    pub escape: bool,
    pub outside_press: bool,
}

/// Where a part that belongs to a layer is in a window.
pub type Region = Rc<dyn Fn(WindowId, &App) -> Option<Bounds<Pixels>>>;

/// The first of these parts.
pub fn region<P: Clone + PartialEq + 'static>(parts: Option<Entity<Parts<P>>>) -> Region {
    Rc::new(move |window, app| parts.as_ref()?.read(app).first_surface(window))
}

type Dismiss = Rc<dyn Fn(&String, &mut Window, &mut App)>;

struct Layer {
    owner: EntityId,
    parent: Option<EntityId>,
    /// Layers that opened later have a higher number.
    opened: u64,
    boundary: Boundary,
    bounds: Bounds<Pixels>,
    regions: Vec<Region>,
    dismiss: Dismiss,
}

struct Stack {
    layers: Vec<Layer>,
    /// The layers around the element that is being laid out.
    around: Vec<EntityId>,
    opened: u64,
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
            if window.window_handle() != shown_in || event.keystroke.key != "escape" {
                return;
            }
            let Some(stack) = own.upgrade() else { return };
            let dismiss = {
                let stack = stack.borrow();
                let top = stack.top().filter(|top| top.boundary.escape);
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
            _keys: keys,
        })
    });
    let stacks = &mut app.default_global::<Stacks>().0;
    stacks.retain(|_, stack| stack.strong_count() > 0);
    stacks.insert(shown_in.window_id(), Rc::downgrade(&stack));
    stack
}

impl Stack {
    /// The open layer that opened last, below no other open one.
    fn top(&self) -> Option<&Layer> {
        let last = |parent: Option<EntityId>| {
            let open = self.layers.iter().filter(|layer| layer.boundary.open);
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

    /// What a press at this place closes.
    fn pressed(&self, at: Point<Pixels>, window: WindowId, app: &App) -> Option<Dismiss> {
        let top = self.top().filter(|top| top.boundary.outside_press)?;
        let shown = self.layers.iter().filter(|layer| layer.boundary.shown);
        let mut inside = shown.filter(|layer| self.within(layer, top.owner));
        let hit = inside.any(|layer| {
            let mut regions = layer
                .regions
                .iter()
                .filter_map(|region| region(window, app));
            layer.bounds.contains(&at) || regions.any(|bounds| bounds.contains(&at))
        });
        (!hit).then(|| top.dismiss.clone())
    }

    fn show(&mut self, mut layer: Layer) {
        let known = self
            .layers
            .iter_mut()
            .find(|known| known.owner == layer.owner);
        layer.opened = match &known {
            Some(known) if known.boundary.open || !layer.boundary.open => known.opened,
            _ => {
                self.opened += 1;
                self.opened
            }
        };
        match known {
            Some(known) => *known = layer,
            None => self.layers.push(layer),
        }
    }
}

/// Puts `element`, the surface of the view `owner`, on the stack of its window.
pub fn dismissible<E: IntoElement>(
    element: E,
    owner: EntityId,
    boundary: Boundary,
    regions: Vec<Region>,
    dismiss: impl Fn(&String, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let element = element.into_element();
    Dismissible {
        id: element.id().expect("boundary id"),
        element: element.into_any_element(),
        owner,
        boundary,
        regions,
        dismiss: Rc::new(dismiss),
    }
}

struct Dismissible {
    id: ElementId,
    element: AnyElement,
    owner: EntityId,
    boundary: Boundary,
    regions: Vec<Region>,
    dismiss: Dismiss,
}

/// Lives exactly as long as a window keeps drawing the surface.
struct Entry {
    owner: EntityId,
    stack: Shared,
}
impl Drop for Entry {
    fn drop(&mut self) {
        let mut stack = self.stack.borrow_mut();
        stack.layers.retain(|layer| layer.owner != self.owner);
    }
}

impl Element for Dismissible {
    type RequestLayoutState = (Shared, Option<EntityId>);
    type PrepaintState = ();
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
    ) {
        // Lists and cached views are laid out only here.
        stack.borrow_mut().around.push(self.owner);
        self.element.prepaint(window, app);
        stack.borrow_mut().around.pop();
    }
    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        (stack, parent): &mut Self::RequestLayoutState,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        let owner = self.owner;
        window.with_element_state(id.expect("boundary id"), |entry: Option<Entry>, _| {
            let entry = entry.unwrap_or_else(|| Entry {
                owner,
                stack: stack.clone(),
            });
            ((), entry)
        });
        stack.borrow_mut().show(Layer {
            owner,
            parent: *parent,
            opened: 0,
            boundary: self.boundary,
            bounds,
            regions: std::mem::take(&mut self.regions),
            dismiss: self.dismiss.clone(),
        });
        let stack = stack.clone();
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
            // One of them answers for the whole stack.
            let answers = stack.borrow().layers.first().map(|layer| layer.owner) == Some(owner);
            if phase != DispatchPhase::Capture || !answers {
                return;
            }
            let shown_in = window.window_handle().window_id();
            let dismiss = stack.borrow().pressed(event.position, shown_in, app);
            if let Some(dismiss) = dismiss {
                dismiss(&"outside.press".into(), window, app);
            }
        });
        self.element.paint(window, app);
    }
}
