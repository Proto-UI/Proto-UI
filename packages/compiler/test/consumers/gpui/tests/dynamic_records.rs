use generated_gpui_consumer::dynamic_records::{Choices, ChoicesProps, ChoicesSignal};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::{ActionOutcome, DynamicValue, OpenRecord, ValueCompletion};
use std::{cell::RefCell, rc::Rc};

#[gpui::test]
fn ordered_record_method_completes_during_signal_delivery(cx: &mut TestAppContext) {
    let choices = cx.new(|_| Choices::new(ChoicesProps {}));
    let events = Rc::new(RefCell::new(Vec::new()));
    let received = events.clone();
    let _lease = cx.update(|app| {
        app.subscribe(&choices, move |owner, signal: &ChoicesSignal, app| {
            let ChoicesSignal::changed(value) = signal;
            let current = owner.update(app, |view, cx| view.actions(cx).read());
            assert_eq!(current, ValueCompletion::Committed(value.clone()));
            received.borrow_mut().push(value.clone());
        })
    });
    for (key, value) in [
        ("20", DynamicValue::from(vec!["first".to_string()])),
        ("3", DynamicValue::Null),
        ("20", DynamicValue::Number(-0.0)),
        ("__proto__", DynamicValue::Boolean(true)),
    ] {
        let outcome = choices.update(cx, |view, cx| view.actions(cx).put(key.into(), value));
        assert_eq!(outcome, ActionOutcome::Committed);
        cx.run_until_parked();
    }
    let invalid = DynamicValue::List(vec![true.into(), 2.0.into()]);
    let rejected = choices.update(cx, |view, cx| view.actions(cx).put("bad".into(), invalid));
    assert!(matches!(rejected, ActionOutcome::Failed(_)));
    let events = events.borrow();
    assert_eq!(events.len(), 4);
    assert_eq!(events[0].entries()[0].1, vec!["first".to_string()].into());
    let expected = OpenRecord::default()
        .with_key("20", 0.0.into())
        .with_key("3", DynamicValue::Null)
        .with_key("__proto__", true.into());
    assert_eq!(events[3].entries(), expected.entries());
    assert_eq!(
        choices.update(cx, |view, cx| view.actions(cx).read()),
        ValueCompletion::Committed(expected)
    );
    assert_eq!(
        choices.update(cx, |view, cx| view.actions(cx).clear()),
        ValueCompletion::Committed(OpenRecord::default())
    );
}
