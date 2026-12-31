//! The names and descriptions that one part takes from other parts of its family.
//!
//! GPUI gives no element the identity of another one. A part adds what it holds when it has been
//! drawn, and a part that is drawn after it, or around it, reads that. The identities serve only
//! the frame that they come from: AccessKit stops the application on the id of an element that is
//! not in the same tree. A part that is drawn earlier, as the trigger of deferred content is, takes
//! the text that the other one had in the frame before, and asks for a frame when that is over.
use crate::anatomy::Parts;
use gpui::{accesskit as ak, *};
use std::{any::TypeId, cell::RefCell, mem, panic::Location, rc::Rc};

type Key = (TypeId, String);

struct Held {
    of: Key,
    /// The accessible elements directly inside the part, whose names make its text.
    nodes: Vec<ak::NodeId>,
    /// The text that the part itself knows.
    text: String,
}

#[derive(Default)]
struct Frames {
    now: Vec<Held>,
    /// The texts of the frame before.
    before: Vec<(Key, String)>,
}

/// What the parts below one root hold in the frame being drawn.
#[derive(Clone, Default)]
pub(crate) struct Drawn(Rc<RefCell<Frames>>);

/// The one entry of a key. Two parts with one key name nothing.
fn only<'a, T>(entries: &'a [T], key: &Key, of: impl Fn(&T) -> &Key) -> Option<&'a T> {
    let mut found = entries.iter().filter(|entry| of(entry) == key);
    found.next().filter(|_| found.next().is_none())
}

impl Drawn {
    /// The root begins a frame before it is drawn.
    pub(crate) fn clear(&self) {
        let mut frames = self.0.borrow_mut();
        let now = mem::take(&mut frames.now);
        frames.before = now.into_iter().map(|held| (held.of, held.text)).collect();
    }
}

/// A part, by its role and its accessible key, below the root in reach.
pub struct Source {
    drawn: Option<Drawn>,
    key: Key,
}

pub fn source<P: Clone + PartialEq + 'static>(
    root: Option<Entity<Parts<P>>>,
    key: impl Into<String>,
    app: &App,
) -> Source {
    Source {
        drawn: root.map(|parts| parts.read(app).tree().drawn()),
        key: (TypeId::of::<P>(), key.into()),
    }
}

impl Source {
    fn now<T>(&self, read: impl FnOnce(&Held) -> T) -> Option<T> {
        let frames = self.drawn.as_ref()?.0.borrow();
        only(&frames.now, &self.key, |held| &held.of).map(read)
    }
    fn before(&self) -> Option<String> {
        let frames = self.drawn.as_ref()?.0.borrow();
        only(&frames.before, &self.key, |(key, _)| key).map(|(_, text)| text.clone())
    }
}

/// `element` as a part that another one can name itself with. Without a root in reach it is plain.
pub fn part<P: Clone + PartialEq + 'static>(
    element: impl IntoElement,
    root: Option<Entity<Parts<P>>>,
    key: impl Into<String>,
    text: &str,
    app: &App,
) -> impl Element {
    let held = Held {
        of: (TypeId::of::<P>(), key.into()),
        nodes: Vec::new(),
        text: text.to_owned(),
    };
    Joined {
        element: element.into_element(),
        role: Some(ak::Role::GenericContainer),
        link: Part(root.map(|parts| (parts.read(app).tree().drawn(), held))),
    }
}

/// `element` with the name and the description that it takes from parts of its family.
pub fn related(
    element: impl IntoElement,
    names: Vec<Source>,
    descriptions: Vec<Source>,
) -> impl Element {
    Joined {
        element: element.into_element(),
        role: None,
        link: Related {
            names,
            descriptions,
            guessed: Vec::new(),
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
    fn painted(&mut self, _: &mut Window, _: &mut App) {}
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
        drawn.0.borrow_mut().now.push(held);
    }
}

struct Related {
    names: Vec<Source>,
    descriptions: Vec<Source>,
    /// The sources without a place in the frame so far, each with the text of the frame before.
    guessed: Vec<(Source, Option<String>)>,
}

impl Link for Related {
    fn end(&mut self, node: &mut ak::Node) {
        let mut guessed = Vec::new();
        let mut text = |sources: Vec<Source>| {
            let texts = sources.into_iter().filter_map(|source| {
                source.now(|held| held.text.clone()).or_else(|| {
                    let text = source.before();
                    guessed.push((source, text.clone()));
                    text
                })
            });
            let texts: Vec<_> = texts.filter(|text| !text.is_empty()).collect();
            texts.join(" ")
        };
        let nodes = |source: &Source| source.now(|held| held.nodes.clone());
        let named: Option<Vec<_>> = self.names.iter().map(nodes).collect();
        // The parts replace a name that the element has, which AccessKit would prefer.
        match named {
            Some(nodes) if !nodes.is_empty() && nodes.iter().all(|nodes| !nodes.is_empty()) => {
                node.clear_label();
                node.set_labelled_by(nodes.concat());
            }
            _ => {
                let name = text(mem::take(&mut self.names));
                if !name.is_empty() {
                    node.set_label(name);
                }
            }
        }
        let description = text(mem::take(&mut self.descriptions));
        if !description.is_empty() {
            node.set_description(description);
        }
        self.guessed = guessed;
    }

    fn painted(&mut self, window: &mut Window, app: &mut App) {
        let guessed = mem::take(&mut self.guessed);
        if guessed.is_empty() {
            return;
        }
        window.defer(app, move |window, _| {
            let held = |source: &Source| source.now(|held| held.text.clone());
            if guessed.iter().any(|(source, text)| held(source) != *text) {
                window.refresh();
            }
        });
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
        self.link.painted(window, app);
    }
}
