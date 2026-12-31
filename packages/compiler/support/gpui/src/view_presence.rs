//! The phases of `def.view.presence`: how long a root keeps its content while it leaves.
//!
//! A render states whether the content should be there and when a phase ends. The clock lives in the
//! element state of the component, so it stops, and forgets its phase, as soon as the window no
//! longer draws the component. A phase begins after the frame that asked for it, as on the Web.
use gpui::*;
use std::{
    cell::RefCell,
    mem,
    rc::Rc,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PresenceSample {
    pub generation: f64,
    pub revision: f64,
    pub phase: &'static str,
}

/// When a phase ends.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Until {
    /// At once, without a phase of its own.
    Now,
    /// After this many milliseconds. A negative or endless time is as `Now`.
    Time(f64),
    /// When nothing moves in a later frame. It holds whether something moves in this one.
    Rest(bool),
}

/// What a new target does with the phase that runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Interrupt {
    /// The phase turns back at once.
    Reverse,
    /// The phase ends first. The next frame then asks again.
    Wait,
    /// The content is there or gone without a phase.
    Immediate,
}

impl Interrupt {
    pub fn named(name: &str) -> Self {
        match name {
            "wait" => Self::Wait,
            "immediate" => Self::Immediate,
            _ => Self::Reverse,
        }
    }
}

/// What an action asks of the phases itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Control {
    Enter,
    Leave,
    /// Ends the phase that runs.
    Complete,
}

#[derive(Default)]
struct Asked {
    /// The clock that takes them. Without one nothing is drawn, and nothing is asked.
    clock: Option<WeakEntity<Presence>>,
    controls: Vec<Control>,
    /// The target an action chose. It holds until the input changes.
    target: Option<bool>,
    input: bool,
}

/// The controls of one component. The next frame takes them in their order.
#[derive(Clone, Default)]
pub struct Controls(Rc<RefCell<Asked>>);

impl Controls {
    pub fn ask<T: 'static>(&self, control: Control, cx: &mut Context<T>) {
        let mut asked = self.0.borrow_mut();
        if asked
            .clock
            .as_ref()
            .is_none_or(|clock| clock.upgrade().is_none())
        {
            return;
        }
        match control {
            Control::Enter => asked.target = Some(true),
            Control::Leave => asked.target = Some(false),
            Control::Complete => {}
        }
        asked.controls.push(control);
        cx.notify();
    }

    /// The target of this frame, and what was asked since the last one.
    fn take(&self, clock: &Entity<Presence>, input: bool) -> (bool, Vec<Control>) {
        let mut asked = self.0.borrow_mut();
        let clock = clock.downgrade();
        if asked.clock.as_ref() != Some(&clock) {
            *asked = Asked {
                clock: Some(clock),
                input,
                ..Asked::default()
            };
        }
        if mem::replace(&mut asked.input, input) != input {
            asked.target = None;
        }
        (
            asked.target.unwrap_or(input),
            mem::take(&mut asked.controls),
        )
    }
}

/// Longer waits would leave what an instant can hold.
const LONGEST: f64 = 1e12;

struct Presence {
    generation: u64,
    revision: u64,
    phase: &'static str,
    target: Option<bool>,
    /// The end of the running phase. Without it the clock stops.
    end: Option<Task<()>>,
}

type Report<T> = fn(&mut T, &mut Context<T>, PresenceSample);

impl Presence {
    fn new() -> Self {
        static GENERATION: AtomicU64 = AtomicU64::new(1);
        Self {
            generation: GENERATION.fetch_add(1, Ordering::Relaxed),
            revision: 0,
            phase: "absent",
            target: None,
            end: None,
        }
    }

