use generated_gpui_consumer::lifecycle_probe::{
    ContextScope, LEVEL, LifecycleProbe, LifecycleProbeProps, LifecycleProbeSignal,
};
use gpui::{AnyView, Entity, TestAppContext, Window, WindowHandle, div, prelude::*};
use proto_ui_gpui_support::{
    ActionOutcome,
    view_epoch::{ViewEpoch, view_epoch_with_hooks},
};
use std::{cell::RefCell, rc::Rc};

struct Surface {
    view: Option<AnyView>,
    hidden: bool,
    slot: &'static str,
}
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let root = div().size_full();
        let root = if self.hidden { root.hidden() } else { root };
        root.child(div().id(self.slot).children(self.view.clone()))
    }
}
fn place(
    window: WindowHandle<Surface>,
    cx: &mut TestAppContext,
    view: Option<AnyView>,
    hidden: bool,
    slot: &'static str,
) {
    window
        .update(cx, |surface, _, cx| {
            surface.view = view;
            surface.hidden = hidden;
            surface.slot = slot;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
}
fn press(owner: &Entity<LifecycleProbe>, cx: &mut TestAppContext) {
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).press()),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    assert!(owner.read_with(cx, |owner, _| owner.projection().pressed()));
}

#[gpui::test]
fn view_epochs_cleanup_detach_and_remount_without_recreation_or_move_cleanup(
    cx: &mut TestAppContext,
) {
    let level = cx.new(|_| LEVEL.provider(1.));
    let scope = ContextScope::default().with(LEVEL, level);
    let owner = cx
        .update(|app| LifecycleProbe::mount(LifecycleProbeProps::default(), &scope, app))
        .unwrap();
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |source, event, app| {
            if let LifecycleProbeSignal::entry(value) = event {
                if value == "clean" {
                    assert!(!source.read(app).projection().pressed());
                }
                out.borrow_mut().push(value.clone());
            }
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(owner.clone().into()),
        hidden: false,
        slot: "left",
    });
    cx.run_until_parked();
    assert_eq!(
        owner.read_with(cx, |owner, _| owner.projection().births()),
        1.
    );
    assert!(log.borrow().is_empty());
    press(&owner, cx);
    place(window, cx, Some(owner.clone().into()), true, "left");
    assert!(
        log.borrow().is_empty(),
        "visibility does not end a mounted epoch"
    );
    place(window, cx, Some(owner.clone().into()), false, "right");
    assert!(
        log.borrow().is_empty(),
        "moving the retained entity does not end an epoch"
    );
    place(window, cx, None, false, "right");
    assert_eq!(&*log.borrow(), &["clean", "after clean", "busy"]);
    assert!(!owner.read_with(cx, |owner, _| owner.projection().pressed()));
    log.borrow_mut().clear();
    press(&owner, cx);
    place(window, cx, Some(owner.clone().into()), false, "left");
    assert!(
        log.borrow().is_empty(),
        "physical remount preserves creation identity"
    );
    assert_eq!(
        owner.read_with(cx, |owner, _| owner.projection().births()),
        1.
    );
    let weak = owner.downgrade();
    drop(owner);
    place(window, cx, None, false, "left");
    assert_eq!(
        &*log.borrow(),
        &["clean", "after clean", "busy"],
        "last native reference keeps the owner alive through all cleanup callbacks"
    );
    assert!(weak.upgrade().is_none());
}

