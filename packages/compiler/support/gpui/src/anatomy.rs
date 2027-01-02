//! The parts that joined one anatomy root. Every role is one entity of its own nominal part
//! type, so a query reads values the parts published and never leases a part being updated.
//!
//! The order is tree order, as far as GPUI shows it:
//! - An explicitly retained logical leaf also takes its place during prepaint, without a
//!   drawn surface. Its membership lives on the same element lease as a drawn part.
//! - A part takes its place when its view is prepainted. That phase visits plain, cached and list
//!   content in tree order. Layout does not count: cached and list content is laid out later, and
//!   a list lays out a row only to measure it.
//! - A deferred element is prepainted after everything else. It keeps its place beside the part
//!   that was laid out next to it.
//! - A frame does not show where the cached views are that it reused. It is trusted when each
//!   part it drew is known, in the old order and inside its old bounds. Otherwise the next frame
//!   draws all parts, and until then the old order stands.
//! - Each window has its own places. Windows follow in the order in which they first drew a part.
use crate::{
    SegmentFailure, ValueCompletion, ValueReply, accessible_parts::Drawn,
    action_values::value_reply, control_label::ControlLabelRef,
    scroll_chrome::{Chrome, Fit, Fitted},
};
use gpui::{accesskit as ak, *};
use std::{
    any::TypeId,
    cell::{Cell, OnceCell, RefCell},
    collections::{HashMap, HashSet},
    fmt, mem,
    panic::Location,
    rc::Rc,
};

/// The members of a role, or their order, changed.
pub struct PartsChanged;

#[derive(Clone, Copy, PartialEq)]
enum Step {
    Laid(EntityId),
    Placed(EntityId, Option<Bounds<Pixels>>),
    /// The root's own content is prepainted; what follows was deferred.
    RootDone,
}

#[derive(Default)]
struct Trace {
    steps: Vec<Step>,
    /// A role has read these steps, so the next one belongs to a new frame.
    read: bool,
}

/// What the windows drew below one root since its roles last settled.
#[derive(Clone, Default)]
pub struct Tree {
    traces: Rc<RefCell<HashMap<WindowId, Trace>>>,
    held: Rc<Cell<usize>>,
    drawn: Drawn,
    chrome: Chrome,
    /// One label association per label role and target role.
    labels: Rc<RefCell<HashMap<(TypeId, &'static str), ControlLabelRef>>>,
}

/// Subscribers hear of a change when no part below the root holds it.
pub struct Hold(Rc<Cell<usize>>);

impl Drop for Hold {
    fn drop(&mut self) {
        self.0.set(self.0.get() - 1);
    }
}

/// Holds the announcements of the root that owns these parts.
pub fn hold<P: 'static>(parts: &Entity<Parts<P>>, app: &App) -> Hold {
    let held = parts.read(app).tree.held.clone();
    held.set(held.get() + 1);
    Hold(held)
}

impl Tree {
    /// The association of the label role `P` with the role `target`.
    pub(crate) fn label_pair<P: 'static>(&self, target: &'static str) -> ControlLabelRef {
        let mut labels = self.labels.borrow_mut();
        labels
            .entry((TypeId::of::<P>(), target))
            .or_default()
            .clone()
    }

    pub(crate) fn drawn(&self) -> Drawn {
        self.drawn.clone()
    }

    pub(crate) fn chrome(&self) -> Chrome {
        self.chrome.clone()
    }

    fn record(&self, window: WindowId, step: Step) {
        let mut traces = self.traces.borrow_mut();
        let trace = traces.entry(window).or_default();
        if mem::take(&mut trace.read) {
            trace.steps.clear();
        }
        trace.steps.push(step);
    }
}