    fn enter<T: 'static>(
        this: &Entity<Self>,
        phase: &'static str,
        owner: &WeakEntity<T>,
        report: Option<Report<T>>,
        app: &mut App,
    ) {
        let sample = this.update(app, |this, _| {
            this.phase = phase;
            this.revision += 1;
            PresenceSample {
                generation: this.generation as f64,
                revision: this.revision as f64,
                phase,
            }
        });
        let told = owner.update(app, |view, cx| {
            cx.notify();
            if let Some(report) = report {
                report(view, cx, sample);
            }
        });
        // Without its owner nothing draws this any more.
        drop(told);
    }

    /// Ends the phase that runs at its own target.
    fn complete<T: 'static>(
        this: &Entity<Self>,
        owner: &WeakEntity<T>,
        report: Option<Report<T>>,
        app: &mut App,
    ) {
        if let Some(end) = this.read(app).end_of_phase() {
            this.update(app, |this, _| this.end = None);
            Self::enter(this, end, owner, report, app);
        }
    }

    fn end_of_phase(&self) -> Option<&'static str> {
        match self.phase {
            "mounting" => Some("present"),
            "unmounting" => Some("absent"),
            _ => None,
        }
    }

    fn commit<T: 'static>(
        this: &Entity<Self>,
        present: bool,
        until: Until,
        interrupt: Interrupt,
        owner: WeakEntity<T>,
        report: Option<Report<T>>,
        app: &mut App,
    ) {
        let (settled, passing) = if present {
            ("present", "mounting")
        } else {
            ("absent", "unmounting")
        };
        let (first, same, running) = this.read_with(app, |this, _| {
            let running = this.phase == passing;
            (this.target.is_none(), this.target == Some(present), running)
        });
        if same {
            if running && until == Until::Rest(false) {
                Self::enter(this, settled, &owner, report, app);
            }
            return;
        }
        let end = this.read(app).end_of_phase();
        if let (Interrupt::Wait, Some(end)) = (interrupt, end) {
            if until == Until::Rest(false) {
                Self::enter(this, end, &owner, report, app);
            }
            return;
        }
        this.update(app, |this, _| {
            this.target = Some(present);
            this.end = None;
        });
        let lasts = match until {
            Until::Now => false,
            Until::Time(time) => time.is_finite() && time >= 0.,
            Until::Rest(_) => true,
        };
        if !lasts || first && !present || !first && interrupt == Interrupt::Immediate {
            return Self::enter(this, settled, &owner, report, app);
        }
        Self::enter(this, passing, &owner, report, app);
        let Until::Time(time) = until else { return };
        this.update(app, |this, cx| {
            let time = Duration::from_secs_f64(time.min(LONGEST) / 1000.);
            let wait = cx.background_executor().timer(time);
            this.end = Some(cx.spawn(async move |this, cx| {
                wait.await;
                cx.update(|app| {
                    if let Some(this) = this.upgrade() {
                        this.update(app, |this, _| this.end.take().map(Task::detach));
                        Self::enter(&this, settled, &owner, report, app);
                    }
                });
            }));
        });
    }
}

/// Whether the content of the component `owner` is there in the frame that is being rendered.
pub fn view_presence<T: 'static>(
    owner: WeakEntity<T>,
    present: bool,
    until: Until,
    interrupt: Interrupt,
    report: Option<Report<T>>,
    window: &mut Window,
    cx: &mut App,
) -> bool {
    controlled_view_presence(None, owner, present, until, interrupt, report, window, cx)
}

/// `view_presence` of a component whose actions can also ask for a phase.
#[allow(clippy::too_many_arguments)]
pub fn controlled_view_presence<T: 'static>(
    controls: Option<&Controls>,
    owner: WeakEntity<T>,
    present: bool,
    until: Until,
    interrupt: Interrupt,
    report: Option<Report<T>>,
    window: &mut Window,
    cx: &mut App,
) -> bool {
    let id = ("proto-view-presence", owner.entity_id());
    let presence = window.use_keyed_state(id, cx, |_, _| Presence::new());
    let (present, asked) = match controls {
        Some(controls) => controls.take(&presence, present),
        None => (present, Vec::new()),
    };
    let there = present || presence.read(cx).phase != "absent";
    let presence = presence.downgrade();
    window.defer(cx, move |_, app| {
        if let Some(presence) = presence.upgrade() {
            for control in asked {
                let present = match control {
                    Control::Complete => {
                        Presence::complete(&presence, &owner, report, app);
                        continue;
                    }
                    other => other == Control::Enter,
                };
                Presence::commit(
                    &presence,
                    present,
                    until,
                    interrupt,
                    owner.clone(),
                    report,
                    app,
                );
            }
            Presence::commit(&presence, present, until, interrupt, owner, report, app);
        }
    });
    there
}
