//! Components from separate files reach each other's Context through the modules that the
//! project build writes for shared declarations.
use generated_gpui_consumer::separate_modules::{
    CollapsibleContent, CollapsibleRoot,
    LevelOwner::{self as owner, LevelOwner, LevelOwnerProps},
    LevelReader::{self as reader, LevelReader, LevelReaderProps},
    List::{self as list, List, ListProps},
    SwitchRoot, SwitchThumb,
};
use gpui::{
    div, point, prelude::*, px, AppContext, Entity, Modifiers, MouseButton, Render,
    StyleRefinement, TestAppContext, VisualTestContext, Window,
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

struct SwitchPage(Entity<SwitchRoot::Part>);
impl Render for SwitchPage {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_start()
            .child(self.0.clone())
    }
}

fn mounted_switch(
    cx: &mut TestAppContext,
    thumb_width: Option<Rc<Cell<f32>>>,
) -> (
    Entity<SwitchRoot::Part>,
    Entity<SwitchThumb::Part>,
    VisualTestContext,
) {
    let root = cx
        .update(|app| {
            SwitchRoot::Part::mount(
                SwitchRoot::PartProps {
                    draggable: true,
                    ..Default::default()
                },
                &SwitchRoot::ContextScope::new(|_, _| ()),
                app,
            )
        })
        .ok()
        .unwrap();
    root.update(cx, |root, cx| {
        root.set_style_projection(
            |_, style: &mut StyleRefinement| {
                style.size.width = Some(px(100.).into());
                style.size.height = Some(px(20.).into());
            },
            cx,
        );
    });
    let shared = root.read_with(cx, |root, _| root.child_scope());
    let scope = SwitchThumb::ContextScope::new(|_, _| ()).with_shared(shared.shared());
    let thumb = cx
        .update(|app| SwitchThumb::Part::mount(SwitchThumb::PartProps::new(), &scope, app))
        .ok()
        .unwrap();
    let width = thumb_width.unwrap_or_else(|| Rc::new(Cell::new(20.)));
    thumb.update(cx, move |thumb, cx| {
        thumb.set_style_projection(
            move |_, style: &mut StyleRefinement| {
                style.size.width = Some(px(width.get()).into());
                style.size.height = Some(px(20.).into());
            },
            cx,
        );
    });
    let shown = thumb.clone();
    root.update(cx, move |root, cx| {
        root.set_content(move |_, _| shown.clone().into_any_element(), cx);
    });
    let window = cx.add_window(|_, _| SwitchPage(root.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    (root, thumb, ui)
}

#[gpui::test]
fn switch_axis_excludes_the_travel_thumb_and_cancels_when_it_resizes(cx: &mut TestAppContext) {
    let (root, _, mut ui) = mounted_switch(cx, None);
    let none = Modifiers::default();
    let left = MouseButton::Left;
    ui.simulate_mouse_down(point(px(10.), px(10.)), left, none);
    ui.run_until_parked();
    ui.simulate_mouse_move(point(px(14.), px(10.)), Some(left), none);
    ui.run_until_parked();
    assert!(root.read_with(&ui, |view, _| view.projection().dragging()));
    ui.simulate_mouse_move(point(px(50.), px(10.)), Some(left), none);
    ui.run_until_parked();
    let percentage = root.read_with(&ui, |view, _| view.projection().percentage());
    assert!(
        (percentage - 50.0).abs() < 1e-6,
        "20px thumb leaves 80px of travel, so 40px is half: {percentage}"
    );
    ui.simulate_mouse_up(point(px(50.), px(10.)), left, none);
    ui.run_until_parked();
    assert!(root.read_with(&ui, |view, _| view.projection().checked()));
    ui.simulate_mouse_down(point(px(50.), px(10.)), left, none);
    ui.simulate_mouse_up(point(px(50.), px(10.)), left, none);
    ui.run_until_parked();
    assert!(
        !root.read_with(&ui, |view, _| view.projection().checked()),
        "a tap after the drag still toggles"
    );

    let width = Rc::new(Cell::new(20.));
    let (root, thumb, mut ui) = mounted_switch(cx, Some(width.clone()));
    ui.simulate_mouse_down(point(px(10.), px(10.)), left, none);
    ui.run_until_parked();
    ui.simulate_mouse_move(point(px(14.), px(10.)), Some(left), none);
    ui.run_until_parked();
    ui.simulate_mouse_move(point(px(30.), px(10.)), Some(left), none);
    ui.run_until_parked();
    assert!(root.read_with(&ui, |view, _| view.projection().dragging()));
    width.set(40.);
    thumb.update(&mut ui, |_, cx| cx.notify());
    ui.run_until_parked();
    ui.simulate_mouse_up(point(px(50.), px(10.)), left, none);
    ui.run_until_parked();
    assert!(!root.read_with(&ui, |view, _| view.projection().dragging()));
    assert!(
        !root.read_with(&ui, |view, _| view.projection().checked()),
        "resizing the travel thumb cancels instead of committing the drag"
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
    let kept = CollapsibleContent::PartProps {
        keepMounted: Some(Some(true)),
        ..Default::default()
    };
    let _ = content.update(&mut ui, |view, cx| view.set_props(kept, cx));
    ui.run_until_parked();
    assert!(draws.get() > 0, "kept content is built while it is closed");
    assert!(ui.debug_bounds("caller").is_none(), "and stays hidden");
}