/// Parts in tree order, with bounds only for the ones physically drawn.
fn places(
    steps: &[Step],
    joined: impl Fn(EntityId) -> bool,
) -> Vec<(EntityId, Option<Bounds<Pixels>>)> {
    let done = steps.iter().position(|step| *step == Step::RootDone);
    let (within, after) = steps.split_at(done.unwrap_or(steps.len()));
    let drawn = |steps: &[Step]| -> Vec<(EntityId, Option<Bounds<Pixels>>)> {
        let drawn = steps.iter().filter_map(|step| match step {
            Step::Placed(part, bounds) => Some((*part, *bounds)),
            _ => None,
        });
        drawn.collect()
    };
    let placed = drawn(within);
    let deferred = drawn(after);
    let mut seen = HashSet::new();
    let mut order = Vec::with_capacity(placed.len() + deferred.len());
    let mut push = |part: (EntityId, Option<Bounds<Pixels>>)| {
        if joined(part.0) && seen.insert(part.0) {
            order.push(part);
        }
    };
    if deferred.is_empty() {
        placed.into_iter().for_each(&mut push);
        return order;
    }
    // The placed part laid out next to each one: the following, or else the preceding one.
    let known: HashSet<_> = placed.iter().map(|(part, _)| *part).collect();
    let mut beside: HashMap<EntityId, (EntityId, bool)> = HashMap::new();
    let mut scan = |steps: &mut dyn Iterator<Item = &Step>, before: bool| {
        let mut near = None;
        for step in steps {
            match step {
                Step::Laid(part) if known.contains(part) => near = Some(*part),
                Step::Laid(part) => {
                    if let Some(near) = near {
                        beside.entry(*part).or_insert((near, before));
                    }
                }
                _ => near = None,
            }
        }
    };
    scan(&mut within.iter().rev(), true);
    scan(&mut within.iter(), false);
    // Cached and list content of a deferred element follows what was drawn with it.
    let mut anchors: Vec<_> = deferred
        .iter()
        .map(|(part, _)| beside.get(part).copied())
        .collect();
    let mut last = anchors.iter().flatten().next().copied();
    for anchor in &mut anchors {
        last = anchor.or(last);
        *anchor = last;
    }
    let mut groups: HashMap<Option<(EntityId, bool)>, Vec<_>> = HashMap::new();
    for (part, anchor) in deferred.into_iter().zip(anchors) {
        groups.entry(anchor).or_default().push(part);
    }
    for part in placed {
        let mut group = |before| groups.remove(&Some((part.0, before))).unwrap_or_default();
        let (before, after) = (group(true), group(false));
        before.into_iter().for_each(&mut push);
        push(part);
        after.into_iter().for_each(&mut push);
    }
    let rest = groups.remove(&None).unwrap_or_default();
    rest.into_iter().for_each(&mut push);
    order
}

struct Member {
    bounds: Option<Bounds<Pixels>>,
    /// Whether this frame has a physical surface, rather than a retained logical leaf.
    visible: bool,
    /// The path of the part's element, which names each view it is drawn in.
    path: GlobalElementId,
    mounts: Rc<Cell<usize>>,
    /// The place of the part among the focus handles, when somebody watches the focus.
    area: Option<FocusHandle>,
}

struct Shown {
    window: WindowId,
    members: HashMap<EntityId, Member>,
    order: Vec<EntityId>,
    /// A frame that draws every part was asked for.
    completing: bool,
}

/// Identity and projected values travel together through ordered and filtered lookups.
/// The identity belongs to the GPUI entity, including its generation, never its place.
#[derive(Clone, Debug, PartialEq)]
pub struct Snapshot<P> {
    owner: EntityId,
    id: SharedString,
    pub state: P,
}

impl<P> Snapshot<P> {
    pub fn id(&self) -> String {
        self.id.to_string()
    }

    pub fn owner(&self) -> EntityId {
        self.owner
    }
}

pub fn index_of_id<P>(parts: &[Snapshot<P>], id: &str) -> f64 {
    parts
        .iter()
        .position(|part| part.id.as_ref() == id)
        .map_or(-1., |index| index as f64)
}

/// The index `delta` away from `from` among `len` parts. None: one of the two is not whole.
pub fn step(len: usize, from: f64, delta: f64, wrap: bool) -> Option<f64> {
    if from.fract() != 0. || delta.fract() != 0. {
        return None;
    }
    let (len, next) = (len as f64, from + delta);
    Some(match () {
        _ if len == 0. => -1.,
        _ if from < 0. || from >= len => {
            if delta >= 0. {
                0.
            } else {
                len - 1.
            }
        }
        _ if wrap => next.rem_euclid(len),
        _ => next.clamp(0., len - 1.),
    })
}

/// The first part from `from` on, around the end, whose label begins with `query`; -1: none does.
/// None: `from` is not whole.
pub fn match_prefix<P>(
    parts: &[Snapshot<P>],
    label: impl Fn(&Snapshot<P>) -> &str,
    query: &str,
    from: f64,
) -> Option<f64> {
    if from.fract() != 0. {
        return None;
    }
    let query = crate::fold_text(query);
    if parts.is_empty() || query.is_empty() {
        return Some(-1.);
    }
    let start = from.rem_euclid(parts.len() as f64) as usize;
    let mut around = (start..parts.len()).chain(0..start);
    let found = around.find(|index| crate::fold_text(label(&parts[*index])).starts_with(&query));
    Some(found.map_or(-1., |index| index as f64))
}

