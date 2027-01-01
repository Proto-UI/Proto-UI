//! Official roots and the parts that name and describe them, each from its own file, in the
//! accessibility tree that GPUI builds for a screen reader.
use generated_gpui_consumer::separate_modules::{
    DialogTitle, FieldsetDescription, FieldsetLegend, FieldsetRoot, ProgressLabel, ProgressRoot, TreeItem, TreeRoot,
};
use gpui::{
    accesskit, div, prelude::*, A11ySubtreeBuilder, AnyElement, AnyView, App, Bounds, ElementId,
    Entity, GlobalElementId, InspectorElementId, IntoElement, LayoutId, Pixels, SharedString,
    StyleRefinement, TestAppContext, Text, VisualTestContext, Window,
};
use proto_ui_gpui_support::{accessible_parts as ap, anatomy as an, glass};
use serde_json::{json, Value};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

struct Page<V>(Entity<V>);
impl<V: Render> Render for Page<V> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

type Slot = Rc<RefCell<Box<dyn Fn() -> Vec<AnyElement>>>>;
fn draws(slot: &Slot) -> impl Fn(&mut Window, &mut App) -> AnyElement + 'static {
    let slot = slot.clone();
    move |_, _| div().children(slot.borrow()()).into_any_element()
}

/// The next frame's node with `role`, and the text of every node in that frame.
fn frame<V: Render>(ui: &mut VisualTestContext, root: &Entity<V>, role: &str) -> (Value, Vec<String>) {
    root.update(ui, |_, cx| cx.notify());
    ui.run_until_parked();
    let tree = ui.update(|window, _| window.debug_a11y_tree_json()).expect("a screen reader is there");
    let tree: Value = serde_json::from_str(&tree).unwrap();
    let nodes: Vec<Value> = tree["nodes"].as_object().unwrap().values().map(|node| node["aria"].clone()).collect();
    let mut texts: Vec<String> = nodes
        .iter()
        .filter(|node| node["role"] == "Label")
        .map(|node| node["value"].as_str().unwrap().to_owned())
        .collect();
    texts.sort();
    let mut found = nodes.into_iter().filter(|node| node["role"] == role);
    let node = found.next().expect("the root has a node");
    assert!(found.next().is_none());
    (node, texts)
}

