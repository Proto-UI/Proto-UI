//! The official Dialog: where it stands, what it keeps from the page, and where its focus goes.
use generated_gpui_consumer::separate_modules::{
    DialogContent, DialogMask, DialogRoot, DialogTrigger,
};
use gpui::{
    AnyView, Bounds, Context, Entity, FocusHandle, Modifiers, Pixels, ScrollDelta, ScrollEvent,
    TestAppContext, VisualTestContext, Window, div, point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc, time::Duration};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

/// The trigger is at 100, 50 in the corner of a page, whose field is at 400, 50. The dialog is
/// written in a small box of that page and has two stops.
struct Dialog {
    trigger: Entity<DialogTrigger::Part>,
    page: FocusHandle,
    stops: [FocusHandle; 2],
    pressed: Rc<Cell<usize>>,
    scrolled: Rc<Cell<usize>>,
}

fn dialog(cx: &mut TestAppContext) -> (Dialog, VisualTestContext) {
    let scope = DialogRoot::ContextScope::new(|_, _| {});
    let mount = |app: &mut gpui::App| DialogRoot::Part::mount(Default::default(), &scope, app);
    let root = cx.update(mount).ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = DialogTrigger::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let mount = |app: &mut gpui::App| DialogTrigger::Part::mount(Default::default(), &scope, app);
    let trigger = cx.update(mount).ok().unwrap();
    let scope = DialogMask::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let mount = |app: &mut gpui::App| DialogMask::Part::mount(Default::default(), &scope, app);
    let mask = cx.update(mount).ok().unwrap();
    let scope = DialogContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let mount = |app: &mut gpui::App| DialogContent::Part::mount(Default::default(), &scope, app);
    let content = cx.update(mount).ok().unwrap();
    let stop = || cx.update(|app| app.focus_handle().tab_stop(true));
    let (page, stops) = (stop(), [stop(), stop()]);
    trigger.update(cx, |trigger, cx| {
        let label =
            |_: &mut Window, _: &mut gpui::App| div().w(px(80.)).h(px(30.)).into_any_element();
        trigger.set_content(label, cx)
    });
    mask.update(cx, |mask, cx| {
        mask.set_style_projection(
            |_, style| {
                style.position = Some(gpui::Position::Absolute);
                style.inset = gpui::EdgesRefinement {
                    top: Some(px(0.).into()),
                    right: Some(px(0.).into()),
                    bottom: Some(px(0.).into()),
                    left: Some(px(0.).into()),
                };
            },
            cx,
        )
    });
    let inner = stops.clone();
    content.update(cx, |content, cx| {
        let panel = move |_: &mut Window, _: &mut gpui::App| {
            let fields = inner
                .iter()
                .map(|stop| div().size(px(20.)).track_focus(stop));
            let panel = div().debug_selector(|| "panel".into());
            panel
                .w(px(200.))
                .h(px(100.))
                .children(fields)
                .into_any_element()
        };
        content.set_content(panel, cx)
    });
    let (pressed, scrolled) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (presses, scrolls) = (pressed.clone(), scrolled.clone());
    let (shown, field) = (trigger.clone(), page.clone());
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let at = |x: f32| div().absolute().left(px(x)).top(px(50.));
            let (presses, scrolls) = (presses.clone(), scrolls.clone());
            let field = at(400.).size(px(20.)).track_focus(&field);
            let field = field
                .on_mouse_down(gpui::MouseButton::Left, move |_, _, _| {
                    presses.set(presses.get() + 1)
                })
                .on_scroll(move |_, _, _| scrolls.set(scrolls.get() + 1));
            let page = div().size_full().child(at(100.).child(shown.clone()));
            let corner = at(500.).size(px(10.)).child(mask.clone());
            page.child(field)
                .child(corner.child(content.clone()))
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(root.into())
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let parts = Dialog {
        trigger,
        page,
        stops,
        pressed,
        scrolled,
    };
    (parts, ui)
}

impl Dialog {
    fn press(&self, ui: &mut VisualTestContext, x: f32) {
        ui.simulate_click(point(px(x), px(60.)), Modifiers::default());
        ui.run_until_parked();
    }
    fn scroll(&self, ui: &mut VisualTestContext, x: f32) {
        ui.simulate_event(ScrollEvent {
            position: point(px(x), px(60.)),
            delta: ScrollDelta::Pixels(point(px(0.), px(-10.))),
            ..Default::default()
        });
        ui.run_until_parked();
    }
    fn key(&self, ui: &mut VisualTestContext, key: &str) {
        ui.simulate_keystrokes(key);
        ui.run_until_parked();
    }
    fn has_focus(&self, ui: &mut VisualTestContext, stop: usize) -> bool {
        ui.update(|window, _| self.stops[stop].is_focused(window))
    }
    fn trigger_has_focus(&self, ui: &VisualTestContext) -> bool {
        self.trigger
            .read_with(ui, |trigger, _| trigger.projection().focused())
    }
}

fn panel(ui: &mut VisualTestContext) -> Option<Bounds<Pixels>> {
    ui.debug_bounds("panel")
}

#[gpui::test]
fn it_stands_in_the_middle_and_keeps_the_pointer_from_the_page(cx: &mut TestAppContext) {
    let (parts, mut ui) = dialog(cx);
    parts.press(&mut ui, 410.);
    parts.scroll(&mut ui, 410.);
    assert_eq!((parts.pressed.get(), parts.scrolled.get()), (1, 1));
    parts.press(&mut ui, 120.);
    let room = ui.update(|window, _| window.viewport_size());
    let middle = panel(&mut ui).unwrap().center();
    assert_eq!(middle, point(room.width / 2., room.height / 2.));
    parts.scroll(&mut ui, 410.);
    // This press closes the dialog and does nothing else.
    parts.press(&mut ui, 410.);
    assert_eq!((parts.pressed.get(), parts.scrolled.get()), (1, 1));
    ui.executor().advance_clock(Duration::from_secs(1));
    ui.run_until_parked();
    assert_eq!(panel(&mut ui), None);
    parts.press(&mut ui, 410.);
    parts.scroll(&mut ui, 410.);
    assert_eq!((parts.pressed.get(), parts.scrolled.get()), (2, 2));
}

#[gpui::test]
fn it_keeps_the_focus_until_it_closes(cx: &mut TestAppContext) {
    let (parts, mut ui) = dialog(cx);
    parts.press(&mut ui, 120.);
    assert!(parts.has_focus(&mut ui, 0));
    parts.key(&mut ui, "tab");
    assert!(parts.has_focus(&mut ui, 1));
    parts.key(&mut ui, "tab");
    assert!(parts.has_focus(&mut ui, 0));
    parts.key(&mut ui, "shift-tab");
    assert!(parts.has_focus(&mut ui, 1));
    ui.update(|window, app| window.focus(&parts.page, app));
    ui.run_until_parked();
    assert!(parts.has_focus(&mut ui, 0));
    parts.key(&mut ui, "escape");
    assert!(parts.trigger_has_focus(&ui));
    // The page has its own keys again.
    ui.update(|window, app| window.focus(&parts.page, app));
    parts.key(&mut ui, "tab");
    assert!(ui.update(|window, _| parts.page.is_focused(window)));
}
