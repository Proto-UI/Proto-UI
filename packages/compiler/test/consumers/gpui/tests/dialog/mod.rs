//! The official Dialog: what it covers, where it stands, and how it holds the focus.
use generated_gpui_consumer::separate_modules::{
    DialogContent, DialogOverlay, DialogRoot, DialogTrigger, DuostrapDialogContent, PopoverContent,
    PopoverRoot, PopoverTrigger,
};
use gpui::{
    AnyElement, AnyView, App, Bounds, Context, Entity, FocusHandle, KeyBinding, Modifiers, Pixels,
    ScrollDelta, ScrollEvent, TestAppContext, VisualTestContext, Window, actions, div, point,
    prelude::*, px, rgb, size,
};
use std::{cell::RefCell, rc::Rc, time::Duration};

actions!(dialog, [Next, Previous]);

const BACK: u32 = 0x202020;
const FRONT: u32 = 0xe0e0e0;

type Log = Rc<RefCell<Vec<&'static str>>>;

/// The view is not at the corner of the window.
struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .pt(px(20.))
            .pl(px(30.))
            .on_action(|_: &Next, window, app| window.focus_next(app))
            .on_action(|_: &Previous, window, app| window.focus_prev(app))
            .child(self.0.clone())
    }
}

/// A box that logs a press and a wheel on it, and that Tab stops at.
fn stop(name: &'static str, handle: &FocusHandle, log: &Log) -> AnyElement {
    let (pressed, turned) = (log.clone(), log.clone());
    div()
        .id(name)
        .size(px(20.))
        .track_focus(handle)
        .on_click(move |_, _, _| pressed.borrow_mut().push(name))
        .on_scroll(move |_, _, _| turned.borrow_mut().push("wheel"))
        .into_any_element()
}

struct Dialog {
    root: Entity<DialogRoot::Part>,
    trigger: Entity<DialogTrigger::Part>,
}

