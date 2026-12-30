//! Places a surface beside a point of the window, in the frame that draws it.
//! The rule is `measurePosition` of `@proto.ui/module-positioning`.
use gpui::*;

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
    /// The anchor, in window coordinates.
    pub x: f64,
    pub y: f64,
    pub side_offset: f64,
    pub align_offset: f64,
    pub avoid_collisions: bool,
    pub collision_padding: f64,
}

impl Position {
    /// The top left corner of a surface of size `own`, or nothing while a number is not finite.
    pub fn place(&self, own: Size<Pixels>, window: Size<Pixels>) -> Option<Point<Pixels>> {
        let padding = self.collision_padding.max(0.);
        let numbers = [self.x, self.y, self.side_offset, self.align_offset, padding];
        if !numbers.iter().all(|n| n.is_finite()) {
            return None;
        }
        let (width, height) = (own.width.as_f32() as f64, own.height.as_f32() as f64);
        let (room_x, room_y) = (window.width.as_f32() as f64, window.height.as_f32() as f64);
        let space = |side| {
            let edge = match side {
                Side::Top => self.y,
                Side::Bottom => room_y - self.y,
                Side::Left => self.x,
                Side::Right => room_x - self.x,
            };
            edge - padding - self.side_offset
        };
        let vertical = matches!(self.side, Side::Top | Side::Bottom);
        let needed = if vertical { height } else { width };
        let other = self.side.opposite();
        let side = if self.avoid_collisions
            && space(self.side) < needed
            && space(other) > space(self.side)
        {
            other
        } else {
            self.side
        };
        let along = |anchor: f64, own: f64, room: f64| {
            let share = match self.align {
                Align::Start => 0.,
                Align::Center => 0.5,
                Align::End => 1.,
            };
            let at = anchor - own * share + self.align_offset;
            if self.avoid_collisions {
                at.min(room - own - padding).max(padding)
            } else {
                at
            }
        };
        let (x, y) = match side {
            Side::Top => (
                along(self.x, width, room_x),
                self.y - height - self.side_offset,
            ),
            Side::Bottom => (along(self.x, width, room_x), self.y + self.side_offset),
            Side::Left => (
                self.x - width - self.side_offset,
                along(self.y, height, room_y),
            ),
            Side::Right => (self.x + self.side_offset, along(self.y, height, room_y)),
        };
        Some(point(px(x as f32), px(y as f32)))
    }
}

/// `element`, which its layout leaves out of the flow, at its place in the window.
pub fn positioned(element: impl IntoElement, position: Position) -> impl IntoElement {
    Positioned {
        element: element.into_any_element(),
        position,
    }
}

struct Positioned {
    element: AnyElement,
    position: Position,
}

impl IntoElement for Positioned {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for Positioned {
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
    ) {
        let place = self.position.place(bounds.size, window.viewport_size());
        let offset = place.unwrap_or(bounds.origin) - bounds.origin;
        window.with_element_offset(offset, |window| self.element.prepaint(window, app));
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
