//! Components from separate files reach each other's Context through the modules that the
//! project build writes for shared declarations.
use generated_gpui_consumer::separate_modules::{
    Caption::{self as caption, Caption, CaptionProps},
    CollapsibleContent, CollapsibleRoot,
    Entry::{self as entry, Entry, EntryProps},
    Frame::{self as frame, Frame, FrameProps},
    LevelOwner::{self as owner, LevelOwner, LevelOwnerProps},
    LevelReader::{self as reader, LevelReader, LevelReaderProps},
    List::{self as list, List, ListProps},
    SwitchRoot, SwitchThumb, TabsContent, TabsIndicator, TabsList, TabsRoot, TabsTrigger,
};
use gpui::{
    AppContext, Entity, FocusHandle, KeyBinding, Modifiers, MouseButton, Render, StyleRefinement,
    TestAppContext, VisualTestContext, Window, div, point, prelude::*, px,
};
use proto_ui_gpui_support::ValueOutcome;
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

fn sized<P>(width: f32) -> impl Fn(&P, &mut StyleRefinement) {
    move |_, style| {
        style.size.width = Some(px(width).into());
        style.size.height = Some(px(20.).into());
    }
}

struct TabsPage(Entity<TabsRoot::Part>);
impl Render for TabsPage {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div().size_full().flex().child(self.0.clone())
    }
}

/// The list measures the way between the triggers, although the root of the family is around it.
#[gpui::test]
fn a_drag_along_the_tabs_list_chooses_the_trigger_under_the_hand(cx: &mut TestAppContext) {
    let props = TabsRoot::PartProps {
        defaultValue: "a".into(),
        ..Default::default()
    };
    let root = cx
        .update(|app| TabsRoot::Part::mount(props, &TabsRoot::ContextScope::new(|_, _| ()), app))
        .ok()
        .unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let props = TabsList::PartProps {
        draggable: Some(true),
        ..Default::default()
    };
    let scope = TabsList::ContextScope::new(|_, _| ()).with_shared(around.shared());
    let list = cx
        .update(|app| TabsList::Part::mount(props, &scope, app))
        .ok()
        .unwrap();
    let around = list.read_with(cx, |list, _| list.child_scope());
    let scope = TabsTrigger::ContextScope::new(|_, _| ()).with_shared(around.shared());
    let triggers = ["a", "b", "c"].map(|value| {
        let props = TabsTrigger::PartProps {
            value: value.into(),
            ..Default::default()
        };
        let trigger = cx
            .update(|app| TabsTrigger::Part::mount(props, &scope, app))
            .ok()
            .unwrap();
        trigger.update(cx, |trigger, cx| {
            trigger.set_style_projection(sized(40.), cx)
        });
        trigger
    });
    let scope = TabsIndicator::ContextScope::new(|_, _| ()).with_shared(around.shared());
    let mark = cx
        .update(|app| TabsIndicator::Part::mount(TabsIndicator::PartProps::new(), &scope, app))
        .ok()
        .unwrap();
    list.update(cx, |list, cx| {
        list.set_style_projection(sized(120.), cx);
        list.set_content(
            move |_, _| {
                div()
                    .flex()
                    .children(triggers.clone())
                    .child(mark.clone())
                    .into_any_element()
            },
            cx,
        )
    });
    root.update(cx, |root, cx| {
        root.set_content(move |_, _| list.clone().into_any_element(), cx)
    });
    let page = root.clone();
    let window = cx.add_window(|_, _| TabsPage(page));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    let left = MouseButton::Left;
    let mut to = |step: fn(&mut VisualTestContext, gpui::Point<gpui::Pixels>, MouseButton),
                  x: f32| {
        step(&mut ui, point(px(x), px(10.)), left);
        ui.run_until_parked();
        root.read_with(&ui, |root, _| root.projection().value().to_owned())
    };
    to(
        |ui, at, left| ui.simulate_mouse_down(at, left, Modifiers::default()),
        20.,
    );
    to(
        |ui, at, left| ui.simulate_mouse_move(at, Some(left), Modifiers::default()),
        40.,
    );
    let held = to(
        |ui, at, left| ui.simulate_mouse_move(at, Some(left), Modifiers::default()),
        95.,
    );
    assert_eq!(held, "a", "it chooses at the end");
    assert_eq!(
        to(
            |ui, at, left| ui.simulate_mouse_up(at, left, Modifiers::default()),
            95.
        ),
        "c"
    );
}

