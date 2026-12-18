use generated_gpui_consumer::{
    keyed_loader::KeyedFiles,
    observer_probe::{ContextScope, ObserverProbe, ObserverProbeProps, ObserverProbeSignal, LEVEL},
    observer_task::{
        CapturedPair, CapturedPairProps, CapturedPairSignal, ContextScope as TaskScope,
    },
};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::{owned_tasks::TaskOutcome, ActionOutcome};
use std::{cell::RefCell, rc::Rc};

type Log = Rc<RefCell<Vec<String>>>;

fn observe(cx: &TestAppContext, owner: &gpui::Entity<ObserverProbe>) -> (Log, gpui::Subscription) {
    let log = Log::default();
    let out = log.clone();
    let lease = cx.update(|app| {
        app.subscribe(owner, move |source, event: &ObserverProbeSignal, app| {
            let projection = source.read(app).projection();
            out.borrow_mut().push(match event {
                ObserverProbeSignal::entry(value) => value.clone(),
                ObserverProbeSignal::sample(value) => {
                    assert_eq!(
                        (value.left, value.right),
                        (projection.left(), projection.right())
                    );
                    format!("sample:{}/{}", value.left, value.right)
                }
                ObserverProbeSignal::request(value) => format!("request:{value}"),
            });
        })
    });
    (log, lease)
}

#[gpui::test]
fn state_observers_follow_effects_and_ignore_failed_or_equal_publications(cx: &mut TestAppContext) {
    let provider = cx.new(|_| LEVEL.provider(0.));
    let scope = ContextScope::default().with(LEVEL, provider);
    let owner = cx
        .update(|app| ObserverProbe::mount(ObserverProbeProps::default(), &scope, app))
        .unwrap();
    let (log, _lease) = observe(cx, &owner);
    cx.run_until_parked();
    assert!(
        log.borrow().is_empty(),
        "initial values only establish baselines"
    );
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).publish(1.)),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["first", "second", "sample:1/2", "shape"]);
    log.borrow_mut().clear();
    owner.update(cx, |owner, cx| owner.actions(cx).publish(2.));
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &["first", "second", "sample:2/3"],
        "equal composite derivations stay quiet"
    );
    log.borrow_mut().clear();
    owner.update(cx, |owner, cx| owner.actions(cx).restore());
    assert!(matches!(
        owner.update(cx, |owner, cx| owner.actions(cx).discard()),
        ActionOutcome::Failed(_)
    ));
    cx.run_until_parked();
    assert!(log.borrow().is_empty());
    owner.read_with(cx, |owner, _| {
        assert_eq!(
            (owner.projection().left(), owner.projection().right()),
            (2., 3.)
        )
    });
}

