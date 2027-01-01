//! Pointer membership uses hit testing rather than GPUI's hover-intent state,
//! which intentionally ends while a mouse button is held down.
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::Rc,
};

pub struct PointerBoundaryEvent {
    pub entered: bool,
    pub buttons: &'static str,
}
pub struct GlobalPointerEvent {
    pub kind: &'static str,
    pub buttons: &'static str,
}
/// A key press anywhere in the window, before GPUI's key bindings and listeners.
pub struct GlobalKeyEvent {
    pub keystroke: Keystroke,
    prevented: Cell<bool>,
    /// A Space with a modifier at the focused root, whose press ignores it.
    unused: bool,
}
impl GlobalKeyEvent {
    pub fn prevent_default(&self) {
        self.prevented.set(true);
    }
    /// For a root that takes presses and a listener that asks for no modifier. A key that such a
    /// root would take for nothing keeps its default.
    pub fn prevent_used_default(&self) {
        if !self.unused {
            self.prevent_default();
        }
    }
}
/// Makes GPUI forget a press on an element that it has not completed. GPUI offers no other way, and
/// otherwise clicks at the next release over the element, however late. This has to run before the
/// element paints. A scroll offset that the element keeps itself goes too.
fn forget_press(id: &GlobalElementId, window: &mut Window) {
    window.with_element_state(id, |_: Option<InteractiveElementState>, _| {
        ((), InteractiveElementState::default())
    });
}

/// Forgets a press when its element becomes disabled. GPUI records none until it is enabled.
pub(crate) fn disabled_press<E: Element>(element: E, disabled: bool) -> impl Element {
    struct Disabled;
    let prepare = move |id: Option<&GlobalElementId>, window: &mut Window| {
        // GPUI drops this mark as soon as a frame does not ask for it.
        let Some(id) = id.filter(|_| disabled) else { return };
        if window.with_element_state(id, |mark, _| (mark.is_none(), mark.unwrap_or(Disabled))) {
            forget_press(id, window);
        }
    };
    let install = None::<fn(Option<&GlobalElementId>, Option<Hitbox>, &mut Window, &mut App)>;
    Boundary { element, hit: false, prepare, install }
}

type Listener<T> = Rc<dyn Fn(&T, &mut Window, &mut App)>;

pub fn pointer_boundary<E: IntoElement>(
    element: E,
    listener: impl Fn(&PointerBoundaryEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let listener: Listener<PointerBoundaryEvent> = Rc::new(listener);
    boundary(element, true, move |id, hitbox, window, app| {
        let inside = window.with_element_state(
            id.expect("pointer boundary id"),
            |state: Option<Rc<Cell<bool>>>, _| {
                let state = state.unwrap_or_default();
                (state.clone(), state)
            },
        );
        let hitbox = hitbox.expect("pointer membership");
        let (at, member, notify) = (hitbox.clone(), inside.clone(), listener.clone());
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble {
                // As in a browser, a drag takes the pointer until it ends.
                let entered = !app.has_active_drag() && at.is_hovered_at(event.position, window);
                let buttons = move_buttons(event);
                update(&member, entered, buttons, &notify, window, app);
            }
        });
        let (member, notify) = (inside.clone(), listener.clone());
        window.on_mouse_event(move |_: &MouseExitEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble {
                update(&member, false, "unknown", &notify, window, app);
            }
        });
        window.defer(app, move |window, app| {
            let over = hitbox.is_hovered_at(window.mouse_position(), window);
            let entered = over && !app.has_active_drag();
            update(&inside, entered, "unknown", &listener, window, app);
        });
    })
}

