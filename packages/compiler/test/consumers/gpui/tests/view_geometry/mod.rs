use generated_gpui_consumer::{
    geometry_exact::{Exact, ExactData0, ExactProps, ExactSignal},
    geometry_later::{Later, LaterData0, LaterProps, LaterSignal},
};
use gpui::{div, prelude::*, px, AnyView, StyleRefinement, TestAppContext, Window};
use proto_ui_gpui_support::ActionOutcome;
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

struct Surface {
    views: Vec<AnyView>,
    hidden: bool,
    noise: usize,
}

impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let _ = self.noise;
        let root = div().size_full().flex().flex_col().items_start();
        let root = if self.hidden { root.hidden() } else { root };
        root.children(self.views.clone())
    }
}

fn exact_facts(sample: &ExactData0) -> (f64, f64, f64, &str, bool, f64, f64) {
    (
        sample.generation,
        sample.requested,
        sample.revision,
        sample.status.as_str(),
        sample.measurable,
        sample.width,
        sample.height,
    )
}

fn later_facts(sample: &LaterData0) -> (f64, f64, f64, &str, bool, f64, f64) {
    (
        sample.generation,
        sample.requested,
        sample.revision,
        sample.status.as_str(),
        sample.measurable,
        sample.width,
        sample.height,
    )
}

#[gpui::test]
fn exact_revision_returns_real_laid_out_gpui_bounds_after_frame_commit(cx: &mut TestAppContext) {
    let box_size = Rc::new(Cell::new((160.0_f32, 60.0_f32)));
    let appearance_size = box_size.clone();
    let exact = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(move |_, style: &mut StyleRefinement| {
            let (width, height) = appearance_size.get();
            style.size.width = Some(px(width).into());
            style.size.height = Some(px(height).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&exact, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    // Before mounting into a window, no fake view commit may be fabricated.
    cx.run_until_parked();
    assert!(samples.borrow().is_empty());

    let window = cx.add_window(|_, _| Surface {
        views: vec![exact.clone().into()],
        hidden: false,
        noise: 0,
    });
    cx.run_until_parked();

    {
        let recorded = samples.borrow();
        assert_eq!(recorded.len(), 1);
        assert_eq!(
            exact_facts(&recorded[0]),
            (1.0, 0.0, 0.0, "acknowledged", true, 160.0, 60.0)
        );
    }

    // Resize host layout box and advance revision -> measures updated real GPUI bounds.
    box_size.set((220.0, 84.0));
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
    });
    cx.run_until_parked();
    {
        let recorded = samples.borrow();
        assert_eq!(recorded.len(), 2);
        assert_eq!(
            exact_facts(&recorded[1]),
            (1.0, 1.0, 1.0, "acknowledged", true, 220.0, 84.0)
        );
    }

    // Zero-sized visible laid-out view remains measurable with 0x0 bounds (matching Web).
    box_size.set((0.0, 0.0));
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
    });
    cx.run_until_parked();
    {
        let recorded = samples.borrow();
        assert_eq!(recorded.len(), 3);
        assert_eq!(
            exact_facts(&recorded[2]),
            (1.0, 2.0, 2.0, "acknowledged", true, 0.0, 0.0)
        );
    }

    // Hiding the ancestor skips prepaint/paint and commits with measurable = false.
    cx.update(|app| {
        window
            .update(app, |surface, _, cx| {
                surface.hidden = true;
                cx.notify();
            })
            .unwrap();
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
    });
    cx.run_until_parked();
    {
        let recorded = samples.borrow();
        assert_eq!(recorded.len(), 4);
        assert_eq!(
            exact_facts(&recorded[3]),
            (1.0, 3.0, 3.0, "acknowledged", false, 0.0, 0.0)
        );
    }
}

