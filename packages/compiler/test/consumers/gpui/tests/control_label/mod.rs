//! A label and a button share one reference. The label's text names the button, and a click on the
//! label runs the button's own action, for as long as they are the only pair one window shows.

use super::support::ObservedText;
use generated_gpui_consumer::{
    field_label::{FieldLabel, FieldLabelProps},
    labelled_button::{LabelledButton, LabelledButtonProps},
    native_control_target::{NativeControlTarget, NativeControlTargetProps},
};
use generated_gpui_consumer::official::label::{Label, LabelProps};
use gpui::{
    accesskit, canvas, div, point, prelude::*, px, AnyView, App, Element, Entity, Modifiers, MouseButton, Pixels, Point,
    StyleRefinement, TestAppContext, Text, TestDispatcher, VisualTestContext, Window,
};
use proto_ui_gpui_support::control_label::{ControlLabelRef, InstanceAssociations};
use std::{cell::Cell, rc::Rc, sync::Arc};

struct Form {
    labels: Vec<Entity<FieldLabel>>,
    button: Option<AnyView>,
}
impl Render for Form {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .children(self.button.clone())
            .children(self.labels.clone())
    }
}

const LABEL: Point<Pixels> = point(px(20.), px(30.));

fn row(style: &mut StyleRefinement) {
    style.size.width = Some(px(100.).into());
    style.size.height = Some(px(20.).into());
}
fn bind(reference: &ControlLabelRef) -> InstanceAssociations {
    InstanceAssociations { control_label: Some(reference.clone()) }
}
fn label(app: &mut gpui::App, reference: &ControlLabelRef, text: &str) -> Entity<FieldLabel> {
    app.new(|cx| {
        FieldLabel::new(FieldLabelProps { text: text.into(), ..FieldLabelProps::new() })
            .with_style_projection(|_, style| row(style))
            .with_instance_associations(bind(reference), cx)
    })
}
fn button(app: &mut gpui::App, reference: &ControlLabelRef) -> Entity<LabelledButton> {
    app.new(|cx| {
        LabelledButton::new(LabelledButtonProps::new())
            .with_style_projection(|_, style| row(style))
            .with_instance_associations(bind(reference), cx)
    })
}

struct Fixture {
    ui: VisualTestContext,
    form: Entity<Form>,
    label: Entity<FieldLabel>,
    button: Entity<LabelledButton>,
    reference: ControlLabelRef,
}
impl Fixture {
    fn new(cx: &mut TestAppContext) -> Self {
        let reference = ControlLabelRef::new();
        let (label, button) =
            cx.update(|app| (label(app, &reference, "Alerts"), button(app, &reference)));
        let window = cx.add_window(|_, _| Form {
            labels: vec![label.clone()],
            button: Some(button.clone().into()),
        });
        let form = window.root(cx).unwrap();
        let ui = VisualTestContext::from_window(window.into(), cx);
        ui.run_until_parked();
        Self { ui, form, label, button, reference }
    }
    fn name(&mut self) -> Option<String> {
        reported_name(&mut self.ui, &self.button)
    }
    fn click(&mut self, modifiers: Modifiers) -> f64 {
        self.ui.simulate_mouse_move(LABEL, None, Modifiers::default());
        self.ui.simulate_click(LABEL, modifiers);
        self.count()
    }
    fn count(&mut self) -> f64 {
        self.ui.run_until_parked();
        self.button.read_with(&self.ui, |view, _| view.projection().count())
    }
    fn set_label(&mut self, change: impl FnOnce(&mut FieldLabelProps)) {
        let mut props = FieldLabelProps::new();
        change(&mut props);
        self.label.update(&mut self.ui, |view, cx| view.set_props(props, cx));
        self.ui.run_until_parked();
    }
    fn set_button(&mut self, change: impl FnOnce(&mut LabelledButtonProps)) {
        let mut props = LabelledButtonProps::new();
        change(&mut props);
        self.button.update(&mut self.ui, |view, cx| {
            view.set_props(props, cx);
        });
        self.ui.run_until_parked();
    }
}
/// GPUI reports an element only with a role, so a name without one would reach nobody.
fn reported_name<V: Render>(ui: &mut VisualTestContext, view: &Entity<V>) -> Option<String> {
    ui.run_until_parked();
    ui.update(|window, app| {
        view.update(app, |view, cx| {
            let element = view.render(window, cx).into_element();
            let mut node = accesskit::Node::new(element.a11y_role().expect("a reported element"));
            element.write_a11y_info(&mut node);
            node.label().filter(|name| !name.is_empty()).map(str::to_owned)
        })
    })
}
fn context() -> TestAppContext {
    TestAppContext::build_with_text_system(
        TestDispatcher::new(0),
        None,
        Arc::new(ObservedText::default()),
    )
}

