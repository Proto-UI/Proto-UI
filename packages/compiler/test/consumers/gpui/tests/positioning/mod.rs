//! A panel at a point of the window: beside it, centred, kept inside, and on the other side.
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
fn a_panel_stands_beside_its_point_and_flips_or_stays_inside_at_the_edges(cx: &mut TestAppContext) {
    for portal in [false, true] {
        for (side, align, (x, y), place) in [
            ("bottom", "center", (800., 40.), (650., 50.)),
            ("bottom", "center", (1580., 40.), (1296., 50.)),
            ("bottom", "center", (700., 850.), (550., 640.)),
            ("bottom", "start", (100., 40.), (100., 50.)),
            ("top", "end", (800., 40.), (500., 50.)),
            ("right", "start", (1500., 100.), (1190., 100.)),
            ("left", "center", (500., 20.), (190., 4.)),
        ] {
            let bounds = shown(
                cx,
                PlacedProps {
                    side: side.into(),
                    align: align.into(),
                    x,
                    y,
                    portal,
                },
            );
            let place = Bounds::new(point(px(place.0), px(place.1)), size(px(300.), px(200.)));
            assert_eq!(bounds, place, "{x} {y} portal {portal}");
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
        padding: 6.,
        surface: Surface::of(&style),
        deferred: false,
    };
    let own = size(px(300.), px(200.));
    for (x, y, tip) in [
        (800., 40., true),
        (1580., 40., true),
        (700., 850., true),
        (1598., 40., false),
    ] {
        let position = Position {
            side: Side::Bottom,
            align: Align::Center,
            x,
            y,
            side_offset: 10.,
            align_offset: 0.,
            avoid_collisions: true,
            collision_padding: 4.,
        };
        let (origin, side) = position.place(own, size(px(1600.), px(900.))).unwrap();
        let shape = arrow.shape(&position, side, Bounds::new(origin, own), px(16.));
        assert_eq!(shape.is_some(), tip, "{x} {y}");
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
            shape.fill[1].y,
            if below {
                origin.y + px(2.)
            } else {
                origin.y + own.height
            }
        );
    }
}