pub struct Parts<P> {
    tree: Tree,
    states: HashMap<EntityId, Snapshot<P>>,
    windows: Vec<Shown>,
    order: Vec<EntityId>,
    places: HashMap<EntityId, usize>,
    announced: Vec<EntityId>,
    list: OnceCell<Rc<[Snapshot<P>]>>,
    settling: bool,
    watches_focus: bool,
}

impl<P: Clone + 'static> EventEmitter<PartsChanged> for Parts<P> {}

impl<P: Clone + PartialEq + 'static> Parts<P> {
    pub fn new(tree: &Tree) -> Self {
        Self {
            tree: tree.clone(),
            states: HashMap::new(),
            windows: Vec::new(),
            order: Vec::new(),
            places: HashMap::new(),
            announced: Vec::new(),
            list: OnceCell::new(),
            settling: false,
            watches_focus: false,
        }
    }

    pub(crate) fn tree(&self) -> &Tree {
        &self.tree
    }

    pub(crate) fn members(&self) -> impl Iterator<Item = EntityId> + '_ {
        self.states.keys().copied()
    }

    /// The current parts. The list keeps its values when parts change later.
    pub fn all(&self) -> Rc<[Snapshot<P>]> {
        let list = || self.order.iter().map(|part| self.states[part].clone());
        self.list.get_or_init(|| list().collect()).clone()
    }

    /// The logical parts in another part of the family, in their order.
    pub fn within(&self, ancestor: EntityId) -> Rc<[Snapshot<P>]> {
        let above = ElementId::View(ancestor);
        let inside = |part: &&EntityId| {
            let mut shown = self.windows.iter();
            **part != ancestor
                && shown.any(|shown| {
                    let member = shown.members.get(*part);
                    member.is_some_and(|member| member.path.contains(&above))
                })
        };
        let inside = self.order.iter().filter(inside);
        inside.map(|part| self.states[part].clone()).collect()
    }

    /// The first and the last part below this root with a drawn place in `window`, with their
    /// bounds. Both are the same where there is one.
    pub fn end_surfaces(&self, window: WindowId) -> Option<[(EntityId, Bounds<Pixels>); 2]> {
        let shown = self.windows.iter().find(|shown| shown.window == window)?;
        let place = |part: &(&EntityId, &Member)| self.places.get(part.0).copied();
        let visible = || {
            shown
                .members
                .iter()
                .filter(|(_, member)| member.visible && member.bounds.is_some())
        };
        let end = |part: (&EntityId, &Member)| Some((*part.0, part.1.bounds?));
        let first = visible().min_by_key(place)?;
        let last = visible().max_by_key(place)?;
        Some([end(first)?, end(last)?])
    }

    /// Every part with a drawn place in `window`, with its bounds, in order.
    pub(crate) fn surfaces(&self, window: WindowId) -> Vec<(EntityId, Bounds<Pixels>)> {
        let shown = self.windows.iter().find(|shown| shown.window == window);
        let bounds = |part: &EntityId| {
            let member = shown?.members.get(part)?;
            member.visible.then_some((*part, member.bounds?))
        };
        self.order.iter().filter_map(bounds).collect()
    }

    fn first(&self, window: WindowId) -> Option<(EntityId, &Member)> {
        let shown = self.windows.iter().find(|shown| shown.window == window)?;
        let place =
            |part: &(&EntityId, &Member)| self.places.get(part.0).map_or(usize::MAX, |at| *at);
        let (first, member) = shown
            .members
            .iter()
            .filter(|(_, member)| member.visible)
            .min_by_key(place)?;
        Some((*first, member))
    }

    /// Where the first part is in `window`: in the frame that is being drawn, as soon as it has its
    /// place there, and otherwise where the last frame drew it.
    pub fn first_surface(&self, window: WindowId) -> Option<Bounds<Pixels>> {
        self.first_drawn(window).map(|(_, bounds)| bounds)
    }

    /// As `first_surface`, with the part itself.
    pub(crate) fn first_drawn(&self, window: WindowId) -> Option<(EntityId, Bounds<Pixels>)> {
        let (first, member) = self.first(window)?;
        let traces = self.tree.traces.borrow();
        let steps = traces.get(&window).map_or(&[][..], |trace| &trace.steps);
        let drawn = steps.iter().rev().find_map(|step| match step {
            Step::Placed(part, bounds) if *part == first => Some(*bounds),
            _ => None,
        });
        Some((first, drawn.unwrap_or(member.bounds)?))
    }

    /// The parts tell from the next frame on whether the focus is in them. Returns whether they
    /// did not before.
    pub(crate) fn watch_focus(&mut self) -> bool {
        !mem::replace(&mut self.watches_focus, true)
    }

    /// Whether the focus is in the first part.
    pub(crate) fn first_has_focus(&self, window: &Window, app: &App) -> bool {
        let first = self.first(window.window_handle().window_id());
        let area = first.and_then(|(_, member)| member.area.as_ref());
        area.is_some_and(|area| area.contains_focused(window, app))
    }

    pub fn index_of(&self, owner: EntityId) -> f64 {
        self.places.get(&owner).map_or(-1., |index| *index as f64)
    }

    /// A view can still be alive without a logical place under this root.
    pub fn id_of(&self, owner: EntityId) -> String {
        if self.places.contains_key(&owner) {
            self.states[&owner].id()
        } else {
            String::new()
        }
    }

    /// Whether the part has a logical place under this root.
    pub fn holds(&self, owner: EntityId) -> bool {
        self.states.contains_key(&owner)
    }

    /// Whether the last frame of `window` gave every part its place there.
    pub fn placed(&self, window: WindowId) -> bool {
        let mut shown = self.windows.iter();
        shown.all(|shown| shown.window != window || !shown.completing)
    }

    /// A joined part committed new exposed values.
    pub fn publish(&mut self, owner: EntityId, state: P) {
        if let Some(known) = self
            .states
            .get_mut(&owner)
            .filter(|known| known.state != state)
        {
            known.state = state;
            self.list = OnceCell::new();
        }
    }

    fn join(
        &mut self,
        owner: EntityId,
        window: WindowId,
        bounds: Option<Bounds<Pixels>>,
        path: &GlobalElementId,
        state: P,
        cx: &mut Context<Self>,
    ) -> (Rc<Cell<usize>>, Option<FocusHandle>) {
        self.tree.record(window, Step::Placed(owner, bounds));
        self.states.entry(owner).or_insert_with(|| Snapshot {
            owner,
            id: format!("pui-part-{owner}").into(),
            state,
        });
        if !mem::replace(&mut self.settling, true) {
            // Runs when the frame is complete and the views it dropped are gone.
            let parts = cx.weak_entity();
            cx.defer(move |app| drop(parts.update(app, Self::settle)));
        }
        let shown = match self.windows.iter().position(|shown| shown.window == window) {
            Some(index) => &mut self.windows[index],
            None => {
                self.windows.push(Shown {
                    window,
                    members: HashMap::new(),
                    order: Vec::new(),
                    completing: false,
                });
                self.windows.last_mut().expect("just added")
            }
        };
        let member = shown.members.entry(owner).or_insert_with(|| Member {
            bounds,
            visible: bounds.is_some(),
            path: path.clone(),
            mounts: Rc::default(),
            area: None,
        });
        member.path = path.clone();
        member.visible = bounds.is_some();
        if member.visible && self.watches_focus && member.area.is_none() {
            member.area = Some(cx.focus_handle());
        }
        (member.mounts.clone(), member.area.clone())
    }

    /// Removes the parts that left. Only a drawn frame can change the order of the others.
    fn leave(&mut self) {
        for shown in &mut self.windows {
            shown.members.retain(|_, member| member.mounts.get() > 0);
            shown.order.retain(|part| shown.members.contains_key(part));
        }
        self.windows.retain(|shown| !shown.members.is_empty());
        let windows = &self.windows;
        let live = |part: &EntityId| windows.iter().any(|shown| shown.members.contains_key(part));
        self.states.retain(|part, _| live(part));
    }

    fn settle(&mut self, cx: &mut Context<Self>) {
        self.settling = false;
        self.leave();
        let mut redraw = Vec::new();
        for shown in &mut self.windows {
            let mut traces = self.tree.traces.borrow_mut();
            let Some(trace) = traces.get_mut(&shown.window) else {
                continue;
            };
            trace.read = true;
            let drawn = places(&trace.steps, |part| shown.members.contains_key(&part));
            drop(traces);
            if drawn.is_empty() {
                continue;
            }
            let old: HashMap<_, _> = shown.order.iter().zip(0..).map(|(k, v)| (*k, v)).collect();
            let mut previous = None;
            let mut trusted = true;
            for (part, bounds) in &drawn {
                let place = old.get(part).copied();
                let member = shown.members.get_mut(part).expect("a joined part");
                trusted &= place.is_some() && place > previous && member.bounds == *bounds;
                previous = place;
                member.bounds = *bounds;
            }
            if drawn.len() == shown.members.len() {
                shown.order = drawn.into_iter().map(|(part, _)| part).collect();
                shown.completing = false;
            } else if !trusted {
                shown.completing = true;
                redraw.extend(shown.members.keys().copied());
            }
        }
        self.arrange(cx);
        for part in redraw {
            App::notify(cx, part);
        }
    }

    fn arrange(&mut self, cx: &mut Context<Self>) {
        let mut seen = HashSet::new();
        let shown = self.windows.iter().flat_map(|shown| &shown.order);
        self.order = shown.copied().filter(|part| seen.insert(*part)).collect();
        self.places = self.order.iter().zip(0..).map(|(k, v)| (*k, v)).collect();
        self.list = OnceCell::new();
        if self.order != self.announced {
            // The hooks that waited for this frame hold it, and this runs after they do.
            let parts = cx.weak_entity();
            cx.defer(move |app| drop(parts.update(app, Self::announce)));
        }
    }

    fn announce(&mut self, cx: &mut Context<Self>) {
        if self.tree.held.get() > 0 {
            let parts = cx.weak_entity();
            cx.defer(move |app| drop(parts.update(app, Self::announce)));
        } else if self.windows.iter().all(|shown| !shown.completing) && self.order != self.announced
        {
            self.announced.clone_from(&self.order);
            cx.emit(PartsChanged);
        }
    }
}

