use generated_gpui_consumer::{
    captured_pair::{CapturedPair, CapturedPairProps, ContextScope},
    keyed_loader::KeyedFiles,
};
use gpui::TestAppContext;
use proto_ui_gpui_support::{owned_tasks::TaskOutcome, ActionOutcome};

#[gpui::test]
fn distinct_parameters_survive_two_awaits(cx: &mut TestAppContext) {
    let files = KeyedFiles::default();
    cx.set_global(files.clone());
    let owner = cx.update(|app| {
        CapturedPair::mount(CapturedPairProps::default(), &ContextScope::default(), app)
    }).unwrap();
    assert_eq!(owner.update(cx, |view, cx| {
        view.actions(cx).begin("left".to_owned(), "right".to_owned())
    }), ActionOutcome::Committed);
    cx.run_until_parked();
    let task = owner.read_with(cx, |view, _| view.tasks().capture()).unwrap();
    files.requests_for("A").pop().unwrap().deliver("old");
    cx.run_until_parked();
    files.requests_for("B").pop().unwrap().deliver("original");
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        assert_eq!(view.projection().first(), "left");
        assert_eq!(view.projection().second(), "right");
    });
    assert_eq!(task.outcome(), Some(&TaskOutcome::Completed(())));
}
