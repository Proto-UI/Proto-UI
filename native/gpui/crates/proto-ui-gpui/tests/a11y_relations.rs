//! A relation that names another session: a Tabs panel takes its name from the
//! tab that labels it.
//!
//! Two sessions install the projection the real peer recorded for Base Button,
//! then report what Base Tabs' trigger and content say about themselves. The
//! panel names its tab by id, as the Prototype does, and the host resolves that
//! across sessions into the name the panel reports.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::rc::Rc;

use gpui::{px, size, AnyWindowHandle, Role, TestAppContext, VisualTestContext, WindowHandle};
use proto_ui_gpui::a11y::A11yProjection;
use proto_ui_gpui::host::{InputBridge, ProtoHostView, SurfaceChild};
use proto_ui_gpui::hub::SessionConfig;
use proto_ui_host_protocol::messages::{PeerToHostMessage, WireRecord};
use serde_json::{json, Value};

const TAB: &str = "tab";
const PANEL: &str = "panel";

/// The recorded Base Button session, as the session `session`.
fn installed(session: &str) -> Vec<PeerToHostMessage> {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/base-button-session.json");
    let fixture: Value =
        serde_json::from_str(&fs::read_to_string(path).expect("the fixture reads"))
            .expect("the fixture parses");
    let recorded = serde_json::to_string(&fixture["sessions"]["enabled"])
        .expect("the recording writes")
        .replace("\"button-enabled\"", &format!("\"{session}\""));
    serde_json::from_str::<Vec<Value>>(&recorded)
        .expect("the recording reads")
        .into_iter()
        .map(|message| serde_json::from_value(message).expect("a peer message"))
        .collect()
}

/// An accessibility snapshot for the view the recording installed.
fn snapshot(session: &str, snapshot: Value) -> PeerToHostMessage {
    serde_json::from_value(json!({
        "kind": "a11y.snapshot",
        "sessionId": session,
        "viewEpoch": 1,
        "snapshot": snapshot,
    }))
    .expect("a snapshot message")
}

/// What Base Tabs' trigger says about itself.
fn tab() -> Value {
    json!({
        "semanticObjectId": "tab-object",
        "id": "pui-tabs-1-trigger-overview",
        "role": "tab",
        "name": { "kind": "content" },
        "states": { "selected": true, "disabled": false },
        "actions": { "activate": { "event": "click" } },
        "relations": { "controls": "pui-tabs-1-content-overview" },
    })
}

/// What Base Tabs' content says about itself, naming its tab by `labelled_by`.
fn panel(labelled_by: Value) -> Value {
    json!({
        "semanticObjectId": "panel-object",
        "id": "pui-tabs-1-content-overview",
        "role": "tabpanel",
        "states": { "hidden": false },
        "actions": {},
        "relations": { "labelledBy": labelled_by },
    })
}

fn config(session: &str, text: &str) -> SessionConfig {
    SessionConfig {
        instance_id: format!("{session}:instance"),
        prototype_key: "base-button".into(),
        props: WireRecord::new(),
        slots: HashMap::from([(
            "slot-default".to_string(),
            vec![SurfaceChild::Text(text.to_string().into())],
        )]),
        root_style: Default::default(),
        theme: None,
        parent: None,
    }
}

struct Tabs {
    window: WindowHandle<ProtoHostView>,
    cx: VisualTestContext,
}

impl Tabs {
    fn open(cx: &mut TestAppContext) -> Self {
        let bridge = Rc::new(RefCell::new(InputBridge::new()));
        let window = cx.open_window(size(px(300.), px(100.)), move |window, cx| {
            let mut view = ProtoHostView::new(bridge, Vec::new(), window, cx);
            view.open_session(TAB, config(TAB, "Overview"), cx);
            view.open_session(PANEL, config(PANEL, "Panel body"), cx);
            view
        });
        cx.run_until_parked();
        let mut tabs = Self {
            window,
            cx: VisualTestContext::from_window(AnyWindowHandle::from(window), cx),
        };
        tabs.receive(installed(TAB));
        tabs.receive(installed(PANEL));
        tabs
    }

    fn receive(&mut self, messages: impl IntoIterator<Item = PeerToHostMessage>) {
        for message in messages {
            self.window
                .update(&mut self.cx, |view, window, cx| {
                    view.receive(message, window, cx)
                })
                .expect("the view receives");
        }
        self.cx.update(|window, cx| window.draw(cx).clear(cx));
    }

