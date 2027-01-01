use generated_gpui_consumer::number_words::{NumberWords, NumberWordsData0, NumberWordsProps};

// The Node harness writes cases.rs from the cases that the Web targets run too.
fn cases() -> Vec<(NumberWordsProps, &'static str)> {
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/number_words/cases.rs"
    ))
}

#[test]
fn numbers_in_a_format_read_as_on_every_target() {
    let cases = cases();
    assert!(cases.len() >= 15, "the harness wrote too few cases");
    for (props, expected) in cases {
        let projection = NumberWords::new(props).projection();
        assert_eq!(projection.report(), expected);
    }
}
