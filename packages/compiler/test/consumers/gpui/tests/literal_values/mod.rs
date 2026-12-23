//! A type with one text as its only value is a unit struct that reads as its text.
use generated_gpui_consumer::literal_values::{
    ContextScope, TonePicker, TonePickerProps, TonePickerSignal, ToneValue, TONE,
};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::ValueOutcome;
use std::{cell::RefCell, rc::Rc};

#[gpui::test]
fn a_literal_type_reaches_states_events_context_and_results(cx: &mut TestAppContext) {
    let scope = ContextScope::default();
    let picker = cx.update(|app| TonePicker::mount(TonePickerProps::new(), &scope, app));
    let picker = picker.ok().unwrap();
    let heard = Rc::new(RefCell::new(Vec::new()));
    let out = heard.clone();
    let _listener = cx.update(|app| {
        app.subscribe(&picker, move |_, TonePickerSignal::picked(tone), _| {
            out.borrow_mut().push(tone.as_str());
        })
    });
    picker.read_with(cx, |picker, _| {
        let shown = picker.projection();
        assert_eq!(
            (shown.tone().as_str(), shown.fixed().as_str()),
            ("warm", "warm")
        );
        assert_eq!((shown.label(), shown.paint().kind()), ("warm", "none"));
        assert!(shown.warm());
    });
    let result = picker.update(cx, |picker, cx| {
        picker.actions(cx).pick(ToneValue::default())
    });
    assert!(matches!(result, ValueOutcome::Committed(tone) if tone == "warm"));
    picker.read_with(cx, |picker, _| {
        let shown = picker.projection();
        assert_eq!(shown.label(), "very warm");
        assert_eq!(shown.paint().as_flat().unwrap().tone.as_str(), "warm");
    });
    assert_eq!(*heard.borrow(), ["warm"]);
    let provider = cx.update(|app| app.new(|_| TONE.provider(ToneValue::default())));
    provider.update(cx, |provider, cx| {
        provider.publish(picker.read(cx).projection().tone(), cx)
    });
}
