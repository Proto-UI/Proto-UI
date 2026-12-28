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
use serde::Deserialize;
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
                "withdrawn": request.was_withdrawn(),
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

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Input {
    Mount { selected: String },
    Rebind { selected: String },
    Reload { cancellable: bool },
    Release { request: usize },
    Cancel,
    Replace { selected: String },
}

fn mount(
    cx: &mut TestAppContext,
    loader: &TabsLoader,
    at_issue: &AtIssue,
    selected: &str,
) -> Entity<AsyncTabPanel> {
    let provider = scope(cx, selected);
    loader.plan(Delivery::Cancellable);
    let view = cx
        .update(|app| AsyncTabPanel::mount(AsyncTabPanelProps::default(), &provider, app))
        .unwrap();
    observe_start(loader, &view, at_issue);
    view
}

#[test]
fn longitudinal_trace() {
    let mut cx = TestAppContext::build(TestDispatcher::new(0), None);
    let loader = TabsLoader::default();
    cx.update(|app: &mut App| app.set_global(loader.clone()));
    let at_issue: AtIssue = Rc::new(RefCell::new(Vec::new()));
    let recording: Vec<(String, Input)> =
        serde_json::from_str(include_str!("tabs-replay.json")).unwrap();
    let mut trace = Vec::with_capacity(recording.len());
    let mut view: Option<Entity<AsyncTabPanel>> = None;
    let mut cancellable = true;

    for (step, input) in recording {
        match input {
            Input::Mount { selected } => {
                assert!(view.is_none(), "{step}: already mounted");
                view = Some(mount(&mut cx, &loader, &at_issue, &selected));
            }
            Input::Replace { selected } => {
                let old = view.take().expect("replace needs a mounted panel");
                let weak = old.downgrade();
                drop(old);
                cx.update(|_| {});
                assert!(weak.upgrade().is_none(), "{step}: retired panel still live");
                cancellable = true;
                view = Some(mount(&mut cx, &loader, &at_issue, &selected));
            }
            Input::Rebind { selected } => {
                let provider = scope(&mut cx, &selected);
                view.as_ref()
                    .unwrap()
                    .update(&mut cx, |view, cx| view.rebind(&provider, cx))
                    .unwrap();
            }
            Input::Reload {
                cancellable: enabled,
            } => {
                cancellable = enabled;
                loader.plan(if enabled {
                    Delivery::Cancellable
                } else {
                    Delivery::Uncancellable
                });
                let panel = view.as_ref().unwrap();
                observe_start(&loader, panel, &at_issue);
                assert_eq!(
                    panel.update(&mut cx, |view, cx| view.actions(cx).reload()),
                    ActionOutcome::Committed,
                    "{step}"
                );
            }
            Input::Release { request } => {
                assert!(
                    request < loader.call_count(),
                    "{step}: missing request {request}"
                );
                loader.request(request).release();
            }
            Input::Cancel => {
                assert_eq!(
                    view.as_ref()
                        .unwrap()
                        .update(&mut cx, |view, cx| view.actions(cx).cancel()),
                    ActionOutcome::Committed,
                    "{step}"
                );
                cx.run_until_parked();
                assert_eq!(
                    loader.request(loader.call_count() - 1).was_withdrawn(),
                    cancellable,
                    "{step}"
                );
            }
        }
        cx.run_until_parked();
        trace.push(snapshot(
            &cx,
            view.as_ref().unwrap(),
            &loader,
            &at_issue,
            &step,
        ));
    }

    println!(
        "__PROTO_UI_LONGITUDINAL_TRACE__{}",
        serde_json::to_string(&trace).unwrap()
    );
    cx.quit();
}
