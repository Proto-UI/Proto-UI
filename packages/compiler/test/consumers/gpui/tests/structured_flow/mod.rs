use generated_gpui_consumer::{
    conditional_task_flow::{
        ConditionalTaskFlow, ConditionalTaskFlowProps, ConditionalTaskFlowSignal,
        ContextScope as ConditionalScope,
    },
    keyed_loader::KeyedFiles,
    scoped_effects::{ScopedEffects, ScopedEffectsProps, ScopedEffectsSignal},
    structured_task_flow::{
        ContextScope, StructuredTaskFlow, StructuredTaskFlowProps, StructuredTaskFlowSignal,
    },
};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::{owned_tasks::TaskOutcome, ActionOutcome, ValueOutcome};
use std::{cell::RefCell, rc::Rc};

#[gpui::test]
fn helper_exit_preserves_caller_suffix_and_operand_snapshots(cx: &mut TestAppContext) {
    let owner = cx.new(|_| ScopedEffects::new(ScopedEffectsProps::default()));
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |owner, event, app| {
            let (kind, value) = match event {
                ScopedEffectsSignal::notice(value) => ("notice", *value),
                ScopedEffectsSignal::observed(value) => ("observed", *value),
            };
            out.borrow_mut()
                .push((kind, value, owner.read(app).projection().value()));
        })
    });
    for (amount, early, extra, final_value, notices) in [
        (2., true, true, 3., vec![-1., 2., 102., 3.]),
        (5., false, false, 16., vec![-1., 5., 15., 16.]),
    ] {
        assert!(matches!(
            owner.update(cx, |owner, cx| owner.actions(cx).run(amount, early, extra)),
            ValueOutcome::Committed(value) if value == final_value
        ));
        cx.run_until_parked();
        let expected: Vec<_> = notices
            .into_iter()
            .map(|value| ("notice", value, final_value))
            .chain([("observed", final_value, final_value)])
            .collect();
        assert_eq!(log.take(), expected);
        assert_eq!(
            owner.read_with(cx, |owner, _| owner.projection().value()),
            final_value
        );
    }
}

#[gpui::test]
fn converging_calls_preserve_each_branch_and_the_caller_suffix(cx: &mut TestAppContext) {
    let owner = cx
        .update(|app| {
            StructuredTaskFlow::mount(
                StructuredTaskFlowProps::default(),
                &ContextScope::default(),
                app,
            )
        })
        .unwrap();
    // Twenty inversions preserve the flag. Only the false path runs the leaf's tail.
    for (flag, expected) in [(true, "TF".repeat(10)), (false, "FT".repeat(10) + "!")] {
        assert_eq!(
            owner.update(cx, |owner, cx| owner.actions(cx).choose(flag)),
            ActionOutcome::Committed
        );
        owner.read_with(cx, |owner, _| {
            assert_eq!(owner.projection().first(), expected);
            assert_eq!(owner.projection().second(), expected);
        });
    }
}

#[gpui::test]
fn conditional_await_joins_consume_each_prepared_site_once(cx: &mut TestAppContext) {
    for wait_first in [false, true] {
        for should_fail in [false, true] {
            let files = KeyedFiles::default();
            cx.set_global(files.clone());
            let owner = cx
                .update(|app| {
                    StructuredTaskFlow::mount(
                        StructuredTaskFlowProps::default(),
                        &ContextScope::default(),
                        app,
                    )
                })
                .unwrap();
            let log = Rc::new(RefCell::new(Vec::new()));
            let out = log.clone();
            let _watch = cx.update(|app| {
                app.subscribe(&owner, move |owner, event, app| {
                    let StructuredTaskFlowSignal::snapshot(value) = event;
                    let projection = owner.read(app).projection();
                    out.borrow_mut().push((
                        value.clone(),
                        projection.first().to_owned(),
                        projection.second().to_owned(),
                    ));
                })
            });
            assert_eq!(
                owner.update(cx, |owner, cx| owner.actions(cx).begin(
                    "left".into(),
                    "right".into(),
                    wait_first,
                    should_fail,
                )),
                ActionOutcome::Committed
            );
            cx.run_until_parked();
            let task = owner
                .read_with(cx, |owner, _| owner.tasks().capture())
                .unwrap();
            let mut expected = vec![];
            if wait_first || !should_fail {
                expected.push(("left".into(), "left".into(), "".into()));
                assert_eq!(&*log.borrow(), &expected);
                assert_eq!(files.len(), 1);
                files.requests_for("A").pop().unwrap().deliver("old");
                cx.run_until_parked();
            }
            if !should_fail {
                if wait_first {
                    expected.push(("branch".into(), "left".into(), "branch".into()));
                    assert_eq!(&*log.borrow(), &expected);
                    assert_eq!(files.len(), 2);
                    files.requests_for("B").pop().unwrap().deliver("original");
                    cx.run_until_parked();
                }
                expected.push(("left/right".into(), "left".into(), "right".into()));
                assert_eq!(task.outcome(), Some(&TaskOutcome::Completed(())));
            } else {
                assert!(
                    matches!(task.outcome(), Some(TaskOutcome::Failed(failure)) if failure.reason == "rejected-flow")
                );
                assert_eq!(files.len(), usize::from(wait_first));
                owner.read_with(cx, |owner, _| {
                    assert_eq!(
                        owner.projection().first(),
                        if wait_first { "left" } else { "" }
                    );
                    assert_eq!(owner.projection().second(), "");
                });
            }
            assert_eq!(
                log.take(),
                expected,
                "wait={wait_first}, fail={should_fail}"
            );
        }
    }
}

