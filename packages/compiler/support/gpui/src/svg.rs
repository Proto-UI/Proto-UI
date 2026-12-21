use gpui::{
    black, canvas, point, px, rgb, Bounds, FillOptions, FillRule, Hsla, Path, PathBuilder,
    PathStyle, Pixels, StrokeOptions, Styled, Window,
};
use lyon::tessellation::{LineCap, LineJoin};
use std::fmt::Display;
use svgtypes::{PathParser, PathSegment, TransformListParser, TransformListToken};

const KAPPA: f32 = 0.55228475;

/// Structured path command emitted by SVG geometry lowering in pinned GPUI
/// [`PathBuilder`] argument order (`to` first for curves, followed by control points).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PathCommand {
    MoveTo {
        to: (f32, f32),
    },
    LineTo {
        to: (f32, f32),
    },
    CurveTo {
        to: (f32, f32),
        ctrl: (f32, f32),
    },
    CubicBezierTo {
        to: (f32, f32),
        control_a: (f32, f32),
        control_b: (f32, f32),
    },
    ArcTo {
        radii: (f32, f32),
        x_rotation: f32,
        large_arc: bool,
        sweep: bool,
        to: (f32, f32),
    },
    Close,
}

trait PathSink {
    fn move_to(&mut self, to: (f32, f32));
    fn line_to(&mut self, to: (f32, f32));
    fn curve_to(&mut self, to: (f32, f32), ctrl: (f32, f32));
    fn cubic_bezier_to(&mut self, to: (f32, f32), control_a: (f32, f32), control_b: (f32, f32));
    fn arc_to(
        &mut self,
        radii: (f32, f32),
        x_rotation: f32,
        large_arc: bool,
        sweep: bool,
        to: (f32, f32),
    );
    fn close(&mut self);
}

impl PathSink for PathBuilder {
    fn move_to(&mut self, to: (f32, f32)) {
        PathBuilder::move_to(self, point(px(to.0), px(to.1)));
    }

    fn line_to(&mut self, to: (f32, f32)) {
        PathBuilder::line_to(self, point(px(to.0), px(to.1)));
    }

    fn curve_to(&mut self, to: (f32, f32), ctrl: (f32, f32)) {
        PathBuilder::curve_to(self, point(px(to.0), px(to.1)), point(px(ctrl.0), px(ctrl.1)));
    }

    fn cubic_bezier_to(&mut self, to: (f32, f32), control_a: (f32, f32), control_b: (f32, f32)) {
        PathBuilder::cubic_bezier_to(
            self,
            point(px(to.0), px(to.1)),
            point(px(control_a.0), px(control_a.1)),
            point(px(control_b.0), px(control_b.1)),
        );
    }

    fn arc_to(
        &mut self,
        radii: (f32, f32),
        x_rotation: f32,
        large_arc: bool,
        sweep: bool,
        to: (f32, f32),
    ) {
        PathBuilder::arc_to(
            self,
            point(px(radii.0), px(radii.1)),
            px(x_rotation),
            large_arc,
            sweep,
            point(px(to.0), px(to.1)),
        );
    }

    fn close(&mut self) {
        PathBuilder::close(self);
    }
}

impl PathSink for Vec<PathCommand> {
    fn move_to(&mut self, to: (f32, f32)) {
        self.push(PathCommand::MoveTo { to });
    }

    fn line_to(&mut self, to: (f32, f32)) {
        self.push(PathCommand::LineTo { to });
    }

    fn curve_to(&mut self, to: (f32, f32), ctrl: (f32, f32)) {
        self.push(PathCommand::CurveTo { to, ctrl });
    }

    fn cubic_bezier_to(&mut self, to: (f32, f32), control_a: (f32, f32), control_b: (f32, f32)) {
        self.push(PathCommand::CubicBezierTo {
            to,
            control_a,
            control_b,
        });
    }

    fn arc_to(
        &mut self,
        radii: (f32, f32),
        x_rotation: f32,
        large_arc: bool,
        sweep: bool,
        to: (f32, f32),
    ) {
        self.push(PathCommand::ArcTo {
            radii,
            x_rotation,
            large_arc,
            sweep,
            to,
        });
    }

    fn close(&mut self) {
        self.push(PathCommand::Close);
    }
}

/// Structured SVG geometry retained by the GPUI lowering.
///
/// The builder never creates an SVG document. It stores tags and typed attribute
/// values and turns the tree into GPUI paths during the canvas paint phase.
pub struct SvgBuilder {
    node: SvgNode,
}

struct SvgNode {
    tag: String,
    attrs: Vec<(String, String)>,
    children: Vec<SvgNode>,
}

#[derive(Clone, Copy)]
struct Paint {
    fill: Option<Hsla>,
    stroke: Option<Hsla>,
    stroke_width: f32,
    stroke_linecap: LineCap,
    stroke_linejoin: LineJoin,
    fill_rule: FillRule,
    opacity: f32,
    current_color: Hsla,
}

#[derive(Clone, Copy)]
struct Viewport {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    e: f32,
    f: f32,
}

impl SvgBuilder {
    pub fn new(tag: impl AsRef<str>) -> Self {
        Self {
            node: SvgNode {
                tag: tag.as_ref().to_string(),
                attrs: Vec::new(),
                children: Vec::new(),
            },
        }
    }

    pub fn attr(mut self, name: impl AsRef<str>, value: impl Display) -> Self {
        self.node
            .attrs
            .push((name.as_ref().to_string(), value.to_string()));
        self
    }