/// Entries of a view that look up parts. They run once the next frame has placed the parts,
/// because a change of the view's inputs can come with a change of their order.
pub struct AfterFrame(Vec<usize>);

impl AfterFrame {
    /// `created` holds the created hooks, which wait for the first frame.
    pub fn new(created: Vec<usize>) -> Self {
        Self(created)
    }

    pub fn wait<V: 'static>(&mut self, entry: usize, cx: &mut Context<V>) {
        if !self.0.contains(&entry) {
            self.0.push(entry);
        }
        cx.notify();
    }

    /// The view is being drawn; `run` takes the entries when the frame is settled. The view
    /// holds the roots it is a part of until it is idle again.
    pub fn drawn<V: 'static>(
        &self,
        window: &Window,
        cx: &mut Context<V>,
        holds: impl FnOnce(&App) -> Vec<Option<Hold>>,
        run: fn(&mut V, WindowId, &mut Context<V>),
        idle: fn(&V) -> bool,
    ) {
        if self.0.is_empty() {
            return;
        }
        let (view, holds) = (cx.weak_entity(), holds(cx));
        let window = window.window_handle().window_id();
        // The roles settle in callbacks that this frame has yet to defer.
        cx.defer(move |app| {
            app.defer(move |app| {
                if view.update(app, |view, cx| run(view, window, cx)).is_ok() {
                    release(view, holds, idle, app);
                }
            })
        });
    }

    pub fn take(&mut self) -> Vec<usize> {
        mem::take(&mut self.0)
    }
}

