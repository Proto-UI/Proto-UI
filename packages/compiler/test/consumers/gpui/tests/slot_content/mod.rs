//! Caller content in a component's slot: element state across updates, absence and release.

use generated_gpui_consumer::{
    context_provider::{ContextProvider, ContextProviderProps, ContextScope},
    slot_wrapper::{Wrapper, WrapperProps},
};
use gpui::{div, prelude::*, px, AnyElement, App, Modifiers, TestAppContext, VisualTestContext, Window};
use std::{cell::Cell, rc::Rc};

#[gpui::test]
fn content_keeps_its_element_state_through_an_input_change_and_a_style_rule(cx: &mut TestAppContext) {
    let (seen, styled) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (shown, resolved) = (seen.clone(), styled.clone());
    // The count lives in the caller's element, which the component knows nothing about.
    let content = move |window: &mut Window, app: &mut App| -> AnyElement {
        let clicks = window.use_keyed_state("clicks", app, |_, _| 0usize);
        shown.set(*clicks.read(app));
        div()
            .id("counter")
            .debug_selector(|| "content".into())
            .size(px(40.))
            .on_click(move |_, _, app| clicks.update(app, |count, cx| { *count += 1; cx.notify(); }))
            .into_any_element()
    };
    let window = cx.add_window(move |_, _| {
        Wrapper::new(WrapperProps::default(), move |_, _| resolved.set(resolved.get() + 1)).with_content(content)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let click = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        let inside = ui.debug_bounds("content").expect("the slot draws the caller's element").center();
        ui.simulate_click(inside, Modifiers::default());
        ui.run_until_parked();
    };
    click(&mut ui);
    assert_eq!((seen.get(), styled.get()), (1, 0));
    window.update(&mut ui, |view, _, cx| view.set_props(WrapperProps { label: "renamed".into() }, cx)).unwrap();
    window.update(&mut ui, |view, _, cx| view.actions(cx).toggle()).unwrap();
    click(&mut ui);
    assert_eq!(seen.get(), 2, "an update must not restart the caller's state");
    assert!(styled.get() > 0, "the style rule must have painted");

    let empty = cx.add_window(|_, _| Wrapper::new(WrapperProps::default(), |_, _| {}));
    let mut ui = VisualTestContext::from_window(empty.into(), cx);
    ui.run_until_parked();
    assert!(ui.debug_bounds("content").is_none());
}

#[gpui::test]
fn a_root_slot_draws_the_current_content_and_releases_what_it_replaced(cx: &mut TestAppContext) {
    let paint = |paints: &Rc<Cell<usize>>| {
        let paints = paints.clone();
        move |_: &mut Window, _: &mut App| {
            paints.set(paints.get() + 1);
            div().into_any_element()
        }
    };
    let (first, second) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let props = ContextProviderProps::new("level".into());
    let provider = cx.update(|app| ContextProvider::mount(props, &ContextScope::default(), app)).unwrap();
    provider.update(cx, |view, cx| view.set_content(paint(&first), cx));
    let shown = provider.clone();
    let window = cx.add_window(move |_, _| Surface(shown));
    cx.run_until_parked();
    assert!(first.get() > 0);
    assert_eq!(Rc::strong_count(&first), 2);

    provider.update(cx, |view, cx| view.set_content(paint(&second), cx));
    cx.run_until_parked();
    assert!(second.get() > 0);
    assert_eq!((Rc::strong_count(&first), Rc::strong_count(&second)), (1, 2));

    window.update(cx, |_, window, _| window.remove_window()).unwrap();
    drop(provider);
    // GPUI releases a dropped entity at the end of the next update.
    cx.update(|_| {});
    cx.run_until_parked();
    assert_eq!(Rc::strong_count(&second), 1, "releasing the view releases its content");
}

struct Surface(gpui::Entity<ContextProvider>);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}
