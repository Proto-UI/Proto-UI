//! Length evaluation, checked against the forms the fixtures contain.

use std::collections::BTreeSet;

use proto_ui_style::length::{
    evaluate, evaluate_with_layout, looks_like_length, Dimension, LayoutContext, LengthContext,
    LengthError,
};
use proto_ui_style::{themes, vocabulary, ColorScheme, Substitution};

fn px(value: &str) -> f32 {
    evaluate(value, LengthContext::default())
        .unwrap_or_else(|error| panic!("{value}: {error:?}"))
        .px
}

#[test]
fn evaluates_every_recorded_unit() {
    assert_eq!(px("0"), 0.0);
    assert_eq!(px("2px"), 2.0);
    assert_eq!(px("-1px"), -1.0);
    assert_eq!(px("0.625rem"), 10.0);
    assert_eq!(px("1.25rem"), 20.0);

    // `em` follows the element, `rem` the root, so a context change separates
    // them; a module that folded both into one constant would pass otherwise.
    let context = LengthContext {
        root_font_size_px: 16.0,
        font_size_px: 24.0,
    };
    assert_eq!(evaluate("1rem", context).unwrap().px, 16.0);
    assert_eq!(evaluate("1em", context).unwrap().px, 24.0);
}

#[test]
fn viewport_units_and_containing_percentages_have_distinct_bases() {
    let fonts = LengthContext::default();
    let layout = LayoutContext {
        viewport_width_px: Some(1200.0),
        query_container_width_px: Some(300.0),
        viewport_height_px: Some(800.0),
    };
    let value = evaluate_with_layout("calc(50% - 10vw + 5vh)", fonts, layout).unwrap();
    assert_eq!(value.resolve(400.0), 120.0);
    assert_eq!(value.resolve(600.0), 220.0);
    assert_eq!(
        evaluate_with_layout("calc(100vh - 2rem)", fonts, layout).unwrap(),
        Dimension::px(768.0)
    );
    assert_eq!(
        evaluate_with_layout("calc(100cqw - 2px)", fonts, layout).unwrap(),
        Dimension::px(298.0)
    );
    assert!(matches!(
        evaluate("1cqw", fonts),
        Err(LengthError::NeedsQueryContainerWidth(_))
    ));
    let width_only = LayoutContext {
        viewport_height_px: None,
        ..layout
    };
    assert_eq!(
        evaluate_with_layout("10vw", fonts, width_only).unwrap(),
        Dimension::px(120.0)
    );
    assert!(matches!(
        evaluate_with_layout("2vh", fonts, width_only),
        Err(LengthError::NeedsViewport(_))
    ));
    assert!(matches!(
        evaluate("2vw", fonts),
        Err(LengthError::NeedsViewport(_))
    ));
    assert!(matches!(
        evaluate_with_layout("calc(2vh +)", fonts, layout),
        Err(LengthError::Malformed(_))
    ));
}

#[test]
fn keeps_a_percentage_symbolic_until_a_basis_arrives() {
    let half = evaluate("-50%", LengthContext::default()).unwrap();
    assert_eq!(half, Dimension::percent(-50.0));
    assert!(!half.is_absolute());
    assert_eq!(half.resolve(40.0), -20.0);

    // calc() mixing the two keeps both parts, because the pixel answer
    // depends on a basis this layer does not know.
    let mixed = evaluate("calc(100% - 1px)", LengthContext::default()).unwrap();
    assert_eq!(
        mixed,
        Dimension {
            px: -1.0,
            percent: 100.0
        }
    );
    assert_eq!(mixed.resolve(200.0), 199.0);
}

#[test]
fn evaluates_the_nested_forms_the_themes_produce() {
    // Shadcn's radius ramp after substitution.
    assert_eq!(px("max(calc(0.625rem - 2px), 0px)"), 8.0);
    assert_eq!(px("max(calc(0.625rem - 4px), 0px)"), 6.0);
    assert_eq!(px("calc(0.625rem + 4px)"), 14.0);
    // The former Brutalist unitless-zero radius yielded a number meeting a
    // length. Current themes no longer emit it, but CSS `calc()` still rejects
    // that arithmetic in either direction. Keep these synthetic negatives
    // independent of the current-theme inventory below.
    for expression in [
        "calc(0 + 4px)",
        "calc(0 - 4px)",
        "calc(4px + 0)",
        "calc(2 - 4px)",
        "max(calc(0 - 2px), 0px)",
        "min(max(calc(0 - 2px), 0px), 12px)",
    ] {
        assert!(
            matches!(
                evaluate(expression, LengthContext::default()),
                Err(LengthError::InvalidArithmetic(_))
            ),
            "{expression} must not evaluate"
        );
    }
    // A zero that is the whole value, rather than an operand in a sum, is the
    // one unitless length CSS does accept.
    assert_eq!(px("0"), 0.0);
    assert_eq!(px("min(8px, 12px)"), 8.0);

    // Nesting and precedence.
    assert_eq!(px("calc(2px + 3px * 2)"), 8.0);
    assert_eq!(px("calc((2px + 3px) * 2)"), 10.0);
    assert_eq!(px("calc(10px / 4)"), 2.5);
}

#[test]
fn keeps_zero_number_type_inside_math_functions() {
    for expression in ["calc(0)", "calc(0 + 0)", "min(0, 0)", "max(0, -0)"] {
        assert!(
            matches!(
                evaluate(expression, LengthContext::default()),
                Err(LengthError::Unsupported(_))
            ),
            "{expression} is a number, not a length"
        );
    }

    // The legacy unitless zero exception applies only to the complete length
    // token, not to an expression which happens to evaluate to zero.
    assert_eq!(
        evaluate("0", LengthContext::default()).unwrap(),
        Dimension::ZERO
    );
    assert_eq!(
        evaluate("-0", LengthContext::default()).unwrap(),
        Dimension::ZERO
    );
}

