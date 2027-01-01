use generated_gpui_consumer::plain_value::{PlainValue, PlainValueProps};

// The Node harness writes cases.rs from the cases that the Web targets run too.
fn cases() -> Vec<(PlainValueProps, &'static str)> {
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/plain_value/cases.rs"
    ))
}

#[test]
fn a_value_of_every_kind_reports_what_every_target_reports() {
    let cases = cases();
    assert!(cases.len() >= 12, "the harness wrote too few cases");
    for (props, expected) in cases {
        let projection = PlainValue::new(props).projection();
        assert_eq!(projection.report(), expected);
    }
}
