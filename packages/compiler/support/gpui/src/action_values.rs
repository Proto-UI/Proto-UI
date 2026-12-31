//! Typed completion for public actions whose result is a language value.
//! Unit actions keep the allocation-free `ActionOutcome` surface.
use crate::SegmentFailure;
use gpui::{App, Context};
use std::{
    cell::RefCell,
    future::Future,
    pin::Pin,
    rc::Rc,
    task::{Context as TaskContext, Poll, Waker},
};

#[derive(Clone, Debug, PartialEq)]
pub enum ValueCompletion<T> {
    Committed(T),
    Disposed,
    Failed(SegmentFailure),
}

pub enum ValueOutcome<T> {
    Committed(T),
    Queued(ValueReceipt<T>),
    Disposed,
    Failed(SegmentFailure),
}
impl<T> From<ValueCompletion<T>> for ValueOutcome<T> {
    fn from(value: ValueCompletion<T>) -> Self {
        match value {
            ValueCompletion::Committed(value) => Self::Committed(value),
            ValueCompletion::Disposed => Self::Disposed,
            ValueCompletion::Failed(failure) => Self::Failed(failure),
        }
    }
}

struct State<T> {
    outcome: Option<ValueCompletion<T>>,
    waiters: Vec<Waker>,
}
pub struct ValueReceipt<T>(Rc<RefCell<State<T>>>);
pub struct ValueReply<T>(Rc<RefCell<State<T>>>);

impl<T> Clone for ValueReceipt<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}
impl<T: Clone> ValueReceipt<T> {
    pub fn outcome(&self) -> Option<ValueCompletion<T>> {
        self.0.borrow().outcome.clone()
    }
}
impl<T: Clone> Future for ValueReceipt<T> {
    type Output = ValueCompletion<T>;
    fn poll(self: Pin<&mut Self>, cx: &mut TaskContext<'_>) -> Poll<Self::Output> {
        let mut state = self.0.borrow_mut();
        if let Some(value) = &state.outcome {
            return Poll::Ready(value.clone());
        }
        if !state
            .waiters
            .iter()
            .any(|waiter| waiter.will_wake(cx.waker()))
        {
            state.waiters.push(cx.waker().clone());
        }
        Poll::Pending
    }
}
impl<T> ValueReply<T> {
    pub fn complete(self, outcome: ValueCompletion<T>) {
        let waiters = {
            let mut state = self.0.borrow_mut();
            if state.outcome.is_some() {
                return;
            }
            state.outcome = Some(outcome);
            std::mem::take(&mut state.waiters)
        };
        for waiter in waiters {
            waiter.wake();
        }
    }
}
impl<T> Drop for ValueReply<T> {
    fn drop(&mut self) {
        let waiters = {
            let mut state = self.0.borrow_mut();
            if state.outcome.is_some() {
                return;
            }
            state.outcome = Some(ValueCompletion::Disposed);
            std::mem::take(&mut state.waiters)
        };
        for waiter in waiters {
            waiter.wake();
        }
    }
}

/// A reply that is still to be made, and where its value will be found.
pub fn value_reply<T>() -> (ValueReply<T>, ValueReceipt<T>) {
    let state = Rc::new(RefCell::new(State {
        outcome: None,
        waiters: Vec::new(),
    }));
    (ValueReply(state.clone()), ValueReceipt(state))
}

pub fn queue_value<O: 'static, T: 'static>(
    defer: bool,
    owner: &mut O,
    cx: &mut Context<O>,
    submit: impl FnOnce(&mut O, &mut Context<O>, ValueReply<T>) + 'static,
) -> ValueOutcome<T> {
    let (reply, receipt) = value_reply();
    if defer {
        let owner = cx.weak_entity();
        cx.defer(move |app: &mut App| {
            if let Some(owner) = owner.upgrade() {
                owner.update(app, |owner, cx| submit(owner, cx, reply));
            }
        });
    } else {
        submit(owner, cx, reply);
    }
    ValueOutcome::Queued(receipt)
}