#[gpui::test]
fn a_fieldset_takes_its_name_and_description_from_its_parts(cx: &mut TestAppContext) {
    let props = FieldsetRoot::PartProps { ariaLabel: Some(Some("Own".into())), ..Default::default() };
    let root = cx.update(|app| FieldsetRoot::Part::mount(props, &FieldsetRoot::ContextScope::default(), app)).ok().unwrap();
    let shared = root.read_with(cx, |root, _| root.child_scope());
    let legend = |cx: &mut TestAppContext, text: &'static str| {
        let scope = FieldsetLegend::ContextScope::default().with_shared(shared.shared());
        let view = cx.update(|app| FieldsetLegend::Part::mount(FieldsetLegend::PartProps::new(), &scope, app)).ok().unwrap();
        view.update(cx, |view, cx| {
            // Text that only the caller's element knows.
            view.set_content(move |_, _| div().child(Text::new("text".into(), text.into())).into_any_element(), cx)
        });
        view
    };
    let (first, second) = (legend(cx, "Billing"), legend(cx, "Shipping"));
    let scope = FieldsetDescription::ContextScope::default().with_shared(shared.shared());
    let description = cx
        .update(|app| FieldsetDescription::Part::mount(FieldsetDescription::PartProps::new(), &scope, app))
        .ok()
        .unwrap();
    description.update(cx, |view, cx| view.set_content(|_, _| "As on the card".into_any_element(), cx));

    let slot: Slot = Rc::new(RefCell::new(Box::new(Vec::new)));
    root.update(cx, |root, cx| root.set_content(draws(&slot), cx));
    let window = cx.add_window(|_, _| Page(root.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    let mut show = |parts: Box<dyn Fn() -> Vec<AnyElement>>| {
        *slot.borrow_mut() = parts;
        frame(&mut ui, &root, "Group")
    };

    let (node, texts) = show(Box::new(Vec::new));
    assert_eq!((&node["label"], &node["description"]), (&json!("Own"), &Value::Null));
    assert!(texts.is_empty());

    let parts = (first.clone(), description.clone());
    let (node, texts) = show(Box::new(move || vec![parts.0.clone().into_any_element(), parts.1.clone().into_any_element()]));
    assert_eq!(node["label"], Value::Null, "a reader would prefer it to the legend");
    assert_eq!(node["description"], "As on the card");
    assert_eq!(texts, ["As on the card", "Billing"], "the parts keep their own text");

    let parts = (first.clone(), second);
    let (node, _) = show(Box::new(move || vec![parts.0.clone().into_any_element(), parts.1.clone().into_any_element()]));
    assert_eq!((&node["label"], &node["description"]), (&json!("Own"), &Value::Null), "two legends name nothing");

    // GPUI leaves the elements of a reused view out of the tree, and AccessKit accepts no
    // relation to an element that is not in it.
    let cached = first.clone();
    let parts: Box<dyn Fn() -> Vec<AnyElement>> = Box::new(move || {
        vec![AnyView::from(cached.clone()).cached(StyleRefinement::default().size_full()).into_any_element()]
    });
    let (node, texts) = show(parts);
    assert_eq!((&node["label"], texts.len()), (&Value::Null, 1));
    // The root misses its legend in such a frame and asks for one that draws it.
    let (node, texts) = frame(&mut ui, &root, "Group");
    assert_eq!((&node["label"], texts.len()), (&Value::Null, 1));
}

#[gpui::test]
fn a_progress_bar_reports_its_range_and_takes_the_name_of_its_label(cx: &mut TestAppContext) {
    let props = |value, text: &str| ProgressRoot::PartProps {
        value,
        max: Some(Some(40.)),
        valueText: Some(Some(text.into())),
        ..Default::default()
    };
    let root = cx
        .update(|app| ProgressRoot::Part::mount(props(Some(10.).into(), "Ten"), &ProgressRoot::ContextScope::default(), app))
        .ok()
        .unwrap();
    let shared = root.read_with(cx, |root, _| root.child_scope());
    let scope = ProgressLabel::ContextScope::default().with_shared(shared.shared());
    let label = cx.update(|app| ProgressLabel::Part::mount(ProgressLabel::PartProps::new(), &scope, app)).ok().unwrap();
    label.update(cx, |view, cx| view.set_content(|_, _| "Upload".into_any_element(), cx));
    let slot: Slot = Rc::new(RefCell::new(Box::new(move || vec![label.clone().into_any_element()])));
    root.update(cx, |root, cx| root.set_content(draws(&slot), cx));
    let window = cx.add_window(|_, _| Page(root.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();

    let (node, texts) = frame(&mut ui, &root, "ProgressIndicator");
    let range = |node: &Value| ["min_numeric_value", "max_numeric_value", "numeric_value", "value"].map(|key| node[key].clone());
    assert_eq!(json!(range(&node)), json!([0., 40., 10., "Ten"]));
    assert_eq!((&node["label"], texts), (&Value::Null, vec!["Upload".to_owned()]));

    let _ = root.update(&mut ui, |root, cx| root.set_props(props(None.into(), ""), cx));
    let (node, _) = frame(&mut ui, &root, "ProgressIndicator");
    assert_eq!(json!(range(&node)), json!([0., 40., null, null]), "it has no value yet");
}

#[gpui::test]
fn a_title_shows_its_text_and_has_no_name_of_its_own(cx: &mut TestAppContext) {
    let scope = DialogTitle::ContextScope::default();
    let title = cx.update(|app| DialogTitle::Part::mount(DialogTitle::PartProps::new(), &scope, app)).ok().unwrap();
    title.update(cx, |view, cx| view.set_content(|_, _| "Details".into_any_element(), cx));
    let window = cx.add_window(|_, _| Page(title.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    let (node, texts) = frame(&mut ui, &title, "GenericContainer");
    assert_eq!((&node["label"], texts), (&Value::Null, vec!["Details".to_owned()]));
}

/// Reads the relation that GPUI's debug tree leaves out.
struct Reads<E> {
    element: E,
    names: Seen,
}
impl<E: Element> Element for Reads<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;
    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        self.element.source_location()
    }
    fn a11y_role(&self) -> Option<accesskit::Role> {
        self.element.a11y_role()
    }
    fn write_a11y_info(&self, node: &mut accesskit::Node) {
        self.element.write_a11y_info(node);
    }
    fn a11y_synthetic_children(&mut self, prepaint: &mut Self::PrepaintState, builder: &mut A11ySubtreeBuilder) {
        self.element.a11y_synthetic_children(prepaint, builder);
        let node = builder.parent_node();
        self.names.set(Some((node.labelled_by().to_vec(), node.children().to_vec())));
    }
    fn request_layout(&mut self, id: Option<&GlobalElementId>, inspector: Option<&InspectorElementId>, window: &mut Window, app: &mut App) -> (LayoutId, Self::RequestLayoutState) {
        self.element.request_layout(id, inspector, window, app)
    }
    fn prepaint(&mut self, id: Option<&GlobalElementId>, inspector: Option<&InspectorElementId>, bounds: Bounds<Pixels>, layout: &mut Self::RequestLayoutState, window: &mut Window, app: &mut App) -> Self::PrepaintState {
        self.element.prepaint(id, inspector, bounds, layout, window, app)
    }
    fn paint(&mut self, id: Option<&GlobalElementId>, inspector: Option<&InspectorElementId>, bounds: Bounds<Pixels>, layout: &mut Self::RequestLayoutState, prepaint: &mut Self::PrepaintState, window: &mut Window, app: &mut App) {
        self.element.paint(id, inspector, bounds, layout, prepaint, window, app);
    }
}

#[derive(Clone, PartialEq)]
struct Heading;
type Seen = Rc<Cell<Option<(Vec<accesskit::NodeId>, Vec<accesskit::NodeId>)>>>;
struct Panel {
    tree: an::Tree,
    headings: Entity<an::Parts<Heading>>,
    kept: glass::Kept,
    root: Seen,
    part: Seen,
    tab: Seen,
    words: &'static str,
}
/// Nobody states a scheme here, so the glass asks for no picture.
fn no_model(_: &glass::Input) -> glass::Picture {
    unreachable!()
}
const SLOT: glass::Slot = glass::Slot {
    source: glass::Scope::InAppBackdrop,
    follows_glass: true,
};
const GLASS: glass::Candidate = glass::Candidate {
    variant: glass::Variant::Regular,
    tint: false,
    press: false,
};
impl Render for Panel {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let text = |name: &'static str| Text::new(SharedString::from(name).into(), name.into());
        let heading = div().id("heading").child(text("Two")).child(div().child(text("words")));
        let part = ap::part(heading, Some(self.headings.clone()), "title", self.words, cx);
        let tab = div().id("tab").role(gpui::Role::Tab).child(div().child(text("One")));
        let tab = Reads { element: ap::named_by_content(tab), names: self.tab.clone() };
        let early = div().id("early").role(gpui::Role::Button);
        let early = ap::related(early, Vec::new(), vec![ap::source(Some(self.headings.clone()), "title", cx)]);
        let root = div()
            .id("panel")
            .role(gpui::Role::Group)
            .child(early)
            .child(Reads { element: part, names: self.part.clone() })
            .child(tab);
        let names = vec![ap::source(Some(self.headings.clone()), "title", cx)];
        let root = glass::glass(root, SLOT, [(true, GLASS)], self.kept.clone(), no_model);
        let root = ap::related(root, names, Vec::new());
        let root = an::root(Reads { element: root, names: self.root.clone() }, &self.tree);
        glass::scene(glass::Source::color([0.5; 3]), root)
    }
}

#[gpui::test]
fn a_glass_root_points_at_the_accessible_text_inside_its_part(cx: &mut TestAppContext) {
    let (root, part, tab) = (Seen::default(), Seen::default(), Seen::default());
    let shown = (root.clone(), part.clone(), tab.clone());
    let window = cx.add_window(move |_, cx| {
        let tree = an::Tree::default();
        let headings = cx.new(|_| an::Parts::new(&tree));
        Panel { tree, headings, kept: Default::default(), root: shown.0, part: shown.1, tab: shown.2, words: "Two words" }
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    let _ = window.update(&mut ui, |_, _, cx| cx.notify());
    ui.run_until_parked();
    let (names, _) = root.take().unwrap();
    let (_, texts) = part.take().unwrap();
    assert_eq!((names.len(), names), (2, texts));
    let (names, texts) = tab.take().unwrap();
    assert_eq!((names.len(), names), (1, texts), "AccessKit names no tab by its content");

    let described = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        let tree = ui.update(|window, _| window.debug_a11y_tree_json()).unwrap();
        ["Two words", "Three"].map(|text| tree.contains(&format!("\"description\": \"{text}\"")))
    };
    assert_eq!(described(&mut ui), [true, false], "a part describes the one that is drawn before it");
    let _ = window.update(&mut ui, |panel, _, cx| {
        panel.words = "Three";
        cx.notify();
    });
    assert_eq!(described(&mut ui), [false, true]);
}

/// AccessKit counts from zero, and the author of a tree from one. A letter finds the next item.
#[gpui::test]
fn tree_items_place_themselves_and_a_letter_finds_one(cx: &mut TestAppContext) {
    let props = TreeRoot::PartProps { defaultExpandedKeys: Some(Some(vec!["b".into()])), ..Default::default() };
    let root = cx.update(|app| TreeRoot::Part::mount(props, &TreeRoot::ContextScope::new(|_, _| {}), app)).ok().unwrap();
    let scope = root.read_with(cx, |root, _| root.child_scope());
    let item = |cx: &mut TestAppContext, key: &'static str, parent: &'static str| {
        let scope = TreeItem::ContextScope::new(|_, _| {}).with_shared(scope.shared());
        let props = TreeItem::PartProps {
            nodeKey: key.into(),
            parentKey: parent.into(),
            textValue: key.into(),
            ..Default::default()
        };
        let view = cx.update(|app| TreeItem::Part::mount(props, &scope, app)).ok().unwrap();
        view.update(cx, |view, cx| view.set_content(move |_, _| key.into_any_element(), cx));
        view
    };
    let items = [item(cx, "a", ""), item(cx, "b", ""), item(cx, "É", "b")];
    let shown = items.clone();
    let slot: Slot = Rc::new(RefCell::new(Box::new(move || shown.iter().map(|item| item.clone().into_any_element()).collect())));
    root.update(cx, |root, cx| root.set_content(draws(&slot), cx));
    let window = cx.add_window(|_, _| Page(root.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    let mut read = || {
        let (tree, _) = frame(&mut ui, &root, "Tree");
        let all = ui.update(|window, _| window.debug_a11y_tree_json()).unwrap();
        let all: Value = serde_json::from_str(&all).unwrap();
        let mut places: Vec<_> = all["nodes"]
            .as_object()
            .unwrap()
            .values()
            .map(|node| &node["aria"])
            .filter(|node| node["role"] == "TreeItem")
            .map(|node| (node["level"].as_u64().unwrap(), node["position_in_set"].as_u64().unwrap()))
            .collect();
        places.sort();
        (tree["invalid"].clone(), places)
    };
    assert_eq!(read(), (Value::Null, vec![(0, 0), (0, 1), (1, 0)]));

    ui.update(|window, _| window.activate_window());
    ui.update(|window, app| items[0].update(app, |item, cx| item.actions(cx).focusSelf(window)));
    ui.run_until_parked();
    let mut focused = |keys: &str| {
        ui.simulate_keystrokes(keys);
        items.each_ref().map(|item| item.read_with(&ui, |item, _| item.projection().focused()))
    };
    assert_eq!(focused("b"), [false, true, false]);
    assert_eq!(focused("e"), [false, false, true], "without its accent");
    assert_eq!(focused("e"), [false, false, true], "no other item begins with it");
    assert_eq!(focused("home"), [true, false, false]);
}
