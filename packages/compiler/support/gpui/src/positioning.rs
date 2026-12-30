//! Places a surface beside a point or a box of the window, in the frame that draws it.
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
    /// The top left corner of the anchor, in window coordinates. Without a size it is a point.
    pub x: f64,
    pub y: f64,
    pub anchor_width: f64,
    pub anchor_height: f64,
    pub side_offset: f64,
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
        let space = |side| {
            let edge = match side {
                Side::Top => top,
                Side::Bottom => room_y - bottom,
                Side::Left => left,
                Side::Right => room_x - right,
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
            Side::Top => (
                along(left, across, width, room_x),
                top - height - self.side_offset,
            ),
            Side::Bottom => (
                along(left, across, width, room_x),
                bottom + self.side_offset,
            ),
            Side::Left => (
                left - width - self.side_offset,
                along(top, down, height, room_y),
            ),
            Side::Right => (right + self.side_offset, along(top, down, height, room_y)),
        };
        Some((point(px(x as f32), px(y as f32)), side))
    }
}

/// The arrow of a surface, on its edge towards the anchor.
#[derive(Clone, Copy)]
pub struct Arrow {
    pub width: f64,
    pub height: f64,
    /// The least distance from the arrow to the ends of the edge.
    pub padding: f64,
    pub surface: Surface,
    /// Whether the surface is drawn after the rest of the window.
    pub deferred: bool,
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
        let (middle, height) = (self.width / 2., self.height);
        let reach = middle + self.padding.max(0.);
        let room = at >= reach && at <= edge.as_f32() as f64 - reach;
        if !(middle > 0. && height > 0. && room) {
            return None;
        }
        let width = self.surface.widths[match side {
            Side::Bottom => 0,
            Side::Left => 1,
            Side::Top => 2,
            Side::Right => 3,
        }];
        let border = width.map_or(0., |width| width.to_pixels(rem).as_f32() as f64);
        // A point is given by its distance from the middle and from the content of the surface.
        let depth = height + border;
        let tip = depth - border * 1f64.hypot(height / middle);
        let half = |out: f64| (tip - out) * middle / height;
        let draw = |points: &[(f64, f64)]| {
            points
                .iter()
                .map(|&(along, out)| {
                    let along = px((anchor + along) as f32);
                    let out = px((out - border) as f32);
                    match side {
                        Side::Bottom => point(along, bounds.top() - out),
                        Side::Top => point(along, bounds.bottom() + out),
                        Side::Right => point(bounds.left() - out, along),
                        Side::Left => point(bounds.right() + out, along),
                    }
                })
                .collect()
        };
        Some(ArrowShape {
            fill: draw(&[(0., tip), (half(0.), 0.), (-half(0.), 0.)]),
            border: draw(&[
                (0., depth),
                (middle, border),
                (half(border), border),
                (0., tip),
                (-half(border), border),
                (-middle, border),
            ]),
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
        arrow,
    }
}

struct Positioned {
    element: AnyElement,
    position: Position,
    arrow: Option<Arrow>,
}

impl Element for Positioned {
    type RequestLayoutState = ();
    /// The arrow that this element paints itself.
    type PrepaintState = Option<(Arrow, ArrowShape)>;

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
        let place = self.position.place(bounds.size, window.viewport_size());
        let origin = place.map_or(bounds.origin, |(origin, _)| origin);
        window.with_element_offset(origin - bounds.origin, |window| {
            self.element.prepaint(window, app)
        });
        let (arrow, (_, side)) = self.arrow.zip(place)?;
        let bounds = Bounds::new(origin, bounds.size);
        let shape = arrow.shape(&self.position, side, bounds, window.rem_size())?;
        if !arrow.deferred {
            return Some((arrow, shape));
        }
        // The surface waits for its turn, so its arrow waits behind it.
        let draw = move |_, _, window: &mut Window, _: &mut App| arrow.paint(&shape, window);
        let mut drawing = canvas(|_, _, _| (), draw).into_any_element();
        drawing.layout_as_root(AvailableSpace::min_size(), window, app);
        window.defer_draw(drawing, origin, 0, None);
        None
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        arrow: &mut Self::PrepaintState,
        window: &mut Window,
        app: &mut App,
    ) {
        self.element.paint(window, app);
        if let Some((arrow, shape)) = arrow {
            arrow.paint(shape, window);
        }
    }
}
