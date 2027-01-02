//! GPUI runtime glue for Proto UI compiled components.
pub mod accessible_parts;
mod action_values;
pub mod anatomy;
pub mod context_menu;
pub mod control_label;
mod date_format;
pub mod dismissal;
pub mod edge_panel;
mod focus;
pub mod glass;
pub mod input_boundary;
mod key;
pub mod lens;
mod list_support;
pub mod media;
mod number_format;
mod number_words;
mod plain;
/// Every constant of the model, also those that this executor does not need.
#[allow(dead_code)]
mod optics;
pub mod owned_tasks;
pub mod positioning;
pub mod presence_path;
mod preferences;
mod press;
mod quality;
pub mod roving;
pub mod scroll;
pub mod scroll_chrome;
mod source;
pub mod svg;
pub mod text_control;
mod text_support;
mod transition;
pub mod view_axis;
pub mod view_epoch;
pub mod view_geometry;
pub mod view_motion;
pub mod view_presence;
pub use action_values::{queue_value, value_reply, ValueCompletion, ValueOutcome, ValueReceipt, ValueReply};
pub use date_format::{format_date, set_date_writer, CivilDate, DateOptions};
pub use focus::{focus_self, FocusEntry, FocusEvents};
pub use key::portable_key;
pub use list_support::{
    list_ancestors, list_append, list_at, list_children, list_concat, list_contains, list_copy,
    list_index_of, list_preorder, list_retain, list_sum, list_take, list_unique, list_with,
    list_join, list_without, list_without_all, list_without_at,
};
pub use number_words::{can_format, number_from, number_text, set_number_writer, NumberOptions};
pub use plain::{Plain, PlainRecord};
pub use number_format::format_number;
pub use preferences::{reduced_motion, ColorScheme};
pub use press::{on_press, press_commit_facts, PressCommitFacts};
pub use roving::{
    roving_focus_first, roving_focus_last, roving_focus_next, roving_focus_prev,
    roving_focus_selected, roving_key_down, roving_member, roving_register, roving_root,
    roving_shared_group, roving_tab_stop, RovingConfig, RovingGroup,
};
pub use svg::SvgBuilder;
pub use text_support::{fold_text, keep_text, slice_utf16, trim_text};
pub use transition::{transition, Timing};

