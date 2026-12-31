//! One label and one target that share a reference. The reference holds its
//! participants weakly: each view owns its own part and drops it with itself.
use crate::anatomy::Parts;
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    panic::Location,
    rc::{Rc, Weak},
};

/// Associates one label view with one target view in the same window.
#[derive(Clone, Default)]
pub struct ControlLabelRef(Rc<RefCell<Vec<Weak<Member>>>>);

impl PartialEq for ControlLabelRef {
    fn eq(&self, other: &Self) -> bool {
        Rc::ptr_eq(&self.0, &other.0)
    }
}
impl Eq for ControlLabelRef {}
impl std::fmt::Debug for ControlLabelRef {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ControlLabelRef")
    }
}

/// Associations that a consumer supplies to one instance, apart from its props.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct InstanceAssociations {
    pub control_label: Option<ControlLabelRef>,
}

type Activate = Rc<dyn Fn(&(), &mut Window, &mut App)>;
enum Part {
    Label {
        naming: bool,
        activation: bool,
        text: SharedString,
    },
    Target {
        activate: Option<Activate>,
    },
}
struct Member {
    view: EntityId,
    part: RefCell<Option<Part>>,
    /// Elements of this view in the current element tree, and the window that shows them.
    mounted: Cell<usize>,
    window: Cell<Option<WindowId>>,
    /// The accessible elements that hold the text of a label's slot, from their prepaint until the
    /// frame is painted. AccessKit stops the application on the id of an element that has left.
    nodes: RefCell<Vec<ak::NodeId>>,
}

enum Name {
    Text(SharedString),
    Nodes(Vec<ak::NodeId>),
}

impl ControlLabelRef {
    pub fn new() -> Self {
        Self::default()
    }

    /// The label and the target, when each is the only one that a window shows.
    /// A second label or target makes the pair ambiguous, so neither gets an effect.
    fn pair(&self) -> Option<(Rc<Member>, Rc<Member>)> {
        let (mut label, mut target) = (None, None);
        for member in self.0.borrow().iter().filter_map(Weak::upgrade) {
            if member.mounted.get() == 0 {
                continue;
            }
            let slot = match &*member.part.borrow() {
                Some(Part::Label { .. }) => &mut label,
                Some(Part::Target { .. }) => &mut target,
                None => continue,
            };
            if slot.replace(member.clone()).is_some() {
                return None;
            }
        }
        let (label, target) = (label?, target?);
        (label.window.get() == target.window.get()).then_some((label, target))
    }

    fn name(&self) -> Option<Name> {
        let (label, _) = self.pair()?;
        let nodes = label.nodes.borrow().clone();
        let part = label.part.borrow();
        match &*part {
            Some(Part::Label { naming: true, .. }) if !nodes.is_empty() => Some(Name::Nodes(nodes)),
            Some(Part::Label {
                naming: true, text, ..
            }) if !text.is_empty() => Some(Name::Text(text.clone())),
            _ => None,
        }
    }

    /// A target may be drawn from a cached view, so tell each one that its name can have changed.
    fn refresh(&self, app: &mut App) {
        let targets: Vec<_> = self
            .0
            .borrow()
            .iter()
            .filter_map(Weak::upgrade)
            .filter(|member| matches!(&*member.part.borrow(), Some(Part::Target { .. })))
            .map(|member| member.view)
            .collect();
        for view in targets {
            app.notify(view);
        }
    }
}

/// One view's part in an association. It costs nothing until a consumer supplies a reference.
#[derive(Default)]
pub struct ControlLabel {
    member: Option<Rc<Member>>,
    reference: Option<ControlLabelRef>,
    /// The last press on the label went to a view inside it.
    taken: Rc<Cell<bool>>,
}

impl ControlLabel {
    /// Joins the label and the target of the nearest root, which `parts` belong to.
    pub fn of_family<P: Clone + PartialEq + 'static, T: 'static>(
        parts: Option<&Entity<Parts<P>>>,
        target: &'static str,
        cx: &mut Context<T>,
    ) -> Self {
        let mut own = Self::default();
        let control_label = parts.map(|parts| parts.read(cx).tree().label_pair::<P>(target));
        own.associate(InstanceAssociations { control_label }, cx);
        own
    }

