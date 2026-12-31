//! The names and descriptions that a root takes from the parts inside it.
//!
//! GPUI gives no element the identity of another one. A part adds what it holds while its root is being drawn, and the root reads it when its
//! content is done. Nothing outlives that: AccessKit stops the application on the id of an element
//! that is not in the same tree. So a part that is drawn after its root, as deferred content is,
//! adds nothing.
use crate::anatomy::{Parts, Tree};
use gpui::{accesskit as ak, *};
use std::{any::TypeId, cell::RefCell, panic::Location, rc::Rc};

struct Held {
    of: Source,
    /// The accessible elements directly inside the part, whose names make its text.
    nodes: Vec<ak::NodeId>,
    /// The text that the part itself knows.
    text: String,
}

/// What the parts below one root hold in the frame being drawn.
#[derive(Clone, Default)]
pub(crate) struct Drawn(Rc<RefCell<Vec<Held>>>);

impl Drawn {
    /// The root clears it before it is drawn.
    pub(crate) fn clear(&self) {
        self.0.borrow_mut().clear();
    }

    /// The parts that `sources` name, in that order. Two parts with one key name nothing.
    fn read<T>(&self, sources: &[Source], mut each: impl FnMut(&Held) -> T) -> Vec<T> {
        let held = self.0.borrow();
        let only = |source: &Source| {
            let mut found = held.iter().filter(|held| held.of == *source);
            found.next().filter(|_| found.next().is_none())
        };
        sources.iter().filter_map(only).map(&mut each).collect()
    }
}

/// A part, by its role and its accessible key.
#[derive(PartialEq)]
pub struct Source(TypeId, String);

pub fn source<P: 'static>(key: impl Into<String>) -> Source {
    Source(TypeId::of::<P>(), key.into())
}

/// `element` as a part that a root can name itself with. Without a root in reach it is plain.
pub fn part<P: Clone + PartialEq + 'static>(
    element: impl IntoElement,
    root: Option<Entity<Parts<P>>>,
    key: impl Into<String>,
    text: &str,
    app: &App,
) -> impl Element {
    let held = Held {
        of: source::<P>(key),
        nodes: Vec::new(),
        text: text.to_owned(),
    };
    Joined {
        element: element.into_element(),
        role: Some(ak::Role::GenericContainer),
        link: Part(root.map(|parts| (parts.read(app).tree().drawn(), held))),
    }
}

/// `element` as a root that takes its name and its description from parts inside it.
pub fn related(
    element: impl IntoElement,
    tree: &Tree,
    names: Vec<Source>,
    descriptions: Vec<Source>,
) -> impl Element {
    Joined {
        element: element.into_element(),
        role: None,
        link: Root {
            drawn: tree.drawn(),
            names,
            descriptions,
        },
    }
}

/// `element` named by the accessible elements directly in it. A label of its own stays.
pub fn named_by_content(element: impl IntoElement) -> impl Element {
    Joined {
        element: element.into_element(),
        role: None,
        link: Content,
    }
}

/// Adds the text of a caller's bare string and shows it as a text element, as `slot_text` does.
pub fn slot_text(mut content: AnyElement, text: &mut String) -> AnyElement {
    if let Some(bare) = crate::bare_text(&mut content) {
        text.push_str(&bare);
    }
    crate::slot_text(content)
}

trait Link: 'static {
    /// The content is drawn, and `node` lists the accessible elements in it.
    fn end(&mut self, node: &mut ak::Node);
}

struct Part(Option<(Drawn, Held)>);

impl Link for Part {
    fn end(&mut self, node: &mut ak::Node) {
        let Some((drawn, mut held)) = self.0.take() else {
            return;
        };
        held.nodes = node.children().to_vec();
        // Its own label stands for everything inside it.
        if let Some(label) = node.label() {
            held.nodes.clear();
            held.text = label.to_owned();
        }
        drawn.0.borrow_mut().push(held);
    }
}

struct Root {
    drawn: Drawn,
    names: Vec<Source>,
    descriptions: Vec<Source>,
}

impl Link for Root {
    fn end(&mut self, node: &mut ak::Node) {
        let text = |sources: &[Source]| {
            let mut texts = self.drawn.read(sources, |held| held.text.clone());
            texts.retain(|text| !text.is_empty());
            texts.join(" ")
        };
        let named = self.drawn.read(&self.names, |held| held.nodes.clone());
        // The parts replace a name that the root has, which AccessKit would prefer.
        if !named.is_empty() && named.iter().all(|nodes| !nodes.is_empty()) {
            node.clear_label();
            node.set_labelled_by(named.concat());
        } else {
            let name = text(&self.names);
            if !name.is_empty() {
                node.set_label(name);
            }
        }
        let description = text(&self.descriptions);
        if !description.is_empty() {
            node.set_description(description);
        }
    }
}

struct Content;

impl Link for Content {
    fn end(&mut self, node: &mut ak::Node) {
        if node.label().is_none() {
            node.set_labelled_by(node.children().to_vec());
        }
    }
}

struct Joined<E, L> {
    element: E,
    /// Reported when the element has none. GPUI gives an element no node without a role.
    role: Option<ak::Role>,
    link: L,
}

impl<E: Element, L: Link> Element for Joined<E, L> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role().or(self.role)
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
        self.link.end(builder.parent_node());
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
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
