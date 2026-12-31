//! The way of a root between closed and entered, for `def.view.presence` with both ends.
//!
//! It follows `presence-path.ts` of the Web: a change of mind goes back from where a channel is, in
//! the time that it needed to get there. The root's own style takes over once it has entered.
use crate::view_motion::MotionFrame;
use gpui::{Pixels, Size};
use std::time::Duration;
use web_time::Instant;

/// Both ends of one channel, and the cubic curve between them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Channel<T> {
    pub closed: T,
    pub entered: T,
    pub easing: [f64; 4],
}

/// Across and down, or nothing where no case of the path holds.
pub type Translation = Option<[[f64; 2]; 2]>;

/// A length has pixels and a share. That of `top` is a share of the window, and that of a
/// translation a share of the root.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Path {
    pub opacity: Option<Channel<f64>>,
    pub top: Option<Channel<[f64; 2]>>,
    pub translate: Option<Channel<Translation>>,
}

impl Path {
    /// Whether it leads anywhere. A phase of one that does not ends at once.
    fn known(&self) -> bool {
        self.translate
            .is_none_or(|channel| channel.closed.is_some() && channel.entered.is_some())
    }

    fn easings(&self) -> [Option<[f64; 4]>; 3] {
        [
            self.opacity.map(|channel| channel.easing),
            self.top.map(|channel| channel.easing),
            self.translate.map(|channel| channel.easing),
        ]
    }

    /// Where a root is whose channels are at `at`. The style of the root has the entered `top`.
    pub(crate) fn frame(&self, at: Option<[f64; 3]>, window: Size<Pixels>) -> MotionFrame {
        let mut frame = MotionFrame::resting();
        let Some([opacity, top, translate]) = at.filter(|_| self.known()) else {
            return frame;
        };
        let between = |closed: f64, entered: f64, at: f64| closed + (entered - closed) * at;
        if let Some(Channel {
            closed, entered, ..
        }) = self.opacity
        {
            frame.opacity = between(closed, entered, opacity) as f32;
        }
        if let Some(Channel {
            closed, entered, ..
        }) = self.top
        {
            let [px, share] = [0, 1].map(|i| (closed[i] - entered[i]) * (1. - top));
            frame.offset[1] += px + share * f64::from(window.height);
        }
        if let Some(Channel {
            closed: Some(closed),
            entered: Some(entered),
            ..
        }) = self.translate
        {
            for axis in 0..2 {
                let [px, share] =
                    [0, 1].map(|i| between(closed[axis][i], entered[axis][i], translate));
                frame.offset[axis] += px;
                frame.slide[axis] = share;
            }
        }
        frame
    }
}

/// The height of the curve at the share `x` of its time.
fn ease([x1, y1, x2, y2]: [f64; 4], x: f64) -> f64 {
    let along = |a: f64, b: f64, t: f64| {
        let rest = 1. - t;
        3. * rest * rest * t * a + 3. * rest * t * t * b + t * t * t
    };
    if x <= 0. || x >= 1. {
        return x.clamp(0., 1.);
    }
    let (mut low, mut high) = (0., 1.);
    for _ in 0..40 {
        let middle = (low + high) / 2.;
        if along(x1, x2, middle) < x {
            low = middle;
        } else {
            high = middle;
        }
    }
    along(y1, y2, (low + high) / 2.)
}

#[derive(Clone, Copy)]
struct Move {
    from: f64,
    to: f64,
    /// Where this way began before it was turned back, so that a second turn is as short.
    start: f64,
    factor: f64,
    easing: [f64; 4],
}

/// How far each channel is: 0 is closed, 1 is entered.
#[derive(Default)]
pub(crate) struct Moves {
    channels: [Option<Move>; 3],
    began: Option<Instant>,
    lasts: Duration,
    /// The path of the phase that runs. It keeps the case that it began with.
    pub(crate) path: Option<Path>,
}

impl Moves {
    fn done(&self, step: &Move, now: Instant) -> f64 {
        let time = self.lasts.as_secs_f64() * step.factor;
        let spent = self
            .began
            .map_or(0., |began| now.duration_since(began).as_secs_f64());
        if spent < time {
            ease(step.easing, spent / time)
        } else {
            1.
        }
    }

    pub(crate) fn at(&self, now: Instant) -> [f64; 3] {
        self.channels.map(|step| {
            step.map_or(1., |step| {
                step.from + (step.to - step.from) * self.done(&step, now)
            })
        })
    }

    /// Begins the way there or back, and returns how long it takes.
    pub(crate) fn begin(
        &mut self,
        path: &Path,
        entering: bool,
        lasts: Duration,
        now: Instant,
    ) -> Duration {
        self.path = Some(*path);
        if !path.known() {
            self.channels = [None; 3];
            return Duration::ZERO;
        }
        let to = if entering { 1. } else { 0. };
        let easings = path.easings();
        let mut longest: f64 = 0.;
        let next = [0, 1, 2].map(|i| {
            let easing = easings[i]?;
            let (mut from, mut factor) = (1. - to, 1.);
            let mut start = from;
            if let Some(last) = self.channels[i] {
                let done = self.done(&last, now);
                if done < 1. {
                    from = last.from + (last.to - last.from) * done;
                    start = from;
                    if last.start == to {
                        factor = (done * last.factor + 1. - last.factor).abs().min(1.);
                        start = last.to;
                    }
                }
            }
            longest = longest.max(factor);
            Some(Move {
                from,
                to,
                start,
                factor,
                easing,
            })
        });
        self.channels = next;
        self.began = Some(now);
        self.lasts = lasts;
        lasts.mul_f64(longest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINEAR: [f64; 4] = [0., 0., 1., 1.];

    #[test]
    fn a_way_turns_back_in_the_time_that_it_took() {
        let path = Path {
            opacity: Some(Channel {
                closed: 0.,
                entered: 0.8,
                easing: LINEAR,
            }),
            ..Path::default()
        };
        let mut moves = Moves::default();
        let start = Instant::now();
        let ms = |ms: u64| start + Duration::from_millis(ms);
        let lasts = Duration::from_millis(200);
        assert_eq!(moves.begin(&path, true, lasts, start), lasts);
        assert!((moves.at(ms(60))[0] - 0.3).abs() < 1e-6);
        let back = moves.begin(&path, false, lasts, ms(60));
        assert!((back.as_secs_f64() - 0.06).abs() < 1e-6);
        assert!((moves.at(ms(90))[0] - 0.15).abs() < 1e-6);
        // Turned again at half of the way back, it has the rest of the whole time.
        let there = moves.begin(&path, true, lasts, ms(90));
        assert!((there.as_secs_f64() - 0.17).abs() < 1e-6);
        assert_eq!(moves.at(ms(300))[0], 1.);
    }

    #[test]
    fn a_curve_is_that_of_css() {
        assert!((ease([0., 0., 0.58, 1.], 0.5) - 0.6846).abs() < 1e-3);
        assert!((ease([0.2, 0., 0., 1.], 0.25) - 0.6072).abs() < 1e-3);
        assert_eq!((ease(LINEAR, 0.), ease(LINEAR, 1.)), (0., 1.));
    }
}
