//! The springs of `def.view.motion`.
//!
//! A render states where the root should be. The springs that lead there live in the element state
//! of the component, and each frame draws the root at the place they have reached. Layout keeps
//! its own place; painting and hit testing move together, as with `translate` on the Web.
use gpui::{accesskit as ak, *};
use std::{cell::Cell, panic::Location, rc::Rc};
use web_time::Instant;

/// Half a device pixel of a dense screen, in px and px per second.
const PLACE_AT_REST: State = State {
    position: 0.15,
    velocity: 4.,
};
/// One step of an 8-bit channel: what is left cannot be seen.
const FADE_AT_REST: State = State {
    position: 1. / 256.,
    velocity: 0.1,
};
/// How far back the speed of a hand is taken, in seconds. A hand that rests longer has none.
const MEMORY: f64 = 0.08;
const TRACE: usize = 24;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct State {
    pub(crate) position: f64,
    pub(crate) velocity: f64,
}

impl State {
    pub(crate) fn still(position: f64) -> Self {
        Self {
            position,
            velocity: 0.,
        }
    }

    pub(crate) fn rests(self, target: f64, tolerance: Self, share: f64) -> bool {
        (self.position - target).abs() <= tolerance.position / share
            && self.velocity.abs() <= tolerance.velocity / share
    }

