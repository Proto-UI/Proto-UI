//! Revision-bound host view geometry measurement for Proto UI GPUI components.
//! Binds real GPUI layout/prepaint bounds to committed render revisions without
//! owning the component's logical lifetime or scheduling Proto actions directly.
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::Rc,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GeometryMode {
    Exact,
    AtLeast,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeometrySample {
    pub generation: f64,
    pub revision: f64,
    pub requested: f64,
    pub status: &'static str,
    pub measurable: bool,
    pub width: f64,
    pub height: f64,
}

struct LastAck {
    revision: u64,
    requested: u64,
    measurable: bool,
    width: f64,
    height: f64,
}

struct State {
    mode: GeometryMode,
    generation: u64,
    disposed: bool,
    detached: bool,
    attachments: usize,
    lease_epoch: u64,
    published: Option<u64>,
    committed_revision: Option<u64>,
    last_queued_request: Option<u64>,
    pending: Vec<u64>,
    last_ack: Option<LastAck>,
}

impl State {
    fn new(mode: GeometryMode) -> Self {
        Self {
            mode,
            generation: 1,
            disposed: false,
            detached: false,
            attachments: 0,
            lease_epoch: 0,
            published: None,
            committed_revision: None,
            last_queued_request: None,
            pending: Vec::new(),
            last_ack: None,
        }
    }
}

fn parse_revision(value: f64) -> Option<u64> {
    if !value.is_finite()
        || value < 0.0
        || value.fract() != 0.0
        || value > 9_007_199_254_740_991.0
    {
        return None;
    }
    Some(value as u64)
}

pub struct ViewGeometry(Rc<RefCell<State>>);

impl ViewGeometry {
    pub fn new(mode: GeometryMode) -> Self {
        Self(Rc::new(RefCell::new(State::new(mode))))
    }

    pub fn publish(&self, revision: f64, request: f64) {
        let mut state = self.0.borrow_mut();
        if state.disposed {
            return;
        }
        let (Some(revision), Some(request)) = (parse_revision(revision), parse_revision(request))
        else {
            return;
        };
        if state.published.is_some_and(|published| revision < published) {
            return;
        }
        state.published = Some(revision);
        if state.last_queued_request != Some(request) {
            state.last_queued_request = Some(request);
            state.pending.push(request);
        }
    }

    pub fn dispose(&self) {
        dispose_state(&mut self.0.borrow_mut());
    }

    pub fn handle(&self) -> ViewGeometryHandle {
        ViewGeometryHandle(self.0.clone())
    }
}

impl Drop for ViewGeometry {
    fn drop(&mut self) {
        self.dispose();
    }
}

fn dispose_state(state: &mut State) {
    if state.disposed {
        return;
    }
    state.disposed = true;
    state.generation += 1;
    state.published = None;
    state.committed_revision = None;
    state.last_queued_request = None;
    state.pending.clear();
    state.last_ack = None;
}

#[derive(Clone)]
pub struct ViewGeometryHandle(Rc<RefCell<State>>);

impl ViewGeometryHandle {
    pub fn is_live(&self, generation: u64) -> bool {
        let state = self.0.borrow();
        !state.disposed && state.generation == generation
    }

    pub fn generation(&self) -> u64 {
        self.0.borrow().generation
    }

    pub fn dispose(&self) {
        dispose_state(&mut self.0.borrow_mut());
    }

    pub fn commit(
        &self,
        generation: u64,
        revision: f64,
        bounds: Option<Bounds<Pixels>>,
    ) -> Vec<GeometrySample> {
        let mut state = self.0.borrow_mut();
        if state.disposed || state.generation != generation {
            return Vec::new();
        }
        let Some(revision) = parse_revision(revision) else {
            return Vec::new();
        };
        if state
            .committed_revision
            .is_some_and(|committed| revision < committed)
        {
            return Vec::new();
        }
        if !state.published.is_some_and(|published| revision <= published) {
            return Vec::new();
        }

        state.committed_revision = Some(revision);

        let mut ready = Vec::new();
        let mut kept = Vec::new();
        for request in state.pending.drain(..) {
            if request <= revision {
                ready.push(request);
            } else {
                kept.push(request);
            }
        }
        state.pending = kept;

        let (measurable, width, height) = match bounds {
            Some(bounds) => {
                let width = bounds.size.width.as_f32() as f64;
                let height = bounds.size.height.as_f32() as f64;
                if width.is_finite() && height.is_finite() && (width > 0.0 || height > 0.0) {
                    (true, width, height)
                } else {
                    (false, 0.0, 0.0)
                }
            }
            None => (false, 0.0, 0.0),
        };

        if ready.is_empty() {
            if let Some(last) = &state.last_ack {
                if state.published == Some(revision)
                    && last.revision == revision
                    && (last.measurable != measurable
                        || crate::diff_f64(last.width, width)
                        || crate::diff_f64(last.height, height))
                {
                    ready.push(last.requested);
                }
            }
        }

        let mut samples = Vec::with_capacity(ready.len());
        for requested in ready {
            let superseded = state.mode == GeometryMode::Exact && requested != revision;
            let status = if superseded {
                "superseded"
            } else {
                "acknowledged"
            };
            let ack = !superseded;
            let sample_measurable = ack && measurable;
            let sample_width = if sample_measurable { width } else { 0.0 };
            let sample_height = if sample_measurable { height } else { 0.0 };
            if ack {
                state.last_ack = Some(LastAck {
                    revision,
                    requested,
                    measurable: sample_measurable,
                    width: sample_width,
                    height: sample_height,
                });
            }
            samples.push(GeometrySample {
                generation: generation as f64,
                revision: revision as f64,
                requested: requested as f64,
                status,
                measurable: sample_measurable,
                width: sample_width,
                height: sample_height,
            });
        }
        samples
    }
}

struct GeometryLease {
    geometry: ViewGeometryHandle,
    lease_epoch: u64,
    app: AsyncApp,
}

impl Drop for GeometryLease {
    fn drop(&mut self) {
        let should_check = {
            let mut state = self.geometry.0.borrow_mut();
            state.attachments = state.attachments.saturating_sub(1);
            !state.disposed && state.attachments == 0
        };
        if !should_check {
            return;
        }
        let geometry = self.geometry.clone();
        let lease_epoch = self.lease_epoch;
        self.app
            .foreground_executor()
            .spawn(async move {
                let mut state = geometry.0.borrow_mut();
                if !state.disposed
                    && state.attachments == 0
                    && state.lease_epoch == lease_epoch
                {
                    state.detached = true;
                    state.committed_revision = None;
                    state.last_ack = None;
                    if state.pending.is_empty() {
                        state.published = None;
                        state.last_queued_request = None;
                    }
                }
            })
            .detach();
    }
}

pub fn view_geometry<T: 'static, E: IntoElement>(
    element: E,
    geometry: ViewGeometryHandle,
    revision: f64,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: Option<fn(&mut T, &mut Context<T>, GeometrySample)>,
) -> impl IntoElement {
    Measured {
        element: element.into_element(),
        geometry,
        revision,
        owner,
        owner_id,
        on_sample,
    }
}