/// The content comes before the mask, and still belongs above it.
fn dialog(
    passthrough: bool,
    inner: impl Fn() -> AnyElement + 'static,
    beside: impl Fn() -> AnyElement + 'static,
    app: &mut App,
) -> Dialog {
    let scope = DialogRoot::ContextScope::new(|_, _| {});
    let root = DialogRoot::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let around = root.read(app).child_scope();
    let scope = DialogTrigger::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let trigger = DialogTrigger::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let scope = DialogContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let content = DialogContent::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let scope = DialogOverlay::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let props = DialogOverlay::PartProps {
        passthrough: Some(Some(passthrough)),
        ..Default::default()
    };
    let mask = DialogOverlay::Part::mount(props, &scope, app).ok().unwrap();
    trigger.update(app, |trigger, cx| {
        trigger.set_content(|_, _| div().size(px(20.)).into_any_element(), cx)
    });
    content.update(app, |content, cx| {
        let panel = move |_: &mut Window, _: &mut App| {
            let panel = div().debug_selector(|| "panel".into()).bg(rgb(BACK));
            panel
                .w(px(200.))
                .h(px(100.))
                .child(inner())
                .into_any_element()
        };
        content.set_content(panel, cx)
    });
    let shown = trigger.clone();
    root.update(app, |root, cx| {
        let draw = move |_: &mut Window, _: &mut App| {
            let page = div().size_full().child(shown.clone()).child(beside());
            page.child(content.clone())
                .child(mask.clone())
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    Dialog { root, trigger }
}

impl Dialog {
    fn show(&self, ui: &mut VisualTestContext) {
        self.root
            .update(ui, |root, cx| root.actions(cx).openDialog("test".into()));
        ui.run_until_parked();
        assert!(self.open(ui));
    }
    fn open(&self, ui: &VisualTestContext) -> bool {
        self.root.read_with(ui, |root, _| root.projection().open())
    }
    fn has_focus(&self, ui: &VisualTestContext) -> bool {
        self.trigger
            .read_with(ui, |trigger, _| trigger.projection().focused())
    }
}

fn show(view: AnyView, cx: &mut TestAppContext) -> VisualTestContext {
    cx.update(|app| {
        app.bind_keys([
            KeyBinding::new("tab", Next, None),
            KeyBinding::new("shift-tab", Previous, None),
        ])
    });
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(view)
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    ui
}

fn handles(cx: &mut TestAppContext) -> [FocusHandle; 3] {
    cx.update(|app| [0; 3].map(|_| app.focus_handle().tab_stop(true)))
}

fn press(ui: &mut VisualTestContext, at: gpui::Point<Pixels>) {
    ui.simulate_click(at, Modifiers::default());
    ui.run_until_parked();
}

fn turn(ui: &mut VisualTestContext, position: gpui::Point<Pixels>) {
    ui.simulate_event(ScrollEvent {
        position,
        delta: ScrollDelta::Pixels(point(px(0.), px(5.))),
        ..Default::default()
    });
}

fn leave(ui: &mut VisualTestContext) {
    ui.executor().advance_clock(Duration::from_secs(1));
    ui.run_until_parked();
}

const TRIGGER: gpui::Point<Pixels> = point(px(35.), px(25.));
/// In the box of the page, which lies below the trigger.
const PAGE: gpui::Point<Pixels> = point(px(35.), px(45.));

fn single(
    passthrough: bool,
    cx: &mut TestAppContext,
) -> (Dialog, [FocusHandle; 3], Log, VisualTestContext) {
    let (stops, log) = (handles(cx), Log::default());
    let [page, first, second] = stops.clone();
    let (outer, inner) = (log.clone(), log.clone());
    let dialog = cx.update(|app| {
        dialog(
            passthrough,
            move || {
                let first = stop("first", &first, &inner);
                div()
                    .child(first)
                    .child(stop("second", &second, &inner))
                    .into_any_element()
            },
            move || stop("page", &page, &outer),
            app,
        )
    });
    let ui = show(dialog.root.clone().into(), cx);
    (dialog, stops, log, ui)
}

#[gpui::test]
fn it_covers_the_window_and_stands_in_its_middle(cx: &mut TestAppContext) {
    let (dialog, _, log, mut ui) = single(false, cx);
    press(&mut ui, PAGE);
    turn(&mut ui, PAGE);
    assert_eq!(log.take(), ["page", "wheel"]);
    press(&mut ui, TRIGGER);
    assert!(dialog.open(&ui));
    let room = ui.update(|window, _| window.viewport_size());
    let own = size(px(200.), px(100.));
    let corner = point(
        (room.width - own.width) / 2.,
        (room.height - own.height) / 2.,
    );
    assert_eq!(ui.debug_bounds("panel"), Some(Bounds::new(corner, own)));
    turn(&mut ui, PAGE);
    assert!(log.take().is_empty() && dialog.open(&ui));
    press(&mut ui, corner + point(px(5.), px(5.)));
    assert!(log.take() == ["first"] && dialog.open(&ui));
    press(&mut ui, PAGE);
    assert!(log.take().is_empty() && !dialog.open(&ui));
    leave(&mut ui);
    assert_eq!(ui.debug_bounds("panel"), None);
    press(&mut ui, PAGE);
    assert_eq!(log.take(), ["page"]);
}

#[gpui::test]
fn a_mask_can_let_presses_through(cx: &mut TestAppContext) {
    let (dialog, _, log, mut ui) = single(true, cx);
    press(&mut ui, TRIGGER);
    assert!(dialog.open(&ui));
    turn(&mut ui, PAGE);
    assert_eq!(log.take(), ["wheel"]);
    press(&mut ui, PAGE);
    assert!(log.take() == ["page"] && !dialog.open(&ui));
}

#[gpui::test]
fn the_focus_stays_in_and_comes_back(cx: &mut TestAppContext) {
    let (dialog, [page, first, second], _, mut ui) = single(false, cx);
    press(&mut ui, TRIGGER);
    assert!(dialog.open(&ui));
    let at = |ui: &mut VisualTestContext| {
        let stops = [&page, &first, &second];
        ui.update(|window, _| stops.iter().position(|stop| stop.is_focused(window)))
    };
    let mut way = vec![at(&mut ui)];
    for key in ["tab", "tab", "shift-tab", "shift-tab"] {
        ui.simulate_keystrokes(key);
        way.push(at(&mut ui));
    }
    assert_eq!(way, [Some(1), Some(2), Some(1), Some(2), Some(1)]);
    ui.update(|window, app| window.focus(&page, app));
    ui.run_until_parked();
    assert!(at(&mut ui) == Some(1) && dialog.open(&ui));
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    // It is still leaving.
    assert!(ui.debug_bounds("panel").is_some());
    assert!(dialog.has_focus(&ui) && !dialog.open(&ui));
    ui.simulate_keystrokes("tab");
    assert_eq!(at(&mut ui), Some(0));
}

fn popover(open: bool, log: &Log, app: &mut App) -> (Entity<PopoverRoot::Part>, FocusHandle) {
    let scope = PopoverRoot::ContextScope::new(|_, _| {});
    let props = PopoverRoot::PartProps {
        defaultOpen: Some(Some(open)),
        ..Default::default()
    };
    let root = PopoverRoot::Part::mount(props, &scope, app).ok().unwrap();
    let around = root.read(app).child_scope();
    let scope = PopoverTrigger::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let trigger = PopoverTrigger::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let scope = PopoverContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let content = PopoverContent::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let (handle, log) = (app.focus_handle().tab_stop(true), log.clone());
    let inner = handle.clone();
    trigger.update(app, |trigger, cx| {
        let label = |_: &mut Window, _: &mut App| {
            div()
                .debug_selector(|| "opener".into())
                .size(px(20.))
                .into_any_element()
        };
        trigger.set_content(label, cx)
    });
    content.update(app, |content, cx| {
        let panel = move |_: &mut Window, _: &mut App| {
            let field = stop("popover", &inner, &log);
            div()
                .debug_selector(|| "popover".into())
                .bg(rgb(FRONT))
                .child(field)
                .into_any_element()
        };
        content.set_content(panel, cx)
    });
    root.update(app, |root, cx| {
        let draw = move |_: &mut Window, _: &mut App| {
            div()
                .child(trigger.clone())
                .child(content.clone())
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    (root, handle)
}

#[gpui::test]
fn a_layer_stands_over_those_before_it(cx: &mut TestAppContext) {
    let ([page, first, second], log) = (handles(cx), Log::default());
    let (over, inner) = (log.clone(), log.clone());
    let (popover, field) = cx.update(|app| popover(false, &log, app));
    // The dialog that opens last comes first on the page.
    let (upper, lower) = cx.update(|app| {
        let upper = dialog(
            false,
            move || stop("upper", &first, &over),
            || div().into_any_element(),
            app,
        );
        let shown = popover.clone();
        let lower = dialog(
            false,
            move || {
                div()
                    .child(stop("lower", &second, &inner))
                    .child(shown.clone())
                    .into_any_element()
            },
            || div().into_any_element(),
            app,
        );
        (upper, lower)
    });
    let log_page = log.clone();
    let both = [upper.root.clone(), lower.root.clone()];
    let mut ui = show(cx.new(|_| Both(both, page, log_page)).into(), cx);
    lower.show(&mut ui);
    // A layer in the dialog is over the dialog, and the focus in it is not outside.
    let opener = ui.debug_bounds("opener").unwrap().center();
    press(&mut ui, opener);
    assert!(ui.update(|window, _| field.is_focused(window)));
    let shown = ui.debug_bounds("popover").unwrap();
    press(&mut ui, shown.origin + point(px(5.), px(5.)));
    assert_eq!(log.take(), ["popover"]);
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    assert!(lower.open(&ui));
    leave(&mut ui);
    // The second mask covers the first dialog.
    let corner = ui.debug_bounds("panel").unwrap().origin + point(px(5.), px(5.));
    press(&mut ui, corner);
    assert_eq!(log.take(), ["lower"]);
    upper.root.update(&mut ui, |root, cx| {
        root.actions(cx).openDialog("test".into())
    });
    ui.run_until_parked();
    press(&mut ui, corner);
    assert_eq!(log.take(), ["upper"]);
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    assert!(!upper.open(&ui) && lower.open(&ui));
}

struct Both([Entity<DialogRoot::Part>; 2], FocusHandle, Log);

impl Render for Both {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .children(self.0.clone())
            .child(stop("page", &self.1, &self.2))
    }
}

#[gpui::test]
fn a_layer_that_opens_with_its_dialog_is_above_it(cx: &mut TestAppContext) {
    let (popover, _) = cx.update(|app| popover(true, &Log::default(), app));
    let inside = move || popover.clone().into_any_element();
    let dialog = cx.update(|app| dialog(false, inside, || div().into_any_element(), app));
    let mut ui = show(dialog.root.clone().into(), cx);
    dialog.show(&mut ui);
    let order = ui.update(|window, _| {
        let quads = window.painted_quads();
        [BACK, FRONT].map(|color| {
            let color = Some(gpui::Hsla::from(rgb(color)));
            quads
                .iter()
                .position(|quad| quad.background.as_solid() == color)
        })
    });
    assert!(order[0].is_some() && order[0] < order[1]);
}

/// The panel of Duostrap falls from above the window to a tenth of its height, and fades in.
#[gpui::test]
fn a_panel_follows_its_path_and_goes_back(cx: &mut TestAppContext) {
    let (root, content) = cx.update(|app| {
        let scope = DialogRoot::ContextScope::new(|_, _| {});
        let root = DialogRoot::Part::mount(Default::default(), &scope, app)
            .ok()
            .unwrap();
        let around = root.read(app).child_scope();
        let scope =
            DuostrapDialogContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let content = DuostrapDialogContent::Part::mount(Default::default(), &scope, app)
            .ok()
            .unwrap();
        (root, content)
    });
    content.update(cx, |content, cx| {
        let panel = |_: &mut Window, _: &mut App| {
            let panel = div().debug_selector(|| "panel".into()).bg(rgb(FRONT));
            panel.w(px(200.)).h(px(100.)).into_any_element()
        };
        content.set_content(panel, cx)
    });
    let shown = content.clone();
    root.update(cx, |root, cx| {
        root.set_content(move |_, _| shown.clone().into_any_element(), cx)
    });
    let mut ui = show(root.clone().into(), cx);
    // The place in heights of the window and the opacity of the panel.
    let look = |ui: &mut VisualTestContext| {
        content.update(ui, |_, cx| cx.notify());
        ui.run_until_parked();
        let panel = ui.debug_bounds("panel")?;
        ui.update(|window, _| {
            let room = window.viewport_size();
            assert_eq!(panel.center().x, room.width / 2.);
            let solid = |quad: gpui::Quad| quad.background.as_solid();
            let front = gpui::Hsla::from(rgb(FRONT));
            let color = window.painted_quads().into_iter().filter_map(solid);
            let color = color.filter(|color| color.l == front.l).last();
            Some((
                panel.origin.y / room.height,
                color.map_or(0., |color| color.a),
            ))
        })
    };
    let wait = |ui: &VisualTestContext, ms| ui.executor().advance_clock(Duration::from_millis(ms));
    let open = |ui: &mut VisualTestContext| {
        root.update(ui, |root, cx| root.actions(cx).openDialog("test".into()));
        ui.run_until_parked();
    };
    assert_eq!(look(&mut ui), None);
    open(&mut ui);
    wait(&ui, 100);
    let (top, opacity) = look(&mut ui).unwrap();
    assert!(top < 0.09 && opacity < 0.9, "{top} {opacity}");
    wait(&ui, 320);
    look(&mut ui);
    let (top, opacity) = look(&mut ui).unwrap();
    assert!((top - 0.1).abs() < 1e-3 && opacity == 1., "{top} {opacity}");
    ui.simulate_keystrokes("escape");
    ui.run_until_parked();
    wait(&ui, 100);
    let (top, opacity) = look(&mut ui).unwrap();
    assert!(top < 0.09 && opacity < 0.9, "{top} {opacity}");
    wait(&ui, 320);
    look(&mut ui);
    assert_eq!(look(&mut ui), None);
}
