//! The phases of `def.view.presence`: how long a root keeps its content while it leaves.
//!
//! A render states whether the content should be there and when a phase ends. The clock lives in the
//! element state of the component, so it stops, and forgets its phase, as soon as the window no
//! longer draws the component. A phase begins after the frame that asked for it, as on the Web.
use crate::{
    presence_path::{Moves, Path},
    view_motion::MotionFrame,
};
use gpui::*;
use std::{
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

impl Until {
    /// Whether a phase takes any time.
    fn lasts(self) -> bool {
        match self {
            Self::Now => false,
            Self::Time(time) => time.is_finite() && time >= 0.,
            Self::Rest(_) => true,
        }
    }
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

/// Longer waits would leave what an instant can hold.
const LONGEST: f64 = 1e12;

struct Presence {
    generation: u64,
    revision: u64,
    phase: &'static str,
    target: Option<bool>,
    /// The end of the running phase. Without it the clock stops.
    end: Option<Task<()>>,
    moves: Moves,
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
            moves: Moves::default(),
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

    #[allow(clippy::too_many_arguments)]
    fn commit<T: 'static>(
        this: &Entity<Self>,
        present: bool,
        until: Until,
        interrupt: Interrupt,
        path: Option<&Path>,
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
        let end = this.read_with(app, |this, _| match this.phase {
            "mounting" => Some("present"),
            "unmounting" => Some("absent"),
            _ => None,
        });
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
        if !until.lasts() || first && !present || !first && interrupt == Interrupt::Immediate {
            return Self::enter(this, settled, &owner, report, app);
        }
        Self::enter(this, passing, &owner, report, app);
        let Until::Time(time) = until else { return };
        let still = app.reduce_motion();
        this.update(app, |this, cx| {
            let mut time = Duration::from_secs_f64(time.min(LONGEST) / 1000.);
            if let Some(path) = path {
                let lasts = if still { Duration::ZERO } else { time };
                let now = cx.background_executor().now();
                time = this.moves.begin(path, present, lasts, now);
            }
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
    show(owner, present, until, interrupt, None, report, window, cx).0
}

/// As `view_presence` for a root that comes and goes along `path`, with its place in this frame.
#[allow(clippy::too_many_arguments)]
pub fn view_presence_along<T: 'static>(
    owner: WeakEntity<T>,
    present: bool,
    milliseconds: f64,
    interrupt: Interrupt,
    path: Path,
    report: Option<Report<T>>,
    window: &mut Window,
    cx: &mut App,
) -> (bool, MotionFrame) {
    let until = Until::Time(milliseconds);
    let (there, at) = show(
        owner,
        present,
        until,
        interrupt,
        Some(path),
        report,
        window,
        cx,
    );
    let (path, at) = at.unwrap_or((path, None));
    (there, path.frame(at, window.viewport_size()))
}

/// Whether the content is there, and how far each channel of the path is while it is on its way.
#[allow(clippy::too_many_arguments)]
fn show<T: 'static>(
    owner: WeakEntity<T>,
    present: bool,
    until: Until,
    interrupt: Interrupt,
    path: Option<Path>,
    report: Option<Report<T>>,
    window: &mut Window,
    cx: &mut App,
) -> (bool, Option<(Path, Option<[f64; 3]>)>) {
    let id = ("proto-view-presence", owner.entity_id());
    let presence = window.use_keyed_state(id, cx, |_, _| Presence::new());
    let (phase, moves) = {
        let presence = presence.read(cx);
        let now = cx.background_executor().now();
        let moves = &presence.moves;
        let moves = path.map(|path| (moves.path.unwrap_or(path), Some(moves.at(now))));
        (presence.phase, moves)
    };
    let at = match phase {
        "mounting" | "unmounting" => moves,
        "absent" if until.lasts() => path.map(|path| (path, Some([0.; 3]))),
        _ => None,
    };
    if moves.is_some() && phase.ends_with("mounting") {
        window.request_animation_frame();
    }
    let presence = presence.downgrade();
    window.defer(cx, move |_, app| {
        if let Some(presence) = presence.upgrade() {
            let path = path.as_ref();
            Presence::commit(
                &presence, present, until, interrupt, path, owner, report, app,
            );
        }
    });
    (present || phase != "absent", at)
}
