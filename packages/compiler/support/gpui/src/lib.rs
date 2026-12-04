mod disabled;
pub mod context;
pub mod declared_task;
pub mod owned_tasks;
pub use disabled::button_availability;

use gpui::{App, Context, WeakEntity};
use std::collections::VecDeque;

/// A host closure can own native resources whose destructors read another entity
/// through AsyncApp. GPUI runs deferred effects with the App still borrowed.
/// Unlink the resource at the call site, then drop it on the foreground executor.
pub fn release_after_update<T: 'static>(cx: &mut App, value: T) {
    if std::mem::needs_drop::<T>() {
        cx.defer(move |app| {
            app.foreground_executor().spawn(async move { drop(value); }).detach();
        });
    }
}

/// One reached writable location. Reading an untouched String borrows its original storage.
pub struct PendingWrite<'a, T> {
    published: &'a T,
    pending: Option<T>,
}

impl<'a, T> PendingWrite<'a, T> {
    pub fn new(published: &'a T) -> Self {
        Self { published, pending: None }
    }

    pub fn read(&self) -> &T {
        self.pending.as_ref().unwrap_or(self.published)
    }

    pub fn write(&mut self, next: T) {
        self.pending = Some(next);
    }

    pub fn finish(self) -> Option<T> {
        self.pending
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SegmentFailure {
    pub reason: &'static str,
    pub file: &'static str,
    pub start: u64,
    pub end: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActionOutcome {
    Committed,
    Queued,
    Disposed,
    Failed(SegmentFailure),
}

/// Dispatch from an external native owner through a weak handle. A callback
/// already borrowing this entity dispatches through its `actions(cx)` directly.
pub fn with_owner<T: 'static>(
    owner: &WeakEntity<T>,
    cx: &mut App,
    action: impl FnOnce(&mut T, &mut Context<T>) -> ActionOutcome,
) -> ActionOutcome {
    match owner.upgrade() {
        Some(owner) => owner.update(cx, action),
        None => ActionOutcome::Disposed,
    }
}

#[derive(Default)]
struct ActionDelivery(usize);
impl gpui::Global for ActionDelivery {}

/// GPUI delivers a batch after the entity update. Mark that interval on the App so
/// a listener calling a separately compiled receiver observes the same boundary.
pub fn publish_action<'a, T: 'static, A: 'a>(
    cx: &mut Context<T>,
    effects: impl FnOnce(&mut Context<T>) -> &'a mut PublicationQueue<A>,
    resume: fn(&mut T, &mut Context<T>),
) {
    cx.defer(|app| app.default_global::<ActionDelivery>().0 += 1);
    let queue = effects(cx);
    queue.mark(cx, resume, |app| app.global_mut::<ActionDelivery>().0 -= 1);
}

/// A receiver with its own pending batch admits the call through its local queue.
/// Other receivers defer only during delivery, using GPUI's existing effect queue.
pub fn dispatch_action<T: 'static, A: 'static>(
    defer: bool, owner: &mut T, cx: &mut Context<T>, args: A,
    run: fn(&mut T, &mut Context<T>, A) -> ActionOutcome,
    report: fn(SegmentFailure, &mut Context<T>),
) -> ActionOutcome {
    if !defer || !cx.try_global::<ActionDelivery>().is_some_and(|depth| depth.0 > 0) {
        return run(owner, cx, args);
    }
    let owner = cx.weak_entity();
    cx.defer(move |app| {
        if let Some(owner) = owner.upgrade() {
            owner.update(app, |owner, cx| {
                if let ActionOutcome::Failed(failure) = run(owner, cx, args) { report(failure, cx); }
            });
        }
    });
    ActionOutcome::Queued
}

/// A native notification and all signals from one commit finish before the next queued action.
#[derive(Debug)]
pub struct PublicationQueue<A> {
    publishing: bool,
    waiting: VecDeque<A>,
}

impl<A> Default for PublicationQueue<A> {
    fn default() -> Self {
        Self { publishing: false, waiting: VecDeque::new() }
    }
}

impl<A> PublicationQueue<A> {
    pub fn is_publishing(&self) -> bool { self.publishing }

    pub fn retire(&mut self) { self.waiting.clear(); }

    /// A queued scope can be the final owner of a native host callback.
    pub fn retire_after_update(&mut self, cx: &mut App) where A: 'static {
        if !self.waiting.is_empty() {
            release_after_update(cx, std::mem::take(&mut self.waiting));
        }
    }

    pub fn admit(&mut self, action: A) -> Option<A> {
        if self.publishing {
            self.waiting.push_back(action);
            None
        } else {
            Some(action)
        }
    }

    /// Enqueue the end marker after the actual GPUI notify/emit effects. A weak
    /// entity ties both the marker and queued work to the original lifetime.
    pub fn after_effects<T: 'static>(
        &mut self,
        cx: &mut Context<T>,
        resume: fn(&mut T, &mut Context<T>),
    ) {
        self.mark(cx, resume, |_| {});
    }

    fn mark<T: 'static>(&mut self, cx: &mut Context<T>, resume: fn(&mut T, &mut Context<T>), end: fn(&mut App)) {
        self.publishing = true;
        let owner = cx.weak_entity();
        cx.defer(move |app| {
            end(app);
            if let Some(owner) = owner.upgrade() {
                owner.update(app, resume);
            }
        });
    }

    pub fn resume(&mut self) {
        self.publishing = false;
    }

    /// A queued action that publishes a new batch installs its own end marker.
    pub fn next_ready(&mut self) -> Option<A> {
        if self.publishing { None } else { self.waiting.pop_front() }
    }
}