/// An action that emits leaves the next one in a queue until its listeners have run.
fn release<V: 'static>(
    view: WeakEntity<V>,
    holds: Vec<Option<Hold>>,
    idle: fn(&V) -> bool,
    app: &mut App,
) {
    if let Ok(false) = view.read_with(app, |view, _| idle(view)) {
        app.defer(move |app| release(view, holds, idle, app));
    }
}

/// The part at a portable index, which has to be a whole number inside the list.
pub fn at<P>(parts: &[P], index: f64) -> Option<&P> {
    (index >= 0. && index.fract() == 0.)
        .then(|| parts.get(index as usize))
        .flatten()
}

/// The parts that satisfy a condition, in their order.
pub fn matching<P: Clone>(parts: &[P], keep: impl Fn(&P) -> bool) -> Rc<[P]> {
    parts.iter().filter(|part| keep(part)).cloned().collect()
}

/// One state of every part, in their order.
pub fn values<P, T>(parts: &[P], value: impl Fn(&P) -> T) -> Vec<T> {
    parts.iter().map(value).collect()
}

/// Plain values by the name that each part gives; the later of two parts stays.
pub fn record<P>(
    parts: &[P],
    name: impl Fn(&P) -> String,
    value: impl Fn(&P) -> crate::Plain,
) -> crate::PlainRecord {
    parts.iter().map(|part| (name(part), value(part))).collect()
}

type Receive<C> = Rc<dyn Fn(C, &mut App)>;

/// Where one part takes the commands of other parts. It never keeps the part alive.
pub struct Target<C> {
    part: EntityId,
    receive: Receive<C>,
}

impl<C: 'static> Target<C> {
    pub fn new<V: 'static>(cx: &Context<V>, receive: fn(&mut V, C, &mut Context<V>)) -> Self {
        let view = cx.weak_entity();
        Self {
            part: cx.entity_id(),
            receive: Rc::new(move |command, app| {
                let _ = view.update(app, |view, cx| receive(view, command, cx));
            }),
        }
    }
}

