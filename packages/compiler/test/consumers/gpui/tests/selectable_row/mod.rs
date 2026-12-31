//! A double click presses twice and activates once.
use generated_gpui_consumer::separate_modules::SelectableRow::{
    ContextScope, Part, PartProps, PartSignal,
};
use gpui::{
    AnyView, Context, Modifiers, MouseButton, MouseDownEvent, MouseUpEvent, TestAppContext,
    VisualTestContext, Window, div, point, prelude::*, px,
};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size(px(100.)).child(self.0.clone())
    }
}

#[gpui::test]
fn a_double_click_activates_once(cx: &mut TestAppContext) {
    let mut props = PartProps::new();
    props.itemKey = Some(Some("a".into()));
    props.activatable = Some(Some(true));
    let scope = ContextScope::new(|_, _| {});
    let row = cx
        .update(|app| Part::mount(props, &scope, app))
        .ok()
        .unwrap();
    row.update(cx, |row, cx| {
        row.set_style_projection(
            |_, style| {
                style.size.width = Some(px(80.).into());
                style.size.height = Some(px(40.).into());
            },
            cx,
        );
    });
    let heard = Rc::new(RefCell::new(Vec::new()));
    let log = heard.clone();
    let _heard = cx.update(|app| {
        app.subscribe(&row, move |_, signal, _| {
            log.borrow_mut().push(match signal {
                PartSignal::activate(facts) => format!("activate {}", facts.value),
                PartSignal::selectionChange(facts) => format!("select {}", facts.value),
            })
        })
    });
    let window = cx.add_window(|_, _| Page(row.into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let mut click = |click_count| {
        let (position, modifiers) = (point(px(20.), px(20.)), Modifiers::default());
        let button = MouseButton::Left;
        ui.simulate_event(MouseDownEvent {
            position,
            modifiers,
            button,
            click_count,
            first_mouse: false,
        });
        ui.simulate_event(MouseUpEvent {
            position,
            modifiers,
            button,
            click_count,
        });
    };
    click(1);
    assert_eq!(*heard.borrow(), ["select a"]);
    click(2);
    assert_eq!(*heard.borrow(), ["select a", "select a", "activate a"]);
}
