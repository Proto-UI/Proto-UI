use generated_gpui_consumer::native_inputs::{
    ContextScope, NativeInputs, NativeInputsProps, NativeInputsSignal, SAMPLE,
};
use gpui::{
    div, point, prelude::*, px, AnyView, InputEvent, KeyDownEvent, KeyUpEvent, Keystroke,
    Modifiers, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, TestAppContext, Window,
};
use std::{cell::RefCell, rc::Rc};

struct Surface {
    view: Option<AnyView>,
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
        owner.set_appearance(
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
    let outcome = window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: outside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        outcome.default_prevented,
        "all global deadline predicates use entry state before any global actions"
    );
    assert_eq!(
        &*log.borrow(),
        &["pointer.move", "mouse:none", "pointer.move", "mouse:none"]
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
        div().size_full().children(self.view.clone())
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
        owner.set_appearance(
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
    owner.update(cx, |owner, cx| owner.actions(cx).enable());
    let outcome = window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: inside,
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        outcome.default_prevented,
        "response reads eligible=true before the first registration disables it"
    );
    assert!(!owner.read_with(cx, |owner, _| owner.projection().eligible()));
    assert_eq!(
        &*log.borrow(),
        &["pointer.move", "mouse:none", "pointer.move", "mouse:none"],
        "separate registrations are delivered independently"
    );
    log.borrow_mut().clear();
    let outcome = window
        .update(cx, |_, window, app| {
            window.dispatch_event(
                MouseMoveEvent {
                    position: inside,
                    pressed_button: Some(MouseButton::Left),
                    ..Default::default()
                }
                .to_platform_input(),
                app,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert!(
        !outcome.default_prevented,
        "the next native input uses the new committed snapshot"
    );
    assert_eq!(
        &*log.borrow(),
        &[
            "pointer.move",
            "mouse:active",
            "pointer.move",
            "mouse:active"
        ]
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
    assert!(log
        .borrow()
        .windows(2)
        .any(|entries| entries == ["pointer.up", "mouse:unknown"]));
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
