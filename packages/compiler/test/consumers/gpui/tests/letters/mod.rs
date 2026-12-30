//! The lines of a text. Every letter of the test font is 0.6 of the font size wide.

use gpui::{div, prelude::*, px, Pixels, TestAppContext, VisualTestContext, Window};
use proto_ui_gpui_support::letters::{text, within, Case, Letters};

struct Page;
impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        let part = |name: &'static str, width: f32, spacing: f32, words: &'static str| {
            let letters = Letters {
                spacing: px(spacing),
                case: Case::None,
            };
            div()
                .flex()
                .w(px(width))
                .child(
                    div()
                        .debug_selector(move || name.into())
                        .child(within(move |_, _| {
                            (text(words).into_any_element(), letters)
                        })),
                )
        };
        div()
            .text_size(px(10.))
            .line_height(px(10.))
            .child(part("line", 42., 0., "aa bbbb"))
            .child(part("spaced", 50., 3., "aa bbbb"))
            .child(part("narrow", 10., 0., "aa bbbb"))
            .child(part("accent", 50., 3., "x\u{301}y"))
    }
}

#[gpui::test]
fn a_text_breaks_between_words_and_counts_its_letter_spacing(cx: &mut TestAppContext) {
    let window = cx.add_window(|_, _| Page);
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.run_until_parked();
    let mut size = |name: &'static str| -> (Pixels, Pixels) {
        let size = ui.debug_bounds(name).unwrap().size;
        (size.width, size.height)
    };
    assert_eq!(size("line"), (px(42.), px(10.)));
    assert_eq!(size("spaced").1, px(20.));
    // An accent belongs to its letter. The test font gives it a width, but it gets no spacing.
    assert_eq!(size("accent").0, px(3. * 6. + 2. * 3.));
    // The box is as wide as its longest word, and the word stays whole.
    assert_eq!(size("narrow"), (px(24.), px(20.)));
}