use gpui::{accesskit as ak, *};
use std::{borrow::Cow, collections::VecDeque, mem, panic::Location, rc::Rc};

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
pub fn style_tokens(
    tokens: &[&str],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
) {
    if let Some(resolve) = resolve {
        for token in tokens {
            resolve(token, style);
        }
    }
}
pub fn style_rules(
    rules: &[(bool, &[&str])],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
) {
    if let Some(resolve) = resolve {
        for &(on, tokens) in rules {
            if on {
                for token in tokens {
                    resolve(token, style);
                }
            }
        }
    }
}
pub fn style_tokens_timed(
    tokens: &[&str],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
    timing: &mut Timing,
) {
    if let Some(resolve) = resolve {
        for token in tokens {
            timing.read(token);
            resolve(token, style);
        }
    }
}
fn resolve_style_token<'a>(token: &'a str, vars: &'a [(&str, String)]) -> Cow<'a, str> {
    if !token.contains("var(") {
        return Cow::Borrowed(token);
    }
    let mut out = String::with_capacity(token.len());
    let mut rest = token;
    let mut changed = false;
    while let Some(start) = rest.find("var(") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 4..];
        if let Some(end) = after.find(')') {
            let expression = &after[..end];
            let name = expression.split(',').next().unwrap_or("").trim();
            if let Some((_, value)) = vars.iter().find(|(key, _)| *key == name) {
                out.push_str(value);
                rest = &after[end + 1..];
                changed = true;
                continue;
            }
        }
        out.push_str("var(");
        rest = after;
    }
    if !changed {
        return Cow::Borrowed(token);
    }
    out.push_str(rest);
    Cow::Owned(out)
}
pub fn style_token_vars(
    token: &str,
    vars: &[(&str, String)],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
) {
    let resolved = resolve_style_token(token, vars);
    if let Some(resolve) = resolve {
        resolve(&resolved, style);
    }
}
pub fn style_token_vars_timed(
    token: &str,
    vars: &[(&str, String)],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
    timing: &mut Timing,
) {
    let resolved = resolve_style_token(token, vars);
    timing.read(&resolved);
    if let Some(resolve) = resolve {
        resolve(&resolved, style);
    }
}
pub fn style_tokens_vars(
    tokens: &[&str],
    vars: &[(&str, String)],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
) {
    for &token in tokens {
        style_token_vars(token, vars, resolve, style);
    }
}
pub fn style_tokens_vars_timed(
    tokens: &[&str],
    vars: &[(&str, String)],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
    timing: &mut Timing,
) {
    for &token in tokens {
        style_token_vars_timed(token, vars, resolve, style, timing);
    }
}
pub fn style_rules_timed(
    rules: &[(bool, &[&str])],
    resolve: Option<&dyn Fn(&str, &mut StyleRefinement)>,
    style: &mut StyleRefinement,
    timing: &mut Timing,
) {
    if let Some(resolve) = resolve {
        for &(on, tokens) in rules {
            if on {
                for token in tokens {
                    timing.read(token);
                    resolve(token, style);
                }
            }
        }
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

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct MissingContext {
        pub key: &'static str,
        pub file: &'static str,
        pub start: u64,
        pub end: u64,
    }

    impl MissingContext {
        pub const GPUI_STYLE_RESOLVER: &'static str = "gpui:host/style-resolver";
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
    pub type Token = Rc<dyn Fn(&str, &mut StyleRefinement)>;
    pub trait ClearSlots {
        fn clear_slots(&mut self);
    }
    pub trait BindShared {
        fn bind_shared(&mut self, shared: &Shared);
    }
    pub trait ScopeKey<P>: NominalKey {
        fn bind(self, scope: &mut Scope<P>, value: Entity<Provider<Self>>);
    }
    #[derive(Clone)]
    pub struct Scope<P> {
        pub providers: P,
        pub shared: Shared,
        pub resolve_token: Option<Token>,
    }
    impl<P: Default> Default for Scope<P> {
        fn default() -> Self {
            Self {
                providers: P::default(),
                shared: Shared::default(),
                resolve_token: None,
            }
        }
    }
    impl<P: Default> Scope<P> {
        pub fn new(r: impl Fn(&str, &mut StyleRefinement) + 'static) -> Self {
            Self {
                providers: P::default(),
                shared: Shared::default(),
                resolve_token: Some(Rc::new(r)),
            }
        }
    }
    impl<P> Scope<P> {
        pub fn shared(&self) -> &Shared {
            &self.shared
        }
        pub fn same(&self, o: &Self) -> bool
        where
            P: PartialEq,
        {
            self.providers == o.providers
                && self.shared == o.shared
                && match (&self.resolve_token, &o.resolve_token) {
                    (Some(a), Some(b)) => Rc::ptr_eq(a, b),
                    (None, None) => true,
                    _ => false,
                }
        }
        pub fn with_shared(mut self, shared: &Shared) -> Self
        where
            P: BindShared,
        {
            self.providers.bind_shared(shared);
            self.shared = shared.clone();
            self
        }
    }
    impl<P: Clone> Scope<P> {
        pub fn with<K: ScopeKey<P>>(&self, key: K, value: Entity<Provider<K>>) -> Self {
            let mut s = self.clone();
            key.bind(&mut s, value);
            s
        }
    }
    impl<P: ClearSlots> Scope<P> {
        pub fn withdraw(&mut self, cx: &mut App) {
            self.providers.clear_slots();
            self.shared = Shared::default();
            if let Some(r) = self.resolve_token.take() {
                if Rc::strong_count(&r) == 1 {
                    release_after_update(cx, r);
                }
            }
        }
    }
}

// GPUI has no builder for these AccessKit properties, so each wraps the element and adds its own.
/// Marks a control unavailable. It also forgets the press that it holds.
pub fn button_availability<E: Element>(el: E, disabled: bool) -> impl Element {
    accessible_disabled(input_boundary::disabled_press(el, disabled), disabled)
}
/// Author-provided identity belongs to the accessibility tree. Keep GPUI's own element id stable.
pub fn accessible_id<E: Element>(el: E, id: SharedString) -> impl Element {
    Wrap(el, move |node: &mut ak::Node| node.set_author_id(id.as_str()))
}

#[cfg(test)]
mod author_id_tests {
    use super::accessible_id;
    use gpui::{accesskit as ak, div, Element, InteractiveElement, SharedString};

    #[test]
    fn author_id_preserves_the_gpui_element_identity() {
        let control = div().id("stable");
        let identity = Element::id(&control);
        let control = accessible_id(control, SharedString::from("content-42"));
        let mut node = ak::Node::new(ak::Role::Group);
        control.write_a11y_info(&mut node);
        assert_eq!(node.author_id(), Some("content-42"));
        assert_eq!(Element::id(&control), identity);
    }
}

/// Marks the element's accessibility node disabled.
pub fn accessible_disabled<E: Element>(el: E, disabled: bool) -> impl Element {
    flag(el, disabled, ak::Node::set_disabled)
}
/// Marks the element's accessibility node read-only, or clears that fact.
pub fn accessible_read_only<E: Element>(el: E, read_only: bool) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| {
        if read_only {
            n.set_read_only()
        } else {
            n.clear_read_only()
        }
    })
}
/// Marks the element's accessibility node required, or clears that fact.
pub fn accessible_required<E: Element>(el: E, required: bool) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| {
        if required {
            n.set_required()
        } else {
            n.clear_required()
        }
    })
}
/// Marks the value that the element holds invalid.
pub fn accessible_invalid<E: Element>(el: E, invalid: bool) -> impl Element {
    flag(el, invalid, |node| node.set_invalid(ak::Invalid::True))
}
/// Marks a dialog that keeps everything outside it out of reach.
pub fn accessible_modal<E: Element>(el: E, modal: bool) -> impl Element {
    flag(el, modal, ak::Node::set_modal)
}
/// Marks the element's accessibility node busy.
pub fn accessible_busy<E: Element>(el: E, busy: bool) -> impl Element {
    flag(el, busy, ak::Node::set_busy)
}
/// Hides the element and everything below it from assistive technology alone.
pub fn accessible_hidden<E: Element>(el: E, hidden: bool) -> impl Element {
    flag(el, hidden, ak::Node::set_hidden)
}
/// Announces a change anywhere in the element as one whole.
pub fn accessible_atomic<E: Element>(el: E, atomic: bool) -> impl Element {
    flag(el, atomic, ak::Node::set_live_atomic)
}
/// Announces changes below the element with the given politeness.
pub fn accessible_live<E: Element>(el: E, live: ak::Live) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| n.set_live(live))
}
/// Marks the element as opening a popup of the given kind, or clears that fact.
pub fn accessible_has_popup<E: Element>(el: E, popup: Option<ak::HasPopup>) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| match popup {
        Some(popup) => n.set_has_popup(popup),
        None => n.clear_has_popup(),
    })
}
/// Marks the element's accessibility autocomplete mode, or clears that fact.
pub fn accessible_auto_complete<E: Element>(
    el: E,
    auto_complete: Option<ak::AutoComplete>,
) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| match auto_complete {
        Some(auto_complete) => n.set_auto_complete(auto_complete),
        None => n.clear_auto_complete(),
    })
}
/// Marks the element's accessibility node as allowing multiple selection, or clears that fact.
pub fn accessible_multi_selectable<E: Element>(el: E, multi_selectable: bool) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| {
        if multi_selectable {
            n.set_multiselectable()
        } else {
            n.clear_multiselectable()
        }
    })
}
fn flag<E: Element>(el: E, on: bool, set: fn(&mut ak::Node)) -> impl Element {
    Wrap(el, move |n: &mut ak::Node| {
        if on {
            set(n);
        }
    })
}
/// Shows a caller's bare text as a text element. Only those are accessible, and they name the
/// button or link around the slot.
pub fn slot_text(mut content: AnyElement) -> AnyElement {
    match bare_text(&mut content) {
        Some(text) => Text::new("slot-text".into(), text).into_any_element(),
        None => content,
    }
}
fn bare_text(content: &mut AnyElement) -> Option<SharedString> {
    match content.downcast_mut::<&'static str>() {
        Some(text) => Some(SharedString::new_static(text)),
        None => content.downcast_mut::<SharedString>().cloned(),
    }
}
/// Hides the element as HTML `hidden` does: it takes no space, no input and no focus.
pub fn hidden<E: Element>(el: E, hidden: bool) -> impl Element {
    Shown(el.id(), (!hidden).then_some(el))
}
/// The id stays, because a wrapper around the element may need it.
struct Shown<E>(Option<ElementId>, Option<E>);
impl<E: Element> Element for Shown<E> {
    type RequestLayoutState = Option<E::RequestLayoutState>;
    type PrepaintState = Option<E::PrepaintState>;
    fn id(&self) -> Option<ElementId> {
        self.0.clone()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.1.as_ref()?.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.1.as_ref()?.a11y_role()
    }
    fn write_a11y_info(&self, n: &mut ak::Node) {
        if let Some(el) = &self.1 {
            el.write_a11y_info(n);
        }
    }
    fn a11y_synthetic_children(&mut self, p: &mut Self::PrepaintState, b: &mut A11ySubtreeBuilder) {
        if let Some((el, p)) = self.1.as_mut().zip(p.as_mut()) {
            el.a11y_synthetic_children(p, b);
        }
    }
    fn request_layout(
        &mut self,
        g: G,
        i: I,
        w: &mut Window,
        c: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        if let Some(el) = &mut self.1 {
            let (id, state) = el.request_layout(g, i, w, c);
            return (id, Some(state));
        }
        let style = Style {
            display: Display::None,
            ..Default::default()
        };
        (w.request_layout(style, None, c), None)
    }
    fn prepaint(
        &mut self,
        g: G,
        i: I,
        b: B,
        l: &mut Self::RequestLayoutState,
        w: &mut Window,
        c: &mut App,
    ) -> Self::PrepaintState {
        let (el, l) = self.1.as_mut().zip(l.as_mut())?;
        Some(el.prepaint(g, i, b, l, w, c))
    }
    fn paint(
        &mut self,
        g: G,
        i: I,
        b: B,
        l: &mut Self::RequestLayoutState,
        p: &mut Self::PrepaintState,
        w: &mut Window,
        c: &mut App,
    ) {
        if let (Some(el), Some(l), Some(p)) = (&mut self.1, l, p) {
            el.paint(g, i, b, l, p, w, c);
        }
    }
}
struct Wrap<E, F>(E, F);
type G<'a> = Option<&'a GlobalElementId>;
type I<'a> = Option<&'a InspectorElementId>;
type B = Bounds<Pixels>;
impl<L: 'static, P: 'static, E, F> Element for Wrap<E, F>
where
    E: Element<RequestLayoutState = L, PrepaintState = P>,
    F: Fn(&mut ak::Node) + 'static,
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
        (self.1)(n);
    }
    fn a11y_synthetic_children(&mut self, p: &mut P, b: &mut A11ySubtreeBuilder) {
        self.0.a11y_synthetic_children(p, b);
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