    pub fn child(mut self, child: Self) -> Self {
        self.node.children.push(child.node);
        self
    }

    /// Records the structured path commands emitted for each geometry node in tree order.
    pub fn record_geometry(&self) -> Vec<Vec<PathCommand>> {
        let mut out = Vec::new();
        collect_recorded_geometry(&self.node, &mut out);
        out
    }

    /// Builds each geometry node through the pinned GPUI [`PathBuilder`] using an identity viewport.
    pub fn tessellate_fill_paths(&self) -> gpui::Result<Vec<Path<Pixels>>> {
        let mut out = Vec::new();
        let identity = Viewport {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: 0.0,
            f: 0.0,
        };
        collect_tessellated_fill_paths(&self.node, identity, &mut out)?;
        Ok(out)
    }

    pub fn build(self) -> impl gpui::IntoElement + gpui::Styled {
        let width = number_attr(&self.node, "width");
        let height = number_attr(&self.node, "height");
        let viewport = self
            .node
            .attrs
            .iter()
            .find(|(name, _)| name == "viewBox")
            .and_then(|(_, value)| parse_view_box(value));
        let mut element = canvas(
            |_, _, _| (),
            move |bounds, _, window, _| {
                let view = viewport_for(bounds, viewport);
                let mut paint = Paint::default();
                paint.current_color = window.text_style().color;
                draw_node(&self.node, view, paint, window);
            },
        );
        if let Some(width) = width {
            element = element.w(px(width));
        }
        if let Some(height) = height {
            element = element.h(px(height));
        }
        element
    }
}

impl Default for Paint {
    fn default() -> Self {
        Self {
            fill: Some(black()),
            stroke: None,
            stroke_width: 1.0,
            stroke_linecap: LineCap::Butt,
            stroke_linejoin: LineJoin::Miter,
            fill_rule: FillRule::NonZero,
            opacity: 1.0,
            current_color: black(),
        }
    }
}

fn viewport_for(bounds: Bounds<Pixels>, view_box: Option<[f32; 4]>) -> Viewport {
    let Some([min_x, min_y, width, height]) = view_box else {
        return Viewport {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: bounds.origin.x.as_f32(),
            f: bounds.origin.y.as_f32(),
        };
    };
    if width <= 0.0 || height <= 0.0 {
        return Viewport {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: bounds.origin.x.as_f32(),
            f: bounds.origin.y.as_f32(),
        };
    }
    let scale = (bounds.size.width.as_f32() / width).min(bounds.size.height.as_f32() / height);
    Viewport {
        a: scale,
        b: 0.0,
        c: 0.0,
        d: scale,
        e: bounds.origin.x.as_f32() + (bounds.size.width.as_f32() - width * scale) / 2.0 - min_x * scale,
        f: bounds.origin.y.as_f32() + (bounds.size.height.as_f32() - height * scale) / 2.0 - min_y * scale,
    }
}

fn draw_node(node: &SvgNode, inherited_view: Viewport, inherited: Paint, window: &mut Window) {
    let view = transform_view(inherited_view, attr(node, "transform"));
    let paint = paint_for(node, inherited);
    if node.tag == "g" || node.tag == "svg" {
        for child in &node.children {
            draw_node(child, view, paint, window);
        }
        return;
    }
    if let Some(path) = geometry_path(node) {
        if let Some(fill) = paint.fill {
            if let Ok(path) = build_path(
                &path,
                view,
                false,
                paint.stroke_width,
                paint.stroke_linecap,
                paint.stroke_linejoin,
                paint.fill_rule,
            ) {
                let fill = fill.opacity(paint.opacity);
                window.paint_path(path, fill);
            }
        }
        if let Some(stroke) = paint.stroke {
            if let Ok(path) = build_path(
                &path,
                view,
                true,
                paint.stroke_width,
                paint.stroke_linecap,
                paint.stroke_linejoin,
                paint.fill_rule,
            ) {
                let stroke = stroke.opacity(paint.opacity);
                window.paint_path(path, stroke);
            }
        }
    }
    for child in &node.children {
        draw_node(child, view, paint, window);
    }
}

fn paint_for(node: &SvgNode, inherited: Paint) -> Paint {
    let mut paint = inherited;
    if let Some(value) = attr(node, "fill") {
        paint.fill = parse_color(value, inherited.fill, inherited.current_color);
    }
    if let Some(value) = attr(node, "stroke") {
        paint.stroke = parse_color(value, inherited.stroke, inherited.current_color);
    }
    if let Some(value) = attr(node, "stroke-width").and_then(parse_number) {
        paint.stroke_width = value;
    }
    if let Some(value) = attr(node, "stroke-linecap") {
        paint.stroke_linecap = parse_linecap(value, inherited.stroke_linecap);
    }
    if let Some(value) = attr(node, "stroke-linejoin") {
        paint.stroke_linejoin = parse_linejoin(value, inherited.stroke_linejoin);
    }
    if let Some(value) = attr(node, "fill-rule") {
        paint.fill_rule = parse_fill_rule(value, inherited.fill_rule);
    }
    if let Some(value) = attr(node, "opacity").and_then(parse_number) {
        paint.opacity = (inherited.opacity * value).clamp(0.0, 1.0);
    }
    paint
}

