use generated_gpui_consumer::utf16_order::{Utf16Order, Utf16OrderProps};

// The Node harness writes cases.rs with the flags JavaScript `<`, `<=`, `>`, `>=`
// give for the same strings.
fn cases() -> Vec<(&'static str, &'static str, &'static str)> {
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/utf16_order/cases.rs"
    ))
}

// Generated relational comparison of strings orders by UTF-16 code unit, as JavaScript
// does, including astral characters that sort above U+E000 by Unicode scalar value.
#[test]
fn string_relations_order_by_utf16_code_unit_like_javascript() {
    let cases = cases();
    assert!(cases.len() >= 4, "the harness wrote too few cases");
    for (left, right, expected) in cases {
        let props = Utf16OrderProps {
            left: left.into(),
            right: right.into(),
        };
        let projection = Utf16Order::new(props).projection();
        assert_eq!(projection.order(), expected, "{left:?} vs {right:?}");
        assert_eq!(projection.fixed(), "ltlt");
    }
}
