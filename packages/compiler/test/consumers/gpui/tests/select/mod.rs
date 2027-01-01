//! The root and the items of the official Select: an item asks the root to take its value, and says
//! that it was chosen when the root did. The content opens beside its trigger.
use generated_gpui_consumer::separate_modules::{
    SelectContent as content,
    SelectItem::{self as item, PartSignal},
    SelectItemText as item_text, SelectRoot as root, SelectSurface as surface,
    SelectTrigger as trigger, SelectValue as value, SelectViewport as viewport,
};
use gpui::{
    AnyView, Context, Entity, KeyUpEvent, Keystroke, Modifiers, TestAppContext, VisualTestContext,
    Window, div, point, prelude::*, px,
};
use proto_ui_gpui_support::ActionOutcome;
use std::{cell::RefCell, rc::Rc, time::Duration};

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
        props.defaultOpen = Some(Some(true));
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
                log.borrow_mut()
                    .push(format!("{} {}", facts.value, facts.reason));
            })
        });
        let view = root.clone().into();
        let window = cx.add_window(|_, _| Page(view));
        let mut ui = VisualTestContext::from_window(window.into(), cx);
        ui.update(|window, _| window.activate_window());
        ui.run_until_parked();
        ui.simulate_click(point(px(20.), px(60.)), Modifiers::default());
        ui.run_until_parked();
        let (value, open) = root.read_with(&ui, |root, _| {
            let shown = root.projection();
            (shown.value().to_owned(), shown.open())
        });
        if read_only {
            assert_eq!((value.as_str(), open), ("", true));
            assert!(heard.borrow().is_empty());
        } else {
            assert_eq!((value.as_str(), open), ("b", false));
            assert_eq!(*heard.borrow(), ["b pointer"]);
        }
    }
}

/// Mounts one part below `$around` with what it draws.
macro_rules! part {
    ($cx:expr, $around:expr, $module:ident, $props:expr, $content:expr) => {{
        let scope = $module::ContextScope::new(|_, _| {}).with_shared($around.shared());
        let part = $cx.update(|app| $module::Part::mount($props, &scope, app));
        let part = part.ok().unwrap();
        part.update($cx, |part, cx| part.set_content($content, cx));
        part
    }};
}

struct Select {
    root: Entity<root::Part>,
    content: Entity<content::Part>,
    items: [Entity<item::Part>; 2],
}

/// A whole Select. Its trigger is at 100, 50 and measures 80 by 30.
fn select(position: &str, time: f64, cx: &mut TestAppContext) -> (Select, VisualTestContext) {
    let scope = root::ContextScope::new(|_, _| {});
    let mut props = root::PartProps::new();
    props.defaultValue = Some(Some("b".into()));
    let root = cx.update(|app| root::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let within = value::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let value = cx.update(|app| value::Part::mount(Default::default(), &within, app));
    let value = value.ok().unwrap();
    let trigger = part!(cx, around, trigger, Default::default(), move |_, _| {
        let trigger = div().w(px(80.)).h(px(30.)).child(value.clone());
        trigger.into_any_element()
    });
    let mut props = content::PartProps::new();
    props.position = Some(Some(position.into()));
    props.enterDuration = Some(Some(time));
    props.leaveDuration = Some(Some(time));
    let within = content::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let content = cx.update(|app| content::Part::mount(props, &within, app));
    let content = content.ok().unwrap();
    let around = content.read_with(cx, |content, _| content.child_scope());
    let items = ["a", "b"].map(|name| {
        let text = part!(cx, around, item_text, Default::default(), move |_, _| {
            div().size(px(10.)).into_any_element()
        });
        let mut props = item::PartProps::new();
        props.value = Some(Some(name.into()));
        part!(cx, around, item, props, move |_, _| {
            let row = div().debug_selector(move || name.into());
            row.w(px(80.))
                .h(px(20.))
                .child(text.clone())
                .into_any_element()
        })
    });
    let rows = items.clone();
    let viewport = part!(cx, around, viewport, Default::default(), move |_, _| {
        div().children(rows.clone()).into_any_element()
    });
    let surface = part!(cx, around, surface, Default::default(), move |_, _| {
        viewport.clone().into_any_element()
    });
    content.update(cx, |content, cx| {
        content.set_content(move |_, _| surface.clone().into_any_element(), cx)
    });
    let shown = content.clone();
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let place = div().absolute().left(px(100.)).top(px(50.));
            let page = div().size_full().child(place.child(trigger.clone()));
            page.child(shown.clone()).into_any_element()
        };
        root.set_content(draw, cx)
    });
    let view = root.clone().into();
    let window = cx.add_window(|_, _| Page(view));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    wait(&mut ui, 0);
    let select = Select {
        root,
        content,
        items,
    };
    (select, ui)
}

