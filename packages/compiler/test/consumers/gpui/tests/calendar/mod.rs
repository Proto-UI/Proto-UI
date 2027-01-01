//! The official Calendar: a month of days that are pressed, walked with the keyboard and named.
use generated_gpui_consumer::separate_modules::{
    Month::{self as month, PartSignal},
    MonthDay as day, MonthHeading as heading,
};
use gpui::{
    AnyView, Context, Entity, KeyUpEvent, Keystroke, Modifiers, PlatformInput, TestAppContext,
    VisualTestContext, Window, div, point, prelude::*, px,
};
use proto_ui_gpui_support::{ValueOutcome, set_date_writer};
use std::{cell::RefCell, rc::Rc};

struct Page(AnyView);

impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(140.)).h(px(200.)).child(self.0.clone())
    }
}

type Log = Rc<RefCell<Vec<String>>>;

struct Calendar<'a> {
    ui: VisualTestContext,
    root: Entity<month::Part>,
    heading: Entity<heading::Part>,
    days: Vec<Entity<day::Part>>,
    heard: Log,
    _heard: gpui::Subscription,
    _cx: &'a mut TestAppContext,
}

/// A month of days, 20 pixels each, below nothing else.
fn calendar(cx: &mut TestAppContext, set: impl FnOnce(&mut month::PartProps)) -> Calendar<'_> {
    let mut props = month::PartProps::new();
    props.defaultMonth = Some("2026-10".into());
    set(&mut props);
    let scope = month::ContextScope::new(|_, _| {});
    let root = cx.update(|app| month::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let around = root.read_with(cx, |root, _| root.child_scope());
    let scope = heading::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let heading = cx.update(|app| heading::Part::mount(Default::default(), &scope, app));
    let heading = heading.ok().unwrap();
    let scope = day::ContextScope::new(|_, _| {}).with_shared(around.shared());
    let days: Vec<_> = (0..42)
        .map(|offset| {
            let mut props = day::PartProps::new();
            props.offset = f64::from(offset);
            let day = cx.update(|app| day::Part::mount(props, &scope, app));
            let day = day.ok().unwrap();
            day.update(cx, |day, cx| {
                let draw = |_: &day::PartProjection, style: &mut gpui::StyleRefinement| {
                    style.size.width = Some(px(20.).into());
                    style.size.height = Some(px(20.).into());
                };
                day.set_style_projection(draw, cx)
            });
            day
        })
        .collect();
    let shown = days.clone();
    let title = heading.clone();
    root.update(cx, |root, cx| {
        let draw = move |_: &mut Window, _: &mut gpui::App| {
            let weeks = shown
                .chunks(7)
                .map(|week| div().flex().children(week.to_vec()));
            div()
                .children(weeks)
                .child(title.clone())
                .into_any_element()
        };
        root.set_content(draw, cx)
    });
    let heard = Log::default();
    let log = heard.clone();
    let _heard = cx.update(|app| {
        app.subscribe(&root, move |_, signal, _| {
            log.borrow_mut().push(match signal {
                PartSignal::valueChange(change) => format!("value {}", change.value),
                PartSignal::valuesChange(change) => format!("values {}", change.values.join(" ")),
                PartSignal::rangeChange(change) => {
                    format!("range {:?} {:?}", change.range.from, change.range.to)
                }
                PartSignal::monthChange(change) => format!("month {}", change.month),
            })
        })
    });
    let view = root.clone().into();
    let window = cx.add_window(|_, _| Page(view));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    Calendar {
        ui,
        root,
        heading,
        days,
        heard,
        _heard,
        _cx: cx,
    }
}

impl Calendar<'_> {
    fn day<T>(&mut self, date: &str, read: impl Fn(day::PartProjection) -> T) -> T {
        let (_, day) = self.find(date);
        day.read_with(&self.ui, |day, _| read(day.projection()))
    }
    fn find(&self, date: &str) -> (usize, Entity<day::Part>) {
        let found = self
            .days
            .iter()
            .enumerate()
            .find(|(_, day)| day.read_with(&self.ui, |day, _| day.projection().date() == date));
        found.map(|(i, day)| (i, day.clone())).unwrap()
    }
    fn press(&mut self, date: &str) {
        let (i, _) = self.find(date);
        let at = point(
            px(10. + 20. * (i % 7) as f32),
            px(10. + 20. * (i / 7) as f32),
        );
        self.ui.simulate_click(at, Modifiers::default());
        self.ui.run_until_parked();
    }
    fn key(&mut self, key: &'static str) {
        self.ui.simulate_keystrokes(key);
        let keystroke = Keystroke::parse(key).unwrap();
        let up = PlatformInput::KeyUp(KeyUpEvent { keystroke });
        self.ui.update(|window, app| window.dispatch_event(up, app));
        self.ui.run_until_parked();
    }
    fn heard(&self) -> Vec<String> {
        self.heard.take()
    }
}

