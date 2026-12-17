//! Staged writes and re-entry on the native DynamicSelection program: a failed entry publishes
//! none of its staged writes or signals, and an entry requested while a publication is being
//! delivered waits behind it, then reports its failure from the queue.
use generated_gpui_consumer::dynamic_selection::{
    DynamicSelection, DynamicSelectionProps, DynamicSelectionSignal,
};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::{ActionOutcome, SegmentFailure, ValueOutcome};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

#[gpui::test]
fn a_failed_entry_publishes_nothing_and_a_reentrant_request_waits_for_the_publication(
    cx: &mut TestAppContext,
) {
    let owner = cx.new(|_| DynamicSelection::new(DynamicSelectionProps::default()));
    let log = Rc::new(RefCell::new(Vec::<String>::new()));
    let repaints = Rc::new(Cell::new(0));
    let (requests, failures, paints) = (log.clone(), log.clone(), repaints.clone());
    let _requests = cx.update(|app| {
        app.subscribe(&owner, move |owner, event: &DynamicSelectionSignal, app| {
            let DynamicSelectionSignal::request(text) = event;
            requests.borrow_mut().push(format!("request {text}"));
            if text == "next" {
                let outcome = owner.update(app, |owner, cx| owner.actions(cx).discard());
                requests.borrow_mut().push(format!("discard {outcome:?}"));
            }
        })
    });
    let _failures = cx.update(|app| {
        app.subscribe(&owner, move |owner, failure: &SegmentFailure, app| {
            let current = owner.read(app).projection().current().to_owned();
            failures
                .borrow_mut()
                .push(format!("failed {} at {current}", failure.reason));
        })
    });
    let _paints = cx.update(|app| app.observe(&owner, move |_, _| paints.set(paints.get() + 1)));
    let current = |cx: &mut TestAppContext| {
        owner.read_with(cx, |owner, _| owner.projection().current().to_owned())
    };

    // Direct failure: the staged "unpublished" write and its request signal are discarded.
    let failed = owner.update(cx, |owner, cx| owner.actions(cx).discard());
    assert!(matches!(failed, ActionOutcome::Failed(f) if f.reason == "selection-refused"));
    cx.run_until_parked();
    assert_eq!(current(cx), "initial");
    assert!(log.borrow().is_empty(), "{:?}", log.borrow());
    assert_eq!(repaints.get(), 0);

    // The request is delivered after the commit; the discard it asks for is queued behind that
    // publication and fails from the queue without touching the accepted value.
    let chosen = owner.update(cx, |owner, cx| owner.actions(cx).choose("next".into()));
    assert!(matches!(chosen, ValueOutcome::Committed(ref label) if label == "initial"));
    cx.run_until_parked();
    assert_eq!(
        &*log.borrow(),
        &[
            "request next",
            "discard Queued",
            "failed selection-refused at initial"
        ]
    );
    assert_eq!(current(cx), "initial");
    assert_eq!(repaints.get(), 0);

    // An accepted input still publishes and repaints through the same queue.
    let accepted = owner.update(cx, |owner, cx| {
        owner.set_props(
            DynamicSelectionProps {
                selection: Some("chosen".into()),
            },
            cx,
        )
    });
    assert_eq!(accepted, ActionOutcome::Committed);
    cx.run_until_parked();
    assert_eq!(current(cx), "chosen");
    assert_eq!(repaints.get(), 1);

    // Once every publication has been delivered, an entry runs directly again.
    let settled = owner.update(cx, |owner, cx| owner.actions(cx).discard());
    assert!(matches!(settled, ActionOutcome::Failed(_)), "{settled:?}");
    assert_eq!(current(cx), "chosen");
}
