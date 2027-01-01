//! Asks a component for its context menu: a right press, a long press, the menu key or Shift+F10.
use gpui::*;
use std::{cell::Cell, rc::Rc};

/// What asked for the menu, and the point of the window where it belongs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ContextMenuIntent {
    pub origin: &'static str,
    pub x: f64,
    pub y: f64,
}

impl ContextMenuIntent {
    fn at(origin: &'static str, point: Point<Pixels>) -> Option<Self> {
        let (x, y) = (f64::from(point.x.as_f32()), f64::from(point.y.as_f32()));
        (x.is_finite() && y.is_finite()).then_some(Self { origin, x, y })
    }
}

/// The menu key, which the Web names after its event, and Shift+F10.
fn asks(event: &KeyDownEvent) -> bool {
    let key = event.keystroke.key.as_str();
    let named = matches!(key, "menu" | "contextmenu");
    !event.is_held && (named || (key == "f10" && event.keystroke.modifiers.shift))
}

/// The input of one drawn view. A request that the component takes ends there, so that a region
/// around it opens no second menu.
pub struct ContextMenuInput<T: 'static> {
    disabled: bool,
    owner: WeakEntity<T>,
    on_intent: fn(&mut T, &mut Context<T>, ContextMenuIntent) -> bool,
    bounds: Rc<Cell<Option<Bounds<Pixels>>>>,
}

impl<T: 'static> Clone for ContextMenuInput<T> {
    fn clone(&self) -> Self {
        Self {
            disabled: self.disabled,
            owner: self.owner.clone(),
            on_intent: self.on_intent,
            bounds: self.bounds.clone(),
        }
    }
}

impl<T: 'static> ContextMenuInput<T> {
    pub fn new(
        disabled: bool,
        owner: WeakEntity<T>,
        on_intent: fn(&mut T, &mut Context<T>, ContextMenuIntent) -> bool,
    ) -> Self {
        Self {
            disabled,
            owner,
            on_intent,
            bounds: Rc::default(),
        }
    }

    fn ask(&self, intent: Option<ContextMenuIntent>, app: &mut App) -> bool {
        let Some(intent) = intent.filter(|_| !self.disabled) else {
            return false;
        };
        self.owner
            .update(app, |owner, cx| (self.on_intent)(owner, cx, intent))
            .unwrap_or(false)
    }

    /// Hears the keys of the root. The menu belongs to the lower left corner of the part then.
    pub fn keys(&self) -> impl Fn(&KeyDownEvent, &mut Window, &mut App) + 'static {
        let input = self.clone();
        move |event, window, app| {
            let Some(bounds) = input.bounds.get().filter(|_| asks(event)) else {
                return;
            };
            if input.ask(ContextMenuIntent::at("keyboard", bounds.bottom_left()), app) {
                window.prevent_default();
                app.stop_propagation();
            }
        }
    }

    /// Hears the pointer in `element`.
    pub fn place<E: IntoElement>(self, element: E) -> ContextMenuElement<T, E::Element> {
        ContextMenuElement {
            element: element.into_element(),
            input: self,
        }
    }
}

pub struct ContextMenuElement<T: 'static, E> {
    element: E,
    input: ContextMenuInput<T>,
}

impl<T: 'static, E: Element> Element for ContextMenuElement<T, E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = (E::PrepaintState, Hitbox);

    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        self.element.source_location()
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        self.element.request_layout(id, inspector, window, app)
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
        self.input.bounds.set(Some(bounds));
        let hitbox = window.insert_hitbox(bounds, HitboxBehavior::Normal);
        let element = self
            .element
            .prepaint(id, inspector, bounds, layout, window, app);
        (element, hitbox)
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
        if !self.input.disabled {
            // GPUI offers a press to the listeners in the reverse of their order. These come before
            // those of the element, so that a menu inside gets the press first, and the element
            // still takes the focus.
            let (input, hitbox) = (self.input.clone(), prepaint.1.clone());
            window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
                if phase == DispatchPhase::Bubble
                    && event.button == MouseButton::Right
                    && hitbox.is_hovered(window)
                    && input.ask(ContextMenuIntent::at("pointer", event.position), app)
                {
                    app.stop_propagation();
                }
            });
            // GPUI times the press and cancels it once the finger moves. A press that is claimed
            // brings neither a click nor a scroll.
            let (input, hitbox) = (self.input.clone(), prepaint.1.clone());
            window.on_mouse_event(move |event: &LongPressEvent, phase, window, app| {
                if phase == DispatchPhase::Bubble
                    && event.phase == TouchPhase::Started
                    && !window.default_prevented()
                    && hitbox.is_hovered_at(event.start_position, window)
                    && input.ask(
                        ContextMenuIntent::at("long-press", event.start_position),
                        app,
                    )
                {
                    window.prevent_default();
                    app.stop_propagation();
                }
            });
        }
        self.element
            .paint(id, inspector, bounds, layout, &mut prepaint.0, window, app);
    }
}
