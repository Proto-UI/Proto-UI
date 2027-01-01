//! The official number field: typed in its format, stepped by keys, committed once.
use generated_gpui_consumer::separate_modules::{
    NumberFieldIncrement as increment, NumberFieldInput as input,
    NumberFieldRoot::{self as root, PartSignal},
};
use gpui::{
    AnyView, Context, Modifiers, TestAppContext, VisualTestContext, Window, div, point, prelude::*,
    px,
};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(100.)).h(px(60.)).child(self.0.clone())
    }
}

type Heard = Rc<RefCell<Vec<String>>>;

/// What was said since the last look.
fn said(ui: &mut VisualTestContext, heard: &Heard) -> String {
    ui.run_until_parked();
    heard.borrow_mut().drain(..).collect::<Vec<_>>().join(" ")
}

#[gpui::test]
fn a_number_is_typed_in_its_format_and_committed_once(cx: &mut TestAppContext) {
    let mut props = root::PartProps::new();
    props.defaultValue = Some(Some(1234.));
    props.min = Some(None);
    props.max = Some(Some(5000.));
    let scope = root::ContextScope::new(|_, _| {});
    let root = cx.update(|app| root::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = input::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let editor = cx.update(|app| input::Part::mount(Default::default(), &scope, app));
    let editor = editor.ok().unwrap();
    let scope = increment::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let more = cx.update(|app| increment::Part::mount(Default::default(), &scope, app));
    let more = more.ok().unwrap();
    more.update(cx, |more, cx| {
        more.set_content(|_, _| div().w(px(50.)).h(px(20.)).into_any_element(), cx)
    });
    let (field, button) = (editor.clone(), more.clone());
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            div()
                .child(div().h(px(30.)).child(field.clone()))
                .child(button.clone())
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    let heard = Heard::default();
    let log = heard.clone();
    let _heard = cx.update(|app| {
        app.subscribe(&root, move |_, signal, _| {
            log.borrow_mut().push(match signal {
                PartSignal::valueChange(change) => format!("{:?}", change.value),
                PartSignal::valueCommit(change) => format!("commit {:?}", change.value),
            })
        })
    });
    let view = root.clone().into();
    let window = cx.add_window(|_, _| Page(view));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    assert_eq!(said(&mut ui, &heard), "");
    ui.simulate_click(point(px(1.), px(2.)), Modifiers::default());
    ui.simulate_keystrokes("right right right right backspace");
    assert_eq!(said(&mut ui, &heard), "Some(123.0)");
    ui.simulate_keystrokes("up");
    assert_eq!(said(&mut ui, &heard), "Some(124.0) commit Some(124.0)");
    ui.simulate_keystrokes("end");
    assert_eq!(said(&mut ui, &heard), "Some(5000.0) commit Some(5000.0)");
    // Without a minimum Home belongs to the text.
    ui.simulate_keystrokes("home");
    assert_eq!(said(&mut ui, &heard), "");
    // The text is 5000, so without its first digit it reads as nothing.
    ui.simulate_keystrokes("delete");
    assert_eq!(said(&mut ui, &heard), "Some(0.0)");
    ui.simulate_click(point(px(5.), px(40.)), Modifiers::default());
    assert!(said(&mut ui, &heard).ends_with("Some(1.0) commit Some(1.0)"));
}