#[test]
fn a_label_names_its_button_and_runs_its_action() {
    let mut cx = context();
    let mut form = Fixture::new(&mut cx);
    assert_eq!(form.name().as_deref(), Some("Alerts"));
    assert_eq!(form.click(Modifiers::default()), 1.);

    let repaints = Rc::new(Cell::new(0));
    let seen = repaints.clone();
    let button = form.button.clone();
    let _watch = form
        .ui
        .cx
        .update(|app| app.observe(&button, move |_, _| seen.set(seen.get() + 1)));
    form.set_label(|props| props.text = "News".into());
    assert!(repaints.get() > 0, "a new label text repaints the button");
    assert_eq!(form.name().as_deref(), Some("News"));

    form.set_button(|props| props.name = "Own".into());
    assert_eq!(form.name().as_deref(), Some("Own"), "an authored name wins");
    form.set_button(|props| props.disabled = true);
    assert_eq!(form.click(Modifiers::default()), 1., "a disabled button does nothing");
    assert_eq!(form.name().as_deref(), Some("News"), "and keeps its name");
    form.set_button(|_| {});

    for modifiers in [Modifiers::shift(), Modifiers::control(), Modifiers::alt()] {
        assert_eq!(form.click(modifiers), 1., "a modified click does nothing");
    }
    form.ui.simulate_mouse_down(LABEL, MouseButton::Left, Modifiers::default());
    form.ui.simulate_mouse_up(
        LABEL + point(px(40.), px(0.)),
        MouseButton::Left,
        Modifiers::default(),
    );
    assert_eq!(form.count(), 1., "a drag over the label does nothing");

    form.set_label(|props| props.activation = false);
    assert_eq!(form.click(Modifiers::default()), 1.);
    assert_eq!(form.name().as_deref(), Some("Alerts"));
    form.set_label(|props| props.naming = false);
    assert_eq!(form.name(), None);
    assert_eq!(form.click(Modifiers::default()), 2.);
    drop((_watch, form));
    cx.quit();
}

#[test]
fn a_label_names_a_root_that_declares_no_role() {
    let mut cx = context();
    let reference = ControlLabelRef::new();
    let (label, target) = cx.update(|app| {
        let target = app.new(|cx| {
            NativeControlTarget::new(NativeControlTargetProps::new()).with_instance_associations(bind(&reference), cx)
        });
        (label(app, &reference, "Alerts"), target)
    });
    let window = cx.add_window(|_, _| Form {
        labels: vec![label],
        button: Some(target.clone().into()),
    });
    let mut ui = VisualTestContext::from_window(window.into(), &cx);
    assert_eq!(reported_name(&mut ui, &target).as_deref(), Some("Alerts"));
    drop((ui, target));
    cx.quit();
}

#[test]
fn an_editor_prefers_its_resolved_name_and_falls_back_to_the_associated_label() {
    use super::text_control::find_a11y_node;
    use generated_gpui_consumer::official_input::{ContextScope, Part, PartProps};
    use proto_ui_gpui_support::text_control::TextInputHost;

    let mut cx = context();
    cx.update(|app| app.set_global(TextInputHost {
        resolve_text: |_, _, id| (id == "title").then(|| "Account".into()),
        configure: |_, _, _, _| panic!("a read-only editor must not start editing"),
    }));
    let reference = ControlLabelRef::new();
    let mut props = PartProps {
        labelledBy: Some(Some("title".into())),
        defaultValue: Some(Some("seed".into())),
        readOnly: Some(Some(true)),
        ..Default::default()
    };
    let input = cx.update(|app| Part::mount(props.clone(), &ContextScope::default(), app)).ok().unwrap();
    input.update(&mut cx, |view, cx| {
        view.set_style_projection(|_, style| row(style), cx);
        view.set_instance_associations(bind(&reference), cx);
    });
    let label = cx.update(|app| label(app, &reference, "Alerts"));
    let window = cx.add_window(|_, _| Form {
        labels: vec![label],
        button: Some(input.clone().into()),
    });
    let mut ui = VisualTestContext::from_window(window.into(), &cx);
    // 编辑器返回 AnyElement，实际的 TextInput 节点在窗口的可访问性树中。
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    assert_eq!(find_a11y_node(&mut ui, "TextInput")["label"], "Account");

    props.labelledBy = None;
    input.update(&mut ui, |view, cx| view.set_props(props.clone(), cx));
    assert_eq!(find_a11y_node(&mut ui, "TextInput")["label"], "Alerts");

    props.labelledBy = Some(Some("title".into()));
    input.update(&mut ui, |view, cx| view.set_props(props, cx));
    assert_eq!(find_a11y_node(&mut ui, "TextInput")["label"], "Account");
    drop((ui, input));
    cx.quit();
}

