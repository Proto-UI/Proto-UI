//! Transitions that style tokens declare.
//!
//! GPUI draws a style as it is and has no transition of its own. This module keeps what each
//! element last showed and, when a render resolves a different style, moves to it over the time
//! that the element's tokens give.
use gpui::*;
use std::time::Duration;
// The standard clock of `std` panics in a browser.
use web_time::Instant;

type Curve = [f32; 4];
const STANDARD: Curve = [0.4, 0., 0.2, 1.];

/// The parts of a style that can move, named as in CSS.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Properties {
    color: bool,
    background: bool,
    border: bool,
    shadow: bool,
    opacity: bool,
    transform: bool,
}

impl Properties {
    const ALL: Self = Self {
        color: true,
        background: true,
        border: true,
        shadow: true,
        opacity: true,
        transform: true,
    };

    /// The value of a `transition-` token.
    fn parse(value: &str) -> Option<Self> {
        let list = match value {
            "all" => return Some(Self::ALL),
            "none" => return Some(Self::default()),
            "colors" => "color,background-color,border-color",
            "opacity" => "opacity",
            "shadow" => "box-shadow",
            "transform" => "transform",
            _ => value.strip_prefix('[')?.strip_suffix(']')?,
        };
        let mut out = Self::default();
        for name in list.split(',') {
            match name {
                "all" => out = Self::ALL,
                "color" => out.color = true,
                "background" | "background-color" => out.background = true,
                "border" | "border-color" => out.border = true,
                "box-shadow" => out.shadow = true,
                "opacity" => out.opacity = true,
                "transform" | "translate" => out.transform = true,
                _ => {}
            }
        }
        Some(out)
    }
}

/// The timing that a list of style tokens declares. A later token replaces an earlier one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timing {
    properties: Properties,
    duration: Duration,
    curve: Curve,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            properties: Properties::default(),
            duration: Duration::from_millis(150),
            curve: STANDARD,
        }
    }
}

impl Timing {
    /// Takes the part of the timing that `token` gives, if it gives one.
    pub fn read(&mut self, token: &str) {
        if token == "transition" {
            self.properties = Properties::ALL;
        } else if let Some(value) = token.strip_prefix("transition-") {
            self.properties = Properties::parse(value).unwrap_or(self.properties);
        } else if let Some(value) = token.strip_prefix("duration-") {
            let number = value
                .strip_prefix('[')
                .and_then(|v| v.strip_suffix("ms]"))
                .unwrap_or(value);
            if let Ok(ms) = number.parse() {
                self.duration = Duration::from_millis(ms);
            }
        } else if let Some(value) = token.strip_prefix("ease-") {
            self.curve = parse_curve(value).unwrap_or(self.curve);
        }
    }
}

fn parse_curve(value: &str) -> Option<Curve> {
    Some(match value {
        "linear" => [0., 0., 1., 1.],
        "in" => [0.4, 0., 1., 1.],
        "out" => [0., 0., 0.2, 1.],
        "in-out" => STANDARD,
        _ => {
            let mut points = value
                .strip_prefix("[cubic-bezier(")?
                .strip_suffix(")]")?
                .split(',')
                .map(|n| n.trim().parse::<f32>().ok());
            [
                points.next()??,
                points.next()??,
                points.next()??,
                points.next()??,
            ]
        }
    })
}

/// The value of a CSS cubic Bézier curve at `x`. It can pass 1 before it ends there.
fn ease([x1, y1, x2, y2]: Curve, x: f32) -> f32 {
    if x <= 0. || x >= 1. {
        return x.clamp(0., 1.);
    }
    let at = |a: f32, b: f32, t: f32| {
        3. * (1. - t) * (1. - t) * t * a + 3. * (1. - t) * t * t * b + t * t * t
    };
    let (mut low, mut high) = (0., 1.);
    for _ in 0..24 {
        let middle = (low + high) / 2.;
        if at(x1, x2, middle) < x {
            low = middle;
        } else {
            high = middle;
        }
    }
    at(y1, y2, (low + high) / 2.)
}

fn mix(from: f32, to: f32, t: f32) -> f32 {
    from + (to - from) * t
}

/// Colors mix in premultiplied RGB, as CSS mixes them, so a transparent end adds no hue.
fn mix_color(from: Hsla, to: Hsla, t: f32) -> Hsla {
    let (a, b) = (Rgba::from(from), Rgba::from(to));
    let alpha = mix(a.a, b.a, t).clamp(0., 1.);
    if alpha == 0. {
        return Hsla { a: 0., ..to };
    }
    let channel = |x: f32, y: f32| (mix(x * a.a, y * b.a, t) / alpha).clamp(0., 1.);
    Rgba {
        r: channel(a.r, b.r),
        g: channel(a.g, b.g),
        b: channel(a.b, b.b),
        a: alpha,
    }
    .into()
}

