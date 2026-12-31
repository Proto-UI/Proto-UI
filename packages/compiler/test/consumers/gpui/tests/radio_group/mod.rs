//! The root and the items of the official Radio Group: an item asks the root to take its value, and a
//! caller hands a focus request to an item.
use generated_gpui_consumer::separate_modules::{
    RadioItem::{self as item, PartSignal},
    RadioRoot as root,
};
use gpui::{
    AnyView, Context, Modifiers, TestAppContext, VisualTestContext, Window, div, point, prelude::*,
    px,
};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size(px(100.)).child(self.0.clone())
    }
}

#[gpui::test]
fn a_pressed_item_asks_the_root_and_takes_its_answer(cx: &mut TestAppContext) {
    for read_only in [false, true] {
        let mut props = root::PartProps::new();
        props.readOnly = Some(Some(read_only));
        let scope = root::ContextScope::new(|_, _| {});
        let root = cx
            .update(|app| root::Part::mount(props, &scope, app))
            .ok()
            .unwrap();
        let around = root.read_with(cx, |root, _| root.child_scope());
        let scope = item::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let items = ["a", "b"].map(|value| {
            let mut props = item::PartProps::new();
            props.value = Some(Some(value.into()));
            let item = cx
                .update(|app| item::Part::mount(props, &scope, app))
                .ok()
                .unwrap();
            item.update(cx, |item, cx| {
                item.set_content(|_, _| div().size(px(40.)).into_any_element(), cx)
            });
            item
        });
        let shown = items.clone();
        root.update(cx, |root, cx| {
            let draw = move |_: &mut Window, _: &mut gpui::App| {
                div().children(shown.clone()).into_any_element()
            };
            root.set_content(draw, cx)
        });
        let heard = Rc::new(RefCell::new(Vec::new()));
        let log = heard.clone();
        let _heard = cx.update(|app| {
            app.subscribe(&items[1], move |_, signal, _| {
                let PartSignal::select(facts) = signal;
                log.borrow_mut().push(facts.value.clone());
            })
        });
        let view = root.clone().into();
        let window = cx.add_window(|_, _| Page(view));
        let mut ui = VisualTestContext::from_window(window.into(), cx);
        ui.update(|window, _| window.activate_window());
        ui.run_until_parked();
        ui.simulate_click(point(px(20.), px(60.)), Modifiers::default());
        ui.run_until_parked();
        let value = root.read_with(&ui, |root, _| root.projection().value().to_owned());
        let checked = |ui: &VisualTestContext, i: usize| {
            items[i].read_with(ui, |i, _| i.projection().checked())
        };
        assert_eq!(value, if read_only { "" } else { "b" });
        assert_eq!([checked(&ui, 0), checked(&ui, 1)], [false, !read_only]);
        assert_eq!(*heard.borrow(), if read_only { vec![] } else { vec!["b"] });

        let request = item::PartData8 {
            preventScroll: Some(true),
            reason: None,
        };
        for options in [Some(request), None] {
            for (i, options) in [(1, None), (0, options)] {
                ui.update(|_, app| {
                    items[i].update(app, |item, cx| item.actions(cx).focusSelf(options))
                });
                ui.run_until_parked();
                assert!(items[i].read_with(&ui, |item, _| item.projection().focused()));
            }
        }
        assert_eq!(
            root.read_with(&ui, |root, _| root.projection().value().to_owned()),
            value
        );
    }
}
