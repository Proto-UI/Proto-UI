//! Ordered focus-roving groups on native GPUI focus handles. A group root owns one
//! `RovingGroup` entity and hands it down its scope; member components join the nearest one.
//! Member order is the tree order in which member elements prepaint inside the group root.
use crate::key::portable_key;
use gpui::{accesskit as ak, *};
use std::{cell::Cell, cell::RefCell, collections::HashMap, panic::Location, rc::Rc};

#[derive(Clone, PartialEq)]
pub struct RovingConfig {
    pub navigation: String,
    pub orientation: String,
    pub entry: String,
    pub loop_enabled: bool,
}

impl Default for RovingConfig {
    fn default() -> Self {
        Self {
            navigation: "none".into(),
            orientation: "both".into(),
            entry: "first".into(),
            loop_enabled: false,
        }
    }
}

#[derive(Clone)]
struct MemberEntry {
    handle: FocusHandle,
    disabled: bool,
    selected: bool,
    active: bool,
    seq: u64,
    revision: u64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum EntryOp {
    First,
    Last,
    Selected,
}

#[derive(Clone)]
struct PendingEntry {
    op: EntryOp,
    attempted: Option<(EntityId, u64)>,
    seq: u64,
}

#[derive(Default)]
struct GroupInner {
    config: RefCell<RovingConfig>,
    members: RefCell<HashMap<EntityId, MemberEntry>>,
    order: RefCell<Vec<EntityId>>,
    trace: RefCell<Vec<EntityId>>,
    /// The members that took part in the layout of this frame.
    laid: RefCell<Vec<EntityId>>,
    last_focused: RefCell<Option<EntityId>>,
    window: RefCell<Option<AnyWindowHandle>>,
    next_seq: Cell<u64>,
    next_revision: Cell<u64>,
    pending: RefCell<Option<PendingEntry>>,
    next_entry: Cell<u64>,
    attempting: Cell<bool>,
}

pub struct RovingGroup {
    inner: Rc<GroupInner>,
}

impl RovingGroup {
    pub fn new() -> Self {
        Self {
            inner: Rc::new(GroupInner::default()),
        }
    }
}

impl Default for RovingGroup {
    fn default() -> Self {
        Self::new()
    }
}

/// Members in their last completed frame order, then newly registered ones by sequence.
fn ordered_entries(inner: &GroupInner) -> Vec<(EntityId, MemberEntry)> {
    let members = inner.members.borrow();
    let order = inner.order.borrow();
    let mut out: Vec<(EntityId, MemberEntry)> = Vec::new();
    for owner in order.iter() {
        if let Some(entry) = members.get(owner) {
            out.push((*owner, entry.clone()));
        }
    }
    let mut rest: Vec<_> = members
        .iter()
        .filter(|(owner, _)| !order.contains(owner))
        .map(|(owner, entry)| (*owner, entry.clone()))
        .collect();
    rest.sort_by_key(|(_, entry)| entry.seq);
    out.extend(rest);
    out
}

fn eligible_entries(inner: &GroupInner) -> Vec<(EntityId, MemberEntry)> {
    ordered_entries(inner)
        .into_iter()
        .filter(|(_, entry)| !entry.disabled)
        .collect()
}

fn tab_stop_owner(inner: &GroupInner, window: &Window) -> Option<EntityId> {
    let eligible = eligible_entries(inner);
    let first_eligible = eligible.first().map(|(id, _)| *id);
    let active = eligible.iter().find(|(_, e)| e.active).map(|(id, _)| *id);
    let selected = eligible.iter().find(|(_, e)| e.selected).map(|(id, _)| *id);
    let focused = eligible
        .iter()
        .find(|(_, e)| e.handle.is_focused(window))
        .map(|(id, _)| *id);
    if focused.is_some() {
        *inner.last_focused.borrow_mut() = focused;
    }
    let last = *inner.last_focused.borrow();
    let tracked = match last {
        Some(last) if eligible.iter().any(|(id, _)| *id == last) => Some(last),
        _ => {
            *inner.last_focused.borrow_mut() = None;
            None
        }
    };
    match inner.config.borrow().entry.as_str() {
        "manual" => focused.or(tracked).or(active).or(selected),
        "selected" => focused
            .or(tracked)
            .or(selected)
            .or(active)
            .or(first_eligible),
        "active" => focused
            .or(tracked)
            .or(active)
            .or(selected)
            .or(first_eligible),
        _ => focused.or(tracked).or(active).or(first_eligible),
    }
}

fn sync_tab_stops(inner: &GroupInner, window: &Window) {
    let stop = tab_stop_owner(inner, window);
    for (owner, entry) in inner.members.borrow().iter() {
        entry.handle.clone().tab_stop(Some(*owner) == stop);
    }
}

fn next_revision(inner: &GroupInner) -> u64 {
    let revision = inner.next_revision.get();
    inner.next_revision.set(revision.saturating_add(1));
    revision
}

pub fn roving_register(
    group: &Option<Entity<RovingGroup>>,
    owner: EntityId,
    handle: &FocusHandle,
    disabled: bool,
    selected: bool,
    active: bool,
    app: &App,
) {
    let Some(group) = group else { return };
    let inner = &group.read(app).inner;
    let mut members = inner.members.borrow_mut();
    if let Some(entry) = members.get_mut(&owner) {
        if entry.disabled != disabled
            || entry.selected != selected
            || entry.active != active
            || entry.handle != *handle
        {
            entry.handle = handle.clone();
            entry.disabled = disabled;
            entry.selected = selected;
            entry.active = active;
            entry.revision = next_revision(inner);
        }
    } else {
        let seq = inner.next_seq.get();
        inner.next_seq.set(seq.saturating_add(1));
        let revision = next_revision(inner);
        members.insert(
            owner,
            MemberEntry {
                handle: handle.clone(),
                disabled,
                selected,
                active,
                seq,
                revision,
            },
        );
    }
}

pub fn roving_tab_stop(
    group: &Option<Entity<RovingGroup>>,
    owner: EntityId,
    handle: &FocusHandle,
    window: &Window,
    app: &mut App,
    fallback: bool,
) -> bool {
    let Some(group) = group else { return fallback };
    let inner = group.read(app).inner.clone();
    let on = tab_stop_owner(&inner, window) == Some(owner);
    handle.clone().tab_stop(on);
    schedule_pending(&inner, window, app);
    on
}

pub fn roving_shared_group(shared: &crate::context::Shared) -> Option<Entity<RovingGroup>> {
    shared.get()
}

fn focus_entry(
    inner: &GroupInner,
    owner: EntityId,
    handle: &FocusHandle,
    window: &mut Window,
    app: &mut App,
) -> bool {
    handle.focus(window, app);
    if !handle.is_focused(window) {
        return false;
    }
    *inner.last_focused.borrow_mut() = Some(owner);
    sync_tab_stops(inner, window);
    true
}

fn entry_target(inner: &GroupInner, op: EntryOp) -> Option<(EntityId, FocusHandle, u64)> {
    let eligible = eligible_entries(inner);
    let chosen = match op {
        EntryOp::First => eligible.first(),
        EntryOp::Last => eligible.last(),
        EntryOp::Selected => eligible.iter().find(|(_, e)| e.selected).or_else(|| {
            if inner.config.borrow().entry == "manual" {
                None
            } else {
                eligible.first()
            }
        }),
    };
    chosen.map(|(id, entry)| (*id, entry.handle.clone(), entry.revision))
}

fn focus_first(inner: &GroupInner, window: &mut Window, app: &mut App) -> bool {
    match entry_target(inner, EntryOp::First) {
        Some((id, handle, _)) => focus_entry(inner, id, &handle, window, app),
        None => false,
    }
}

fn focus_last(inner: &GroupInner, window: &mut Window, app: &mut App) -> bool {
    match entry_target(inner, EntryOp::Last) {
        Some((id, handle, _)) => focus_entry(inner, id, &handle, window, app),
        None => false,
    }
}

fn try_pending(inner: &GroupInner, window: &mut Window, app: &mut App) -> bool {
    let Some(pending) = inner.pending.borrow().clone() else {
        return false;
    };
    if inner.attempting.replace(true) {
        return false;
    }
    let Some((owner, handle, revision)) = entry_target(inner, pending.op) else {
        let terminal = !eligible_entries(inner).is_empty();
        if terminal {
            let mut current = inner.pending.borrow_mut();
            if current
                .as_ref()
                .is_some_and(|entry| entry.seq == pending.seq)
            {
                *current = None;
            }
        }
        inner.attempting.set(false);
        return false;
    };
    let mut coalesced = false;
    {
        let mut current = inner.pending.borrow_mut();
        let Some(entry) = current.as_mut() else {
            inner.attempting.set(false);
            return false;
        };
        if entry.seq != pending.seq {
            inner.attempting.set(false);
            return false;
        }
        if entry.attempted == Some((owner, revision)) {
            coalesced = true;
        } else {
            entry.attempted = Some((owner, revision));
        }
    }
    let applied = if coalesced {
        false
    } else {
        focus_entry(inner, owner, &handle, window, app)
    };
    if applied {
        let mut current = inner.pending.borrow_mut();
        if current
            .as_ref()
            .is_some_and(|entry| entry.seq == pending.seq)
        {
            *current = None;
        }
    }
    inner.attempting.set(false);
    applied
}

fn schedule_pending(inner: &Rc<GroupInner>, window: &Window, app: &mut App) {
    if inner.pending.borrow().is_some() {
        let inner = inner.clone();
        window.defer(app, move |window, app| {
            try_pending(&inner, window, app);
        });
    }
}

fn move_by(inner: &GroupInner, delta: i32, window: &mut Window, app: &mut App) -> bool {
    let config = inner.config.borrow().clone();
    let all = ordered_entries(inner);
    if all.is_empty() {
        return false;
    }
    let path: Vec<(EntityId, MemberEntry)> = if delta > 0 {
        all
    } else {
        all.into_iter().rev().collect()
    };
    let mut at = path.iter().position(|(_, e)| e.handle.is_focused(window));
    if at.is_none() {
        if let Some(last) = *inner.last_focused.borrow() {
            at = path.iter().position(|(id, _)| *id == last);
        }
    }
    if at.is_none() {
        at = path.iter().position(|(_, e)| !e.disabled && e.active);
    }
    let start = at.map(|index| index + 1).unwrap_or(0);
    let mut candidates: Vec<&(EntityId, MemberEntry)> = path.iter().skip(start).collect();
    if config.loop_enabled {
        if let Some(index) = at {
            candidates.extend(path.iter().take(index + 1));
        }
    }
    match candidates.into_iter().find(|(_, e)| !e.disabled) {
        Some((id, entry)) => focus_entry(inner, *id, &entry.handle.clone(), window, app),
        None => false,
    }
}

fn with_window(
    group: &Entity<RovingGroup>,
    cx: &mut App,
    run: impl FnOnce(&GroupInner, &mut Window, &mut App),
) {
    let inner = group.read(cx).inner.clone();
    let window = *inner.window.borrow();
    let Some(wh) = window else { return };
    let _ = wh.update(cx, move |_, window, app| run(&inner, window, app));
}

fn request_entry(group: &Entity<RovingGroup>, op: EntryOp, cx: &mut App) {
    let inner = group.read(cx).inner.clone();
    let seq = inner.next_entry.get();
    inner.next_entry.set(seq.saturating_add(1));
    if entry_target(&inner, op).is_none() && !eligible_entries(&inner).is_empty() {
        *inner.pending.borrow_mut() = None;
        return;
    }
    *inner.pending.borrow_mut() = Some(PendingEntry {
        op,
        attempted: None,
        seq,
    });
    let window = *inner.window.borrow();
    if let Some(wh) = window {
        let _ = wh.update(cx, move |_, window, app| {
            try_pending(&inner, window, app);
        });
    }
}

pub fn roving_focus_first(group: &Entity<RovingGroup>, cx: &mut App) {
    request_entry(group, EntryOp::First, cx);
}

pub fn roving_focus_last(group: &Entity<RovingGroup>, cx: &mut App) {
    request_entry(group, EntryOp::Last, cx);
}

pub fn roving_focus_next(group: &Entity<RovingGroup>, cx: &mut App) {
    with_window(group, cx, |inner, window, app| {
        move_by(inner, 1, window, app);
    });
}

pub fn roving_focus_prev(group: &Entity<RovingGroup>, cx: &mut App) {
    with_window(group, cx, |inner, window, app| {
        move_by(inner, -1, window, app);
    });
}

pub fn roving_focus_selected(group: &Entity<RovingGroup>, cx: &mut App) {
    request_entry(group, EntryOp::Selected, cx);
}

/// Handles an arrow/Home/End key on behalf of `group` when navigation opts into arrows.
/// Returns true only when focus actually moved, so the caller can prevent default and
/// stop propagation (and an unhandled key can still bubble or be handled elsewhere).
pub fn roving_key_down(
    group: &Entity<RovingGroup>,
    ev: &KeyDownEvent,
    window: &mut Window,
    app: &mut App,
) -> bool {
    let inner = group.read(app).inner.clone();
    let config = inner.config.borrow().clone();
    if config.navigation != "arrow" && config.navigation != "tab+arrow" {
        return false;
    }
    let in_member =
        inner.members.borrow().values().any(|entry| {
            entry.handle.is_focused(window) || entry.handle.contains_focused(window, app)
        });
    if !in_member {
        return false;
    }
    let key = portable_key(&ev.keystroke);
    let horizontal = config.orientation == "horizontal" || config.orientation == "both";
    let vertical = config.orientation == "vertical" || config.orientation == "both";
    match key.as_str() {
        "Home" => focus_first(&inner, window, app),
        "End" => focus_last(&inner, window, app),
        "ArrowRight" if horizontal => move_by(&inner, 1, window, app),
        "ArrowLeft" if horizontal => move_by(&inner, -1, window, app),
        "ArrowDown" if vertical => move_by(&inner, 1, window, app),
        "ArrowUp" if vertical => move_by(&inner, -1, window, app),
        _ => false,
    }
}

struct RovingRoot<E> {
    element: E,
    group: Entity<RovingGroup>,
    config: RovingConfig,
}

impl<E: Element> Element for RovingRoot<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role()
    }
    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
    }
    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(prepaint, builder);
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        {
            let inner = self.group.read(app).inner.clone();
            *inner.window.borrow_mut() = Some(window.window_handle());
            *inner.config.borrow_mut() = self.config.clone();
            inner.trace.borrow_mut().clear();
            inner.laid.borrow_mut().clear();
        }
        self.element.request_layout(id, inspector, window, app)
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        app: &mut App,
    ) -> Self::PrepaintState {
        // A list also lays out rows from here on, only to measure them.
        let laid = self.group.read(app).inner.laid.take();
        let state = self
            .element
            .prepaint(id, inspector, bounds, layout, window, app);
        {
            let inner = self.group.read(app).inner.clone();
            *inner.window.borrow_mut() = Some(window.window_handle());
            *inner.config.borrow_mut() = self.config.clone();
            let trace = inner.trace.borrow().clone();
            let prev_order = inner.order.borrow().clone();
            let mut next: Vec<EntityId> = Vec::new();
            // The content of a layer is laid out here, and gets its place after everything else.
            for owner in trace.iter().chain(&laid) {
                if !next.contains(owner) {
                    next.push(*owner);
                }
            }
            // Reused cached views may skip prepaint; keep them if GPUI still renders their handle.
            let members = inner.members.borrow();
            for owner in prev_order.iter() {
                if !next.contains(owner)
                    && members
                        .get(owner)
                        .is_some_and(|entry| entry.handle.is_rendered(window))
                {
                    next.push(*owner);
                }
            }
            drop(members);
            inner
                .members
                .borrow_mut()
                .retain(|owner, _| next.contains(owner));
            *inner.order.borrow_mut() = next;
            sync_tab_stops(&inner, window);
            schedule_pending(&inner, window, app);
        }
        state
    }

    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element
            .paint(id, inspector, bounds, layout, prepaint, window, app);
    }
}