    pub fn associate<T: 'static>(&mut self, next: InstanceAssociations, cx: &mut Context<T>) {
        if self.reference == next.control_label {
            return;
        }
        self.leave(cx);
        self.reference = next.control_label;
        if let Some(reference) = &self.reference {
            let member = self.member.get_or_insert_with(|| {
                Rc::new(Member {
                    view: cx.entity_id(),
                    part: RefCell::new(None),
                    mounted: Cell::new(0),
                    window: Cell::new(None),
                    nodes: RefCell::default(),
                })
            });
            let mut members = reference.0.borrow_mut();
            members.retain(|member| member.strong_count() > 0);
            members.push(Rc::downgrade(member));
            drop(members);
            reference.refresh(cx);
        }
        cx.notify();
    }

    fn leave(&mut self, app: &mut App) {
        if let (Some(reference), Some(own)) = (self.reference.take(), &self.member) {
            reference
                .0
                .borrow_mut()
                .retain(|member| !std::ptr::eq(member.as_ptr(), Rc::as_ptr(own)));
            reference.refresh(app);
        }
    }

    fn publish(&self, part: Part) -> Option<(ControlLabelRef, Rc<Member>)> {
        let binding = (self.reference.clone()?, self.member.clone()?);
        *binding.1.part.borrow_mut() = Some(part);
        Some(binding)
    }

    /// Hears a press on the label. A press takes the focus where it starts, so one that a control
    /// inside the label has taken is not the label's.
    pub fn on_press<E: StatefulInteractiveElement>(&self, element: E) -> E {
        let (taken, held, forward) = (self.taken.clone(), self.taken.clone(), self.forward());
        let element = element.on_mouse_down(MouseButton::Left, move |_, window, _| {
            taken.set(window.default_prevented());
        });
        crate::on_press(element, move |event, window, app| {
            if !(matches!(event, ClickEvent::Mouse(_)) && held.get()) {
                forward(event, window, app);
            }
        })
    }

    /// Forwards a primary click on the label to the target's own activation.
    fn forward(&self) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
        let binding = self
            .reference
            .clone()
            .zip(self.member.as_ref().map(Rc::downgrade));
        move |event, window, app| {
            let dragged = matches!(event, ClickEvent::Mouse(mouse)
                if (mouse.up.position - mouse.down.position).magnitude() > 6.);
            if !event.standard_click() || event.modifiers().modified() || dragged {
                return;
            }
            let Some((reference, own)) = &binding else {
                return;
            };
            let Some((label, target)) = reference.pair() else {
                return;
            };
            if !std::ptr::eq(own.as_ptr(), Rc::as_ptr(&label)) {
                return;
            }
            if !matches!(
                &*label.part.borrow(),
                Some(Part::Label {
                    activation: true,
                    ..
                })
            ) {
                return;
            }
            let activate = match &*target.part.borrow() {
                Some(Part::Target { activate }) => activate.clone(),
                _ => None,
            };
            if let Some(activate) = activate {
                activate(&(), window, app);
            }
        }
    }

    /// Present `element` as the label. `text` is what the label contributes as a name.
    pub fn label<E: IntoElement>(
        &self,
        element: E,
        naming: bool,
        activation: bool,
        text: SharedString,
    ) -> impl IntoElement + use<E> {
        self.associated(element, naming, activation, text, false)
    }

    /// Present `element` as a label whose slot holds text too. Its authored `name` comes first.
    /// A control after the label takes all accessible text in it. A control before or inside the
    /// label is drawn when only `text` is known: the label's own and a bare string in its slot.
    pub fn label_of_slot<E: IntoElement>(
        &self,
        element: E,
        naming: bool,
        activation: bool,
        name: SharedString,
        text: String,
    ) -> impl IntoElement + use<E> {
        let reads = name.is_empty();
        let text = if reads { text.into() } else { name };
        self.associated(element, naming, activation, text, reads)
    }

    fn associated<E: IntoElement>(
        &self,
        element: E,
        naming: bool,
        activation: bool,
        text: SharedString,
        reads: bool,
    ) -> Associated<E::Element> {
        Associated {
            element: element.into_element(),
            changed: self.member.as_ref().is_some_and(|own| {
                !matches!(&*own.part.borrow(), Some(Part::Label { naming: n, text: t, .. })
                    if *n == naming && *t == text)
            }),
            binding: self.publish(Part::Label {
                naming,
                activation,
                text,
            }),
            names: false,
            reads,
        }
    }

    /// Present `element` as the control. An authored name keeps precedence over the label's.
    pub fn target<E: IntoElement>(
        &self,
        element: E,
        authored_name: bool,
        activate: Option<Activate>,
    ) -> impl IntoElement + use<E> {
        Associated {
            element: element.into_element(),
            binding: self.publish(Part::Target { activate }),
            changed: false,
            names: !authored_name,
            reads: false,
        }
    }
}

