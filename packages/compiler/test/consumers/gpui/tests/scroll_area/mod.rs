//! The official Scroll Area: its thumbs show where the surface is, and a hand on one scrolls it.
use generated_gpui_consumer::separate_modules::{
    ShadcnScrollRoot, ShadcnScrollScrollbar, ShadcnScrollThumb, ShadcnScrollViewport,
};
use gpui::{
    AnyElement, AnyView, App, Context, Modifiers, MouseButton, Pixels, ScrollHandle, Size,
    StyleRefinement, Styled, TestAppContext, VisualTestContext, Window, div, point, prelude::*, px,
    size,
};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(200.)).h(px(100.)).child(self.0.clone())
    }
}

/// The tokens that place the parts. The inset at the end of a track is left to the scrollbars.
fn resolve(token: &str, style: &mut StyleRefinement) {
    let style = Styling(style);
    match token {
        "absolute" => style.absolute(),
        "relative" => style.relative(),
        "flex" => style.flex(),
        "flex-col" => style.flex_col(),
        "top-0" => style.top_0(),
        "right-0" => style.right_0(),
        "bottom-0" => style.bottom_0(),
        "left-0" => style.left_0(),
        "p-px" => style.p(px(1.)),
        "w-2.5" => style.w(px(10.)),
        "h-2.5" => style.h(px(10.)),
        "h-full" | "h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))]" => style.h_full(),
        "w-full" | "w-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))]" => style.w_full(),
        _ => style,
    };
}

struct Styling<'a>(&'a mut StyleRefinement);

impl Styled for Styling<'_> {
    fn style(&mut self) -> &mut StyleRefinement {
        self.0
    }
}

fn marked(name: &'static str) -> gpui::Div {
    div().size_full().debug_selector(move || name.into())
}

