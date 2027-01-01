//! Facts, moves and keys of a surface through the generated components and their ScrollHandle.
use generated_gpui_consumer::chat_box::{ChatBox, ChatBoxProps};
use generated_gpui_consumer::dual_scroll::{DualScroll, DualScrollProps};
use generated_gpui_consumer::horizontal_scroll::{HorizontalScroll, HorizontalScrollProps};
use generated_gpui_consumer::scroll_box::{ScrollBox, ScrollBoxProps};
use gpui::{
    div, point, prelude::*, px, AnyView, Entity, PlatformInput, ScrollDelta, ScrollEvent,
    StyleRefinement, TestAppContext, VisualTestContext, Window, WindowHandle,
};
use std::{cell::Cell, rc::Rc, time::Duration};

struct Surface {
    views: Vec<AnyView>,
    hidden: bool,
}

impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let root = div().size_full().flex().flex_col().items_start();
        let root = if self.hidden { root.hidden() } else { root };
        root.children(self.views.clone())
    }
}

fn assert_approx(actual: f64, expected: f64, label: &str) {
    assert!(
        (actual - expected).abs() < 1e-3,
        "{label}: actual={actual} expected={expected}"
    );
}

fn props(axis: &str, preserve_anchor: bool) -> ScrollBoxProps {
    ScrollBoxProps {
        axis: axis.into(),
        preserveAnchor: preserve_anchor,
    }
}

/// 100 x 60, over content that is four times as wide and as high.
fn scroll_box(extent: Rc<Cell<f32>>, cx: &mut TestAppContext) -> Entity<ScrollBox> {
    cx.new(|_| {
        ScrollBox::new(props("vertical", true), |_, _| {})
            .with_style_projection(|_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.0).into());
                style.size.height = Some(px(60.0).into());
            })
            .with_content(move |_, _| {
                div().w(px(400.0)).h(px(extent.get())).flex_none().into_any_element()
            })
    })
}

fn open(
    view: impl Into<AnyView>,
    hidden: bool,
    cx: &mut TestAppContext,
) -> (WindowHandle<Surface>, VisualTestContext) {
    let views = vec![view.into()];
    let window = cx.add_window(|_, _| Surface { views, hidden });
    cx.run_until_parked();
    (window, VisualTestContext::from_window(window.into(), cx))
}

fn go(scroll: &Entity<ScrollBox>, position: f64, smooth: bool, ui: &mut VisualTestContext) {
    scroll.update(ui, |view, cx| view.actions(cx).go(position, smooth));
    ui.run_until_parked();
}

/// Chooses the other axis and a place on it, in one action.
fn turn(scroll: &Entity<ScrollBox>, position: f64, smooth: bool, ui: &mut VisualTestContext) {
    scroll.update(ui, |view, cx| view.actions(cx).turn(position, smooth));
    ui.run_until_parked();
}

/// Where the surface is, after the frames of `millis`.
fn offset_after(scroll: &Entity<ScrollBox>, millis: u64, ui: &mut VisualTestContext) -> (f32, f32) {
    for _ in 0..millis / 10 {
        ui.executor().advance_clock(Duration::from_millis(10));
        ui.update(|window, app| window.simulate_next_frame(app));
        ui.run_until_parked();
    }
    let at = scroll.read_with(ui, |view, _| view.scroll_handle().offset());
    (at.x.as_f32(), at.y.as_f32())
}

fn follow(scroll: &Entity<ScrollBox>, axis: &str, anchor: bool, ui: &mut VisualTestContext) {
    scroll.update(ui, |view, cx| view.set_props(props(axis, anchor), cx));
    ui.run_until_parked();
}

