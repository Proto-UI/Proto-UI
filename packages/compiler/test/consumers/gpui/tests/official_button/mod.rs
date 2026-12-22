//! The official Button, from its unchanged source: presses, focus and the default of Space.

use generated_gpui_consumer::official::{
    button::{Button, ButtonProps, ButtonSignal, ContextScope},
    shadcn_button,
};
use gpui::{
    div, point, prelude::*, px, Entity, FocusHandle, KeyDownEvent,
    KeyUpEvent, Keystroke, Modifiers, MouseButton, PlatformInput, TestAppContext,
    VisualTestContext, Window,
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

/// A window with the button in a row that can be dragged, and another focus target below it.
struct App {
    button: Option<Entity<Button>>,
    other: FocusHandle,
}
impl Render for App {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .child(
                div()
                    .id("row")
                    .children(self.button.clone())
                    .on_drag((), |_, _, _, cx| cx.new(|_| gpui::Empty)),
            )
            .child(div().size(px(40.)).track_focus(&self.other))
    }
}

struct Harness {
    app: Entity<App>,
    button: Entity<Button>,
    other: FocusHandle,
    clicks: Rc<Cell<usize>>,
    ui: VisualTestContext,
}

impl Harness {
    fn new(cx: &mut TestAppContext) -> Self {
        let button = cx
            .update(|app| Button::mount(ButtonProps::new(), &ContextScope::new(|_, _| {}), app))
            .unwrap();
        button.update(cx, |view, cx| {
            view.set_content(|_, _| gpui::Text::new("caption".into(), "Save".into()).into_any_element(), cx);
            view.set_style_projection(
                |_, style| {
                    style.size.width = Some(px(40.).into());
                    style.size.height = Some(px(40.).into());
                },
                cx,
            );
        });
        let clicks = Rc::new(Cell::new(0));
        let count = clicks.clone();
        cx.update(|app| app.subscribe(&button, move |_, _: &ButtonSignal, _| count.set(count.get() + 1)).detach());
        let shown = button.clone();
        let window = cx.add_window(|_, cx| App { button: Some(shown), other: cx.focus_handle() });
        let app = window.root(cx).unwrap();
        let other = app.read_with(cx, |app, _| app.other.clone());
        let mut ui = VisualTestContext::from_window(window.into(), cx);
        // GPUI reports focus only in an active window.
        ui.update(|window, _| window.activate_window());
        ui.run_until_parked();
        Self { app, button, other, clicks, ui }
    }

    /// Types one key and tells whether the platform may still act on it.
    fn key(&mut self, key: &str) -> bool {
        let keystroke = Keystroke::parse(key).unwrap();
        let down = PlatformInput::KeyDown(KeyDownEvent {
            keystroke: keystroke.clone(),
            is_held: false,
            prefer_character_input: false,
        });
        let open = self.ui.update(|window, app| window.dispatch_event(down, app).propagate);
        let up = PlatformInput::KeyUp(KeyUpEvent { keystroke });
        self.ui.update(|window, app| window.dispatch_event(up, app));
        self.ui.run_until_parked();
        open
    }

    fn state(&self) -> (bool, bool, bool) {
        self.button.read_with(&self.ui, |view, _| {
            let state = view.projection();
            (state.focused(), state.focusVisible(), state.pressed())
        })
    }

    fn disable(&mut self, disabled: bool) {
        self.button.update(&mut self.ui, |view, cx| view.set_props(ButtonProps { disabled }, cx));
        self.ui.run_until_parked();
    }

    fn focus_self(&mut self) {
        let button = self.button.clone();
        self.ui.update(|window, app| button.update(app, |view, cx| view.actions(cx).focusSelf(window)));
        self.ui.run_until_parked();
    }
}