/// A surface of 200 x 100 px, with a scrollbar for each orientation in front of or behind it.
fn area(
    content: Size<Pixels>,
    bars: &[&'static str],
    bars_first: bool,
    cx: &mut TestAppContext,
) -> (ScrollHandle, VisualTestContext) {
    let (root, scroll) = cx.update(|app| {
        let scope = ShadcnScrollRoot::ContextScope::new(resolve);
        let root = ShadcnScrollRoot::Part::mount(Default::default(), &scope, app);
        let root = root.ok().unwrap();
        let around = root.read(app).child_scope();
        let scope = ShadcnScrollViewport::ContextScope::new(resolve).with_shared(around.shared());
        let viewport = ShadcnScrollViewport::Part::mount(Default::default(), &scope, app);
        let viewport = viewport.ok().unwrap();
        viewport.update(app, |viewport, cx| {
            let inner = move |_: &mut Window, _: &mut App| {
                div()
                    .flex_none()
                    .w(content.width)
                    .h(content.height)
                    .into_any_element()
            };
            viewport.set_content(inner, cx)
        });
        let scroll = viewport.read(app).scroll_handle();
        let bars: Vec<_> = bars
            .iter()
            .map(|orientation| {
                let scope =
                    ShadcnScrollScrollbar::ContextScope::new(resolve).with_shared(around.shared());
                let props = ShadcnScrollScrollbar::PartProps {
                    orientation: Some(Some(orientation.to_string())),
                    ..Default::default()
                };
                let bar = ShadcnScrollScrollbar::Part::mount(props, &scope, app);
                let bar = bar.ok().unwrap();
                let scope =
                    ShadcnScrollThumb::ContextScope::new(resolve).with_shared(around.shared());
                let thumb = ShadcnScrollThumb::Part::mount(Default::default(), &scope, app);
                let thumb = thumb.ok().unwrap();
                let name = *orientation;
                thumb.update(app, |thumb, cx| {
                    let mark = move |_: &mut Window, _: &mut App| marked(name).into_any_element();
                    thumb.set_content(mark, cx)
                });
                bar.update(app, |bar, cx| {
                    bar.set_content(move |_, _| thumb.clone().into_any_element(), cx)
                });
                bar
            })
            .collect();
        root.update(app, |root, cx| {
            let parts = move |_: &mut Window, _: &mut App| -> AnyElement {
                let bars = || bars.iter().cloned();
                div()
                    .w(px(200.))
                    .h(px(100.))
                    .when(bars_first, |area| area.children(bars()))
                    .child(viewport.clone())
                    .when(!bars_first, |area| area.children(bars()))
                    .into_any_element()
            };
            root.set_content(parts, cx)
        });
        (root, scroll)
    });
    let view = root.into();
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(view)
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (scroll, ui)
}

/// Where a thumb begins on its axis and how long it is, in whole pixels.
fn thumb(name: &'static str, ui: &mut VisualTestContext) -> Option<(i32, i32)> {
    let bounds = ui.debug_bounds(name)?;
    let (start, long) = match name {
        "vertical" => (bounds.origin.y, bounds.size.height),
        _ => (bounds.origin.x, bounds.size.width),
    };
    Some((start.as_f32().round() as i32, long.as_f32().round() as i32))
}

#[gpui::test]
fn a_thumb_shows_where_the_surface_is_and_a_hand_leads_it(cx: &mut TestAppContext) {
    for bars_first in [true, false] {
        let content = size(px(200.), px(400.));
        let (scroll, mut ui) = area(content, &["vertical"], bars_first, cx);
        // The track is 100 px long with 1 px free at each end, and a quarter of the content shows.
        let (start, long) = thumb("vertical", &mut ui).expect("a thumb");
        assert_eq!((start, long), (1, 25), "{bars_first}");

        ui.simulate_event(gpui::ScrollWheelEvent {
            position: point(px(50.), px(50.)),
            delta: gpui::ScrollDelta::Pixels(point(px(0.), px(-150.))),
            ..Default::default()
        });
        ui.run_until_parked();
        assert_eq!(scroll.offset().y, px(-150.));
        assert_eq!(thumb("vertical", &mut ui), Some((38, 25)));

        // GPUI stacks in tree order, so a surface that comes later covers the scrollbar.
        if bars_first {
            continue;
        }

        // It keeps the place where it was taken, also away from the scrollbar, and stops at the end.
        let x = ui.debug_bounds("vertical").unwrap().center().x;
        ui.simulate_mouse_down(point(x, px(42.)), MouseButton::Left, Modifiers::default());
        ui.simulate_mouse_move(
            point(px(20.), px(5.)),
            MouseButton::Left,
            Modifiers::default(),
        );
        ui.run_until_parked();
        assert_eq!(
            (scroll.offset().y, thumb("vertical", &mut ui)),
            (px(0.), Some((1, 25)))
        );
        ui.simulate_mouse_move(
            point(px(20.), px(300.)),
            MouseButton::Left,
            Modifiers::default(),
        );
        ui.run_until_parked();
        assert_eq!(
            (scroll.offset().y, thumb("vertical", &mut ui)),
            (px(-300.), Some((75, 25)))
        );
        ui.simulate_mouse_up(
            point(px(20.), px(300.)),
            MouseButton::Left,
            Modifiers::default(),
        );
        ui.simulate_mouse_move(point(px(20.), px(5.)), None, Modifiers::default());
        ui.run_until_parked();
        assert_eq!(scroll.offset().y, px(-300.), "a released thumb stays");
    }
}

#[gpui::test]
fn two_scrollbars_leave_the_corner_and_a_thumb_without_a_way_is_absent(cx: &mut TestAppContext) {
    let both = ["vertical", "horizontal"];
    let (scroll, mut ui) = area(size(px(400.), px(200.)), &both, false, cx);
    scroll.set_offset(point(px(-200.), px(-100.)));
    ui.update(|window, _| window.refresh());
    ui.run_until_parked();
    // Each is 10 px thick, so 88 px and 188 px are free, and half of the content shows.
    assert_eq!(thumb("vertical", &mut ui), Some((45, 44)));
    assert_eq!(thumb("horizontal", &mut ui), Some((95, 94)));

    let (_, mut ui) = area(size(px(200.), px(400.)), &both, false, cx);
    assert!(thumb("vertical", &mut ui).is_some());
    assert_eq!(
        thumb("horizontal", &mut ui),
        None,
        "nothing to scroll across"
    );
}
