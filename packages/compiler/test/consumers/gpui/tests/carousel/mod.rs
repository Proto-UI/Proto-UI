//! The official Carousel: a hand, the wheel and the keys lead its viewport to a Slide.
use generated_gpui_consumer::separate_modules::{
    CarouselRoot::{self as root, PartSignal},
    CarouselSlide as slide, CarouselViewport as viewport,
};
use gpui::{
    AnyView, Context, Entity, Modifiers, MouseButton, ScrollDelta, ScrollEvent, StyleRefinement,
    TestAppContext, VisualTestContext, Window, div, point, prelude::*, px,
};
use std::{cell::RefCell, rc::Rc, time::Duration};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

struct Carousel {
    root: Entity<root::Part>,
    viewport: Entity<viewport::Part>,
    asked: Rc<RefCell<Vec<f64>>>,
}

/// Five Slides of 300 x 100 in a viewport that shows one.
fn carousel(props: root::PartProps, cx: &mut TestAppContext) -> (Carousel, VisualTestContext) {
    let asked = Rc::new(RefCell::new(Vec::new()));
    let log = asked.clone();
    let (root, viewport) = cx.update(|app| {
        let scope = root::ContextScope::new(|_, _| {});
        let root = root::Part::mount(props, &scope, app).ok().unwrap();
        let around = root.read(app).child_scope();
        let scope = viewport::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let viewport = viewport::Part::mount(Default::default(), &scope, app).ok().unwrap();
        let around = viewport.read(app).child_scope();
        let scope = slide::ContextScope::new(|_, _| {}).with_shared(around.shared());
        let slides: Vec<_> = (0..5)
            .map(|_| {
                let slide = slide::Part::mount(Default::default(), &scope, app).ok().unwrap();
                slide.update(app, |slide, cx| {
                    slide.set_content(|_, _| div().w(px(300.)).h(px(100.)).into_any_element(), cx)
                });
                slide
            })
            .collect();
        viewport.update(app, |viewport, cx| {
            let size = |_: &_, style: &mut StyleRefinement| {
                style.size.width = Some(px(300.).into());
                style.size.height = Some(px(100.).into());
            };
            viewport.set_style_projection(size, cx);
            let row = move |_: &mut Window, _: &mut gpui::App| {
                let row = div().flex().flex_none().w(px(1500.));
                row.children(slides.clone()).into_any_element()
            };
            viewport.set_content(row, cx)
        });
        let shown = viewport.clone();
        root.update(app, |root, cx| {
            root.set_content(move |_, _| shown.clone().into_any_element(), cx)
        });
        app.subscribe(&root, move |_, signal, _| {
            let PartSignal::indexChange(change) = signal;
            log.borrow_mut().push(change.index);
        })
        .detach();
        (root, viewport)
    });
    let view = root.clone().into();
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Page(view)
    });
    let ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    (Carousel { root, viewport, asked }, ui)
}

impl Carousel {
    /// Where the viewport is and which index the Root holds, after the frames of `millis`.
    fn after(&self, millis: u64, ui: &mut VisualTestContext) -> (f32, f64) {
        for _ in 0..millis / 10 {
            ui.executor().advance_clock(Duration::from_millis(10));
            ui.update(|window, app| window.simulate_next_frame(app));
            ui.run_until_parked();
        }
        let left = self.viewport.read_with(ui, |part, _| part.scroll_handle().offset().x);
        (-left.as_f32(), self.root.read_with(ui, |root, _| root.projection().index()))
    }
    fn drag(&self, ui: &mut VisualTestContext) {
        let (left, keys) = (MouseButton::Left, Modifiers::default());
        ui.simulate_mouse_down(point(px(250.), px(50.)), left, keys);
        ui.simulate_mouse_move(point(px(200.), px(50.)), left, keys);
        ui.simulate_mouse_move(point(px(50.), px(50.)), left, keys);
        ui.run_until_parked();
    }
    fn release(&self, ui: &mut VisualTestContext) {
        ui.simulate_mouse_up(point(px(50.), px(50.)), MouseButton::Left, Modifiers::default());
        ui.run_until_parked();
    }
    fn asked(&self) -> Vec<f64> {
        self.asked.take()
    }
}

#[gpui::test]
fn a_hand_the_wheel_and_the_keys_lead_it_to_a_slide(cx: &mut TestAppContext) {
    let (carousel, mut ui) = carousel(Default::default(), cx);
    let ui = &mut ui;
    assert_eq!(carousel.after(200, ui), (0., 0.));
    assert_eq!(carousel.root.read_with(ui, |root, _| root.projection().maxIndex()), 4.);
    carousel.drag(ui);
    assert_eq!(carousel.after(0, ui), (200., 0.));
    assert!(carousel.asked().is_empty());
    carousel.release(ui);
    assert_eq!(carousel.after(600, ui), (300., 1.));
    assert_eq!(carousel.asked(), [1.]);

    ui.simulate_keystrokes("right");
    assert_eq!(carousel.after(300, ui), (600., 2.));
    ui.simulate_keystrokes("end");
    assert_eq!(carousel.after(300, ui), (1200., 4.));
    ui.simulate_event(ScrollEvent {
        position: point(px(50.), px(50.)),
        delta: ScrollDelta::Pixels(point(px(400.), px(0.))),
        ..Default::default()
    });
    assert_eq!(carousel.after(600, ui), (900., 3.));
    assert_eq!(carousel.asked(), [2., 4., 3.]);
}

#[gpui::test]
fn an_owner_that_keeps_its_index_brings_the_place_back(cx: &mut TestAppContext) {
    let mut props = root::PartProps::new();
    props.index = Some(2.);
    let (carousel, mut ui) = carousel(props, cx);
    let ui = &mut ui;
    assert_eq!(carousel.after(200, ui), (600., 2.));
    carousel.drag(ui);
    assert_eq!(carousel.after(0, ui), (800., 2.));
    carousel.release(ui);
    assert_eq!(carousel.after(600, ui), (600., 2.));
    assert_eq!(carousel.asked(), [3.]);
}
