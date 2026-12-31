//! A decoration is drawn by its own rules, behind the content, and takes no place from it.
use generated_gpui_consumer::separate_modules::{GlassSliderTrack, SliderRoot};
use gpui::{
    AnyView, Context, Hsla, Position, TestAppContext, VisualTestContext, Window, div, point,
    prelude::*, px, rgb, size,
};

const RAIL: u32 = 0x123456;

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let page = div().flex().flex_col().w(px(237.)).h(px(60.));
        page.child(self.0.clone())
    }
}

#[gpui::test]
fn the_rail_reaches_past_its_track_and_moves_no_content(cx: &mut TestAppContext) {
    let scope = SliderRoot::ContextScope::new(|_, _| {});
    let mount = |app: &mut gpui::App| SliderRoot::Part::mount(Default::default(), &scope, app);
    let root = cx.update(mount).ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    // The application gives the tokens their meaning.
    let scope = GlassSliderTrack::ContextScope::new(|token, style| match token {
        "h-1.5" => style.size.height = Some(px(6.).into()),
        "mt-[13px]" => style.margin.top = Some(px(13.).into()),
        "mx-[18.5px]" => {
            style.margin.left = Some(px(18.5).into());
            style.margin.right = Some(px(18.5).into());
        }
        "absolute" => style.position = Some(Position::Absolute),
        "top-0" => style.inset.top = Some(px(0.).into()),
        "bottom-0" => style.inset.bottom = Some(px(0.).into()),
        "left-[-18.5px]" => style.inset.left = Some(px(-18.5).into()),
        "right-[-18.5px]" => style.inset.right = Some(px(-18.5).into()),
        "bg-slider-track" => style.background = Some(rgb(RAIL).into()),
        _ => {}
    });
    let scope = scope.with_shared(around.shared());
    let mount =
        |app: &mut gpui::App| GlassSliderTrack::Part::mount(Default::default(), &scope, app);
    let track = cx.update(mount).ok().unwrap();
    track.update(cx, |track, cx| {
        let content = |_: &mut Window, _: &mut gpui::App| {
            let mark = div().debug_selector(|| "content".into());
            mark.size(px(6.)).into_any_element()
        };
        track.set_content(content, cx)
    });
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| track.clone().into_any_element();
        root.set_content(draw, cx)
    });
    let window = cx.add_window(|_, _| Page(root.into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let content = ui.debug_bounds("content").unwrap();
    assert_eq!(content.origin, point(px(18.5), px(13.)));
    ui.update(|window, _| {
        let color = Some(Hsla::from(rgb(RAIL)));
        let quads = window.painted_quads();
        let rails: Vec<_> = quads
            .iter()
            .filter(|quad| quad.background.as_solid() == color)
            .collect();
        assert_eq!(rails.len(), 1);
        let scale = window.scale_factor();
        assert_eq!(rails[0].bounds.origin, point(px(0.), px(13.)).scale(scale));
        assert_eq!(rails[0].bounds.size, size(px(237.), px(6.)).scale(scale));
    });
}
