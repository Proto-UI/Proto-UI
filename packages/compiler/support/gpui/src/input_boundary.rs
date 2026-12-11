//! Pointer membership uses hit testing rather than GPUI's hover-intent state,
//! which intentionally ends while a mouse button is held down.
use gpui::{accesskit as ak, *};
use std::{cell::Cell, panic::Location, rc::Rc};

pub struct PointerBoundaryEvent {
    pub entered: bool,
    pub buttons: &'static str,
}
type Listener = Rc<dyn Fn(&PointerBoundaryEvent, &mut Window, &mut App)>;

pub fn pointer_boundary<E: IntoElement>(
    element: E,
    listener: impl Fn(&PointerBoundaryEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    Boundary {
        element: element.into_element(),
        listener: Rc::new(listener),
    }
}

struct Boundary<E> {
    element: E,
    listener: Listener,
}
#[cfg(not(feature = "gpui-blanket-into-element"))]
impl<E: Element> IntoElement for Boundary<E> {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

fn update(
    inside: &Cell<bool>,
    entered: bool,
    buttons: &'static str,
    listener: &Listener,
    window: &mut Window,
    app: &mut App,
) {
    if inside.replace(entered) != entered {
        listener(&PointerBoundaryEvent { entered, buttons }, window, app);
    }
}

impl<E: Element> Element for Boundary<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = (E::PrepaintState, Hitbox, Rc<Cell<bool>>);
    fn id(&self) -> Option<ElementId> {
        self.element.id()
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
        let inside = window.with_element_state(
            id.expect("pointer boundary id"),
            |state: Option<Rc<Cell<bool>>>, _| {
                let state = state.unwrap_or_default();
                (state.clone(), state)
            },
        );
        let hitbox = window.insert_hitbox(bounds, HitboxBehavior::Normal);
        (
            self.element
                .prepaint(id, inspector, bounds, layout, window, app),
            hitbox,
            inside,
        )
    }
    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        state: &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element
            .paint(id, inspector, bounds, layout, &mut state.0, window, app);
        let (hitbox, inside, listener) = (state.1.clone(), state.2.clone(), self.listener.clone());
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble {
                update(
                    &inside,
                    hitbox.is_hovered_at(event.position, window),
                    if event.pressed_button.is_some() {
                        "active"
                    } else {
                        "none"
                    },
                    &listener,
                    window,
                    app,
                );
            }
        });
        let (inside, listener) = (state.2.clone(), self.listener.clone());
        window.on_mouse_event(move |_: &MouseExitEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble {
                update(&inside, false, "unknown", &listener, window, app);
            }
        });
        let (hitbox, inside, listener) = (state.1.clone(), state.2.clone(), self.listener.clone());
        window.defer(app, move |window, app| {
            update(
                &inside,
                hitbox.is_hovered_at(window.mouse_position(), window),
                "unknown",
                &listener,
                window,
                app,
            );
        });
    }
}
