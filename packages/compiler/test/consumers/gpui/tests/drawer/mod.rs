//! The official Drawer: its place on an edge, its way in, and a hand that moves it by its handle.
use generated_gpui_consumer::separate_modules::{DrawerContent, DrawerHandle, DrawerRoot};
use gpui::{
    AnyView, App, Context, Entity, Modifiers, MouseButton, Pixels, Point, TestAppContext,
    VisualTestContext, Window, div, point, prelude::*, px, rgb,
};
use std::time::Duration;

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().pt(px(20.)).pl(px(30.)).child(self.0.clone())
    }
}

struct Drawer {
    root: Entity<DrawerRoot::Part>,
    content: Entity<DrawerContent::Part>,
}

fn drawer(side: &str, app: &mut App) -> Drawer {
    let scope = DrawerRoot::ContextScope::new(|_, _| {});
    let root = DrawerRoot::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    let around = root.read(app).child_scope();
    let scope = DrawerContent::ContextScope::new(|token, style| {
        if token == "bg-background" {
            style.background = Some(rgb(0xff0000).into());
        }
    })
    .with_shared(around.shared());
    let props = DrawerContent::PartProps {
        side: Some(Some(side.into())),
        snapPoints: Some(Some(vec![0.5, 1.])),
        defaultSnapPoint: Some(Some(0.5)),
        maxExtent: Some(Some(DrawerContent::PartData3 {
            unit: "available".into(),
            value: 1.,
        })),
        inset: Some(Some(8.)),
        ..Default::default()
    };
    let content = DrawerContent::Part::mount(props, &scope, app).ok().unwrap();
    let within = content.read(app).child_scope();
    let scope = DrawerHandle::ContextScope::new(|_, _| {}).with_shared(within.shared());
    let handle = DrawerHandle::Part::mount(Default::default(), &scope, app)
        .ok()
        .unwrap();
    handle.update(app, |handle, cx| {
        let grip = |_: &mut Window, _: &mut App| {
            let grip = div().debug_selector(|| "grip".into());
            grip.size(px(20.)).into_any_element()
        };
        handle.set_content(grip, cx)
    });
    content.update(app, |content, cx| {
        content.set_content(move |_, _| handle.clone().into_any_element(), cx)
    });
    let shown = content.clone();
    root.update(app, |root, cx| {
        root.set_content(move |_, _| shown.clone().into_any_element(), cx)
    });
    Drawer { root, content }
}

impl Drawer {
    fn show(&self, ui: &mut VisualTestContext) {
        self.root
            .update(ui, |root, cx| root.actions(cx).openDrawer("test".into()));
        ui.run_until_parked();
    }

    fn open(&self, ui: &VisualTestContext) -> bool {
        self.root.read_with(ui, |root, _| root.projection().open())
    }

    fn snap_point(&self, ui: &VisualTestContext) -> f64 {
        self.content
            .read_with(ui, |content, _| content.projection().snapPoint())
    }
}

fn window(side: &str, cx: &mut TestAppContext) -> (Drawer, VisualTestContext) {
    let drawer = cx.update(|app| drawer(side, app));
    let page = drawer.root.clone().into();
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(page)
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (drawer, ui)
}

fn after(ui: &mut VisualTestContext, ms: u64) {
    ui.executor().advance_clock(Duration::from_millis(ms));
    ui.update(|window, _| window.refresh());
    ui.run_until_parked();
}

/// The left, the top, the width and the height of the panel, if it is painted.
fn panel(ui: &mut VisualTestContext) -> Option<[f32; 4]> {
    let red = rgb(0xff0000).into();
    let quads = ui.update(|window, _| window.painted_quads());
    let quad = quads
        .iter()
        .find(|quad| quad.background.as_solid() == Some(red))?;
    let (at, size) = (quad.bounds.origin, quad.bounds.size);
    let scale = ui.update(|window, _| window.scale_factor());
    Some([at.x, at.y, size.width, size.height].map(|side| side.as_f32() / scale))
}

#[track_caller]
fn near(is: Option<[f32; 4]>, to: [f32; 4]) {
    let is = is.unwrap();
    let close = is.iter().zip(to).all(|(is, to)| (is - to).abs() < 1.1);
    assert!(close, "{is:?} instead of {to:?}");
}

fn room(ui: &mut VisualTestContext) -> [f32; 2] {
    let size = ui.update(|window, _| window.viewport_size());
    [size.width, size.height].map(f32::from)
}