pub fn roving_root<E: IntoElement>(
    element: E,
    group: Entity<RovingGroup>,
    config: RovingConfig,
) -> impl IntoElement {
    RovingRoot {
        element: element.into_element(),
        group,
        config,
    }
}

struct RovingMember<E> {
    element: E,
    group: Option<Entity<RovingGroup>>,
    owner: EntityId,
}

impl<E: Element> Element for RovingMember<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role()
    }
    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
    }
    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(prepaint, builder);
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        if let Some(group) = &self.group {
            let inner = group.read(app).inner.clone();
            inner.laid.borrow_mut().push(self.owner);
        }
        self.element.request_layout(id, inspector, window, app)
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        app: &mut App,
    ) -> Self::PrepaintState {
        if let Some(group) = &self.group {
            let inner = group.read(app).inner.clone();
            let mut trace = inner.trace.borrow_mut();
            if !trace.contains(&self.owner) {
                trace.push(self.owner);
            }
        }
        self.element
            .prepaint(id, inspector, bounds, layout, window, app)
    }

    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element
            .paint(id, inspector, bounds, layout, prepaint, window, app);
    }
}

pub fn roving_member<E: IntoElement>(
    element: E,
    group: Option<Entity<RovingGroup>>,
    owner: EntityId,
) -> impl IntoElement {
    RovingMember {
        element: element.into_element(),
        group,
        owner,
    }
}