fn wait(ui: &mut VisualTestContext, ms: u64) {
    ui.executor().advance_clock(Duration::from_millis(ms));
    ui.run_until_parked();
}

fn press_trigger(ui: &mut VisualTestContext) {
    ui.simulate_click(point(px(120.), px(60.)), Modifiers::default());
    // The content takes the focus after one delay, and makes sure of it after another.
    wait(ui, 1);
    wait(ui, 1);
}

/// Who places the content, its phase, and why the item was not lined up with the trigger.
fn state(select: &Select, ui: &VisualTestContext) -> [String; 3] {
    select.content.read_with(ui, |content, _| {
        let shown = content.projection();
        [
            shown.placedBy(),
            shown.transitionState(),
            shown.alignmentDiagnostic(),
        ]
        .map(str::to_owned)
    })
}

#[gpui::test]
fn the_content_opens_beside_the_trigger_with_the_focus_on_the_value(cx: &mut TestAppContext) {
    // `auto` asks for an alignment first, and takes the place beside the trigger instead.
    for position in ["popper", "auto"] {
        let (select, mut ui) = select(position, 0., cx);
        assert_eq!(ui.debug_bounds("a"), None);
        press_trigger(&mut ui);
        assert_eq!(state(&select, &ui), ["popper", "entered", ""], "{position}");
        let first = ui.debug_bounds("a").expect("the first item");
        assert_eq!(first.origin, point(px(100.), px(84.)), "{position}");
        let focused = |ui: &VisualTestContext| {
            let focused = |item: &Entity<item::Part>| {
                item.read_with(ui, |item, _| item.projection().focused())
            };
            select.items.each_ref().map(focused)
        };
        assert_eq!(focused(&ui), [false, true], "{position}");
        ui.simulate_keystrokes("up");
        wait(&mut ui, 1);
        assert_eq!(focused(&ui), [true, false], "{position}");
        ui.simulate_keystrokes("enter");
        let keystroke = Keystroke::parse("enter").unwrap();
        ui.simulate_event(KeyUpEvent { keystroke });
        wait(&mut ui, 1);
        let value = |root: &root::Part, _: &gpui::App| root.projection().value().to_owned();
        assert_eq!(select.root.read_with(&ui, value), "a");
        assert_eq!(state(&select, &ui)[1], "closed", "{position}");
        assert_eq!(ui.debug_bounds("a"), None);
    }
}

#[gpui::test]
fn an_alignment_that_gpui_lacks_is_reported_and_shows_nothing(cx: &mut TestAppContext) {
    let (select, mut ui) = select("item-aligned", 0., cx);
    press_trigger(&mut ui);
    let refused = "select.geometry.unsupported-host";
    assert_eq!(state(&select, &ui), ["item-aligned", "closed", refused]);
    assert_eq!(ui.debug_bounds("a"), None);
}

#[gpui::test]
fn an_action_leads_the_content_through_its_phases(cx: &mut TestAppContext) {
    let (select, mut ui) = select("popper", 200., cx);
    press_trigger(&mut ui);
    wait(&mut ui, 200);
    let phase = |ui: &VisualTestContext| state(&select, ui)[1].clone();
    assert_eq!(phase(&ui), "entered");
    macro_rules! ask {
        ($action:ident) => {{
            let outcome = select
                .content
                .update(&mut ui, |content, cx| content.actions(cx).$action());
            assert!(matches!(outcome, ActionOutcome::Committed));
            wait(&mut ui, 0);
        }};
    }
    ask!(leave);
    assert_eq!(phase(&ui), "leaving");
    wait(&mut ui, 100);
    ask!(enter);
    assert_eq!(phase(&ui), "entering", "it turns back");
    ask!(complete);
    assert_eq!(phase(&ui), "entered");
    ask!(complete);
    assert_eq!(phase(&ui), "entered", "nothing runs");
    ask!(leave);
    assert_eq!(phase(&ui), "leaving");
    ask!(complete);
    assert!(ui.debug_bounds("a").is_none());
}