#[gpui::test]
fn a_surface_goes_to_a_place_and_tells_its_facts(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (window, mut ui) = open(scroll.clone(), false, cx);
    let ui = &mut ui;
    let facts = |ui: &VisualTestContext| {
        scroll.read_with(ui, |view, _| {
            let facts = view.projection();
            assert_eq!((facts.axes(), facts.projection()), ("vertical", "system"));
            assert_eq!((facts.x(), facts.xRatio(), facts.xAfter()), (0.0, 1.0, false));
            (facts.y(), facts.yRatio(), facts.yAfter())
        })
    };
    assert_eq!(facts(ui), (0.0, 0.25, true));
    go(&scroll, 0.5, false, ui);
    assert_eq!(facts(ui), (0.5, 0.25, true));
    assert_eq!(offset_after(&scroll, 0, ui), (0.0, -90.0));
    // A person goes away, and the same place is asked for again.
    window
        .update(ui, |_, window, cx| {
            let event = ScrollEvent {
                position: point(px(10.0), px(10.0)),
                delta: ScrollDelta::Pixels(point(px(0.0), px(-50.0))),
                ..Default::default()
            };
            window.dispatch_event(PlatformInput::Scroll(event), cx);
        })
        .unwrap();
    ui.run_until_parked();
    assert_approx(facts(ui).0, 140.0 / 180.0, "a wheel");
    go(&scroll, 0.5, false, ui);
    assert_eq!(facts(ui), (0.5, 0.25, true));
    go(&scroll, 7.0, false, ui);
    assert_eq!(facts(ui), (1.0, 0.25, false));
    follow(&scroll, "vertical", false, ui);
    assert_eq!(facts(ui), (1.0, 0.25, false), "the anchor moves nothing");

    // Without its view the surface takes no place, not even for later.
    let show = |view: Option<AnyView>, ui: &mut VisualTestContext| {
        window
            .update(ui, |surface, _, cx| {
                surface.views = view.into_iter().collect();
                cx.notify();
            })
            .unwrap();
        ui.run_until_parked();
    };
    show(None, ui);
    go(&scroll, 0.0, false, ui);
    show(Some(scroll.clone().into()), ui);
    assert_eq!(facts(ui), (1.0, 0.25, false));
    assert_eq!(offset_after(&scroll, 0, ui), (0.0, -180.0));
}

#[gpui::test]
fn a_smooth_move_ends_with_its_axis_a_person_or_another_move(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (_, mut ui) = open(scroll.clone(), false, cx);
    let ui = &mut ui;
    go(&scroll, 1.0, true, ui);
    assert_eq!(offset_after(&scroll, 0, ui).1, 0.0, "a smooth move takes time");
    let half = offset_after(&scroll, 100, ui).1;
    assert!(half < 0.0 && half > -180.0, "{half}");
    assert!(scroll.read_with(ui, |view, _| view.projection().scrolling()));
    assert_eq!(offset_after(&scroll, 300, ui).1, -180.0);
    assert!(!offset_after(&scroll, 130, ui).1.is_nan());
    assert!(!scroll.read_with(ui, |view, _| view.projection().scrolling()));

    go(&scroll, 0.0, true, ui);
    offset_after(&scroll, 100, ui);
    go(&scroll, 0.5, false, ui);
    assert_eq!(offset_after(&scroll, 400, ui).1, -90.0, "the last call wins");

    go(&scroll, 1.0, true, ui);
    offset_after(&scroll, 100, ui);
    let handle = scroll.read_with(ui, |view, _| view.scroll_handle());
    handle.set_offset(point(px(0.0), px(-10.0)));
    assert_eq!(offset_after(&scroll, 400, ui).1, -10.0, "a person ends the move");

    go(&scroll, 1.0, true, ui);
    let (_, down) = offset_after(&scroll, 100, ui);
    follow(&scroll, "horizontal", true, ui);
    go(&scroll, 0.5, false, ui);
    assert_eq!(offset_after(&scroll, 400, ui), (-150.0, down));
    scroll.read_with(ui, |view, _| {
        let facts = view.projection();
        assert_eq!((facts.axes(), facts.x(), facts.xAfter()), ("horizontal", 0.5, true));
        assert_eq!((facts.y(), facts.yRatio(), facts.yAfter()), (0.0, 1.0, false));
    });

    ui.update(|_, app| app.set_reduce_motion(true));
    go(&scroll, 1.0, true, ui);
    assert_eq!(offset_after(&scroll, 0, ui).0, -300.0, "reduced motion moves at once");
}

