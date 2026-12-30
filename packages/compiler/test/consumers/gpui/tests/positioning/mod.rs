//! A panel at a point or a box of the window: beside it, aligned, kept inside, and on the other side.
use generated_gpui_consumer::placed::{Placed, PlacedProps};
use gpui::{
    Bounds, Context, Entity, Pixels, StyleRefinement, TestAppContext, VisualTestContext, Window,
    div, point, prelude::*, px, size,
};
use proto_ui_gpui_support::positioning::{Align, Arrow, Position, Side, Surface};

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
            anchor_width: width,
            anchor_height: height,
            side_offset: 10.,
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