/// A window listener is installed only while this native element is painted.
/// Capture-phase delivery observes input outside the element and precedes local actions.
/// A press anywhere in the window is cancelled when a drag takes its pointer. Only an element with
/// an id hears of that.
pub fn global_pointer_input<E: IntoElement>(
    element: E,
    listener: impl Fn(&GlobalPointerEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let send: Rc<dyn Fn(_, _, DispatchPhase, &mut Window, &mut App)> =
        Rc::new(move |kind, buttons, phase, window, app| {
            if phase == DispatchPhase::Capture {
                listener(&GlobalPointerEvent { kind, buttons }, window, app);
            }
        });
    boundary(element, false, move |id, _, window, _| {
        if let Some(id) = id {
            #[derive(Clone, Default)]
            struct Pressed(Rc<Cell<bool>>);
            let Pressed(pressed) = window.with_element_state(id, |state: Option<Pressed>, _| {
                let state = state.unwrap_or_default();
                (state.clone(), state)
            });
            let began = pressed.clone();
            window.on_mouse_event(move |_: &MouseDownEvent, _, _, _| began.set(true));
            let (dragged, cancel) = (pressed.clone(), send.clone());
            window.on_mouse_event(move |_: &MouseMoveEvent, phase, window, app| {
                if app.has_active_drag() && dragged.replace(false) {
                    cancel("pointer.cancel", "unknown", phase, window, app);
                }
            });
            window.on_mouse_event(move |_: &MouseUpEvent, _, _, _| pressed.set(false));
        }
        let down = send.clone();
        window.on_mouse_event(move |_: &MouseDownEvent, phase, window, app| {
            down("pointer.down", "active", phase, window, app);
        });
        let up = send.clone();
        window.on_mouse_event(move |_: &MouseUpEvent, phase, window, app| {
            up("pointer.up", "unknown", phase, window, app);
        });
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, app| {
            send("pointer.move", move_buttons(event), phase, window, app);
        });
    })
}

/// How a primary press that began on the element ends without a click.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Interruption {
    /// It was released elsewhere, which is where GPUI drops its own pending click.
    ReleasedOutside,
    /// It became a drag, which takes the pointer away from the element.
    Dragged,
    /// The window stopped being active.
    Deactivated,
}

pub fn press_interruption<E: IntoElement>(
    element: E,
    listener: impl Fn(&Interruption, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    #[derive(Default)]
    struct Press {
        pressed: Cell<bool>,
        active: Cell<bool>,
    }
    let state = |id: Option<&GlobalElementId>, window: &mut Window| {
        window.with_element_state(id.expect("press boundary id"), |state: Option<Rc<Press>>, _| {
            let state = state.unwrap_or_default();
            (state.clone(), state)
        })
    };
    // GPUI draws a window again when it stops being active.
    let deactivated = |press: &Press, window: &Window| {
        press.active.get() && !window.is_window_active() && press.pressed.get()
    };
    let prepare = move |id: Option<&GlobalElementId>, window: &mut Window| {
        if deactivated(&state(id, window), window) {
            forget_press(id.expect("press boundary id"), window);
        }
    };
    let install = move |id: Option<&GlobalElementId>,
                        hitbox: Option<Hitbox>,
                        window: &mut Window,
                        app: &mut App| {
        let press = state(id, window);
        let hitbox = hitbox.expect("press membership");
        let listener = Rc::new(listener);
        if deactivated(&press, window) {
            press.pressed.set(false);
            let notify = listener.clone();
            window.defer(app, move |window, app| notify(&Interruption::Deactivated, window, app));
        }
        press.active.set(window.is_window_active());
        let (at, began) = (hitbox.clone(), press.clone());
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, _| {
            if phase == DispatchPhase::Bubble && event.button == MouseButton::Left {
                began.pressed.set(at.is_hovered(window));
            }
        });
        let (dragged, notify) = (press.clone(), listener.clone());
        window.on_mouse_event(move |_: &MouseMoveEvent, phase, window, app| {
            let taken = phase == DispatchPhase::Capture && app.has_active_drag();
            if taken && dragged.pressed.replace(false) {
                notify(&Interruption::Dragged, window, app);
            }
        });
        window.on_mouse_event(move |event: &MouseUpEvent, phase, window, app| {
            let ends = phase == DispatchPhase::Capture && event.button == MouseButton::Left;
            if ends && press.pressed.replace(false) && !hitbox.is_hovered(window) {
                listener(&Interruption::ReleasedOutside, window, app);
            }
        });
    };
    Boundary { element: element.into_element(), hit: true, prepare, install: Some(install) }
}

/// Lives exactly as long as a window keeps showing the element.
struct Keys {
    listener: Rc<RefCell<Listener<GlobalKeyEvent>>>,
    prevented: Rc<Cell<bool>>,
    _interceptor: Subscription,
}

