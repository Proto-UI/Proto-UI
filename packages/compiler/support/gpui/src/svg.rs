use gpui::{
    black, canvas, point, px, rgb, Bounds, FillOptions, FillRule, Hsla, Path, PathBuilder,
    PathStyle, Pixels, StrokeOptions, Styled, Window,
};
use lyon::tessellation::{LineCap, LineJoin};
use std::fmt::Display;
use svgtypes::{PathParser, PathSegment, TransformListParser, TransformListToken};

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
                path.clone(),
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
                path,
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
        "rect" => Some(PathData::Rect {
            x: number_attr(node, "x").unwrap_or(0.0),
            y: number_attr(node, "y").unwrap_or(0.0),
            width: number_attr(node, "width")?,
            height: number_attr(node, "height")?,
            rx: number_attr(node, "rx").unwrap_or(0.0),
            ry: number_attr(node, "ry").unwrap_or(0.0),
        }),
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

fn build_path(
    data: PathData,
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
    match data {
        PathData::Svg(value) => build_svg_path(&mut builder, &value),
        PathData::Points { points, closed } => {
            for (index, (x, y)) in points.iter().copied().enumerate() {
                if index == 0 {
                    builder.move_to(point(px(x), px(y)));
                } else {
                    builder.line_to(point(px(x), px(y)));
                }
            }
            if closed && points.len() > 2 {
                builder.close();
            }
        }
        PathData::Rect {
            x,
            y,
            width,
            height,
            rx,
            ry,
        } => build_rect(&mut builder, x, y, width, height, rx, ry),
        PathData::Ellipse { cx, cy, rx, ry } => build_ellipse(&mut builder, cx, cy, rx, ry),
    }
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

fn build_svg_path(builder: &mut PathBuilder, data: &str) {
    let mut current = (0.0_f64, 0.0_f64);
    let mut start = current;
    let mut cubic_control: Option<(f64, f64)> = None;
    let mut quadratic_control: Option<(f64, f64)> = None;
    for segment in PathParser::from(data).flatten() {
        let (next, cubic, quadratic) = match segment {
            PathSegment::MoveTo { abs, x, y } => {
                let p = target(current, abs, x, y);
                builder.move_to(point(px(p.0 as f32), px(p.1 as f32)));
                start = p;
                (p, None, None)
            }
            PathSegment::LineTo { abs, x, y } => {
                let p = target(current, abs, x, y);
                builder.line_to(point(px(p.0 as f32), px(p.1 as f32)));
                (p, None, None)
            }
            PathSegment::HorizontalLineTo { abs, x } => {
                let p = if abs { (x, current.1) } else { (current.0 + x, current.1) };
                builder.line_to(point(px(p.0 as f32), px(p.1 as f32)));
                (p, None, None)
            }
            PathSegment::VerticalLineTo { abs, y } => {
                let p = if abs { (current.0, y) } else { (current.0, current.1 + y) };
                builder.line_to(point(px(p.0 as f32), px(p.1 as f32)));
                (p, None, None)
            }
            PathSegment::CurveTo { abs, x1, y1, x2, y2, x, y } => {
                let a = target(current, abs, x1, y1);
                let b = target(current, abs, x2, y2);
                let p = target(current, abs, x, y);
                builder.cubic_bezier_to(point(px(p.0 as f32), px(p.1 as f32)), point(px(a.0 as f32), px(a.1 as f32)), point(px(b.0 as f32), px(b.1 as f32)));
                (p, Some(b), None)
            }
            PathSegment::SmoothCurveTo { abs, x2, y2, x, y } => {
                let a = cubic_control.map(|c| (2.0 * current.0 - c.0, 2.0 * current.1 - c.1)).unwrap_or(current);
                let b = target(current, abs, x2, y2);
                let p = target(current, abs, x, y);
                builder.cubic_bezier_to(point(px(p.0 as f32), px(p.1 as f32)), point(px(a.0 as f32), px(a.1 as f32)), point(px(b.0 as f32), px(b.1 as f32)));
                (p, Some(b), None)
            }
            PathSegment::Quadratic { abs, x1, y1, x, y } => {
                let c = target(current, abs, x1, y1);
                let p = target(current, abs, x, y);
                builder.curve_to(point(px(p.0 as f32), px(p.1 as f32)), point(px(c.0 as f32), px(c.1 as f32)));
                (p, None, Some(c))
            }
            PathSegment::SmoothQuadratic { abs, x, y } => {
                let c = quadratic_control.map(|q| (2.0 * current.0 - q.0, 2.0 * current.1 - q.1)).unwrap_or(current);
                let p = target(current, abs, x, y);
                builder.curve_to(point(px(p.0 as f32), px(p.1 as f32)), point(px(c.0 as f32), px(c.1 as f32)));
                (p, None, Some(c))
            }
            PathSegment::EllipticalArc { abs, rx, ry, x_axis_rotation, large_arc, sweep, x, y } => {
                let p = target(current, abs, x, y);
                builder.arc_to(point(px(rx as f32), px(ry as f32)), px(x_axis_rotation as f32), large_arc, sweep, point(px(p.0 as f32), px(p.1 as f32)));
                (p, None, None)
            }
            PathSegment::ClosePath { .. } => {
                builder.close();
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

fn build_rect(builder: &mut PathBuilder, x: f32, y: f32, width: f32, height: f32, rx: f32, ry: f32) {
    let rx = rx.min(width.abs() / 2.0);
    let ry = ry.min(height.abs() / 2.0);
    if rx == 0.0 || ry == 0.0 {
        builder.move_to(point(px(x), px(y)));
        builder.line_to(point(px(x + width), px(y)));
        builder.line_to(point(px(x + width), px(y + height)));
        builder.line_to(point(px(x), px(y + height)));
        builder.close();
        return;
    }
    build_rounded_rect(builder, x, y, width, height, rx, ry);
}

fn build_rounded_rect(builder: &mut PathBuilder, x: f32, y: f32, width: f32, height: f32, rx: f32, ry: f32) {
    const K: f32 = 0.5522848;
    builder.move_to(point(px(x + rx), px(y)));
    builder.line_to(point(px(x + width - rx), px(y)));
    builder.cubic_bezier_to(point(px(x + width), px(y + ry)), point(px(x + width - rx + K * rx), px(y)), point(px(x + width), px(y + ry - K * ry)));
    builder.line_to(point(px(x + width), px(y + height - ry)));
    builder.cubic_bezier_to(point(px(x + width - rx + K * rx), px(y + height)), point(px(x + width), px(y + height - ry + K * ry)), point(px(x + width - rx), px(y + height)));
    builder.line_to(point(px(x + rx), px(y + height)));
    builder.cubic_bezier_to(point(px(x), px(y + height - ry + K * ry)), point(px(x + rx - K * rx), px(y + height)), point(px(x), px(y + height - ry)));
    builder.line_to(point(px(x), px(y + ry)));
    builder.cubic_bezier_to(point(px(x + rx - K * rx), px(y)), point(px(x), px(y + ry - K * ry)), point(px(x + rx), px(y)));
    builder.close();
}

fn build_ellipse(builder: &mut PathBuilder, cx: f32, cy: f32, rx: f32, ry: f32) {
    const K: f32 = 0.5522848;
    builder.move_to(point(px(cx + rx), px(cy)));
    builder.cubic_bezier_to(point(px(cx), px(cy + K * ry)), point(px(cx + K * rx), px(cy)), point(px(cx), px(cy + ry)));
    builder.cubic_bezier_to(point(px(cx - K * rx), px(cy + ry)), point(px(cx), px(cy + K * ry)), point(px(cx - rx), px(cy)));
    builder.cubic_bezier_to(point(px(cx), px(cy - K * ry)), point(px(cx - K * rx), px(cy)), point(px(cx), px(cy - ry)));
    builder.cubic_bezier_to(point(px(cx + K * rx), px(cy - ry)), point(px(cx), px(cy - K * ry)), point(px(cx + rx), px(cy)));
    builder.close();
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
}
