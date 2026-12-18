//! Direct GPUI consumer of the authored Tabs panel used by the React/GPUI longitudinal trace.
//! The test records observable projections and host request outcomes; the Node test compares
//! them with the React browser trace and one independent expected sequence.

use generated_gpui_consumer::{
    async_tab_panel::{
        self as panel, AsyncTabPanel, AsyncTabPanelProps, ContextScope, TabSelectionValue,
        TAB_SELECTION,
    },
    tabs_loader::{Delivery, TabsLoader},
};
use gpui::{App, AppContext as _, Entity, TestAppContext, TestDispatcher};
use proto_ui_gpui_support::ActionOutcome;
use serde_json::{json, Value};
use std::{cell::RefCell, rc::Rc};

type AtIssue = Rc<RefCell<Vec<Value>>>;

fn panel_state(projection: &panel::AsyncTabPanelProjection) -> Value {
    let state = projection.panel();
    match state.kind() {
        "cancelled" => json!({"kind": "cancelled"}),
        "idle" => json!({"kind": "idle"}),
        "loading" => {
            let loading = state.as_loading().expect("loading state");
            json!({"kind": "loading", "requested": &loading.requested})
        }
        "ready" => {
            let ready = state.as_ready().expect("ready state");
            json!({
                "kind": "ready",
                "selected": &ready.selected,
                "text": &ready.text,
            })
        }
        "failed" => {
            let failed = state.as_failed().expect("failed state");
            json!({
                "kind": "failed",
                "selected": &failed.selected,
                "failure": {
                    "kind": failed.failure.kind.as_str(),
                    "message": &failed.failure.message,
                },
            })
        }
        "stale" => {
            let stale = state.as_stale().expect("stale state");
            json!({
                "kind": "stale",
                "requested": &stale.requested,
                "current": &stale.current,
            })
        }
        other => panic!("unexpected panel state {other}"),
    }
}

fn issue(projection: &panel::AsyncTabPanelProjection) -> Value {
    json!({"panel": panel_state(projection), "label": projection.label()})
}

fn scope(cx: &mut TestAppContext, selected: &str) -> ContextScope {
    let provider = cx.new(|_| {
        TAB_SELECTION.provider(TabSelectionValue {
            value: selected.to_owned(),
        })
    });
    ContextScope::new(|_token: &str, _style: &mut gpui::StyleRefinement| {})
        .with(TAB_SELECTION, provider)
}

fn observe_start(loader: &TabsLoader, view: &Entity<AsyncTabPanel>, at_issue: &AtIssue) {
    let weak = view.downgrade();
    let sink = at_issue.clone();
    loader.observe_next_start(move |_selected, app| {
        let view = weak.upgrade().expect("request started after panel release");
        let projection = view.read(app).projection();
        sink.borrow_mut().push(issue(&projection));
    });
}

fn snapshot(
    cx: &TestAppContext,
    view: &Entity<AsyncTabPanel>,
    loader: &TabsLoader,
    at_issue: &AtIssue,
    step: &str,
) -> Value {
    let projection = view.read_with(cx, |view, _| view.projection());
    let count = loader.call_count();
    let issues = at_issue.borrow();
    let requests = (0..count)
        .map(|index| {
            let request = loader.request(index);
            let result = match request.result() {
                None => Value::Null,
                Some(Ok(value)) => json!({"kind": "ok", "value": value}),
                Some(Err(message)) => json!({"kind": "err", "message": message}),
            };
            json!({
                "selected": request.selected(),
                "atIssue": issues.get(index).cloned().unwrap_or(Value::Null),
                "result": result,
            })
        })
        .collect::<Vec<_>>();
    json!({
        "step": step,
        "panel": panel_state(&projection),
        "label": projection.label(),
        "requests": requests,
    })
}

fn reload(view: &Entity<AsyncTabPanel>, cx: &mut TestAppContext) {
    assert_eq!(
        view.update(cx, |view, cx| view.actions(cx).reload()),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
}

#[test]
fn longitudinal_trace() {
    let mut cx = TestAppContext::build(TestDispatcher::new(0), None);
    let loader = TabsLoader::default();
    cx.update(|app: &mut App| app.set_global(loader.clone()));
    let at_issue: AtIssue = Rc::new(RefCell::new(Vec::new()));
    let mut trace = Vec::new();

    let alpha_scope = scope(&mut cx, "alpha");
    loader.plan(Delivery::Cancellable);
    let view = cx
        .update(|app| AsyncTabPanel::mount(AsyncTabPanelProps::default(), &alpha_scope, app))
        .unwrap();
    observe_start(&loader, &view, &at_issue);
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "mount"));

    let beta_scope = scope(&mut cx, "beta");
    view.update(&mut cx, |view, cx| view.rebind(&beta_scope, cx))
        .unwrap();
    cx.run_until_parked();
    trace.push(snapshot(
        &cx,
        &view,
        &loader,
        &at_issue,
        "rebound-pending",
    ));

    loader.request(0).release();
    cx.run_until_parked();
    trace.push(snapshot(
        &cx,
        &view,
        &loader,
        &at_issue,
        "stale-late-completion",
    ));

    loader.plan(Delivery::Cancellable);
    observe_start(&loader, &view, &at_issue);
    reload(&view, &mut cx);
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "loading-beta"));
    loader.request(1).release();
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "ready-beta"));

    let missing_scope = scope(&mut cx, "missing");
    view.update(&mut cx, |view, cx| view.rebind(&missing_scope, cx))
        .unwrap();
    cx.run_until_parked();
    loader.plan(Delivery::Cancellable);
    observe_start(&loader, &view, &at_issue);
    reload(&view, &mut cx);
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "loading-missing"));
    loader.request(2).release();
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "failed-business"));

    let alpha_again = scope(&mut cx, "alpha");
    view.update(&mut cx, |view, cx| view.rebind(&alpha_again, cx))
        .unwrap();
    cx.run_until_parked();
    loader.plan(Delivery::Uncancellable);
    observe_start(&loader, &view, &at_issue);
    reload(&view, &mut cx);
    let beta_again = scope(&mut cx, "beta");
    view.update(&mut cx, |view, cx| view.rebind(&beta_again, cx))
        .unwrap();
    cx.run_until_parked();
    loader.plan(Delivery::Cancellable);
    observe_start(&loader, &view, &at_issue);
    reload(&view, &mut cx);
    trace.push(snapshot(
        &cx,
        &view,
        &loader,
        &at_issue,
        "latest-superseded-loading",
    ));
    loader.request(4).release();
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "latest-ready"));
    loader.request(3).release();
    cx.run_until_parked();
    trace.push(snapshot(
        &cx,
        &view,
        &loader,
        &at_issue,
        "latest-late-ignored",
    ));

    loader.plan(Delivery::Cancellable);
    observe_start(&loader, &view, &at_issue);
    reload(&view, &mut cx);
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "loading-cancel"));
    assert_eq!(
        view.update(&mut cx, |view, cx| view.actions(cx).cancel()),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "cancelled"));
    loader.request(5).release();
    cx.run_until_parked();
    trace.push(snapshot(&cx, &view, &loader, &at_issue, "cancelled-late"));

    println!(
        "__PROTO_UI_LONGITUDINAL_TRACE__{}",
        serde_json::to_string(&trace).unwrap()
    );
    cx.quit();
}
