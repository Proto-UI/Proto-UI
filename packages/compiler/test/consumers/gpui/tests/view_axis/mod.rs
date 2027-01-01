use generated_gpui_consumer::{
    view_axis_both::{Axis, AxisData0, AxisProps, AxisSignal},
    view_axis_panes::{AxisPanes, AxisPanesProps, AxisPanesSignal, ContextScope},
    view_axis_surface::{
        GestureSurface, GestureSurfaceData0, GestureSurfaceProps, GestureSurfaceSignal,
    },
    view_axis_vertical::{VerticalAxis, VerticalAxisData0, VerticalAxisProps, VerticalAxisSignal},
};
use gpui::{
    AnyView, InputEvent, Modifiers, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent,
    Pixels, Point, StyleRefinement, TestAppContext, TouchEvent, TouchId, TouchPhase, Window, div,
    point, prelude::*, px,
};
use proto_ui_gpui_support::{
    ActionOutcome,
    view_axis::{
        AxisActivation, AxisContactBasis, AxisMode, AxisOptions, AxisSample, ViewAxis, view_axis,
    },
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
    time::Duration,
};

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
        (actual - expected).abs() < 1e-6,
        "{label}: actual={actual} expected={expected}"
    );
}

fn assert_both_sample(
    sample: &AxisData0,
    phase: &str,
    reason: &str,
    rx: f64,
    ry: f64,
    dx: f64,
    dy: f64,
    tx: f64,
    ty: f64,
) {
    assert_eq!(sample.phase.as_str(), phase, "phase mismatch");
    assert_eq!(sample.reason.as_str(), reason, "reason mismatch");
    assert_approx(sample.ratioX, rx, "ratioX");
    assert_approx(sample.ratioY, ry, "ratioY");
    assert_approx(sample.deltaX, dx, "deltaX");
    assert_approx(sample.deltaY, dy, "deltaY");
    assert_approx(sample.totalX, tx, "totalX");
    assert_approx(sample.totalY, ty, "totalY");
}

