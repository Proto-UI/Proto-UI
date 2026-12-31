//! Content that stays while it leaves: the phases, their clock and an official part that uses them.
use generated_gpui_consumer::{
    fade::{Fade, FadeProps, FadeSignal},
    separate_modules::{HoverCardContent, HoverCardRoot, HoverCardTrigger},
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
    let mut look = |ui: &mut VisualTestContext| {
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
