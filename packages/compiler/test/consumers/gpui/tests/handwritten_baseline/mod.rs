//! Compiler 99 Stage 4 — C37 pinned GPUI behavioral equivalence & negative-control harness.
//! Compiles and executes both compiler-generated GPUI views and truly independent handwritten
//! GPUI views (zero `proto_ui_gpui_support` imports) through the same public adapter traits
//! in real headless GPUI `TestAppContext` / `VisualTestContext`.

use super::support::ObservedText;
use generated_gpui_consumer::{
    authoring_badge as gen_badge, controlled_toggle as gen_toggle, generated_empty,
    handwritten_badge as hw_badge, handwritten_empty, handwritten_toggle as hw_toggle,
};
use gpui::{
    div, prelude::*, px, rgb, size, AlignItems, App, Bounds, Context, Display, Entity,
    EventEmitter, FlexDirection, Hsla, Modifiers, Pixels, Point, Render, StyleRefinement,
    Subscription, TestAppContext, TestDispatcher, UnderlineStyle, VisualTestContext, WeakEntity,
    Window,
};
use proto_ui_gpui_support::ActionOutcome;
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
    sync::Arc,
};

// ============================================================================
// Shared Toggle adapter, independent expected traces, and negative control
// ============================================================================

const TOGGLE_WIDTH: f32 = 144.;
const TOGGLE_HEIGHT: f32 = 48.;
const TOGGLE_BUTTON: u32 = 0x38546e;
const TOGGLE_INK: u32 = 0xf7d98b;

fn toggle_underline() -> UnderlineStyle {
    UnderlineStyle {
        thickness: px(1.),
        color: Some(rgb(TOGGLE_INK).into()),
        wavy: false,
    }
}

