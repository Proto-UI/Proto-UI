use generated_gpui_consumer::native_inputs::{
    ContextScope, NativeInputs, NativeInputsProps, NativeInputsSignal, SAMPLE,
};
use gpui::{
    AnyView, InputEvent, KeyDownEvent, KeyUpEvent, Keystroke, Modifiers, MouseButton,
    MouseDownEvent, MouseMoveEvent, MouseUpEvent, TestAppContext, Window, div, point, prelude::*,
    px,
};
use std::{cell::RefCell, rc::Rc};

struct Surface {
    view: Option<AnyView>,
}
fn check_moves(
    cx: &mut TestAppContext,
    window: gpui::WindowHandle<Surface>,
    position: gpui::Point<gpui::Pixels>,
    log: &RefCell<Vec<String>>,
    enable: impl Fn(&mut TestAppContext),
    eligible: impl Fn(&mut TestAppContext) -> bool,
) {
    for pressed_button in [None, Some(MouseButton::Left)] {
        enable(cx);
        let buttons = if pressed_button.is_some() {
            "mouse:active"
        } else {
            "mouse:none"
        };
        for entry in [true, false] {
            assert_eq!(eligible(cx), entry);
            log.borrow_mut().clear();
            let outcome = window
                .update(cx, |_, window, app| {
                    window.dispatch_event(
                        MouseMoveEvent {
                            position,
                            pressed_button,
                            ..Default::default()
                        }
                        .to_platform_input(),
                        app,
                    )
                })
                .unwrap();
            cx.run_until_parked();
            // Idle cancels only when enabled. Active cancels only when disabled.
            assert_eq!(
                outcome.default_prevented,
                entry == pressed_button.is_none(),
                "entry={entry}, {buttons}: all predicates precede the first disable"
            );
            assert_eq!(
                &*log.borrow(),
                &[
                    "eligible:false",
                    "pointer.move",
                    buttons,
                    "eligible:true",
                    "eligible:false",
                    "pointer.move",
                    buttons,
                ],
                "every registration publishes in order, including duplicate pointer deliveries"
            );
            assert!(!eligible(cx));
        }
    }
}

#[gpui::test]
fn global_pointer_input_observes_its_window_outside_the_root_and_retires_with_the_view(
    cx: &mut TestAppContext,
) {
    use generated_gpui_consumer::native_global_inputs::{
        ContextScope, NativeGlobalInputs, NativeGlobalInputsProps, NativeGlobalInputsSignal, SAMPLE,
    };
    let sample = cx.new(|_| SAMPLE.provider("window".into()));
    let scope = ContextScope::default().with(SAMPLE, sample);
    let owner = cx
        .update(|app| NativeGlobalInputs::mount(NativeGlobalInputsProps::default(), &scope, app))
        .unwrap();
    owner.update(cx, |owner, cx| {
        owner.set_style_projection(
            |_, style| {
                style.size.width = Some(px(140.).into());
                style.size.height = Some(px(40.).into());
            },
            cx,
        )
    });
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |_, signal, _| match signal {
            NativeGlobalInputsSignal::point(value) => out
                .borrow_mut()
                .push(format!("{}:{}", value.pointerType, value.pointerButtons)),
            NativeGlobalInputsSignal::entry(value) => out.borrow_mut().push(value.clone()),
            NativeGlobalInputsSignal::eligibility(value) => {
                out.borrow_mut().push(format!("eligible:{value}"))
            }
            _ => panic!("unsupported fact was emitted"),
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(owner.clone().into()),
    });
    let other = cx.add_window(|_, _| Surface { view: None });
    cx.run_until_parked();
    log.borrow_mut().clear();
    let outside = point(px(300.), px(100.));
    other
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: outside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        log.borrow().is_empty(),
        "global means the painted owner window, not every application window"
    );
    check_moves(
        cx,
        window,
        outside,
        &log,
        |cx| {
            owner.update(cx, |owner, cx| owner.actions(cx).enable());
        },
        |cx| owner.read_with(cx, |owner, _| owner.projection().eligible()),
    );
    log.borrow_mut().clear();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseDownEvent {
                    position: outside,
                    button: MouseButton::Right,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
            window.dispatch_event(
                MouseUpEvent {
                    position: outside,
                    button: MouseButton::Right,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &[
            "pointer.down",
            "mouse:active",
            "pointer.up",
            "mouse:unknown"
        ]
    );
    log.borrow_mut().clear();
    // A drag of something else takes the pointer from the whole window, once.
    let mut ui = gpui::VisualTestContext::from_window(window.into(), cx);
    let at = |x: f32| point(px(x), px(60.));
    ui.simulate_mouse_down(at(10.), MouseButton::Left, Modifiers::default());
    for x in [20., 30., 40.] {
        ui.simulate_mouse_move(at(x), MouseButton::Left, Modifiers::default());
    }
    let cancels = |log: &RefCell<Vec<String>>| {
        let log = log.borrow();
        log.iter()
            .filter(|entry| *entry == "pointer.cancel")
            .count()
    };
    assert_eq!(cancels(&log), 1);
    ui.simulate_mouse_up(at(40.), MouseButton::Left, Modifiers::default());
    ui.simulate_mouse_move(at(20.), None, Modifiers::default());
    assert_eq!(cancels(&log), 1);
    log.borrow_mut().clear();
    window
        .update(cx, |surface, _, cx| {
            surface.view = None;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: outside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        log.borrow().is_empty(),
        "a retained owner has no global input registration after its view detaches"
    );
}
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // The row below the view can be dragged.
        let row = div().id("row").w(px(140.)).h(px(40.));
        let row = row.on_drag((), |_, _, _, cx| cx.new(|_| gpui::Empty));
        div().size_full().children(self.view.clone()).child(row)
    }
}

