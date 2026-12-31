//! `def.view.boundary({ onFocusOutside })`: a root that is no layer hears where the focus goes.
use generated_gpui_consumer::separate_modules::Watcher::{ContextScope, Watcher, WatcherProps};
use gpui::{
    AnyView, Context, FocusHandle, TestAppContext, VisualTestContext, Window, div, prelude::*,
};

struct Page {
    watcher: AnyView,
    outside: [FocusHandle; 2],
}

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let outside = self.outside.each_ref().map(|at| div().track_focus(at));
        div().child(self.watcher.clone()).children(outside)
    }
}

#[gpui::test]
fn the_root_hears_of_each_focus_that_goes_elsewhere(cx: &mut TestAppContext) {
    let scope = ContextScope::default();
    let watcher = cx
        .update(|app| Watcher::mount(WatcherProps::new(), &scope, app))
        .ok()
        .unwrap();
    let [inside, near, far] = cx.update(|app| [(); 3].map(|_| app.focus_handle()));
    let shown = inside.clone();
    watcher.update(cx, |watcher, cx| {
        watcher.set_content(move |_, _| div().track_focus(&shown).into_any_element(), cx)
    });
    let outside = [near.clone(), far.clone()];
    let view = watcher.clone().into();
    let window = cx.add_window(|_, _| Page {
        watcher: view,
        outside,
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    for (to, left) in [
        (Some(&inside), 0.),
        (Some(&near), 1.),
        (Some(&far), 2.),
        (Some(&inside), 2.),
        // Nothing takes the focus, so it went nowhere.
        (None, 2.),
        (Some(&far), 3.),
    ] {
        ui.update(|window, app| match to {
            Some(to) => window.focus(to, app),
            None => window.blur(app),
        });
        ui.run_until_parked();
        assert_eq!(
            watcher.read_with(&ui, |watcher, _| watcher.projection().left()),
            left
        );
    }
}
