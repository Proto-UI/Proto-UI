//! Native-lowered buttons. A press commit runs the generated entry, including one whose
//! action returns a value; the text names the button and its disabled value ends commits.
//! The expected labels are the ones the browser proof observes for the same source.

use super::support::ObservedText;
use generated_gpui_consumer::native_local::{NativeLocal, NativeLocalProps};
use gpui::{
    accesskit, point, prelude::*, px, Element, Modifiers, TestAppContext, TestDispatcher,
    VisualTestContext,
};
use std::{cell::Cell, rc::Rc, sync::Arc};

#[test]
fn press_commits_run_the_value_entry_until_the_button_disables_itself() {
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text);
    let window = cx.add_window(|_, _| {
        NativeLocal::new(NativeLocalProps::new()).with_style_projection(|_, style| {
            style.size.width = Some(px(160.).into());
            style.size.height = Some(px(40.).into());
        })
    });
    // Every commit that changes the count repaints; a refused click must not.
    let owner = window.root(&mut cx).unwrap();
    let repaints = Rc::new(Cell::new(0));
    let seen = repaints.clone();
    let _watch = cx.update(|app| app.observe(&owner, move |_, _| seen.set(seen.get() + 1)));
    let mut ui = VisualTestContext::from_window(window.into(), &cx);
    let center = point(px(80.), px(20.));
    let check = |ui: &mut VisualTestContext, label: &str, disabled: bool| {
        ui.run_until_parked();
        window.update(&mut ui.cx, |view, window, cx| {
            let element = view.render(window, cx).into_element();
            let mut node = accesskit::Node::new(element.a11y_role().unwrap());
            element.write_a11y_info(&mut node);
            assert_eq!(node.role(), accesskit::Role::Button);
            assert_eq!(node.label(), Some(label));
            assert_eq!(node.is_disabled(), disabled);
        }).unwrap();
    };
    check(&mut ui, "zero:+0:copied:idle", false);
    for (clicks, label, disabled) in [
        (1, "one:-0:copied:active", false),
        (2, "two:NaN:copied:active", false),
        (3, "three:NaN:copied:active", false),
        (4, "four:+0:copied:idle", true),
        // Disabled: a further click neither commits nor repaints.
        (4, "four:+0:copied:idle", true),
    ] {
        ui.simulate_mouse_move(center, None, Modifiers::default());
        ui.simulate_click(center, Modifiers::default());
        check(&mut ui, label, disabled);
        assert_eq!(repaints.get(), clicks, "commits that repainted");
    }
    drop((_watch, owner, ui));
    cx.quit();
}