impl<C> Clone for Target<C> {
    fn clone(&self) -> Self {
        Self {
            part: self.part,
            receive: self.receive.clone(),
        }
    }
}

impl<C> PartialEq for Target<C> {
    fn eq(&self, other: &Self) -> bool {
        self.part == other.part
    }
}

impl<C> fmt::Debug for Target<C> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("Target").field(&self.part).finish()
    }
}

/// Delivers a command after the effects that the same commit placed before it. GPUI keeps both
/// in one queue. No view is being updated then, so the target can also be the view that asks.
/// A view that retired since then asks for nothing more; what it asks while it retires stands.
pub fn call<V: 'static, C: 'static>(
    view: &V,
    cx: &mut Context<V>,
    target: &Target<C>,
    command: C,
    live: fn(&V) -> bool,
) {
    let from = live(view).then(|| cx.weak_entity());
    let receive = target.receive.clone();
    cx.defer(move |app| {
        let stands =
            from.is_none_or(|from| from.read_with(app, |view, _| live(view)).unwrap_or(false));
        if stands {
            receive(command, app);
        }
    });
}

/// What a request to another part came to.
pub enum Answer<T> {
    Ok(T),
    /// The part was not there to be asked.
    Invalid,
    /// The part left before it could answer.
    Cancelled,
}

/// Delivers a request like a command and hands its answer to `answered`, after the effects of the
/// part that was asked. A view that retired gets no answer. It reports a failure of the other part.
pub fn request<V: EventEmitter<SegmentFailure>, C: 'static, T: Clone + 'static>(
    view: &V,
    cx: &mut Context<V>,
    target: &Target<C>,
    command: impl FnOnce(ValueReply<T>) -> C + 'static,
    live: fn(&V) -> bool,
    answered: fn(&mut V, Answer<T>, &mut Context<V>),
) {
    if !live(view) {
        return;
    }
    let from = cx.weak_entity();
    let receive = target.receive.clone();
    let deliver = move |completion, absent, app: &mut App| {
        let _ = from.update(app, |view, cx| match completion {
            _ if !live(view) => {}
            ValueCompletion::Committed(value) => answered(view, Answer::Ok(value), cx),
            ValueCompletion::Disposed => answered(view, absent, cx),
            ValueCompletion::Failed(failure) => cx.emit(failure),
        });
    };
    let from = cx.weak_entity();
    cx.defer(move |app| {
        if !from.read_with(app, |view, _| live(view)).unwrap_or(false) {
            return;
        }
        let (reply, receipt) = value_reply();
        receive(command(reply), app);
        match receipt.outcome() {
            Some(completion) => app.defer(move |app| deliver(completion, Answer::Invalid, app)),
            None => {
                let answer = async move |app: &mut AsyncApp| {
                    let completion = receipt.await;
                    app.update(|app| deliver(completion, Answer::Cancelled, app));
                };
                app.spawn(answer).detach();
            }
        }
    });
}

/// Focuses a part in the window that shows it.
pub fn focus<P: Clone + PartialEq + 'static>(
    parts: &Entity<Parts<P>>,
    part: EntityId,
    handle: &FocusHandle,
    app: &mut App,
) {
    let mut windows = parts.read(app).windows.iter();
    let shown = windows.find(|shown| {
        shown
            .members
            .get(&part)
            .is_some_and(|member| member.visible)
    });
    let Some(shown) = shown.map(|shown| shown.window) else {
        return;
    };
    let mut windows = app.windows().into_iter();
    if let Some(window) = windows.find(|window| window.window_id() == shown) {
        let _ = window.update(app, |_, window, app| window.focus(handle, app));
    }
}

/// Keeps a part joined while GPUI keeps its rendered element.
struct Lease<P: Clone + PartialEq + 'static> {
    mounts: Rc<Cell<usize>>,
    parts: WeakEntity<Parts<P>>,
    app: AsyncApp,
}

impl<P: Clone + PartialEq + 'static> Drop for Lease<P> {
    fn drop(&mut self) {
        self.mounts.set(self.mounts.get() - 1);
        if self.mounts.get() > 0 {
            return;
        }
        // GPUI holds the app while it drops a frame. When other parts were drawn, their
        // settled frame has removed this one already.
        let (parts, app) = (self.parts.clone(), self.app.clone());
        let leave = move |parts: &mut Parts<P>, cx: &mut Context<Parts<P>>| {
            if !parts.settling {
                parts.leave();
                parts.arrange(cx);
            }
        };
        self.app
            .foreground_executor()
            .spawn(async move { app.update(|app| drop(parts.update(app, leave))) })
            .detach();
    }
}