/// What an element shows of the properties that can move.
#[derive(Clone, Debug, Default, PartialEq)]
struct Look {
    opacity: Option<f32>,
    color: Option<Hsla>,
    background: Option<Background>,
    border: Option<Hsla>,
    shadow: Vec<BoxShadow>,
    /// GPUI has no transform. A resolver moves a relative element with its insets.
    inset: [Option<Length>; 4],
}

impl Look {
    fn read(style: &StyleRefinement) -> Self {
        Self {
            opacity: style.opacity,
            color: style.text.color,
            background: style.background.as_ref().and_then(Fill::color),
            border: style.border_color,
            shadow: style.box_shadow.clone().unwrap_or_default(),
            inset: [
                style.inset.top,
                style.inset.right,
                style.inset.bottom,
                style.inset.left,
            ],
        }
    }

    fn write(&self, style: &mut StyleRefinement) {
        style.opacity = self.opacity;
        style.text.color = self.color;
        style.background = self.background.map(Fill::Color);
        style.border_color = self.border;
        if style.box_shadow.is_some() || !self.shadow.is_empty() {
            style.box_shadow = Some(self.shadow.clone());
        }
        [
            style.inset.top,
            style.inset.right,
            style.inset.bottom,
            style.inset.left,
        ] = self.inset;
    }

    /// The look between two others. A property that the timing leaves out is at its end already.
    fn between(from: &Self, to: &Self, t: f32, on: Properties) -> Self {
        let mut out = to.clone();
        if on.opacity && (from.opacity.is_some() || to.opacity.is_some()) {
            let value = mix(from.opacity.unwrap_or(1.), to.opacity.unwrap_or(1.), t);
            out.opacity = Some(value.clamp(0., 1.));
        }
        if let (true, Some(a), Some(b)) = (on.color, from.color, to.color) {
            out.color = Some(mix_color(a, b, t));
        }
        if let (true, Some(a), Some(b)) = (on.border, from.border, to.border) {
            out.border = Some(mix_color(a, b, t));
        }
        if on.background && (from.background.is_some() || to.background.is_some()) {
            // A gradient has no solid color and changes at once.
            let solid =
                |fill: Option<Background>| fill.map_or(Some(transparent_black()), |b| b.as_solid());
            if let (Some(a), Some(b)) = (solid(from.background), solid(to.background)) {
                out.background = Some(mix_color(a, b, t).into());
            }
        }
        if on.shadow {
            out.shadow = mix_shadows(&from.shadow, &to.shadow, t);
        }
        if on.transform {
            for ((out, from), to) in out.inset.iter_mut().zip(from.inset).zip(to.inset) {
                let (Some(from), Some(to)) = (inset_pixels(from), inset_pixels(to)) else {
                    continue;
                };
                if from != to {
                    *out = Some(px(mix(from, to, t)).into());
                }
            }
        }
        out
    }
}

/// An inset in pixels. One that is not set leaves the element in place, as zero does.
fn inset_pixels(inset: Option<Length>) -> Option<f32> {
    match inset {
        None => Some(0.),
        Some(Length::Definite(DefiniteLength::Absolute(AbsoluteLength::Pixels(value)))) => {
            Some(value.into())
        }
        _ => None,
    }
}

fn mix_shadows(from: &[BoxShadow], to: &[BoxShadow], t: f32) -> Vec<BoxShadow> {
    // A missing layer is the other one with no size and no color.
    let missing = |other: &BoxShadow| BoxShadow {
        color: Hsla {
            a: 0.,
            ..other.color
        },
        offset: Point::default(),
        blur_radius: px(0.),
        spread_radius: px(0.),
        inset: other.inset,
    };
    let pixels = |a: Pixels, b: Pixels| px(mix(a.into(), b.into(), t));
    // The layers of a ring are the last two, so the lists have their ends in common.
    let count = from.len().max(to.len());
    let layer = |list: &[BoxShadow], index: usize| {
        (index + list.len())
            .checked_sub(count)
            .map(|at| list[at].clone())
    };
    (0..count)
        .map(|index| {
            let (a, b) = match (layer(from, index), layer(to, index)) {
                (Some(a), Some(b)) if a.inset == b.inset => (a, b),
                (_, Some(b)) => (missing(&b), b),
                (Some(a), None) => {
                    let none = missing(&a);
                    (a, none)
                }
                (None, None) => unreachable!("the index is below one of the lengths"),
            };
            BoxShadow {
                color: mix_color(a.color, b.color, t),
                offset: point(
                    pixels(a.offset.x, b.offset.x),
                    pixels(a.offset.y, b.offset.y),
                ),
                blur_radius: pixels(a.blur_radius, b.blur_radius).max(px(0.)),
                spread_radius: pixels(a.spread_radius, b.spread_radius),
                inset: b.inset,
            }
        })
        .collect()
}

/// What one element shows now and where it is going.
struct Motion {
    from: Look,
    to: Look,
    timing: Timing,
    started: Option<Instant>,
}