    fn reported(&mut self, session: &str) -> Option<A11yProjection> {
        self.window
            .update(&mut self.cx, |view, _, _| view.reported_a11y(session))
            .expect("the view reads")
    }
}

#[gpui::test]
fn a_panel_is_named_by_the_tab_its_id_names(cx: &mut TestAppContext) {
    let mut tabs = Tabs::open(cx);
    tabs.receive([
        snapshot(TAB, tab()),
        snapshot(PANEL, panel(json!("pui-tabs-1-trigger-overview"))),
    ]);

    let panel = tabs.reported(PANEL).expect("the panel is reported");
    assert_eq!(panel.role, Role::TabPanel);
    // The tab's name comes from its content, so the panel reads that text.
    assert_eq!(panel.label.as_deref(), Some("Overview"));
    let tab = tabs.reported(TAB).expect("the tab is reported");
    assert_eq!(tab.role, Role::Tab);
    assert_eq!(tab.selected, Some(true));
    assert_eq!(tab.label, None);
}

#[gpui::test]
fn a_panel_can_name_its_tab_as_a_semantic_object(cx: &mut TestAppContext) {
    let mut tabs = Tabs::open(cx);
    tabs.receive([
        snapshot(TAB, tab()),
        snapshot(PANEL, panel(json!(["tab-object"]))),
    ]);
    assert_eq!(
        tabs.reported(PANEL)
            .and_then(|panel| panel.label)
            .as_deref(),
        Some("Overview")
    );
}

#[gpui::test]
fn a_group_takes_its_name_from_the_current_roleless_label(cx: &mut TestAppContext) {
    let mut view = Tabs::open(cx);
    view.receive([snapshot(
        PANEL,
        json!({
            "semanticObjectId": "group-object",
            "role": "group",
            "states": {},
            "actions": {},
            "relations": { "labelledBy": ["group-label"] },
        }),
    )]);
    let group = view.reported(PANEL).expect("the group is reported");
    assert_eq!(group.role, Role::Group);
    assert_eq!(group.label, None);
    assert!(!group.activatable);

    view.receive([snapshot(
        TAB,
        json!({
            "semanticObjectId": "group-label",
            "states": {},
            "actions": {},
            "relations": {},
        }),
    )]);
    assert!(view.reported(TAB).is_none());
    let group = view.reported(PANEL).expect("the group is reported");
    assert_eq!(group.label.as_deref(), Some("Overview"));

    view.receive([ended(TAB)]);
    let group = view.reported(PANEL).expect("the group is still reported");
    assert_eq!(group.role, Role::Group);
    assert_eq!(group.label, None);
}

#[gpui::test]
fn a_tab_with_a_name_of_its_own_labels_the_panel_with_it(cx: &mut TestAppContext) {
    let mut tabs = Tabs::open(cx);
    let mut named = tab();
    named["name"] = json!({ "kind": "text", "value": "Account overview" });
    tabs.receive([
        snapshot(TAB, named),
        snapshot(PANEL, panel(json!("pui-tabs-1-trigger-overview"))),
    ]);
    assert_eq!(
        tabs.reported(PANEL)
            .and_then(|panel| panel.label)
            .as_deref(),
        Some("Account overview")
    );
}

#[gpui::test]
fn a_panel_whose_tab_is_not_open_keeps_no_borrowed_name(cx: &mut TestAppContext) {
    let mut tabs = Tabs::open(cx);
    tabs.receive([snapshot(PANEL, panel(json!("pui-tabs-1-trigger-missing")))]);
    let panel = tabs.reported(PANEL).expect("the panel is still reported");
    assert_eq!(panel.label, None);
}

/// The recorded Base Button session `session` has ended.
fn ended(session: &str) -> PeerToHostMessage {
    serde_json::from_value(json!({ "kind": "session.disposed", "sessionId": session }))
        .expect("a peer message")
}

