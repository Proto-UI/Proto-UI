//! The official Popover: where its focus goes, and what closes it.
use generated_gpui_consumer::separate_modules::{
    AlertDialogCancel, PopoverContent, PopoverRoot, PopoverTrigger,
};
use gpui::{
    AnyView, Context, Entity, FocusHandle, Modifiers, TestAppContext, VisualTestContext, Window,
    div, point, prelude::*, px,
};
use std::{cell::RefCell, rc::Rc, time::Duration};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

/// The trigger is at 100, 50. A stop is on the page at 400, 50, and one is in the content.
struct Popover {
    trigger: Entity<PopoverTrigger::Part>,
    content: Entity<PopoverContent::Part>,
    page: FocusHandle,
    inner: FocusHandle,
    /// Every request of a new state: whether open, and its reason.
    asked: Rc<RefCell<Vec<String>>>,
}

fn popover(cx: &mut TestAppContext, stop: bool) -> (Popover, VisualTestContext) {
    let scope = PopoverRoot::ContextScope::new(|_, _| {});
    let mount = |app: &mut gpui::App| PopoverRoot::Part::mount(Default::default(), &scope, app);
    let root = cx.update(mount).ok().unwrap();
    let asked = Rc::new(RefCell::new(vec![]));
    let heard = asked.clone();
    cx.update(|app| {
        app.subscribe(&root, move |_, signal, _| {
            let PopoverRoot::PartSignal::openChange(change) = signal;
            let how = format!("{} {}", change.open, change.reason);
            heard.borrow_mut().push(how);
        })
        .detach()
    });
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = PopoverTrigger::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let mount = |app: &mut gpui::App| PopoverTrigger::Part::mount(Default::default(), &scope, app);
    let trigger = cx.update(mount).ok().unwrap();
    let scope = PopoverContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let mount = |app: &mut gpui::App| PopoverContent::Part::mount(Default::default(), &scope, app);
    let content = cx.update(mount).ok().unwrap();
    let [page, inner] = [0, 1].map(|_| cx.update(|app| app.focus_handle().tab_stop(true)));
    trigger.update(cx, |trigger, cx| {
        let label =
            |_: &mut Window, _: &mut gpui::App| div().w(px(80.)).h(px(30.)).into_any_element();
        trigger.set_content(label, cx)
    });
    let focusable = inner.clone();
    content.update(cx, |content, cx| {
        let panel = move |_: &mut Window, _: &mut gpui::App| {
            let field = stop.then(|| div().size(px(20.)).track_focus(&focusable));
            let panel = div().debug_selector(|| "panel".into()).size(px(60.));
            panel.children(field).into_any_element()
        };
        content.set_content(panel, cx)
    });
    let (shown, panel, focusable) = (trigger.clone(), content.clone(), page.clone());
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let at = |x: f32| div().absolute().left(px(x)).top(px(50.));
            let field = at(400.).size(px(20.)).track_focus(&focusable);
            let page = div().size_full().child(at(100.).child(shown.clone()));
            page.child(field).child(panel.clone()).into_any_element()
        };
        root.set_content(draw, cx)
    });
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(root.into())
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let parts = Popover {
        trigger,
        content,
        page,
        inner,
        asked,
    };
    (parts, ui)
}

impl Popover {
    fn press(&self, ui: &mut VisualTestContext, x: f32) {
        ui.simulate_click(point(px(x), px(60.)), Modifiers::default());
        ui.run_until_parked();
    }
    fn focus(&self, ui: &mut VisualTestContext, handle: &FocusHandle) {
        ui.update(|window, app| window.focus(handle, app));
        ui.run_until_parked();
    }
    fn asked(&self) -> Vec<String> {
        self.asked.borrow_mut().split_off(0)
    }
    fn trigger_has_focus(&self, ui: &VisualTestContext) -> bool {
        self.trigger
            .read_with(ui, |trigger, _| trigger.projection().focused())
    }
}

#[gpui::test]
fn the_focus_goes_in_and_comes_back(cx: &mut TestAppContext) {
    let (parts, mut ui) = popover(cx, true);
    parts.press(&mut ui, 120.);
    assert_eq!(parts.asked(), ["true trigger.press"]);
    assert!(ui.update(|window, _| parts.inner.is_focused(window)));
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    assert_eq!(parts.asked(), ["false escape"]);
    assert!(parts.trigger_has_focus(&ui));
    ui.executor().advance_clock(Duration::from_secs(1));
    ui.run_until_parked();
    assert_eq!(ui.debug_bounds("panel"), None);
}

#[gpui::test]
fn the_focus_goes_to_the_part_that_asks_for_it(cx: &mut TestAppContext) {
    let (parts, mut ui) = popover(cx, true);
    let scope = AlertDialogCancel::ContextScope::new(|_, _| {});
    let mount =
        |app: &mut gpui::App| AlertDialogCancel::Part::mount(Default::default(), &scope, app);
    let cancel = ui.update(|_, app| mount(app)).ok().unwrap();
    let (first, asks) = (parts.inner.clone(), cancel.clone());
    parts.content.update(&mut ui, |content, cx| {
        let panel = move |_: &mut Window, _: &mut gpui::App| {
            let field = div().size(px(20.)).track_focus(&first);
            div().child(field).child(asks.clone()).into_any_element()
        };
        content.set_content(panel, cx)
    });
    parts.press(&mut ui, 120.);
    let has_focus =
        |ui: &VisualTestContext| cancel.read_with(ui, |part, _| part.projection().focused());
    assert!(has_focus(&ui));
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    assert!(parts.trigger_has_focus(&ui) && !has_focus(&ui));
}

#[gpui::test]
fn a_focus_elsewhere_closes_and_stays_there(cx: &mut TestAppContext) {
    let (parts, mut ui) = popover(cx, true);
    parts.press(&mut ui, 120.);
    parts.asked();
    // The trigger belongs to the layer.
    parts.trigger.update_in(&mut ui, |trigger, window, cx| {
        trigger.actions(cx).focusSelf(window)
    });
    ui.run_until_parked();
    assert!(parts.trigger_has_focus(&ui));
    assert!(parts.asked().is_empty());
    parts.focus(&mut ui, &parts.page);
    assert_eq!(parts.asked(), ["false focus.outside"]);
    assert!(ui.update(|window, _| parts.page.is_focused(window)));
}

#[gpui::test]
fn a_press_closes_once(cx: &mut TestAppContext) {
    // Without a stop in it the content takes the focus itself.
    let (parts, mut ui) = popover(cx, false);
    parts.press(&mut ui, 120.);
    parts.asked();
    assert!(!parts.trigger_has_focus(&ui));
    parts.press(&mut ui, 120.);
    assert_eq!(parts.asked(), ["false trigger.press"]);
    parts.press(&mut ui, 120.);
    parts.asked();
    // This press also moves the focus outside.
    parts.press(&mut ui, 410.);
    assert_eq!(parts.asked(), ["false outside.press"]);
}
