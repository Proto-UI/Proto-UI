use gpui::{accesskit, point, prelude::*, px, Element, Modifiers, TestAppContext, VisualTestContext};
use gpui_segment_consumer::{counter::*, ledger::*, version::*};
use proto_ui_gpui_support::ActionOutcome;
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::Rc};

fn status(outcome: ActionOutcome) -> Value {
    match outcome {
        ActionOutcome::Committed => json!(["committed"]),
        ActionOutcome::Queued => json!(["queued"]),
        ActionOutcome::Failed(failure) => json!(["failed", failure.reason]),
        ActionOutcome::Disposed => json!(["disposed"]),
    }
}

// The shared trace uses JSON integers; do not round a wrong GPUI projection to match it.
fn count(value: f64) -> u64 {
    let whole = value as u64;
    assert_eq!(value, whole as f64);
    whole
}

#[gpui::test]
fn ledger_trace(cx: &mut TestAppContext) {
    let trace: Value = serde_json::from_str(include_str!("ledger-trace.json")).unwrap();
    let input = &trace["props"];
    let mut props = LedgerProps::new(input["allowed"].as_str().unwrap().into(), input["next"].as_str().unwrap().into(),
        input["locked"].as_bool().unwrap(), input["initial"].as_str().unwrap().into());
    let tokens = Rc::new(RefCell::new(Vec::new()));
    let rendered = tokens.clone();
    let window = cx.add_window(|_, _| Ledger::new(props.clone(), move |token, style| {
        rendered.borrow_mut().push(token.to_owned());
        style.size.width = Some(px(100.).into());
        style.size.height = Some(px(30.).into());
    }));
    let owner = window.root(cx).unwrap();
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let events = Rc::new(RefCell::new(Vec::new()));
    let observed = events.clone();
    let reenter = Rc::new(Cell::new(false));
    let nested = reenter.clone();
    let _listener = ui.cx.update(|app| app.subscribe(&owner, move |source, signal: &LedgerSignal, app| {
        let LedgerSignal::changed(payload) = signal else { panic!("unexpected audit"); };
        let projection = source.read(app).projection();
        observed.borrow_mut().push(json!(["changed", payload, projection.value(), count(projection.count())]));
        if nested.replace(false) {
            let call = source.update(app, |view, cx| view.actions(cx).silent());
            observed.borrow_mut().push(json!(["nested", status(call)[0], count(source.read(app).projection().count())]));
        }
    }));
    let steps = trace["steps"].as_array().unwrap();
    let samples = trace["expected"].as_array().unwrap();
    assert_eq!(steps.len(), samples.len());
    for (step, expected) in steps.iter().zip(samples) {
        let result = match step[0].as_str().unwrap() {
            "props" => {
                if let Some(next) = step[1]["next"].as_str() { props.next = next.into(); }
                if let Some(locked) = step[1]["locked"].as_bool() { props.locked = locked; }
                owner.update(&mut ui, |view, cx| view.set_props(props.clone(), cx));
                None
            }
            "call" => Some(owner.update(&mut ui, |view, cx| {
                let mut actions = view.actions(cx);
                match step[1].as_str().unwrap() {
                    "apply" => actions.apply(), "reset" => actions.reset(), "silent" => actions.silent(),
                    "bump" => actions.bump(), "guarded" => actions.guarded(),
                    "rename" => actions.rename(step[2].as_str().unwrap().into()),
                    other => panic!("unknown action {other}"),
                }
            })),
            "click" => { ui.simulate_click(point(px(5.), px(5.)), Modifiers::default()); None }
            "reenter" => { reenter.set(true); None }
            "snapshot" => None,
            other => panic!("unknown step {other}"),
        };
        ui.run_until_parked();
        if expected.is_null() { continue; }
        let mut sample = window.update(&mut ui.cx, |view, window, cx| {
            tokens.borrow_mut().clear();
            let element = view.render(window, cx).into_element();
            let mut button = accesskit::Node::new(element.a11y_role().unwrap());
            element.write_a11y_info(&mut button);
            let state = view.projection();
            json!({"value": state.value(), "count": count(state.count()), "events": *events.borrow(),
                "text": button.label().unwrap(), "disabled": button.is_disabled(), "tone": tokens.borrow().join(" ")})
        }).unwrap();
        if let Some(result) = result { sample["result"] = status(result); }
        assert_eq!(&sample, expected, "after {step}");
    }
}