#[gpui::test]
fn a_press_selects_and_the_keys_move_over_the_edge_of_the_month(cx: &mut TestAppContext) {
    let mut calendar = calendar(cx, |props| {
        props.max = "2026-11-20".into();
        props.unavailable = Some(Some(vec!["2026-10-31".into()]));
    });
    assert!(calendar.day("2026-09-27", |day| day.outside()));
    calendar.press("2026-10-30");
    assert_eq!(calendar.heard(), ["value 2026-10-30"]);
    assert!(calendar.day("2026-10-30", |day| day.selected()));
    calendar.press("2026-10-31");
    assert!(calendar.heard().is_empty());

    let (_, day) = calendar.find("2026-10-30");
    calendar
        .ui
        .update(|window, app| day.update(app, |day, cx| day.actions(cx).focusSelf(window)));
    calendar.ui.run_until_parked();
    calendar.key("right");
    assert_eq!(calendar.heard(), ["month 2026-11"]);
    assert!(calendar.day("2026-11-01", |day| day.focused()));
    calendar.key("enter");
    assert_eq!(calendar.heard(), ["value 2026-11-01"]);
}

#[gpui::test]
fn a_range_is_open_until_its_other_end_is_chosen(cx: &mut TestAppContext) {
    let mut calendar = calendar(cx, |props| props.mode = "range".into());
    calendar.press("2026-10-14");
    assert_eq!(calendar.heard(), [r#"range Some("2026-10-14") None"#]);
    assert!(calendar.day("2026-10-14", |day| day.rangePending()));
    calendar.press("2026-10-12");
    assert_eq!(
        calendar.heard(),
        [r#"range Some("2026-10-12") Some("2026-10-14")"#]
    );
    assert!(calendar.day("2026-10-13", |day| day.rangeMiddle()));
    let root = calendar.root.clone();
    let refused = calendar.ui.update(|_, app| {
        root.update(app, |root, cx| {
            root.actions(cx).requestMonth("2026-13".into())
        })
    });
    assert!(matches!(refused, ValueOutcome::Committed(false)));
}

#[gpui::test]
fn a_month_without_a_view_takes_no_request(cx: &mut TestAppContext) {
    let mut props = month::PartProps::new();
    props.defaultMonth = Some("2026-10".into());
    let scope = month::ContextScope::new(|_, _| {});
    let root = cx.update(|app| month::Part::mount(props, &scope, app));
    let root = root.ok().unwrap();
    let taken = root.update(cx, |root, cx| {
        root.actions(cx).requestMonth("2026-11".into())
    });
    assert!(matches!(taken, ValueOutcome::Committed(false)));
}

#[gpui::test]
fn an_owner_that_keeps_its_values_vetoes_a_day(cx: &mut TestAppContext) {
    let mut calendar = calendar(cx, |props| {
        props.mode = "multiple".into();
        props.values = Some(vec!["2026-10-02".into()]);
    });
    calendar.press("2026-10-05");
    assert_eq!(calendar.heard(), ["values 2026-10-02 2026-10-05"]);
    assert!(!calendar.day("2026-10-05", |day| day.selected()));
    assert!(calendar.day("2026-10-02", |day| day.selected()));
}

#[gpui::test]
fn the_application_writes_other_languages(cx: &mut TestAppContext) {
    set_date_writer(|date, locale, _| {
        (locale == "zh-CN").then(|| format!("{}年{}月", date.year, date.month))
    });
    for (locale, name) in [("zh-CN", "2026年10月"), ("en-US", "October 2026")] {
        let calendar = calendar(cx, |props| props.locale = locale.into());
        let shown = calendar.heading.read_with(&calendar.ui, |heading, _| {
            heading.projection().displayValue().to_owned()
        });
        assert_eq!(shown, name);
    }
}