/// Delivers every key press in the element's window while the element is shown.
///
/// A prevented key that goes to `focus` still reaches the element's own listeners and GPUI's
/// focused click, and stops above them. Any other prevented key stops before the key bindings and
/// reaches no listener. Either way the platform does not turn it into text or scrolling.
pub fn global_keys<E: IntoElement>(
    element: E,
    focus: Option<FocusHandle>,
    listener: impl Fn(&GlobalKeyEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let element = element.into_element();
    GlobalKeys {
        id: element.id().expect("global key id"),
        element: element.into_any_element(),
        install: Some((focus, Rc::new(listener))),
    }
}

/// An element around the listening one, so that its key listener runs after all of theirs.
struct GlobalKeys {
    id: ElementId,
    element: AnyElement,
    install: Option<(Option<FocusHandle>, Listener<GlobalKeyEvent>)>,
}

impl Element for GlobalKeys {
    type RequestLayoutState = ();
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
    ) -> (LayoutId, ()) {
        (self.element.request_layout(window, app), ())
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.prepaint(window, app);
    }
    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        if let Some((focus, listener)) = self.install.take() {
            let prevented = window.with_element_state(
                id.expect("global key id"),
                |keys: Option<Keys>, window| {
                    let keys = match keys {
                        Some(keys) => {
                            *keys.listener.borrow_mut() = listener;
                            keys
                        }
                        None => intercept(focus, listener, window.window_handle(), app),
                    };
                    (keys.prevented.clone(), keys)
                },
            );
            window.on_key_event(move |_: &KeyDownEvent, phase, _, app| {
                if phase == DispatchPhase::Bubble && prevented.take() {
                    app.stop_propagation();
                }
            });
        }
        self.element.paint(window, app);
    }
}

fn intercept(
    focus: Option<FocusHandle>,
    listener: Listener<GlobalKeyEvent>,
    shown_in: AnyWindowHandle,
    app: &mut App,
) -> Keys {
    let listener = Rc::new(RefCell::new(listener));
    let prevented = Rc::new(Cell::new(false));
    let (current, own) = (listener.clone(), prevented.clone());
    let interceptor = app.intercept_keystrokes(move |event, window, app| {
        // GPUI intercepts for the whole application.
        if window.window_handle() != shown_in {
            return;
        }
        let deliver = current.borrow().clone();
        let stroke = &event.keystroke;
        let event = GlobalKeyEvent {
            keystroke: stroke.clone(),
            prevented: Cell::new(false),
            unused: stroke.key == "space"
                && stroke.modifiers.modified()
                && focus.as_ref().is_some_and(|focus| focus.is_focused(window)),
        };
        // The key goes to what had focus before a listener could move it.
        let focused = focus.as_ref().is_some_and(|focus| focus.contains_focused(window, app));
        deliver(&event, window, app);
        let prevented = event.prevented.get();
        own.set(prevented && focused);
        if prevented && !focused {
            app.stop_propagation();
        }
    });
    Keys { listener, prevented, _interceptor: interceptor }
}

fn move_buttons(event: &MouseMoveEvent) -> &'static str {
    if event.pressed_button.is_some() {
        "active"
    } else {
        "none"
    }
}

fn update(
    inside: &Cell<bool>,
    entered: bool,
    buttons: &'static str,
    listener: &Listener<PointerBoundaryEvent>,
    window: &mut Window,
    app: &mut App,
) {
    if inside.replace(entered) != entered {
        listener(&PointerBoundaryEvent { entered, buttons }, window, app);
    }
}

/// Installs window listeners each time `element` has painted itself.
fn boundary<E, F>(element: E, hit: bool, install: F) -> impl IntoElement
where
    E: IntoElement,
    F: FnOnce(Option<&GlobalElementId>, Option<Hitbox>, &mut Window, &mut App) + 'static,
{
    let prepare = |_: Option<&GlobalElementId>, _: &mut Window| {};
    Boundary { element: element.into_element(), hit, prepare, install: Some(install) }
}
struct Boundary<E, P, F> {
    element: E,
    hit: bool,
    /// Runs before the element paints.
    prepare: P,
    install: Option<F>,
}
impl<E, P, F> Element for Boundary<E, P, F>
where
    E: Element,
    P: Fn(Option<&GlobalElementId>, &mut Window) + 'static,
    F: FnOnce(Option<&GlobalElementId>, Option<Hitbox>, &mut Window, &mut App) + 'static,
{
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = (E::PrepaintState, Option<Hitbox>);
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
    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(&mut prepaint.0, builder);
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
        let hitbox = self
            .hit
            .then(|| window.insert_hitbox(bounds, HitboxBehavior::Normal));
        (
            self.element
                .prepaint(id, inspector, bounds, layout, window, app),
            hitbox,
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
        (self.prepare)(id, window);
        self.element
            .paint(id, inspector, bounds, layout, &mut state.0, window, app);
        if let Some(install) = self.install.take() {
            install(id, state.1.take(), window, app);
        }
    }
}