#[gpui::test]
fn exact_v1_is_superseded_while_at_least_resolves_with_v2_on_coalesced_commit(
    cx: &mut TestAppContext,
) {
    let exact = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let later = cx.new(|_| {
        Later::new(LaterProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });

    let exact_samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let later_samples = Rc::new(RefCell::new(Vec::<LaterData0>::new()));
    let exact_log = exact_samples.clone();
    let later_log = later_samples.clone();
    let _exact_sub = cx.update(|app| {
        app.subscribe(&exact, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            exact_log.borrow_mut().push(sample.clone());
        })
    });
    let _later_sub = cx.update(|app| {
        app.subscribe(&later, move |_, event: &LaterSignal, _| {
            let LaterSignal::sampled(sample) = event;
            later_log.borrow_mut().push(sample.clone());
        })
    });

    let _window = cx.add_window(|_, _| Surface {
        views: vec![exact.clone().into(), later.clone().into()],
        hidden: false,
        noise: 0,
    });
    cx.run_until_parked();
    assert_eq!(exact_samples.borrow().len(), 1);
    assert_eq!(later_samples.borrow().len(), 1);

    // Advance twice (0 -> 1 -> 2) before any frame draw so GPUI coalesces directly to v2.
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Queued);
        });
        later.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Queued);
        });
        // State commit alone must not fabricate view commit samples before the frame draws.
        assert_eq!(exact_samples.borrow().len(), 1);
        assert_eq!(later_samples.borrow().len(), 1);
    });

    cx.run_until_parked();

    let exact_recorded = exact_samples.borrow();
    assert_eq!(exact_recorded.len(), 3);
    assert_eq!(
        exact_facts(&exact_recorded[1]),
        (1.0, 1.0, 2.0, "superseded", false, 0.0, 0.0)
    );
    assert_eq!(
        exact_facts(&exact_recorded[2]),
        (1.0, 2.0, 2.0, "acknowledged", true, 160.0, 60.0)
    );

    let later_recorded = later_samples.borrow();
    assert_eq!(later_recorded.len(), 3);
    assert_eq!(
        later_facts(&later_recorded[1]),
        (1.0, 1.0, 2.0, "acknowledged", true, 160.0, 60.0)
    );
    assert_eq!(
        later_facts(&later_recorded[2]),
        (1.0, 2.0, 2.0, "acknowledged", true, 160.0, 60.0)
    );
}