#[gpui::test]
fn native_input_deadlines_use_entry_state_and_pointer_facts_are_honest(cx: &mut TestAppContext) {
    let sample = cx.new(|_| SAMPLE.provider("current".into()));
    let scope = ContextScope::default().with(SAMPLE, sample);
    let owner = cx
        .update(|app| NativeInputs::mount(NativeInputsProps::default(), &scope, app))
        .unwrap();
    owner.update(cx, |owner, cx| {
        owner.set_style_projection(
            |_, style| {
                style.size.width = Some(px(140.).into());
                style.size.height = Some(px(40.).into());
            },
            cx,
        )
    });
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |_, signal, _| match signal {
            NativeInputsSignal::point(value) => out
                .borrow_mut()
                .push(format!("{}:{}", value.pointerType, value.pointerButtons)),
            NativeInputsSignal::entry(value) => out.borrow_mut().push(value.clone()),
            NativeInputsSignal::eligibility(value) => {
                out.borrow_mut().push(format!("eligible:{value}"))
            }
            _ => panic!("unsupported fact was emitted"),
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(owner.clone().into()),
    });
    cx.run_until_parked();
    let inside = point(px(20.), px(20.));
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: inside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    log.borrow_mut().clear();
    check_moves(
        cx,
        window,
        inside,
        &log,
        |cx| {
            owner.update(cx, |owner, cx| owner.actions(cx).enable());
        },
        |cx| owner.read_with(cx, |owner, _| owner.projection().eligible()),
    );
    log.borrow_mut().clear();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseUpEvent {
                    position: inside,
                    button: MouseButton::Left,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        log.borrow()
            .windows(2)
            .any(|entries| entries == ["pointer.up", "mouse:unknown"])
    );
    log.borrow_mut().clear();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseDownEvent {
                    position: inside,
                    button: MouseButton::Left,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseUpEvent {
                    position: inside,
                    button: MouseButton::Left,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    log.borrow_mut().clear();
    let key = Keystroke::parse("a").unwrap();
    cx.update_window(window.into(), |_, window, app| {
        window.dispatch_event(
            KeyDownEvent {
                keystroke: key.clone(),
                is_held: false,
                prefer_character_input: false,
            }
            .to_platform_input(),
            app,
        );
        window.dispatch_event(KeyUpEvent { keystroke: key }.to_platform_input(), app);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["root-down", "root-up"]);
    log.borrow_mut().clear();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: point(px(180.), px(80.)),
                    modifiers: Modifiers::default(),
                    pressed_button: None,
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["pointer.leave", "unknown:none"]);
    log.borrow_mut().clear();
    window
        .update(cx, |surface, _, cx| {
            surface.view = None;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseDownEvent {
                    position: inside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            );
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        log.borrow().is_empty(),
        "detached views have no native input registrations"
    );
}

#[gpui::test]
fn rebind_preserves_single_native_key_and_pointer_dispatch(cx: &mut TestAppContext) {
    let initial = cx.new(|_| SAMPLE.provider("first".into()));
    let replacement = cx.new(|_| SAMPLE.provider("second".into()));
    let owner = cx
        .update(|app| {
            NativeInputs::mount(
                NativeInputsProps::default(),
                &ContextScope::default().with(SAMPLE, initial),
                app,
            )
        })
        .unwrap();
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |_, signal, _| {
            if let NativeInputsSignal::entry(value) = signal {
                out.borrow_mut().push(value.clone());
            }
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(owner.clone().into()),
    });
    cx.run_until_parked();

    owner
        .update(cx, |owner, cx| {
            owner.rebind(&ContextScope::default().with(SAMPLE, replacement), cx)
        })
        .unwrap();
    cx.run_until_parked();
    // Key events reach only the focused path; a pointer press focuses the
    // root (tab_index 0) exactly as in native_input_deadlines_* above.
    owner.update(cx, |owner, cx| {
        owner.set_style_projection(
            |_, style| {
                style.size.width = Some(px(140.).into());
                style.size.height = Some(px(40.).into());
            },
            cx,
        )
    });
    cx.run_until_parked();
    let inside = point(px(20.), px(20.));
    for event in [
        MouseDownEvent {
            position: inside,
            button: MouseButton::Left,
            ..Default::default()
        }
        .to_platform_input(),
        MouseUpEvent {
            position: inside,
            button: MouseButton::Left,
            ..Default::default()
        }
        .to_platform_input(),
    ] {
        window
            .update(cx, |_, window, app| {
                window.dispatch_event(event, app);
            })
            .unwrap();
    }
    cx.run_until_parked();
    // The post-rebind press dispatches each pointer entry and the click commit once.
    assert_eq!(
        &*log.borrow(),
        &["pointer.enter", "pointer.down", "commit", "pointer.up"]
    );
    log.borrow_mut().clear();

    let key = Keystroke::parse("a").unwrap();
    cx.update_window(window.into(), |_, window, app| {
        window.dispatch_event(
            KeyDownEvent {
                keystroke: key.clone(),
                is_held: false,
                prefer_character_input: false,
            }
            .to_platform_input(),
            app,
        );
        window.dispatch_event(KeyUpEvent { keystroke: key }.to_platform_input(), app);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["root-down", "root-up"]);
}

#[gpui::test]
fn performance_key_local_key_down_up_facts_and_prevent_default(cx: &mut TestAppContext) {
    use generated_gpui_consumer::performance_key::{
        PerformanceKey, PerformanceKeyProps, PerformanceKeySignal,
    };

    // portable_key preserves single-char key caps even when key_char is None (e.g. KeyUpEvent / parse).
    let parsed_a = Keystroke::parse("a").unwrap();
    assert_eq!(proto_ui_gpui_support::portable_key(&parsed_a), "a");
    let shift_a = Keystroke::parse("shift-a").unwrap();
    assert_eq!(proto_ui_gpui_support::portable_key(&shift_a), "A");
    let alt_k = Keystroke::parse("alt-k").unwrap();
    assert_eq!(proto_ui_gpui_support::portable_key(&alt_k), "k");
    let unknown = Keystroke {
        modifiers: Modifiers::default(),
        key: "unknown".into(),
        key_char: None,
    };
    assert_eq!(
        proto_ui_gpui_support::portable_key(&unknown),
        "Unidentified"
    );

    let key_view = cx.new(|cx| PerformanceKey::new(PerformanceKeyProps::default(), cx));
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&key_view, move |_, signal, _| match signal {
            PerformanceKeySignal::log(value) => out.borrow_mut().push(value.clone()),
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(key_view.clone().into()),
    });
    cx.update_window(window.into(), |_, window, app| {
        window.activate_window();
        key_view.update(app, |view, cx| view.actions(cx).focusSelf(window));
    })
    .unwrap();
    cx.run_until_parked();

    let send_down = |cx: &mut TestAppContext, spec: &'static str, is_held: bool| {
        let keystroke = Keystroke::parse(spec).unwrap();
        let outcome = cx
            .update_window(window.into(), |_, window, app| {
                window.dispatch_event(
                    KeyDownEvent {
                        keystroke,
                        is_held,
                        prefer_character_input: false,
                    }
                    .to_platform_input(),
                    app,
                )
            })
            .unwrap();
        cx.run_until_parked();
        outcome
    };
    let send_up = |cx: &mut TestAppContext, spec: &'static str| {
        let keystroke = Keystroke::parse(spec).unwrap();
        let outcome = cx
            .update_window(window.into(), |_, window, app| {
                window.dispatch_event(KeyUpEvent { keystroke }.to_platform_input(), app)
            })
            .unwrap();
        cx.run_until_parked();
        outcome
    };

    // 1. Fresh key.down on 'a' activates, disarms, and prevents default.
    let down_a = send_down(cx, "a", false);
    assert!(
        down_a.default_prevented,
        "initial 'a' key.down must call window.prevent_default()"
    );
    assert_eq!(&*log.borrow(), &["down:a:-----"]);
    key_view.read_with(cx, |view, _| {
        assert_eq!(view.projection().active(), true);
        assert_eq!(view.projection().armed(), false);
        assert_eq!(view.projection().activations(), 1.);
    });

    // 2. Held repeat key.down on 'a' reports repeat=true and skips re-activation & preventDefault.
    log.borrow_mut().clear();
    let held_a = send_down(cx, "a", true);
    assert!(
        !held_a.default_prevented,
        "held repeat must not preventDefault"
    );
    assert_eq!(&*log.borrow(), &["down:a:r----"]);
    key_view.read_with(cx, |view, _| {
        assert_eq!(view.projection().activations(), 1.)
    });

    // 3. KeyUpEvent on 'a' (key_char=None) resolves 'a', deactivates, and prevents default.
    log.borrow_mut().clear();
    let up_a = send_up(cx, "a");
    assert!(up_a.default_prevented, "'a' key.up must preventDefault");
    assert_eq!(&*log.borrow(), &["up:a:-----"]);
    key_view.read_with(cx, |view, _| assert_eq!(view.projection().active(), false));

    // 4. Multi-listener entry-state ordering on Space: first listener disarms, second predicate
    //    still observes armed==true at entry (so second predicate does not fire while armed, then
    //    does fire on the subsequent disarmed Space press).
    log.borrow_mut().clear();
    key_view.update(cx, |view, cx| {
        view.actions(cx).rearm();
    });
    cx.run_until_parked();
    let space_armed = send_down(cx, "space", false);
    assert!(space_armed.default_prevented);
    assert_eq!(&*log.borrow(), &["down: :-----", "second:disarmed"]);

    log.borrow_mut().clear();
    let space_disarmed = send_down(cx, "space", false);
    assert!(
        space_disarmed.default_prevented,
        "second preventDefault predicate must preventDefault when disarmed at entry"
    );
    assert_eq!(&*log.borrow(), &["down: :-----", "second:disarmed"]);

    // 5. Modifier booleans and non-trigger key preserve default_prevented=false.
    log.borrow_mut().clear();
    let chord = send_down(cx, "ctrl-shift-b", false);
    assert!(!chord.default_prevented);
    assert_eq!(&*log.borrow(), &["down:B:-sc--"]);

    log.borrow_mut().clear();
    let alt_meta = send_down(cx, "alt-cmd-b", false);
    assert!(!alt_meta.default_prevented);
    assert_eq!(&*log.borrow(), &["down:b:---am"]);

    // 6. blurSelf drops the root's own focus without taking focus from another view.
    cx.update_window(window.into(), |_, window, app| {
        assert!(
            window.focused(app).is_some(),
            "the root holds focus before blurSelf"
        );
        key_view.update(app, |view, cx| view.actions(cx).blurSelf(window));
    })
    .unwrap();
    cx.run_until_parked();
    cx.update_window(window.into(), |_, window, app| {
        assert!(
            window.focused(app).is_none(),
            "blurSelf drops the root's focus"
        );
    })
    .unwrap();
    let other_view = cx.new(|cx| PerformanceKey::new(PerformanceKeyProps::default(), cx));
    let other_window = cx.add_window(|_, _| Surface {
        view: Some(other_view.clone().into()),
    });
    cx.update_window(other_window.into(), |_, window, app| {
        window.activate_window();
        other_view.update(app, |view, cx| view.actions(cx).focusSelf(window));
        assert!(window.focused(app).is_some());
        key_view.update(app, |view, cx| view.actions(cx).blurSelf(window));
        assert!(
            window.focused(app).is_some(),
            "blurSelf leaves another view's focus alone"
        );
    })
    .unwrap();
    cx.run_until_parked();

    // 7. Disabled component suppresses key.down/key.up dispatch and preventDefault.
    log.borrow_mut().clear();
    key_view.update(cx, |view, cx| {
        view.set_props(PerformanceKeyProps { disabled: true }, cx);
    });
    cx.run_until_parked();
    let disabled_down = send_down(cx, "a", false);
    let disabled_up = send_up(cx, "a");
    assert!(!disabled_down.default_prevented);
    assert!(!disabled_up.default_prevented);
    assert!(log.borrow().is_empty());
}
