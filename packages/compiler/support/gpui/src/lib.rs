//! GPUI runtime glue for Proto UI compiled components.
mod action_values;
pub mod anatomy;
pub mod control_label;
mod focus;
pub mod input_boundary;
mod key;
mod number_format;
pub mod owned_tasks;
mod preferences;
pub mod svg;
pub mod view_epoch;
pub mod view_geometry;
pub use action_values::{queue_value, ValueCompletion, ValueOutcome, ValueReceipt, ValueReply};
pub use focus::FocusEvents;
pub use key::portable_key;
pub use number_format::format_number;
pub use preferences::{reduced_motion, ColorScheme};
pub use svg::SvgBuilder;

use gpui::{accesskit as ak, *};
use std::{collections::VecDeque, mem, panic::Location, rc::Rc};

pub fn release_after_update<T: 'static>(cx: &mut App, v: T) {
    if mem::needs_drop::<T>() {
        cx.defer(move |a| {
            a.foreground_executor()
                .spawn(async move {
                    drop(v);
                })
                .detach()
        });
    }
}
pub fn replace_opt<T: 'static>(cx: &mut App, s: &mut Option<T>, n: Option<T>) {
    if let Some(p) = mem::replace(s, n) {
        release_after_update(cx, p);
    }
}
pub fn diff_f64(a: f64, b: f64) -> bool {
    a.to_bits() != b.to_bits() && !(a.is_nan() && b.is_nan())
}

pub struct PendingWrite<'a, T>(&'a T, Option<T>);
impl<'a, T> PendingWrite<'a, T> {
    pub fn new(v: &'a T) -> Self {
        Self(v, None)
    }
    pub fn read(&self) -> &T {
        self.1.as_ref().unwrap_or(self.0)
    }
    pub fn write(&mut self, v: T) {
        self.1 = Some(v);
    }
    pub fn finish(self) -> Option<T> {
        self.1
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
use ActionOutcome::*;

pub fn with_owner<T: 'static>(
    o: &WeakEntity<T>,
    cx: &mut App,
    f: impl FnOnce(&mut T, &mut Context<T>) -> ActionOutcome,
) -> ActionOutcome {
    o.upgrade().map_or(Disposed, |e| e.update(cx, f))
}

#[derive(Default)]
struct Delivery(usize);
impl Global for Delivery {}
pub fn begin_delivery(cx: &mut App) {
    cx.defer(|a| a.default_global::<Delivery>().0 += 1);
}
pub fn is_delivering(cx: &App) -> bool {
    cx.try_global::<Delivery>().is_some_and(|d| d.0 > 0)
}

pub fn dispatch_action<T: 'static>(
    defer: bool,
    o: &mut T,
    cx: &mut Context<T>,
    run: impl FnOnce(&mut T, &mut Context<T>) -> ActionOutcome + 'static,
    report: fn(SegmentFailure, &mut Context<T>),
) -> ActionOutcome {
    if !defer || !is_delivering(cx) {
        return run(o, cx);
    }
    let w = cx.weak_entity();
    cx.defer(move |a| {
        if let Some(e) = w.upgrade() {
            e.update(a, |o, c| {
                if let Failed(f) = run(o, c) {
                    report(f, c);
                }
            });
        }
    });
    Queued
}

pub struct PublicationQueue<A> {
    pub publishing: bool,
    pub q: VecDeque<A>,
}
impl<A: 'static> PublicationQueue<A> {
    pub const fn new() -> Self {
        Self {
            publishing: false,
            q: VecDeque::new(),
        }
    }
    pub fn retire(&mut self, a: &mut App) {
        if !self.q.is_empty() {
            release_after_update(a, mem::take(&mut self.q));
        }
    }
    pub fn mark<T: 'static>(
        &mut self,
        cx: &mut Context<T>,
        g: bool,
        r: fn(&mut T, &mut Context<T>),
    ) {
        self.publishing = true;
        let w = cx.weak_entity();
        cx.defer(move |a| {
            if g {
                a.global_mut::<Delivery>().0 -= 1;
            }
            if let Some(e) = w.upgrade() {
                e.update(a, r);
            }
        });
    }
}

pub mod context {
    use super::*;
    use std::{cell::*, marker::PhantomData};

    /// The providers and anatomy parts that a scope shares with other modules, by their type.
    #[derive(Clone, PartialEq)]
    pub struct Shared(Rc<[AnyEntity]>);

    impl Default for Shared {
        fn default() -> Self {
            Self(Rc::new([]))
        }
    }

    impl Shared {
        pub fn get<T: 'static>(&self) -> Option<Entity<T>> {
            self.0.iter().find_map(|item| item.clone().downcast().ok())
        }

