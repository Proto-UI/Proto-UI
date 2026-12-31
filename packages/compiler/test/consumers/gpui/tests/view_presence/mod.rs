//! Content that stays while it leaves: the phases, their clock and an official part that uses them.
use generated_gpui_consumer::{
    fade::{Fade, FadeProps, FadeSignal},
    separate_modules::{Falls, HoverCardContent, HoverCardRoot, HoverCardTrigger, Slides},
};
use gpui::{
    AnyView, Context, Entity, Modifiers, TestAppContext, VisualTestContext, Window, div, point,
    prelude::*, px,
};
use proto_ui_gpui_support::view_presence::{Interrupt, PresenceSample, Until, view_presence};
use std::{cell::RefCell, rc::Rc, time::Duration};

struct Page {
    fade: Entity<Fade>,
    shown: bool,
}

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let fade = self.shown.then(|| self.fade.clone());
        div().size_full().children(fade)
    }
}

#[gpui::test]
fn content_stays_until_its_phase_is_over(cx: &mut TestAppContext) {
    let props = |shown, ms| FadeProps {
        shown,
        ms,
        noise: 0.,
    };
    let fade = cx.new(|_| {
        Fade::new(props(false, 80.)).with_content(|_, _| {
            let content = div().debug_selector(|| "content".into());
            content.size(px(20.)).into_any_element()
        })
    });
    let phases = Rc::new(RefCell::new(Vec::new()));
    let (log, view) = (phases.clone(), fade.clone());
    let _heard = cx.update(|app| {
        app.subscribe(&fade, move |_, event: &FadeSignal, _| {
            let FadeSignal::changed(sample) = event;
            log.borrow_mut().push(sample.phase.clone());
        })
    });
    let page = cx.add_window(|_, _| Page {
        fade: view,
        shown: true,
    });
    let mut ui = VisualTestContext::from_window(page.into(), cx);
    ui.run_until_parked();
    // What the window heard since the last look, and whether the content is drawn.
    let look = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        let heard: Vec<String> = phases.borrow_mut().drain(..).collect();
        (heard.join(" "), ui.debug_bounds("content").is_some())
    };
    let is = |heard: &str, drawn| (heard.to_owned(), drawn);
    let set = |ui: &mut VisualTestContext, shown, ms| {
        fade.update(ui, |fade, cx| fade.set_props(props(shown, ms), cx));
    };
    let wait = |ui: &mut VisualTestContext, ms| {
        ui.executor().advance_clock(Duration::from_millis(ms));
    };
    assert_eq!(look(&mut ui), is("absent", false), "closed from the start");

    set(&mut ui, true, 80.);
    assert_eq!(look(&mut ui), is("mounting", true));
    wait(&mut ui, 79);
    assert_eq!(look(&mut ui), is("", true));
    wait(&mut ui, 1);
    assert_eq!(look(&mut ui), is("present", true));

    set(&mut ui, false, 80.);
    assert_eq!(look(&mut ui), is("unmounting", true));
    wait(&mut ui, 40);
    set(&mut ui, true, 80.);
    assert_eq!(look(&mut ui), is("mounting", true), "it turns back");
    wait(&mut ui, 60);
    assert_eq!(look(&mut ui), is("", true), "the clock of the exit is gone");
    wait(&mut ui, 20);
    assert_eq!(look(&mut ui), is("present", true));

    set(&mut ui, false, 80.);
    look(&mut ui);
    wait(&mut ui, 80);
    assert_eq!(look(&mut ui), is("absent", false));
    set(&mut ui, true, -1.);
    assert_eq!(look(&mut ui), is("present", true), "no time, no phase");

    // A window that no longer draws the part ends its phase without a word.
    set(&mut ui, false, 80.);
    look(&mut ui);
    let show = |ui: &mut VisualTestContext, shown| {
        page.update(ui, |page, _, cx| {
            page.shown = shown;
            cx.notify();
        })
        .unwrap()
    };
    show(&mut ui, false);
    ui.run_until_parked();
    wait(&mut ui, 200);
    assert_eq!(look(&mut ui), is("", false));
    show(&mut ui, true);
    assert_eq!(look(&mut ui), is("absent", false));
}

