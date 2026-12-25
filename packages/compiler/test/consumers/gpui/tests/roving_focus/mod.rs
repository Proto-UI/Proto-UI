//! Roving focus groups in generated GPUI: ordered member focus, keyboard navigation,
//! entry policies, one tab stop per group, and deferred entry requests.

use generated_gpui_consumer::{
    roving_active_list::{
        ContextScope as ActiveScope, RovingActiveList, RovingActiveListProps,
    },
    roving_item::{ContextScope as ItemScope, RovingItem, RovingItemProps},
    roving_list::{ContextScope as ListScope, RovingList, RovingListProps},
    roving_manual_list::{
        ContextScope as ManualScope, RovingManualList, RovingManualListProps,
    },
    roving_no_arrow_list::{
        ContextScope as NoArrowScope, RovingNoArrowList, RovingNoArrowListProps,
    },
    roving_selected_list::{
        ContextScope as SelectedScope, RovingSelectedList, RovingSelectedListProps,
    },
    roving_tab_list::{ContextScope as TabScope, RovingTabList, RovingTabListProps},
};
use gpui::{
    div, prelude::*, AnyElement, Context, Entity, FocusHandle, KeyDownEvent, KeyUpEvent, Keystroke,
    PlatformInput, Render, TestAppContext, VisualTestContext, Window,
};
use proto_ui_gpui_support::{context::Shared, ActionOutcome};
use std::{cell::RefCell, rc::Rc};

fn list_props(orientation: &str, looped: bool) -> RovingListProps {
    RovingListProps {
        orientation: orientation.into(),
        r#loop: looped,
    }
}

fn manual_props() -> RovingManualListProps {
    RovingManualListProps {
        orientation: "horizontal".into(),
        r#loop: false,
    }
}

fn selected_props() -> RovingSelectedListProps {
    RovingSelectedListProps {
        orientation: "horizontal".into(),
        r#loop: false,
    }
}

fn active_props() -> RovingActiveListProps {
    RovingActiveListProps {
        orientation: "horizontal".into(),
        r#loop: false,
    }
}

fn no_arrow_props() -> RovingNoArrowListProps {
    RovingNoArrowListProps {
        orientation: "horizontal".into(),
        r#loop: false,
    }
}

fn tab_props() -> RovingTabListProps {
    RovingTabListProps {
        orientation: "horizontal".into(),
        r#loop: false,
    }
}

#[derive(Default)]
struct RowsState {
    items: Vec<Entity<RovingItem>>,
    outside: Option<FocusHandle>,
}

#[derive(Clone, Default)]
struct Rows(Rc<RefCell<RowsState>>);

impl Rows {
    fn set(&self, items: &[Entity<RovingItem>]) {
        self.0.borrow_mut().items = items.to_vec();
    }

    fn set_outside(&self, handle: &FocusHandle) {
        self.0.borrow_mut().outside = Some(handle.clone());
    }

    fn draw(&self) -> AnyElement {
        let state = self.0.borrow();
        let mut root = div();
        for item in &state.items {
            root = root.child(item.clone());
        }
        if let Some(outside) = &state.outside {
            root = root.child(div().track_focus(outside));
        }
        root.into_any_element()
    }
}

struct Surface<V: Render + 'static> {
    owner: Entity<V>,
}

impl<V: Render + 'static> Render for Surface<V> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.owner.clone())
    }
}

struct TabPage<V: Render + 'static> {
    owner: Entity<V>,
    before: FocusHandle,
    after: FocusHandle,
}

impl<V: Render + 'static> Render for TabPage<V> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .child(div().track_focus(&self.before))
            .child(self.owner.clone())
            .child(div().track_focus(&self.after))
    }
}

macro_rules! owner_fixture {
    ($cx:expr, $owner_ty:ident, $scope_ty:ident, $props:expr) => {{
        let owner = $cx
            .update(|app| $owner_ty::mount($props, &$scope_ty::default(), app))
            .ok()
            .unwrap();
        let shared = owner.read_with($cx, |owner, _| owner.child_scope().shared().clone());
        let rows = Rows::default();
        let draw = rows.clone();
        owner.update($cx, |owner, cx| {
            owner.set_content(move |_, _| draw.draw(), cx);
        });
        (owner, shared, rows)
    }};
}

