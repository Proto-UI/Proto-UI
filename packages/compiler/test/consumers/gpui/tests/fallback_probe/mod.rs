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
        })
    });
    cx.run_until_parked();
    owner.read_with(cx, |view, _| {
        let p = view.projection();
        assert_eq!(p.size(), "base");
        assert_eq!(p.count(), 10.0);
        assert_eq!(p.range().as_slice(), &[0.0, 1.0]);
        assert_eq!(p.changes(), 0.0);
        assert_eq!(p.tone_text(), "none");
        assert_eq!(p.marks(), &None);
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
        assert_eq!(p.tone_text(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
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
        assert_eq!(p.tone_text(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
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
        assert_eq!(p.tone_text(), "loud");
        assert_eq!(p.marks(), &Some(vec![1.0, 2.0]));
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
        assert_eq!(p.tone_text(), "none");
        assert_eq!(p.marks(), &None);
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
        assert_eq!(p.tone_text(), "none");
        assert_eq!(p.marks(), &None);
    });
}
