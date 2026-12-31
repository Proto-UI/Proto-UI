//! A panel at a point or a box of the window: beside it, aligned, kept inside, and on the other side.
use generated_gpui_consumer::{
    placed::{Placed, PlacedProps},
    separate_modules::{
        Bubble::{self as root, Bubble},
        Panel::{self as panel, Panel},
        Pin::{self as pin, Pin},
    },
};
use gpui::{
    Bounds, Context, Entity, Modifiers, Pixels, StyleRefinement, TestAppContext, VisualTestContext,
    Window, div, point, prelude::*, px, size,
};
use proto_ui_gpui_support::positioning::{Align, Arrow, Position, Side, Surface};
use std::{cell::Cell, rc::Rc};

struct Page(Entity<Placed>);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // The place of the panel does not depend on the part around it.
        div()
            .size_full()
            .pl(px(70.))
            .pt(px(30.))
            .child(div().relative().child(self.0.clone()))
    }
}

fn shown(cx: &mut TestAppContext, props: PlacedProps) -> Bounds<Pixels> {
    let window = cx.open_window(size(px(1600.), px(900.)), |_, cx| {
        let panel = cx.new(|_| {
            Placed::new(props, |_, _| {}).with_content(|_, _| {
                div()
                    .debug_selector(|| "panel".into())
                    .w(px(300.))
                    .h(px(200.))
                    .into_any_element()
            })
        });
        Page(panel)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    ui.debug_bounds("panel").expect("the panel is drawn")
}

#[gpui::test]
fn a_panel_stands_beside_its_anchor_and_flips_or_stays_inside_at_the_edges(
    cx: &mut TestAppContext,
) {
    for portal in [false, true] {
        for (side, align, (x, y, width, height), place) in [
            ("bottom", "center", (800., 40., 0., 0.), (650., 50.)),
            ("bottom", "center", (1580., 40., 0., 0.), (1296., 50.)),
            ("bottom", "center", (700., 850., 0., 0.), (550., 640.)),
            ("bottom", "start", (100., 40., 0., 0.), (100., 50.)),
            ("top", "end", (800., 40., 0., 0.), (500., 50.)),
            ("right", "start", (1500., 100., 0., 0.), (1190., 100.)),
            ("left", "center", (500., 20., 0., 0.), (190., 4.)),
            ("bottom", "start", (100., 40., 80., 30.), (100., 80.)),
            ("bottom", "start", (100., 700., 80., 30.), (100., 490.)),
            ("bottom", "center", (800., 40., 100., 20.), (700., 70.)),
            ("top", "end", (800., 400., 100., 20.), (600., 190.)),
            ("right", "start", (1300., 100., 120., 28.), (990., 100.)),
            ("right", "start", (200., 850., 120., 28.), (330., 696.)),
            ("left", "center", (500., 100., 100., 60.), (190., 30.)),
        ] {
            let bounds = shown(
                cx,
                PlacedProps {
                    side: side.into(),
                    align: align.into(),
                    x,
                    y,
                    width,
                    height,
                    portal,
                },
            );
            let place = Bounds::new(point(px(place.0), px(place.1)), size(px(300.), px(200.)));
            assert_eq!(bounds, place, "{x} {y} {width} {height} portal {portal}");
        }
    }
}

#[gpui::test]
fn a_surface_over_its_anchor_starts_at_the_edge_with_more_room(_: &mut TestAppContext) {
    let own = size(px(300.), px(200.));
    for (side, x, y, place) in [
        (Side::Bottom, 100., 100., (100., 100.)),
        // Up there is more room, though the surface fits below too.
        (Side::Bottom, 100., 600., (100., 430.)),
        (Side::Right, 100., 100., (100., 100.)),
        (Side::Right, 1200., 100., (980., 100.)),
    ] {
        let position = Position {
            side,
            align: Align::Start,
            x,
            y,
            at_point: true,
            anchor_width: 80.,
            anchor_height: 30.,
            side_offset: 10.,
            over_anchor: true,
            align_offset: 0.,
            avoid_collisions: true,
            collision_padding: 4.,
        };
        let (origin, _) = position.place(own, size(px(1600.), px(900.))).unwrap();
        let place = point(px(place.0), px(place.1));
        assert_eq!(origin, place, "{side:?} {x} {y}");
    }
}

#[gpui::test]
fn the_arrow_points_at_the_anchor_or_stays_away_from_the_corners(_: &mut TestAppContext) {
    let mut style = StyleRefinement::default();
    style.border_widths.top = Some(px(2.).into());
    let arrow = Arrow {
        width: 20.,
        height: 10.,
        radius: 0.,
        padding: 6.,
        surface: Surface::of(&style),
        deferred: false,
    };
    let own = size(px(300.), px(200.));
    // The last anchors are a box of 100 by 20, whose corner is half of it before the tip.
    for (x, y, width, height, tip) in [
        (800., 40., 0., 0., true),
        (1580., 40., 0., 0., true),
        (700., 850., 0., 0., true),
        (1598., 40., 0., 0., false),
        (800., 40., 100., 20., true),
        (700., 850., 100., 20., true),
        (1548., 40., 100., 20., true),
        (1598., 40., 100., 20., false),
    ] {
        let position = Position {
            side: Side::Bottom,
            align: Align::Center,
            x: x - width / 2.,
            y: if y < 450. { y - height } else { y },
            at_point: true,
            anchor_width: width,
            anchor_height: height,
            side_offset: 10.,
            over_anchor: false,
            align_offset: 0.,
            avoid_collisions: true,
            collision_padding: 4.,
        };
        let (origin, side) = position.place(own, size(px(1600.), px(900.))).unwrap();
        let shape = arrow.shape(&position, side, Bounds::new(origin, own), px(16.));
        assert_eq!(shape.is_some(), tip, "{x} {y} {width}");
        let Some(shape) = shape else { continue };
        assert_eq!(
            shape.border[0],
            point(px(x as f32), px(y as f32)),
            "the tip is at the anchor"
        );
        // The sides are as thick as the border, and the inside covers the border at the base.
        let below = side == Side::Bottom;
        let inside = if below { 40. + 8f32.sqrt() } else { 850. };
        assert!((shape.fill[0].y - px(inside)).abs() < px(0.01));
        assert_eq!(
            shape.fill[shape.fill.len() / 2 - 1].y,
            if below {
                origin.y + px(2.)
            } else {
                origin.y + own.height
            }
        );
    }
}

/// The pin is 80 by 30 at 100, `top`. The panel is 60 by 40.
fn bubble(
    cx: &mut TestAppContext,
    top: &Rc<Cell<f32>>,
    portal: bool,
    pin_first: bool,
    pinned: bool,
) -> (Entity<Bubble>, Entity<Panel>, VisualTestContext) {
    let scope = root::ContextScope::default();
    let mount = |app: &mut gpui::App| Bubble::mount(root::BubbleProps::new(), &scope, app);
    let bubble = cx.update(mount).ok().unwrap();
    let around = bubble.read_with(cx, |bubble, _| bubble.child_scope());
    let scope = pin::ContextScope::default().with_shared(around.shared());
    let pin = cx
        .update(|app| Pin::mount(pin::PinProps::new(), &scope, app))
        .ok()
        .unwrap();
    let scope = panel::ContextScope::default().with_shared(around.shared());
    let props = panel::PanelProps {
        portal,
        ..Default::default()
    };
    let panel = cx
        .update(|app| Panel::mount(props, &scope, app))
        .ok()
        .unwrap();
    pin.update(cx, |pin, cx| {
        pin.set_content(|_, _| div().w(px(80.)).h(px(30.)).into_any_element(), cx)
    });
    let content = |_: &mut Window, _: &mut gpui::App| {
        let panel = div().debug_selector(|| "bubble".into());
        panel.w(px(60.)).h(px(40.)).into_any_element()
    };
    panel.update(cx, |panel, cx| panel.set_content(content, cx));
    let top = top.clone();
    let shown = panel.clone();
    bubble.update(cx, |bubble, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let place = div().absolute().left(px(100.)).top(px(top.get()));
            let pin = pinned.then(|| place.child(pin.clone()));
            let page = div().size_full();
            let page = if pin_first {
                page.children(pin).child(panel.clone())
            } else {
                page.child(panel.clone()).children(pin)
            };
            page.into_any_element()
        };
        bubble.set_content(draw, cx)
    });
    let view = bubble.clone();
    let window = cx.open_window(size(px(900.), px(600.)), |_, _| Around(view));
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (bubble, shown, ui)
}

