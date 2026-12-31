//! The `availableLayout` of an overlay: a panel that lies on one edge of the window.
//!
//! It follows `available-layout-host.ts` and `layout-settle.ts` of the Web. A direct value is there
//! at once. A value that settles is reached on its spring, from what is drawn now and with the
//! speed that the direct values had last.
use crate::view_motion::{Spring, State};
use gpui::*;
use std::{collections::HashMap, time::Duration};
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

    fn sideways(self) -> bool {
        matches!(self, Self::Left | Self::Right)
    }

    /// Whether the panel grows from the end of its axis.
    fn trailing(self) -> bool {
        matches!(self, Self::Right | Self::Bottom)
    }
}

/// A limit of the size: a number of px, of root text sizes, or a share of the window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Limit {
    Logical(f64),
    RootText(f64),
    Available(f64),
    AvailableMinusRootText(f64),
}

impl Limit {
    pub fn named(unit: &str, value: f64) -> Self {
        match unit {
            "root-text" => Self::RootText(value),
            "available" => Self::Available(value),
            "available-minus-root-text" => Self::AvailableMinusRootText(value),
            _ => Self::Logical(value),
        }
    }

    /// In px. Nothing for a number that no layout can take.
    fn measure(self, room: f64, root_text: f64) -> Option<f64> {
        let (value, most) = match self {
            Self::Available(value) => (value, 1.),
            Self::Logical(value) | Self::RootText(value) | Self::AvailableMinusRootText(value) => {
                (value, f64::MAX)
            }
        };
        (0. ..=most).contains(&value).then(|| match self {
            Self::Logical(value) => value,
            Self::RootText(value) => value * root_text,
            Self::Available(value) => value * room,
            Self::AvailableMinusRootText(value) => (room - value * root_text).max(0.),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EdgeLayout {
    pub edge: Edge,
    /// The content gives the size. Otherwise it is `fraction` of `maximum`.
    pub intrinsic: bool,
    pub fraction: f64,
    pub minimum: Limit,
    pub maximum: Limit,
    /// How much of the panel is beyond its edge, from 0 to 1.
    pub displacement: f64,
    /// Room in px to the edge and to both sides, and the fraction above which it closes evenly.
    pub inset: Option<[f64; 2]>,
    /// The response and the damping of the spring, while the panel settles.
    pub settle: Option<[f64; 2]>,
}

/// Half a device pixel of a dense screen in a box of about 1000 px, and 4 px per second.
const AT_REST: State = State {
    position: 0.00015,
    velocity: 0.004,
};
/// How far back the speed of a hand is taken. A hand that rests longer has none.
const MEMORY: Duration = Duration::from_millis(80);
const TRACE: usize = 24;

/// Leads the fraction and the displacement of a panel.
#[derive(Default)]
struct Settle {
    state: [State; 2],
    target: Option<[f64; 2]>,
    trace: Vec<(Instant, [f64; 2])>,
    runs: Option<(Instant, Spring)>,
    /// What the panel shows while it settles, and the room around it.
    drawn: PanelFacts,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct PanelFacts {
    /// The share of its whole size that shows while it settles, or -1.
    pub progress: f64,
    pub gap: f64,
}

impl Default for PanelFacts {
    fn default() -> Self {
        Self {
            progress: -1.,
            gap: 0.,
        }
    }
}

impl Settle {
    fn rest(&mut self, at: [f64; 2]) {
        self.state = at.map(State::still);
        self.runs = None;
    }

    /// The shares to draw now.
    fn aim(&mut self, next: [f64; 2], by: Option<Spring>, still: bool, now: Instant) -> [f64; 2] {
        if let (Some((last, spring)), Some(target)) = (self.runs, self.target) {
            let seconds = now.saturating_duration_since(last).as_secs_f64();
            for i in 0..2 {
                self.state[i] = self.state[i].advance(target[i], spring, seconds);
            }
            // Behind its edge there is nothing to see of a swing, and it must not come back.
            if self.state[1].position >= 1. {
                self.state[1] = State::still(1.);
            }
            self.runs = Some((now, spring));
        }
        let first = self.target.is_none();
        let changed = self.target != Some(next);
        self.target = Some(next);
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
        if first || still {
            self.rest(next);
            self.trace.clear();
        } else if changed || !self.trace.is_empty() {
            let recent = |at: Instant| now.saturating_duration_since(at) <= MEMORY;
            let from = self.trace.iter().find(|(at, _)| recent(*at));
            if let (Some(&(from, start)), Some(&(to, end))) = (from, self.trace.last()) {
                let seconds = to.saturating_duration_since(from).as_secs_f64();
                if seconds > 0. {
                    for i in 0..2 {
                        self.state[i].velocity = (end[i] - start[i]) / seconds;
                    }
                }
            }
            self.trace.clear();
            self.runs = Some((now, spring));
        }
        if self.runs.is_some() {
            self.runs = Some((now, spring));
            if (0..2).all(|i| self.state[i].rests(next[i], AT_REST, 1.)) {
                self.rest(next);
            }
        }
        // A thrown panel may pass its size, but never leaves its edge.
        self.state.map(|state| state.position.max(0.))
    }
}

/// The panels that a window draws, for the gestures that catch one.
#[derive(Default)]
struct Panels(HashMap<EntityId, WeakEntity<Settle>>);

impl Global for Panels {}

/// What the part `owner` draws of its panel, when it has one.
pub(crate) fn panel_facts(app: &App, owner: EntityId) -> Option<PanelFacts> {
    let settle = app.try_global::<Panels>()?.0.get(&owner)?.upgrade()?;
    Some(settle.read(app).drawn)
}

/// The size and the place of a panel in the frame that is being rendered.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EdgeFrame {
    edge: Edge,
    /// The least and the most along the axis, or nothing where no panel can be laid out.
    along: Option<[f64; 2]>,
    across: f64,
    gap: f64,
    displacement: f64,
    window: Size<Pixels>,
}

impl EdgeLayout {
    fn valid(&self) -> bool {
        let share = |value: f64| (0. ..=1.).contains(&value);
        share(self.fraction)
            && share(self.displacement)
            && self
                .inset
                .is_none_or(|[size, until]| size.is_finite() && size >= 0. && share(until))
            && self.spring().is_none_or(Spring::valid)
    }

    fn spring(&self) -> Option<Spring> {
        self.settle
            .map(|[response, damping]| Spring { response, damping })
    }

    /// The room that is left around the panel at this fraction.
    fn gap(&self, fraction: f64) -> f64 {
        match self.inset {
            None => 0.,
            Some([size, _]) if self.intrinsic => size,
            Some(_) if fraction >= 1. => 0.,
            Some([size, until]) => size * ((1. - fraction) / (1. - until)).min(1.),
        }
    }

    fn frame(&self, shares: [f64; 2], window: Size<Pixels>, root_text: f64) -> EdgeFrame {
        let [fraction, displacement] = shares;
        let (width, height) = (f64::from(window.width), f64::from(window.height));
        let (room, cross) = if self.edge.sideways() {
            (width, height)
        } else {
            (height, width)
        };
        let gap = self.gap(fraction);
        let limits = (
            self.minimum.measure(room, root_text),
            self.maximum.measure(room, root_text),
        );
        let along = match limits {
            (Some(minimum), Some(maximum)) if self.valid() && cross > 2. * gap => {
                let most = room.min(maximum);
                let [least, most] = if self.intrinsic {
                    [minimum.min(most), most]
                } else {
                    [fraction * most; 2]
                };
                (most > gap).then(|| [(least - gap).max(0.), most - gap])
            }
            _ => None,
        };
        EdgeFrame {
            edge: self.edge,
            along,
            across: cross - 2. * gap,
            gap,
            displacement,
            window,
        }
    }

    /// Leads the panel of the part `owner` on to the frame that is being rendered.
    pub fn resolve(self, owner: EntityId, window: &mut Window, cx: &mut App) -> EdgeFrame {
        let id = ("proto-edge-layout", owner);
        let settle = window.use_keyed_state(id, cx, |_, _| Settle::default());
        let panels = cx.default_global::<Panels>();
        if panels.0.get(&owner) != Some(&settle.downgrade()) {
            panels.0.retain(|_, settle| settle.upgrade().is_some());
            panels.0.insert(owner, settle.downgrade());
        }
        let (now, still) = (cx.background_executor().now(), cx.reduce_motion());
        let (size, root_text) = (window.viewport_size(), f64::from(window.rem_size()));
        let asked = [self.fraction, self.displacement];
        let (frame, runs) = settle.update(cx, |settle, _| {
            let shares = if self.valid() {
                settle.aim(asked, self.spring(), still, now)
            } else {
                *settle = Settle::default();
                asked
            };
            let frame = self.frame(shares, size, root_text);
            let whole = if self.intrinsic {
                1.
            } else {
                shares[0].min(1.)
            };
            settle.drawn = PanelFacts {
                progress: match settle.runs {
                    Some(_) => whole * (1. - shares[1]).max(0.),
                    None => -1.,
                },
                gap: frame.gap,
            };
            (frame, settle.runs.is_some())
        });
        if runs {
            window.request_animation_frame();
        }
        frame
    }
}

impl EdgeFrame {
    /// Gives the root of the panel its size, after its own style.
    pub fn fit(&self, style: &mut StyleRefinement) {
        let Some([least, most]) = self.along else {
            style.display = Some(Display::None);
            return;
        };
        let length = |value: f64| Some(Length::from(px(value as f32)));
        let (size, across) = (
            if least == most {
                length(most)
            } else {
                Some(Length::Auto)
            },
            length(self.across),
        );
        style.position = Some(Position::Relative);
        style.margin = EdgesRefinement {
            top: length(0.),
            right: length(0.),
            bottom: length(0.),
            left: length(0.),
        };
        style.flex_shrink = Some(0.);
        let sideways = self.edge.sideways();
        let sizes = |along: Option<Length>, across: Option<Length>| {
            let (width, height) = if sideways {
                (along, across)
            } else {
                (across, along)
            };
            SizeRefinement { width, height }
        };
        style.size = sizes(size, across);
        style.min_size = sizes(length(least), length(0.));
        style.max_size = sizes(length(most), across);
    }

    /// How much of the panel the layout has moved out, across and down.
    pub fn outward(&self) -> [f64; 2] {
        let out = if self.edge.trailing() {
            self.displacement
        } else {
            -self.displacement
        };
        if self.edge.sideways() {
            [out, 0.]
        } else {
            [0., out]
        }
    }

    /// Puts the panel on its edge of the window, whatever is around it.
    pub fn place(self, element: impl IntoElement) -> impl IntoElement {
        Panel {
            element: element.into_any_element(),
            frame: self,
        }
    }

    /// The top left corner of a panel of this size.
    fn origin(&self, panel: Size<Pixels>) -> Point<Pixels> {
        let sideways = self.edge.sideways();
        let (size, room) = if sideways {
            (panel.width, self.window.width)
        } else {
            (panel.height, self.window.height)
        };
        let (size, room) = (f64::from(size), f64::from(room));
        let shown = 1. - self.displacement;
        let inward = shown * self.gap;
        let along = if self.edge.trailing() {
            room - shown * size - inward
        } else {
            inward - self.displacement * size
        };
        let (along, across) = (px(along as f32), px(self.gap as f32));
        if sideways {
            point(along, across)
        } else {
            point(across, along)
        }
    }
}

struct Panel {
    element: AnyElement,
    frame: EdgeFrame,
}

impl Element for Panel {
    type RequestLayoutState = LayoutId;
    type PrepaintState = ();

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        app: &mut App,
    ) -> (LayoutId, LayoutId) {
        let panel = self.element.request_layout(window, app);
        let room = window.viewport_size();
        let style = Style {
            position: Position::Absolute,
            display: Display::Flex,
            align_items: Some(AlignItems::Start),
            size: size(room.width.into(), room.height.into()),
            ..Style::default()
        };
        (window.request_layout(style, [panel], app), panel)
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        panel: &mut LayoutId,
        window: &mut Window,
        app: &mut App,
    ) {
        let laid = window.layout_bounds(*panel);
        let way = self.frame.origin(laid.size) - laid.origin;
        window.with_element_offset(way, |window| self.element.prepaint(window, app));
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut LayoutId,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.paint(window, app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    const SHEET: EdgeLayout = EdgeLayout {
        edge: Edge::Bottom,
        intrinsic: false,
        fraction: 0.5,
        minimum: Limit::Logical(0.),
        maximum: Limit::Available(1.),
        displacement: 0.,
        inset: Some([8., 0.5]),
        settle: None,
    };

    #[test]
    fn a_panel_takes_its_share_and_closes_its_room() {
        let window = size(px(400.), px(800.));
        let at = |layout: EdgeLayout| {
            let frame = layout.frame([layout.fraction, layout.displacement], window, 16.);
            let [_, most] = frame.along?;
            let panel = size(px(frame.across as f32), px(most as f32));
            let from = frame.origin(panel);
            Some([from.x, from.y, panel.width, panel.height].map(f32::from))
        };
        assert_eq!(at(SHEET), Some([8., 400., 384., 392.]));
        let fraction = |fraction| EdgeLayout { fraction, ..SHEET };
        assert_eq!(at(fraction(0.75)), Some([4., 200., 392., 596.]));
        assert_eq!(at(fraction(1.)), Some([0., 0., 400., 800.]));
        let half = EdgeLayout {
            displacement: 0.5,
            ..SHEET
        };
        assert_eq!(at(half), Some([8., 600., 384., 392.]));
        let out = EdgeLayout {
            displacement: 1.,
            edge: Edge::Top,
            ..SHEET
        };
        assert_eq!(at(out), Some([8., -392., 384., 392.]));
        let maximum = Limit::AvailableMinusRootText(6.);
        let short = EdgeLayout {
            maximum,
            inset: None,
            ..fraction(1.)
        };
        assert_eq!(at(short), Some([0., 96., 400., 704.]));
        let wrong = Limit::Available(1.5);
        assert_eq!(
            at(EdgeLayout {
                maximum: wrong,
                ..SHEET
            }),
            None
        );
    }

    #[test]
    fn a_hand_leaves_its_speed_to_the_spring() {
        let start = Instant::now();
        let after = |ms: u64| start + Duration::from_millis(ms);
        let spring = Some(Spring {
            response: 0.344,
            damping: 1.,
        });
        let mut settle = Settle::default();
        settle.aim([0.5, 0.], None, false, after(0));
        settle.aim([0.6, 0.], None, false, after(20));
        assert_eq!(settle.aim([0.7, 0.], None, false, after(40)), [0.7, 0.]);
        // Its speed is 5 per second, so it passes the place where it will rest.
        assert_eq!(settle.aim([0.8, 0.], spring, false, after(40)), [0.7, 0.]);
        assert!(settle.aim([0.8, 0.], spring, false, after(80))[0] > 0.8);
        assert_eq!(settle.aim([0.8, 0.], spring, false, after(2000)), [0.8, 0.]);
        assert!(settle.runs.is_none());
        assert_eq!(settle.aim([0.3, 0.], spring, true, after(2001)), [0.3, 0.]);
    }
}