#[gpui::test]
fn one_action_chooses_an_axis_and_where_to_go_on_it(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (_, mut ui) = open(scroll.clone(), false, cx);
    let ui = &mut ui;
    turn(&scroll, 0.5, false, ui);
    assert_eq!(offset_after(&scroll, 400, ui), (-150.0, 0.0));
    turn(&scroll, 1.0, true, ui);
    assert_eq!(offset_after(&scroll, 0, ui), (-150.0, 0.0), "a smooth move takes time");
    assert_eq!(offset_after(&scroll, 400, ui), (-150.0, -180.0));
    go(&scroll, 0.0, true, ui);
    let (_, down) = offset_after(&scroll, 100, ui);
    assert!(down > -180.0 && down < 0.0, "{down}");
    turn(&scroll, 0.0, true, ui);
    assert_eq!(offset_after(&scroll, 400, ui), (0.0, down));
    scroll.read_with(ui, |view, _| assert_eq!(view.projection().axes(), "horizontal"));
}

#[gpui::test]
fn another_axis_drops_what_waits_for_a_surface(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (window, mut ui) = open(scroll.clone(), true, cx);
    let ui = &mut ui;
    go(&scroll, 1.0, false, ui);
    follow(&scroll, "horizontal", true, ui);
    window
        .update(ui, |surface, _, cx| {
            surface.hidden = false;
            cx.notify();
        })
        .unwrap();
    ui.run_until_parked();
    assert_eq!(offset_after(&scroll, 0, ui), (0.0, 0.0));
}

#[gpui::test]
fn what_comes_with_an_axis_waits_for_a_surface(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (window, mut ui) = open(scroll.clone(), true, cx);
    let ui = &mut ui;
    turn(&scroll, 1.0, false, ui);
    window
        .update(ui, |surface, _, cx| {
            surface.hidden = false;
            cx.notify();
        })
        .unwrap();
    ui.run_until_parked();
    assert_eq!(offset_after(&scroll, 0, ui), (-300.0, 0.0));
}

#[gpui::test]
fn a_fact_of_the_horizontal_axis_follows_it(cx: &mut TestAppContext) {
    let scroll = cx.new(|_| {
        HorizontalScroll::new(HorizontalScrollProps {})
            .with_style_projection(|_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.0).into());
                style.size.height = Some(px(60.0).into());
            })
            .with_content(|_, _| div().w(px(400.0)).h(px(20.0)).into_any_element())
    });
    let (_, mut ui) = open(scroll.clone(), false, cx);
    let facts = |ui: &VisualTestContext| {
        scroll.read_with(ui, |view, _| (view.projection().position(), view.projection().ratio()))
    };
    assert_eq!(facts(&ui), (0.0, 0.25));
    ui.simulate_event(ScrollEvent {
        position: point(px(10.0), px(10.0)),
        delta: ScrollDelta::Pixels(point(px(-75.0), px(0.0))),
        ..Default::default()
    });
    ui.run_until_parked();
    assert_eq!(facts(&ui), (0.25, 0.25));
}

#[gpui::test]
fn a_place_waits_for_a_surface_that_is_not_laid_out(cx: &mut TestAppContext) {
    let scroll = scroll_box(Rc::new(Cell::new(240.0)), cx);
    let (window, mut ui) = open(scroll.clone(), true, cx);
    let ui = &mut ui;
    go(&scroll, 1.0, false, ui);
    go(&scroll, 0.5, false, ui);
    window
        .update(ui, |surface, _, cx| {
            surface.hidden = false;
            cx.notify();
        })
        .unwrap();
    ui.run_until_parked();
    scroll.read_with(ui, |view, _| assert_eq!(view.projection().y(), 0.5));
    assert_eq!(offset_after(&scroll, 0, ui).1, -90.0);
}