struct Measured<T: 'static, E> {
    element: E,
    geometry: ViewGeometryHandle,
    revision: f64,
    owner: WeakEntity<T>,
    owner_id: EntityId,
    on_sample: Option<fn(&mut T, &mut Context<T>, GeometrySample)>,
}

#[cfg(not(feature = "gpui-blanket-into-element"))]
impl<T: 'static, E: Element> IntoElement for Measured<T, E> {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl<T: 'static, E: Element> Element for Measured<T, E> {
    type RequestLayoutState = (E::RequestLayoutState, Rc<Cell<Option<Bounds<Pixels>>>>);
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element
            .id()
            .or_else(|| Some(("proto-view-geometry", self.owner_id).into()))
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
        let generation = window.with_element_state(
            id.expect("view geometry id"),
            |lease: Option<GeometryLease>, _| {
                let lease = lease.unwrap_or_else(|| {
                    let mut state = self.geometry.0.borrow_mut();
                    if !state.disposed {
                        if state.attachments == 0 {
                            if state.detached {
                                state.generation += 1;
                                state.detached = false;
                                state.committed_revision = None;
                                state.last_ack = None;
                            }
                            state.lease_epoch += 1;
                        }
                        state.attachments += 1;
                    }
                    GeometryLease {
                        geometry: self.geometry.clone(),
                        lease_epoch: state.lease_epoch,
                        app: app.to_async(),
                    }
                });
                let generation = self.geometry.generation();
                (generation, lease)
            },
        );
        let measured = Rc::new(Cell::new(None));
        let geometry = self.geometry.clone();
        let revision = self.revision;
        let owner = self.owner.clone();
        let on_sample = self.on_sample;
        let observed = measured.clone();
        window.defer(app, move |_window, app| {
            if !geometry.is_live(generation) {
                return;
            }
            let Some(owner) = owner.upgrade() else {
                geometry.dispose();
                return;
            };
            let samples = geometry.commit(generation, revision, observed.get());
            if samples.is_empty() {
                return;
            }
            if let Some(on_sample) = on_sample {
                owner.update(app, |view, cx| {
                    for sample in samples {
                        if !geometry.is_live(generation) {
                            break;
                        }
                        on_sample(view, cx, sample);
                    }
                });
            }
        });
        let (layout_id, inner) = self.element.request_layout(id, inspector, window, app);
        (layout_id, (inner, measured))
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
        layout.1.set(Some(bounds));
        self.element
            .prepaint(id, inspector, bounds, &mut layout.0, window, app)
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
        layout.1.set(Some(bounds));
        self.element
            .paint(id, inspector, bounds, &mut layout.0, prepaint, window, app);
    }
}