gpui::actions!(panels, [Next, Previous]);
struct Panels {
    panels: [Entity<TabsContent::Part>; 2],
    ends: [FocusHandle; 2],
}
impl Render for Panels {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div()
            .on_action(|_: &Next, window, app| window.focus_next(app))
            .on_action(|_: &Previous, window, app| window.focus_prev(app))
            .child(div().track_focus(&self.ends[0]))
            .children(self.panels.clone())
            .child(div().track_focus(&self.ends[1]))
    }
}

/// The first panel has two stops, the second none, so only the second is a stop itself.
#[gpui::test]
fn the_tab_key_enters_a_panel_at_its_first_stop(cx: &mut TestAppContext) {
    let stop = |cx: &mut TestAppContext| cx.update(|app| app.focus_handle().tab_stop(true));
    let inner = [stop(cx), stop(cx)];
    let ends = [stop(cx), stop(cx)];
    let mut roots = Vec::new();
    let panels = [true, false].map(|full| {
        let props = TabsRoot::PartProps {
            defaultValue: "a".into(),
            ..Default::default()
        };
        let root = cx
            .update(|app| {
                TabsRoot::Part::mount(props, &TabsRoot::ContextScope::new(|_, _| ()), app)
            })
            .ok()
            .unwrap();
        let around = root.read_with(cx, |root, _| root.child_scope());
        let scope = TabsContent::ContextScope::new(|_, _| ()).with_shared(around.shared());
        let props = TabsContent::PartProps {
            value: "a".into(),
            ..Default::default()
        };
        let panel = cx
            .update(|app| TabsContent::Part::mount(props, &scope, app))
            .ok()
            .unwrap();
        roots.push((root, around));
        if full {
            let inner = inner.clone();
            panel.update(cx, |panel, cx| {
                panel.set_content(
                    move |_, _| {
                        div()
                            .children(inner.iter().map(|stop| div().track_focus(stop)))
                            .into_any_element()
                    },
                    cx,
                )
            });
        }
        panel
    });
    cx.update(|app| {
        app.bind_keys([
            KeyBinding::new("tab", Next, None),
            KeyBinding::new("shift-tab", Previous, None),
        ])
    });
    let window = cx.add_window({
        let ends = ends.clone();
        |_, _| Panels { panels, ends }
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, app| {
        window.activate_window();
        window.focus(&ends[0], app);
    });
    ui.run_until_parked();
    let known = [&ends[0], &inner[0], &inner[1], &ends[1]];
    let mut way = |key: &str, count: usize| {
        (0..count)
            .map(|_| {
                ui.simulate_keystrokes(key);
                ui.update(|window, _| known.iter().position(|stop| stop.is_focused(window)))
            })
            .collect::<Vec<_>>()
    };
    // `None` is the empty panel.
    let [first, second, last] = [Some(1), Some(2), Some(3)];
    assert_eq!(way("tab", 5), [first, second, None, last, Some(0)]);
    assert_eq!(way("shift-tab", 5), [last, None, second, first, Some(0)]);
}

struct Forms(Vec<gpui::AnyView>);
impl Render for Forms {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div().children(self.0.clone())
    }
}