#[gpui::test]
fn equal_height_rows_compensate_only_for_prepend(cx: &mut TestAppContext) {
    use generated_gpui_consumer::scroll_rows::{ContextScope, ScrollRows, ScrollRowsProps};

    let height = Rc::new(Cell::new(60.0));
    let viewport = height.clone();
    let props = |prepend, append| ScrollRowsProps { prepend, append };
    let scroll = cx
        .update(|app| ScrollRows::mount(props(false, false), &ContextScope::default(), app))
        .unwrap_or_else(|_| panic!("mount rows"));
    scroll.update(cx, |view, cx| {
        let size = move |_: &_, style: &mut StyleRefinement| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(viewport.get()).into());
        };
        view.set_style_projection(size, cx)
    });
    let at = |cx: &TestAppContext| scroll.read_with(cx, |view, _| view.projection().position());
    let _window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    assert_approx(at(cx), 0.5, "initial offset 60");

    scroll.update(cx, |view, cx| view.set_props(props(false, true), cx));
    cx.run_until_parked();
    assert_approx(at(cx), 60.0 / 180.0, "append keeps offset");

    scroll.update(cx, |view, cx| view.set_props(props(true, true), cx));
    cx.run_until_parked();
    assert_approx(at(cx), 120.0 / 240.0, "prepend shifts by one row");

    height.set(30.0);
    scroll.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    assert_approx(at(cx), 120.0 / 270.0, "resize keeps offset");
}

#[gpui::test]
fn appending_below_the_viewport_does_not_trigger_anchor_compensation(cx: &mut TestAppContext) {
    let extent = Rc::new(Cell::new(240.0));
    let scroll = scroll_box(extent.clone(), cx);
    let (_, mut ui) = open(scroll.clone(), false, cx);
    go(&scroll, 0.5, false, &mut ui);
    extent.set(340.0);
    scroll.update(&mut ui, |_, cx| cx.notify());
    ui.run_until_parked();
    scroll.read_with(&ui, |view, _| {
        let facts = view.projection();
        assert_approx(facts.y(), 90.0 / 280.0, "append below keeps offset");
        assert_approx(facts.yRatio(), 60.0 / 340.0, "visible ratio after append");
    });
}

#[gpui::test]
fn both_axes_report_their_facts_and_take_the_scroll_keys(cx: &mut TestAppContext) {
    let scroll = cx.new(|cx| {
        DualScroll::new(DualScrollProps {}, cx)
            .with_style_projection(|_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.0).into());
                style.size.height = Some(px(80.0).into());
            })
            .with_content(|_, _| div().w(px(200.0)).h(px(320.0)).into_any_element())
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    let handle = scroll.read_with(cx, |view, _| view.scroll_handle());
    scroll.read_with(cx, |view, _| {
        let facts = view.projection();
        assert_eq!((facts.axes(), facts.projection(), facts.scrolling()), ("both", "system", false));
        assert_eq!((facts.x(), facts.xRatio(), facts.xBefore(), facts.xAfter()), (0.0, 0.5, false, true));
        assert_eq!((facts.y(), facts.yRatio(), facts.yBefore(), facts.yAfter()), (0.0, 0.25, false, true));
    });

    let mut ui = gpui::VisualTestContext::from_window(window.into(), cx);
    ui.simulate_click(point(px(10.0), px(10.0)), gpui::Modifiers::default());
    ui.simulate_keystrokes("right down");
    ui.run_until_parked();
    assert_eq!(handle.offset(), point(px(-40.0), px(-40.0)));
    scroll.read_with(&ui, |view, _| {
        let facts = view.projection();
        assert_approx(facts.x(), 0.4, "x after a key");
        assert_approx(facts.y(), 40.0 / 240.0, "y after a key");
        assert!(facts.scrolling() && facts.xBefore() && facts.yBefore());
    });
    let after = |ui: &mut gpui::VisualTestContext, millis| {
        ui.executor().advance_clock(std::time::Duration::from_millis(millis));
        ui.run_until_parked();
        scroll.read_with(ui, |view, _| view.projection().scrolling())
    };
    // It ends 120 ms after the last move, however soon that followed the one before.
    assert!(after(&mut ui, 1));
    ui.simulate_keystrokes("down");
    assert!(after(&mut ui, 119));
    assert!(!after(&mut ui, 2));
    // A move that no frame has shown when the time is up starts the wait again.
    ui.simulate_keystrokes("up");
    handle.set_offset(point(px(-40.0), px(-50.0)));
    assert!(after(&mut ui, 121));
    assert!(!after(&mut ui, 121));
    handle.set_offset(point(px(-40.0), px(-40.0)));

    ui.simulate_keystrokes("pagedown");
    assert_eq!(handle.offset().y, px(-110.0));
    // A modified key belongs to the application, and no key leaves the range.
    ui.simulate_keystrokes("ctrl-end");
    assert_eq!(handle.offset().y, px(-110.0));
    ui.simulate_keystrokes("end down");
    assert_eq!(handle.offset(), point(px(-40.0), px(-240.0)));
    ui.simulate_keystrokes("home");
    assert_eq!(handle.offset(), point(px(-40.0), px(0.0)));
}