struct Held {
    shown: bool,
    interrupt: Interrupt,
    phases: Vec<&'static str>,
}

impl Held {
    fn heard(&mut self, _: &mut Context<Self>, sample: PresenceSample) {
        self.phases.push(sample.phase);
    }
}

impl Render for Held {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let (owner, until) = (cx.weak_entity(), Until::Time(80.));
        let (shown, interrupt) = (self.shown, self.interrupt);
        view_presence(
            owner,
            shown,
            until,
            interrupt,
            Some(Self::heard),
            window,
            cx,
        );
        div()
    }
}

#[gpui::test]
fn a_new_target_waits_for_the_phase_or_ends_it(cx: &mut TestAppContext) {
    for (interrupt, turned, later) in [
        (Interrupt::Wait, "", "present unmounting"),
        (Interrupt::Immediate, "absent", ""),
    ] {
        let phases = Vec::new();
        let held = cx.add_window(|_, _| Held {
            shown: true,
            interrupt,
            phases,
        });
        let mut ui = VisualTestContext::from_window(held.into(), cx);
        let mut heard = |ui: &mut VisualTestContext| {
            ui.run_until_parked();
            held.update(ui, |held, _, _| std::mem::take(&mut held.phases).join(" "))
                .unwrap()
        };
        assert_eq!(heard(&mut ui), "mounting");
        ui.executor().advance_clock(Duration::from_millis(40));
        held.update(&mut ui, |held, _, cx| {
            held.shown = false;
            cx.notify();
        })
        .unwrap();
        assert_eq!(heard(&mut ui), turned);
        ui.executor().advance_clock(Duration::from_millis(40));
        assert_eq!(heard(&mut ui), later);
    }
}

struct Card(AnyView);