#[gpui::test]
fn zero_operand_cancel_is_guarded_and_failed_work_does_not_cancel(cx: &mut TestAppContext) {
    let files = KeyedFiles::default();
    cx.set_global(files.clone());
    let owner = cx
        .update(|app| {
            StructuredTaskFlow::mount(
                StructuredTaskFlowProps::default(),
                &ContextScope::default(),
                app,
            )
        })
        .unwrap();
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).begin(
            "left".into(),
            "right".into(),
            false,
            false,
        )),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    let task = owner
        .read_with(cx, |owner, _| owner.tasks().capture())
        .unwrap();
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).cancel(false, false)),
        ActionOutcome::Committed
    );
    assert!(matches!(
        owner.update(cx, |owner, cx| owner.actions(cx).cancel(true, true)),
        ActionOutcome::Failed(_)
    ));
    cx.run_until_parked();
    assert_eq!(task.outcome(), None);
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).cancel(true, false)),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    assert_eq!(task.outcome(), Some(&TaskOutcome::Cancelled));
    files.requests_for("A").pop().unwrap().deliver("old");
    cx.run_until_parked();
    owner.read_with(cx, |owner, _| {
        assert_eq!(owner.projection().first(), "left");
        assert_eq!(owner.projection().second(), "");
    });
}

#[gpui::test]
fn nested_joins_preserve_pending_values_without_early_publication(cx: &mut TestAppContext) {
    for outer in [false, true] {
        for inner in [false, true] {
            for should_fail in [false, true] {
                let files = KeyedFiles::default();
                cx.set_global(files.clone());
                let owner = cx
                    .update(|app| {
                        ConditionalTaskFlow::mount(
                            ConditionalTaskFlowProps::default(),
                            &ConditionalScope::default(),
                            app,
                        )
                    })
                    .unwrap();
                let log = Rc::new(RefCell::new(Vec::new()));
                let out = log.clone();
                let _watch = cx.update(|app| {
                    app.subscribe(&owner, move |owner, event, app| {
                        let ConditionalTaskFlowSignal::snapshot(value) = event;
                        let projection = owner.read(app).projection();
                        out.borrow_mut().push((
                            value.clone(),
                            projection.first().to_owned(),
                            projection.second().to_owned(),
                        ));
                    })
                });
                assert_eq!(
                    owner.update(cx, |owner, cx| owner.actions(cx).begin(
                        "left".into(),
                        "right".into(),
                        outer,
                        should_fail,
                        inner,
                    )),
                    ActionOutcome::Committed
                );
                cx.run_until_parked();
                let task = owner
                    .read_with(cx, |owner, _| owner.tasks().capture())
                    .unwrap();
                let mut expected = Vec::new();
                let final_value;
                if outer && inner {
                    expected.push(("left".to_owned(), "left".to_owned(), String::new()));
                    assert_eq!(&*log.borrow(), &expected);
                    for step in 0..4 {
                        assert_eq!(files.len(), step + 1, "one source await runs at each step");
                        let (id, revision) = if step == 0 {
                            ("A", "old")
                        } else {
                            ("B", "original")
                        };
                        files.requests_for(id).pop().unwrap().deliver(revision);
                        cx.run_until_parked();
                        let committed_step = if should_fail && step == 3 { 2 } else { step };
                        let text = if committed_step == 0 {
                            "Obsolete amber record"
                        } else {
                            "Blue retained file"
                        };
                        let state = format!("{text}:{committed_step}:inner");
                        owner.read_with(cx, |owner, _| {
                            assert_eq!(owner.projection().first(), state);
                            assert_eq!(owner.projection().second(), state);
                        });
                    }
                    final_value = "Blue retained file:3:inner".to_owned();
                } else {
                    assert_eq!(files.len(), 0, "a skipped branch must not start a command");
                    final_value = (0..4).fold("left".to_owned(), |value, step| {
                        format!("{value}:{step}{}", if outer { ":inner" } else { "" })
                    });
                    owner.read_with(cx, |owner, _| {
                        let expected = if should_fail {
                            ""
                        } else {
                            final_value.as_str()
                        };
                        assert_eq!(owner.projection().first(), expected);
                        assert_eq!(owner.projection().second(), expected);
                    });
                    if !should_fail {
                        expected.push(("left".into(), final_value.clone(), final_value.clone()));
                    }
                }
                if should_fail {
                    assert!(
                        matches!(task.outcome(), Some(TaskOutcome::Failed(failure)) if failure.reason == "rejected-flow")
                    );
                } else {
                    assert_eq!(task.outcome(), Some(&TaskOutcome::Completed(())));
                    expected.push((final_value.clone(), final_value.clone(), final_value));
                }
                assert_eq!(
                    log.take(),
                    expected,
                    "outer={outer}, inner={inner}, fail={should_fail}"
                );
            }
        }
    }
}
