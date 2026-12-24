use super::support::ObservedText;
use generated_gpui_consumer::svg::{dynamic_svg, static_svg};
use gpui::{
    px, size, AppContext, Context, DevicePixels, HeadlessAppContext, HeadlessAtlas, IntoElement,
    PathPaint, PlatformAtlas, PlatformHeadlessRenderer, Render, Scene, Size, TestAppContext,
    TestDispatcher, Window,
};
use proto_ui_gpui_support::svg::{PathCommand, SvgBuilder};
use std::{cell::RefCell, rc::Rc, sync::Arc};

const KAPPA: f32 = 0.55228475;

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
    assert_eq!(
        actual.len(),
        expected.len(),
        "command count mismatch: {actual:?}"
    );
    for (idx, (a, e)) in actual.iter().zip(expected.iter()).enumerate() {
        match (a, e) {
            (PathCommand::MoveTo { to: a }, PathCommand::MoveTo { to: e }) => {
                assert_point_near(*a, *e, tol, &format!("cmd[{idx}].MoveTo.to"));
            }
            (PathCommand::LineTo { to: a }, PathCommand::LineTo { to: e }) => {
                assert_point_near(*a, *e, tol, &format!("cmd[{idx}].LineTo.to"));
            }
            (
                PathCommand::CurveTo {
                    to: a_to,
                    ctrl: a_ctrl,
                },
                PathCommand::CurveTo {
                    to: e_to,
                    ctrl: e_ctrl,
                },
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
            (PathCommand::Close, PathCommand::Close) => {}
            _ => panic!("cmd[{idx}] mismatch: expected {e:?}, got {a:?}"),
        }
    }
}