macro_rules! act {
    ($cx:expr, $owner:expr, $method:ident) => {{
        $cx.update(|app| {
            let outcome = $owner.update(app, |owner, cx| owner.actions(cx).$method());
            assert_eq!(outcome, ActionOutcome::Committed);
        });
        $cx.run_until_parked();
    }};
}

macro_rules! props {
    ($cx:expr, $owner:expr, $props:expr) => {{
        $cx.update(|app| {
            $owner.update(app, |owner, cx| {
                assert_eq!(owner.set_props($props, cx), ActionOutcome::Committed);
            });
        });
        $cx.run_until_parked();
    }};
}

fn mount_item(
    cx: &mut TestAppContext,
    shared: &Shared,
    label: &str,
    disabled: bool,
    selected: bool,
    active: bool,
) -> Entity<RovingItem> {
    let scope = ItemScope::default().with_shared(shared);
    let props = RovingItemProps {
        label: label.into(),
        disabled,
        selected,
        active,
    };
    cx.update(|app| RovingItem::mount(props, &scope, app))
        .ok()
        .unwrap()
}

fn open<V: Render + 'static>(cx: &mut TestAppContext, owner: Entity<V>) -> VisualTestContext {
    let window = cx.add_window(|_, _| Surface { owner });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    ui
}

fn open_tab_page<V: Render + 'static>(
    cx: &mut TestAppContext,
    owner: Entity<V>,
) -> (VisualTestContext, FocusHandle, FocusHandle) {
    let window = cx.add_window(|_, cx| TabPage {
        owner,
        before: cx.focus_handle().tab_stop(true),
        after: cx.focus_handle().tab_stop(true),
    });
    let page = window.root(cx).unwrap();
    let (before, after) = page.read_with(cx, |page, _| (page.before.clone(), page.after.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    (ui, before, after)
}

fn show<V: Render + 'static>(
    cx: &mut TestAppContext,
    owner: &Entity<V>,
    rows: &Rows,
    items: &[Entity<RovingItem>],
) {
    rows.set(items);
    owner.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
}

fn set_item(
    cx: &mut TestAppContext,
    item: &Entity<RovingItem>,
    disabled: bool,
    selected: bool,
    active: bool,
) {
    let label = item.read_with(cx, |item, _| item.projection().label().to_string());
    cx.update(|app| {
        item.update(app, |item, cx| {
            let outcome = item.set_props(
                RovingItemProps {
                    label,
                    disabled,
                    selected,
                    active,
                },
                cx,
            );
            assert_eq!(outcome, ActionOutcome::Committed);
        });
    });
    cx.run_until_parked();
}

fn key(ui: &mut VisualTestContext, key: &'static str) -> bool {
    let keystroke = Keystroke::parse(key).unwrap();
    let down = PlatformInput::KeyDown(KeyDownEvent {
        keystroke: keystroke.clone(),
        is_held: false,
        prefer_character_input: false,
    });
    let open = ui.update(|window, app| window.dispatch_event(down, app).propagate);
    let up = PlatformInput::KeyUp(KeyUpEvent { keystroke });
    ui.update(|window, app| window.dispatch_event(up, app));
    ui.run_until_parked();
    open
}

fn focused(ui: &VisualTestContext, items: &[Entity<RovingItem>]) -> Option<usize> {
    items
        .iter()
        .position(|item| item.read_with(ui, |item, _| item.projection().focused()))
}

fn assert_focus(ui: &VisualTestContext, items: &[Entity<RovingItem>], expected: Option<usize>) {
    assert_eq!(focused(ui, items), expected);
}

fn assert_focus_msg(
    ui: &VisualTestContext,
    items: &[Entity<RovingItem>],
    expected: Option<usize>,
    message: &str,
) {
    assert_eq!(focused(ui, items), expected, "{message}");
}

fn handle_focused(ui: &mut VisualTestContext, handle: &FocusHandle) -> bool {
    ui.update(|window, _| handle.is_focused(window))
}

fn focus_tab_stop<V: Render + 'static>(
    cx: &mut TestAppContext,
    owner: Entity<V>,
    rows: &Rows,
    items: &[Entity<RovingItem>],
) -> Option<usize> {
    rows.set(items);
    let mut ui = open(cx, owner);
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    focused(&ui, items)
}