fn geometry_path(node: &SvgNode) -> Option<PathData> {
    match node.tag.as_str() {
        "path" => attr(node, "d").map(|value| PathData::Svg(value.to_string())),
        "line" => Some(PathData::Points {
            points: vec![
                (
                    number_attr(node, "x1")?,
                    number_attr(node, "y1")?,
                ),
                (
                    number_attr(node, "x2")?,
                    number_attr(node, "y2")?,
                ),
            ],
            closed: false,
        }),
        "polyline" => Some(PathData::Points {
            points: parse_points(attr(node, "points")?),
            closed: false,
        }),
        "polygon" => Some(PathData::Points {
            points: parse_points(attr(node, "points")?),
            closed: true,
        }),
        "rect" => {
            let rx_attr = number_attr(node, "rx");
            let ry_attr = number_attr(node, "ry");
            let rx = rx_attr.or(ry_attr).unwrap_or(0.0).max(0.0);
            let ry = ry_attr.or(rx_attr).unwrap_or(0.0).max(0.0);
            Some(PathData::Rect {
                x: number_attr(node, "x").unwrap_or(0.0),
                y: number_attr(node, "y").unwrap_or(0.0),
                width: number_attr(node, "width")?,
                height: number_attr(node, "height")?,
                rx,
                ry,
            })
        }
        "circle" => Some(PathData::Ellipse {
            cx: number_attr(node, "cx")?,
            cy: number_attr(node, "cy")?,
            rx: number_attr(node, "r")?,
            ry: number_attr(node, "r")?,
        }),
        "ellipse" => Some(PathData::Ellipse {
            cx: number_attr(node, "cx")?,
            cy: number_attr(node, "cy")?,
            rx: number_attr(node, "rx")?,
            ry: number_attr(node, "ry")?,
        }),
        _ => None,
    }
}

#[derive(Clone)]
enum PathData {
    Svg(String),
    Points {
        points: Vec<(f32, f32)>,
        closed: bool,
    },
    Rect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        rx: f32,
        ry: f32,
    },
    Ellipse { cx: f32, cy: f32, rx: f32, ry: f32 },
}

fn collect_recorded_geometry(node: &SvgNode, out: &mut Vec<Vec<PathCommand>>) {
    if node.tag != "g" && node.tag != "svg" {
        if let Some(data) = geometry_path(node) {
            let mut commands = Vec::new();
            emit_path_data(&mut commands, &data);
            out.push(commands);
        }
    }
    for child in &node.children {
        collect_recorded_geometry(child, out);
    }
}

fn collect_tessellated_fill_paths(
    node: &SvgNode,
    inherited_view: Viewport,
    out: &mut Vec<Path<Pixels>>,
) -> gpui::Result<()> {
    let view = transform_view(inherited_view, attr(node, "transform"));
    if node.tag != "g" && node.tag != "svg" {
        if let Some(data) = geometry_path(node) {
            out.push(build_path(
                &data,
                view,
                false,
                1.0,
                LineCap::Butt,
                LineJoin::Miter,
                FillRule::NonZero,
            )?);
        }
    }
    for child in &node.children {
        collect_tessellated_fill_paths(child, view, out)?;
    }
    Ok(())
}

fn emit_path_data(sink: &mut impl PathSink, data: &PathData) {
    match data {
        PathData::Svg(value) => build_svg_path(sink, value),
        PathData::Points { points, closed } => {
            for (index, (x, y)) in points.iter().copied().enumerate() {
                if index == 0 {
                    sink.move_to((x, y));
                } else {
                    sink.line_to((x, y));
                }
            }
            if *closed && points.len() > 2 {
                sink.close();
            }
        }
        PathData::Rect {
            x,
            y,
            width,
            height,
            rx,
            ry,
        } => build_rect(sink, *x, *y, *width, *height, *rx, *ry),
        PathData::Ellipse { cx, cy, rx, ry } => build_ellipse(sink, *cx, *cy, *rx, *ry),
    }
}

fn build_path(
    data: &PathData,
    view: Viewport,
    stroke: bool,
    stroke_width: f32,
    stroke_linecap: LineCap,
    stroke_linejoin: LineJoin,
    fill_rule: FillRule,
) -> gpui::Result<Path<Pixels>> {
    let mut builder = if stroke {
        let width = stroke_width * stroke_scale(view);
        let options = StrokeOptions::default()
            .with_line_width(width)
            .with_line_cap(stroke_linecap)
            .with_line_join(stroke_linejoin);
        PathBuilder::stroke(px(width)).with_style(PathStyle::Stroke(options))
    } else {
        let options = FillOptions::default().with_fill_rule(fill_rule);
        PathBuilder::fill().with_style(PathStyle::Fill(options))
    };
    emit_path_data(&mut builder, data);
    builder.transform(gpui::Transform::new(view.a, view.b, view.c, view.d, view.e, view.f));
    builder.build()
}

fn stroke_scale(view: Viewport) -> f32 {
    let determinant = (view.a * view.d - view.b * view.c).abs();
    if determinant.is_finite() && determinant > f32::EPSILON {
        determinant.sqrt()
    } else {
        1.0
    }
}