/// Element state: it lives exactly as long as a window keeps showing the element.
struct Mount {
    reference: ControlLabelRef,
    /// Weak, so a released view stops taking part before its last frame is replaced.
    member: Weak<Member>,
    app: AsyncApp,
}
impl Drop for Mount {
    fn drop(&mut self) {
        if let Some(member) = self.member.upgrade() {
            member.mounted.set(member.mounted.get() - 1);
        }
        let (app, reference) = (self.app.clone(), self.reference.clone());
        // Element state is dropped while GPUI owns its frame, so repaint after it.
        self.app
            .foreground_executor()
            .spawn(async move { app.update(|app| reference.refresh(app)) })
            .detach();
    }
}

struct Associated<E> {
    element: E,
    binding: Option<(ControlLabelRef, Rc<Member>)>,
    changed: bool,
    names: bool,
    /// The accessible elements in it hold its text.
    reads: bool,
}

impl<E: Element> Element for Associated<E> {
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
    /// Every view is laid out before the first one is prepainted, so the label's current text is
    /// known here even when the label comes later in the tree.
    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
        let reference = self.binding.as_ref().filter(|_| {
            if !self.names || !node.labelled_by().is_empty() {
                return false;
            }
            // TextControlA11y resolves the editor's labelledBy into its label. Unlike
            // a button's content-derived name, that explicit name takes precedence.
            match node.role() {
                ak::Role::TextInput | ak::Role::MultilineTextInput | ak::Role::SearchInput => {
                    node.label().is_none_or(str::is_empty)
                }
                _ => true,
            }
        });
        if let Some(name) = reference.and_then(|(reference, _)| reference.name()) {
            match name {
                Name::Text(text) => node.set_label(text.to_string()),
                Name::Nodes(nodes) => {
                    node.clear_label();
                    node.set_labelled_by(nodes);
                }
            }
        }
    }
    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(prepaint, builder);
        if let (true, Some((_, member))) = (self.reads, &self.binding) {
            *member.nodes.borrow_mut() = builder.parent_node().children().to_vec();
        }
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        if let Some((reference, member)) = &self.binding {
            member.nodes.borrow_mut().clear();
            let shown_in = window.window_handle().window_id();
            let mut moved = member.window.replace(Some(shown_in)) != Some(shown_in);
            window.with_element_state(id.expect("control label id"), |mount: Option<Mount>, _| {
                let mut mount = mount.unwrap_or_else(|| {
                    moved = true;
                    member.mounted.set(member.mounted.get() + 1);
                    Mount {
                        reference: reference.clone(),
                        member: Rc::downgrade(member),
                        app: app.to_async(),
                    }
                });
                mount.reference = reference.clone();
                ((), mount)
            });
            if moved || self.changed {
                let reference = reference.clone();
                app.defer(move |app| reference.refresh(app));
            }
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
        if let Some((_, member)) = &self.binding {
            member.nodes.borrow_mut().clear();
        }
    }
}
