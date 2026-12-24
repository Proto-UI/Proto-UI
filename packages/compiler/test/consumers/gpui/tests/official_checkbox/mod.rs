//! Official Base Checkbox: Enter never toggles it, while Space and pointer clicks do.

use generated_gpui_consumer::official::checkbox::{Checkbox, CheckboxProps, ContextScope};
use gpui::{
    div, point, prelude::*, px, Entity, KeyDownEvent, KeyUpEvent, Keystroke, Modifiers,
    PlatformInput, TestAppContext, VisualTestContext, Window,
};

struct Surface(Entity<Checkbox>);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

#[gpui::test]
fn base_checkbox_ignores_enter_and_commits_space_and_modified_clicks(cx: &mut TestAppContext) {
    let checkbox = cx
        .update(|app| Checkbox::mount(CheckboxProps::new(), &ContextScope::default(), app))
        .unwrap();
    checkbox.update(cx, |view, cx| {
        view.set_style_projection(
            |_, style| {
                style.size.width = Some(px(40.).into());
                style.size.height = Some(px(40.).into());
            },
            cx,
        )
    });
    let window = cx.add_window(|_, _| Surface(checkbox.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let target = checkbox.clone();
    ui.update(|window, app| target.update(app, |view, cx| view.actions(cx).focusSelf(window)));
    ui.run_until_parked();

    let key = |ui: &mut VisualTestContext, name: &'static str| {
        let keystroke = Keystroke::parse(name).unwrap();
        let down = PlatformInput::KeyDown(KeyDownEvent {
            keystroke: keystroke.clone(),
            is_held: false,
            prefer_character_input: false,
        });
        ui.update(|window, app| window.dispatch_event(down, app));
        let up = PlatformInput::KeyUp(KeyUpEvent { keystroke });
        ui.update(|window, app| window.dispatch_event(up, app));
        ui.run_until_parked();
    };
    let checked =
        |ui: &VisualTestContext| checkbox.read_with(ui, |view, _| view.projection().checked());

    assert!(!checked(&ui));
    key(&mut ui, "enter");
    assert!(!checked(&ui), "Enter does not toggle a Base Checkbox");
    key(&mut ui, "space");
    assert!(
        checked(&ui),
        "Space commits a keyboard click on the focused checkbox"
    );
    key(&mut ui, "enter");
    assert!(
        checked(&ui),
        "a second Enter still does not toggle the checkbox"
    );

    let inside = point(px(20.), px(20.));
    ui.simulate_click(
        inside,
        Modifiers {
            control: true,
            ..Modifiers::default()
        },
    );
    ui.run_until_parked();
    assert!(
        !checked(&ui),
        "a Ctrl-click is a pointer press and toggles the checkbox"
    );

    ui.simulate_click(inside, Modifiers::default());
    ui.run_until_parked();
    assert!(checked(&ui), "a plain pointer click toggles it back");
}