fn build_svg_path(sink: &mut impl PathSink, data: &str) {
    let mut current = (0.0_f64, 0.0_f64);
    let mut start = current;
    let mut cubic_control: Option<(f64, f64)> = None;
    let mut quadratic_control: Option<(f64, f64)> = None;
    for segment in PathParser::from(data).flatten() {
        let (next, cubic, quadratic) = match segment {
            PathSegment::MoveTo { abs, x, y } => {
                let p = target(current, abs, x, y);
                sink.move_to((p.0 as f32, p.1 as f32));
                start = p;
                (p, None, None)
            }
            PathSegment::LineTo { abs, x, y } => {
                let p = target(current, abs, x, y);
                sink.line_to((p.0 as f32, p.1 as f32));
                (p, None, None)
            }
            PathSegment::HorizontalLineTo { abs, x } => {
                let p = if abs { (x, current.1) } else { (current.0 + x, current.1) };
                sink.line_to((p.0 as f32, p.1 as f32));
                (p, None, None)
            }
            PathSegment::VerticalLineTo { abs, y } => {
                let p = if abs { (current.0, y) } else { (current.0, current.1 + y) };
                sink.line_to((p.0 as f32, p.1 as f32));
                (p, None, None)
            }
            PathSegment::CurveTo { abs, x1, y1, x2, y2, x, y } => {
                let a = target(current, abs, x1, y1);
                let b = target(current, abs, x2, y2);
                let p = target(current, abs, x, y);
                sink.cubic_bezier_to(
                    (p.0 as f32, p.1 as f32),
                    (a.0 as f32, a.1 as f32),
                    (b.0 as f32, b.1 as f32),
                );
                (p, Some(b), None)
            }
            PathSegment::SmoothCurveTo { abs, x2, y2, x, y } => {
                let a = cubic_control
                    .map(|c| (2.0 * current.0 - c.0, 2.0 * current.1 - c.1))
                    .unwrap_or(current);
                let b = target(current, abs, x2, y2);
                let p = target(current, abs, x, y);
                sink.cubic_bezier_to(
                    (p.0 as f32, p.1 as f32),
                    (a.0 as f32, a.1 as f32),
                    (b.0 as f32, b.1 as f32),
                );
                (p, Some(b), None)
            }
            PathSegment::Quadratic { abs, x1, y1, x, y } => {
                let c = target(current, abs, x1, y1);
                let p = target(current, abs, x, y);
                sink.curve_to((p.0 as f32, p.1 as f32), (c.0 as f32, c.1 as f32));
                (p, None, Some(c))
            }
            PathSegment::SmoothQuadratic { abs, x, y } => {
                let c = quadratic_control
                    .map(|q| (2.0 * current.0 - q.0, 2.0 * current.1 - q.1))
                    .unwrap_or(current);
                let p = target(current, abs, x, y);
                sink.curve_to((p.0 as f32, p.1 as f32), (c.0 as f32, c.1 as f32));
                (p, None, Some(c))
            }
            PathSegment::EllipticalArc {
                abs,
                rx,
                ry,
                x_axis_rotation,
                large_arc,
                sweep,
                x,
                y,
            } => {
                let p = target(current, abs, x, y);
                sink.arc_to(
                    (rx as f32, ry as f32),
                    x_axis_rotation as f32,
                    large_arc,
                    sweep,
                    (p.0 as f32, p.1 as f32),
                );
                (p, None, None)
            }
            PathSegment::ClosePath { .. } => {
                sink.close();
                (start, None, None)
            }
        };
        current = next;
        cubic_control = cubic;
        quadratic_control = quadratic;
    }
}

fn target(current: (f64, f64), abs: bool, x: f64, y: f64) -> (f64, f64) {
    if abs { (x, y) } else { (current.0 + x, current.1 + y) }
}

fn build_rect(
    sink: &mut impl PathSink,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    rx: f32,
    ry: f32,
) {
    if width <= 0.0 || height <= 0.0 {
        return;
    }
    let rx = rx.max(0.0).min(width / 2.0);
    let ry = ry.max(0.0).min(height / 2.0);
    if rx <= 0.0 || ry <= 0.0 {
        sink.move_to((x, y));
        sink.line_to((x + width, y));
        sink.line_to((x + width, y + height));
        sink.line_to((x, y + height));
        sink.close();
        return;
    }
    build_rounded_rect(sink, x, y, width, height, rx, ry);
}

fn build_rounded_rect(
    sink: &mut impl PathSink,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    rx: f32,
    ry: f32,
) {
    let right = x + width;
    let bottom = y + height;
    let kx = KAPPA * rx;
    let ky = KAPPA * ry;
    sink.move_to((x + rx, y));
    sink.line_to((right - rx, y));
    sink.cubic_bezier_to((right, y + ry), (right - rx + kx, y), (right, y + ry - ky));
    sink.line_to((right, bottom - ry));
    sink.cubic_bezier_to((right - rx, bottom), (right, bottom - ry + ky), (right - rx + kx, bottom));
    sink.line_to((x + rx, bottom));
    sink.cubic_bezier_to((x, bottom - ry), (x + rx - kx, bottom), (x, bottom - ry + ky));
    sink.line_to((x, y + ry));
    sink.cubic_bezier_to((x + rx, y), (x, y + ry - ky), (x + rx - kx, y));
    sink.close();
}

fn build_ellipse(sink: &mut impl PathSink, cx: f32, cy: f32, rx: f32, ry: f32) {
    if rx <= 0.0 || ry <= 0.0 {
        return;
    }
    let kx = KAPPA * rx;
    let ky = KAPPA * ry;
    sink.move_to((cx + rx, cy));
    sink.cubic_bezier_to((cx, cy + ry), (cx + rx, cy + ky), (cx + kx, cy + ry));
    sink.cubic_bezier_to((cx - rx, cy), (cx - kx, cy + ry), (cx - rx, cy + ky));
    sink.cubic_bezier_to((cx, cy - ry), (cx - rx, cy - ky), (cx - kx, cy - ry));
    sink.cubic_bezier_to((cx + rx, cy), (cx + kx, cy - ry), (cx + rx, cy - ky));
    sink.close();
}