#[gpui::test]
fn no_duplicate_commit_on_unrelated_parent_rerender_or_window_refresh(cx: &mut TestAppContext) {
    let exact = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let later = cx.new(|_| {
        Later::new(LaterProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });

    let exact_samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let later_samples = Rc::new(RefCell::new(Vec::<LaterData0>::new()));
    let exact_log = exact_samples.clone();
    let later_log = later_samples.clone();
    let _exact_sub = cx.update(|app| {
        app.subscribe(&exact, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            exact_log.borrow_mut().push(sample.clone());
        })
    });
    let _later_sub = cx.update(|app| {
        app.subscribe(&later, move |_, event: &LaterSignal, _| {
            let LaterSignal::sampled(sample) = event;
            later_log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| Surface {
        views: vec![exact.clone().into(), later.clone().into()],
        hidden: false,
        noise: 0,
    });
    cx.run_until_parked();
    assert_eq!(exact_samples.borrow().len(), 1);
    assert_eq!(later_samples.borrow().len(), 1);

    for step in 1..=3 {
        window
            .update(cx, |surface, window, cx| {
                surface.noise = step;
                cx.notify();
                window.refresh();
            })
            .unwrap();
        cx.run_until_parked();
    }
    assert_eq!(
        exact_samples.borrow().len(),
        1,
        "unrelated re-renders on committed revision 0 must not emit duplicates"
    );
    assert_eq!(
        later_samples.borrow().len(),
        1,
        "unrelated re-renders on committed revision 0 must not emit duplicates"
    );

    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
        later.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
    });
    cx.run_until_parked();
    assert_eq!(exact_samples.borrow().len(), 2);
    assert_eq!(later_samples.borrow().len(), 2);

    window
        .update(cx, |surface, window, cx| {
            surface.noise = 99;
            cx.notify();
            window.refresh();
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(exact_samples.borrow().len(), 2);
    assert_eq!(later_samples.borrow().len(), 2);
}

#[gpui::test]
fn disposed_and_unmounted_owner_cancels_pending_geometry_requests_cleanly(
    cx: &mut TestAppContext,
) {
    // Part A: never mounted owner with pending requests drops with zero callbacks.
    let unmounted = cx.new(|_| Exact::new(ExactProps::default()));
    let unmounted_samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let log = unmounted_samples.clone();
    let _unmounted_sub = cx.update(|app| {
        app.subscribe(&unmounted, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    cx.update(|app| {
        unmounted.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
    });
    drop(unmounted);
    cx.run_until_parked();
    assert!(unmounted_samples.borrow().is_empty());

    // Part B: mounted owner queues advance(), is unmounted & dropped before next frame.
    let owner = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&owner, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface {
        views: vec![owner.clone().into()],
        hidden: false,
        noise: 0,
    });
    cx.run_until_parked();
    assert_eq!(samples.borrow().len(), 1);

    let weak = owner.downgrade();
    cx.update(|app| {
        owner.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
        window
            .update(app, |surface, _, cx| {
                surface.views.clear();
                cx.notify();
            })
            .unwrap();
        drop(owner);
    });
    cx.run_until_parked();
    assert!(weak.upgrade().is_none(), "disposed owner must be released");
    assert_eq!(
        samples.borrow().len(),
        1,
        "pending geometry request on disposed owner must be cancelled without firing callbacks"
    );

    // Part C: replacement instance mounts cleanly without stale bleed from the retired owner.
    let replacement = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let replacement_samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let rep_log = replacement_samples.clone();
    let _rep_sub = cx.update(|app| {
        app.subscribe(&replacement, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            rep_log.borrow_mut().push(sample.clone());
        })
    });
    window
        .update(cx, |surface, _, cx| {
            surface.views = vec![replacement.clone().into()];
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();

    assert_eq!(samples.borrow().len(), 1);
    let rep_recorded = replacement_samples.borrow();
    assert_eq!(rep_recorded.len(), 1);
    assert_eq!(
        exact_facts(&rep_recorded[0]),
        (1.0, 0.0, 0.0, "acknowledged", true, 160.0, 60.0)
    );
}

#[gpui::test]
fn detached_geometry_lease_clears_pending_requests_before_remount(cx: &mut TestAppContext) {
    let exact = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&exact, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| Surface {
        views: vec![exact.clone().into()],
        hidden: false,
        noise: 0,
    });
    cx.run_until_parked();
    assert_eq!(samples.borrow().len(), 1);
    assert_eq!(
        exact_facts(&samples.borrow()[0]),
        (1.0, 0.0, 0.0, "acknowledged", true, 160.0, 60.0)
    );

    // Queue revisions (0 -> 1 -> 2) and detach from the surface before any frame draws.
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Queued);
        });
        window
            .update(app, |surface, _, cx| {
                surface.views.clear();
                cx.notify();
            })
            .unwrap();
    });
    cx.run_until_parked();
    assert_eq!(
        samples.borrow().len(),
        1,
        "detaching before draw must clear pending requests without firing callbacks"
    );

    // Remounting the retained owner starts generation 2 cleanly at revision 2 without
    // replaying the stale v1 request from the detached attachment.
    window
        .update(cx, |surface, _, cx| {
            surface.views = vec![exact.clone().into()];
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();

    let recorded = samples.borrow();
    assert_eq!(recorded.len(), 2);
    assert_eq!(
        exact_facts(&recorded[1]),
        (2.0, 2.0, 2.0, "acknowledged", true, 160.0, 60.0)
    );
}

#[gpui::test]
fn rapid_detach_and_remount_before_executor_flush_clears_pending_and_advances_generation(
    cx: &mut TestAppContext,
) {
    struct SlottedSurface {
        views: Vec<AnyView>,
        slot: &'static str,
    }

    impl Render for SlottedSurface {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().flex().flex_col().items_start().child(
                div()
                    .id(self.slot)
                    .flex()
                    .flex_col()
                    .items_start()
                    .children(self.views.clone()),
            )
        }
    }

    let exact = cx.new(|_| {
        Exact::new(ExactProps::default()).with_style_projection(|_, style: &mut StyleRefinement| {
            style.size.width = Some(px(160.0).into());
            style.size.height = Some(px(60.0).into());
        })
    });
    let samples = Rc::new(RefCell::new(Vec::<ExactData0>::new()));
    let log = samples.clone();
    let _sub = cx.update(|app| {
        app.subscribe(&exact, move |_, event: &ExactSignal, _| {
            let ExactSignal::sampled(sample) = event;
            log.borrow_mut().push(sample.clone());
        })
    });

    let window = cx.add_window(|_, _| SlottedSurface {
        views: vec![exact.clone().into()],
        slot: "left",
    });
    cx.run_until_parked();
    assert_eq!(samples.borrow().len(), 1);
    assert_eq!(
        exact_facts(&samples.borrow()[0]),
        (1.0, 0.0, 0.0, "acknowledged", true, 160.0, 60.0)
    );

    // Same-frame physical move across slots preserves generation 1 without detaching.
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
        });
        window
            .update(app, |surface, _, cx| {
                surface.slot = "right";
                cx.notify();
            })
            .unwrap();
    });
    cx.run_until_parked();
    assert_eq!(samples.borrow().len(), 2);
    assert_eq!(
        exact_facts(&samples.borrow()[1]),
        (1.0, 1.0, 1.0, "acknowledged", true, 160.0, 60.0)
    );

    // Queue revisions (1 -> 2 -> 3) and detach, then immediately remount in the next
    // update WITHOUT flushing foreground executor tasks in between.
    cx.update(|app| {
        exact.update(app, |view, cx| {
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Committed);
            assert_eq!(view.actions(cx).advance(), ActionOutcome::Queued);
        });
        window
            .update(app, |surface, _, cx| {
                surface.views.clear();
                cx.notify();
            })
            .unwrap();
    });
    assert_eq!(
        samples.borrow().len(),
        2,
        "detaching before draw must not emit stale samples"
    );

    window
        .update(cx, |surface, _, cx| {
            surface.views = vec![exact.clone().into()];
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();

    let recorded = samples.borrow();
    assert_eq!(recorded.len(), 3);
    assert_eq!(
        exact_facts(&recorded[2]),
        (2.0, 3.0, 3.0, "acknowledged", true, 160.0, 60.0)
    );
}