#[gpui::test]
fn a_panel_follows_its_tab_as_the_tab_opens_is_renamed_and_ends(cx: &mut TestAppContext) {
    // Only the panel is open to begin with, with a name of its own.
    let bridge = Rc::new(RefCell::new(InputBridge::new()));
    let window = cx.open_window(size(px(300.), px(100.)), move |window, cx| {
        let mut view = ProtoHostView::new(bridge, Vec::new(), window, cx);
        view.open_session(PANEL, config(PANEL, "Panel body"), cx);
        view
    });
    cx.run_until_parked();
    let mut tabs = Tabs {
        window,
        cx: VisualTestContext::from_window(AnyWindowHandle::from(window), cx),
    };
    let mut own = panel(json!("pui-tabs-1-trigger-overview"));
    own["name"] = json!({ "kind": "text", "value": "Details" });
    tabs.receive(installed(PANEL));
    tabs.receive([snapshot(PANEL, own)]);
    let label = |tabs: &mut Tabs| tabs.reported(PANEL).and_then(|panel| panel.label);
    assert_eq!(label(&mut tabs).as_deref(), Some("Details"));

    // The tab opens: the panel reads it.
    tabs.window
        .update(&mut tabs.cx, |view, _, cx| {
            view.open_session(TAB, config(TAB, "Overview"), cx)
        })
        .expect("the view opens the tab");
    tabs.receive(installed(TAB));
    tabs.receive([snapshot(TAB, tab())]);
    assert_eq!(label(&mut tabs).as_deref(), Some("Overview"));

    // The tab is renamed: the panel follows, without being installed again.
    let mut renamed = tab();
    renamed["name"] = json!({ "kind": "text", "value": "Account overview" });
    tabs.receive([snapshot(TAB, renamed)]);
    assert_eq!(label(&mut tabs).as_deref(), Some("Account overview"));

    // The tab ends: the panel goes back to its own name.
    tabs.receive([ended(TAB)]);
    assert_eq!(label(&mut tabs).as_deref(), Some("Details"));
}

#[gpui::test]
fn of_two_open_objects_with_one_id_the_panel_reads_the_one_opened_first(cx: &mut TestAppContext) {
    const OTHER: &str = "other-tab";
    let mut tabs = Tabs::open(cx);
    tabs.window
        .update(&mut tabs.cx, |view, _, cx| {
            view.open_session(OTHER, config(OTHER, "Elsewhere"), cx)
        })
        .expect("the view opens a third session");
    tabs.receive(installed(OTHER));
    // The later-opened object reports first, with the same id.
    let mut other = tab();
    other["semanticObjectId"] = json!("other-object");
    tabs.receive([
        snapshot(OTHER, other),
        snapshot(TAB, tab()),
        snapshot(PANEL, panel(json!("pui-tabs-1-trigger-overview"))),
    ]);
    let label = |tabs: &mut Tabs| tabs.reported(PANEL).and_then(|panel| panel.label);
    assert_eq!(label(&mut tabs).as_deref(), Some("Overview"));

    // With the first one gone, the id names the other.
    tabs.receive([ended(TAB)]);
    assert_eq!(label(&mut tabs).as_deref(), Some("Elsewhere"));
}

#[gpui::test]
fn a_structured_relation_does_not_keep_a_partial_name_after_a_target_detaches(
    cx: &mut TestAppContext,
) {
    const OTHER: &str = "other-label";
    let mut tabs = Tabs::open(cx);
    tabs.window
        .update(&mut tabs.cx, |view, _, cx| {
            view.open_session(OTHER, config(OTHER, "Settings"), cx)
        })
        .expect("the view opens the second label");
    tabs.receive(installed(OTHER));
    let mut other = tab();
    other["semanticObjectId"] = json!("other-object");
    other["id"] = json!("other-label-id");
    let mut source = panel(json!(["tab-object", "other-object"]));
    source["name"] = json!({ "kind": "text", "value": "Details" });
    tabs.receive([
        snapshot(TAB, tab()),
        snapshot(OTHER, other),
        snapshot(PANEL, source),
    ]);
    let label = |tabs: &mut Tabs| tabs.reported(PANEL).and_then(|panel| panel.label);
    assert_eq!(label(&mut tabs).as_deref(), Some("Overview Settings"));

    let detached = serde_json::from_value(json!({
        "kind": "projection.detach",
        "sessionId": OTHER,
        "viewEpoch": 1,
    }))
    .expect("a detach message");
    tabs.receive([detached]);
    assert_eq!(
        label(&mut tabs).as_deref(),
        Some("Details"),
        "an unavailable endpoint must withdraw the whole structured relation, not retain Overview"
    );
}