/// `element` as the rendered view of a root, whose own prepaint ends before what it deferred.
pub fn root<E: IntoElement>(element: E, tree: &Tree) -> impl IntoElement {
    Watched {
        element: element.into_element(),
        watch: Root(tree.clone()),
    }
}

/// `element` as the rendered view of a part; without a root in reach it joins nothing.
pub fn part<P: Clone + PartialEq + 'static, E: IntoElement>(
    element: E,
    parts: Option<Entity<Parts<P>>>,
    owner: EntityId,
    state: P,
) -> impl IntoElement {
    Watched {
        element: element.into_element(),
        watch: parts.map(|parts| Part {
            parts,
            owner,
            state: Some(state),
            retained: false,
            focus: None,
        }),
    }
}

/// An explicitly declared logical leaf for a retained slot. It occupies a place in the role's
/// order without drawing any content, contributing geometry or installing a focus area.
/// The caller supplies the existing part identity and current projected state, and the native
/// focus handle if the part owns one. Use this leaf instead of drawing the same part in this
/// window, not in addition to it. Removing the leaf retires its membership normally.
/// Like a drawn part, it must actually be prepainted; measurement alone does not join it.
pub fn retained_part<P: Clone + PartialEq + 'static>(
    parts: Option<Entity<Parts<P>>>,
    owner: EntityId,
    state: P,
    focus: Option<FocusHandle>,
) -> impl IntoElement {
    Watched {
        element: div().size(px(0.)),
        watch: parts.map(|parts| Part {
            parts,
            owner,
            state: Some(state),
            retained: true,
            focus,
        }),
    }
}

/// What an element reports about the frame that draws it.
trait Watch: 'static {
    /// The identity that keeps its element state, when it has any.
    fn id(&self) -> Option<ElementId> {
        None
    }
    fn laid(&self, _: &Window, _: &App) {}
    fn drawing(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Bounds<Pixels>,
        _: &mut Window,
        _: &mut App,
    ) {
    }
    fn drawn(&self, _: &Window) {}
    /// The scrollbars that this part belongs to, with the part and how the frame fits it.
    fn chrome(&self, _: &App) -> Option<(Chrome, EntityId, Fit)> {
        None
    }
}

struct Root(Tree);

impl Watch for Root {
    fn laid(&self, window: &Window, _: &App) {
        self.0.drawn.clear();
        self.0
            .traces
            .borrow_mut()
            .remove(&window.window_handle().window_id());
    }
    fn drawn(&self, window: &Window) {
        self.0
            .record(window.window_handle().window_id(), Step::RootDone);
    }
}

struct Part<P: Clone + PartialEq + 'static> {
    parts: Entity<Parts<P>>,
    owner: EntityId,
    state: Option<P>,
    retained: bool,
    focus: Option<FocusHandle>,
}

impl<P: Clone + PartialEq + 'static> Watch for Option<Part<P>> {
    fn id(&self) -> Option<ElementId> {
        self.as_ref().map(|part| ("proto-part", part.owner).into())
    }
    fn chrome(&self, app: &App) -> Option<(Chrome, EntityId, Fit)> {
        let part = self.as_ref()?;
        if part.retained {
            return None;
        }
        let chrome = &part.parts.read(app).tree.chrome;
        let fit = chrome.fit(part.state.as_ref()?)?;
        Some((chrome.clone(), part.owner, fit))
    }
    fn laid(&self, window: &Window, app: &App) {
        if let Some(part) = self {
            let tree = &part.parts.read(app).tree;
            tree.record(window.window_handle().window_id(), Step::Laid(part.owner));
        }
    }
    fn drawing(
        &mut self,
        id: Option<&GlobalElementId>,
        bounds: Bounds<Pixels>,
        window: &mut Window,
        app: &mut App,
    ) {
        let Some(part) = self else { return };
        let state = part.state.take().expect("an element is prepainted once");
        let path = id.expect("part id");
        let (owner, shown) = (part.owner, window.window_handle().window_id());
        let bounds = (!part.retained).then_some(bounds);
        let join = |parts: &mut Parts<P>, cx: &mut Context<Parts<P>>| {
            parts.join(owner, shown, bounds, path, state, cx)
        };
        let (mounts, area) = part.parts.update(app, join);
        if part.retained {
            // A retained identity is not a focus destination. Clear focus only if it is still
            // inside the part being hidden; never clear focus already restored elsewhere.
            let contains = |handle: &FocusHandle| {
                handle.contains_focused(window, app) || handle.is_focused(window)
            };
            if part.focus.as_ref().is_some_and(|handle| contains(handle))
                || area.as_ref().is_some_and(|handle| contains(handle))
            {
                let focused = window.focused(app);
                let parts = part.parts.downgrade();
                // Focus callbacks must run after the frame; by then the part may have reopened
                // or another part may already have restored the focus.
                window.defer(app, move |window, app| {
                    let hidden = parts
                        .read_with(app, |parts, _| {
                            parts
                                .windows
                                .iter()
                                .find(|window| window.window == shown)
                                .and_then(|window| window.members.get(&owner))
                                .is_none_or(|member| !member.visible)
                        })
                        .unwrap_or(true);
                    if hidden && focused.is_some_and(|handle| handle.is_focused(window)) {
                        window.blur(app);
                    }
                });
            }
        } else if let Some(area) = area {
            // What is focusable in the part, or the part itself, takes this place too.
            window.set_focus_handle(&area, app);
        }
        window.with_element_state(path, |lease: Option<Lease<P>>, _| {
            let lease = lease.filter(|lease| Rc::ptr_eq(&lease.mounts, &mounts));
            let lease = lease.unwrap_or_else(|| {
                mounts.set(mounts.get() + 1);
                Lease {
                    mounts,
                    parts: part.parts.downgrade(),
                    app: app.to_async(),
                }
            });
            ((), lease)
        });
    }
}

