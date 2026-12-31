use generated_gpui_consumer::returned_values::{
    ReturnedValues, ReturnedValuesProps, ReturnedValuesSignal,
};
use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::{ActionOutcome, ValueCompletion, ValueOutcome, ValueReceipt};
use std::{
    cell::RefCell,
    future::Future,
    pin::Pin,
    rc::Rc,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    task::{Context, Poll, Wake, Waker},
};

fn committed<T>(outcome: ValueOutcome<T>) -> T {
    match outcome {
        ValueOutcome::Committed(value) => value,
        _ => panic!("expected an immediate typed result"),
    }
}
fn queued<T>(outcome: ValueOutcome<T>) -> ValueReceipt<T> {
    match outcome {
        ValueOutcome::Queued(receipt) => receipt,
        _ => panic!("expected a queued typed completion"),
    }
}

#[gpui::test]
fn public_actions_preserve_scalar_text_record_and_early_return_values(cx: &mut TestAppContext) {
    let owner = cx.new(|_| ReturnedValues::new(ReturnedValuesProps::default()));
    assert_eq!(
        committed(owner.update(cx, |owner, cx| owner.actions(cx).increment(1.))),
        1.
    );
    let detailed = committed(owner.update(cx, |owner, cx| owner.actions(cx).snapshot(true)));
    let brief = committed(owner.update(cx, |owner, cx| owner.actions(cx).snapshot(false)));
    assert_eq!((detailed.total, detailed.label.as_str()), (1., "detailed"));
    assert_eq!((brief.total, brief.label.as_str()), (1., "brief"));
    assert_eq!(
        committed(owner.update(cx, |owner, cx| owner.actions(cx).echo("hello".into()))),
        "hello"
    );
    assert_eq!(
        owner.update(cx, |owner, cx| owner.actions(cx).idle()),
        ActionOutcome::Committed
    );
    let log = Rc::new(RefCell::new(Vec::new()));
    let receipt = Rc::new(RefCell::new(None));
    let (out, completion) = (log.clone(), receipt.clone());
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |owner, event, app| {
            let ReturnedValuesSignal::changed(old) = event;
            out.borrow_mut()
                .push((*old, owner.read(app).projection().current()));
            let result = owner.update(app, |owner, cx| owner.actions(cx).increment(10.));
            *completion.borrow_mut() = Some(queued(result));
            let result = owner.update(app, |o, cx| o.actions(cx).adjust(4.));
            assert!(matches!(result, ActionOutcome::Committed));
            assert_eq!(owner.read(app).projection().current(), 7.);
            let result = owner.update(app, |o, cx| o.actions(cx).adjust(-4.));
            assert!(matches!(result, ActionOutcome::Committed));
        })
    });
    let immediate = committed(owner.update(cx, |owner, cx| owner.actions(cx).announce(2.)));
    cx.run_until_parked();
    assert_eq!(
        immediate, 3.,
        "returned snapshot is captured before post-commit reentry"
    );
    assert_eq!(&*log.borrow(), &[(1., 3.)]);
    assert_eq!(
        receipt.borrow().as_ref().unwrap().outcome(),
        Some(ValueCompletion::Committed(13.))
    );
    let failed = owner.update(cx, |owner, cx| owner.actions(cx).abort());
    assert!(matches!(failed, ValueOutcome::Failed(failure) if failure.reason == "aborted"));
    assert_eq!(
        owner.read_with(cx, |owner, _| owner.projection().current()),
        13.
    );
    assert_eq!(
        log.borrow().len(),
        1,
        "failure has neither a value nor committed effects"
    );
}

struct WakeCount(AtomicUsize);
impl Wake for WakeCount {
    fn wake(self: Arc<Self>) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

#[gpui::test]
fn queued_typed_results_resolve_in_order_and_wake_their_futures(cx: &mut TestAppContext) {
    let owner = cx.new(|_| ReturnedValues::new(ReturnedValuesProps::default()));
    let wakes = Arc::new(WakeCount(AtomicUsize::new(0)));
    let waker = Waker::from(wakes.clone());
    let (mut first, failed) = owner.update(cx, |owner, cx| {
        assert_eq!(committed(owner.actions(cx).announce(1.)), 1.);
        let mut first = queued(owner.actions(cx).increment(7.));
        let failed = queued(owner.actions(cx).abort());
        assert!(first.outcome().is_none() && failed.outcome().is_none());
        assert!(Pin::new(&mut first)
            .poll(&mut Context::from_waker(&waker))
            .is_pending());
        (first, failed)
    });
    cx.run_until_parked();
    assert!(wakes.0.load(Ordering::SeqCst) > 0);
    assert_eq!(
        Pin::new(&mut first).poll(&mut Context::from_waker(&waker)),
        Poll::Ready(ValueCompletion::Committed(8.))
    );
    assert!(
        matches!(failed.outcome(), Some(ValueCompletion::Failed(failure)) if failure.reason == "aborted")
    );
    assert_eq!(
        owner.read_with(cx, |owner, _| owner.projection().current()),
        8.
    );
}

#[gpui::test]
fn queued_typed_results_become_disposed_when_their_owner_is_released(cx: &mut TestAppContext) {
    let owner = cx.new(|_| ReturnedValues::new(ReturnedValuesProps::default()));
    let weak = owner.downgrade();
    let receipt = cx.update(move |app| {
        let receipt = owner.update(app, |owner, cx| {
            committed(owner.actions(cx).announce(1.));
            queued(owner.actions(cx).echo("withdrawn".into()))
        });
        drop(owner);
        receipt
    });
    cx.run_until_parked();
    assert!(weak.upgrade().is_none());
    assert_eq!(receipt.outcome(), Some(ValueCompletion::Disposed));
}

#[gpui::test]
fn another_owners_signal_queues_a_typed_public_result(cx: &mut TestAppContext) {
    let source = cx.new(|_| ReturnedValues::new(ReturnedValuesProps::default()));
    let target = cx.new(|_| ReturnedValues::new(ReturnedValuesProps::default()));
    let receipt = Rc::new(RefCell::new(None));
    let out = receipt.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&source, move |_, _: &ReturnedValuesSignal, app| {
            let result = target.update(app, |owner, cx| {
                owner.actions(cx).echo("cross owner".into())
            });
            let pending = queued(result);
            assert!(pending.outcome().is_none());
            *out.borrow_mut() = Some(pending);
        })
    });
    committed(source.update(cx, |owner, cx| owner.actions(cx).announce(1.)));
    cx.run_until_parked();
    assert_eq!(
        receipt.borrow().as_ref().unwrap().outcome(),
        Some(ValueCompletion::Committed("cross owner".into()))
    );
}