#[gpui::test]
fn keyboard_navigation_follows_orientation_looping_and_disabled_members(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let items: Vec<_> = [
        ("a", false),
        ("b", true),
        ("c", false),
        ("d", false),
    ]
    .into_iter()
    .map(|(label, disabled)| mount_item(cx, &shared, label, disabled, false, false))
    .collect();
    rows.set(&items);
    let mut ui = open(cx, owner.clone());

    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));

    assert!(!key(&mut ui, "right"), "a member consumes a handled arrow");
    assert_focus(&ui, &items, Some(2));
    assert!(!key(&mut ui, "right"));
    assert_focus(&ui, &items, Some(3));
    assert!(key(&mut ui, "right"), "an end without loop leaves the key handled by no one");
    assert_focus(&ui, &items, Some(3));
    assert!(!key(&mut ui, "left"));
    assert_focus(&ui, &items, Some(2));
    assert!(!key(&mut ui, "end"));
    assert_focus(&ui, &items, Some(3));
    assert!(!key(&mut ui, "home"));
    assert_focus(&ui, &items, Some(0));
    assert!(key(&mut ui, "down"), "a horizontal group ignores vertical arrows");
    assert_focus(&ui, &items, Some(0));

    props!(
        cx,
        owner,
        RovingListProps {
            orientation: "horizontal".into(),
            r#loop: true,
        }
    );
    assert!(owner.read_with(cx, |owner, _| owner.projection().r#loop()));
    assert!(!key(&mut ui, "left"), "loop wraps backwards");
    assert_focus(&ui, &items, Some(3));
    assert!(!key(&mut ui, "right"), "loop wraps forwards and skips disabled b");
    assert_focus(&ui, &items, Some(0));

    props!(
        cx,
        owner,
        RovingListProps {
            orientation: "vertical".into(),
            r#loop: true,
        }
    );
    assert!(key(&mut ui, "right"), "a vertical group ignores horizontal arrows");
    assert_focus(&ui, &items, Some(0));
    assert!(!key(&mut ui, "down"));
    assert_focus(&ui, &items, Some(2));
    assert!(!key(&mut ui, "up"));
    assert_focus(&ui, &items, Some(0));
    assert!(!key(&mut ui, "end"));
    assert_focus(&ui, &items, Some(3));

    props!(
        cx,
        owner,
        RovingListProps {
            orientation: "both".into(),
            r#loop: false,
        }
    );
    assert!(!key(&mut ui, "up"));
    assert_focus(&ui, &items, Some(2));
    assert!(!key(&mut ui, "left"));
    assert_focus(&ui, &items, Some(0));

    set_item(cx, &items[1], false, false, false);
    assert!(!key(&mut ui, "right"), "an enabled member rejoins the path");
    assert_focus(&ui, &items, Some(1));
    set_item(cx, &items[1], true, false, false);
    assert_focus(&ui, &items, None);
    assert!(key(&mut ui, "home"), "no member is focused after disabling the focused one");
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    set_item(cx, &items[1], false, false, false);
    assert!(!key(&mut ui, "right"));
    assert_focus(&ui, &items, Some(1));
}

#[gpui::test]
fn explicit_focus_actions_follow_selected_active_and_loop(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
        mount_item(cx, &shared, "d", true, false, false),
    ];
    rows.set(&items);
    let ui = open(cx, owner.clone());

    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, None);
    act!(cx, owner, focusPrev);
    assert_focus(&ui, &items, Some(1));
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, Some(1));
    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, Some(2));
    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, Some(2));
    act!(cx, owner, focusPrev);
    assert_focus(&ui, &items, Some(1));
    act!(cx, owner, focusLast);
    assert_focus(&ui, &items, Some(2));
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &items, Some(1));

    set_item(cx, &items[1], true, true, false);
    set_item(cx, &items[3], false, false, false);
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &items, Some(0));

    props!(
        cx,
        owner,
        RovingListProps {
            orientation: "horizontal".into(),
            r#loop: true,
        }
    );
    act!(cx, owner, focusLast);
    assert_focus(&ui, &items, Some(3));
    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, Some(0));
    act!(cx, owner, focusPrev);
    assert_focus(&ui, &items, Some(3));
}