#[gpui::test]
fn input_and_context_observers_keep_committed_baselines_across_rebinding(cx: &mut TestAppContext) {
    let provider = cx.new(|_| LEVEL.provider(0.));
    let scope = ContextScope::default().with(LEVEL, provider.clone());
    let owner = cx
        .update(|app| {
            ObserverProbe::mount(
                ObserverProbeProps {
                    active: Some(false),
                    ..Default::default()
                },
                &scope,
                app,
            )
        })
        .unwrap();
    let (log, _lease) = observe(cx, &owner);
    provider.update(cx, |value, cx| value.publish(1., cx));
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["busy"]);
    provider.update(cx, |value, cx| value.publish(2., cx));
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["busy"]);
    let replacement = cx.new(|_| LEVEL.provider(2.));
    owner
        .update(cx, |owner, cx| {
            owner.rebind(&scope.with(LEVEL, replacement.clone()), cx)
        })
        .unwrap();
    provider.update(cx, |value, cx| value.publish(0., cx));
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &["busy"],
        "equal rebinding detaches the old provider without an observation"
    );
    replacement.update(cx, |value, cx| value.publish(0., cx));
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["busy", "quiet"]);
    log.borrow_mut().clear();
    owner
        .update(cx, |owner, cx| {
            owner.set_props(
                ObserverProbeProps {
                    disabled: true,
                    active: Some(true),
                    ..Default::default()
                },
                cx,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &["active", "disabled"],
        "registrations run once in declaration order"
    );
    log.borrow_mut().clear();
    owner
        .update(cx, |owner, cx| {
            owner.set_props(
                ObserverProbeProps {
                    disabled: true,
                    active: Some(true),
                    ..Default::default()
                },
                cx,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert!(log.borrow().is_empty());
}

#[gpui::test]
fn observer_segments_follow_implicit_reentry_after_all_commit_effects(cx: &mut TestAppContext) {
    let provider = cx.new(|_| LEVEL.provider(1.));
    let scope = ContextScope::default().with(LEVEL, provider);
    let owner = cx
        .update(|app| ObserverProbe::mount(ObserverProbeProps::default(), &scope, app))
        .unwrap();
    let (log, _lease) = observe(cx, &owner);
    let _request = cx.update(|app| {
        app.subscribe(&owner, move |source, event: &ObserverProbeSignal, app| {
            if matches!(event, ObserverProbeSignal::entry(value) if value == "first") {
                assert_eq!(
                    source.update(app, |owner, cx| owner.actions(cx).activate()),
                    ActionOutcome::Queued
                );
                assert!(!source.read(app).projection().active());
            }
        })
    });
    owner.update(cx, |owner, cx| owner.actions(cx).publish(1.));
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &[
            "first",
            "second",
            "sample:1/2",
            "shape",
            "request:true",
            "active"
        ]
    );
}

#[gpui::test]
fn later_native_submissions_cannot_overtake_reserved_change_observers(cx: &mut TestAppContext) {
    let provider = cx.new(|_| LEVEL.provider(1.));
    let scope = ContextScope::default().with(LEVEL, provider);
    let owner = cx
        .update(|app| ObserverProbe::mount(ObserverProbeProps::default(), &scope, app))
        .unwrap();
    let (log, _lease) = observe(cx, &owner);
    owner.update(cx, |owner, cx| {
        assert_eq!(owner.actions(cx).publish(1.), ActionOutcome::Committed);
        assert_eq!(owner.actions(cx).publish(2.), ActionOutcome::Queued);
    });
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &[
            "first",
            "second",
            "sample:1/2",
            "shape",
            "first",
            "second",
            "sample:2/3"
        ]
    );
}

#[gpui::test]
fn task_segments_publish_one_observation_at_each_await(cx: &mut TestAppContext) {
    let files = KeyedFiles::default();
    cx.set_global(files.clone());
    let owner = cx
        .update(|app| CapturedPair::mount(CapturedPairProps::default(), &TaskScope::default(), app))
        .unwrap();
    let log = Log::default();
    let out = log.clone();
    let _lease = cx.update(|app| {
        app.subscribe(&owner, move |_, event: &CapturedPairSignal, _| {
            let CapturedPairSignal::snapshot(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    owner.update(cx, |owner, cx| {
        owner.actions(cx).begin("left".into(), "right".into())
    });
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:"]);
    let handle = owner
        .read_with(cx, |owner, _| owner.tasks().capture())
        .unwrap();
    files.requests_for("A").pop().unwrap().deliver("old");
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:", "left:right"]);
    files.requests_for("B").pop().unwrap().deliver("original");
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:", "left:right"]);
    assert_eq!(handle.outcome(), Some(&TaskOutcome::Completed(())));
}

#[gpui::test]
fn observed_task_unmount_cancels_queued_publication(cx: &mut TestAppContext) {
    let files = KeyedFiles::default();
    cx.set_global(files.clone());
    let owner = cx
        .update(|app| CapturedPair::mount(CapturedPairProps::default(), &TaskScope::default(), app))
        .unwrap();
    let log = Log::default();
    let out = log.clone();
    let _lease = cx.update(|app| {
        app.subscribe(&owner, move |_, event: &CapturedPairSignal, _| {
            let CapturedPairSignal::snapshot(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    owner.update(cx, |owner, cx| {
        owner.actions(cx).begin("left".into(), "right".into())
    });
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:"]);
    let handle = owner
        .read_with(cx, |owner, _| owner.tasks().capture())
        .unwrap();
    let weak = owner.downgrade();
    drop(owner);
    cx.update(|_| {});
    cx.run_until_parked();
    assert!(weak.upgrade().is_none(), "the owner is released after its task retires");
    assert_eq!(handle.outcome(), Some(&TaskOutcome::OwnerEnded));
    files.requests_for("A").pop().unwrap().deliver("old");
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:"], "an unmounted observation task cannot publish a late snapshot");
}

#[gpui::test]
fn observed_task_cancel_suppresses_the_next_segment(cx: &mut TestAppContext) {
    let files = KeyedFiles::default();
    cx.set_global(files.clone());
    let owner = cx
        .update(|app| CapturedPair::mount(CapturedPairProps::default(), &TaskScope::default(), app))
        .unwrap();
    let log = Log::default();
    let out = log.clone();
    let _lease = cx.update(|app| {
        app.subscribe(&owner, move |_, event: &CapturedPairSignal, _| {
            let CapturedPairSignal::snapshot(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    owner.update(cx, |owner, cx| {
        owner.actions(cx).begin("left".into(), "right".into())
    });
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:"]);
    let handle = owner
        .read_with(cx, |owner, _| owner.tasks().capture())
        .unwrap();
    assert!(handle.cancel(), "the active observation task can be cancelled");
    cx.run_until_parked();
    assert_eq!(handle.outcome(), Some(&TaskOutcome::Cancelled));
    files.requests_for("A").pop().unwrap().deliver("old");
    cx.run_until_parked();
    assert_eq!(&*log.borrow(), &["left:"], "a cancelled observation task cannot publish its next segment");
}
