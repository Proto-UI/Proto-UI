//! The parts that joined one anatomy root, in the order its windows draw them. Every role is
//! one entity of its own nominal part type, so a query reads values the parts published and
//! never leases a part that is being updated.
use gpui::{accesskit as ak, *};
use std::{cell::Cell, collections::HashMap, mem, panic::Location, rc::Rc};

/// The members of a role, or their order, changed.
pub struct PartsChanged;

struct Member<P> {
    owner: EntityId,
    window: WindowId,
    state: P,
    mounts: Rc<Cell<usize>>,
}

pub struct Parts<P> {
    members: Vec<Member<P>>,
    /// Parts drawn since the last settled frame, in tree order.
    drawn: Vec<(EntityId, WindowId)>,
    announced: Vec<EntityId>,
    order: Rc<[P]>,
    /// A complete frame was requested to place parts that a cached view left out.
    completing: bool,
}

impl<P: Clone + 'static> EventEmitter<PartsChanged> for Parts<P> {}

impl<P: Clone + 'static> Default for Parts<P> {
    fn default() -> Self {
        Self {
            members: Vec::new(),
            drawn: Vec::new(),
            announced: Vec::new(),
            order: Rc::new([]),
            completing: false,
        }
    }
}

impl<P: Clone + 'static> Parts<P> {
    /// The current parts. The list keeps its values when parts change later.
    pub fn all(&self) -> Rc<[P]> {
        self.order.clone()
    }

    pub fn index_of(&self, owner: EntityId) -> f64 {
        let index = self.announced.iter().position(|id| *id == owner);
        index.map_or(-1., |index| index as f64)
    }

    /// Whether the last frame gave every part its place.
    pub fn placed(&self) -> bool {
        !self.completing
    }

    /// A joined part committed new exposed values.
    pub fn publish(&mut self, owner: EntityId, state: P) {
        if let Some(member) = self.members.iter_mut().find(|m| m.owner == owner) {
            member.state = state;
            self.refresh();
        }
    }

    fn refresh(&mut self) {
        let states: HashMap<_, _> = self.members.iter().map(|m| (m.owner, &m.state)).collect();
        let announced = self.announced.iter().filter_map(|id| states.get(id));
        self.order = announced.map(|state| (*state).clone()).collect();
    }

    fn draw(
        &mut self,
        owner: EntityId,
        window: WindowId,
        state: P,
        cx: &mut Context<Self>,
    ) -> Rc<Cell<usize>> {
        if self.drawn.is_empty() {
            // Runs when the frame is complete and the views it dropped are gone.
            let parts = cx.weak_entity();
            cx.defer(move |app| drop(parts.update(app, Self::settle)));
        }
        self.drawn.push((owner, window));
        if let Some(member) = self.members.iter_mut().find(|m| m.owner == owner) {
            member.window = window;
            return member.mounts.clone();
        }
        let mounts = Rc::new(Cell::new(0));
        self.members.push(Member {
            owner,
            window,
            state,
            mounts: mounts.clone(),
        });
        mounts
    }

    fn settle(&mut self, cx: &mut Context<Self>) {
        let drawn = mem::take(&mut self.drawn).into_iter().enumerate();
        let drawn: HashMap<_, _> = drawn.map(|(place, part)| (part, place)).collect();
        self.members.retain(|m| m.mounts.get() > 0);
        let place = |m: &Member<P>| drawn.get(&(m.owner, m.window));
        let mut windows: Vec<WindowId> = Vec::new();
        for m in &self.members {
            if !windows.contains(&m.window) {
                windows.push(m.window);
            }
        }
        let mut incomplete = Vec::new();
        let mut next = Vec::with_capacity(self.members.len());
        for window in windows {
            let (mut group, rest): (Vec<_>, Vec<_>) = mem::take(&mut self.members)
                .into_iter()
                .partition(|m| m.window == window);
            self.members = rest;
            // The drawn parts exchange places; a part that a cached view kept stays where it is.
            let slots: Vec<usize> = (0..group.len())
                .filter(|i| place(&group[*i]).is_some())
                .collect();
            let whole = slots.len() == group.len();
            let mut sorted = slots.clone();
            sorted.sort_by_key(|i| place(&group[*i]));
            let known = slots
                .iter()
                .all(|i| self.announced.contains(&group[*i].owner));
            if !whole && (!known || sorted != slots) {
                incomplete.extend(group.iter().map(|m| m.owner));
            }
            let mut order: Vec<usize> = (0..group.len()).collect();
            for (slot, from) in slots.into_iter().zip(sorted) {
                order[slot] = from;
            }
            let mut group: Vec<_> = group.drain(..).map(Some).collect();
            next.extend(order.into_iter().filter_map(|i| group[i].take()));
        }
        self.members = next;
        if !incomplete.is_empty() && !self.completing {
            self.completing = true;
            for owner in incomplete {
                App::notify(cx, owner);
            }
            self.refresh();
            return;
        }
        self.completing = false;
        let owners: Vec<_> = self.members.iter().map(|m| m.owner).collect();
        let changed = owners != self.announced;
        self.announced = owners;
        self.refresh();
        if changed {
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

    /// The view is being drawn; `run` takes the entries when the frame is settled.
    pub fn drawn<V: 'static>(&self, cx: &mut Context<V>, run: fn(&mut V, &mut Context<V>)) {
        if self.0.is_empty() {
            return;
        }
        let view = cx.weak_entity();
        // The roles settle in callbacks that this frame has yet to defer.
        cx.defer(move |app| app.defer(move |app| drop(view.update(app, run))));
    }

    pub fn take(&mut self) -> Vec<usize> {
        mem::take(&mut self.0)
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

/// The roles in reach of a view: those of the nearest root of each family.
#[derive(Clone, PartialEq)]
pub struct Domains(Rc<[AnyEntity]>);

impl Default for Domains {
    fn default() -> Self {
        Self(Rc::new([]))
    }
}

impl Domains {
    pub fn get<P: 'static>(&self) -> Option<Entity<Parts<P>>> {
        self.0.iter().find_map(|role| role.clone().downcast().ok())
    }

    /// The same roles with a nearer root's parts in place of an outer root's.
    pub fn with<P: 'static>(&self, parts: &Entity<Parts<P>>) -> Self {
        let near = AnyEntity::from(parts.clone());
        let outer = self
            .0
            .iter()
            .filter(|role| role.entity_type() != near.entity_type());
        Self(outer.cloned().chain([near.clone()]).collect())
    }
}

