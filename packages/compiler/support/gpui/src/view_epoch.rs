//! A native rendered-element lease. It tracks physical attachment without owning
//! the component's logical lifetime or scheduling Proto actions.
use gpui::{accesskit as ak, *};
use std::{cell::RefCell, panic::Location, rc::Rc};

#[derive(Default)]
struct State {
    attachments: usize,
    generation: usize,
    painted: bool,
    ended: bool,
    /// The owner asked for a new frame since the last one that showed it.
    changed: bool,
}

#[derive(Clone, Default)]
pub struct ViewEpoch(Rc<RefCell<State>>);

impl ViewEpoch {
    /// Whether the view is attached and has not been ended.
    pub fn is_current(&self) -> bool {
        let state = self.0.borrow();
        state.attachments > 0 && !state.ended
    }

    /// End the currently mounted epoch during logical retirement. The native
    /// element lease may still be in the outgoing frame; its later drop is inert.
    pub fn end(&self) -> bool {
        let mut state = self.0.borrow_mut();
        if state.generation == 0 || state.ended {
            return false;
        }
        state.ended = true;
        true
    }
}

struct Lease<T: 'static> {
    epoch: ViewEpoch,
    owner: Entity<T>,
    app: AsyncApp,
    unmounted: fn(&mut T, &mut Context<T>),
    /// Tells a change of the owner from a frame that something else asked for.
    _watch: Option<Subscription>,
}

impl<T: 'static> Drop for Lease<T> {
    fn drop(&mut self) {
        let generation = {
            let mut state = self.epoch.0.borrow_mut();
            state.attachments -= 1;
            if state.attachments != 0 || state.ended {
                return;
            }
            state.generation
        };
        let epoch = self.epoch.clone();
        let owner = self.owner.clone();
        let app = self.app.clone();
        let unmounted = self.unmounted;
        // Element state is dropped while GPUI owns its frame/App borrow. Enter
        // only after that update, retaining the instance through the callback.
        self.app
            .foreground_executor()
            .spawn(async move {
                let deliver = {
                    let mut state = epoch.0.borrow_mut();
                    if state.attachments != 0 || state.generation != generation || state.ended {
                        false
                    } else {
                        state.ended = true;
                        true
                    }
                };
                if deliver {
                    app.update(|app| owner.update(app, unmounted));
                }
            })
            .detach();
    }
}

pub fn view_epoch<T: 'static, E: IntoElement>(
    element: E,
    epoch: ViewEpoch,
    owner: Entity<T>,
    unmounted: fn(&mut T, &mut Context<T>),
) -> impl IntoElement {
    view_epoch_with_hooks(element, epoch, owner, unmounted, None, None)
}

type ViewHook<T> = fn(&mut T, &mut Context<T>);

/// `mounted` runs after the first frame of an epoch, and `updated` after each later frame that the
/// owner asked for.
pub fn view_epoch_with_hooks<T: 'static, E: IntoElement>(
    element: E,
    epoch: ViewEpoch,
    owner: Entity<T>,
    unmounted: ViewHook<T>,
    mounted: Option<ViewHook<T>>,
    updated: Option<ViewHook<T>>,
) -> impl IntoElement {
    Mounted {
        element: element.into_element(),
        mounted,
        updated,
        epoch,
        owner,
        unmounted,
    }
}

struct Mounted<T: 'static, E> {
    element: E,
    epoch: ViewEpoch,
    owner: Entity<T>,
    unmounted: ViewHook<T>,
    mounted: Option<ViewHook<T>>,
    updated: Option<ViewHook<T>>,
}

impl<T: 'static, E: Element> Element for Mounted<T, E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        Some(("proto-view-epoch", self.owner.entity_id()).into())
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
        window.with_element_state(id.expect("view epoch id"), |lease: Option<Lease<T>>, _| {
            let lease = lease.unwrap_or_else(|| {
                let mut state = self.epoch.0.borrow_mut();
                if state.attachments == 0 {
                    state.generation += 1;
                    state.painted = false;
                    state.ended = false;
                }
                state.attachments += 1;
                let changes = self.epoch.clone();
                let watch = self.updated.map(|_| {
                    app.observe(&self.owner, move |_, _| {
                        changes.0.borrow_mut().changed = true
                    })
                });
                Lease {
                    epoch: self.epoch.clone(),
                    owner: self.owner.clone(),
                    app: app.to_async(),
                    unmounted: self.unmounted,
                    _watch: watch,
                }
            });
            ((), lease)
        });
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
        let (hook, generation) = {
            let mut state = self.epoch.0.borrow_mut();
            if state.ended || state.attachments == 0 {
                return;
            }
            let changed = std::mem::take(&mut state.changed);
            let hook = match std::mem::replace(&mut state.painted, true) {
                false => self.mounted,
                true => self.updated.filter(|_| changed),
            };
            let Some(hook) = hook else { return };
            (hook, state.generation)
        };
        // 绘制结束后再进入实体，已撤销或替换的视图不能接收旧回调。
        let epoch = self.epoch.clone();
        let owner = self.owner.clone();
        let async_app = app.to_async();
        app.foreground_executor()
            .spawn(async move {
                {
                    let state = epoch.0.borrow();
                    if state.attachments == 0 || state.generation != generation || state.ended {
                        return;
                    }
                }
                async_app.update(|app| owner.update(app, hook));
            })
            .detach();
    }
}