#[test]
fn requires_whitespace_on_both_sides_of_calc_additive_operators() {
    assert_eq!(px("calc(2px + 3px)"), 5.0);
    assert_eq!(px("calc(2px\t+\n3px)"), 5.0);

    for expression in [
        "calc(2px+ 3px)",
        "calc(2px +3px)",
        "calc(2px- 3px)",
        "calc(2px -3px)",
    ] {
        assert!(
            matches!(
                evaluate(expression, LengthContext::default()),
                Err(LengthError::Malformed(_))
            ),
            "{expression} must have whitespace on both sides of + or -"
        );
    }
}

#[test]
fn reports_what_it_cannot_answer_rather_than_guessing() {
    let context = LengthContext::default();

    // Comparing a percentage with a pixel value has no answer without the
    // basis, so it is reported instead of being silently resolved one way.
    assert!(matches!(
        evaluate("min(100%, 12px)", context),
        Err(LengthError::NeedsBasis(_))
    ));

    // Scaling a length by a length is not a length.
    assert!(matches!(
        evaluate("calc(2px * 3px)", context),
        Err(LengthError::InvalidArithmetic(_))
    ));
    assert!(matches!(
        evaluate("calc(2px / 0)", context),
        Err(LengthError::InvalidArithmetic(_))
    ));

    // A unit this module does not implement is distinguished from a typo.
    assert!(matches!(
        evaluate("2ch", context),
        Err(LengthError::Unsupported(_))
    ));
    assert!(matches!(
        evaluate("calc(2px +", context),
        Err(LengthError::Malformed(_))
    ));
    assert!(matches!(
        evaluate("flex", context),
        Err(LengthError::Malformed(_))
    ));
}

#[test]
fn tells_a_length_apart_from_a_keyword() {
    for value in [
        "0",
        "2px",
        "-1px",
        "0.625rem",
        "-50%",
        "1vw",
        "1vh",
        "1cqw",
        "calc(100% - 1px)",
        "min(8px, 12px)",
        "max(calc(1rem - 2px), 0px)",
    ] {
        assert!(
            looks_like_length(value),
            "{value} should look like a length"
        );
    }
    for value in [
        "flex",
        "absolute",
        "solid",
        "pointer",
        "1 / 1",
        "pui-enter",
        "",
        // Two lengths, as in `--pui-slide-anchor`.
        "0 calc(-100% - 0px)",
        "calc(100% + 0px) 0",
        "calc(100% + 0px) calc(1px)",
    ] {
        assert!(!looks_like_length(value), "{value} should not");
    }
}

/// Completeness: every length-shaped value a current theme can produce is
/// evaluated or named here as invalid. The source-aligned Brutalist radius
/// overrides now contain valid pixel lengths, so no emitted expression is
/// invalid. Synthetic invalid-arithmetic coverage above must remain even when
/// this observed source inventory is empty.
const INVALID_ON_THE_WEB_TOO: [&str; 0] = [];

// Valid CSS, but choosing the smaller value needs the real containing size.
// This source inventory does not certify a native available-space projection.
const NEEDS_LAYOUT_BASIS: [&str; 8] = [
    "min(17rem,calc(100% - 2rem))",
    "min(20rem,calc(100% - 2rem))",
    "min(24rem,calc(100% - 2rem))",
    "min(260px,calc(100% - 2rem))",
    "min(28rem,calc(100% - 2rem))",
    "min(32rem,calc(100% - 2rem))",
    "min(360px,100%)",
    "min(560px,100%)",
];

#[test]
fn evaluates_every_length_a_theme_can_produce() {
    let context = LengthContext::default();
    let layout = LayoutContext {
        viewport_width_px: Some(1280.0),
        query_container_width_px: Some(640.0),
        viewport_height_px: Some(720.0),
    };
    let mut checked = 0usize;
    let mut invalid: BTreeSet<String> = BTreeSet::new();
    let mut needs_basis: BTreeSet<String> = BTreeSet::new();

    for language in themes().names() {
        for scheme in [ColorScheme::Light, ColorScheme::Dark] {
            let theme = themes().get(language, scheme).expect("theme");

            for (token, declarations) in vocabulary().tokens_with_declarations() {
                for (property, raw) in declarations {
                    let Substitution::Resolved(value) = theme.substitute(raw) else {
                        // A token from another design language; covered by the
                        // colour suite's cross-language case.
                        continue;
                    };
                    if !looks_like_length(&value) {
                        continue;
                    }
                    match evaluate_with_layout(&value, context, layout) {
                        Ok(_) => checked += 1,
                        Err(LengthError::InvalidArithmetic(_)) => {
                            invalid.insert(value.clone());
                        }
                        Err(LengthError::NeedsBasis(_)) => {
                            needs_basis.insert(value.clone());
                        }
                        Err(error) => {
                            panic!("{language}/{scheme:?} {token} {property} = {value}: {error:?}")
                        }
                    }
                }
            }
        }
    }

    let expected: BTreeSet<String> = INVALID_ON_THE_WEB_TOO
        .iter()
        .map(|s| s.to_string())
        .collect();
    assert_eq!(
        invalid, expected,
        "the set of expressions that are invalid CSS changed"
    );
    assert!(checked > 200, "only checked {checked} lengths");
    let expected_basis: BTreeSet<String> =
        NEEDS_LAYOUT_BASIS.iter().map(|s| s.to_string()).collect();
    assert_eq!(
        needs_basis, expected_basis,
        "the exact set of values requiring layout context changed"
    );
}