fn transform_view(view: Viewport, value: Option<&str>) -> Viewport {
    let Some(value) = value else {
        return view;
    };
    let mut local = Viewport {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
    };
    for token in TransformListParser::from(value).flatten() {
        let next = match token {
            TransformListToken::Translate { tx, ty } => Viewport {
                a: 1.0,
                b: 0.0,
                c: 0.0,
                d: 1.0,
                e: tx as f32,
                f: ty as f32,
            },
            TransformListToken::Scale { sx, sy } => Viewport {
                a: sx as f32,
                b: 0.0,
                c: 0.0,
                d: sy as f32,
                e: 0.0,
                f: 0.0,
            },
            TransformListToken::Rotate { angle } => {
                let radians = (angle as f32).to_radians();
                let (sin, cos) = radians.sin_cos();
                Viewport {
                    a: cos,
                    b: sin,
                    c: -sin,
                    d: cos,
                    e: 0.0,
                    f: 0.0,
                }
            }
            TransformListToken::Matrix { a, b, c, d, e, f } => Viewport {
                a: a as f32,
                b: b as f32,
                c: c as f32,
                d: d as f32,
                e: e as f32,
                f: f as f32,
            },
            TransformListToken::SkewX { angle } => Viewport {
                a: 1.0,
                b: 0.0,
                c: (angle as f32).to_radians().tan(),
                d: 1.0,
                e: 0.0,
                f: 0.0,
            },
            TransformListToken::SkewY { angle } => Viewport {
                a: 1.0,
                b: (angle as f32).to_radians().tan(),
                c: 0.0,
                d: 1.0,
                e: 0.0,
                f: 0.0,
            },
        };
        local = multiply(local, next);
    }
    multiply(view, local)
}

fn multiply(left: Viewport, right: Viewport) -> Viewport {
    Viewport {
        a: left.a * right.a + left.c * right.b,
        b: left.b * right.a + left.d * right.b,
        c: left.a * right.c + left.c * right.d,
        d: left.b * right.c + left.d * right.d,
        e: left.a * right.e + left.c * right.f + left.e,
        f: left.b * right.e + left.d * right.f + left.f,
    }
}

fn parse_points(value: &str) -> Vec<(f32, f32)> {
    let values = value
        .split(|ch: char| ch == ',' || ch.is_ascii_whitespace())
        .filter_map(|part| part.parse::<f32>().ok())
        .collect::<Vec<_>>();
    values.chunks_exact(2).map(|p| (p[0], p[1])).collect()
}

fn parse_view_box(value: &str) -> Option<[f32; 4]> {
    let values = parse_points(value).into_iter().flat_map(|(a, b)| [a, b]).collect::<Vec<_>>();
    (values.len() == 4).then(|| [values[0], values[1], values[2], values[3]])
}

fn attr<'a>(node: &'a SvgNode, name: &str) -> Option<&'a str> {
    node.attrs.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
}

fn number_attr(node: &SvgNode, name: &str) -> Option<f32> {
    attr(node, name).and_then(parse_number)
}

fn parse_number(value: &str) -> Option<f32> {
    value.trim().trim_end_matches("px").parse().ok()
}

fn parse_linecap(value: &str, fallback: LineCap) -> LineCap {
    match value.trim().to_ascii_lowercase().as_str() {
        "butt" => LineCap::Butt,
        "round" => LineCap::Round,
        "square" => LineCap::Square,
        _ => fallback,
    }
}

fn parse_linejoin(value: &str, fallback: LineJoin) -> LineJoin {
    match value.trim().to_ascii_lowercase().as_str() {
        "miter" => LineJoin::Miter,
        "round" => LineJoin::Round,
        "bevel" => LineJoin::Bevel,
        _ => fallback,
    }
}

fn parse_fill_rule(value: &str, fallback: FillRule) -> FillRule {
    match value.trim().to_ascii_lowercase().as_str() {
        "evenodd" => FillRule::EvenOdd,
        "nonzero" => FillRule::NonZero,
        _ => fallback,
    }
}

