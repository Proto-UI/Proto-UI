//! The official Message Scroller: it stays at the newest message until a person leaves.
use generated_gpui_consumer::separate_modules::{
    MessageScrollerJump as jump, MessageScrollerRoot as root, MessageScrollerViewport as viewport,
};
use gpui::{
    AnyView, Context, Entity, Modifiers, ScrollDelta, ScrollEvent, StyleRefinement, TestAppContext,
    VisualTestContext, Window, div, point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

struct Messages {
    viewport: Entity<viewport::Part>,
    jump: Entity<jump::Part>,
    count: Rc<Cell<usize>>,
}

/// Five messages of 100 in a Viewport of 200, and a Jump below it.
fn messages(cx: &mut TestAppContext) -> (Messages, VisualTestContext) {
    let count = Rc::new(Cell::new(5));
    let rows = count.clone();
    let (root, viewport, jump) = cx.update(|app| {
        let scope = root::ContextScope::new(|_, _| {});
        let mut props = root::PartProps::new();
        props.newContentCount = Some(Some(2.5));
        let root = root::Part::mount(props, &scope, app).ok().unwrap();
        let around = root.read(app).child_scope();
        let scope = viewport::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let viewport = viewport::Part::mount(Default::default(), &scope, app).ok().unwrap();
        let scope = jump::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let jump = jump::Part::mount(Default::default(), &scope, app).ok().unwrap();
        viewport.update(app, |viewport, cx| {
            let size = |_: &_, style: &mut StyleRefinement| {
                style.size.width = Some(px(300.).into());
                style.size.height = Some(px(200.).into());
            };
            viewport.set_style_projection(size, cx);
            let column = move |_: &mut Window, _: &mut gpui::App| {
                let row = || div().flex_none().w(px(300.)).h(px(100.));
                let column = div().flex().flex_col().flex_none();
                column.children((0..rows.get()).map(|_| row())).into_any_element()
            };
            viewport.set_content(column, cx)
        });
        jump.update(app, |jump, cx| {
            jump.set_content(|_, _| div().w(px(300.)).h(px(40.)).into_any_element(), cx)
        });
        let parts = (viewport.clone(), jump.clone());
        root.update(app, |root, cx| {
            let column = move |_: &mut Window, _: &mut gpui::App| {
                let column = div().flex().flex_col().child(parts.0.clone());
                column.child(parts.1.clone()).into_any_element()
            };
            root.set_content(column, cx)
        });
        (root, viewport, jump)
    });
    let window = cx.add_window(|_, _| Page(root.into()));
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (Messages { viewport, jump, count }, ui)
}

impl Messages {
    /// Where it is, whether that is its end, whether it follows it, and what Jump has heard.
    fn facts(&self, ui: &VisualTestContext) -> (f32, bool, bool, bool) {
        let heard = self.jump.read_with(ui, |jump, _| jump.projection().atEnd());
        self.viewport.read_with(ui, |part, _| {
            let facts = part.projection();
            let top = -part.scroll_handle().offset().y.as_f32();
            (top, facts.atEnd(), facts.following(), heard)
        })
    }
    fn add(&self, ui: &mut VisualTestContext) {
        self.count.set(self.count.get() + 1);
        self.viewport.update(ui, |_, cx| cx.notify());
        ui.run_until_parked();
    }
}

#[gpui::test]
fn it_stays_at_the_newest_message_and_comes_back_with_jump(cx: &mut TestAppContext) {
    let (messages, mut ui) = messages(cx);
    let ui = &mut ui;
    assert_eq!(messages.facts(ui), (300., true, true, true));
    let news = messages.jump.read_with(ui, |jump, _| jump.projection().newContentCount());
    assert_eq!(news, 2.);
    messages.add(ui);
    assert_eq!(messages.facts(ui), (400., true, true, true));

    ui.simulate_event(ScrollEvent {
        position: point(px(150.), px(100.)),
        delta: ScrollDelta::Pixels(point(px(0.), px(250.))),
        ..Default::default()
    });
    ui.run_until_parked();
    assert_eq!(messages.facts(ui), (150., false, false, false));
    messages.add(ui);
    assert_eq!(messages.facts(ui), (150., false, false, false));

    ui.simulate_click(point(px(150.), px(220.)), Modifiers::default());
    ui.run_until_parked();
    assert_eq!(messages.facts(ui), (500., true, true, true));
    messages.viewport.update(ui, |part, cx| part.actions(cx).pauseFollowing());
    messages.add(ui);
    assert_eq!(messages.facts(ui), (500., false, false, false));
    messages.viewport.update(ui, |part, cx| part.actions(cx).jumpToEnd());
    ui.run_until_parked();
    assert_eq!(messages.facts(ui), (600., true, true, true));
}