#[gpui::test]
fn entry_policies_choose_initial_tab_stops_and_focus_selected(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let active = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &active), Some(2));

    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let plain = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &plain), Some(0));

    let (owner, shared, rows) = owner_fixture!(cx, RovingSelectedList, SelectedScope, selected_props());
    let selected = vec![
        mount_item(cx, &shared, "a", false, false, true),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &selected), Some(1));

    let (owner, shared, rows) = owner_fixture!(cx, RovingSelectedList, SelectedScope, selected_props());
    let no_selected = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &no_selected), Some(2));

    let (owner, shared, rows) = owner_fixture!(cx, RovingActiveList, ActiveScope, active_props());
    let active = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &active), Some(2));

    let (owner, shared, rows) = owner_fixture!(cx, RovingActiveList, ActiveScope, active_props());
    let no_active = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    assert_eq!(focus_tab_stop(cx, owner, &rows, &no_active), Some(1));
}

#[gpui::test]
fn focus_selected_prefers_selected_and_only_manual_never_falls_back(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingSelectedList, SelectedScope, selected_props());
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    rows.set(&items);
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &items, Some(1));

    let (owner, shared, rows) = owner_fixture!(cx, RovingSelectedList, SelectedScope, selected_props());
    let fallback = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    rows.set(&fallback);
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &fallback, Some(0));

    let (owner, shared, rows) = owner_fixture!(cx, RovingManualList, ManualScope, manual_props());
    let manual = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    rows.set(&manual);
    let mut ui = open(cx, owner.clone());
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &manual, Some(1));
    set_item(cx, &manual[1], false, false, false);
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &manual, Some(1));
    ui.update(|window, cx| window.blur(cx));
    ui.run_until_parked();
    assert_focus(&ui, &manual, None);
    set_item(cx, &manual[2], false, true, false);
    assert_focus_msg(&ui, &manual, None, "a manual request with no target does not wait");
    act!(cx, owner, focusSelected);
    assert_focus(&ui, &manual, Some(2));
}

#[gpui::test]
fn tab_order_has_one_roving_stop_and_skips_a_manual_group_without_entry(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingManualList, ManualScope, manual_props());
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    rows.set(&items);
    let (mut ui, before, after) = open_tab_page(cx, owner.clone());

    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &before));
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus_msg(&ui, &items, Some(1), "selected is the manual entry without active");

    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &after));
    ui.update(|window, app| window.focus_prev(app));
    ui.run_until_parked();
    assert_focus(&ui, &items, Some(1));
    ui.update(|window, app| window.focus_prev(app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &before), "the group is one tab stop");

    set_item(cx, &items[1], true, false, false);
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &after), "manual without active or selected is no tab stop");

    set_item(cx, &items[2], false, true, false);
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus(&ui, &items, Some(2));

    props!(
        cx,
        owner,
        RovingManualListProps {
            orientation: "horizontal".into(),
            r#loop: false,
        }
    );
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus(&ui, &items, Some(2));
}

#[gpui::test]
fn deferred_entry_requests_wait_for_members_and_the_latest_request_wins(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    act!(cx, owner, focusLast);
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    show(cx, &owner, &rows, &items);
    assert_focus(&ui, &items, Some(2));

    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusNext);
    act!(cx, owner, focusPrev);
    let items = vec![mount_item(cx, &shared, "a", false, false, false)];
    show(cx, &owner, &rows, &items);
    assert_focus_msg(&ui, &items, None, "next and prev never wait for a member");

    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusSelected);
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
    ];
    show(cx, &owner, &rows, &items);
    assert_focus(&ui, &items, Some(1));

    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    let items = vec![mount_item(cx, &shared, "b", false, false, false)];
    show(cx, &owner, &rows, &items);
    assert_focus_msg(&ui, &items, Some(0), "a pending entry survives a removed member set");
}