    /// The exact solution while the target stays the same, as `advanceSpring` in the core has it,
    /// so the frame rate does not matter.
    pub(crate) fn advance(self, target: f64, spring: Spring, seconds: f64) -> Self {
        let omega = std::f64::consts::TAU / spring.response;
        let decay = spring.damping * omega;
        let x = self.position - target;
        let push = self.velocity + decay * x;
        let (c, s, dc) = if (spring.damping - 1.).abs() < 1e-6 {
            let c = (-decay * seconds).exp();
            (c, c * seconds, -decay * c)
        } else if spring.damping < 1. {
            let w = omega * (1. - spring.damping * spring.damping).sqrt();
            let e = (-decay * seconds).exp();
            let (c, s) = (e * (w * seconds).cos(), e * (w * seconds).sin() / w);
            (c, s, -decay * c - w * w * s)
        } else {
            let w = omega * (spring.damping * spring.damping - 1.).sqrt();
            let slow = ((w - decay) * seconds).exp();
            let fast = ((-w - decay) * seconds).exp();
            let (c, s) = ((slow + fast) / 2., (slow - fast) / (2. * w));
            (c, s, -decay * c + w * w * s)
        };
        let next = Self {
            position: target + x * c + push * s,
            velocity: x * dc + push * (c - decay * s),
        };
        if next.position.is_finite() && next.velocity.is_finite() {
            next
        } else {
            Self::still(target)
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Spring {
    pub(crate) response: f64,
    pub(crate) damping: f64,
}

impl Spring {
    /// A spring that cannot move leaves the root at its target.
    pub(crate) fn valid(self) -> bool {
        self.response.is_finite()
            && self.response > 0.
            && self.damping.is_finite()
            && self.damping > 0.
    }
}

/// What the inputs of `def.view.motion` ask for in one render. Pairs are across and down.
#[derive(Clone, Copy, Debug)]
pub struct MotionTarget {
    pub response: f64,
    pub damping: f64,
    /// In px.
    pub offset: [f64; 2],
    /// In sizes of the root.
    pub slide: [f64; 2],
    /// Above 0 while a hand moves the root along the axis.
    pub follow: [f64; 2],
    pub opacity: f64,
}

/// What a root adds whose place has a spring of its own, or is in the layout already.
#[derive(Clone, Copy, Debug)]
pub struct Way {
    /// Response and damping of the place. One that cannot move goes there at once.
    pub spring: [f64; 2],
    /// Above 0 where layout has the offset and the slide, so only the way there is drawn.
    pub laid_out: f64,
}

/// One axis. Offset and slide have springs of their own, because a size can change on the way.
#[derive(Default)]
struct Axis {
    /// Offset, then slide.
    state: [State; 2],
    target: [f64; 2],
    trace: Vec<(Instant, [f64; 2])>,
}

impl Axis {
    fn aim(&mut self, next: [f64; 2], follows: bool, now: Instant) {
        let next = next.map(|value| if value.is_finite() { value } else { 0. });
        if follows {
            // The hand moves the root along. What is left of an older way runs out on its spring.
            for i in 0..2 {
                self.state[i].position += next[i] - self.target[i];
            }
            if next != self.target || self.trace.is_empty() {
                if self.trace.len() == TRACE {
                    self.trace.remove(0);
                }
                self.trace.push((now, next));
            }
        } else if let Some(&(last_at, last)) = self.trace.last() {
            // The hand has let go: the springs carry on with its speed.
            let age = |at: Instant| now.saturating_duration_since(at).as_secs_f64();
            let first = self.trace.iter().find(|(at, _)| age(*at) <= MEMORY);
            if let Some(&(first_at, first)) = first {
                let seconds = last_at.saturating_duration_since(first_at).as_secs_f64();
                if seconds > 0. {
                    for i in 0..2 {
                        self.state[i].velocity += (last[i] - first[i]) / seconds;
                    }
                }
            }
            self.trace.clear();
        }
        self.target = next;
    }

    fn advance(&mut self, spring: Spring, seconds: f64) {
        for i in 0..2 {
            self.state[i] = self.state[i].advance(self.target[i], spring, seconds);
        }
    }

    fn rests(&self, size: f64) -> bool {
        let share = if size > 0. { size } else { 1. };
        self.state[0].rests(self.target[0], PLACE_AT_REST, 1.)
            && self.state[1].rests(self.target[1], PLACE_AT_REST, share)
    }

    fn settle(&mut self) {
        self.state = self.target.map(State::still);
    }
}

#[derive(Default)]
struct Motion {
    axes: [Axis; 2],
    fade: State,
    fade_target: f64,
    /// When the springs last advanced and what they are, while they move: that of the fade, and
    /// that of the place unless it goes there at once.
    last: Option<(Instant, Spring, Option<Spring>)>,
    /// The size of the root in the last frame that drew it.
    size: Rc<Cell<Size<Pixels>>>,
}

impl Motion {
    fn new(target: MotionTarget, now: Instant) -> Self {
        let mut out = Self::default();
        out.aim(target, now);
        out.settle();
        out
    }

    fn aim(&mut self, target: MotionTarget, now: Instant) {
        for (i, axis) in self.axes.iter_mut().enumerate() {
            axis.aim(
                [target.offset[i], target.slide[i]],
                target.follow[i] > 0.,
                now,
            );
        }
        self.fade_target = if target.opacity.is_finite() {
            target.opacity.clamp(0., 1.)
        } else {
            1.
        };
    }

    fn settle(&mut self) {
        self.axes.iter_mut().for_each(Axis::settle);
        self.fade = State::still(self.fade_target);
        self.last = None;
    }

    /// Leads the root on to `now` and says whether it still moves.
    fn go(&mut self, target: MotionTarget, way: Option<Way>, still: bool, now: Instant) -> bool {
        let spring = Spring {
            response: target.response,
            damping: target.damping,
        };
        let place = way.map_or(spring, |way| Spring {
            response: way.spring[0],
            damping: way.spring[1],
        });
        let place = place.valid().then_some(place);
        // The way up to now belongs to the target and the spring that were there until now.
        if let Some((last, fade, place)) = self.last {
            let seconds = now.saturating_duration_since(last).as_secs_f64();
            if let Some(place) = place {
                self.axes
                    .iter_mut()
                    .for_each(|axis| axis.advance(place, seconds));
            }
            self.fade = self.fade.advance(self.fade_target, fade, seconds);
        }
        self.aim(target, now);
        if !spring.valid() {
            self.settle();
            return false;
        }
        if still || place.is_none() {
            self.axes.iter_mut().for_each(Axis::settle);
        }
        let size = self.size.get();
        // Nobody sees where a root that has faded out still goes, and it must not flash back.
        let gone = self.fade_target == 0. && self.fade.position <= FADE_AT_REST.position;
        let moving = !gone
            && !(self.axes[0].rests(size.width.into())
                && self.axes[1].rests(size.height.into())
                && self.fade.rests(self.fade_target, FADE_AT_REST, 1.));
        if moving {
            self.last = Some((now, spring, place));
        } else {
            self.settle();
        }
        moving
    }

    fn frame(&self, moving: bool, laid_out: bool) -> MotionFrame {
        let drawn = |part: usize| {
            [0, 1].map(|i| {
                let axis = &self.axes[i];
                axis.state[part].position - if laid_out { axis.target[part] } else { 0. }
            })
        };
        MotionFrame {
            offset: drawn(0),
            slide: drawn(1),
            opacity: self.fade.position.clamp(0., 1.) as f32,
            moving,
            size: self.size.clone(),
        }
    }
}

/// Where the springs have led the root in this frame.
pub struct MotionFrame {
    pub(crate) offset: [f64; 2],
    pub(crate) slide: [f64; 2],
    pub(crate) opacity: f32,
    moving: bool,
    size: Rc<Cell<Size<Pixels>>>,
}

impl MotionFrame {
    /// A root at a place that something else than springs gives it.
    pub(crate) fn at(offset: [f64; 2], slide: [f64; 2], size: Rc<Cell<Size<Pixels>>>) -> Self {
        Self {
            offset,
            slide,
            opacity: 1.,
            moving: false,
            size,
        }
    }

    /// Shortens the way along each axis by the share that something else has gone in its direction.
    pub(crate) fn yield_to(&mut self, outward: [f64; 2]) {
        for (axis, gone) in outward.into_iter().enumerate() {
            for way in [&mut self.offset[axis], &mut self.slide[axis]] {
                if *way * gone > 0. {
                    *way *= 1. - gone.abs().min(1.);
                }
            }
        }
    }

    /// Whether a spring still moves. Content that leaves with the motion stays until it does not.
    pub fn moving(&self) -> bool {
        self.moving
    }

    /// Takes the opacity over while it is below one. At one the root has its own again.
    pub fn fade(&self, style: &mut StyleRefinement) {
        if self.opacity < 1. {
            style.opacity = Some(self.opacity);
        }
    }

    /// Draws `element` at the place that the springs have reached.
    pub fn place<E: IntoElement>(&self, element: E) -> MotionElement<E::Element> {
        MotionElement {
            element: element.into_element(),
            offset: self.offset,
            slide: self.slide,
            size: self.size.clone(),
        }
    }
}

/// Leads the springs of the component `owner` towards `target`, for the frame that is being
/// rendered. A place changes at once when the application asks for reduced motion; the opacity
/// still follows.
pub fn view_motion(
    owner: EntityId,
    target: MotionTarget,
    window: &mut Window,
    cx: &mut App,
) -> MotionFrame {
    lead(owner, target, None, window, cx)
}

/// As `view_motion`, for a root that says more about its way.
pub fn view_motion_on_way(
    owner: EntityId,
    target: MotionTarget,
    way: Way,
    window: &mut Window,
    cx: &mut App,
) -> MotionFrame {
    lead(owner, target, Some(way), window, cx)
}

fn lead(
    owner: EntityId,
    target: MotionTarget,
    way: Option<Way>,
    window: &mut Window,
    cx: &mut App,
) -> MotionFrame {
    let now = Instant::now();
    let still = cx.reduce_motion();
    let motion = window.use_keyed_state(("proto-view-motion", owner), cx, |_, _| {
        Motion::new(target, now)
    });
    let frame = motion.update(cx, |motion, _| {
        let moving = motion.go(target, way, still, now);
        motion.frame(moving, way.is_some_and(|way| way.laid_out > 0.))
    });
    if frame.moving {
        window.request_animation_frame();
    }
    frame
}

pub struct MotionElement<E> {
    element: E,
    offset: [f64; 2],
    slide: [f64; 2],
    size: Rc<Cell<Size<Pixels>>>,
}

impl<E: Element> MotionElement<E> {
    fn way(&self, size: Size<Pixels>) -> Point<Pixels> {
        let along =
            |i: usize, size: Pixels| px((self.offset[i] + self.slide[i] * f64::from(size)) as f32);
        point(along(0, size.width), along(1, size.height))
    }
}

impl<E: Element> Element for MotionElement<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }

    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }

    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role()
    }

    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
    }

    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(prepaint, builder);
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        self.element.request_layout(id, inspector, window, cx)
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        self.size.set(bounds.size);
        let way = self.way(bounds.size);
        window.with_element_offset(way, |window| {
            self.element
                .prepaint(id, inspector, bounds + way, layout, window, cx)
        })
    }

    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        let bounds = bounds + self.way(bounds.size);
        self.element
            .paint(id, inspector, bounds, layout, prepaint, window, cx);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::time::Duration;

    const SHEET: MotionTarget = MotionTarget {
        response: 0.4,
        damping: 0.8,
        offset: [0.; 2],
        slide: [0.; 2],
        follow: [0.; 2],
        opacity: 1.,
    };

    fn after(start: Instant, ms: u64) -> Instant {
        start + Duration::from_millis(ms)
    }

    #[test]
    fn a_new_target_keeps_the_place_and_the_speed() {
        let start = Instant::now();
        let away = MotionTarget {
            slide: [0., 1.],
            opacity: 0.,
            ..SHEET
        };
        let mut motion = Motion::new(away, start);
        assert!(!motion.go(away, None, false, start));
        assert!(motion.go(SHEET, None, false, start), "it starts from rest");
        assert_eq!(motion.frame(true, false).slide[1], 1.);
        assert!(motion.go(SHEET, None, false, after(start, 100)));
        let (before, frame) = (motion.axes[1].state[1], motion.frame(true, false));
        assert!(frame.slide[1] < 0.9 && frame.opacity > 0.1);
        // It turns back on the way: nothing jumps, and it moves on before it returns.
        motion.go(away, None, false, after(start, 100));
        assert_eq!(motion.axes[1].state[1], before);
        motion.go(away, None, false, after(start, 104));
        assert!(motion.axes[1].state[1].position < before.position);
        assert!(!motion.go(away, None, false, after(start, 3000)));
        assert_eq!(motion.frame(false, false).slide[1], 1.);
    }

    #[test]
    fn a_hand_leads_at_once_and_leaves_its_speed_to_the_spring() {
        let start = Instant::now();
        let held = |y: f64| MotionTarget {
            offset: [0., y],
            follow: [0., 1.],
            ..SHEET
        };
        let mut motion = Motion::new(SHEET, start);
        for step in 0..=5 {
            motion.go(
                held(step as f64 * 10.),
                None,
                false,
                after(start, step * 10),
            );
            assert_eq!(motion.frame(false, false).offset[1], step as f64 * 10.);
        }
        // 50 px in 50 ms.
        motion.go(SHEET, None, false, after(start, 55));
        assert!((motion.axes[1].state[0].velocity - 1000.).abs() < 1.);
        motion.go(SHEET, None, false, after(start, 60));
        assert!(motion.frame(true, false).offset[1] > 50.);

        // A hand that rested has no speed.
        let mut motion = Motion::new(SHEET, start);
        motion.go(held(0.), None, false, start);
        motion.go(held(40.), None, false, after(start, 20));
        motion.go(SHEET, None, false, after(start, 400));
        assert_eq!(motion.axes[1].state[0], State::still(40.));
    }

    #[test]
    fn reduced_motion_leaves_only_the_fade() {
        let start = Instant::now();
        let mut motion = Motion::new(SHEET, start);
        let away = MotionTarget {
            offset: [30., 0.],
            opacity: 0.,
            ..SHEET
        };
        assert!(motion.go(away, None, true, start));
        let frame = motion.frame(true, false);
        assert_eq!((frame.offset[0], frame.opacity), (30., 1.));
        let mut style = StyleRefinement {
            opacity: Some(0.5),
            ..Default::default()
        };
        frame.fade(&mut style);
        assert_eq!(style.opacity, Some(0.5), "the authored opacity is back");
        assert!(!motion.go(away, None, true, after(start, 2000)));
        motion.frame(false, false).fade(&mut style);
        assert_eq!(style.opacity, Some(0.));
    }

    #[test]
    fn a_root_that_has_faded_out_is_done_however_far_it_still_swings() {
        let start = Instant::now();
        let loose = MotionTarget {
            damping: 0.5,
            ..SHEET
        };
        let mut motion = Motion::new(loose, start);
        let away = MotionTarget {
            offset: [100., 0.],
            opacity: 0.,
            ..loose
        };
        assert!(motion.go(away, None, false, start));
        assert!(motion.go(away, None, false, after(start, 80)));
        for ms in (200..1000).step_by(40) {
            assert!(!motion.go(away, None, false, after(start, ms)));
            assert_eq!(motion.frame(false, false).opacity, 0.);
        }
    }

    #[test]
    fn another_spring_leads_on_from_where_the_last_one_led() {
        let start = Instant::now();
        let slow = MotionTarget {
            offset: [100., 0.],
            response: 0.6,
            ..SHEET
        };
        let quick = MotionTarget {
            response: 0.1,
            ..slow
        };
        let at = |next| {
            let mut motion = Motion::new(SHEET, start);
            motion.go(slow, None, false, start);
            motion.go(next, None, false, after(start, 100));
            motion.axes[0].state[0]
        };
        assert_eq!(at(quick), at(slow));
    }

    #[test]
    fn a_place_in_the_layout_is_drawn_from_where_the_root_was() {
        let start = Instant::now();
        let at = |x: f64| MotionTarget {
            offset: [x, 0.],
            ..SHEET
        };
        let on = |response: f64| {
            Some(Way {
                spring: [response, 0.9],
                laid_out: 1.,
            })
        };
        let mut motion = Motion::new(at(0.), start);
        assert!(motion.go(at(80.), on(0.37), false, start));
        assert_eq!(motion.frame(true, true).offset[0], -80.);
        motion.go(at(80.), on(0.37), false, after(start, 100));
        let before = motion.axes[0].state[0];
        let left = motion.frame(true, true).offset[0];
        assert!(left > -80. && left < -10.);
        // Another spring takes the place and the speed over.
        motion.go(at(120.), on(0.41), false, after(start, 100));
        assert_eq!(motion.axes[0].state[0], before);
        assert_eq!(motion.frame(true, true).offset[0], left - 40.);
        // A spring that cannot move puts the root where layout has it.
        assert!(!motion.go(at(20.), on(0.), false, after(start, 120)));
        assert_eq!(motion.frame(false, true).offset[0], 0.);
    }
}