fn send_down(
    cx: &mut TestAppContext,
    window: gpui::WindowHandle<Surface>,
    pos: Point<Pixels>,
    button: MouseButton,
) {
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseDownEvent {
                    position: pos,
                    button,
                    modifiers: Modifiers::default(),
                    click_count: 1,
                    first_mouse: false,
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
}

fn send_move(
    cx: &mut TestAppContext,
    window: gpui::WindowHandle<Surface>,
    pos: Point<Pixels>,
    pressed_button: Option<MouseButton>,
) {
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: pos,
                    pressed_button,
                    modifiers: Modifiers::default(),
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
}

fn send_up(
    cx: &mut TestAppContext,
    window: gpui::WindowHandle<Surface>,
    pos: Point<Pixels>,
    button: MouseButton,
) {
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseUpEvent {
                    position: pos,
                    button,
                    modifiers: Modifiers::default(),
                    click_count: 1,
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn both_axis_captured_drag_matches_canonical_ratios_deltas_and_outside_bounds_capture(
    cx: &mut TestAppContext,
) {
    let axis = cx.new(|_| {
        Axis::new(AxisProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<AxisData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&axis, move |_, event: &AxisSignal, _| {
            let AxisSignal::dragged(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![axis.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();

    // Right click never starts an axis contact.
    send_down(cx, window, point(px(20.0), px(10.0)), MouseButton::Right);
    send_move(
        cx,
        window,
        point(px(60.0), px(15.0)),
        Some(MouseButton::Right),
    );
    send_up(cx, window, point(px(60.0), px(15.0)), MouseButton::Right);
    assert!(samples.borrow().is_empty());

    // Canonical trace matching native-axis-vue: (20,10) -> (60,15) -> up at (60,15) on 160x60 box.
    send_down(cx, window, point(px(20.0), px(10.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(60.0), px(15.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(60.0), px(15.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!((trace[0].generation, trace[0].revision), (1.0, 0.0));
        assert_both_sample(
            &trace[0],
            "start",
            "",
            1.0 / 8.0,
            1.0 / 6.0,
            0.0,
            0.0,
            0.0,
            0.0,
        );
        assert_both_sample(
            &trace[1],
            "move",
            "",
            3.0 / 8.0,
            1.0 / 4.0,
            1.0 / 4.0,
            1.0 / 12.0,
            1.0 / 4.0,
            1.0 / 12.0,
        );
        assert_both_sample(
            &trace[2],
            "end",
            "",
            3.0 / 8.0,
            1.0 / 4.0,
            0.0,
            0.0,
            1.0 / 4.0,
            1.0 / 12.0,
        );
    }

    // The speed at release: 32 x 12 px in 40 ms on 160 x 60 px, and nothing after a rest.
    for (rest, speed) in [(8, 5.0), (200, 0.0)] {
        samples.borrow_mut().clear();
        send_down(cx, window, point(px(20.0), px(10.0)), MouseButton::Left);
        for (wait, x, y) in [(400, 28.0, 10.0), (20, 44.0, 16.0), (20, 60.0, 22.0)] {
            cx.executor().advance_clock(Duration::from_millis(wait));
            send_move(cx, window, point(px(x), px(y)), Some(MouseButton::Left));
        }
        cx.executor().advance_clock(Duration::from_millis(rest));
        send_up(cx, window, point(px(60.0), px(22.0)), MouseButton::Left);
        let trace = samples.borrow();
        assert_eq!(trace.len(), 5);
        assert!(
            trace[..4]
                .iter()
                .all(|sample| (sample.velocityX, sample.velocityY) == (0.0, 0.0))
        );
        assert_approx(trace[4].velocityX, speed, "velocityX");
        assert_approx(trace[4].velocityY, speed, "velocityY");
    }

    // Captured pointer continues outside bounds: ratios clamp to [0, 1], deltas/totals stay unclamped.
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(80.0), px(30.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(240.0), px(-30.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(240.0), px(90.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_both_sample(&trace[0], "start", "", 0.5, 0.5, 0.0, 0.0, 0.0, 0.0);
        assert_both_sample(&trace[1], "move", "", 1.0, 0.0, 1.0, -1.0, 1.0, -1.0);
        assert_both_sample(&trace[2], "end", "", 1.0, 1.0, 0.0, 2.0, 1.0, 1.0);
    }

    // Reverse flips both ratio and delta/total signs.
    samples.borrow_mut().clear();
    axis.update(cx, |view, cx| {
        view.set_props(
            AxisProps {
                reverse: true,
                disabled: false,
            },
            cx,
        );
    });
    cx.run_until_parked();
    send_down(cx, window, point(px(20.0), px(10.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(60.0), px(15.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(60.0), px(15.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_both_sample(
            &trace[0],
            "start",
            "",
            7.0 / 8.0,
            5.0 / 6.0,
            0.0,
            0.0,
            0.0,
            0.0,
        );
        assert_both_sample(
            &trace[1],
            "move",
            "",
            5.0 / 8.0,
            3.0 / 4.0,
            -1.0 / 4.0,
            -1.0 / 12.0,
            -1.0 / 4.0,
            -1.0 / 12.0,
        );
        assert_both_sample(
            &trace[2],
            "end",
            "",
            5.0 / 8.0,
            3.0 / 4.0,
            0.0,
            0.0,
            -1.0 / 4.0,
            -1.0 / 12.0,
        );
    }
}

fn send_touch(
    cx: &mut TestAppContext,
    window: gpui::WindowHandle<Surface>,
    id: u64,
    phase: TouchPhase,
    pos: Point<Pixels>,
) {
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                TouchEvent {
                    id: TouchId(id),
                    phase,
                    position: pos,
                    predicted_position: None,
                    force: None,
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
}

/// Hears the fingers that nothing over it has taken.
struct Ground(gpui::Entity<Axis>, Rc<Cell<usize>>);

impl Render for Ground {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let heard = self.1.clone();
        let below = gpui::canvas(
            |_, _, _| {},
            move |_, _, window, _| {
                window.on_mouse_event(move |event: &gpui::TouchDragEvent, phase, _, _| {
                    if phase == gpui::DispatchPhase::Bubble && event.phase == TouchPhase::Started {
                        heard.set(heard.get() + 1);
                    }
                });
            },
        );
        div().child(below).child(self.0.clone())
    }
}

#[gpui::test]
fn the_host_refuses_a_press_which_then_goes_on_and_starts_no_contact(cx: &mut TestAppContext) {
    let axis = cx.new(|_| {
        Axis::new(AxisProps {
            reverse: false,
            disabled: false,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    // The left half is empty ground.
    let asked = Rc::new(RefCell::new(Vec::new()));
    let log = asked.clone();
    axis.read_with(cx, |axis, _| {
        axis.axis_handle().admit(move |press, _, _| {
            log.borrow_mut()
                .push((press.pointer_type, press.local, press.press_count));
            press.local.x >= px(80.0)
        })
    });
    let phases = Rc::new(RefCell::new(Vec::<String>::new()));
    let log = phases.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&axis, move |_, event: &AxisSignal, _| {
            let AxisSignal::dragged(sample) = event;
            log.borrow_mut().push(sample.phase.to_string());
        })
    });
    let heard = Rc::new(Cell::new(0));
    let ground = cx.new(|_| Ground(axis.clone(), heard.clone()));
    let window = cx.add_window(|_, _| Surface {
        views: vec![ground.into()],
        hidden: false,
    });
    cx.run_until_parked();

    for (id, x) in [(1, 100.0), (2, 20.0)] {
        send_touch(cx, window, id, TouchPhase::Started, point(px(x), px(10.0)));
        send_touch(cx, window, id, TouchPhase::Moved, point(px(x + 30.0), px(10.0)));
        send_touch(cx, window, id, TouchPhase::Ended, point(px(x + 30.0), px(10.0)));
        assert_eq!(heard.get(), id as usize - 1, "only the refused finger goes on");
        assert_eq!(*phases.borrow(), ["start", "move", "end"]);
    }
    assert_eq!(
        *asked.borrow(),
        [
            ("touch", point(px(100.0), px(10.0)), 1.0),
            ("touch", point(px(20.0), px(10.0)), 1.0)
        ]
    );
}

#[gpui::test]
fn contact_facts_are_physical_pixels_with_keys_and_press_count_for_mouse_and_touch(
    cx: &mut TestAppContext,
) {
    let axis = cx.new(|_| {
        Axis::new(AxisProps {
            reverse: true,
            disabled: false,
        })
        .with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<AxisData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&axis, move |_, event: &AxisSignal, _| {
            let AxisSignal::dragged(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![axis.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();

    let shift = Modifiers {
        shift: true,
        ..Default::default()
    };
    window
        .update(cx, |_, window, app| {
            let position = point(px(20.0), px(10.0));
            window.dispatch_event(
                MouseDownEvent {
                    position,
                    button: MouseButton::Left,
                    modifiers: Modifiers::default(),
                    click_count: 2,
                    first_mouse: false,
                }
                .to_platform_input(),
                app,
            );
            window.dispatch_event(
                MouseMoveEvent {
                    position: point(px(60.0), px(-15.0)),
                    pressed_button: Some(MouseButton::Left),
                    modifiers: shift,
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    send_up(cx, window, point(px(60.0), px(-15.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!((trace[0].x, trace[0].y), (20.0, 10.0));
        assert_eq!((trace[1].x, trace[1].y), (60.0, -15.0));
        assert_eq!((trace[1].distanceX, trace[1].distanceY), (40.0, -25.0));
        assert_eq!(trace[1].pointerType.as_str(), "mouse");
        assert_eq!(trace[2].pressCount, 2.0);
        assert_eq!(
            [&trace[0], &trace[1], &trace[2]].map(|sample| sample.shiftKey),
            [false, true, false]
        );
    }

    // A finger: the mouse that a platform may move along with it does not disturb the contact.
    samples.borrow_mut().clear();
    for (id, count) in [(1, 1.0), (2, 2.0)] {
        send_touch(
            cx,
            window,
            id,
            TouchPhase::Started,
            point(px(80.0), px(30.0)),
        );
        send_touch(
            cx,
            window,
            id,
            TouchPhase::Moved,
            point(px(100.0), px(200.0)),
        );
        send_move(cx, window, point(px(5.0), px(5.0)), None);
        send_touch(
            cx,
            window,
            id,
            TouchPhase::Ended,
            point(px(100.0), px(200.0)),
        );
        let trace = samples.replace(Vec::new());
        assert_eq!(
            trace.iter().map(|s| s.phase.as_str()).collect::<Vec<_>>(),
            ["start", "move", "end"]
        );
        assert_eq!((trace[1].distanceX, trace[1].distanceY), (20.0, 170.0));
        assert_eq!(trace[2].pointerType.as_str(), "touch");
        assert_eq!(trace[2].pressCount, count);
    }

    send_touch(
        cx,
        window,
        3,
        TouchPhase::Started,
        point(px(80.0), px(30.0)),
    );
    send_touch(
        cx,
        window,
        3,
        TouchPhase::Cancelled,
        point(px(80.0), px(30.0)),
    );
    let trace = samples.replace(Vec::new());
    assert_eq!(trace[1].phase.as_str(), "cancel");
    assert_eq!(trace[1].reason.as_str(), "pointercancel");
    assert_eq!((trace[1].x, trace[1].y), (80.0, 30.0));
}

#[gpui::test]
fn disabled_read_only_rtl_and_epoch_cancel_active_drag_and_directional_activation_recognizes_axis(
    cx: &mut TestAppContext,
) {
    let box_width = Rc::new(Cell::new(160.0_f32));
    let appearance_width = box_width.clone();
    let surface_view = cx.new(|_| {
        GestureSurface::new(GestureSurfaceProps::default()).with_style_projection(
            move |_, style: &mut StyleRefinement| {
                style.size.width = Some(px(appearance_width.get()).into());
                style.size.height = Some(px(60.0).into());
            },
        )
    });
    let samples = Rc::new(RefCell::new(Vec::<GestureSurfaceData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&surface_view, move |_, event: &GestureSurfaceSignal, _| {
            let GestureSurfaceSignal::dragged(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![surface_view.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();

    // 1. Directional activation yields on cross-axis vertical movement (>= 4px, dy >= dx).
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(42.0), px(21.0)),
        Some(MouseButton::Left),
    );
    assert!(
        samples.borrow().is_empty(),
        "sub-threshold move must stay pending"
    );
    send_move(
        cx,
        window,
        point(px(42.0), px(26.0)),
        Some(MouseButton::Left),
    );
    send_move(
        cx,
        window,
        point(px(120.0), px(26.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(120.0), px(26.0)), MouseButton::Left);
    assert!(
        samples.borrow().is_empty(),
        "cross-axis yield must not start horizontal drag"
    );

    // 2. Directional activation accepts along horizontal axis (>= 4px, dx > dy):
    //    emits start at down point (40,20) then move at (48,21), then end at (80,21).
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(48.0), px(21.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(80.0), px(21.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!(trace[0].phase.as_str(), "start");
        assert_approx(trace[0].ratioX, 0.25, "directional start ratioX");
        assert_approx(trace[0].deltaX, 0.0, "directional start deltaX");
        assert_eq!(trace[1].phase.as_str(), "move");
        assert_approx(trace[1].ratioX, 48.0 / 160.0, "directional move ratioX");
        assert_approx(trace[1].deltaX, 8.0 / 160.0, "directional move deltaX");
        assert_eq!(trace[2].phase.as_str(), "end");
        assert_approx(trace[2].ratioX, 0.5, "directional end ratioX");
        assert_approx(trace[2].totalX, 0.25, "directional end totalX");
        assert_approx(trace[2].ratioY, 0.0, "horizontal ratioY stays 0");
    }

    // 3. Disabling mid-drag cancels with reason="disabled"; readOnly blocks fresh start.
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(56.0), px(20.0)),
        Some(MouseButton::Left),
    );
    surface_view.update(cx, |view, cx| {
        view.set_props(
            GestureSurfaceProps {
                disabled: true,
                ..GestureSurfaceProps::default()
            },
            cx,
        );
    });
    cx.run_until_parked();
    send_up(cx, window, point(px(80.0), px(20.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!(trace[2].phase.as_str(), "cancel");
        assert_eq!(trace[2].reason.as_str(), "disabled");
        assert_approx(trace[2].deltaX, 0.0, "cancel deltaX must be 0");
    }

    samples.borrow_mut().clear();
    surface_view.update(cx, |view, cx| {
        view.set_props(
            GestureSurfaceProps {
                readOnly: true,
                ..GestureSurfaceProps::default()
            },
            cx,
        );
    });
    cx.run_until_parked();
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(64.0), px(20.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(64.0), px(20.0)), MouseButton::Left);
    assert!(
        samples.borrow().is_empty(),
        "readOnly must prevent axis drag"
    );

    // 4. RTL direction flips X axis; changing direction or epoch mid-drag cancels with configuration-changed.
    surface_view.update(cx, |view, cx| {
        view.set_props(
            GestureSurfaceProps {
                direction: "rtl".into(),
                ..GestureSurfaceProps::default()
            },
            cx,
        );
    });
    cx.run_until_parked();
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(56.0), px(20.0)),
        Some(MouseButton::Left),
    );
    assert_eq!(samples.borrow().len(), 2);
    assert_approx(samples.borrow()[0].ratioX, 0.75, "rtl start ratioX");
    assert_approx(samples.borrow()[1].deltaX, -0.1, "rtl move deltaX");

    surface_view.update(cx, |view, cx| {
        assert_eq!(view.actions(cx).bumpEpoch(), ActionOutcome::Committed);
    });
    cx.run_until_parked();
    send_up(cx, window, point(px(80.0), px(20.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!(trace[2].phase.as_str(), "cancel");
        assert_eq!(trace[2].reason.as_str(), "configuration-changed");
    }

    // 5. contactBasis: cancel-on-extent-change cancels with basis-changed when width resizes mid-drag.
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(40.0), px(20.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(56.0), px(20.0)),
        Some(MouseButton::Left),
    );
    box_width.set(200.0);
    window
        .update(cx, |_, window, cx| {
            cx.notify();
            window.refresh();
        })
        .unwrap();
    cx.run_until_parked();
    send_up(cx, window, point(px(80.0), px(20.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_eq!(trace[2].phase.as_str(), "cancel");
        assert_eq!(trace[2].reason.as_str(), "basis-changed");
    }
}

#[gpui::test]
fn vertical_axis_hidden_geometry_window_blur_and_detach_remount_generation(
    cx: &mut TestAppContext,
) {
    let vertical = cx.new(|_| {
        VerticalAxis::new(VerticalAxisProps::default()).with_style_projection(
            |_, style: &mut StyleRefinement| {
                style.size.width = Some(px(40.0).into());
                style.size.height = Some(px(100.0).into());
            },
        )
    });
    let samples = Rc::new(RefCell::new(Vec::<VerticalAxisData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&vertical, move |_, event: &VerticalAxisSignal, _| {
            let VerticalAxisSignal::dragged(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![vertical.clone().into()],
        hidden: false,
    });
    cx.update_window(window.into(), |_, window, _| {
        window.activate_window();
    })
    .unwrap();
    cx.run_until_parked();

    // 1. Vertical mode maps Y and keeps X fields at 0.
    send_down(cx, window, point(px(20.0), px(25.0)), MouseButton::Left);
    send_move(
        cx,
        window,
        point(px(35.0), px(75.0)),
        Some(MouseButton::Left),
    );
    send_up(cx, window, point(px(35.0), px(75.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 3);
        assert_approx(trace[0].ratioX, 0.0, "vertical ratioX");
        assert_approx(trace[0].ratioY, 0.25, "vertical start ratioY");
        assert_approx(trace[1].deltaX, 0.0, "vertical deltaX");
        assert_approx(trace[1].deltaY, 0.5, "vertical move deltaY");
        assert_approx(trace[2].totalY, 0.5, "vertical end totalY");
    }

    // 2. Window deactivation during an active drag cancels with reason="blur".
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(20.0), px(20.0)), MouseButton::Left);
    let other_window = cx.add_window(|_, _| Surface {
        views: Vec::new(),
        hidden: false,
    });
    cx.update_window(other_window.into(), |_, window, _| {
        window.activate_window();
    })
    .unwrap();
    cx.run_until_parked();
    send_up(cx, window, point(px(20.0), px(60.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        assert_eq!(trace[1].phase.as_str(), "cancel");
        assert_eq!(trace[1].reason.as_str(), "blur");
    }

    // Reactivate primary window for hidden and detach checks.
    cx.update_window(window.into(), |_, window, _| {
        window.activate_window();
    })
    .unwrap();
    cx.run_until_parked();

    // 3. Hiding ancestor during an active drag cancels with reason="invalid-geometry".
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(20.0), px(20.0)), MouseButton::Left);
    window
        .update(cx, |surface, _, cx| {
            surface.hidden = true;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    send_up(cx, window, point(px(20.0), px(60.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        assert_eq!(trace[1].phase.as_str(), "cancel");
        assert_eq!(trace[1].reason.as_str(), "invalid-geometry");
    }

    // Restore visibility.
    window
        .update(cx, |surface, _, cx| {
            surface.hidden = false;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();

    // 4. Detaching the view mid-drag cancels with reason="owner-ended", and remounting bumps generation.
    samples.borrow_mut().clear();
    send_down(cx, window, point(px(20.0), px(20.0)), MouseButton::Left);
    assert_eq!(samples.borrow()[0].generation, 1.0);
    window
        .update(cx, |surface, _, cx| {
            surface.views.clear();
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    send_up(cx, window, point(px(20.0), px(60.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        assert_eq!(trace[1].phase.as_str(), "cancel");
        assert_eq!(trace[1].reason.as_str(), "owner-ended");
    }

    // Remount retained view -> generation advances from 1.0 to 2.0.
    samples.borrow_mut().clear();
    window
        .update(cx, |surface, _, cx| {
            surface.views = vec![vertical.clone().into()];
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    send_down(cx, window, point(px(20.0), px(50.0)), MouseButton::Left);
    send_up(cx, window, point(px(20.0), px(50.0)), MouseButton::Left);
    {
        let trace = samples.borrow();
        assert_eq!(trace.len(), 2);
        assert_eq!(trace[0].generation, 2.0);
        assert_eq!(trace[0].phase.as_str(), "start");
        assert_eq!(trace[1].phase.as_str(), "end");
    }
}

/// A gesture region around another one.
struct Nest {
    axis: ViewAxis,
    inner: gpui::Entity<Axis>,
    phases: Vec<&'static str>,
}

impl Render for Nest {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        view_axis(
            div()
                .w(px(320.0))
                .h(px(60.0))
                .flex()
                .child(self.inner.clone()),
            self.axis.handle(),
            AxisOptions::default(),
            cx.weak_entity(),
            cx.entity_id(),
            |nest: &mut Self, _: &mut Context<Self>, sample: AxisSample| {
                nest.phases.push(sample.phase);
            },
        )
    }
}

#[gpui::test]
fn the_innermost_gesture_takes_the_mouse_and_a_lost_release_ends_it(cx: &mut TestAppContext) {
    for activation in [AxisActivation::Immediate, AxisActivation::Directional] {
        let inner = cx.new(|_| {
            Axis::new(AxisProps::default()).with_style_projection(
                |_, style: &mut StyleRefinement| {
                    style.size.width = Some(px(160.0).into());
                    style.size.height = Some(px(60.0).into());
                },
            )
        });
        let phases = Rc::new(RefCell::new(Vec::<String>::new()));
        let log = phases.clone();
        let _sub = cx.update(|app| {
            app.subscribe(&inner, move |_, event: &AxisSignal, _| {
                let AxisSignal::dragged(sample) = event;
                log.borrow_mut().push(sample.phase.to_string());
            })
        });
        let nest = cx.new(|_| Nest {
            axis: ViewAxis::new(
                AxisMode::Horizontal,
                activation,
                AxisContactBasis::PreserveStart,
            ),
            inner,
            phases: Vec::new(),
        });
        let window = cx.add_window(|_, _| Surface {
            views: vec![nest.clone().into()],
            hidden: false,
        });
        cx.run_until_parked();
        let drag = |cx: &mut TestAppContext, from: f32| {
            send_down(cx, window, point(px(from), px(10.0)), MouseButton::Left);
            let to = point(px(from + 40.0), px(12.0));
            send_move(cx, window, to, Some(MouseButton::Left));
        };

        drag(cx, 20.0);
        assert_eq!(*phases.borrow(), ["start", "move"]);
        // The release went to another window.
        send_move(cx, window, point(px(80.0), px(12.0)), None);
        send_move(cx, window, point(px(90.0), px(12.0)), None);
        assert_eq!(*phases.borrow(), ["start", "move", "cancel"]);
        assert!(nest.read_with(cx, |nest, _| nest.phases.is_empty()));

        // Beside the inner region the outer one follows, also after a press that was lost.
        drag(cx, 200.0);
        send_up(cx, window, point(px(240.0), px(12.0)), MouseButton::Left);
        nest.read_with(cx, |nest, _| {
            assert_eq!(nest.phases, ["start", "move", "end"])
        });
        assert_eq!(phases.borrow().len(), 3);
    }
}

#[gpui::test]
fn a_contact_tells_its_part_and_moves_in_shares_of_the_named_parts(cx: &mut TestAppContext) {
    let scope = ContextScope::new(|token, style: &mut StyleRefinement| match token {
        "flex" => style.display = Some(gpui::Display::Flex),
        "h-5" => style.size.height = Some(px(20.0).into()),
        "w-5" => style.size.width = Some(px(20.0).into()),
        "w-7.5" => style.size.width = Some(px(30.0).into()),
        "w-25" => style.size.width = Some(px(100.0).into()),
        _ => panic!("unexpected style {token}"),
    });
    let panes = cx
        .update(|app| AxisPanes::mount(AxisPanesProps::new(), &scope, app))
        .ok()
        .unwrap();
    let samples = Rc::new(RefCell::new(Vec::<(String, f64, f64)>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&panes, move |_, event: &AxisPanesSignal, _| {
            let AxisPanesSignal::dragged(sample) = event;
            let phase = sample.phase.to_string();
            log.borrow_mut()
                .push((phase, sample.originIndex, sample.totalX));
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![panes.clone().into()],
        hidden: false,
    });
    cx.run_until_parked();
    // The panes together are 50 px wide.
    for (from, origin) in [(10.0, 0.0), (30.0, 1.0), (70.0, -1.0)] {
        samples.borrow_mut().clear();
        let to = point(px(from + 25.0), px(10.0));
        send_down(cx, window, point(px(from), px(10.0)), MouseButton::Left);
        send_move(cx, window, to, Some(MouseButton::Left));
        send_up(cx, window, to, MouseButton::Left);
        let seen: Vec<_> = samples
            .borrow()
            .iter()
            .map(|(phase, origin, total)| (phase.clone(), *origin, *total))
            .collect();
        assert_eq!(
            seen,
            [
                ("start".to_string(), origin, 0.0),
                ("move".to_string(), origin, 0.5),
                ("end".to_string(), origin, 0.5),
            ]
        );
    }
}