struct Around(Entity<Bubble>);

impl Render for Around {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

#[gpui::test]
fn a_panel_follows_a_part_of_its_family(cx: &mut TestAppContext) {
    for portal in [false, true] {
        for pin_first in [false, true] {
            let top = Rc::new(Cell::new(50.));
            let (bubble, _, mut ui) = bubble(cx, &top, portal, pin_first, true);
            let mut place = || {
                ui.debug_bounds("bubble")
                    .expect("the panel is drawn")
                    .origin
            };
            assert_eq!(place(), point(px(100.), px(90.)), "{portal} {pin_first}");
            // The panel hears nothing of this move, and then the room below is too small.
            for (to, expected) in [(200., 240.), (540., 490.)] {
                top.set(to);
                bubble.update(cx, |_, cx| cx.notify());
                cx.run_until_parked();
                assert_eq!(
                    place(),
                    point(px(100.), px(expected)),
                    "{portal} {pin_first}"
                );
            }
        }
        let (_, _, mut ui) = bubble(cx, &Rc::new(Cell::new(50.)), portal, true, false);
        let place = ui
            .debug_bounds("bubble")
            .expect("the panel is drawn")
            .origin;
        assert_eq!(
            place,
            point(px(0.), px(0.)),
            "without a pin it stays in its layout"
        );
    }
}

/// A menu that opens at the pointer or at its trigger changes between both while it is open.
#[gpui::test]
fn a_panel_stands_at_a_point_or_at_its_part(cx: &mut TestAppContext) {
    let (_, panel, mut ui) = bubble(cx, &Rc::new(Cell::new(50.)), true, true, true);
    for (at_point, place) in [
        (true, point(px(300.), px(210.))),
        (false, point(px(100.), px(90.))),
    ] {
        let props = panel::PanelProps {
            x: 300.,
            y: 200.,
            atPoint: at_point,
            ..Default::default()
        };
        panel.update(&mut ui, |panel, cx| panel.set_props(props, cx));
        ui.run_until_parked();
        let bounds = ui.debug_bounds("bubble").expect("the panel is drawn");
        assert_eq!(bounds.origin, place, "at the point: {at_point}");
    }
}

/// The pin is at 100, 50 and the panel at 100, 90. A press and Escape say what they closed.
#[gpui::test]
fn a_press_outside_and_escape_close_the_layer_on_top(cx: &mut TestAppContext) {
    for portal in [false, true] {
        let (_, panel, mut ui) = bubble(cx, &Rc::new(Cell::new(50.)), portal, true, true);
        let press = |ui: &mut VisualTestContext, x: f32, y: f32| {
            ui.simulate_click(point(px(x), px(y)), Modifiers::default());
            ui.run_until_parked();
        };
        let closed = |ui: &VisualTestContext| {
            panel.read_with(ui, |panel, _| panel.projection().closed().to_owned())
        };
        press(&mut ui, 120., 100.);
        press(&mut ui, 120., 60.);
        assert_eq!(closed(&ui), "", "the panel and its pin are inside");
        press(&mut ui, 400., 400.);
        assert_eq!(closed(&ui), "outside.press ");
        // Nothing has the focus.
        ui.simulate_keystrokes("escape");
        assert_eq!(closed(&ui), "outside.press escape ");
        let set = |ui: &mut VisualTestContext, open, closable| {
            let props = panel::PanelProps {
                portal,
                open,
                closable,
                ..Default::default()
            };
            panel.update(ui, |panel, cx| panel.set_props(props, cx));
            ui.run_until_parked();
        };
        set(&mut ui, true, false);
        press(&mut ui, 400., 400.);
        assert_eq!(closed(&ui), "outside.press escape ");
        set(&mut ui, false, true);
        press(&mut ui, 400., 400.);
        ui.simulate_keystrokes("escape");
        assert_eq!(
            closed(&ui),
            "outside.press escape ",
            "a closed layer hears nothing"
        );
    }
}

/// A second bubble in the panel, below its own pin at 100, 150, so far outside the first panel.
#[gpui::test]
fn a_layer_inside_another_is_asked_first(cx: &mut TestAppContext) {
    let (_, outer, _) = bubble(cx, &Rc::new(Cell::new(50.)), true, true, true);
    let (inner_root, inner, _) = bubble(cx, &Rc::new(Cell::new(150.)), true, true, true);
    let content = move |_: &mut Window, _: &mut gpui::App| {
        let place = div().w(px(60.)).h(px(40.));
        place.child(inner_root.clone()).into_any_element()
    };
    outer.update(cx, |outer, cx| outer.set_content(content, cx));
    let view = cx.update(|cx| cx.windows()[0]);
    let mut ui = VisualTestContext::from_window(view, cx);
    ui.run_until_parked();
    let closed = |ui: &VisualTestContext, panel: &Entity<Panel>| {
        panel.read_with(ui, |panel, _| panel.projection().closed().to_owned())
    };
    let at = ui.debug_bounds("bubble").expect("the inner panel is drawn");
    ui.simulate_click(at.center(), Modifiers::default());
    ui.simulate_click(point(px(700.), px(500.)), Modifiers::default());
    ui.simulate_keystrokes("escape");
    assert_eq!(closed(&ui, &inner), "outside.press escape ");
    assert_eq!(closed(&ui, &outer), "", "the inner layer is still open");
    let props = panel::PanelProps {
        open: false,
        ..Default::default()
    };
    inner.update(&mut ui, |inner, cx| inner.set_props(props, cx));
    ui.run_until_parked();
    ui.simulate_keystrokes("escape");
    assert_eq!(closed(&ui, &outer), "escape ");
}
