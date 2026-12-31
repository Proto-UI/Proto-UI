//! Real GPUI scroll sampling through the generated components and their persistent ScrollHandle.
use generated_gpui_consumer::dual_scroll::{DualScroll, DualScrollProps};
use generated_gpui_consumer::horizontal_scroll::{
    HorizontalScroll, HorizontalScrollData0, HorizontalScrollProps, HorizontalScrollSignal,
};
use generated_gpui_consumer::scroll_box::{
    ScrollBox, ScrollBoxData0, ScrollBoxProps, ScrollBoxSignal,
};
use gpui::{
    div, point, prelude::*, px, AnyView, PlatformInput, ScrollDelta, ScrollEvent,
    StyleRefinement, TestAppContext, Window,
};
use std::{cell::{Cell, RefCell}, rc::Rc};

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

fn vertical_facts(sample: &ScrollBoxData0) -> (f64, f64, f64, f64, bool, bool) {
    (
        sample.generation,
        sample.revision,
        sample.position,
        sample.viewportRatio,
        sample.atStart,
        sample.atEnd,
    )
}

fn horizontal_facts(sample: &HorizontalScrollData0) -> (f64, f64, f64, f64, bool, bool) {
    (
        sample.generation,
        sample.revision,
        sample.position,
        sample.viewportRatio,
        sample.atStart,
        sample.atEnd,
    )
}

fn assert_approx(actual: f64, expected: f64, label: &str) {
    assert!(
        (actual - expected).abs() < 1e-3,
        "{label}: actual={actual} expected={expected}"
    );
}

#[gpui::test]
fn vertical_position_revision_preserve_anchor_and_detach_remount_generation(
    cx: &mut TestAppContext,
) {
    let scroll = cx.new(|_| {
        ScrollBox::new(ScrollBoxProps {
            position: 0.0,
            preserveAnchor: true,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(60.0).into());
        })
        .with_content(|_, _| div().h(px(240.0)).into_any_element())
    });
    let samples = Rc::new(RefCell::new(Vec::<ScrollBoxData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &ScrollBoxSignal, _| {
            let ScrollBoxSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 1);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[0]);
        assert_eq!((generation, revision), (1.0, 0.0));
        assert_approx(position, 0.0, "initial position");
        assert_approx(ratio, 0.25, "initial viewport ratio");
        assert_eq!((at_start, at_end), (true, false));
    }

    // A committed position input applies to the real GPUI scroll handle and advances revision.
    scroll.update(cx, |view, cx| {
        view.set_props(
            ScrollBoxProps {
                position: 0.5,
                preserveAnchor: true,
            },
            cx,
        );
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[1]);
        assert_eq!((generation, revision), (1.0, 1.0));
        assert_approx(position, 0.5, "half position");
        assert_approx(ratio, 0.25, "viewport ratio after position");
        assert_eq!((at_start, at_end), (false, false));
    }

    scroll.update(cx, |view, cx| {
        view.set_props(
            ScrollBoxProps {
                position: 1.0,
                preserveAnchor: true,
            },
            cx,
        );
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        let (generation, revision, position, _, at_start, at_end) = vertical_facts(&trace[2]);
        assert_eq!((generation, revision), (1.0, 2.0));
        assert_approx(position, 1.0, "end position");
        assert_eq!((at_start, at_end), (false, true));
    }

    // Changing preserveAnchor is a committed input change even when position stays at the end.
    scroll.update(cx, |view, cx| {
        view.set_props(
            ScrollBoxProps {
                position: 1.0,
                preserveAnchor: false,
            },
            cx,
        );
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 4);
        let (generation, revision, position, _, at_start, at_end) = vertical_facts(&trace[3]);
        assert_eq!((generation, revision), (1.0, 3.0));
        assert_approx(position, 1.0, "position survives anchor change");
        assert_eq!((at_start, at_end), (false, true));
    }

    // Removing the view detaches the scroll lease; remounting starts a new generation at revision 0.
    samples.borrow_mut().clear();
    window
        .update(cx, |surface, _, cx| {
            surface.views.clear();
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    assert!(samples.borrow().is_empty(), "detach emits no sample");

    window
        .update(cx, |surface, _, cx| {
            surface.views.push(scroll.clone().into());
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 1);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[0]);
        assert_eq!((generation, revision), (2.0, 0.0));
        assert_approx(position, 1.0, "position reapplies on remount");
        assert_approx(ratio, 0.25, "ratio after remount");
        assert_eq!((at_start, at_end), (false, true));
    }
}

#[gpui::test]
fn user_scroll_event_updates_offset_and_emits_a_position_sample(cx: &mut TestAppContext) {
    let scroll = cx.new(|_| {
        ScrollBox::new(ScrollBoxProps {
            position: 0.0,
            preserveAnchor: true,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(60.0).into());
        })
        .with_content(|_, _| div().h(px(240.0)).into_any_element())
    });
    let samples = Rc::new(RefCell::new(Vec::<ScrollBoxData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &ScrollBoxSignal, _| {
            let ScrollBoxSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    assert_eq!(samples.borrow().len(), 1);

    window
        .update(cx, |_, window, cx| {
            window.dispatch_event(
                PlatformInput::Scroll(ScrollEvent {
                    position: point(px(10.0), px(10.0)),
                    delta: ScrollDelta::Pixels(point(px(0.0), px(-50.0))),
                    ..Default::default()
                }),
                cx,
            );
        })
        .unwrap();
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[1]);
        assert_eq!((generation, revision), (1.0, 0.0));
        assert_approx(position, 50.0 / 180.0, "user scroll position");
        assert_approx(ratio, 0.25, "viewport ratio after user scroll");
        assert_eq!((at_start, at_end), (false, false));
    }
}

#[gpui::test]
fn horizontal_position_uses_x_axis_and_samples_viewport_ratio(cx: &mut TestAppContext) {
    let scroll = cx.new(|_| {
        HorizontalScroll::new(HorizontalScrollProps { position: 0.0 })
            .with_style_projection(|_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.0).into());
                style.size.height = Some(px(60.0).into());
            })
            .with_content(|_, _| div().w(px(400.0)).h(px(20.0)).into_any_element())
    });
    let samples = Rc::new(RefCell::new(Vec::<HorizontalScrollData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &HorizontalScrollSignal, _| {
            let HorizontalScrollSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let _window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 1);
        let (generation, revision, position, ratio, at_start, at_end) = horizontal_facts(&trace[0]);
        assert_eq!((generation, revision), (1.0, 0.0));
        assert_approx(position, 0.0, "initial horizontal position");
        assert_approx(ratio, 0.25, "horizontal viewport ratio");
        assert_eq!((at_start, at_end), (true, false));
    }

    scroll.update(cx, |view, cx| {
        view.set_props(HorizontalScrollProps { position: 0.25 }, cx);
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        let (generation, revision, position, ratio, at_start, at_end) = horizontal_facts(&trace[1]);
        assert_eq!((generation, revision), (1.0, 1.0));
        assert_approx(position, 0.25, "horizontal quarter position");
        assert_approx(ratio, 0.25, "horizontal viewport ratio after position");
        assert_eq!((at_start, at_end), (false, false));
    }
}

#[gpui::test]
fn hidden_ancestor_keeps_position_request_pending_until_prepaint(cx: &mut TestAppContext) {
    let scroll = cx.new(|_| {
        ScrollBox::new(ScrollBoxProps {
            position: 0.5,
            preserveAnchor: true,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(60.0).into());
        })
        .with_content(|_, _| div().h(px(240.0)).into_any_element())
    });
    let samples = Rc::new(RefCell::new(Vec::<ScrollBoxData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &ScrollBoxSignal, _| {
            let ScrollBoxSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: true,
    });
    cx.run_until_parked();
    assert!(
        samples.borrow().is_empty(),
        "hidden layout must not consume the pending position request"
    );

    window
        .update(cx, |surface, _, cx| {
            surface.hidden = false;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 1);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[0]);
        assert_eq!((generation, revision), (1.0, 0.0));
        assert_approx(position, 0.5, "pending position applies once laid out");
        assert_approx(ratio, 0.25, "viewport ratio after reveal");
        assert_eq!((at_start, at_end), (false, false));
    }
}

