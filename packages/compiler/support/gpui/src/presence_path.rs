//! The path of `def.view.presence`: where a root comes from and where it goes.
//!
//! A path has a time and a curve, not a spring. A change of mind goes back from where the root is, in
//! the time that it needed to get there. The rule is `PresencePath` of `@proto.ui/module-presence`.
use crate::{
    transition::ease,
    view_motion::{MotionElement, MotionFrame},
    view_presence::{Interrupt, Until},
};
use gpui::*;
use std::{cell::Cell, rc::Rc, time::Duration};
use web_time::Instant;

/// Pixels, root text sizes and a share of a box.
pub type Length = [f64; 3];

/// One end of the path. A channel that one end has the other has too.
#[derive(Clone, Copy, Debug, Default)]
pub struct End {
    pub opacity: Option<f64>,
    /// From the top of the window, with a share of its height.
    pub top: Option<Length>,
    /// Across and down, each with a share of the root itself.
    pub translate: Option<[Length; 2]>,
}

/// The curves are those of the opacity, of the top and of the translation.
#[derive(Clone, Copy, Debug)]
pub struct Path {
    pub closed: End,
    pub entered: End,
    pub curves: [[f32; 4]; 3],
}

const OPACITY: usize = 0;
const TOP: usize = 1;
const TRANSLATE: usize = 2;

type Value = [f64; 6];

/// The translation of the case that holds, if it has one.
pub fn case(name: &str, cases: &[(&str, [Length; 2])]) -> Option<[Length; 2]> {
    let mut cases = cases.iter();
    cases.find(|(case, _)| *case == name).map(|(_, way)| *way)
}

impl End {
    fn values(&self) -> [Value; 3] {
        let six = |a: Length, b: Length| [a[0], a[1], a[2], b[0], b[1], b[2]];
        let [across, down] = self.translate.unwrap_or_default();
        let opacity = [self.opacity.unwrap_or(1.), 0., 0.];
        [
            six(opacity, Length::default()),
            six(self.top.unwrap_or_default(), Length::default()),
            six(across, down),
        ]
    }
}

/// The way of one channel.
#[derive(Clone, Copy)]
struct Move {
    from: Value,
    to: Value,
    /// Where this way began before it was turned back, so that a second turn is as short.
    start: Value,
    factor: f64,
}

impl Move {
    fn still(at: Value) -> Self {
        Self {
            from: at,
            to: at,
            start: at,
            factor: 1.,
        }
    }

    /// How far it is on its curve, which can be outside 0 and 1.
    fn done(&self, curve: [f32; 4], share: f64) -> f64 {
        let time = if self.factor > 0. {
            share / self.factor
        } else {
            1.
        };
        f64::from(ease(curve, time as f32))
    }

    fn at(&self, done: f64) -> Value {
        std::array::from_fn(|i| self.from[i] + (self.to[i] - self.from[i]) * done)
    }

    fn turn(&self, to: Value, done: f64) -> Self {
        let from = self.at(done);
        if done < 1. && self.start == to {
            Self {
                from,
                to,
                start: self.to,
                factor: (done * self.factor + 1. - self.factor).abs().min(1.),
            }
        } else {
            Self {
                from,
                to,
                start: from,
                factor: 1.,
            }
        }
    }
}

struct Way {
    /// Where the root last went. Nothing before its first frame.
    present: Option<bool>,
    /// When it began and how long it takes at most, while it moves.
    runs: Option<(Instant, Duration)>,
    moves: [Move; 3],
    size: Rc<Cell<Size<Pixels>>>,
}

impl Way {
    fn new(path: &Path) -> Self {
        Self {
            present: None,
            runs: None,
            moves: path.closed.values().map(Move::still),
            size: Rc::default(),
        }
    }

    /// Leads the root on to `now`. A time below zero has no way at all.
    fn go(&mut self, path: &Path, present: bool, time: f64, interrupt: Interrupt, now: Instant) {
        let share = self.runs.map_or(1., |(began, time)| {
            now.saturating_duration_since(began).as_secs_f64() / time.as_secs_f64()
        });
        let ran = self.runs.is_some();
        if self.moves.iter().all(|way| share >= way.factor) {
            self.runs = None;
        }
        // The phase has to end before the next one begins.
        if self.present == Some(present) || ran && interrupt == Interrupt::Wait {
            return;
        }
        let first = self.present.replace(present).is_none();
        let (source, target) = if present {
            (path.closed, path.entered)
        } else {
            (path.entered, path.closed)
        };
        // A case without a translation has no way from or to it.
        let known = source.translate.is_some() == target.translate.is_some();
        let ways = known && (present || !first) && time > 0. && time.is_finite();
        let (source, target) = (source.values(), target.values());
        if !ways || !first && interrupt == Interrupt::Immediate {
            self.moves = target.map(Move::still);
            self.runs = None;
            return;
        }
        for (i, way) in self.moves.iter_mut().enumerate() {
            // The cases can have changed while the root was at rest.
            if !ran {
                *way = Move::still(source[i]);
            }
            *way = way.turn(target[i], way.done(path.curves[i], share));
        }
        self.runs = Some((now, Duration::from_secs_f64(time.min(1e12) / 1000.)));
    }

