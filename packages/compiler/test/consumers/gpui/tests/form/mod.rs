//! The official form: its fields say their values, and it submits, refuses and resets for them.
use generated_gpui_consumer::separate_modules::{
    FieldControl as control, FormField as field,
    FormRoot::{self as root, PartSignal},
};
use gpui::{
    AnyView, Context, Modifiers, TestAppContext, VisualTestContext, Window, div, point, prelude::*,
    px,
};
use proto_ui_gpui_support::{Plain, PlainRecord};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(100.)).h(px(60.)).child(self.0.clone())
    }
}

fn texts(values: &PlainRecord) -> String {
    let text = |(name, value): (&String, &Plain)| match value {
        Plain::Text(text) => format!("{name}={text}"),
        _ => format!("{name}?"),
    };
    values.iter().map(text).collect::<Vec<_>>().join(",")
}

#[gpui::test]
fn a_form_speaks_for_its_fields(cx: &mut TestAppContext) {
    let scope = root::ContextScope::new(|_, _| {});
    let root = cx.update(|app| root::Part::mount(Default::default(), &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let fields: Vec<_> = [
        ("name", true, ""),
        ("nick", false, "x"),
        ("", false, "nameless"),
    ]
    .into_iter()
    .map(|(name, required, text)| {
        let mut props = field::PartProps::new();
        props.name = Some(Some(name.into()));
        props.required = Some(Some(required));
        let scope = field::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let field = cx.update(|app| field::Part::mount(props, &scope, app));
        let field = field.ok().unwrap();
        let around = field.read_with(cx, |field, _| field.child_scope());
        let mut props = control::PartProps::new();
        props.defaultValue = Some(Some(text.into()));
        let scope = control::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let control = cx.update(|app| control::Part::mount(props, &scope, app));
        let control = control.ok().unwrap();
        field.update(cx, |field, cx| {
            let draw = move |_: &mut Window, _: &mut gpui::App| {
                div().h(px(20.)).child(control.clone()).into_any_element()
            };
            field.set_content(draw, cx)
        });
        field
    })
    .collect();
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            div().children(fields.clone()).into_any_element()
        };
        root.set_content(draw, cx)
    });
    let heard = Rc::new(RefCell::new(Vec::new()));
    let log = heard.clone();
    let _heard = cx.update(|app| {
        app.subscribe(&root, move |_, signal, _| {
            log.borrow_mut().push(match signal {
                PartSignal::submit(event) => format!("submit {}", texts(&event.values)),
                PartSignal::invalid(event) => format!("invalid {}", event.names.join(",")),
                PartSignal::reset(_) => "reset".into(),
            })
        })
    });
    let said = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        heard.borrow_mut().drain(..).collect::<Vec<_>>().join(" ")
    };
    let values = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        let values = ui.update(|_, app| root.update(app, |root, cx| root.actions(cx).getValues()));
        match values {
            proto_ui_gpui_support::ValueOutcome::Committed(values) => texts(&values),
            _ => "nothing".into(),
        }
    };
    let view = root.clone().into();
    let window = cx.add_window(|_, _| Page(view));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    assert_eq!(said(&mut ui), "");
    assert_eq!(values(&mut ui), "name=,nick=x");
    // Enter in one field submits them all. The first that has no valid value takes the focus.
    ui.simulate_click(point(px(1.), px(22.)), Modifiers::default());
    ui.simulate_keystrokes("enter");
    assert_eq!(said(&mut ui), "invalid name");
    ui.simulate_input("a");
    assert_eq!(said(&mut ui), "");
    ui.simulate_keystrokes("enter");
    assert_eq!(said(&mut ui), "submit name=a,nick=x");
    ui.update(|_, app| root.update(app, |root, cx| _ = root.actions(cx).requestReset()));
    assert_eq!(said(&mut ui), "reset");
    assert_eq!(values(&mut ui), "name=,nick=x");
}