impl Render for Card {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

#[gpui::test]
fn a_hover_card_opens_beside_its_trigger_and_leaves_after_its_time(cx: &mut TestAppContext) {
    let props = HoverCardRoot::PartProps {
        openDelay: Some(Some(100.)),
        closeDelay: Some(Some(50.)),
        ..Default::default()
    };
    let scope = HoverCardRoot::ContextScope::new(|_, _| {});
    let root = cx.update(|app| HoverCardRoot::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = HoverCardTrigger::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let trigger = cx.update(|app| HoverCardTrigger::Part::mount(Default::default(), &scope, app));
    let trigger = trigger.ok().unwrap();
    let scope = HoverCardContent::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let props = HoverCardContent::PartProps {
        leaveDuration: Some(Some(200.)),
        ..Default::default()
    };
    let card = cx.update(|app| HoverCardContent::Part::mount(props, &scope, app));
    let card = card.ok().unwrap();
    trigger.update(cx, |trigger, cx| {
        let content =
            |_: &mut Window, _: &mut gpui::App| div().w(px(80.)).h(px(30.)).into_any_element();
        trigger.set_content(content, cx)
    });
    card.update(cx, |card, cx| {
        let content = |_: &mut Window, _: &mut gpui::App| {
            let card = div().debug_selector(|| "card".into());
            card.w(px(60.)).h(px(40.)).into_any_element()
        };
        card.set_content(content, cx)
    });
    root.update(cx, |root, cx| {
        let content = move |_: &mut Window, _: &mut gpui::App| {
            let place = div().absolute().left(px(100.)).top(px(50.));
            let page = div().size_full().child(place.child(trigger.clone()));
            page.child(card.clone()).into_any_element()
        };
        root.set_content(content, cx)
    });
    let window = cx.add_window(|window, _| {
        window.activate_window();
        Card(root.into())
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let card = |ui: &mut VisualTestContext, ms| {
        ui.executor().advance_clock(Duration::from_millis(ms));
        ui.run_until_parked();
        ui.debug_bounds("card").map(|card| card.origin)
    };
    let beside = Some(point(px(110.), px(84.)));
    assert_eq!(card(&mut ui, 0), None);
    ui.simulate_mouse_move(point(px(120.), px(60.)), None, Modifiers::default());
    assert_eq!(card(&mut ui, 90), None, "the delay of the root");
    assert_eq!(card(&mut ui, 20), beside);
    ui.simulate_mouse_move(point(px(120.), px(100.)), None, Modifiers::default());
    assert_eq!(card(&mut ui, 400), beside, "over the card it stays");
    ui.simulate_mouse_move(point(px(500.), px(400.)), None, Modifiers::default());
    assert_eq!(card(&mut ui, 60), beside, "it is still leaving");
    assert_eq!(card(&mut ui, 150), beside);
    assert_eq!(card(&mut ui, 60), None);
}

struct Paths {
    falls: Entity<Falls::Falls>,
    slides: Entity<Slides::Slides>,
}

impl Render for Paths {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let slides = div().w(px(40.)).child(self.slides.clone());
        div().child(self.falls.clone()).child(slides)
    }
}

#[gpui::test]
fn a_root_follows_its_path_and_turns_back_on_it(cx: &mut TestAppContext) {
    let content = |name: &'static str, color| {
        let box_ = div().debug_selector(move || name.into()).bg(color);
        box_.w(px(40.)).h(px(20.)).into_any_element()
    };
    let falls = cx.new(|_| {
        let part = Falls::Falls::new(Falls::FallsProps::new());
        part.with_content(move |_, _| content("falls", gpui::red()))
    });
    let slides = cx.new(|_| {
        let part = Slides::Slides::new(Slides::SlidesProps::new());
        part.with_content(move |_, _| content("slides", gpui::white()))
    });
    let page = cx.add_window(|_, _| Paths {
        falls: falls.clone(),
        slides: slides.clone(),
    });
    let mut ui = VisualTestContext::from_window(page.into(), cx);
    ui.run_until_parked();
    let open = |ui: &mut VisualTestContext, open| {
        falls.update(ui, |part, cx| {
            part.set_props(
                Falls::FallsProps {
                    open,
                    ..Falls::FallsProps::new()
                },
                cx,
            )
        });
        slides.update(ui, |part, cx| {
            part.set_props(Slides::SlidesProps { open }, cx)
        });
        ui.run_until_parked();
    };
    // Where both are after `ms`, in pixels: how far down, how far across, and how solid.
    let after = |ui: &mut VisualTestContext, ms| {
        ui.executor().advance_clock(Duration::from_millis(ms));
        ui.run_until_parked();
        ui.update(|window, _| window.refresh());
        ui.run_until_parked();
        let falls = ui.debug_bounds("falls").map(|at| at.top().as_f32());
        let slides = ui.debug_bounds("slides").map(|at| at.left().as_f32());
        let quads = ui.update(|window, _| window.painted_quads());
        let mut colors = quads.iter().filter_map(|quad| quad.background.as_solid());
        // A quad that nobody can see is not painted.
        let alpha = colors
            .find(|color| color.s == 1.)
            .map_or(0., |color| color.a);
        (falls, slides, alpha)
    };
    let near = |(top, left, alpha): (Option<f32>, Option<f32>, f32), t, l, a: f32| {
        let close = |is: Option<f32>, to: f32| (is.unwrap() - to).abs() < 0.6;
        assert!(close(top, t) && close(left, l), "{top:?} {left:?}");
        assert!((alpha - a).abs() < 0.02, "{alpha:?}");
    };
    let height = ui.update(|window, _| window.viewport_size().height.as_f32());
    let (rest, way) = ((height - 20.) / 2., height * 0.35);

    open(&mut ui, true);
    near(after(&mut ui, 0), rest - way, 50., 0.);
    near(after(&mut ui, 100), rest - way / 2., 25., 0.4);
    near(after(&mut ui, 100), rest, 0., 1.);

    open(&mut ui, false);
    near(after(&mut ui, 60), rest - way * 0.3, 15., 0.56);
    open(&mut ui, true);
    near(after(&mut ui, 30), rest - way * 0.15, 7.5, 0.68);
    near(after(&mut ui, 31), rest, 0., 1.);
    open(&mut ui, false);
    after(&mut ui, 200);
    assert_eq!(after(&mut ui, 0).0, None);
}