/// A part that belongs to scrollbars, with the layout and the place of its own element.
struct Placed {
    chrome: Chrome,
    part: EntityId,
    fit: Fit,
    inner: LayoutId,
    bounds: Bounds<Pixels>,
}

struct Watched<E, W> {
    element: E,
    watch: W,
}

impl<E: Element, W: Watch> Element for Watched<E, W> {
    type RequestLayoutState = (E::RequestLayoutState, Option<Placed>);
    type PrepaintState = Option<(E::PrepaintState, Option<(Fitted, Hitbox)>)>;

    fn id(&self) -> Option<ElementId> {
        self.watch.id().or_else(|| self.element.id())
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
        if let Some((prepaint, _)) = prepaint {
            self.element.a11y_synthetic_children(prepaint, builder);
        }
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        self.watch.laid(window, app);
        let (inner, layout) = self.element.request_layout(id, inspector, window, app);
        let Some((chrome, part, fit)) = self.watch.chrome(app) else {
            return (inner, (layout, None));
        };
        let mut style = Style::default();
        let outer = match fit {
            Fit::Track { .. } => inner,
            Fit::Hidden => {
                style.display = Display::None;
                window.request_layout(style, None, app)
            }
            Fit::Thumb => {
                style.size = size(relative(1.).into(), relative(1.).into());
                window.request_layout(style, None, app)
            }
        };
        let placed = Placed {
            chrome,
            part,
            fit,
            inner,
            bounds: Bounds::default(),
        };
        (outer, (layout, Some(placed)))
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
        self.watch.drawing(id, bounds, window, app);
        let (layout, placed) = layout;
        let element = &mut self.element;
        let Some(placed) = placed else {
            let state = element.prepaint(id, inspector, bounds, layout, window, app);
            self.watch.drawn(window);
            return Some((state, None));
        };
        match placed.fit {
            Fit::Hidden => None,
            Fit::Track { across } => {
                let (chrome, part) = (placed.chrome.clone(), placed.part);
                let state = chrome.track(part, across, bounds, app, |bounds, app| {
                    placed.bounds = bounds;
                    element.prepaint(id, inspector, bounds, layout, window, app)
                });
                Some((state, None))
            }
            Fit::Thumb => {
                let fitted = placed.chrome.thumb(placed.part, bounds)?;
                let Bounds { origin, size } = fitted.bounds;
                window.compute_layout(placed.inner, size.map(AvailableSpace::Definite), app);
                let state = window.with_absolute_element_offset(origin, |window| {
                    let bounds = window.layout_bounds(placed.inner);
                    placed.bounds = bounds;
                    element.prepaint(id, inspector, bounds, layout, window, app)
                });
                let hitbox = window.insert_hitbox(fitted.bounds, HitboxBehavior::Normal);
                Some((state, Some((fitted, hitbox))))
            }
        }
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
        let Some((prepaint, thumb)) = prepaint else {
            return;
        };
        let (layout, placed) = layout;
        let mut bounds = bounds;
        if let Some(placed) = placed {
            bounds = placed.bounds;
            if let Some((fitted, hitbox)) = thumb.take() {
                placed.chrome.listen(placed.part, fitted, hitbox, window);
            }
        }
        self.element
            .paint(id, inspector, bounds, layout, prepaint, window, app);
    }
}