#[gpui::test]
fn keyed_retirement_runs_cleanup_after_parent_effects_before_withdrawing_context(
    cx: &mut TestAppContext,
) {
    use generated_gpui_consumer::lifecycle_tree::{
        ContextScope, LEVEL, LifecycleProbe, LifecycleProbeSignal, LifecycleTree,
        LifecycleTreeProps, LifecycleTreeSignal,
    };
    let children = Rc::new(RefCell::new(Vec::new()));
    let births = children.clone();
    let _births = cx.update(|app| {
        app.observe_new::<LifecycleProbe>(move |_, _, cx| births.borrow_mut().push(cx.entity()))
    });
    let level = cx.new(|_| LEVEL.provider(1.));
    let scope = ContextScope::default().with(LEVEL, level.clone());
    let owner = cx
        .update(|app| LifecycleTree::mount(LifecycleTreeProps::default(), &scope, app))
        .unwrap();
    let old = children.borrow_mut().remove(0);
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _child = cx.update(|app| {
        app.subscribe(&old, move |source, event, app| {
            if let LifecycleProbeSignal::entry(value) = event {
                out.borrow_mut().push(value.clone());
                if value == "clean" {
                    assert_eq!(
                        source.update(app, |owner, cx| owner.actions(cx).press()),
                        ActionOutcome::Disposed
                    );
                }
            }
        })
    });
    let out = log.clone();
    let _parent = cx.update(|app| {
        app.subscribe(&owner, move |_, event, _| {
            let LifecycleTreeSignal::entry(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        view: Some(owner.clone().into()),
        hidden: false,
        slot: "root",
    });
    cx.run_until_parked();
    old.update(cx, |owner, cx| owner.actions(cx).press());
    log.borrow_mut().clear();
    cx.update(|app| {
        old.update(app, |owner, cx| owner.actions(cx).publish(1.));
        owner.update(app, |owner, cx| owner.actions(cx).replace("B".into()));
    });
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &[
            "first",
            "second",
            "parent first",
            "parent second",
            "clean",
            "after clean",
            "busy"
        ],
        "an earlier publication resume cannot retire the owner before its cleanup is queued"
    );
    assert!(!old.read_with(cx, |owner, _| owner.projection().pressed()));
    assert_eq!(
        old.update(cx, |owner, cx| owner.actions(cx).press()),
        ActionOutcome::Disposed
    );
    log.borrow_mut().clear();
    level.update(cx, |level, cx| level.publish(0., cx));
    cx.run_until_parked();
    assert!(
        log.borrow().is_empty(),
        "retirement withdraws Context observers after cleanup"
    );
    place(window, cx, None, false, "root");
    assert!(
        log.borrow().is_empty(),
        "outgoing frame release cannot run cleanup twice"
    );
}

struct Hooked {
    epoch: ViewEpoch,
    heard: Vec<&'static str>,
}

impl Render for Hooked {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        view_epoch_with_hooks(
            div().size_full(),
            self.epoch.clone(),
            cx.entity(),
            |view, _| view.heard.push("unmounted"),
            Some(|view, _| view.heard.push("mounted")),
            Some(|view, _| view.heard.push("updated")),
        )
    }
}

#[gpui::test]
fn a_view_hears_of_each_frame_that_it_asked_for(cx: &mut TestAppContext) {
    let owner = cx.new(|_| Hooked {
        epoch: ViewEpoch::default(),
        heard: Vec::new(),
    });
    let view: AnyView = owner.clone().into();
    let window = cx.add_window(|_, _| Surface {
        view: Some(view.clone()),
        hidden: false,
        slot: "left",
    });
    let heard = |cx: &mut TestAppContext| {
        cx.run_until_parked();
        owner.update(cx, |owner, _| std::mem::take(&mut owner.heard))
    };
    assert_eq!(heard(cx), ["mounted"]);
    // Two changes before a frame are one update.
    cx.update(|app| {
        owner.update(app, |_, cx| cx.notify());
        owner.update(app, |_, cx| cx.notify());
    });
    assert_eq!(heard(cx), ["updated"]);
    place(window, cx, Some(view.clone()), false, "left");
    assert!(heard(cx).is_empty(), "a frame that another view asked for");
    place(window, cx, None, false, "left");
    assert_eq!(heard(cx), ["unmounted"]);
    owner.update(cx, |_, cx| cx.notify());
    place(window, cx, Some(view), false, "left");
    assert_eq!(heard(cx), ["mounted"], "it begins anew");
}