#[gpui::test]
fn equal_height_rows_compensate_only_for_prepend(cx: &mut TestAppContext) {
    use generated_gpui_consumer::scroll_rows::{ScrollRows, ScrollRowsProps, ScrollRowsSignal};

    let height = Rc::new(Cell::new(60.0));
    let viewport = height.clone();
    let props = |prepend, append| ScrollRowsProps { prepend, append };
    let scroll = cx.new(|_| {
        ScrollRows::new(props(false, false)).with_style_projection(move |_, style| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(viewport.get()).into());
        })
    });
    let position = Rc::new(Cell::new(f64::NAN));
    let latest = position.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &ScrollRowsSignal, _| {
            let ScrollRowsSignal::sampled(value) = event;
            latest.set(*value);
        })
    });
    let _window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    assert_approx(position.get(), 0.5, "initial offset 60");

    scroll.update(cx, |view, cx| view.set_props(props(false, true), cx));
    cx.run_until_parked();
    assert_approx(position.get(), 60.0 / 180.0, "append keeps offset");

    scroll.update(cx, |view, cx| view.set_props(props(true, true), cx));
    cx.run_until_parked();
    assert_approx(position.get(), 120.0 / 240.0, "prepend shifts by one row");

    height.set(30.0);
    scroll.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    assert_approx(position.get(), 120.0 / 270.0, "resize keeps offset");
}

#[gpui::test]
fn appending_below_the_viewport_does_not_trigger_anchor_compensation(cx: &mut TestAppContext) {
    let extent = Rc::new(Cell::new(240.0_f32));
    let content_extent = extent.clone();
    let scroll = cx.new(|_| {
        ScrollBox::new(ScrollBoxProps {
            position: 0.5,
            preserveAnchor: true,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(100.0).into());
            style.size.height = Some(px(60.0).into());
        })
        .with_content(move |_, _| div().h(px(content_extent.get())).into_any_element())
    });
    let samples = Rc::new(RefCell::new(Vec::<ScrollBoxData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&scroll, move |_, event: &ScrollBoxSignal, _| {
            let ScrollBoxSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let _window = cx.add_window(|_, _| Surface {
        views: vec![scroll.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 1);
        assert_approx(vertical_facts(&trace[0]).2, 0.5, "initial half position");
    }

    extent.set(340.0);
    scroll.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        let (generation, revision, position, ratio, at_start, at_end) = vertical_facts(&trace[1]);
        assert_eq!((generation, revision), (1.0, 0.0));
        assert_approx(position, 90.0 / 280.0, "append below keeps offset");
        assert_approx(ratio, 60.0 / 340.0, "viewport ratio after append");
        assert_eq!((at_start, at_end), (false, false));
    }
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