#[gpui::test]
fn a_surface_stays_at_its_end_until_it_is_led_away(cx: &mut TestAppContext) {
    let extent = Rc::new(Cell::new(240.0));
    let content = extent.clone();
    let chat = cx.new(|_| {
        ChatBox::new(ChatBoxProps::default(), |_, _| {})
            .with_style_projection(|_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.0).into());
                style.size.height = Some(px(60.0).into());
            })
            .with_content(move |_, _| {
                div().w(px(100.0)).h(px(content.get())).flex_none().into_any_element()
            })
    });
    let (window, mut ui) = open(chat.clone(), false, cx);
    let ui = &mut ui;
    // Where the surface is, whether that is its end, and whether it follows it.
    let facts = |ui: &VisualTestContext| {
        chat.read_with(ui, |view, _| {
            let facts = view.projection();
            (-view.scroll_handle().offset().y.as_f32(), facts.atEnd(), facts.following())
        })
    };
    let grow = |to: f32, ui: &mut VisualTestContext| {
        extent.set(to);
        chat.update(ui, |_, cx| cx.notify());
        ui.run_until_parked();
    };
    let wheel = |by: f32, ui: &mut VisualTestContext| {
        window
            .update(ui, |_, window, cx| {
                let event = ScrollEvent {
                    position: point(px(10.0), px(10.0)),
                    delta: ScrollDelta::Pixels(point(px(0.0), px(by))),
                    ..Default::default()
                };
                window.dispatch_event(PlatformInput::Scroll(event), cx);
            })
            .unwrap();
        ui.run_until_parked();
    };
    let go = |position: f64, smooth: bool, ui: &mut VisualTestContext| {
        chat.update(ui, |view, cx| view.actions(cx).go(position, smooth));
        ui.run_until_parked();
    };
    let pause = |ui: &mut VisualTestContext| {
        chat.update(ui, |view, cx| view.actions(cx).pause());
        ui.run_until_parked();
    };
    assert_eq!(facts(ui), (180.0, true, true));
    grow(300.0, ui);
    assert_eq!(facts(ui), (240.0, true, true));

    wheel(50.0, ui);
    assert_eq!(facts(ui), (190.0, false, false), "a person leads it away");
    grow(340.0, ui);
    assert_eq!(facts(ui), (190.0, false, false));
    wheel(-500.0, ui);
    assert_eq!(facts(ui), (280.0, true, true), "and back");

    go(0.0, false, ui);
    grow(300.0, ui);
    assert_eq!(facts(ui), (0.0, false, false), "moveTo leads it away");
    go(1.0, true, ui);
    for _ in 0..60 {
        ui.executor().advance_clock(Duration::from_millis(10));
        ui.update(|window, app| window.simulate_next_frame(app));
        ui.run_until_parked();
    }
    assert_eq!(facts(ui), (240.0, true, true), "and back");

    pause(ui);
    assert_eq!(facts(ui), (240.0, true, false));
    grow(340.0, ui);
    go(1.0, false, ui);
    assert_eq!(facts(ui), (280.0, true, false), "only a person ends a pause");
    wheel(20.0, ui);
    wheel(-50.0, ui);
    assert_eq!(facts(ui), (280.0, true, true));
    pause(ui);
    chat.update(ui, |view, cx| view.actions(cx).toEnd());
    grow(400.0, ui);
    assert_eq!(facts(ui), (340.0, true, true), "or toEnd");
}
