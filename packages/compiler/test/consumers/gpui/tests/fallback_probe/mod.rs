use generated_gpui_consumer::fallback_probe::{FallbackProbe, FallbackProbeProps};
use gpui::{AppContext, TestAppContext};

#[gpui::test]
fn fallback_props_distinguish_missing_from_provided_empty_and_invalid(cx: &mut TestAppContext) {
    let owner = cx.new(|_| {
        FallbackProbe::new(FallbackProbeProps {
            size: Some(Some("bogus".into())),
            count: Some(Some(f64::NAN)),
            range: Some(Some(vec![5.0, 1.0])),
            tone: Some(Some("bogus".into())),
            marks: Some(Some(vec![2.0, 1.0])),
            amount: Some(Some(f64::NAN)),
            bound: Some(Some(f64::INFINITY)),
        })
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "base");
        assert_eq!(p.count(), 10.0);
        assert_eq!(p.range().as_slice(), &[0.0, 1.0]);
        assert_eq!(p.changes(), 0.0);
        assert_eq!(p.tone(), "none");
        assert_eq!(p.marks(), &None);
        assert_eq!(p.amounts(), "omitted|0");
    });

    // Valid update accepts all fallback props and notifies the observer once.
    owner.update(cx, |view, cx| {
        view.set_props(
            FallbackProbeProps {
                size: Some(Some("lg".into())),
                count: Some(Some(42.0)),
                range: Some(Some(vec![1.0, 2.0])),
                tone: Some(Some("loud".into())),
                marks: Some(Some(vec![1.0, 2.0])),
                amount: Some(Some(5.0)),
                bound: Some(Some(2.0)),
            },
            cx,
        );
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "lg");
        assert_eq!(p.count(), 42.0);
        assert_eq!(p.range().as_slice(), &[1.0, 2.0]);
        assert_eq!(p.changes(), 1.0);
        assert_eq!(p.tone(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
        assert_eq!(p.amounts(), "5|2");
    });

    // Provided-empty (Some(None)) retains prevValid and does not re-trigger the observer.
    owner.update(cx, |view, cx| {
        view.set_props(
            FallbackProbeProps {
                size: Some(None),
                count: Some(None),
                range: Some(None),
                tone: Some(None),
                marks: Some(None),
                amount: Some(None),
                bound: Some(None),
            },
            cx,
        );
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "lg");
        assert_eq!(p.count(), 42.0);
        assert_eq!(p.range().as_slice(), &[1.0, 2.0]);
        assert_eq!(p.changes(), 1.0);
        assert_eq!(p.tone(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
        assert_eq!(p.amounts(), "null|null");
    });

    // Invalid provided values retain prevValid and keep the observer quiet.
    owner.update(cx, |view, cx| {
        view.set_props(
            FallbackProbeProps {
                size: Some(Some("invalid".into())),
                count: Some(Some(f64::NAN)),
                range: Some(Some(vec![9.0, 1.0])),
                tone: Some(Some("bogus".into())),
                marks: Some(Some(vec![2.0, 1.0])),
                amount: Some(Some(f64::NAN)),
                bound: Some(Some(f64::NAN)),
            },
            cx,
        );
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "lg");
        assert_eq!(p.count(), 42.0);
        assert_eq!(p.range().as_slice(), &[1.0, 2.0]);
        assert_eq!(p.changes(), 1.0);
        assert_eq!(p.tone(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
        assert_eq!(p.amounts(), "null|null");
    });

    // Missing / omitted snapshot (None via Default) resets to declared defaults,
    // clears prevValid, and notifies the observer.
    owner.update(cx, |view, cx| {
        view.set_props(FallbackProbeProps::default(), cx);
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "base");
        assert_eq!(p.count(), 10.0);
        assert_eq!(p.range().as_slice(), &[0.0, 1.0]);
        assert_eq!(p.changes(), 2.0);
        assert_eq!(p.tone(), "none");
        assert_eq!(p.marks(), &None);
        assert_eq!(p.amounts(), "omitted|0");
    });

    // Provided-empty after omission stays on declared defaults (prevValid was cleared).
    owner.update(cx, |view, cx| {
        view.set_props(
            FallbackProbeProps {
                size: Some(None),
                count: Some(None),
                range: Some(None),
                tone: Some(None),
                marks: Some(None),
                amount: Some(Some(0.0)),
                bound: Some(Some(7.0)),
            },
            cx,
        );
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "base");
        assert_eq!(p.count(), 10.0);
        assert_eq!(p.range().as_slice(), &[0.0, 1.0]);
        assert_eq!(p.changes(), 2.0);
        assert_eq!(p.tone(), "none");
        assert_eq!(p.marks(), &None);
        assert_eq!(p.amounts(), "0|7");
    });
}