#[gpui::test]
fn blocked_and_ordered_entries_share_the_transaction_with_their_helpers(cx: &mut TestAppContext) {
    let props = |allowed: &str| LedgerProps::new(allowed.into(), "b".into(), false, "a".into());
    let owner = cx.new(|_| Ledger::new(props("a"), |_, _| {}));
    let events = Rc::new(RefCell::new(Vec::new()));
    let delivered = events.clone();
    let _listener = cx.update(|app| app.subscribe(&owner, move |source, signal: &LedgerSignal, app| {
        let projection = source.read(app).projection();
        let payload = match signal { LedgerSignal::changed(text) => text.clone(), LedgerSignal::audit(n) => format!("audit {n}") };
        delivered.borrow_mut().push((payload, projection.value().to_owned(), projection.count()));
        if matches!(signal, LedgerSignal::changed(s) if s == "b") {
            assert_eq!(source.update(app, |v, cx| v.actions(cx).silent()), ActionOutcome::Queued);
        }
    }));
    let rejected = owner.update(cx, |view, cx| view.actions(cx).mixed());
    assert_eq!(status(rejected), json!(["failed", "not-allowed"]));
    assert!(events.borrow().is_empty());
    assert_eq!(owner.read_with(cx, |v, _| v.projection().count()), 0.);
    owner.update(cx, |view, cx| view.set_props(props("b"), cx));
    assert_eq!(owner.update(cx, |v, cx| v.actions(cx).mixed()), ActionOutcome::Committed);
    assert_eq!(owner.update(cx, |v, cx| v.actions(cx).ordered()), ActionOutcome::Committed);
    assert_eq!(*events.borrow(), vec![("first".into(), "b".into(), 2.), ("b".into(), "b".into(), 2.),
        ("b".into(), "b".into(), 4.), ("audit 4".into(), "b".into(), 4.)]);
    assert_eq!(owner.read_with(cx, |v, _| v.projection().count()), 5.);
}

#[gpui::test]
fn a_separate_direct_receiver_waits_for_both_signals(cx: &mut TestAppContext) {
    let ledger = cx.new(|_| Ledger::new(LedgerProps::new("b".into(), "b".into(), false, "a".into()), |_, _| {}));
    let counter = cx.new(|_| LocalCounter::new(LocalCounterProps { initial: 9. }));
    let version = cx.new(|_| LatchedVersion::new(LatchedVersionProps::default()));
    let failures = Rc::new(RefCell::new(Vec::new()));
    let reported = failures.clone();
    let _failures = cx.update(|app| app.subscribe(&version, move |_, failure: &proto_ui_gpui_support::SegmentFailure, _| {
        reported.borrow_mut().push(failure.reason);
    }));
    let receiver = counter.clone();
    let counts = Rc::new(RefCell::new(Vec::new()));
    let seen = counts.clone();
    let _listener = cx.update(|app| app.subscribe(&ledger, move |_, signal: &LedgerSignal, app| {
        if matches!(signal, LedgerSignal::changed(_)) {
            assert_eq!(receiver.update(app, |v, cx| v.actions(cx).increment()), ActionOutcome::Queued);
            assert_eq!(version.update(app, |v, cx| v.actions(cx).verify(1.)), ActionOutcome::Queued);
        }
        seen.borrow_mut().push(receiver.read(app).projection().count());
    }));
    assert_eq!(ledger.update(cx, |v, cx| v.actions(cx).ordered()), ActionOutcome::Committed);
    assert_eq!(*counts.borrow(), [9., 9.]);
    assert_eq!(counter.read_with(cx, |v, _| v.projection().count()), 10.);
    assert_eq!(*failures.borrow(), ["stale"]);
}

#[gpui::test]
fn direct_entries_publish_only_a_net_change_and_return_failures(cx: &mut TestAppContext) {
    let owner = cx.new(|_| LocalCounter::new(LocalCounterProps::default()));
    let notices = Rc::new(Cell::new(0));
    let seen = notices.clone();
    let _observer = cx.update(|app| app.observe(&owner, move |_, _| seen.set(seen.get() + 1)));
    owner.update(cx, |view, cx| {
        assert_eq!(view.set_props(LocalCounterProps::default(), cx), ActionOutcome::Committed);
        assert_eq!(view.actions(cx).restore(), ActionOutcome::Committed);
    });
    assert_eq!(notices.get(), 0);
    assert_eq!(owner.update(cx, |v, cx| v.actions(cx).increment()), ActionOutcome::Committed);
    assert_eq!(notices.get(), 1);
    assert_eq!(owner.read_with(cx, |v, _| v.projection().count()), 1.);
    let version = cx.new(|_| LatchedVersion::new(LatchedVersionProps::default()));
    assert_eq!(version.update(cx, |v, cx| v.actions(cx).verify(0.)), ActionOutcome::Committed);
    let rejected = version.update(cx, |v, cx| v.actions(cx).verify(-1.));
    assert_eq!(status(rejected), json!(["failed", "stale"]));
}