#[test]
fn circle_ellipse_and_rounded_rect_record_exact_cubic_arguments() {
    let circle = SvgBuilder::new("svg").child(
        SvgBuilder::new("circle")
            .attr("cx", 0)
            .attr("cy", 0)
            .attr("r", 10),
    );
    let k = KAPPA * 10.0;
    assert_commands_near(
        &circle.record_geometry()[0],
        &[
            PathCommand::MoveTo { to: (10.0, 0.0) },
            PathCommand::CubicBezierTo {
                to: (0.0, 10.0),
                control_a: (10.0, k),
                control_b: (k, 10.0),
            },
            PathCommand::CubicBezierTo {
                to: (-10.0, 0.0),
                control_a: (-k, 10.0),
                control_b: (-10.0, k),
            },
            PathCommand::CubicBezierTo {
                to: (0.0, -10.0),
                control_a: (-10.0, -k),
                control_b: (-k, -10.0),
            },
            PathCommand::CubicBezierTo {
                to: (10.0, 0.0),
                control_a: (k, -10.0),
                control_b: (10.0, -k),
            },
            PathCommand::Close,
        ],
        1e-5,
    );

    let ellipse = SvgBuilder::new("svg").child(
        SvgBuilder::new("ellipse")
            .attr("cx", 12)
            .attr("cy", 18)
            .attr("rx", 10)
            .attr("ry", 6),
    );
    let kx = KAPPA * 10.0;
    let ky = KAPPA * 6.0;
    assert_commands_near(
        &ellipse.record_geometry()[0],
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

    let rounded_rect = SvgBuilder::new("svg").child(
        SvgBuilder::new("rect")
            .attr("x", 10)
            .attr("y", 20)
            .attr("width", 40)
            .attr("height", 30)
            .attr("rx", 6)
            .attr("ry", 4),
    );
    let rkx = KAPPA * 6.0;
    let rky = KAPPA * 4.0;
    assert_commands_near(
        &rounded_rect.record_geometry()[0],
        &[
            PathCommand::MoveTo { to: (16.0, 20.0) },
            PathCommand::LineTo { to: (44.0, 20.0) },
            PathCommand::CubicBezierTo {
                to: (50.0, 24.0),
                control_a: (44.0 + rkx, 20.0),
                control_b: (50.0, 24.0 - rky),
            },
            PathCommand::LineTo { to: (50.0, 46.0) },
            PathCommand::CubicBezierTo {
                to: (44.0, 50.0),
                control_a: (50.0, 46.0 + rky),
                control_b: (44.0 + rkx, 50.0),
            },
            PathCommand::LineTo { to: (16.0, 50.0) },
            PathCommand::CubicBezierTo {
                to: (10.0, 46.0),
                control_a: (16.0 - rkx, 50.0),
                control_b: (10.0, 46.0 + rky),
            },
            PathCommand::LineTo { to: (10.0, 24.0) },
            PathCommand::CubicBezierTo {
                to: (16.0, 20.0),
                control_a: (10.0, 24.0 - rky),
                control_b: (16.0 - rkx, 20.0),
            },
            PathCommand::Close,
        ],
        1e-5,
    );
}

/// GPUI's own test renderer slot, filled with one that keeps the paths of a captured scene.
#[derive(Clone, Default)]
struct PaintedPaths {
    atlas: Arc<HeadlessAtlas>,
    paths: Rc<RefCell<Vec<PathPaint>>>,
}

impl PlatformHeadlessRenderer for PaintedPaths {
    fn render_scene(&mut self, _: &Scene, _: Size<DevicePixels>) -> gpui::Result<()> {
        Ok(())
    }

    fn render_scene_to_image(
        &mut self,
        scene: &Scene,
        size: Size<DevicePixels>,
    ) -> gpui::Result<image::RgbaImage> {
        let mut paths = Vec::new();
        for path in &scene.paths {
            path.append_to(&mut paths, &mut Vec::new(), &mut Vec::new());
        }
        self.paths.replace(paths);
        Ok(image::RgbaImage::new(
            size.width.0 as u32,
            size.height.0 as u32,
        ))
    }

    fn sprite_atlas(&self) -> Arc<dyn PlatformAtlas> {
        self.atlas.clone()
    }
}

type Shape = (&'static str, Vec<(&'static str, &'static str)>);
struct Drawing(Shape);

impl Render for Drawing {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let (tag, attributes) = &self.0;
        let shape = attributes
            .iter()
            .fold(SvgBuilder::new(tag), |shape, (name, value)| {
                shape.attr(name, value)
            });
        SvgBuilder::new("svg")
            .attr("width", 80)
            .attr("height", 80)
            .attr("viewBox", "0 0 40 40")
            .child(shape)
            .build()
    }
}

/// Draws `shape` in a 40 by 40 view box on an 80 by 80 element. Returns the left, top, width and
/// height of the one painted path in logical pixels, and whether it fills by the even-odd rule.
fn painted(shape: Shape) -> ([f32; 4], bool) {
    let renderer = PaintedPaths::default();
    let slot = renderer.clone();
    let mut cx = HeadlessAppContext::with_platform(
        Arc::new(ObservedText::default()),
        Arc::new(()),
        move || Ok(Some(Box::new(slot.clone()))),
    );
    let window = cx
        .open_window(size(px(80.), px(80.)), |_, cx| cx.new(|_| Drawing(shape)))
        .unwrap();
    cx.run_until_parked();
    cx.capture_screenshot(window.into()).unwrap();
    let scale = cx
        .update_window(window.into(), |_, window, _| window.scale_factor())
        .unwrap();
    let paths = renderer.paths.borrow();
    let [path] = paths.as_slice() else {
        panic!("expected one painted path, got {}", paths.len());
    };
    let bounds = path.bounds;
    let extent = [
        bounds.origin.x,
        bounds.origin.y,
        bounds.size.width,
        bounds.size.height,
    ];
    (
        extent.map(|value| value.as_f32() / scale),
        path.even_odd.as_bool(),
    )
}

#[test]
fn gpui_paints_svg_shapes_with_their_transform_stroke_and_fill_rule() {
    let path = |d| ("path", vec![("d", d)]);
    let circle = |name, value| {
        (
            "circle",
            vec![("cx", "10"), ("cy", "20"), ("r", "8"), (name, value)],
        )
    };
    let rect = vec![
        ("x", "10"),
        ("y", "20"),
        ("width", "20"),
        ("height", "10"),
        ("rx", "6"),
        ("ry", "4"),
    ];
    let line = |name, value| {
        let mut attributes = vec![("x1", "10"), ("y1", "20"), ("x2", "30"), ("y2", "20")];
        attributes.extend([("fill", "none"), ("stroke", "black"), ("stroke-width", "4")]);
        attributes.push((name, value));
        ("line", attributes)
    };
    let cases = [
        (circle("fill-rule", "nonzero"), [4., 24., 32., 32.], false),
        (circle("fill-rule", "evenodd"), [4., 24., 32., 32.], true),
        (
            circle("transform", "translate(1 2)"),
            [6., 28., 32., 32.],
            false,
        ),
        (
            circle("transform", "scale(0.5)"),
            [2., 12., 16., 16.],
            false,
        ),
        (("rect", rect), [20., 40., 40., 20.], false),
        (path("M 0 0 C 0 10 10 10 10 0 Z"), [0., 0., 20., 15.], false),
        (path("M 0 0 Q 5 10 10 0 Z"), [0., 0., 20., 10.], false),
        (line("stroke-linecap", "butt"), [20., 36., 40., 8.], false),
        (line("stroke-linecap", "square"), [16., 36., 48., 8.], false),
        (line("stroke-linecap", "round"), [16., 36., 48., 8.], false),
        (line("transform", "scale(0.5)"), [10., 18., 20., 4.], false),
    ];
    for (shape, expected, even_odd) in cases {
        let label = format!("{shape:?}");
        let (extent, painted_even_odd) = painted(shape);
        for (actual, expected) in extent.into_iter().zip(expected) {
            assert_near(actual, expected, 0.05, &label);
        }
        assert_eq!(painted_even_odd, even_odd, "{label}");
    }
}

#[test]
fn generated_static_and_dynamic_svg_components_render_in_headless_gpui() {
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text);
    let static_window = cx.add_window(|_, _| {
        static_svg::DeliveryBadge::new(static_svg::DeliveryBadgeProps {
            connected: false,
            caption: "static".into(),
        })
    });
    let dynamic_window = cx.add_window(|_, _| {
        dynamic_svg::DeliveryBadge::new(dynamic_svg::DeliveryBadgeProps {
            connected: true,
            caption: "dynamic".into(),
        })
    });
    cx.run_until_parked();
    static_window
        .update(&mut cx, |_, window, _| window.refresh())
        .unwrap();
    dynamic_window
        .update(&mut cx, |_, window, _| window.refresh())
        .unwrap();
    cx.run_until_parked();
    let static_root = static_window.root(&mut cx).expect("static svg root");
    let dynamic_root = dynamic_window.root(&mut cx).expect("dynamic svg root");
    // Exercise both branches ("curve" when connected=true, "line" when connected=false).
    dynamic_root.update(&mut cx, |view, cx| {
        view.set_props(
            dynamic_svg::DeliveryBadgeProps {
                connected: false,
                caption: "dynamic-line".into(),
            },
            cx,
        );
    });
    dynamic_window
        .update(&mut cx, |_, window, _| window.refresh())
        .unwrap();
    cx.run_until_parked();
    drop((static_root, dynamic_root));
    cx.quit();
}
