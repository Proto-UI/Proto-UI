//! Places a surface beside a point or a box of the window, in the frame that draws it.
//! The rule is `measurePosition` of `@proto.ui/module-positioning`.
use crate::anatomy::Parts;
use gpui::*;
use std::{cell::Cell, rc::Rc};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

impl Side {
    pub fn named(name: &str) -> Self {
        match name {
            "top" => Self::Top,
            "right" => Self::Right,
            "left" => Self::Left,
            _ => Self::Bottom,
        }
    }

    fn opposite(self) -> Self {
        match self {
            Self::Top => Self::Bottom,
            Self::Right => Self::Left,
            Self::Bottom => Self::Top,
            Self::Left => Self::Right,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Align {
    Start,
    Center,
    End,
}

impl Align {
    pub fn named(name: &str) -> Self {
        match name {
            "start" => Self::Start,
            "end" => Self::End,
            _ => Self::Center,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Position {
    pub side: Side,
    pub align: Align,
    /// The top left corner of the anchor, in window coordinates. Without a size it is a point.
    pub x: f64,
    pub y: f64,
    /// Whether that point is the anchor, and not the part that `beside` finds.
    pub at_point: bool,
    pub anchor_width: f64,
    pub anchor_height: f64,
    pub side_offset: f64,
    /// Whether the surface covers the anchor instead of standing beside it.
    pub over_anchor: bool,
    pub align_offset: f64,
    pub avoid_collisions: bool,
    pub collision_padding: f64,
}

impl Position {
    /// Where the anchor starts and how long it is, across and down.
    fn anchor(&self) -> [(f64, f64); 2] {
        [
            (self.x, self.anchor_width.max(0.)),
            (self.y, self.anchor_height.max(0.)),
        ]
    }

    /// The top left corner of a surface of size `own` and its resolved side, or nothing while a
    /// number is not finite.
    pub fn place(&self, own: Size<Pixels>, window: Size<Pixels>) -> Option<(Point<Pixels>, Side)> {
        let padding = self.collision_padding.max(0.);
        let [(left, across), (top, down)] = self.anchor();
        let (right, bottom) = (left + across, top + down);
        let numbers = [right, bottom, self.side_offset, self.align_offset, padding];
        if !numbers.iter().all(|n| n.is_finite()) {
            return None;
        }
        let (width, height) = (own.width.as_f32() as f64, own.height.as_f32() as f64);
        let (room_x, room_y) = (window.width.as_f32() as f64, window.height.as_f32() as f64);
        let vertical = matches!(self.side, Side::Top | Side::Bottom);
        let offset = match self.over_anchor {
            true if vertical => -down,
            true => -across,
            false => self.side_offset,
        };
        let space = |side| {
            let edge = match side {
                Side::Top => top,
                Side::Bottom => room_y - bottom,
                Side::Left => left,
                Side::Right => room_x - right,
            };
            edge - padding - offset
        };
        let needed = if vertical { height } else { width };
        let other = self.side.opposite();
        let side = if self.avoid_collisions
            && (self.over_anchor || space(self.side) < needed)
            && space(other) > space(self.side)
        {
            other
        } else {
            self.side
        };
        let along = |anchor: f64, length: f64, own: f64, room: f64| {
            let share = match self.align {
                Align::Start => 0.,
                Align::Center => 0.5,
                Align::End => 1.,
            };
            let at = anchor + (length - own) * share + self.align_offset;
            if self.avoid_collisions {
                at.min(room - own - padding).max(padding)
            } else {
                at
            }
        };
        let (x, y) = match side {
            Side::Top => (along(left, across, width, room_x), top - height - offset),
            Side::Bottom => (along(left, across, width, room_x), bottom + offset),
            Side::Left => (left - width - offset, along(top, down, height, room_y)),
            Side::Right => (right + offset, along(top, down, height, room_y)),
        };
        Some((point(px(x as f32), px(y as f32)), side))
    }
}

/// Requests to line up a part of the surface with a part of its anchor. GPUI places a surface only
/// beside its anchor, so each request is answered once the action that made it is over.
#[derive(Clone, Default)]
pub struct TargetAlignment(Rc<Cell<u64>>);

impl TargetAlignment {
    /// A later request, or a withdrawal, takes the place of one without an answer so far.
    pub fn ask<T: 'static>(
        &self,
        asks: bool,
        unavailable: fn(&mut T, &mut Context<T>),
        cx: &mut Context<T>,
    ) {
        let latest = self.0.clone();
        let own = latest.get() + 1;
        latest.set(own);
        if asks {
            let view = cx.weak_entity();
            cx.defer(move |app| {
                if latest.get() == own {
                    let _ = view.update(app, unavailable);
                }
            });
        }
    }
}

/// The arrow of a surface, on its edge towards the anchor.
#[derive(Clone, Copy)]
pub struct Arrow {
    pub width: f64,
    pub height: f64,
    /// The radius of the tip. The way from the edge into the sides has twice of it.
    pub radius: f64,
    /// The least distance from the arrow to the ends of the edge.
    pub padding: f64,
    pub surface: Surface,
    /// The view of the surface, when it is drawn above the rest of the window.
    pub layer: Option<EntityId>,
}

/// The colours of a surface, which its arrow continues.
#[derive(Clone, Copy)]
pub struct Surface {
    fill: Option<Background>,
    border: Option<Hsla>,
    /// Top, right, bottom and left.
    widths: [Option<AbsoluteLength>; 4],
}

impl Surface {
    pub fn of(style: &StyleRefinement) -> Self {
        let shown = style.visibility != Some(Visibility::Hidden);
        let edges = &style.border_widths;
        Self {
            fill: style
                .background
                .as_ref()
                .and_then(Fill::color)
                .filter(|_| shown),
            border: style.border_color.filter(|_| shown),
            widths: [edges.top, edges.right, edges.bottom, edges.left],
        }
    }
}

/// The two shapes of an arrow in the window: its inside, and its sides, which continue the border.
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowShape {
    pub fill: Vec<Point<Pixels>>,
    pub border: Vec<Point<Pixels>>,
}

/// The outline of an arrow, by the rule of `arrowCurve` of `@proto.ui/module-positioning`. A point is
/// given by its distance from the middle and from the edge of the surface.
struct Curve {
    middle: f64,
    round: f64,
    tip: f64,
    lean: f64,
    foot: f64,
}

impl Curve {
    fn new(middle: f64, height: f64, radius: f64) -> Self {
        let round = radius.min(height / 2.).min(middle / 2.).max(0.);
        let tip = height - round;
        let lean = tip.atan2(middle) + (round / tip.hypot(middle)).asin();
        Self {
            middle,
            round,
            tip,
            lean,
            foot: middle + 2. * round * (lean / 2.).tan(),
        }
    }

    /// From the tip to the foot, moved `inset` into the surface.
    fn half(&self, inset: f64) -> Vec<(f64, f64)> {
        let &Self {
            middle,
            round,
            tip,
            lean,
            foot,
        } = self;
        let arc = |x: f64, y: f64, radius: f64, from: f64, to: f64| {
            let steps = if radius == 0. { 0 } else { 8 };
            (0..=steps).map(move |i| {
                let angle = from + (to - from) * i as f64 / steps.max(1) as f64;
                (x + radius * angle.sin(), y + radius * angle.cos())
            })
        };
        let toe = 2. * round;
        let foot = arc(foot, toe, -(toe + inset), lean, 0.);
        if round > inset {
            arc(0., tip, round - inset, 0., lean).chain(foot).collect()
        } else {
            // Too thick a border leaves no round end inside.
            let inside = (middle * lean.sin() - inset) / lean.cos();
            std::iter::once((0., inside)).chain(foot).collect()
        }
    }
}

impl Arrow {
    /// The shape for a surface at `bounds`, or nothing where the arrow has no room on the edge.
    pub fn shape(
        &self,
        position: &Position,
        side: Side,
        bounds: Bounds<Pixels>,
        rem: Pixels,
    ) -> Option<ArrowShape> {
        let vertical = matches!(side, Side::Top | Side::Bottom);
        let [across, down] = position.anchor();
        let ((anchor, length), start, edge) = if vertical {
            (across, bounds.left(), bounds.size.width)
        } else {
            (down, bounds.top(), bounds.size.height)
        };
        let anchor = anchor + length / 2.;
        let at = anchor - start.as_f32() as f64;
        if position.over_anchor || !(self.width > 0. && self.height > 0.) {
            return None;
        }
        let curve = Curve::new(self.width / 2., self.height, self.radius);
        let reach = curve.foot + self.padding.max(0.);
        if !(at >= reach && at <= edge.as_f32() as f64 - reach) {
            return None;
        }
        let width = self.surface.widths[match side {
            Side::Bottom => 0,
            Side::Left => 1,
            Side::Top => 2,
            Side::Right => 3,
        }];
        let border = width.map_or(0., |width| width.to_pixels(rem).as_f32() as f64);
        let place = |&(along, out): &(f64, f64)| {
            let along = px((anchor + along) as f32);
            let out = px(out as f32);
            match side {
                Side::Bottom => point(along, bounds.top() - out),
                Side::Top => point(along, bounds.bottom() + out),
                Side::Right => point(bounds.left() - out, along),
                Side::Left => point(bounds.right() + out, along),
            }
        };
        let mirror = |&(along, out): &(f64, f64)| place(&(-along, out));
        let (outer, inner) = (curve.half(0.), curve.half(border));
        Some(ArrowShape {
            fill: inner
                .iter()
                .map(place)
                .chain(inner.iter().rev().map(mirror))
                .collect(),
            border: outer
                .iter()
                .map(place)
                .chain(inner.iter().rev().map(place))
                .chain(inner.iter().map(mirror))
                .chain(outer.iter().rev().map(mirror))
                .collect(),
        })
    }

    fn paint(&self, shape: &ArrowShape, window: &mut Window) {
        let mut draw = |points: &[Point<Pixels>], color: Option<Background>| {
            let Some(color) = color else { return };
            let mut path = PathBuilder::fill();
            path.add_polygon(points, true);
            if let Ok(path) = path.build() {
                window.paint_path(path, color);
            }
        };
        draw(&shape.fill, self.surface.fill);
        draw(&shape.border, self.surface.border.map(Into::into));
    }
}

/// `element`, which its layout leaves out of the flow, at its place in the window.
pub fn positioned(
    element: impl IntoElement,
    position: Position,
    arrow: Option<Arrow>,
) -> impl IntoElement {
    Positioned {
        element: element.into_any_element(),
        position,
        anchor: None,
        arrow,
    }
}

/// `element` beside the first of the `anchors`, which gives `position` its place and its size.
/// Without an anchor in the window the element stays where its layout puts it.
pub fn beside<P: Clone + PartialEq + 'static>(
    element: impl IntoElement,
    anchors: Option<Entity<Parts<P>>>,
    position: Position,
    arrow: Option<Arrow>,
) -> impl IntoElement {
    let find = move |window: &Window, app: &App| {
        let parts = anchors.as_ref()?.read(app);
        parts.first_surface(window.window_handle().window_id())
    };
    Positioned {
        element: element.into_any_element(),
        position,
        anchor: Some(Box::new(find)),
        arrow,
    }
}

type Anchor = Box<dyn Fn(&Window, &App) -> Option<Bounds<Pixels>>>;

struct Positioned {
    element: AnyElement,
    position: Position,
    anchor: Option<Anchor>,
    arrow: Option<Arrow>,
}

impl Positioned {
    /// The place of the anchor in this frame, if another part is the anchor and not the point.
    fn find(&self, window: &Window, app: &App) -> Option<Bounds<Pixels>> {
        let anchor = self.anchor.as_ref().filter(|_| !self.position.at_point)?;
        anchor(window, app)
    }
}

impl Element for Positioned {
    type RequestLayoutState = ();
    /// The anchor that gave the place, and the arrow that this element paints itself.
    type PrepaintState = (Option<Bounds<Pixels>>, Option<(Arrow, ArrowShape)>);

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
    ) -> (LayoutId, ()) {
        (self.element.request_layout(window, app), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) -> Self::PrepaintState {
        let anchor = self.find(window, app);
        if let Some(anchor) = anchor {
            self.position.x = anchor.left().as_f32() as f64;
            self.position.y = anchor.top().as_f32() as f64;
            self.position.anchor_width = anchor.size.width.as_f32() as f64;
            self.position.anchor_height = anchor.size.height.as_f32() as f64;
        }
        let missing = !self.position.at_point && self.anchor.is_some() && anchor.is_none();
        let place = (!missing)
            .then(|| self.position.place(bounds.size, window.viewport_size()))
            .flatten();
        let origin = place.map_or(bounds.origin, |(origin, _)| origin);
        window.with_element_offset(origin - bounds.origin, |window| {
            self.element.prepaint(window, app)
        });
        let Some((arrow, (_, side))) = self.arrow.zip(place) else {
            return (anchor, None);
        };
        let bounds = Bounds::new(origin, bounds.size);
        let Some(shape) = arrow.shape(&self.position, side, bounds, window.rem_size()) else {
            return (anchor, None);
        };
        let Some(layer) = arrow.layer else {
            return (anchor, Some((arrow, shape)));
        };
        // The surface waits for its turn, so its arrow waits behind it.
        let draw = move |_, _, window: &mut Window, _: &mut App| arrow.paint(&shape, window);
        let mut drawing = canvas(|_, _, _| (), draw).into_any_element();
        drawing.layout_as_root(AvailableSpace::min_size(), window, app);
        let priority = crate::dismissal::priority(layer, window, app);
        window.defer_draw(drawing, origin, priority, None);
        (anchor, None)
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        (anchor, arrow): &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.paint(window, app);
        if let Some((arrow, shape)) = arrow {
            arrow.paint(shape, window);
        }
        // An anchor that is drawn after this element has moved in the same frame.
        if self.find(window, app) != *anchor {
            let window = window.window_handle();
            app.defer(move |app| drop(window.update(app, |_, window, _| window.refresh())));
        }
    }
}

/// `element` in a frame of the size of the window, whatever is around it: in its middle, or, for one
/// that covers the page, from its top left corner.
pub fn framed(element: impl IntoElement, centered: bool) -> impl IntoElement {
    Framed {
        element: element.into_any_element(),
        centered,
    }
}

struct Framed {
    element: AnyElement,
    centered: bool,
}

impl Element for Framed {
    type RequestLayoutState = ();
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
    ) -> (LayoutId, ()) {
        let child = self.element.request_layout(window, app);
        let room = window.viewport_size();
        let mut style = Style {
            position: gpui::Position::Absolute,
            size: size(room.width.into(), room.height.into()),
            ..Style::default()
        };
        if self.centered {
            style.display = Display::Flex;
            style.align_items = Some(AlignItems::Center);
            style.justify_content = Some(JustifyContent::Center);
        }
        (window.request_layout(style, [child], app), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        window.with_element_offset(-bounds.origin, |window| {
            self.element.prepaint(window, app);
        });
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        _: &mut (),
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.paint(window, app);
    }
}