impl Motion {
    fn new(look: Look, timing: Timing) -> Self {
        Self {
            from: look.clone(),
            to: look,
            timing,
            started: None,
        }
    }

    /// Goes to `target` from what is on screen now, with the timing of the new style, and gives
    /// what to draw at `now`.
    fn go(&mut self, target: Look, timing: Timing, still: bool, now: Instant) -> Look {
        if target != self.to {
            self.from = self.at(now);
            self.to = target;
            self.timing = timing;
            let moves = timing.properties != Properties::default() && !timing.duration.is_zero();
            self.started = moves.then_some(now);
        }
        if still {
            self.started = None;
        }
        let look = self.at(now);
        if self.progress(now) >= 1. {
            self.started = None;
        }
        look
    }

    fn progress(&self, now: Instant) -> f32 {
        self.started.map_or(1., |started| {
            now.saturating_duration_since(started).as_secs_f32()
                / self.timing.duration.as_secs_f32()
        })
    }

    fn at(&self, now: Instant) -> Look {
        let progress = self.progress(now);
        if progress >= 1. {
            return self.to.clone();
        }
        let t = ease(self.timing.curve, progress);
        Look::between(&self.from, &self.to, t, self.timing.properties)
    }
}

/// Moves the style of the element `id` from what it last showed to `style`, as `timing` says.
/// The style changes at once when the application asks for reduced motion.
pub fn transition(
    id: impl Into<ElementId>,
    timing: Timing,
    style: &mut StyleRefinement,
    window: &mut Window,
    cx: &mut App,
) {
    let target = Look::read(style);
    let first = target.clone();
    let motion = window.use_keyed_state(id, cx, |_, _| Motion::new(first, timing));
    let (still, now) = (cx.reduce_motion(), Instant::now());
    // The view already draws; only the next frame needs another render.
    let (look, moving) = motion.update(cx, |motion, _| {
        let look = motion.go(target, timing, still, now);
        (look, motion.started.is_some())
    });
    look.write(style);
    if moving {
        window.request_animation_frame();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn timed(tokens: &str) -> Timing {
        let mut out = Timing::default();
        tokens.split(' ').for_each(|token| out.read(token));
        out
    }

    const RAISED: &str = "transition-all duration-200 ease-[cubic-bezier(0.34,1.8,0.64,1)]";

    fn look(offset: f32) -> Look {
        Look {
            shadow: vec![BoxShadow {
                color: black(),
                offset: point(px(4. - offset), px(4. - offset)),
                blur_radius: px(0.),
                spread_radius: px(0.),
                inset: false,
            }],
            inset: [Some(px(offset).into()), None, None, Some(px(offset).into())],
            ..Look::default()
        }
    }

    fn top(look: &Look) -> f32 {
        inset_pixels(look.inset[0]).unwrap()
    }

    #[test]
    fn later_tokens_replace_earlier_timing() {
        let rest = timed(RAISED);
        assert_eq!(rest.duration, Duration::from_millis(200));
        assert_eq!(rest.curve, [0.34, 1.8, 0.64, 1.]);
        let pressed = timed(&format!("{RAISED} duration-100 ease-out"));
        assert_eq!(pressed.duration, Duration::from_millis(100));
        assert_eq!(pressed.curve, [0., 0., 0.2, 1.]);
        let none = timed("transition-all transition-none");
        assert_eq!(none.properties, Properties::default());
    }

    #[test]
    fn a_release_overshoots_and_keeps_the_shadow_in_step() {
        let timing = timed(RAISED);
        let start = Instant::now();
        let mut motion = Motion::new(look(4.), timing);
        assert_eq!(motion.go(look(0.), timing, false, start), look(4.));
        let half = motion.at(start + Duration::from_millis(100));
        assert!((top(&half) + 0.704).abs() < 0.01, "{half:?}");
        assert!((f32::from(half.shadow[0].offset.y) + top(&half) - 4.).abs() < 0.001);
        assert_eq!(half.shadow[0].color.a, 1.);
        let end = start + Duration::from_millis(200);
        assert_eq!(motion.go(look(0.), timing, false, end), look(0.));
        assert!(motion.started.is_none());
    }

    #[test]
    fn a_new_target_starts_from_what_is_on_screen() {
        let timing = timed("transition-all duration-100 ease-linear");
        let start = Instant::now();
        let mut motion = Motion::new(look(0.), timing);
        motion.go(look(4.), timing, false, start);
        let turn = start + Duration::from_millis(50);
        assert!((top(&motion.go(look(0.), timing, false, turn)) - 2.).abs() < 0.001);
    }

    #[test]
    fn stillness_and_unlisted_properties_change_at_once() {
        let timing = timed(RAISED);
        let start = Instant::now();
        assert_eq!(
            Motion::new(look(0.), timing).go(look(4.), timing, true, start),
            look(4.)
        );
        let colors = timed("transition-colors");
        assert_eq!(
            Motion::new(look(0.), colors).go(look(4.), colors, false, start),
            look(4.)
        );
    }
}
