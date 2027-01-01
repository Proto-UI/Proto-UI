//! `def.view.contextMenuInput`: a region hears each request for its menu, and says whether it took it.
use generated_gpui_consumer::separate_modules::MenuRegion::{
    ContextScope, MenuRegion, MenuRegionProps,
};
use gpui::{
    AnyView, Context, Entity, FocusHandle, InputEvent, KeyDownEvent, Keystroke, Modifiers,
    MouseButton, TestAppContext, TouchEvent, TouchId, TouchPhase, VisualTestContext, Window, div,
    point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc, time::Duration};

/// The outer region at (20, 30), 100 wide and 80 high. The inner one has its lower 40.
struct Page {
    region: AnyView,
}

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let place = div().absolute().left(px(20.)).top(px(30.)).w(px(100.));
        div().size_full().child(place.child(self.region.clone()))
    }
}

struct Shown {
    outer: Entity<MenuRegion>,
    inner: Entity<MenuRegion>,
    focus: FocusHandle,
    clicks: Rc<Cell<usize>>,
    ui: VisualTestContext,
}

fn shown(cx: &mut TestAppContext) -> Shown {
    let scope = ContextScope::default();
    let mount = || {
        cx.update(|app| MenuRegion::mount(MenuRegionProps::new(), &scope, app))
            .ok()
            .unwrap()
    };
    let (outer, inner) = (mount(), mount());
    let focus = cx.update(|app| app.focus_handle());
    let clicks = Rc::new(Cell::new(0));
    let (at, clicked) = (focus.clone(), clicks.clone());
    inner.update(cx, |inner, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let clicked = clicked.clone();
            div()
                .id("inside")
                .h(px(40.))
                .track_focus(&at)
                .on_click(move |_, _, _| clicked.set(clicked.get() + 1))
                .into_any_element()
        };
        inner.set_content(draw, cx)
    });
    let within = inner.clone();
    outer.update(cx, |outer, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let above = div().h(px(40.));
            div().child(above).child(within.clone()).into_any_element()
        };
        outer.set_content(draw, cx)
    });
    let region = outer.clone().into();
    let window = cx.add_window(|_, _| Page { region });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    Shown {
        outer,
        inner,
        focus,
        clicks,
        ui,
    }
}

impl Shown {
    /// How often the region was asked, and how the last time.
    fn asked(&self, region: &Entity<MenuRegion>) -> (f64, String, f64, f64) {
        region.read_with(&self.ui, |region, _| {
            let now = region.projection();
            (now.asked(), now.origin().to_string(), now.x(), now.y())
        })
    }

    fn press(&mut self, button: MouseButton, x: f32, y: f32) {
        let at = point(px(x), px(y));
        self.ui.simulate_mouse_move(at, None, Modifiers::default());
        self.ui
            .simulate_mouse_down(at, button, Modifiers::default());
        self.ui.simulate_mouse_up(at, button, Modifiers::default());
    }

    fn key(&mut self, key: &'static str, is_held: bool) {
        let keystroke = Keystroke::parse(key).unwrap();
        self.ui.simulate_event(KeyDownEvent {
            keystroke,
            is_held,
            prefer_character_input: false,
        });
    }

    fn touch(&mut self, id: u64, phase: TouchPhase, x: f32, y: f32) {
        let event = TouchEvent {
            id: TouchId(id),
            phase,
            position: point(px(x), px(y)),
            predicted_position: None,
            force: None,
        };
        self.ui
            .update(|window, app| window.dispatch_event(event.to_platform_input(), app));
        self.ui.run_until_parked();
    }

    fn set(&mut self, region: &Entity<MenuRegion>, disabled: bool, takes: bool) {
        region.update(&mut self.ui, |region, cx| {
            region.set_props(MenuRegionProps { disabled, takes }, cx)
        });
        self.ui.run_until_parked();
    }
}

fn is(count: f64, origin: &str, x: f64, y: f64) -> (f64, String, f64, f64) {
    (count, origin.into(), x, y)
}

#[gpui::test]
fn a_right_press_and_the_menu_keys_ask_once_at_their_point(cx: &mut TestAppContext) {
    let mut page = shown(cx);
    let (outer, inner) = (page.outer.clone(), page.inner.clone());
    page.press(MouseButton::Right, 50., 45.);
    assert_eq!(page.asked(&outer), is(1., "pointer", 50., 45.));
    page.press(MouseButton::Left, 50., 45.);
    page.press(MouseButton::Right, 5., 45.);
    assert_eq!(page.asked(&outer).0, 1.);
    assert_eq!(page.asked(&inner).0, 0.);

    // Without the focus the keys are not for the region.
    page.key("menu", false);
    assert_eq!(page.asked(&inner).0, 0.);
    let focus = page.focus.clone();
    page.ui.update(|window, app| window.focus(&focus, app));
    page.ui.run_until_parked();
    page.key("menu", false);
    assert_eq!(page.asked(&inner), is(1., "keyboard", 20., 110.));
    page.key("shift-f10", false);
    assert_eq!(page.asked(&inner).0, 2.);
    page.key("shift-f10", true);
    page.key("f10", false);
    assert_eq!(page.asked(&inner).0, 2.);
    assert_eq!(page.asked(&outer).0, 1.);
}

#[gpui::test]
fn a_region_inside_takes_the_request_or_leaves_it_to_the_one_around_it(cx: &mut TestAppContext) {
    let mut page = shown(cx);
    let (outer, inner) = (page.outer.clone(), page.inner.clone());
    page.press(MouseButton::Right, 50., 90.);
    assert_eq!((page.asked(&inner).0, page.asked(&outer).0), (1., 0.));
    // The press still moves the focus.
    let focus = page.focus.clone();
    assert!(page.ui.update(|window, _| focus.is_focused(window)));

    page.set(&inner, false, false);
    page.press(MouseButton::Right, 50., 90.);
    page.key("menu", false);
    assert_eq!((page.asked(&inner).0, page.asked(&outer).0), (3., 2.));

    page.set(&inner, true, true);
    page.press(MouseButton::Right, 50., 90.);
    page.key("menu", false);
    assert_eq!((page.asked(&inner).0, page.asked(&outer).0), (3., 4.));
}

#[gpui::test]
fn a_long_press_asks_and_brings_no_click(cx: &mut TestAppContext) {
    let mut page = shown(cx);
    let (outer, inner) = (page.outer.clone(), page.inner.clone());
    let long = Duration::from_millis(700);
    page.touch(1, TouchPhase::Started, 50., 90.);
    page.ui.executor().advance_clock(long);
    page.ui.run_until_parked();
    assert_eq!(page.asked(&inner), is(1., "long-press", 50., 90.));
    page.touch(1, TouchPhase::Ended, 50., 90.);
    assert_eq!((page.clicks.get(), page.asked(&outer).0), (0, 0.));

    // A finger that leaves early or moves away asks for nothing.
    page.touch(2, TouchPhase::Started, 50., 90.);
    page.touch(2, TouchPhase::Ended, 50., 90.);
    page.ui.executor().advance_clock(long);
    page.ui.run_until_parked();
    assert_eq!((page.asked(&inner).0, page.clicks.get()), (1., 1));
    page.touch(3, TouchPhase::Started, 50., 90.);
    page.touch(3, TouchPhase::Moved, 50., 60.);
    page.ui.executor().advance_clock(long);
    page.touch(3, TouchPhase::Ended, 50., 60.);
    assert_eq!((page.asked(&inner).0, page.clicks.get()), (1., 1));
}