        /// The same scope with `near` in place of what an outer view supplied.
        pub fn with<T: 'static>(&self, near: &Entity<T>) -> Self {
            let near = AnyEntity::from(near.clone());
            let outer = self
                .0
                .iter()
                .filter(|item| item.entity_type() != near.entity_type());
            Self(outer.cloned().chain([near.clone()]).collect())
        }

        pub fn with_some<T: 'static>(self, near: &Option<Entity<T>>) -> Self {
            near.as_ref()
                .map_or_else(|| self.clone(), |near| self.with(near))
        }
    }

    pub trait NominalKey: Copy + 'static {
        type Value: 'static;
        fn changed(prev: &Self::Value, next: &Self::Value) -> bool;
    }
    type Val<K> = Rc<RefCell<<K as NominalKey>::Value>>;
    type Prov<K> = Entity<Provider<K>>;
    pub struct Provider<K: NominalKey>(Val<K>, PhantomData<K>);
    impl<K: NominalKey> Provider<K> {
        pub fn new(v: K::Value) -> Self {
            Self(Rc::new(RefCell::new(v)), PhantomData)
        }
        pub fn publish(&mut self, n: K::Value, cx: &mut Context<Self>) {
            if {
                let mut p = self.0.borrow_mut();
                let d = K::changed(&p, &n);
                *p = n;
                d
            } {
                cx.notify();
            }
        }
    }
    pub struct BoundContext<K: NominalKey>(Val<K>, Option<(Prov<K>, Subscription)>);
    impl<K: NominalKey> BoundContext<K> {
        pub fn bind<T: 'static>(
            p: &Prov<K>,
            cx: &mut Context<T>,
            f: impl FnMut(&mut T, Prov<K>, &mut Context<T>) + 'static,
        ) -> Self {
            Self(p.read(cx).0.clone(), Some((p.clone(), cx.observe(p, f))))
        }
        pub fn provider(&self) -> Option<&Prov<K>> {
            self.1.as_ref().map(|(p, _)| p)
        }
        pub fn read(&self) -> Ref<'_, K::Value> {
            self.0.borrow()
        }
        pub fn retire(&mut self) {
            self.1.take();
        }
    }
}

/// Marks a control unavailable. It also forgets the press that it holds.
pub fn button_availability<E: Element>(el: E, disabled: bool) -> impl Element {
    accessible_disabled(input_boundary::disabled_press(el, disabled), disabled)
}
/// Marks the element's accessibility node disabled; GPUI has no builder for this AccessKit flag.
pub fn accessible_disabled<E: Element>(el: E, disabled: bool) -> impl Element {
    Wrap(el, disabled, ak::Node::set_disabled)
}
/// Marks the element's accessibility node busy; GPUI has no builder for this AccessKit flag.
pub fn accessible_busy<E: Element>(el: E, busy: bool) -> impl Element {
    Wrap(el, busy, ak::Node::set_busy)
}
/// Shows a caller's bare text as a text element. Only those are accessible, and they name the
/// button or link around the slot.
pub fn slot_text(mut content: AnyElement) -> AnyElement {
    let text = match content.downcast_mut::<&'static str>() {
        Some(text) => Some(SharedString::new_static(text)),
        None => content.downcast_mut::<SharedString>().cloned(),
    };
    match text {
        Some(text) => Text::new("slot-text".into(), text).into_any_element(),
        None => content,
    }
}
struct Wrap<E>(E, bool, fn(&mut ak::Node));
#[cfg(not(feature = "gpui-blanket-into-element"))]
impl<E: Element> IntoElement for Wrap<E> {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}
type G<'a> = Option<&'a GlobalElementId>;
type I<'a> = Option<&'a InspectorElementId>;
type B = Bounds<Pixels>;
impl<L: 'static, P: 'static, E: Element<RequestLayoutState = L, PrepaintState = P>> Element
    for Wrap<E>
{
    type RequestLayoutState = L;
    type PrepaintState = P;
    fn id(&self) -> Option<ElementId> {
        self.0.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.0.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.0.a11y_role()
    }
    fn write_a11y_info(&self, n: &mut ak::Node) {
        self.0.write_a11y_info(n);
        if self.1 {
            self.2(n);
        }
    }
    fn request_layout(&mut self, g: G, i: I, w: &mut Window, c: &mut App) -> (LayoutId, L) {
        self.0.request_layout(g, i, w, c)
    }
    fn prepaint(&mut self, g: G, i: I, b: B, l: &mut L, w: &mut Window, c: &mut App) -> P {
        self.0.prepaint(g, i, b, l, w, c)
    }
    fn paint(&mut self, g: G, i: I, b: B, l: &mut L, p: &mut P, w: &mut Window, c: &mut App) {
        self.0.paint(g, i, b, l, p, w, c);
    }
}
