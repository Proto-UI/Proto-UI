//! Components from separate files reach each other's Context through the modules that the
//! project build writes for shared declarations.
use generated_gpui_consumer::separate_modules::{
    CollapsibleContent, CollapsibleRoot,
    LevelOwner::{self as owner, LevelOwner, LevelOwnerProps},
    LevelReader::{self as reader, LevelReader, LevelReaderProps},
    List::{self as list, List, ListProps},
};
use gpui::{
    div, prelude::*, px, AppContext, Entity, Render, TestAppContext, VisualTestContext, Window,
};
use std::{cell::Cell, rc::Rc};

fn new_owner(cx: &mut TestAppContext, seed: &str) -> Entity<LevelOwner> {
    let (props, scope) = (
        LevelOwnerProps { seed: seed.into() },
        owner::ContextScope::default(),
    );
    cx.update(|app| LevelOwner::mount(props, &scope, app))
        .ok()
        .unwrap()
}

fn read(cx: &mut TestAppContext, reader: &Entity<LevelReader>) -> (String, String) {
    reader.read_with(cx, |reader, _| {
        let projection = reader.projection();
        (
            projection.initial().to_owned(),
            projection.current().to_owned(),
        )
    })
}

/// The scope a list hands on, which does not know the key.
fn through_a_list(cx: &mut TestAppContext, owner: &Entity<LevelOwner>) -> reader::ContextScope {
    let shared = owner.read_with(cx, |owner, _| owner.child_scope());
    let scope = list::ContextScope::default().with_shared(shared.shared());
    let list = cx
        .update(|app| List::mount(ListProps::new(), &scope, app))
        .ok()
        .unwrap();
    let inner = list.read_with(cx, |list, _| list.child_scope());
    reader::ContextScope::default().with_shared(inner.shared())
}

#[gpui::test]
fn a_reader_follows_the_owner_that_another_file_holds(cx: &mut TestAppContext) {
    let near = new_owner(cx, "near");
    let scope = through_a_list(cx, &near);
    let reader = cx.update(|app| LevelReader::mount(LevelReaderProps::new(), &scope, app));
    let reader = reader.ok().unwrap();
    assert_eq!(
        read(cx, &reader),
        ("near".into(), "near".into()),
        "not the other key"
    );

    let select = |cx: &mut TestAppContext, owner: &Entity<LevelOwner>, next: &str| {
        owner.update(cx, |owner, cx| owner.actions(cx).select(next.into()))
    };
    select(cx, &near, "nearer");
    assert_eq!(read(cx, &reader), ("near".into(), "nearer".into()));

    let far = new_owner(cx, "far");
    let scope = through_a_list(cx, &far);
    reader
        .update(cx, |reader, cx| reader.rebind(&scope, cx))
        .ok()
        .unwrap();
    select(cx, &near, "gone");
    assert_eq!(read(cx, &reader), ("near".into(), "far".into()));

    // A provider that the caller holds crosses the files like one of a view.
    let held = cx.update(|app| app.new(|_| owner::LEVEL.provider("held".into())));
    let scope = owner::ContextScope::default().with(owner::LEVEL, held);
    let scope = reader::ContextScope::default().with_shared(scope.shared());
    reader
        .update(cx, |reader, cx| reader.rebind(&scope, cx))
        .ok()
        .unwrap();
    assert_eq!(read(cx, &reader), ("near".into(), "held".into()));
}

#[gpui::test]
fn a_reader_without_an_owner_names_the_missing_key(cx: &mut TestAppContext) {
    let scope = reader::ContextScope::default();
    let mounted = cx.update(|app| LevelReader::mount(LevelReaderProps::new(), &scope, app));
    let missing = mounted.err().unwrap();
    assert_eq!(missing.key, "LEVEL");
    assert_eq!(
        missing.key,
        owner::LEVEL.binding_id(),
        "every module names it alike"
    );
}

struct Page(Entity<CollapsibleContent::Part>);
impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div().child(self.0.clone())
    }
}

#[gpui::test]
fn collapsible_content_leaves_when_it_closes_and_starts_anew(cx: &mut TestAppContext) {
    let root = cx
        .update(|app| {
            CollapsibleRoot::Part::mount(
                CollapsibleRoot::PartProps::new(),
                &CollapsibleRoot::ContextScope::default(),
                app,
            )
        })
        .ok()
        .unwrap();
    let shared = root.read_with(cx, |root, _| root.child_scope());
    let scope = CollapsibleContent::ContextScope::new(|_, _| ()).with_shared(shared.shared());
    let content = cx
        .update(|app| {
            CollapsibleContent::Part::mount(CollapsibleContent::PartProps::new(), &scope, app)
        })
        .ok()
        .unwrap();
    // How often the caller drew, and how often its own state began.
    let (draws, starts) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (drew, began) = (draws.clone(), starts.clone());
    content.update(cx, |view, cx| {
        let caller = move |window: &mut Window, app: &mut gpui::App| {
            drew.set(drew.get() + 1);
            let began = began.clone();
            window.use_keyed_state("caller", app, move |_, _| began.set(began.get() + 1));
            div()
                .size(px(20.))
                .debug_selector(|| "caller".into())
                .into_any_element()
        };
        view.set_content(caller, cx)
    });
    let window = cx.add_window(|_, _| Page(content.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let mut show = |open: bool| {
        root.update(&mut ui, |root, cx| {
            let mut actions = root.actions(cx);
            if open {
                actions.openCollapsible()
            } else {
                actions.close()
            }
        });
        ui.run_until_parked();
        // Judge the settled frame: GPUI may draw once more before the change arrives.
        draws.set(0);
        content.update(&mut ui, |_, cx| cx.notify());
        ui.run_until_parked();
        let drawn = draws.replace(0) > 0;
        assert_eq!(ui.debug_bounds("caller").is_some(), drawn);
        (drawn, starts.get())
    };
    assert_eq!(show(false), (false, 0), "closed content is not even built");
    assert_eq!(show(true), (true, 1));
    assert_eq!(show(true), (true, 1), "it keeps its state while it is open");
    assert_eq!(show(false), (false, 1));
    assert_eq!(show(true), (true, 2));
    assert_eq!(show(false), (false, 2));
    let kept = CollapsibleContent::PartProps { keepMounted: true };
    let _ = content.update(&mut ui, |view, cx| view.set_props(kept, cx));
    ui.run_until_parked();
    assert!(draws.get() > 0, "kept content is built while it is closed");
    assert!(ui.debug_bounds("caller").is_none(), "and stays hidden");
}