fn bind_toggle_token(token: &str, style: &mut StyleRefinement) {
    if token == "authoring-toggle" {
        style.display = Some(Display::Flex);
        style.flex_direction = Some(FlexDirection::Row);
        style.align_items = Some(AlignItems::Center);
        style.size.width = Some(px(TOGGLE_WIDTH).into());
        style.size.height = Some(px(TOGGLE_HEIGHT).into());
        style.background = Some(rgb(TOGGLE_BUTTON).into());
        style.text.font_size = Some(px(20.).into());
        style.text.color = Some(rgb(TOGGLE_INK).into());
        style.text.underline = Some(toggle_underline());
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Outcome {
    Committed,
    Queued,
    Disposed,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct ToggleSpec {
    active: Option<bool>,
    default_active: bool,
    disabled: bool,
}

impl ToggleSpec {
    fn new(active: Option<bool>, default_active: bool, disabled: bool) -> Self {
        Self {
            active,
            default_active,
            disabled,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct ToggleStep {
    tag: &'static str,
    active: bool,
    disabled: bool,
    label: &'static str,
    signals: Vec<(bool, bool)>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct UncontrolledTrace {
    steps: Vec<ToggleStep>,
    imperative_outcome: Outcome,
    disabled_activate_outcome: Outcome,
    presence_error: (&'static str, bool, bool),
    released_snapshot: Option<(bool, bool)>,
    stale_outcome: Outcome,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct ControlledTrace {
    steps: Vec<ToggleStep>,
    presence_error: (&'static str, bool, bool),
    disabled_activate_outcome: Outcome,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct ReentryTrace {
    subscriber_error: Option<(&'static str, bool, bool)>,
    subscriber_queue_outcome: Option<Outcome>,
    snapshot_during_subscriber: Option<bool>,
    final_active: bool,
    signals: Vec<(bool, bool)>,
}

trait ToggleSubject: Render + EventEmitter<Self::Signal> + Sized + 'static {
    type Signal: Clone + 'static;

    fn construct(
        spec: ToggleSpec,
        resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static,
    ) -> Self;
    fn snapshot(&self) -> (bool, bool);
    fn update_props(
        &mut self,
        spec: ToggleSpec,
        cx: &mut Context<Self>,
    ) -> Result<Outcome, (&'static str, bool, bool)>;
    fn trigger_activate(&mut self, cx: &mut Context<Self>) -> Outcome;
    fn signal_active(signal: &Self::Signal) -> bool;
}

impl ToggleSubject for gen_toggle::ControlledToggle {
    type Signal = gen_toggle::ControlledToggleSignal;

    fn construct(
        spec: ToggleSpec,
        resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static,
    ) -> Self {
        gen_toggle::ControlledToggle::new(
            gen_toggle::ControlledToggleProps {
                active: spec.active,
                defaultActive: spec.default_active,
                disabled: spec.disabled,
            },
            resolve_token,
        )
    }

    fn snapshot(&self) -> (bool, bool) {
        let p = self.projection();
        (p.active(), p.disabled())
    }

    fn update_props(
        &mut self,
        spec: ToggleSpec,
        cx: &mut Context<Self>,
    ) -> Result<Outcome, (&'static str, bool, bool)> {
        self.set_props(
            gen_toggle::ControlledToggleProps {
                active: spec.active,
                defaultActive: spec.default_active,
                disabled: spec.disabled,
            },
            cx,
        )
        .map(|o| match o {
            ActionOutcome::Committed => Outcome::Committed,
            ActionOutcome::Queued => Outcome::Queued,
            ActionOutcome::Disposed => Outcome::Disposed,
            ActionOutcome::Failed(f) => panic!("unexpected toggle failure: {f:?}"),
        })
        .map_err(|e| (e.field, e.was_present, e.requested_present))
    }

    fn trigger_activate(&mut self, cx: &mut Context<Self>) -> Outcome {
        match self.actions(cx).activate() {
            ActionOutcome::Committed => Outcome::Committed,
            ActionOutcome::Queued => Outcome::Queued,
            ActionOutcome::Disposed => Outcome::Disposed,
            ActionOutcome::Failed(f) => panic!("unexpected toggle failure: {f:?}"),
        }
    }

    fn signal_active(signal: &Self::Signal) -> bool {
        let gen_toggle::ControlledToggleSignal::activeChange(payload) = signal;
        payload.active
    }
}

impl ToggleSubject for hw_toggle::ControlledToggle {
    type Signal = hw_toggle::ControlledToggleSignal;

    fn construct(
        spec: ToggleSpec,
        resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static,
    ) -> Self {
        hw_toggle::ControlledToggle::new(
            hw_toggle::ControlledToggleProps {
                active: spec.active,
                defaultActive: spec.default_active,
                disabled: spec.disabled,
            },
            resolve_token,
        )
    }

    fn snapshot(&self) -> (bool, bool) {
        let p = self.projection();
        (p.active(), p.disabled())
    }

    fn update_props(
        &mut self,
        spec: ToggleSpec,
        cx: &mut Context<Self>,
    ) -> Result<Outcome, (&'static str, bool, bool)> {
        self.set_props(
            hw_toggle::ControlledToggleProps {
                active: spec.active,
                defaultActive: spec.default_active,
                disabled: spec.disabled,
            },
            cx,
        )
        .map(|o| match o {
            hw_toggle::ToggleOutcome::Committed => Outcome::Committed,
            hw_toggle::ToggleOutcome::Queued => Outcome::Queued,
            hw_toggle::ToggleOutcome::Disposed => Outcome::Disposed,
        })
        .map_err(|e| (e.field, e.was_present, e.requested_present))
    }

    fn trigger_activate(&mut self, cx: &mut Context<Self>) -> Outcome {
        match self.actions(cx).activate() {
            hw_toggle::ToggleOutcome::Committed => Outcome::Committed,
            hw_toggle::ToggleOutcome::Queued => Outcome::Queued,
            hw_toggle::ToggleOutcome::Disposed => Outcome::Disposed,
        }
    }

    fn signal_active(signal: &Self::Signal) -> bool {
        let hw_toggle::ControlledToggleSignal::activeChange(payload) = signal;
        payload.active
    }
}

/// Discriminating negative control: intentionally omits the `disabled` guard so the
/// shared trace harness must detect behavioral divergence.
struct BrokenToggle {
    spec: ToggleSpec,
    local_active: bool,
    resolve_token: Box<dyn Fn(&str, &mut StyleRefinement)>,
}

#[derive(Clone, Debug)]
struct BrokenSignal(bool);

impl EventEmitter<BrokenSignal> for BrokenToggle {}

impl BrokenToggle {
    fn is_active(&self) -> bool {
        self.spec.active.unwrap_or(self.local_active)
    }

    fn activate_unguarded(&mut self, cx: &mut Context<Self>) -> Outcome {
        let next = !self.is_active();
        if self.spec.active.is_none() {
            self.local_active = next;
            cx.notify();
        }
        cx.emit(BrokenSignal(next));
        Outcome::Committed
    }
}

impl Render for BrokenToggle {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let label = gpui::SharedString::new_static(if self.is_active() { "On" } else { "Off" });
        let mut node = div()
            .id(("BrokenToggle", cx.entity_id()))
            .role(gpui::Role::Button)
            .aria_label(label.clone())
            .tab_index(0);
        (self.resolve_token)("authoring-toggle", node.style());
        node = node.on_click(cx.listener(|view, _: &gpui::ClickEvent, _, cx| {
            view.activate_unguarded(cx);
        }));
        node.child(label)
    }
}

impl ToggleSubject for BrokenToggle {
    type Signal = BrokenSignal;

    fn construct(
        spec: ToggleSpec,
        resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static,
    ) -> Self {
        Self {
            local_active: spec.default_active,
            spec,
            resolve_token: Box::new(resolve_token),
        }
    }

    fn snapshot(&self) -> (bool, bool) {
        (self.is_active(), self.spec.disabled)
    }

    fn update_props(
        &mut self,
        spec: ToggleSpec,
        cx: &mut Context<Self>,
    ) -> Result<Outcome, (&'static str, bool, bool)> {
        if self.spec.active.is_some() != spec.active.is_some() {
            return Err(("active", self.spec.active.is_some(), spec.active.is_some()));
        }
        self.spec = spec;
        cx.notify();
        Ok(Outcome::Committed)
    }

    fn trigger_activate(&mut self, cx: &mut Context<Self>) -> Outcome {
        self.activate_unguarded(cx)
    }

    fn signal_active(signal: &Self::Signal) -> bool {
        signal.0
    }
}

struct ToggleHost<T: ToggleSubject> {
    toggle: Entity<T>,
    attached: bool,
    bounds: Rc<Cell<Option<Bounds<Pixels>>>>,
}

impl<T: ToggleSubject> Render for ToggleHost<T> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let bounds = self.bounds.clone();
        let root = div()
            .size_full()
            .flex()
            .flex_col()
            .items_start()
            .on_children_prepainted(move |children, _, _| {
                bounds.set(match children.as_slice() {
                    [button] => Some(*button),
                    [] => None,
                    _ => panic!("expected at most one mounted Toggle"),
                });
            });
        if self.attached {
            root.child(self.toggle.clone())
        } else {
            root
        }
    }
}

type SignalLog = Rc<RefCell<Vec<(bool, bool)>>>;

struct MountedToggle<T: ToggleSubject> {
    host: Entity<ToggleHost<T>>,
    toggle: Entity<T>,
    bounds: Rc<Cell<Option<Bounds<Pixels>>>>,
    text: Arc<ObservedText>,
    ui: VisualTestContext,
}

impl<T: ToggleSubject> MountedToggle<T> {
    fn observe(&mut self, tag: &'static str, signals: &SignalLog) -> ToggleStep {
        let (active, disabled) = self.toggle.read_with(&self.ui, |view, _| view.snapshot());
        let label = if active { "On" } else { "Off" };
        let bounds = self.bounds.get().expect("toggle button was laid out");
        assert_eq!(bounds.size, size(px(TOGGLE_WIDTH), px(TOGGLE_HEIGHT)));
        self.ui.update(|window, _| {
            let quads = window.painted_quads();
            let mut buttons = quads
                .iter()
                .filter(|q| q.background.as_solid() == Some(Hsla::from(rgb(TOGGLE_BUTTON))));
            let button = buttons.next().expect("toggle painted its background");
            assert!(buttons.next().is_none(), "stale toggle also painted");
            assert_eq!(button.bounds.size, bounds.size.scale(window.scale_factor()));

            let lines = window.painted_underlines();
            let mut labels = lines
                .iter()
                .filter(|line| line.color == Hsla::from(rgb(TOGGLE_INK)));
            let painted = labels.next().expect("toggle painted its text label");
            assert!(labels.next().is_none(), "toggle painted multiple labels");
            self.text.expect_label_at_width(label, |advance| {
                window
                    .underline_bounds(Point::default(), advance, &toggle_underline())
                    .size
                    == painted.bounds.size
            });
        });
        ToggleStep {
            tag,
            active,
            disabled,
            label,
            signals: signals.borrow().clone(),
        }
    }

    fn click_at(&mut self, position: Point<Pixels>) {
        self.ui
            .simulate_mouse_move(position, None, Modifiers::default());
        self.ui.simulate_click(position, Modifiers::default());
        self.ui.run_until_parked();
    }

    fn click(&mut self) {
        self.click_at(self.bounds.get().expect("toggle mounted").center());
    }

    fn subscribe(&self) -> (SignalLog, Subscription) {
        let signals = SignalLog::default();
        let observed = signals.clone();
        let sub = self.ui.cx.update(|app| {
            app.subscribe(&self.toggle, move |source, signal: &T::Signal, app| {
                observed
                    .borrow_mut()
                    .push((T::signal_active(signal), source.read(app).snapshot().0));
            })
        });
        (signals, sub)
    }

    fn attach(&mut self, attached: bool) {
        self.host.update(&mut self.ui, |host, cx| {
            host.attached = attached;
            cx.notify();
        });
        self.ui.run_until_parked();
    }

    fn replace_owner(&mut self, spec: ToggleSpec) {
        let next = self
            .ui
            .cx
            .new(|_| T::construct(spec, bind_toggle_token));
        assert_ne!(next.entity_id(), self.toggle.entity_id());
        self.host.update(&mut self.ui, |host, cx| {
            host.toggle = next.clone();
            cx.notify();
        });
        self.toggle = next;
        self.ui.run_until_parked();
    }
}

fn with_mounted_toggle<T: ToggleSubject, R>(
    initial: ToggleSpec,
    body: impl FnOnce(&mut MountedToggle<T>) -> R,
) -> R {
    let text = Arc::new(ObservedText::default());
    let mut cx =
        TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text.clone());
    let bounds = Rc::new(Cell::new(None));
    let window = cx.add_window(|_, cx| ToggleHost {
        toggle: cx.new(|_| T::construct(initial, bind_toggle_token)),
        attached: true,
        bounds: bounds.clone(),
    });
    let host = window.root(&mut cx).expect("mounted ToggleHost");
    let toggle = host.read_with(&cx, |host, _| host.toggle.clone());
    let ui = VisualTestContext::from_window(window.into(), &cx);
    ui.run_until_parked();
    let mut mounted = MountedToggle {
        host,
        toggle,
        bounds,
        text,
        ui,
    };
    let result = body(&mut mounted);
    drop(mounted);
    cx.quit();
    result
}

fn activate_weak<T: ToggleSubject>(weak: &WeakEntity<T>, app: &mut App) -> Outcome {
    weak.upgrade().map_or(Outcome::Disposed, |entity| {
        entity.update(app, |view, cx| view.trigger_activate(cx))
    })
}

fn run_uncontrolled_trace<T: ToggleSubject>() -> UncontrolledTrace {
    with_mounted_toggle::<T, _>(ToggleSpec::new(None, true, false), |m| {
        let (signals, _sub) = m.subscribe();
        let mut steps = Vec::new();
        steps.push(m.observe("initial", &signals));

        m.click();
        steps.push(m.observe("after_click", &signals));

        let imperative_outcome = m
            .toggle
            .update(&mut m.ui, |view, cx| view.trigger_activate(cx));
        m.ui.run_until_parked();
        steps.push(m.observe("after_imperative_activate", &signals));

        let default_update = m.toggle.update(&mut m.ui, |view, cx| {
            view.update_props(ToggleSpec::new(None, false, false), cx)
        });
        assert_eq!(default_update, Ok(Outcome::Committed));
        m.ui.run_until_parked();
        steps.push(m.observe("after_default_change", &signals));

        let presence_error = m
            .toggle
            .update(&mut m.ui, |view, cx| {
                view.update_props(ToggleSpec::new(Some(false), false, true), cx)
            })
            .expect_err("mode flip must be rejected");
        m.ui.run_until_parked();
        steps.push(m.observe("after_rejected_mode_flip", &signals));

        let disable = m.toggle.update(&mut m.ui, |view, cx| {
            view.update_props(ToggleSpec::new(None, false, true), cx)
        });
        assert_eq!(disable, Ok(Outcome::Committed));
        m.ui.run_until_parked();
        m.click();
        steps.push(m.observe("after_disabled_click", &signals));

        let disabled_activate_outcome = m
            .toggle
            .update(&mut m.ui, |view, cx| view.trigger_activate(cx));
        m.ui.run_until_parked();
        steps.push(m.observe("after_disabled_activate", &signals));

        let reenable = m.toggle.update(&mut m.ui, |view, cx| {
            view.update_props(ToggleSpec::new(None, false, false), cx)
        });
        assert_eq!(reenable, Ok(Outcome::Committed));
        m.ui.run_until_parked();
        let point = m.bounds.get().expect("bounds before detach").center();
        m.attach(false);
        m.click_at(point);
        m.attach(true);
        steps.push(m.observe("after_detach_reattach", &signals));

        m.click();
        steps.push(m.observe("after_reattached_click", &signals));

        let old: WeakEntity<T> = m.toggle.downgrade();
        let released_snapshot = Rc::new(Cell::new(None));
        let observed_release = released_snapshot.clone();
        let _release = m.ui.cx.update(|app| {
            app.observe_release(&m.toggle, move |view, _| {
                observed_release.set(Some(view.snapshot()));
            })
        });
        m.replace_owner(ToggleSpec::new(Some(true), false, false));
        let stale_outcome = m.ui.cx.update(|app| activate_weak(&old, app));
        m.ui.run_until_parked();

        UncontrolledTrace {
            steps,
            imperative_outcome,
            disabled_activate_outcome,
            presence_error,
            released_snapshot: released_snapshot.get(),
            stale_outcome,
        }
    })
}

fn run_controlled_trace<T: ToggleSubject>() -> ControlledTrace {
    with_mounted_toggle::<T, _>(ToggleSpec::new(Some(false), true, false), |m| {
        let (signals, _sub) = m.subscribe();
        let mut steps = Vec::new();
        steps.push(m.observe("initial", &signals));

        m.click();
        steps.push(m.observe("after_click_unaccepted", &signals));

        let presence_error = m
            .toggle
            .update(&mut m.ui, |view, cx| {
                view.update_props(ToggleSpec::new(None, false, true), cx)
            })
            .expect_err("controlled -> uncontrolled flip must be rejected");
        m.ui.run_until_parked();
        steps.push(m.observe("after_rejected_mode_flip", &signals));

        let accept = m.toggle.update(&mut m.ui, |view, cx| {
            view.update_props(ToggleSpec::new(Some(true), false, false), cx)
        });
        assert_eq!(accept, Ok(Outcome::Committed));
        m.ui.run_until_parked();
        steps.push(m.observe("after_owner_accept", &signals));

        m.click();
        steps.push(m.observe("after_second_click", &signals));

        let disable = m.toggle.update(&mut m.ui, |view, cx| {
            view.update_props(ToggleSpec::new(Some(true), false, true), cx)
        });
        assert_eq!(disable, Ok(Outcome::Committed));
        m.ui.run_until_parked();
        m.click();
        let disabled_activate_outcome = m
            .toggle
            .update(&mut m.ui, |view, cx| view.trigger_activate(cx));
        m.ui.run_until_parked();
        steps.push(m.observe("after_disabled_interactions", &signals));

        ControlledTrace {
            steps,
            presence_error,
            disabled_activate_outcome,
        }
    })
}

fn run_reentrant_subscriber_trace<T: ToggleSubject>() -> ReentryTrace {
    with_mounted_toggle::<T, _>(ToggleSpec::new(Some(false), false, false), |m| {
        let signals = SignalLog::default();
        let subscriber_error = Rc::new(Cell::new(None));
        let subscriber_queue_outcome = Rc::new(Cell::new(None));
        let snapshot_during_subscriber = Rc::new(Cell::new(None));

        let sig_c = signals.clone();
        let err_c = subscriber_error.clone();
        let out_c = subscriber_queue_outcome.clone();
        let snap_c = snapshot_during_subscriber.clone();

        let _sub = m.ui.cx.update(|app| {
            app.subscribe(&m.toggle, move |source, signal: &T::Signal, app| {
                let requested = T::signal_active(signal);
                let active_now = source.read(app).snapshot().0;
                sig_c.borrow_mut().push((requested, active_now));
                if sig_c.borrow().len() == 1 {
                    let bad = source.update(app, |view, cx| {
                        view.update_props(ToggleSpec::new(None, true, true), cx)
                    });
                    err_c.set(bad.err());
                    let queued = source.update(app, |view, cx| {
                        view.update_props(ToggleSpec::new(Some(requested), false, false), cx)
                    });
                    out_c.set(queued.ok());
                    snap_c.set(Some(source.read(app).snapshot().0));
                }
            })
        });

        let _ = m.observe("before_reentry", &signals);
        m.click();
        let final_step = m.observe("after_reentry", &signals);

        let recorded = signals.borrow().clone();
        ReentryTrace {
            subscriber_error: subscriber_error.get(),
            subscriber_queue_outcome: subscriber_queue_outcome.get(),
            snapshot_during_subscriber: snapshot_during_subscriber.get(),
            final_active: final_step.active,
            signals: recorded,
        }
    })
}

fn expected_uncontrolled_trace() -> UncontrolledTrace {
    let step = |tag, active, disabled, label, signals: &[(bool, bool)]| ToggleStep {
        tag,
        active,
        disabled,
        label,
        signals: signals.to_vec(),
    };
    UncontrolledTrace {
        steps: vec![
            step("initial", true, false, "On", &[]),
            step("after_click", false, false, "Off", &[(false, false)]),
            step(
                "after_imperative_activate",
                true,
                false,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_default_change",
                true,
                false,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_rejected_mode_flip",
                true,
                false,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_disabled_click",
                true,
                true,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_disabled_activate",
                true,
                true,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_detach_reattach",
                true,
                false,
                "On",
                &[(false, false), (true, true)],
            ),
            step(
                "after_reattached_click",
                false,
                false,
                "Off",
                &[(false, false), (true, true), (false, false)],
            ),
        ],
        imperative_outcome: Outcome::Committed,
        disabled_activate_outcome: Outcome::Committed,
        presence_error: ("active", false, true),
        released_snapshot: Some((false, false)),
        stale_outcome: Outcome::Disposed,
    }
}

fn expected_controlled_trace() -> ControlledTrace {
    let step = |tag, active, disabled, label, signals: &[(bool, bool)]| ToggleStep {
        tag,
        active,
        disabled,
        label,
        signals: signals.to_vec(),
    };
    ControlledTrace {
        steps: vec![
            step("initial", false, false, "Off", &[]),
            step("after_click_unaccepted", false, false, "Off", &[(true, false)]),
            step(
                "after_rejected_mode_flip",
                false,
                false,
                "Off",
                &[(true, false)],
            ),
            step("after_owner_accept", true, false, "On", &[(true, false)]),
            step(
                "after_second_click",
                true,
                false,
                "On",
                &[(true, false), (false, true)],
            ),
            step(
                "after_disabled_interactions",
                true,
                true,
                "On",
                &[(true, false), (false, true)],
            ),
        ],
        presence_error: ("active", true, false),
        disabled_activate_outcome: Outcome::Committed,
    }
}

fn expected_reentry_trace() -> ReentryTrace {
    ReentryTrace {
        subscriber_error: Some(("active", true, false)),
        subscriber_queue_outcome: Some(Outcome::Queued),
        snapshot_during_subscriber: Some(false),
        final_active: true,
        signals: vec![(true, false)],
    }
}

#[test]
fn gpui_generated_and_handwritten_toggle_match_independent_uncontrolled_and_controlled_traces() {
    let expected_uncontrolled = expected_uncontrolled_trace();
    let gen_uncontrolled = run_uncontrolled_trace::<gen_toggle::ControlledToggle>();
    let hw_uncontrolled = run_uncontrolled_trace::<hw_toggle::ControlledToggle>();
    assert_eq!(gen_uncontrolled, expected_uncontrolled);
    assert_eq!(hw_uncontrolled, expected_uncontrolled);
    assert_eq!(gen_uncontrolled, hw_uncontrolled);

    let expected_controlled = expected_controlled_trace();
    let gen_controlled = run_controlled_trace::<gen_toggle::ControlledToggle>();
    let hw_controlled = run_controlled_trace::<hw_toggle::ControlledToggle>();
    assert_eq!(gen_controlled, expected_controlled);
    assert_eq!(hw_controlled, expected_controlled);
    assert_eq!(gen_controlled, hw_controlled);

    let expected_reentry = expected_reentry_trace();
    let gen_reentry = run_reentrant_subscriber_trace::<gen_toggle::ControlledToggle>();
    let hw_reentry = run_reentrant_subscriber_trace::<hw_toggle::ControlledToggle>();
    assert_eq!(gen_reentry, expected_reentry);
    assert_eq!(hw_reentry, expected_reentry);
    assert_eq!(gen_reentry, hw_reentry);
}

#[test]
fn gpui_toggle_baseline_harness_rejects_broken_negative_control() {
    let expected_uncontrolled = expected_uncontrolled_trace();
    let broken = run_uncontrolled_trace::<BrokenToggle>();
    assert_ne!(
        broken, expected_uncontrolled,
        "negative control omitting disabled guard must diverge from expected trace"
    );
}

// ============================================================================
// Empty view parity in real pinned GPUI TestAppContext
// ============================================================================

struct EmptyHost<T: Render + 'static> {
    child: Entity<T>,
    bounds: Rc<Cell<Option<Bounds<Pixels>>>>,
}

impl<T: Render + 'static> Render for EmptyHost<T> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let bounds = self.bounds.clone();
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_start()
            .on_children_prepainted(move |children, _, _| {
                let [only] = children.as_slice() else {
                    panic!("expected one EmptyBox child");
                };
                bounds.set(Some(*only));
            })
            .child(self.child.clone())
    }
}

fn measure_empty_view<T: Render + 'static>(make: impl FnOnce() -> T) -> (Bounds<Pixels>, usize, usize) {
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text);
    let bounds = Rc::new(Cell::new(None));
    let b = bounds.clone();
    let window = cx.add_window(|_, cx| EmptyHost {
        child: cx.new(|_| make()),
        bounds: b,
    });
    let mut ui = VisualTestContext::from_window(window.into(), &cx);
    ui.run_until_parked();
    let laid_out = bounds.get().expect("EmptyBox was laid out");
    let (quad_count, underline_count) = ui.update(|window, _| {
        (
            window.painted_quads().len(),
            window.painted_underlines().len(),
        )
    });
    drop(ui);
    cx.quit();
    (laid_out, quad_count, underline_count)
}

#[test]
fn gpui_generated_and_handwritten_empty_views_mount_and_render_identically() {
    let gen = measure_empty_view(|| {
        generated_empty::EmptyBox::new(generated_empty::EmptyBoxProps::default())
    });
    let hw = measure_empty_view(handwritten_empty::EmptyBox::new);
    assert_eq!(gen.0, hw.0, "empty box layout bounds must match");
    assert_eq!(gen.1, hw.1, "empty box painted quad count must match");
    assert_eq!(gen.2, hw.2, "empty box painted underline count must match");
    assert_eq!(gen.2, 0, "empty box paints no text underlines");
}

// ============================================================================
// Readonly AuthoringBadge parity + negative control in real pinned GPUI
// ============================================================================

const CHIP_WIDTH: f32 = 238.;
const CHIP_HEIGHT: f32 = 44.;
const DOT_SIZE: f32 = 12.;
const COMMON: u32 = 0x385067;
const ONLINE: u32 = 0x287344;
const CONNECTING: u32 = 0x8e5c1d;
const RECONNECTING: u32 = 0x81528f;
const LOCAL: u32 = 0x33418b;
const DOT: u32 = 0xd9a63b;
const BADGE_LABEL: u32 = 0xf2e9d5;

fn badge_underline() -> UnderlineStyle {
    UnderlineStyle {
        thickness: px(1.),
        color: Some(rgb(BADGE_LABEL).into()),
        wavy: false,
    }
}

fn bind_badge_token(token: &str, style: &mut StyleRefinement) {
    let fill = match token {
        "shenko-status-chip" => {
            style.display = Some(Display::Flex);
            style.flex_direction = Some(FlexDirection::Row);
            style.align_items = Some(AlignItems::Center);
            style.size.width = Some(px(CHIP_WIDTH).into());
            style.size.height = Some(px(CHIP_HEIGHT).into());
            style.text.font_size = Some(px(20.).into());
            style.text.color = Some(rgb(BADGE_LABEL).into());
            style.text.underline = Some(badge_underline());
            COMMON
        }
        "shenko-status-online" => ONLINE,
        "shenko-status-connecting" => CONNECTING,
        "shenko-status-reconnecting" => RECONNECTING,
        "shenko-status-local" => LOCAL,
        "shenko-status-dot" => {
            style.size.width = Some(px(DOT_SIZE).into());
            style.size.height = Some(px(DOT_SIZE).into());
            DOT
        }
        _ => panic!("unexpected Badge style token {token:?}"),
    };
    style.background = Some(rgb(fill).into());
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct BadgeStep {
    label: String,
    tone: String,
    chip_fill: u32,
    dot_in_front: bool,
    notifications: usize,
}

trait BadgeSubject: Render + Sized + 'static {
    fn construct(resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static) -> Self;
    fn snapshot(&self) -> (String, String);
    fn update_props(&mut self, label: &str, tone: Option<&str>, cx: &mut Context<Self>);
}

impl BadgeSubject for gen_badge::AuthoringBadge {
    fn construct(resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static) -> Self {
        gen_badge::AuthoringBadge::new(gen_badge::AuthoringBadgeProps::default(), resolve_token)
    }

    fn snapshot(&self) -> (String, String) {
        let p = self.projection();
        (p.label().to_owned(), p.tone().to_owned())
    }

    fn update_props(&mut self, label: &str, tone: Option<&str>, cx: &mut Context<Self>) {
        let props = match tone {
            Some(tone) => gen_badge::AuthoringBadgeProps {
                label: label.into(),
                tone: tone.into(),
            },
            None => gen_badge::AuthoringBadgeProps {
                label: label.into(),
                ..Default::default()
            },
        };
        self.set_props(props, cx);
    }
}

impl BadgeSubject for hw_badge::AuthoringBadge {
    fn construct(resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static) -> Self {
        hw_badge::AuthoringBadge::new(hw_badge::AuthoringBadgeProps::default(), resolve_token)
    }

    fn snapshot(&self) -> (String, String) {
        let p = self.projection();
        (p.label().to_owned(), p.tone().to_owned())
    }

    fn update_props(&mut self, label: &str, tone: Option<&str>, cx: &mut Context<Self>) {
        let props = match tone {
            Some(tone) => hw_badge::AuthoringBadgeProps {
                label: label.into(),
                tone: tone.into(),
            },
            None => hw_badge::AuthoringBadgeProps {
                label: label.into(),
                ..Default::default()
            },
        };
        self.set_props(props, cx);
    }
}

/// Discriminating negative control: ignores the `"online"` tone override.
struct BrokenBadge {
    label: String,
    tone: String,
    resolve_token: Box<dyn Fn(&str, &mut StyleRefinement)>,
}

impl Render for BrokenBadge {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut root = div().flex().flex_row();
        (self.resolve_token)("shenko-status-chip", root.style());
        let tone_token = match self.tone.as_str() {
            "connecting" => Some("shenko-status-connecting"),
            "reconnecting" => Some("shenko-status-reconnecting"),
            "local" => Some("shenko-status-local"),
            _ => None,
        };
        if let Some(token) = tone_token {
            (self.resolve_token)(token, root.style());
        }
        let mut dot = div().flex().flex_row();
        (self.resolve_token)("shenko-status-dot", dot.style());
        let text = gpui::Text::new(
            ("BrokenBadge/2", cx.entity_id()).into(),
            gpui::SharedString::from(self.label.clone()),
        );
        root.child(dot).child(text)
    }
}

impl BadgeSubject for BrokenBadge {
    fn construct(resolve_token: impl Fn(&str, &mut StyleRefinement) + 'static) -> Self {
        Self {
            label: String::new(),
            tone: String::from("offline"),
            resolve_token: Box::new(resolve_token),
        }
    }

    fn snapshot(&self) -> (String, String) {
        (self.label.clone(), self.tone.clone())
    }

    fn update_props(&mut self, label: &str, tone: Option<&str>, cx: &mut Context<Self>) {
        let next_tone = tone.unwrap_or("offline");
        let changed = self.label != label || self.tone != next_tone;
        self.label = label.into();
        self.tone = next_tone.into();
        if changed {
            cx.notify();
        }
    }
}

fn observe_badge<T: BadgeSubject>(
    window: gpui::WindowHandle<T>,
    cx: &mut TestAppContext,
    text: &ObservedText,
    notifications: &Cell<usize>,
) -> BadgeStep {
    let palette = [COMMON, ONLINE, CONNECTING, RECONNECTING, LOCAL];
    window
        .update(cx, |view, window, _| {
            let (label, tone) = view.snapshot();
            let scale = window.scale_factor();
            let quads = window.painted_quads();
            let mut chips = quads.iter().enumerate().filter_map(|(idx, q)| {
                let solid = q.background.as_solid()?;
                palette
                    .iter()
                    .copied()
                    .find(|c| Hsla::from(rgb(*c)) == solid)
                    .map(|c| (idx, q, c))
            });
            let (chip_idx, chip, chip_fill) = chips.next().expect("badge painted chip");
            assert!(chips.next().is_none(), "duplicate badge chip painted");
            assert_eq!(chip.bounds.size, size(px(CHIP_WIDTH), px(CHIP_HEIGHT)).scale(scale));

            let mut dots = quads
                .iter()
                .enumerate()
                .filter(|(_, q)| q.background.as_solid() == Some(Hsla::from(rgb(DOT))));
            let (dot_idx, dot) = dots.next().expect("badge painted inner dot");
            assert!(dots.next().is_none(), "duplicate inner dot painted");
            assert_eq!(dot.bounds.size, size(px(DOT_SIZE), px(DOT_SIZE)).scale(scale));

            let underlines = window.painted_underlines();
            let mut labels = underlines
                .iter()
                .filter(|u| u.color == Hsla::from(rgb(BADGE_LABEL)));
            if !label.is_empty() {
                let line = labels.next().expect("nonempty badge label painted");
                text.expect_label_at_width(&label, |advance| {
                    window
                        .underline_bounds(Point::default(), advance, &badge_underline())
                        .size
                        == line.bounds.size
                });
                assert!(line.bounds.left() >= dot.bounds.right());
            }
            assert!(labels.next().is_none(), "unexpected extra badge label run");

            BadgeStep {
                label,
                tone,
                chip_fill,
                dot_in_front: dot_idx > chip_idx,
                notifications: notifications.get(),
            }
        })
        .unwrap()
}

fn run_badge_trace<T: BadgeSubject>() -> Vec<BadgeStep> {
    let text = Arc::new(ObservedText::default());
    let mut cx =
        TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text.clone());
    let window = cx.add_window(|_, _| T::construct(bind_badge_token));
    let badge = window.root(&mut cx).unwrap();
    let notifications = Rc::new(Cell::new(0));
    let observed = notifications.clone();
    let sub = cx.update(|app| {
        app.observe(&badge, move |_, _| {
            observed.set(observed.get() + 1);
        })
    });

    let mut trace = Vec::new();
    trace.push(observe_badge(window, &mut cx, &text, &notifications));

    badge.update(&mut cx, |view, cx| view.update_props("Offline", None, cx));
    trace.push(observe_badge(window, &mut cx, &text, &notifications));

    for (label, tone) in [
        ("Connected", "online"),
        ("Unmodified", "connecting"),
        ("Unmodified", "reconnecting"),
        ("Unmodified", "local"),
        ("Unmodified", "some-future-tone"),
        ("Unmodified", "online"),
    ] {
        badge.update(&mut cx, |view, cx| view.update_props(label, Some(tone), cx));
        trace.push(observe_badge(window, &mut cx, &text, &notifications));
    }

    // Redraw with identical props must keep notifications unchanged.
    window.update(&mut cx, |_, window, _| window.refresh()).unwrap();
    cx.run_until_parked();
    trace.push(observe_badge(window, &mut cx, &text, &notifications));

    // Equal set_props must also be a no-op notification-wise.
    badge.update(&mut cx, |view, cx| {
        view.update_props("Unmodified", Some("online"), cx)
    });
    trace.push(observe_badge(window, &mut cx, &text, &notifications));

    badge.update(&mut cx, |view, cx| view.update_props("", None, cx));
    trace.push(observe_badge(window, &mut cx, &text, &notifications));

    drop((sub, badge));
    cx.quit();
    trace
}

fn expected_badge_trace() -> Vec<BadgeStep> {
    let s = |label: &str, tone: &str, chip_fill: u32, notifications: usize| BadgeStep {
        label: label.into(),
        tone: tone.into(),
        chip_fill,
        dot_in_front: true,
        notifications,
    };
    vec![
        s("", "offline", COMMON, 0),
        s("Offline", "offline", COMMON, 1),
        s("Connected", "online", ONLINE, 2),
        s("Unmodified", "connecting", CONNECTING, 3),
        s("Unmodified", "reconnecting", RECONNECTING, 4),
        s("Unmodified", "local", LOCAL, 5),
        s("Unmodified", "some-future-tone", COMMON, 6),
        s("Unmodified", "online", ONLINE, 7),
        s("Unmodified", "online", ONLINE, 7),
        s("Unmodified", "online", ONLINE, 7),
        s("", "offline", COMMON, 8),
    ]
}

#[test]
fn gpui_generated_and_handwritten_readonly_badge_match_independent_trace() {
    let expected = expected_badge_trace();
    let gen = run_badge_trace::<gen_badge::AuthoringBadge>();
    let hw = run_badge_trace::<hw_badge::AuthoringBadge>();
    assert_eq!(gen, expected);
    assert_eq!(hw, expected);
    assert_eq!(gen, hw);

    let broken = run_badge_trace::<BrokenBadge>();
    assert_ne!(
        broken, expected,
        "negative control omitting online tone must diverge from expected badge trace"
    );
}