/// Two frames stand in one page. Each caption is 100 wide, and the left half holds a control.
#[gpui::test]
fn a_caption_enters_the_entry_of_its_own_frame(cx: &mut TestAppContext) {
    let mut frames = Vec::new();
    let mut parts = Vec::new();
    for _ in 0..2 {
        let frame = cx
            .update(|app| {
                Frame::mount(FrameProps::new(), &frame::ContextScope::new(|_, _| ()), app)
            })
            .ok()
            .unwrap();
        let around = frame.read_with(cx, |frame, _| frame.child_scope());
        let scope = caption::ContextScope::new(|_, _| ()).with_shared(around.shared());
        let caption = cx
            .update(|app| Caption::mount(CaptionProps::new(), &scope, app))
            .ok()
            .unwrap();
        let scope = entry::ContextScope::new(|_, _| ()).with_shared(around.shared());
        let entry = cx
            .update(|app| Entry::mount(EntryProps::new(), &scope, app))
            .ok()
            .unwrap();
        let control = cx.update(|app| app.focus_handle());
        caption.update(cx, |caption, cx| {
            caption.set_style_projection(sized(100.), cx);
            caption.set_content(
                move |_, _| {
                    div()
                        .size_full()
                        .child(div().w(px(50.)).h_full().track_focus(&control))
                        .into_any_element()
                },
                cx,
            )
        });
        let inside = (caption.clone(), entry.clone());
        frame.update(cx, |frame, cx| {
            frame.set_content(
                move |_, _| {
                    div()
                        .child(inside.0.clone())
                        .child(inside.1.clone())
                        .into_any_element()
                },
                cx,
            )
        });
        frames.push(frame.clone().into());
        parts.push((frame, caption, entry, around));
    }
    let window = cx.add_window(|_, _| Forms(frames));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    let click = |ui: &mut VisualTestContext, x: f32, y: f32| {
        let at = point(px(x), px(y));
        ui.simulate_mouse_move(at, None, Modifiers::default());
        ui.simulate_click(at, Modifiers::default());
        ui.run_until_parked();
        [0, 1].map(|index: usize| {
            parts[index].2.read_with(ui, |entry, _| {
                (entry.projection().calls(), entry.projection().focused())
            })
        })
    };
    assert_eq!(click(&mut ui, 75., 5.), [(1., true), (0., false)]);
    assert_eq!(
        click(&mut ui, 25., 5.),
        [(1., false), (0., false)],
        "the control in it"
    );
    assert_eq!(click(&mut ui, 75., 25.), [(1., false), (1., true)]);
    parts[1].1.update(&mut ui, |caption, cx| {
        let mut props = CaptionProps::new();
        props.active = false;
        caption.set_props(props, cx)
    });
    assert_eq!(click(&mut ui, 75., 25.), [(1., false), (1., true)], "off");
}

struct Framed(Entity<Frame>, bool);
impl Render for Framed {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div().children(self.1.then(|| self.0.clone()))
    }
}

/// The root and a part in it both leave, and come back as new views.
#[gpui::test]
fn a_part_without_hooks_knows_whether_it_is_shown(cx: &mut TestAppContext) {
    let frame = cx
        .update(|app| Frame::mount(FrameProps::new(), &frame::ContextScope::new(|_, _| ()), app))
        .ok()
        .unwrap();
    let around = frame.read_with(cx, |frame, _| frame.child_scope());
    let scope = caption::ContextScope::new(|_, _| ()).with_shared(around.shared());
    let caption = cx
        .update(|app| Caption::mount(CaptionProps::new(), &scope, app))
        .ok()
        .unwrap();
    let inside = caption.clone();
    frame.update(cx, |frame, cx| {
        frame.set_content(move |_, _| inside.clone().into_any_element(), cx)
    });
    let shown = |cx: &mut gpui::App| {
        let root = frame.update(cx, |frame, cx| frame.actions(cx).shown());
        let part = caption.update(cx, |caption, cx| caption.actions(cx).shown());
        [
            matches!(root, ValueOutcome::Committed(true)),
            matches!(part, ValueOutcome::Committed(true)),
        ]
    };
    assert_eq!(cx.update(shown), [false; 2], "before the first frame");
    let window = cx.add_window(|_, _| Framed(frame.clone(), true));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    assert_eq!(ui.update(|_, app| shown(app)), [true; 2]);
    for here in [false, true] {
        window
            .update(&mut ui, |page, _, cx| {
                page.1 = here;
                cx.notify();
            })
            .unwrap();
        ui.run_until_parked();
        assert_eq!(ui.update(|_, app| shown(app)), [here; 2]);
    }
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
