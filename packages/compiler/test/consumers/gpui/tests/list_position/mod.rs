use generated_gpui_consumer::list_position::{ListPosition, ListPositionProps};

// The Node harness writes cases.rs from the cases that the Web targets run too.
fn cases() -> Vec<(ListPositionProps, &'static str)> {
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/list_position/cases.rs"
    ))
}

#[test]
fn list_operations_by_position_report_what_every_target_reports() {
    let cases = cases();
    assert!(cases.len() >= 7, "the harness wrote too few cases");
    for (props, expected) in cases {
        let projection = ListPosition::new(props).projection();
        assert_eq!(projection.report(), expected);
    }
}
