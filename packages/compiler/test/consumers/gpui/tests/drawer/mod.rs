//! The official Drawer: where its panel lies, and how a hand and a spring lead it.
use generated_gpui_consumer::separate_modules::{DrawerHandle, DrawerRoot, ShadcnDrawerContent};
use gpui::{
    AnyView, App, Bounds, Context, Entity, Modifiers, MouseButton, Pixels, TestAppContext,
    VisualTestContext, Window, div, point, prelude::*, px,
};
use std::time::Duration;

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().pt(px(20.)).child(self.0.clone())
    }
}

fn wait(ui: &VisualTestContext, ms: u64) {
    ui.executor().advance_clock(Duration::from_millis(ms));
}

struct Drawer {
    root: Entity<DrawerRoot::Part>,
    content: Entity<ShadcnDrawerContent::Part>,
}

/// A handle of 20 px at the top of a panel whose content is 100 px high.
fn drawer(
    props: ShadcnDrawerContent::PartProps,
    cx: &mut TestAppContext,
) -> (Drawer, VisualTestContext) {
    let (root, content) = cx.update(|app| {
        let scope = DrawerRoot::ContextScope::new(|_, _| {});
        let root = DrawerRoot::Part::mount(Default::default(), &scope, app)
            .ok()
            .unwrap();
        let around = root.read(app).child_scope();
        let scope = ShadcnDrawerContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let content = ShadcnDrawerContent::Part::mount(props, &scope, app)
            .ok()
            .unwrap();
        let around = content.read(app).child_scope();
        let scope = DrawerHandle::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let handle = DrawerHandle::Part::mount(Default::default(), &scope, app)
            .ok()
            .unwrap();
        handle.update(app, |handle, cx| {
            let grip = |_: &mut Window, _: &mut App| {
                let grip = div().debug_selector(|| "handle".into());
                grip.h(px(20.)).w_full().into_any_element()
            };
            handle.set_content(grip, cx)
        });
        content.update(app, |content, cx| {
            let panel = move |_: &mut Window, _: &mut App| {
                let panel = div().debug_selector(|| "content".into());
                let panel = panel.h(px(100.)).child(handle.clone());
                panel.into_any_element()
            };
            content.set_content(panel, cx)
        });
        let shown = content.clone();
        root.update(app, |root, cx| {
            root.set_content(move |_, _| shown.clone().into_any_element(), cx)
        });
        (root, content)
    });
    let view = root.clone().into();
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(view)
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (Drawer { root, content }, ui)
}

impl Drawer {
    fn open(&self, ui: &mut VisualTestContext) {
        self.root
            .update(ui, |root, cx| root.actions(cx).openDrawer("test".into()));
        ui.run_until_parked();
    }
    fn draw(&self, ui: &mut VisualTestContext) {
        self.content.update(ui, |_, cx| cx.notify());
        ui.run_until_parked();
    }
    /// Lets the panel come to rest.
    fn settle(&self, ui: &mut VisualTestContext) {
        self.draw(ui);
        wait(ui, 1100);
        self.draw(ui);
        self.draw(ui);
    }
    fn is_open(&self, ui: &VisualTestContext) -> bool {
        self.root.read_with(ui, |root, _| root.projection().open())
    }
}

fn place(ui: &mut VisualTestContext) -> Option<Bounds<Pixels>> {
    ui.debug_bounds("content")
}

/// The largest height of a panel at the bottom, which leaves 6 rem free.
fn largest(ui: &mut VisualTestContext) -> Pixels {
    ui.update(|window, _| window.viewport_size().height - px(96.))
}

/// How much of the largest height the panel shows.
fn shown(ui: &mut VisualTestContext) -> f32 {
    let bottom = ui.update(|window, _| window.viewport_size().height);
    (bottom - place(ui).unwrap().origin.y) / largest(ui)
}

#[gpui::test]
fn a_panel_slides_in_to_its_edge(cx: &mut TestAppContext) {
    let (drawer, mut ui) = drawer(Default::default(), cx);
    assert_eq!(place(&mut ui), None);
    drawer.open(&mut ui);
    let room = ui.update(|window, _| window.viewport_size());
    drawer.draw(&mut ui);
    let below = place(&mut ui).unwrap().origin.y;
    assert!(below > room.height - px(100.), "{below}");
    drawer.settle(&mut ui);
    let rests = place(&mut ui).unwrap();
    assert_eq!(rests.origin, point(px(0.), room.height - px(100.)));
    assert_eq!(rests.size.width, room.width);
    ui.simulate_keystrokes("escape");
    drawer.settle(&mut ui);
    assert_eq!(place(&mut ui), None);
}

#[gpui::test]
fn a_hand_leads_the_panel_and_a_spring_takes_it_on(cx: &mut TestAppContext) {
    let props = ShadcnDrawerContent::PartProps {
        snapPoints: Some(Some(vec![0.4, 0.8].into())),
        ..Default::default()
    };
    let (drawer, mut ui) = drawer(props, cx);
    drawer.open(&mut ui);
    drawer.settle(&mut ui);
    let near = |a: f32, b: f32| (a - b).abs() < 2e-3;
    assert!(near(shown(&mut ui), 0.8), "{}", shown(&mut ui));
    let room = ui.update(|window, _| window.viewport_size());
    let largest = largest(&mut ui);
    let at = |share: f32| point(room.width / 2., room.height - largest * share + px(5.));
    let left = MouseButton::Left;
    let keys = Modifiers::default();
    ui.simulate_mouse_down(at(0.8), left, keys);
    ui.simulate_mouse_move(at(0.5), left, keys);
    drawer.draw(&mut ui);
    assert!(near(shown(&mut ui), 0.5), "{}", shown(&mut ui));
    // It rests long enough to lose its speed, and goes on to the nearest point.
    wait(&ui, 120);
    ui.simulate_mouse_up(at(0.5), left, keys);
    drawer.draw(&mut ui);
    wait(&ui, 60);
    drawer.draw(&mut ui);
    let way = shown(&mut ui);
    assert!(way < 0.495 && way > 0.405, "{way}");
    // A hand on the way has the panel where it is.
    ui.simulate_mouse_down(at(way), left, keys);
    drawer.draw(&mut ui);
    let caught = shown(&mut ui);
    wait(&ui, 60);
    drawer.draw(&mut ui);
    assert!(near(shown(&mut ui), caught), "{caught} {}", shown(&mut ui));
    ui.simulate_mouse_up(at(way), left, keys);
    drawer.settle(&mut ui);
    assert!(near(shown(&mut ui), 0.4), "{}", shown(&mut ui));
    // Below its lowest point the panel keeps its size and leaves.
    ui.simulate_mouse_down(at(0.4), left, keys);
    ui.simulate_mouse_move(at(0.05), left, keys);
    drawer.draw(&mut ui);
    assert!(near(shown(&mut ui), 0.05), "{}", shown(&mut ui));
    assert!(drawer.is_open(&ui));
    ui.simulate_mouse_up(at(0.05), left, keys);
    // What the hand has moved out is no part of the way: an eighth of the panel is left to go.
    for _ in 0..2 {
        drawer.draw(&mut ui);
        wait(&ui, 30);
    }
    drawer.draw(&mut ui);
    let last = shown(&mut ui);
    assert!(last > 0. && last < 0.05, "{last}");
    drawer.settle(&mut ui);
    assert!(!drawer.is_open(&ui));
    assert_eq!(place(&mut ui), None);
}