fn parse_color(value: &str, fallback: Option<Hsla>, current_color: Hsla) -> Option<Hsla> {
    let value = value.trim();
    if value.eq_ignore_ascii_case("none") {
        return None;
    }
    if value.eq_ignore_ascii_case("currentcolor") {
        return Some(current_color);
    }
    let hex = match value.strip_prefix('#') {
        Some(hex) => hex,
        None => return fallback.or(Some(current_color)),
    };
    let parsed = match hex.len() {
        6 => u32::from_str_radix(hex, 16).ok(),
        3 => {
            let digits = hex.chars().collect::<Vec<_>>();
            let expanded = digits.iter().fold(0_u32, |out, digit| {
                let n = digit.to_digit(16).unwrap_or(0);
                (out << 8) | (n * 17)
            });
            Some(expanded)
        }
        _ => None,
    }?;
    Some(rgb(parsed).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stroke_scale_tracks_uniform_and_non_uniform_area_scale() {
        assert!((stroke_scale(Viewport {
            a: 2.0,
            b: 0.0,
            c: 0.0,
            d: 2.0,
            e: 0.0,
            f: 0.0,
        }) - 2.0)
            .abs()
            < f32::EPSILON);
        assert!((stroke_scale(Viewport {
            a: 2.0,
            b: 0.0,
            c: 0.0,
            d: 4.0,
            e: 0.0,
            f: 0.0,
        }) - 2.828427)
            .abs()
            < 0.00001);
    }

    #[test]
    fn current_color_and_opacity_are_structured_paint_values() {
        let color = rgb(0x336699).into();
        assert_eq!(parse_color("currentColor", None, color).unwrap().to_rgb(), color.to_rgb());
        let node = SvgNode {
            tag: "path".into(),
            attrs: vec![("opacity".into(), "0.5".into()), ("fill-rule".into(), "evenodd".into())],
            children: Vec::new(),
        };
        let paint = paint_for(&node, Paint::default());
        assert!((paint.opacity - 0.5).abs() < f32::EPSILON);
        assert_eq!(paint.fill_rule, FillRule::EvenOdd);
    }

    fn assert_near(actual: f32, expected: f32, tol: f32, label: &str) {
        assert!(
            (actual - expected).abs() <= tol,
            "{label}: expected {expected} (±{tol}), got {actual}"
        );
    }

    fn assert_point_near(actual: (f32, f32), expected: (f32, f32), tol: f32, label: &str) {
        assert_near(actual.0, expected.0, tol, &format!("{label}.x"));
        assert_near(actual.1, expected.1, tol, &format!("{label}.y"));
    }

    fn assert_commands_near(actual: &[PathCommand], expected: &[PathCommand], tol: f32) {
        assert_eq!(actual.len(), expected.len(), "command count mismatch: {actual:?}");
        for (idx, (a, e)) in actual.iter().zip(expected.iter()).enumerate() {
            match (a, e) {
                (PathCommand::MoveTo { to: a }, PathCommand::MoveTo { to: e }) => {
                    assert_point_near(*a, *e, tol, &format!("cmd[{idx}].MoveTo.to"));
                }
                (PathCommand::LineTo { to: a }, PathCommand::LineTo { to: e }) => {
                    assert_point_near(*a, *e, tol, &format!("cmd[{idx}].LineTo.to"));
                }
                (
                    PathCommand::CurveTo { to: a_to, ctrl: a_ctrl },
                    PathCommand::CurveTo { to: e_to, ctrl: e_ctrl },
                ) => {
                    assert_point_near(*a_to, *e_to, tol, &format!("cmd[{idx}].CurveTo.to"));
                    assert_point_near(*a_ctrl, *e_ctrl, tol, &format!("cmd[{idx}].CurveTo.ctrl"));
                }
                (
                    PathCommand::CubicBezierTo {
                        to: a_to,
                        control_a: a_ca,
                        control_b: a_cb,
                    },
                    PathCommand::CubicBezierTo {
                        to: e_to,
                        control_a: e_ca,
                        control_b: e_cb,
                    },
                ) => {
                    assert_point_near(*a_to, *e_to, tol, &format!("cmd[{idx}].Cubic.to"));
                    assert_point_near(*a_ca, *e_ca, tol, &format!("cmd[{idx}].Cubic.control_a"));
                    assert_point_near(*a_cb, *e_cb, tol, &format!("cmd[{idx}].Cubic.control_b"));
                }
                (
                    PathCommand::ArcTo {
                        radii: a_r,
                        x_rotation: a_rot,
                        large_arc: a_la,
                        sweep: a_sw,
                        to: a_to,
                    },
                    PathCommand::ArcTo {
                        radii: e_r,
                        x_rotation: e_rot,
                        large_arc: e_la,
                        sweep: e_sw,
                        to: e_to,
                    },
                ) => {
                    assert_point_near(*a_r, *e_r, tol, &format!("cmd[{idx}].Arc.radii"));
                    assert_near(*a_rot, *e_rot, tol, &format!("cmd[{idx}].Arc.x_rotation"));
                    assert_eq!(a_la, e_la, "cmd[{idx}].Arc.large_arc");
                    assert_eq!(a_sw, e_sw, "cmd[{idx}].Arc.sweep");
                    assert_point_near(*a_to, *e_to, tol, &format!("cmd[{idx}].Arc.to"));
                }
                (PathCommand::Close, PathCommand::Close) => {}
                _ => panic!("cmd[{idx}] mismatch: expected {e:?}, got {a:?}"),
            }
        }
    }

    fn triangle_area(path: &Path<Pixels>) -> f32 {
        assert_eq!(path.vertices.len() % 3, 0, "vertices must form triangles");
        path.vertices
            .chunks_exact(3)
            .map(|tri| {
                let (x0, y0) = (tri[0].xy_position.x.as_f32(), tri[0].xy_position.y.as_f32());
                let (x1, y1) = (tri[1].xy_position.x.as_f32(), tri[1].xy_position.y.as_f32());
                let (x2, y2) = (tri[2].xy_position.x.as_f32(), tri[2].xy_position.y.as_f32());
                0.5 * ((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)).abs()
            })
            .sum()
    }

    #[test]
    fn circle_emits_quarter_arcs_in_to_control_a_control_b_order_and_tessellates_bounds() {
        let svg = SvgBuilder::new("svg").child(
            SvgBuilder::new("circle")
                .attr("cx", 10)
                .attr("cy", 20)
                .attr("r", 8),
        );
        let k = KAPPA * 8.0;
        let recorded = svg.record_geometry();
        assert_eq!(recorded.len(), 1);
        assert_commands_near(
            &recorded[0],
            &[
                PathCommand::MoveTo { to: (18.0, 20.0) },
                PathCommand::CubicBezierTo {
                    to: (10.0, 28.0),
                    control_a: (18.0, 20.0 + k),
                    control_b: (10.0 + k, 28.0),
                },
                PathCommand::CubicBezierTo {
                    to: (2.0, 20.0),
                    control_a: (10.0 - k, 28.0),
                    control_b: (2.0, 20.0 + k),
                },
                PathCommand::CubicBezierTo {
                    to: (10.0, 12.0),
                    control_a: (2.0, 20.0 - k),
                    control_b: (10.0 - k, 12.0),
                },
                PathCommand::CubicBezierTo {
                    to: (18.0, 20.0),
                    control_a: (10.0 + k, 12.0),
                    control_b: (18.0, 20.0 - k),
                },
                PathCommand::Close,
            ],
            1e-5,
        );

        // Pinned lyon_tessellation 1.0.23 uses FillOptions::DEFAULT_TOLERANCE = 0.1 px, so
        // chord flattening slightly understates curved-shape bounds/area relative to analytic values.
        let paths = svg.tessellate_fill_paths().expect("circle tessellation");
        assert_eq!(paths.len(), 1);
        let path = &paths[0];
        assert_near(path.bounds.origin.x.as_f32(), 2.0, 0.15, "circle.bounds.x");
        assert_near(path.bounds.origin.y.as_f32(), 12.0, 0.15, "circle.bounds.y");
        assert_near(path.bounds.size.width.as_f32(), 16.0, 0.15, "circle.bounds.w");
        assert_near(path.bounds.size.height.as_f32(), 16.0, 0.15, "circle.bounds.h");
        assert_near(
            triangle_area(path),
            std::f32::consts::PI * 8.0 * 8.0,
            6.0,
            "circle.area",
        );
    }

    #[test]
    fn ellipse_emits_quarter_arcs_in_to_control_a_control_b_order_and_tessellates_bounds() {
        let svg = SvgBuilder::new("svg").child(
            SvgBuilder::new("ellipse")
                .attr("cx", 12)
                .attr("cy", 18)
                .attr("rx", 10)
                .attr("ry", 6),
        );
        let kx = KAPPA * 10.0;
        let ky = KAPPA * 6.0;
        let recorded = svg.record_geometry();
        assert_eq!(recorded.len(), 1);
        assert_commands_near(
            &recorded[0],
            &[
                PathCommand::MoveTo { to: (22.0, 18.0) },
                PathCommand::CubicBezierTo {
                    to: (12.0, 24.0),
                    control_a: (22.0, 18.0 + ky),
                    control_b: (12.0 + kx, 24.0),
                },
                PathCommand::CubicBezierTo {
                    to: (2.0, 18.0),
                    control_a: (12.0 - kx, 24.0),
                    control_b: (2.0, 18.0 + ky),
                },
                PathCommand::CubicBezierTo {
                    to: (12.0, 12.0),
                    control_a: (2.0, 18.0 - ky),
                    control_b: (12.0 - kx, 12.0),
                },
                PathCommand::CubicBezierTo {
                    to: (22.0, 18.0),
                    control_a: (12.0 + kx, 12.0),
                    control_b: (22.0, 18.0 - ky),
                },
                PathCommand::Close,
            ],
            1e-5,
        );

        let paths = svg.tessellate_fill_paths().expect("ellipse tessellation");
        assert_eq!(paths.len(), 1);
        let path = &paths[0];
        assert_near(path.bounds.origin.x.as_f32(), 2.0, 0.15, "ellipse.bounds.x");
        assert_near(path.bounds.origin.y.as_f32(), 12.0, 0.15, "ellipse.bounds.y");
        assert_near(path.bounds.size.width.as_f32(), 20.0, 0.15, "ellipse.bounds.w");
        assert_near(path.bounds.size.height.as_f32(), 12.0, 0.15, "ellipse.bounds.h");
        assert_near(
            triangle_area(path),
            std::f32::consts::PI * 10.0 * 6.0,
            6.0,
            "ellipse.area",
        );
    }

    #[test]
    fn rounded_rect_emits_all_four_corners_in_to_control_a_control_b_order_and_inherits_rx_only() {
        let svg = SvgBuilder::new("svg").child(
            SvgBuilder::new("rect")
                .attr("x", 10)
                .attr("y", 20)
                .attr("width", 40)
                .attr("height", 30)
                .attr("rx", 6)
                .attr("ry", 4),
        );
        let kx = KAPPA * 6.0;
        let ky = KAPPA * 4.0;
        let recorded = svg.record_geometry();
        assert_eq!(recorded.len(), 1);
        assert_commands_near(
            &recorded[0],
            &[
                PathCommand::MoveTo { to: (16.0, 20.0) },
                PathCommand::LineTo { to: (44.0, 20.0) },
                PathCommand::CubicBezierTo {
                    to: (50.0, 24.0),
                    control_a: (44.0 + kx, 20.0),
                    control_b: (50.0, 24.0 - ky),
                },
                PathCommand::LineTo { to: (50.0, 46.0) },
                PathCommand::CubicBezierTo {
                    to: (44.0, 50.0),
                    control_a: (50.0, 46.0 + ky),
                    control_b: (44.0 + kx, 50.0),
                },
                PathCommand::LineTo { to: (16.0, 50.0) },
                PathCommand::CubicBezierTo {
                    to: (10.0, 46.0),
                    control_a: (16.0 - kx, 50.0),
                    control_b: (10.0, 46.0 + ky),
                },
                PathCommand::LineTo { to: (10.0, 24.0) },
                PathCommand::CubicBezierTo {
                    to: (16.0, 20.0),
                    control_a: (10.0, 24.0 - ky),
                    control_b: (16.0 - kx, 20.0),
                },
                PathCommand::Close,
            ],
            1e-5,
        );

        let paths = svg.tessellate_fill_paths().expect("rounded rect tessellation");
        assert_eq!(paths.len(), 1);
        let path = &paths[0];
        assert_near(path.bounds.origin.x.as_f32(), 10.0, 0.15, "rect.bounds.x");
        assert_near(path.bounds.origin.y.as_f32(), 20.0, 0.15, "rect.bounds.y");
        assert_near(path.bounds.size.width.as_f32(), 40.0, 0.15, "rect.bounds.w");
        assert_near(path.bounds.size.height.as_f32(), 30.0, 0.15, "rect.bounds.h");
        assert_near(
            triangle_area(path),
            40.0 * 30.0 - (4.0 - std::f32::consts::PI) * 6.0 * 4.0,
            4.0,
            "rect.area",
        );

        // SVG spec: when only rx is specified on <rect>, ry defaults to rx (common in Lucide).
        let rx_only = SvgBuilder::new("svg").child(
            SvgBuilder::new("rect")
                .attr("x", 3)
                .attr("y", 3)
                .attr("width", 18)
                .attr("height", 18)
                .attr("rx", 2),
        );
        let kr = KAPPA * 2.0;
        let rx_only_recorded = rx_only.record_geometry();
        assert_eq!(rx_only_recorded.len(), 1);
        assert_commands_near(
            &rx_only_recorded[0],
            &[
                PathCommand::MoveTo { to: (5.0, 3.0) },
                PathCommand::LineTo { to: (19.0, 3.0) },
                PathCommand::CubicBezierTo {
                    to: (21.0, 5.0),
                    control_a: (19.0 + kr, 3.0),
                    control_b: (21.0, 5.0 - kr),
                },
                PathCommand::LineTo { to: (21.0, 19.0) },
                PathCommand::CubicBezierTo {
                    to: (19.0, 21.0),
                    control_a: (21.0, 19.0 + kr),
                    control_b: (19.0 + kr, 21.0),
                },
                PathCommand::LineTo { to: (5.0, 21.0) },
                PathCommand::CubicBezierTo {
                    to: (3.0, 19.0),
                    control_a: (5.0 - kr, 21.0),
                    control_b: (3.0, 19.0 + kr),
                },
                PathCommand::LineTo { to: (3.0, 5.0) },
                PathCommand::CubicBezierTo {
                    to: (5.0, 3.0),
                    control_a: (3.0, 5.0 - kr),
                    control_b: (5.0 - kr, 3.0),
                },
                PathCommand::Close,
            ],
            1e-5,
        );
    }

    #[test]
    fn svg_path_cubic_and_quadratic_commands_preserve_gpui_argument_order() {
        let svg = SvgBuilder::new("svg").child(
            SvgBuilder::new("path")
                .attr("d", "M 0 0 C 0 10 10 10 10 0 S 20 -10 20 0 Q 25 10 30 0 T 40 0 Z"),
        );
        let recorded = svg.record_geometry();
        assert_eq!(recorded.len(), 1);
        assert_commands_near(
            &recorded[0],
            &[
                PathCommand::MoveTo { to: (0.0, 0.0) },
                PathCommand::CubicBezierTo {
                    to: (10.0, 0.0),
                    control_a: (0.0, 10.0),
                    control_b: (10.0, 10.0),
                },
                PathCommand::CubicBezierTo {
                    to: (20.0, 0.0),
                    control_a: (10.0, -10.0),
                    control_b: (20.0, -10.0),
                },
                PathCommand::CurveTo {
                    to: (30.0, 0.0),
                    ctrl: (25.0, 10.0),
                },
                PathCommand::CurveTo {
                    to: (40.0, 0.0),
                    ctrl: (35.0, -10.0),
                },
                PathCommand::Close,
            ],
            1e-5,
        );

        let cubic_arch = SvgBuilder::new("svg").child(
            SvgBuilder::new("path").attr("d", "M 0 0 C 0 10 10 10 10 0 L 0 0 Z"),
        );
        let cubic_paths = cubic_arch.tessellate_fill_paths().expect("cubic tessellation");
        assert_near(cubic_paths[0].bounds.origin.x.as_f32(), 0.0, 0.15, "cubic.bounds.x");
        assert_near(cubic_paths[0].bounds.origin.y.as_f32(), 0.0, 0.15, "cubic.bounds.y");
        assert_near(cubic_paths[0].bounds.size.width.as_f32(), 10.0, 0.15, "cubic.bounds.w");
        assert_near(cubic_paths[0].bounds.size.height.as_f32(), 7.5, 0.15, "cubic.bounds.h");

        let quad_arch = SvgBuilder::new("svg").child(
            SvgBuilder::new("path").attr("d", "M 0 0 Q 5 10 10 0 L 0 0 Z"),
        );
        let quad_paths = quad_arch.tessellate_fill_paths().expect("quad tessellation");
        assert_near(quad_paths[0].bounds.origin.x.as_f32(), 0.0, 0.15, "quad.bounds.x");
        assert_near(quad_paths[0].bounds.origin.y.as_f32(), 0.0, 0.15, "quad.bounds.y");
        assert_near(quad_paths[0].bounds.size.width.as_f32(), 10.0, 0.15, "quad.bounds.w");
        assert_near(quad_paths[0].bounds.size.height.as_f32(), 5.0, 0.15, "quad.bounds.h");
    }
}