#[test]
fn an_association_follows_its_only_mounted_pair() {
    let mut cx = context();
    let mut form = Fixture::new(&mut cx);
    let other = ControlLabelRef::new();

    // Rebinding either side ends the pair, and binding it again restores the pair.
    form.label.update(&mut form.ui, |view, cx| view.set_instance_associations(bind(&other), cx));
    assert_eq!((form.name(), form.click(Modifiers::default())), (None, 0.));
    form.button.update(&mut form.ui, |view, cx| view.set_instance_associations(bind(&other), cx));
    assert_eq!(form.name().as_deref(), Some("Alerts"));
    assert_eq!(form.click(Modifiers::default()), 1.);
    form.button.update(&mut form.ui, |view, cx| {
        view.set_instance_associations(InstanceAssociations::default(), cx)
    });
    assert_eq!((form.name(), form.click(Modifiers::default())), (None, 1.));
    for view in [form.reference.clone()] {
        form.label.update(&mut form.ui, |label, cx| {
            label.set_instance_associations(bind(&view), cx)
        });
        form.button.update(&mut form.ui, |button, cx| {
            button.set_instance_associations(bind(&view), cx)
        });
    }
    assert_eq!(form.name().as_deref(), Some("Alerts"));

    // A second label is ambiguous until it leaves.
    let reference = form.reference.clone();
    let second = form.ui.cx.update(|app| label(app, &reference, "Second"));
    form.form.update(&mut form.ui, |view, cx| {
        view.labels.push(second);
        cx.notify();
    });
    assert_eq!((form.name(), form.click(Modifiers::default())), (None, 1.));
    form.form.update(&mut form.ui, |view, cx| {
        view.labels.pop();
        cx.notify();
    });
    assert_eq!(form.name().as_deref(), Some("Alerts"));

    // An unmounted label that is still alive has no effect, and mounting it again restores it.
    let labels = form.form.update(&mut form.ui, |view, cx| {
        cx.notify();
        std::mem::take(&mut view.labels)
    });
    assert_eq!(form.name(), None);
    form.form.update(&mut form.ui, |view, cx| {
        view.labels = labels;
        cx.notify();
    });
    assert_eq!(form.name().as_deref(), Some("Alerts"));
    assert_eq!(form.click(Modifiers::default()), 2.);

    // A label in another window belongs to no pair here.
    let moved = form.label.clone();
    form.form.update(&mut form.ui, |view, cx| {
        view.labels.clear();
        cx.notify();
    });
    form.ui.run_until_parked();
    let elsewhere = cx.add_window(|_, _| Form { labels: vec![moved], button: None });
    cx.run_until_parked();
    assert_eq!(form.name(), None);
    drop((elsewhere, form));
    cx.quit();
}

/// A form with the official label before or behind the button.
struct Page {
    label: Option<Entity<Label>>,
    button: Entity<LabelledButton>,
    label_first: bool,
    names: Rc<Cell<Option<accesskit::Node>>>,
}
impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let label = |shown| self.label.clone().filter(|_| shown);
        let (button, names) = (self.button.clone(), self.names.clone());
        // GPUI's debug tree leaves out which nodes name another one.
        let reads = move |_, window: &mut Window, app: &mut App| {
            let mut node = accesskit::Node::new(accesskit::Role::Button);
            button.update(app, |view, cx| {
                view.render(window, cx).into_element().write_a11y_info(&mut node)
            });
            names.set(Some(node));
        };
        div()
            .children(label(self.label_first))
            .child(canvas(reads, |_, _, _, _| {}))
            .child(self.button.clone())
            .children(label(!self.label_first))
    }
}

#[test]
fn a_label_names_its_button_with_what_the_caller_puts_in_it() {
    let mut cx = context();
    let reference = ControlLabelRef::new();
    let nested = Rc::new(Cell::new(false));
    let shown = nested.clone();
    let (label, button) = cx.update(|app| {
        let label = app.new(|cx| {
            Label::new(LabelProps::new(), |_, _| {})
                .with_style_projection(|_, style| row(style))
                .with_content(move |_, _| match shown.get() {
                    false => "Alerts".into_any_element(),
                    true => {
                        let part = |id: &'static str| div().child(Text::new(id.into(), id.into()));
                        div().children(["News", "daily"].map(part)).into_any_element()
                    }
                })
                .with_instance_associations(bind(&reference), cx)
        });
        (label, button(app, &reference))
    });
    let names = Rc::new(Cell::new(None));
    let window = cx.add_window(|_, _| Page {
        label: Some(label.clone()),
        button: button.clone(),
        label_first: false,
        names: names.clone(),
    });
    let page = window.root(&mut cx).unwrap();
    let mut ui = VisualTestContext::from_window(window.into(), &cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    // The own name of the button, and how many texts name it instead.
    let redraw = |ui: &mut VisualTestContext, change: fn(&mut Page)| {
        page.update(ui, |page, cx| {
            change(page);
            cx.notify();
        });
        ui.run_until_parked();
        let node = names.take().unwrap();
        (node.label().unwrap_or_default().to_owned(), node.labelled_by().len())
    };
    // The button is drawn before the label, so it takes the string.
    let named = redraw(&mut ui, |_| {});
    assert_eq!(named, ("Alerts".into(), 0));
    ui.simulate_click(LABEL, Modifiers::default());
    assert_eq!(button.read_with(&ui, |view, _| view.projection().count()), 1.);

    nested.set(true);
    label.update(&mut ui, |_, cx| cx.notify());
    let named = redraw(&mut ui, |page| page.label_first = true);
    assert_eq!(named, (String::new(), 2));
    // The texts leave with the label, and the button names none of them.
    let named = redraw(&mut ui, |page| page.label = None);
    assert_eq!(named, (String::new(), 0));
    drop((ui, page, label, button));
    cx.quit();
}
