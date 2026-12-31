use super::support::ObservedText;
use generated_gpui_consumer::bidi_text::{BidiText, BidiTextProps};
use gpui::{TestAppContext, TestDispatcher};
use std::sync::Arc;

// The authored string in authoring-bidi-text/text.proto.ts.txt, written with
// escapes because rustc denies raw bidirectional controls in literals.
const LABEL: &str = "a\u{202a}\u{202b}\u{202c}\u{202d}\u{202e}b\u{2066}\u{2067}\u{2068}\u{2069}c";

// Generated literals escape every bidi control, so the crate compiles under the
// default text_direction_codepoint_in_literal lint and keeps each code point.
#[test]
fn bidi_controls_in_authored_text_compile_and_render_unchanged() {
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text.clone());
    let window = cx.add_window(|_, _| BidiText::new(BidiTextProps::new()));
    let view = window.root(&mut cx).unwrap();
    let label = view.read_with(&cx, |view, _| view.projection().label().to_owned());
    assert!(label.chars().eq(LABEL.chars()), "{label:?}");
    text.expect_layout(LABEL);
}

#[test]
fn a_search_ignores_case_width_ligatures_and_accents() {
    let folded = ["\u{e9}", "\u{130}", "\u{fb01}", "\u{ff21}", "Stra\u{df}e"]
        .map(proto_ui_gpui_support::fold_text);
    assert_eq!(folded, ["e", "i", "fi", "a", "stra\u{df}e"]);
}