#[gpui::test]
fn pending_entry_applies_when_a_disabled_member_becomes_eligible(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let items = vec![
        mount_item(cx, &shared, "a", true, false, false),
        mount_item(cx, &shared, "b", true, false, false),
    ];
    rows.set(&items);
    let ui = open(cx, owner.clone());

    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, None);
    set_item(cx, &items[1], false, false, false);
    assert_focus_msg(&ui, &items, Some(1), "the first eligible member receives the pending entry");
    set_item(cx, &items[0], false, false, false);
    assert_focus_msg(&ui, &items, Some(1), "an applied entry does not steal focus later");

    set_item(cx, &items[0], true, false, false);
    set_item(cx, &items[1], true, false, false);
    assert_focus(&ui, &items, None);
    act!(cx, owner, focusLast);
    let replacement = vec![mount_item(cx, &shared, "c", false, false, false)];
    show(cx, &owner, &rows, &replacement);
    assert_focus(&ui, &replacement, Some(0));
}

#[gpui::test]
fn keyboard_navigation_ignores_other_policies_and_focus_outside_members(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingNoArrowList, NoArrowScope, no_arrow_props());
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
    ];
    rows.set(&items);
    let mut ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    assert!(key(&mut ui, "right"));
    assert!(key(&mut ui, "down"));
    assert!(key(&mut ui, "home"));
    assert!(key(&mut ui, "end"));
    assert_focus_msg(&ui, &items, Some(0), "navigation without arrow ignores roving keys");
    act!(cx, owner, focusNext);
    assert_focus_msg(&ui, &items, Some(1), "explicit actions still move without arrow navigation");

    let (owner, shared, rows) = owner_fixture!(cx, RovingTabList, TabScope, tab_props());
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
    ];
    rows.set(&items);
    let mut ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    assert!(key(&mut ui, "right"));
    assert!(key(&mut ui, "home"));
    assert_focus(&ui, &items, Some(0));

    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
    ];
    let outside = cx.update(|app| app.focus_handle());
    rows.set(&items);
    rows.set_outside(&outside);
    let mut ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    ui.update(|window, app| window.focus(&outside, app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &outside));
    act!(cx, owner, focusFirst);
    assert_focus(&ui, &items, Some(0));
    ui.update(|window, app| window.focus(&outside, app));
    ui.run_until_parked();
    assert!(key(&mut ui, "right"), "focus inside the slot but outside a member is not roving focus");
    assert_focus(&ui, &items, None);
    assert!(handle_focused(&mut ui, &outside));
}

#[gpui::test]
fn unmounted_members_leave_the_navigation_order(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingList, ListScope, list_props("horizontal", false));
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, false, false),
        mount_item(cx, &shared, "c", false, false, false),
    ];
    rows.set(&items);
    let mut ui = open(cx, owner.clone());
    act!(cx, owner, focusFirst);
    act!(cx, owner, focusNext);
    assert_focus(&ui, &items, Some(1));

    show(cx, &owner, &rows, &items[..2]);
    assert!(key(&mut ui, "right"), "a removed trailing member is not a destination");
    assert_focus(&ui, &items, Some(1));

    show(cx, &owner, &rows, &items);
    assert!(!key(&mut ui, "right"));
    assert_focus_msg(&ui, &items, Some(2), "a returning member rejoins at its drawn order");

    show(cx, &owner, &rows, &[items[0].clone(), items[2].clone()]);
    act!(cx, owner, focusFirst);
    assert!(!key(&mut ui, "right"));
    assert_focus_msg(&ui, &items, Some(2), "a removed middle member leaves the path");
}

#[gpui::test]
fn entry_policies_can_observe_a_focus_traversal_with_one_stop(cx: &mut TestAppContext) {
    let (owner, shared, rows) = owner_fixture!(cx, RovingSelectedList, SelectedScope, selected_props());
    let items = vec![
        mount_item(cx, &shared, "a", false, false, false),
        mount_item(cx, &shared, "b", false, true, false),
        mount_item(cx, &shared, "c", false, false, true),
    ];
    rows.set(&items);
    let (mut ui, before, after) = open_tab_page(cx, owner.clone());
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus(&ui, &items, Some(1));

    set_item(cx, &items[1], true, false, false);
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus_msg(&ui, &items, Some(2), "selected falls back to active");

    set_item(cx, &items[2], true, false, false);
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert_focus_msg(&ui, &items, Some(0), "selected falls back to the first eligible");

    set_item(cx, &items[0], true, false, false);
    ui.update(|window, app| window.focus(&before, app));
    ui.run_until_parked();
    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    assert!(handle_focused(&mut ui, &after), "all members disabled leaves no roving tab stop");
}