#[gpui::test]
fn it_presses_by_pointer_and_key_and_prevents_only_its_own_space(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    let (inside, outside) = (point(px(20.), px(20.)), point(px(200.), px(200.)));
    t.ui.simulate_click(inside, Modifiers::default());
    assert_eq!((t.clicks.get(), t.state()), (1, (true, false, false)));

    t.ui.simulate_mouse_down(inside, MouseButton::Left, Modifiers::default());
    assert!(t.state().2);
    t.ui.simulate_mouse_up(outside, MouseButton::Left, Modifiers::default());
    assert_eq!((t.clicks.get(), t.state().2), (1, false), "a release outside cancels the press");
    t.ui.simulate_mouse_down(inside, MouseButton::Left, Modifiers::default());
    assert!(t.state().2);
    for x in [30., 35.] {
        t.ui.simulate_mouse_move(point(px(x), px(20.)), MouseButton::Left, Modifiers::default());
    }
    assert!(!t.state().2, "a drag takes the pointer");
    t.ui.simulate_mouse_up(outside, MouseButton::Left, Modifiers::default());
    assert_eq!(t.clicks.get(), 1);

    assert!(t.key("enter"), "Enter keeps its default");
    assert_eq!(t.clicks.get(), 2);
    assert!(!t.key("space"), "a focused button takes Space from the platform");
    assert_eq!(t.clicks.get(), 3);

    let other = t.other.clone();
    t.ui.update(|window, app| window.focus(&other, app));
    t.ui.run_until_parked();
    assert!(!t.state().0);
    assert!(t.key("space"), "Space elsewhere keeps its default");
    assert_eq!(t.clicks.get(), 3);

    // Keyboard input came last, so this focus is visible.
    t.focus_self();
    assert_eq!((t.state().0, t.state().1), (true, true));
}

#[gpui::test]
fn it_leaves_the_tab_order_while_disabled_and_the_keyboard_once_unmounted(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    t.ui.update(|window, app| window.focus_next(app));
    t.ui.run_until_parked();
    assert!(t.state().0, "the button is a tab stop");

    t.disable(true);
    assert!(!t.state().0, "a disabled button gives up focus");
    t.focus_self();
    t.ui.update(|window, app| {
        window.focus_next(app);
        assert!(window.focused(app).is_none(), "a disabled button is no tab stop");
    });
    t.ui.simulate_click(point(px(20.), px(20.)), Modifiers::default());
    assert!(t.key("space") && t.key("enter"));
    assert_eq!((t.clicks.get(), t.state()), (0, (false, false, false)));

    t.disable(false);
    t.focus_self();
    assert!(t.state().0);
    let app = t.app.clone();
    app.update(&mut t.ui, |app, cx| {
        app.button = None;
        cx.notify();
    });
    t.ui.run_until_parked();
    // The owner still holds the view, and its focus handle still has the focus.
    assert!(t.key("space"), "an unmounted button listens to no key");
    assert_eq!(t.clicks.get(), 0);
}

#[gpui::test]
fn it_styles_for_reduced_motion_before_it_paints(cx: &mut TestAppContext) {
    let tokens = Rc::new(RefCell::new(Vec::new()));
    let resolved = tokens.clone();
    let scope = shadcn_button::ContextScope::new(move |token, _| resolved.borrow_mut().push(token.to_owned()));
    let mount = |app: &mut gpui::App| shadcn_button::Button::mount(Default::default(), &scope, app);
    // Every render resolves the whole token list once.
    let renders = || {
        let tokens = std::mem::take(&mut *tokens.borrow_mut());
        let still = tokens.iter().filter(|token| *token == "transition-none").count();
        (tokens.iter().filter(|token| *token == "inline-flex").count(), still)
    };
    cx.update(|app| app.set_reduce_motion(true));
    let button = cx.update(mount).unwrap();
    cx.add_window(|_, _| Shown(button));
    cx.run_until_parked();
    let (all, still) = renders();
    assert!(all > 0 && still == all, "{still} of {all} renders were still");

    cx.update(|app| app.set_reduce_motion(false));
    cx.run_until_parked();
    let (all, still) = renders();
    assert!(all > 0 && still == 0, "{still} of {all} renders were still");
}

struct Shown(Entity<shadcn_button::Button>);
impl Render for Shown {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().child(self.0.clone())
    }
}
