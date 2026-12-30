//! A panel at a point of the window: beside it, centred, kept inside, and on the other side.
use generated_gpui_consumer::placed::{Placed, PlacedAlign, PlacedProps, PlacedSide};
use gpui::{div, point, prelude::*, px, size, Bounds, Context, Entity, Pixels, TestAppContext, VisualTestContext, Window};

struct Page(Entity<Placed>);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // The place of the panel does not depend on the part around it.
        div().size_full().pl(px(70.)).pt(px(30.)).child(div().relative().child(self.0.clone()))
    }
}

fn shown(cx: &mut TestAppContext, props: PlacedProps) -> Bounds<Pixels> {
    let window = cx.open_window(size(px(1600.), px(900.)), |_, cx| {
        let panel = cx.new(|_| Placed::new(props, |_, _| {}).with_content(|_, _| {
            div().debug_selector(|| "panel".into()).w(px(300.)).h(px(200.)).into_any_element()
        }));
        Page(panel)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    ui.debug_bounds("panel").expect("the panel is drawn")
}

#[gpui::test]
fn a_panel_stands_beside_its_point_and_flips_or_stays_inside_at_the_edges(cx: &mut TestAppContext) {
    use {PlacedAlign as A, PlacedSide as S};
    for portal in [false, true] {
        for (side, align, (x, y), place) in [
            (S::Bottom, A::Center, (800., 40.), (650., 50.)),
            (S::Bottom, A::Center, (1580., 40.), (1296., 50.)),
            (S::Bottom, A::Center, (700., 850.), (550., 640.)),
            (S::Bottom, A::Start, (100., 40.), (100., 50.)),
            (S::Top, A::End, (800., 40.), (500., 50.)),
            (S::Right, A::Start, (1500., 100.), (1190., 100.)),
            (S::Left, A::Center, (500., 20.), (190., 4.)),
        ] {
            let bounds = shown(cx, PlacedProps { side, align, x, y, portal });
            assert_eq!(bounds.origin, point(px(place.0), px(place.1)), "{x} {y} portal {portal}");
            assert_eq!(bounds.size, size(px(300.), px(200.)));
        }
    }
}
