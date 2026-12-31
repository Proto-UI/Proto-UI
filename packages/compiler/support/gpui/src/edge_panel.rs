//! `availableLayout` of `def.view.overlay`: a panel on an edge of the window.
//!
//! The rules are those of `packages/modules/positioning/src/available-layout.ts` and
//! `web/layout-settle.ts`: a direct value is there at once, and one that settles is reached on its
//! spring, from what is drawn now and with the speed that the direct values had last.
use crate::view_motion::{MotionElement, MotionFrame, Spring, State};
use gpui::*;
use std::{cell::Cell, collections::HashMap, rc::Rc, time::Duration};
use web_time::Instant;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edge {
    Top,
    Right,
    Bottom,
    Left,
}

impl Edge {
    pub fn named(name: &str) -> Self {
        match name {
            "top" => Self::Top,
            "right" => Self::Right,
            "left" => Self::Left,
            _ => Self::Bottom,
        }
    }

    fn across(self) -> bool {
        matches!(self, Self::Left | Self::Right)
    }
}

/// How far the panel reaches into the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Extent {
    /// As far as its content asks for, between the minimum and the maximum.
    Intrinsic,
    /// A fraction of the maximum.
    Fraction,
}

impl Extent {
    pub fn named(name: &str) -> Self {
        match name {
            "fraction" => Self::Fraction,
            _ => Self::Intrinsic,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unit {
    Logical,
    RootText,
    Available,
    AvailableMinusRootText,
}

impl Unit {
    pub fn named(name: &str) -> Self {
        match name {
            "root-text" => Self::RootText,
            "available" => Self::Available,
            "available-minus-root-text" => Self::AvailableMinusRootText,
            _ => Self::Logical,
        }
    }

    fn length(self, value: f64, available: f64, rem: f64) -> Option<f64> {
        let share = self != Self::Available || value <= 1.;
        let length = match self {
            Self::Logical => value,
            Self::RootText => value * rem,
            Self::Available => value * available,
            Self::AvailableMinusRootText => (available - value * rem).max(0.),
        };
        (value >= 0. && share && length.is_finite()).then_some(length)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct EdgeLayout {
    pub edge: Edge,
    pub extent: Extent,
    pub fraction: f64,
    pub minimum: (Unit, f64),
    pub maximum: (Unit, f64),
    /// How far the panel has left by its edge, in sizes of its own.
    pub displacement: f64,
    /// The room to the edge and to both sides, in px.
    pub inset: f64,
    /// Up to this fraction the room is whole. Then it closes until 1.
    pub inset_until: f64,
    /// The response and the damping of the spring that leads to these values.
    pub settle: Option<[f64; 2]>,
}

/// The fraction and the displacement.
type Shares = [f64; 2];

/// Half a device pixel of a dense screen in a box of about 1000 px, and 4 px per second.
const AT_REST: State = State {
    position: 0.00015,
    velocity: 0.004,
};
/// How far back the speed of a hand is taken. A hand that rests longer has none.
const MEMORY: Duration = Duration::from_millis(80);
const TRACE: usize = 24;

#[derive(Default)]
struct Panel {
    state: [State; 2],
    target: Option<Shares>,
    trace: Vec<(Instant, Shares)>,
    /// When the spring last advanced and what it is, while it moves.
    runs: Option<(Instant, Spring)>,
    intrinsic: bool,
    size: Rc<Cell<Size<Pixels>>>,
}

impl Panel {
    fn rest(&mut self, at: Shares) {
        self.state = at.map(State::still);
        self.runs = None;
    }

    fn reset(&mut self) {
        self.target = None;
        self.trace.clear();
        self.runs = None;
    }

    /// Leads the panel on to `now` and returns what to draw.
    fn aim(&mut self, next: Shares, by: Option<Spring>, still: bool, now: Instant) -> Shares {
        // The way up to now belongs to the target and the spring that were there until now.
        if let (Some((last, spring)), Some(target)) = (self.runs, self.target) {
            let seconds = now.saturating_duration_since(last).as_secs_f64();
            for (state, target) in self.state.iter_mut().zip(target) {
                *state = state.advance(target, spring, seconds);
            }
        }
        let last = self.target.replace(next);
        let changed = last != Some(next);
        let Some(spring) = by else {
            self.rest(next);
            if changed || self.trace.is_empty() {
                if self.trace.len() == TRACE {
                    self.trace.remove(0);
                }
                self.trace.push((now, next));
            }
            return next;
        };
        if last.is_none() || still {
            self.rest(next);
        } else if changed || !self.trace.is_empty() {
            self.carry_on(now);
            self.runs = Some((now, spring));
        } else if let Some((at, by)) = &mut self.runs {
            (*at, *by) = (now, spring);
        }
        self.trace.clear();
        // Behind its edge there is nothing to see of a swing, and it must not come back from there.
        if self.state[1].position >= 1. {
            self.state[1] = State::still(1.);
        }
        let mut ways = self.state.iter().zip(next);
        if ways.all(|(state, target)| state.rests(target, AT_REST, 1.)) {
            self.rest(next);
        }
        self.shown()
    }

    /// The spring takes over the speed of the hand.
    fn carry_on(&mut self, now: Instant) {
        let near = |(at, _): &&(Instant, Shares)| now.saturating_duration_since(*at) <= MEMORY;
        let (Some(last), Some(first)) = (self.trace.last(), self.trace.iter().find(near)) else {
            return;
        };
        let seconds = last.0.saturating_duration_since(first.0).as_secs_f64();
        if seconds > 0. {
            for (i, state) in self.state.iter_mut().enumerate() {
                state.velocity = (last.1[i] - first.1[i]) / seconds;
            }
        }
    }

    fn shown(&self) -> Shares {
        // A thrown sheet may pass its size, but never leaves its edge.
        [0, 1].map(|i| self.state[i].position.max(0.))
    }

    fn progress(&self) -> Option<f64> {
        self.runs?;
        let [fraction, displacement] = self.shown();
        let size = if self.intrinsic { 1. } else { fraction };
        Some(size.min(1.) * (1. - displacement).max(0.))
    }
}

/// The panels by the component that they belong to, so that a handle in another one finds them.
#[derive(Default)]
struct Panels(HashMap<EntityId, WeakEntity<Panel>>);

impl Global for Panels {}

/// The drawn share of the panel that `owner` draws, while a spring leads it.
pub(crate) fn progress(owner: EntityId, app: &App) -> Option<f64> {
    let panel = app.try_global::<Panels>()?.0.get(&owner)?.upgrade()?;
    panel.read(app).progress()
}

struct Placed {
    edge: Edge,
    /// The room at the edge and at both sides.
    gap: f64,
    displacement: f64,
    /// Along the edge.
    cross: f64,
    /// Away from the edge. Without a size the content decides.
    size: Option<f64>,
    minimum: f64,
    maximum: f64,
}

impl EdgeLayout {
    fn valid(&self) -> bool {
        let share = |value: f64| (0. ..=1.).contains(&value);
        share(self.fraction)
            && share(self.displacement)
            && share(self.inset_until)
            && self.inset.is_finite()
            && self.inset >= 0.
    }

    /// The room that is left around the panel at this fraction.
    fn gap(&self, fraction: f64) -> f64 {
        match self.extent {
            Extent::Intrinsic => self.inset,
            Extent::Fraction if fraction >= 1. => 0.,
            Extent::Fraction => {
                self.inset * ((1. - fraction) / (1. - self.inset_until)).clamp(0., 1.)
            }
        }
    }

    /// The largest size and the smallest one. Nothing where the panel has no room.
    fn bounds(&self, available: f64, cross: f64, rem: f64) -> Option<[f64; 2]> {
        let length = |(unit, value): (Unit, f64)| unit.length(value, available, rem);
        let largest = length(self.maximum)?.min(available);
        let smallest = length(self.minimum)?.min(largest);
        let (rests, smallest) = match self.extent {
            Extent::Intrinsic => (largest, smallest),
            Extent::Fraction => (self.fraction * largest, 0.),
        };
        let gap = self.gap(self.fraction);
        (rests > gap && cross > 2. * gap).then_some([largest, smallest])
    }
}

/// Where the panel is in this frame.
pub struct EdgeFrame {
    /// Nothing hides the panel: the layout is not possible in this window.
    place: Option<Placed>,
    size: Rc<Cell<Size<Pixels>>>,
}

impl EdgeFrame {
    /// Gives the root its size and its edge, in the frame of the window that `framed` makes.
    pub fn lay(&self, style: &mut StyleRefinement) {
        let Some(place) = &self.place else {
            style.visibility = Some(Visibility::Hidden);
            return;
        };
        let long = |value: f64| Some(Length::from(px(value.max(0.) as f32)));
        let (gap, away) = (
            long(place.gap),
            long(place.gap * (1. - place.displacement).max(0.)),
        );
        let auto = Some(Length::Auto);
        style.position = Some(Position::Absolute);
        style.margin = EdgesRefinement {
            top: long(0.),
            right: long(0.),
            bottom: long(0.),
            left: long(0.),
        };
        style.inset = EdgesRefinement {
            top: gap,
            right: auto,
            bottom: auto,
            left: gap,
        };
        match place.edge {
            Edge::Top => style.inset.top = away,
            Edge::Left => style.inset.left = away,
            Edge::Bottom => (style.inset.top, style.inset.bottom) = (auto, away),
            Edge::Right => (style.inset.left, style.inset.right) = (auto, away),
        }
        let along = [long(place.cross); 3];
        let into = [
            place.size.map_or(auto, long),
            long(place.minimum),
            long(place.maximum),
        ];
        let (width, height) = if place.edge.across() {
            (into, along)
        } else {
            (along, into)
        };
        let of = |i: usize| SizeRefinement {
            width: width[i],
            height: height[i],
        };
        (style.size, style.min_size, style.max_size) = (of(0), of(1), of(2));
    }

    /// How far the panel has left, as shares of itself across and down.
    pub fn outward(&self) -> [f64; 2] {
        self.place.as_ref().map_or([0.; 2], |place| {
            let away = place.displacement;
            match place.edge {
                Edge::Top => [0., -away],
                Edge::Right => [away, 0.],
                Edge::Bottom => [0., away],
                Edge::Left => [-away, 0.],
            }
        })
    }

    /// Draws `element` as far beyond the edge as it has left.
    pub fn place<E: IntoElement>(&self, element: E) -> MotionElement<E::Element> {
        MotionFrame::at([0.; 2], self.outward(), self.size.clone()).place(element)
    }
}

/// Leads the panel of the component `owner` to `layout`, for the frame that is being rendered.
/// With reduced motion it is there at once.
pub fn edge_layout(
    owner: EntityId,
    layout: EdgeLayout,
    window: &mut Window,
    cx: &mut App,
) -> EdgeFrame {
    let panel = window.use_keyed_state(("proto-edge-panel", owner), cx, |_, _| Panel::default());
    let known = cx.default_global::<Panels>();
    if known.0.get(&owner).is_none_or(|last| *last != panel) {
        known.0.retain(|_, panel| panel.upgrade().is_some());
        known.0.insert(owner, panel.downgrade());
    }
    let room = window.viewport_size().map(f64::from);
    let (available, cross) = if layout.edge.across() {
        (room.width, room.height)
    } else {
        (room.height, room.width)
    };
    let bounds = layout.bounds(available, cross, window.rem_size().into());
    let bounds = bounds.filter(|_| layout.valid());
    let (still, now) = (cx.reduce_motion(), cx.background_executor().now());
    let spring = layout
        .settle
        .map(|[response, damping]| Spring { response, damping })
        .filter(|spring| spring.valid());
    let (place, moves, size) = panel.update(cx, |panel, _| {
        panel.intrinsic = layout.extent == Extent::Intrinsic;
        let Some([largest, smallest]) = bounds else {
            panel.reset();
            return (None, false, panel.size.clone());
        };
        let shares = [layout.fraction, layout.displacement];
        let [fraction, displacement] = panel.aim(shares, spring, still, now);
        let gap = layout.gap(fraction);
        let place = Placed {
            edge: layout.edge,
            gap,
            displacement,
            cross: cross - 2. * gap,
            size: (!panel.intrinsic).then_some(fraction * largest - gap),
            minimum: smallest - gap,
            maximum: largest - gap,
        };
        (Some(place), panel.runs.is_some(), panel.size.clone())
    });
    if moves {
        window.request_animation_frame();
    }
    EdgeFrame { place, size }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    const SPRING: Spring = Spring {
        response: 0.4,
        damping: 1.,
    };

    #[test]
    fn a_panel_settles_from_the_hand_and_can_be_caught() {
        let start = Instant::now();
        let after = |ms| start + Duration::from_millis(ms);
        let mut panel = Panel::default();
        assert_eq!(panel.aim([0.5, 0.], None, false, start), [0.5, 0.]);
        assert_eq!(panel.aim([0.6, 0.], None, false, after(40)), [0.6, 0.]);
        assert_eq!(panel.progress(), None);
        // It has gone on by a tenth in 40 ms, so it passes the place where it was let go.
        let let_go = panel.aim([0.5, 0.], Some(SPRING), false, after(41));
        assert_eq!(let_go, [0.6, 0.]);
        let [thrown, _] = panel.aim([0.5, 0.], Some(SPRING), false, after(60));
        assert!(thrown > 0.61, "{thrown}");
        assert_eq!(panel.progress(), Some(thrown));
        // The next hand has it where it is.
        assert_eq!(
            panel.aim([thrown, 0.], None, false, after(61)),
            [thrown, 0.]
        );
        assert_eq!(panel.progress(), None);
        panel.aim([0.5, 1.], Some(SPRING), false, after(200));
        assert_eq!(
            panel.aim([0.5, 1.], Some(SPRING), false, after(3000)),
            [0.5, 1.]
        );
        assert_eq!(panel.progress(), None);
        panel.aim([0.5, 0.], Some(SPRING), true, after(3001));
        assert_eq!(panel.shown(), [0.5, 0.], "with reduced motion");
    }

    #[test]
    fn the_room_and_the_lengths_follow_the_rules_of_the_web() {
        let layout = EdgeLayout {
            edge: Edge::Bottom,
            extent: Extent::Fraction,
            fraction: 0.5,
            minimum: (Unit::Logical, 999.),
            maximum: (Unit::AvailableMinusRootText, 6.),
            displacement: 0.,
            inset: 8.,
            inset_until: 0.5,
            settle: None,
        };
        assert_eq!(layout.bounds(1000., 400., 16.), Some([904., 0.]));
        assert_eq!(
            [0.2, 0.5, 0.75, 1.].map(|at| layout.gap(at)),
            [8., 8., 4., 0.]
        );
        let intrinsic = EdgeLayout {
            extent: Extent::Intrinsic,
            minimum: (Unit::Logical, 1200.),
            ..layout
        };
        assert_eq!(intrinsic.bounds(1000., 400., 16.), Some([904., 904.]));
        assert_eq!(intrinsic.bounds(1000., 16., 16.), None);
        let beyond = EdgeLayout {
            maximum: (Unit::Available, 1.1),
            ..layout
        };
        assert_eq!(beyond.bounds(1000., 400., 16.), None);
    }
}
