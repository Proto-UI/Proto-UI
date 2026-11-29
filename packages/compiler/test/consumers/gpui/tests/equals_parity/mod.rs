use generated_gpui_consumer::equals_parity::{EqualsParity, EqualsParityProps};

struct Case {
    props: EqualsParityProps,
    // Expected flags computed by the runtime `equals` from @proto.ui/core/authoring.
    records: &'static str,
    presence: &'static str,
    outcome: &'static str,
    branded: &'static str,
}

// The Node harness writes cases.rs from the runtime results for the same inputs.
fn cases() -> Vec<Case> {
    include!(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/equals_parity/cases.rs"))
}

// Differential for C-COMPILER-AUTHORING-0001-DERIVE equals: generated Rust and the
// runtime agree on IEEE numbers inside records, Presence, Result and __brand records.
#[test]
fn generated_equals_matches_runtime_equals_for_composites() {
    let cases = cases();
    assert!(cases.len() >= 6, "the harness wrote too few cases");
    for (index, case) in cases.into_iter().enumerate() {
        let projection = EqualsParity::new(case.props).projection();
        assert_eq!(projection.records(), case.records, "records, case {index}");
        assert_eq!(projection.presence(), case.presence, "presence, case {index}");
        assert_eq!(projection.outcome(), case.outcome, "outcome, case {index}");
        assert_eq!(projection.branded(), case.branded, "branded, case {index}");
    }
}