/// Keeps a part joined while GPUI keeps its rendered element.
struct Lease<P: Clone + 'static> {
    mounts: Rc<Cell<usize>>,
    parts: WeakEntity<Parts<P>>,
    app: AsyncApp,
}

impl<P: Clone + 'static> Drop for Lease<P> {
    fn drop(&mut self) {
        self.mounts.set(self.mounts.get() - 1);
        if self.mounts.get() > 0 {
            return;
        }
        // GPUI holds the app while it drops a frame. When other parts were drawn, their
        // settled frame has removed this one already.
        let (parts, app) = (self.parts.clone(), self.app.clone());
        self.app
            .foreground_executor()
            .spawn(async move { app.update(|app| drop(parts.update(app, Parts::settle))) })
            .detach();
    }
}

/// `element` as the rendered view of a part; without a root in reach it joins nothing.
pub fn part<P: Clone + 'static, E: IntoElement>(
    element: E,
    parts: Option<Entity<Parts<P>>>,
    owner: EntityId,
    state: P,
) -> impl IntoElement {
    Joined {
        element: element.into_element(),
        join: parts.map(|parts| (parts, owner, Some(state))),
    }
}

struct Joined<P: Clone + 'static, E> {
    element: E,
    join: Option<(Entity<Parts<P>>, EntityId, Option<P>)>,
}

#[cfg(not(feature = "gpui-blanket-into-element"))]
impl<P: Clone + 'static, E: Element> IntoElement for Joined<P, E> {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl<P: Clone + 'static, E: Element> Element for Joined<P, E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        match &self.join {
            Some((_, owner, _)) => Some(("proto-part", *owner).into()),
            None => self.element.id(),
        }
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

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        if let Some((parts, owner, state)) = &mut self.join {
            let state = state.take().expect("layout runs once");
            let shown = window.window_handle().window_id();
            let mounts = parts.update(app, |parts, cx| parts.draw(*owner, shown, state, cx));
            window.with_element_state(id.expect("part id"), |lease: Option<Lease<P>>, _| {
                let lease = lease.filter(|lease| Rc::ptr_eq(&lease.mounts, &mounts));
                let lease = lease.unwrap_or_else(|| {
                    mounts.set(mounts.get() + 1);
                    Lease {
                        mounts,
                        parts: parts.downgrade(),
                        app: app.to_async(),
                    }
                });
                ((), lease)
            });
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
