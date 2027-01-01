//! The official one-time code: one editor is typed into, and the slots draw what the root keeps.
use generated_gpui_consumer::separate_modules::{
    InputOtpInput as input,
    InputOtpRoot::{self as root, PartSignal},
    InputOtpSlot as slot,
};
use gpui::{
    AnyView, Context, Entity, Modifiers, TestAppContext, VisualTestContext, Window, div, point,
    prelude::*, px,
};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(100.)).h(px(40.)).child(self.0.clone())
    }
}

/// What each slot draws, with a star where the caret or the selection stands.
fn drawn(ui: &mut VisualTestContext, slots: &[Entity<slot::Part>]) -> String {
    ui.run_until_parked();
    let draw = |slot: &Entity<slot::Part>| {
        slot.read_with(ui, |slot, _| {
            let slot = slot.projection();
            let character = if slot.filled() { slot.character() } else { "_" };
            format!("{character}{}", if slot.active() { "*" } else { "" })
        })
    };
    slots.iter().map(draw).collect()
}

#[gpui::test]
fn a_code_is_typed_into_one_field_and_drawn_by_its_slots(cx: &mut TestAppContext) {
    let mut props = root::PartProps::new();
    props.length = Some(Some(3.));
    let scope = root::ContextScope::new(|_, _| {});
    let root = cx.update(|app| root::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = input::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let editor = cx.update(|app| input::Part::mount(Default::default(), &scope, app));
    let editor = editor.ok().unwrap();
    let scope = slot::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let slots: Vec<_> = (0..3)
        .map(|index| {
            let mut props = slot::PartProps::new();
            props.index = Some(Some(f64::from(index)));
            let slot = cx.update(|app| slot::Part::mount(props, &scope, app));
            slot.ok().unwrap()
        })
        .collect();
    let (field, boxes) = (editor.clone(), slots.clone());
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            div()
                .child(field.clone())
                .child(div().flex().children(boxes.clone()))
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    let heard = Rc::new(RefCell::new(Vec::new()));
    let log = heard.clone();
    let _heard = cx.update(|app| {
        app.subscribe(&root, move |_, signal, _| {
            log.borrow_mut().push(match signal {
                PartSignal::valueChange(change) => change.value.clone(),
                PartSignal::completed(change) => format!("complete {}", change.value),
            })
        })
    });
    let view = root.clone().into();
    let window = cx.add_window(|_, _| Page(view));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    assert_eq!(drawn(&mut ui, &slots), "___");
    ui.simulate_click(point(px(1.), px(2.)), Modifiers::default());
    assert_eq!(drawn(&mut ui, &slots), "_*__");
    ui.simulate_input("1a");
    assert_eq!(drawn(&mut ui, &slots), "1_*_");
    ui.simulate_input("23");
    assert_eq!(drawn(&mut ui, &slots), "123*");
    ui.simulate_keystrokes("home shift-right shift-right");
    assert_eq!(drawn(&mut ui, &slots), "1*2*3");
    assert_eq!(&*heard.borrow(), &["1", "12", "123", "complete 123"]);
    let reset = ui.update(|_, app| root.update(app, |root, cx| root.actions(cx).resetValue()));
    assert!(matches!(
        reset,
        proto_ui_gpui_support::ValueOutcome::Committed(true)
    ));
    assert_eq!(drawn(&mut ui, &slots).replace('*', ""), "___");
}