fn drag(ui: &mut VisualTestContext, from: Point<Pixels>, ways: &[f32]) -> Point<Pixels> {
    let mut at = from;
    for way in ways {
        at = point(from.x, from.y + px(*way));
        ui.simulate_mouse_move(at, MouseButton::Left, Modifiers::default());
        after(ui, 100);
    }
    at
}

#[gpui::test]
fn it_comes_in_from_the_edge_that_it_lies_on(cx: &mut TestAppContext) {
    for side in ["bottom", "top", "left", "right"] {
        let (drawer, mut ui) = window(side, cx);
        assert_eq!(panel(&mut ui), None);
        drawer.show(&mut ui);
        let [width, height] = room(&mut ui);
        let ([x, y, w, h], out) = match side {
            "bottom" => ([8., height / 2., width - 16., height / 2. - 8.], [0., 1.]),
            "top" => ([8., 8., width - 16., height / 2. - 8.], [0., -1.]),
            "left" => ([8., 8., width / 2. - 8., height - 16.], [-1., 0.]),
            _ => ([width / 2., 8., width / 2. - 8., height - 16.], [1., 0.]),
        };
        after(&mut ui, 60);
        let [left, top, ..] = panel(&mut ui).unwrap();
        let way = [(left - x) / w * out[0], (top - y) / h * out[1]];
        assert!(way.iter().any(|way| (0.02..0.98).contains(way)), "{way:?}");
        after(&mut ui, 1000);
        near(panel(&mut ui), [x, y, w, h]);
        ui.update(|window, _| window.remove_window());
    }
}

#[gpui::test]
fn a_hand_moves_it_and_a_spring_ends_the_way(cx: &mut TestAppContext) {
    let (drawer, mut ui) = window("bottom", cx);
    drawer.show(&mut ui);
    after(&mut ui, 1000);
    let [width, height] = room(&mut ui);
    let grip = ui.debug_bounds("grip").unwrap().center();
    ui.simulate_mouse_down(grip, MouseButton::Left, Modifiers::default());
    let (up, share) = (height * 0.1, 0.6);
    let at = drag(&mut ui, grip, &[-up]);
    // It keeps 8 px to the edge at half of the window, and none where it fills it.
    let gap = 8. * (1. - share) / 0.5;
    let held = |share: f32, gap: f32| {
        let size = share * height - gap;
        [gap, height - gap - size, width - 2. * gap, size]
    };
    near(panel(&mut ui), held(share, gap));
    ui.simulate_mouse_up(at, MouseButton::Left, Modifiers::default());
    after(&mut ui, 60);
    let [_, top, ..] = panel(&mut ui).unwrap();
    assert!(top > height * 0.41 && top < height * 0.49, "{top}");
    after(&mut ui, 2000);
    near(panel(&mut ui), held(0.5, 8.));
    assert_eq!(drawer.snap_point(&ui), 0.5);

    ui.simulate_mouse_down(grip, MouseButton::Left, Modifiers::default());
    let at = drag(&mut ui, grip, &[-up, -height * 0.4]);
    ui.simulate_mouse_up(at, MouseButton::Left, Modifiers::default());
    after(&mut ui, 2000);
    near(panel(&mut ui), [0., 0., width, height]);
    assert_eq!(drawer.snap_point(&ui), 1.);
    assert!(drawer.open(&ui));
}

#[gpui::test]
fn it_leaves_from_the_hand(cx: &mut TestAppContext) {
    let (drawer, mut ui) = window("bottom", cx);
    drawer.show(&mut ui);
    after(&mut ui, 1000);
    let [width, height] = room(&mut ui);
    let grip = ui.debug_bounds("grip").unwrap().center();
    ui.simulate_mouse_down(grip, MouseButton::Left, Modifiers::default());
    let at = drag(&mut ui, grip, &[height * 0.1, height * 0.35]);
    // Below its lowest place it keeps its size and goes beyond the edge.
    let size = height / 2. - 8.;
    near(panel(&mut ui), [8., height * 0.85, width - 16., size]);
    ui.simulate_mouse_up(at, MouseButton::Left, Modifiers::default());
    ui.run_until_parked();
    assert!(!drawer.open(&ui));
    after(&mut ui, 40);
    let [_, top, ..] = panel(&mut ui).unwrap();
    assert!(top > height * 0.85 && top < height, "{top}");
    after(&mut ui, 2000);
    assert_eq!(panel(&mut ui), None);
}
