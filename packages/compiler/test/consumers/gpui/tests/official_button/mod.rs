//! The official Button, from its unchanged source: presses, focus and the default of Space.

use generated_gpui_consumer::official::{
    button::{Button, ButtonProps, ButtonSignal, ContextScope},
    brutalist_button, shadcn_button,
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
    /// Whether the last frame showed the focus, and showed it as visible.
    drawn: Rc<Cell<(bool, bool)>>,
    ui: VisualTestContext,
}

impl Harness {
    fn new(cx: &mut TestAppContext) -> Self {
        let button = cx
            .update(|app| Button::mount(ButtonProps::new(), &ContextScope::new(|_, _| {}), app))
            .unwrap();
        let drawn = Rc::new(Cell::new((false, false)));
        let seen = drawn.clone();
        button.update(cx, |view, cx| {
            view.set_content(|_, _| gpui::Text::new("caption".into(), "Save".into()).into_any_element(), cx);
            view.set_style_projection(
                move |state, style| {
                    seen.set((state.focused(), state.focusVisible()));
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
        Self { app, button, other, clicks, drawn, ui }
    }

    /// Types one key and tells whether the platform may still act on it.
    fn key(&mut self, key: &'static str) -> bool {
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
fn it_forgets_a_press_that_a_drag_or_its_window_or_disabling_took(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    let none = Modifiers::default();
    let (inside, outside) = (point(px(20.), px(20.)), point(px(200.), px(200.)));
    let hovered = |t: &Harness| t.button.read_with(&t.ui, |view, _| view.projection().hovered());

    t.ui.simulate_mouse_down(inside, MouseButton::Left, none);
    for x in [30., 35.] {
        t.ui.simulate_mouse_move(point(px(x), px(20.)), MouseButton::Left, none);
    }
    assert!(!hovered(&t), "a drag takes the pointer");
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    t.ui.simulate_mouse_move(point(px(22.), px(20.)), None, none);
    assert!(hovered(&t), "the pointer is back after the drag");

    t.ui.simulate_mouse_down(inside, MouseButton::Left, none);
    t.ui.deactivate_window();
    assert!(!t.state().2, "an inactive window cancels the press");
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    t.ui.update(|window, _| window.activate_window());
    t.ui.run_until_parked();

    t.ui.simulate_mouse_down(inside, MouseButton::Left, none);
    t.disable(true);
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    t.disable(false);
    t.ui.simulate_mouse_down(outside, MouseButton::Left, none);
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    assert_eq!(t.clicks.get(), 0);

    // The release never reaches the inactive window, so the next press is one elsewhere.
    t.ui.simulate_mouse_down(inside, MouseButton::Left, none);
    t.ui.deactivate_window();
    t.ui.update(|window, _| window.activate_window());
    t.ui.run_until_parked();
    t.ui.simulate_mouse_down(outside, MouseButton::Left, none);
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    t.disable(true);
    t.ui.simulate_mouse_down(inside, MouseButton::Left, none);
    t.disable(false);
    t.ui.simulate_mouse_up(inside, MouseButton::Left, none);
    assert_eq!(t.clicks.get(), 0, "a press begins and ends on an enabled button");

    t.ui.simulate_click(inside, none);
    assert_eq!(t.clicks.get(), 1, "the next press is whole");
}

#[gpui::test]
fn it_shows_focus_after_a_key_and_loses_it_with_its_window(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    t.ui.simulate_click(point(px(20.), px(20.)), Modifiers::default());
    assert_eq!((t.state().0, t.state().1), (true, false));
    // GPUI's focused click ignores Space with a modifier, so the button does not take it.
    assert!(t.key("shift-space"));
    assert_eq!((t.clicks.get(), t.state().1), (1, true), "a key makes the focus visible");

    t.ui.update(|window, _| window.remove_window());
    cx.run_until_parked();
    let shown = t.button.clone();
    let window = cx.add_window(|_, cx| App { button: Some(shown), other: cx.focus_handle() });
    let other = window.root(cx).unwrap().read_with(cx, |app, _| app.other.clone());
    t.ui = VisualTestContext::from_window(window.into(), cx);
    t.ui.update(|window, app| {
        window.activate_window();
        window.focus(&other, app);
    });
    t.ui.run_until_parked();
    assert!(!t.state().0, "the closed window had the focus");
    assert!(t.key("space"), "Space goes to what has the focus");
}

#[gpui::test]
fn it_draws_each_focus_change(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    t.ui.simulate_click(point(px(20.), px(20.)), Modifiers::default());
    assert_eq!(t.drawn.get(), (true, false));
    t.key("a");
    assert_eq!(t.drawn.get(), (true, true));
    let other = t.other.clone();
    t.ui.update(|window, app| window.focus(&other, app));
    t.ui.run_until_parked();
    assert_eq!(t.drawn.get(), (false, false));
    t.focus_self();
    assert_eq!(t.drawn.get(), (true, true));
    t.ui.deactivate_window();
    assert_eq!(t.drawn.get(), (false, false));
}

#[gpui::test]
fn it_reports_no_focus_while_it_is_hidden(cx: &mut TestAppContext) {
    let mut t = Harness::new(cx);
    t.ui.simulate_click(point(px(20.), px(20.)), Modifiers::default());
    let app = t.app.clone();
    let show = |t: &mut Harness, button| {
        app.update(&mut t.ui, |app, cx| {
            app.button = button;
            cx.notify();
        });
        t.ui.run_until_parked();
    };
    show(&mut t, None);
    t.key("a");
    let other = t.other.clone();
    t.ui.update(|window, app| window.focus(&other, app));
    let button = t.button.clone();
    show(&mut t, Some(button));
    assert_eq!((t.state().0, t.state().1), (false, false));
    assert!(t.key("space"), "Space goes to what has the focus");
}

#[gpui::test]
fn it_takes_its_name_from_bare_text_in_the_slot(cx: &mut TestAppContext) {
    use gpui::{accesskit::Role, IntoElement as _};
    let reported = |content: gpui::AnyElement| {
        let mut content = proto_ui_gpui_support::slot_text(content);
        content.downcast_mut::<gpui::Text>().map(|text| gpui::Element::a11y_role(text))
    };
    cx.update(|_| {
        assert_eq!(reported("Save".into_any_element()), Some(Some(Role::Label)));
        assert_eq!(reported(String::from("Save").into_any_element()), Some(Some(Role::Label)));
        assert!(reported(div().into_any_element()).is_none());
    });
    let mut t = Harness::new(cx);
    t.button.update(&mut t.ui, |view, cx| view.set_content(|_, _| "Save".into_any_element(), cx));
    t.ui.run_until_parked();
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

#[gpui::test]
fn it_moves_to_its_pressed_style_unless_motion_is_reduced(cx: &mut TestAppContext) {
    for reduced in [false, true] {
        cx.update(|app| app.set_reduce_motion(reduced));
        // This resolver knows only the press travel, which GPUI draws as an inset.
        let scope = brutalist_button::ContextScope::new(|token, style| {
            if token == "translate-x-1" {
                style.inset.left = Some(px(4.).into());
            }
        });
        let button = cx
            .update(|app| brutalist_button::Button::mount(Default::default(), &scope, app))
            .unwrap();
        let drawn = Rc::new(RefCell::new(None));
        let seen = drawn.clone();
        button.update(cx, |view, cx| {
            view.set_style_projection(
                move |_, style| {
                    seen.replace(style.inset.left);
                    style.size.width = Some(px(40.).into());
                    style.size.height = Some(px(40.).into());
                },
                cx,
            );
        });
        let shown = button.clone();
        let window = cx.add_window(|_, _| ShownRaised(shown));
        let mut ui = VisualTestContext::from_window(window.into(), cx);
        ui.run_until_parked();
        assert_eq!(*drawn.borrow(), None);

        ui.simulate_mouse_down(point(px(120.), px(20.)), MouseButton::Left, Modifiers::default());
        ui.run_until_parked();
        let end = Some(px(4.).into());
        assert_eq!(*drawn.borrow() == end, reduced, "the first frame of the press");
        std::thread::sleep(std::time::Duration::from_millis(110));
        button.update(&mut ui, |_, cx| cx.notify());
        ui.run_until_parked();
        assert_eq!(*drawn.borrow(), end);
    }
}

struct ShownRaised(Entity<brutalist_button::Button>);
impl Render for ShownRaised {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // The pointer of a test starts at the origin; the button rests away from it.
        div().pl(px(100.)).child(self.0.clone())
    }
}
