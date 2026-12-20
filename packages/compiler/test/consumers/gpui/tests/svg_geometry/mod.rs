use super::support::ObservedText;
use generated_gpui_consumer::svg::{dynamic_svg, static_svg};
use gpui::{Path, Pixels, TestAppContext, TestDispatcher};
use proto_ui_gpui_support::svg::{PathCommand, SvgBuilder};
use std::sync::Arc;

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
fn circle_ellipse_and_rounded_rect_record_exact_cubic_arguments_and_tessellate_in_gpui() {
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
    // Pinned lyon_tessellation 1.0.23 uses FillOptions::DEFAULT_TOLERANCE = 0.1 px, so
    // chord flattening slightly understates curved-shape bounds/area relative to analytic values.
    let circle_path = &circle.tessellate_fill_paths().expect("circle tessellation")[0];
    assert_near(circle_path.bounds.origin.x.as_f32(), -10.0, 0.15, "circle.x");
    assert_near(circle_path.bounds.origin.y.as_f32(), -10.0, 0.15, "circle.y");
    assert_near(circle_path.bounds.size.width.as_f32(), 20.0, 0.15, "circle.w");
    assert_near(circle_path.bounds.size.height.as_f32(), 20.0, 0.15, "circle.h");
    assert_near(triangle_area(circle_path), std::f32::consts::PI * 100.0, 10.0, "circle.area");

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
    let ellipse_path = &ellipse.tessellate_fill_paths().expect("ellipse tessellation")[0];
    assert_near(ellipse_path.bounds.origin.x.as_f32(), 2.0, 0.15, "ellipse.x");
    assert_near(ellipse_path.bounds.origin.y.as_f32(), 12.0, 0.15, "ellipse.y");
    assert_near(ellipse_path.bounds.size.width.as_f32(), 20.0, 0.15, "ellipse.w");
    assert_near(ellipse_path.bounds.size.height.as_f32(), 12.0, 0.15, "ellipse.h");
    assert_near(triangle_area(ellipse_path), std::f32::consts::PI * 60.0, 6.0, "ellipse.area");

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
    let rect_path = &rounded_rect.tessellate_fill_paths().expect("rounded rect tessellation")[0];
    assert_near(rect_path.bounds.origin.x.as_f32(), 10.0, 0.15, "rect.x");
    assert_near(rect_path.bounds.origin.y.as_f32(), 20.0, 0.15, "rect.y");
    assert_near(rect_path.bounds.size.width.as_f32(), 40.0, 0.15, "rect.w");
    assert_near(rect_path.bounds.size.height.as_f32(), 30.0, 0.15, "rect.h");
    assert_near(
        triangle_area(rect_path),
        40.0 * 30.0 - (4.0 - std::f32::consts::PI) * 6.0 * 4.0,
        4.0,
        "rect.area",
    );

    let path_curves = SvgBuilder::new("svg")
        .child(SvgBuilder::new("path").attr("d", "M 0 0 C 0 10 10 10 10 0 L 0 0 Z"))
        .child(SvgBuilder::new("path").attr("d", "M 0 0 Q 5 10 10 0 L 0 0 Z"));
    let curve_paths = path_curves.tessellate_fill_paths().expect("path curves tessellation");
    assert_eq!(curve_paths.len(), 2);
    assert_near(curve_paths[0].bounds.size.width.as_f32(), 10.0, 0.15, "cubic.w");
    assert_near(curve_paths[0].bounds.size.height.as_f32(), 7.5, 0.15, "cubic.h");
    assert_near(curve_paths[1].bounds.size.width.as_f32(), 10.0, 0.15, "quad.w");
    assert_near(curve_paths[1].bounds.size.height.as_f32(), 5.0, 0.15, "quad.h");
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
    static_window.update(&mut cx, |_, window, _| window.refresh()).unwrap();
    dynamic_window.update(&mut cx, |_, window, _| window.refresh()).unwrap();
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
    dynamic_window.update(&mut cx, |_, window, _| window.refresh()).unwrap();
    cx.run_until_parked();
    drop((static_root, dynamic_root));
    cx.quit();
}