    fn values(&self, path: &Path, now: Instant) -> [Value; 3] {
        let share = self.runs.map_or(1., |(began, time)| {
            now.saturating_duration_since(began).as_secs_f64() / time.as_secs_f64()
        });
        std::array::from_fn(|i| {
            let way = self.moves[i];
            way.at(way.done(path.curves[i], share.min(way.factor)))
        })
    }
}

/// Where the path has led the root in this frame.
pub struct PathFrame {
    frame: MotionFrame,
    opacity: Option<f32>,
    top: Option<Pixels>,
    until: Until,
}

impl PathFrame {
    /// When the phase ends.
    pub fn until(&self) -> Until {
        self.until
    }

    /// Takes the opacity over until the root has entered. Then the root has its own again, as it
    /// has its own translation.
    pub fn fade(&self, style: &mut StyleRefinement) {
        if self.opacity.is_some() {
            style.opacity = self.opacity;
        }
    }

    /// Puts the root, which `framed` holds in the middle, at the top that the path gives it.
    pub fn stand(&self, style: &mut StyleRefinement) {
        if let Some(top) = self.top {
            style.align_self = Some(AlignItems::FlexStart);
            style.inset.top = Some(top.into());
        }
    }

    /// Takes off what the layout has moved out already, as shares across and down.
    pub fn past(mut self, outward: [f64; 2]) -> Self {
        self.frame.yield_to(outward);
        self
    }

    /// Draws `element` where the path has moved it.
    pub fn place<E: IntoElement>(&self, element: E) -> MotionElement<E::Element> {
        self.frame.place(element)
    }
}

/// Leads the component `owner` along `path` for the frame that is being rendered, in `time`
/// milliseconds. With reduced motion it is there at once.
pub fn presence_path(
    owner: EntityId,
    present: bool,
    time: f64,
    interrupt: Interrupt,
    path: Path,
    window: &mut Window,
    cx: &mut App,
) -> PathFrame {
    let now = cx.background_executor().now();
    let lasts = time.is_finite() && time >= 0.;
    let time = if cx.reduce_motion() { 0. } else { time };
    let way = window.use_keyed_state(("proto-presence-path", owner), cx, |_, _| Way::new(&path));
    let (values, moving, size) = way.update(cx, |way, _| {
        way.go(&path, present, time, interrupt, now);
        (way.values(&path, now), way.runs.is_some(), way.size.clone())
    });
    if moving {
        window.request_animation_frame();
    }
    let rem = f64::from(window.rem_size());
    let room = f64::from(window.viewport_size().height);
    let entered = present && !moving;
    let [across, text_across, own_across, down, text_down, own_down] = if entered {
        Value::default()
    } else {
        values[TRANSLATE]
    };
    let [px_top, text_top, share_top, ..] = values[TOP];
    PathFrame {
        frame: MotionFrame::at(
            [across + text_across * rem, down + text_down * rem],
            [own_across, own_down],
            size,
        ),
        opacity: (!entered && path.closed.opacity.is_some())
            .then(|| values[OPACITY][0].clamp(0., 1.) as f32),
        top: path
            .closed
            .top
            .map(|_| px((px_top + text_top * rem + share_top * room) as f32)),
        until: if lasts {
            Until::Rest(moving)
        } else {
            Until::Now
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn end(opacity: f64) -> End {
        End {
            opacity: Some(opacity),
            ..Default::default()
        }
    }

    #[test]
    fn a_change_of_mind_goes_back_from_here_in_the_time_it_took() {
        let path = Path {
            closed: end(0.),
            entered: end(1.),
            curves: [[0., 0., 1., 1.]; 3],
        };
        let start = Instant::now();
        let after = |ms| start + Duration::from_millis(ms);
        let mut way = Way::new(&path);
        let mut look = |present, ms, how| {
            way.go(&path, present, 100., how, after(ms));
            let opacity = way.values(&path, after(ms))[OPACITY][0];
            ((opacity * 100.).round(), way.runs.is_some())
        };
        use Interrupt::*;
        assert_eq!(
            look(false, 0, Reverse),
            (0., false),
            "closed from the start"
        );
        assert_eq!(look(true, 0, Reverse), (0., true));
        assert_eq!(look(true, 40, Reverse), (40., true));
        assert_eq!(look(false, 40, Reverse), (40., true));
        assert_eq!(look(false, 60, Reverse), (20., true));
        assert_eq!(look(true, 60, Reverse), (20., true));
        assert_eq!(look(true, 139, Reverse), (99., true));
        assert_eq!(look(true, 140, Reverse), (100., false));
        // A phase that is waited for ends first, and says so in a frame of its own.
        assert_eq!(look(false, 200, Wait), (100., true));
        assert_eq!(look(true, 250, Wait), (50., true));
        assert_eq!(look(true, 300, Wait), (0., false));
        assert_eq!(look(true, 301, Wait), (0., true));
        assert_eq!(look(false, 350, Immediate), (0., false));
    }
}
