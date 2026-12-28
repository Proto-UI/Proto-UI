//! Native scoped mounts of single components: a required context read, a relay that
//! provides the key it reads, and created and unmounted hooks around one view epoch.

use super::support::ObservedText;
use gpui::{div, prelude::*, AnyView, TestAppContext, TestDispatcher, Window, WindowHandle};
use proto_ui_gpui_support::ActionOutcome;
use std::{cell::RefCell, rc::Rc, sync::Arc};

struct Surface {
    view: Option<AnyView>,
}
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().children(self.view.clone())
    }
}
fn present(window: WindowHandle<Surface>, cx: &mut TestAppContext, view: Option<AnyView>) {
    window
        .update(cx, |surface, _, cx| {
            surface.view = view;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
}

// Every expected label is new to its window, so GPUI's line cache cannot answer for it.
#[test]
fn context_reader_requires_its_provider_and_repaints_on_publication_and_rebind() {
    use generated_gpui_consumer::context_reader::{ContextReader, ContextReaderProps, ContextScope, LEVEL};
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text.clone());
    let cx = &mut cx;
    let missing = cx
        .update(|app| ContextReader::mount(ContextReaderProps::default(), &ContextScope::default(), app))
        .err()
        .expect("a mount without the level provider is rejected");
    assert_eq!(missing.key, LEVEL.binding_id());

    let first = cx.new(|_| LEVEL.provider("level one".into()));
    let scope = ContextScope::default().with(LEVEL, first.clone());
    let reader = cx
        .update(|app| ContextReader::mount(ContextReaderProps::default(), &scope, app))
        .unwrap();
    let window = cx.add_window(|_, _| Surface { view: None });
    present(window, cx, Some(reader.clone().into()));
    text.expect_layout("level one");

    first.update(cx, |provider, cx| provider.publish("level two".into(), cx));
    cx.run_until_parked();
    text.expect_layout("level two");

    let rejected = reader.update(cx, |reader, cx| reader.rebind(&ContextScope::default(), cx));
    assert_eq!(rejected.unwrap_err().key, LEVEL.binding_id());
    let second = cx.new(|_| LEVEL.provider("level three".into()));
    let moved = ContextScope::default().with(LEVEL, second.clone());
    reader.update(cx, |reader, cx| reader.rebind(&moved, cx)).unwrap();
    cx.run_until_parked();
    text.expect_layout("level three");
    second.update(cx, |provider, cx| provider.publish("level four".into(), cx));
    cx.run_until_parked();
    text.expect_layout("level four");
}

#[gpui::test]
fn a_style_rule_follows_the_context_it_reads(cx: &mut TestAppContext) {
    use generated_gpui_consumer::styled_context_reader::{ContextReader, ContextReaderProps, ContextScope, LEVEL};
    let level = cx.new(|_| LEVEL.provider("flat".into()));
    let resolved = Rc::new(RefCell::new(Vec::new()));
    let log = resolved.clone();
    let scope = ContextScope::new(move |token, _| log.borrow_mut().push(token.to_owned())).with(LEVEL, level.clone());
    let reader = cx.update(|app| ContextReader::mount(ContextReaderProps::default(), &scope, app)).unwrap();
    let window = cx.add_window(|_, _| Surface { view: None });
    present(window, cx, Some(reader.into()));
    assert!(resolved.borrow().is_empty());

    level.update(cx, |provider, cx| provider.publish("raised".into(), cx));
    cx.run_until_parked();
    assert_eq!(resolved.borrow().as_slice(), ["raised-style"]);
}

#[gpui::test]
fn context_relay_publishes_its_own_value_to_the_scope_it_hands_children(cx: &mut TestAppContext) {
    use generated_gpui_consumer::context_relay::{ContextRelay, ContextRelayProps, ContextScope, LEVEL};
    let host = cx.new(|_| LEVEL.provider("host".into()));
    let scope = ContextScope::default().with(LEVEL, host);
    let outer = cx
        .update(|app| ContextRelay::mount(ContextRelayProps::default(), &scope, app))
        .unwrap();
    let inner_scope = outer.read_with(cx, |outer, _| outer.child_scope());
    let inner = cx
        .update(|app| ContextRelay::mount(ContextRelayProps::default(), &inner_scope, app))
        .unwrap();
    let seen = |cx: &mut TestAppContext, relay: &gpui::Entity<ContextRelay>| {
        relay.read_with(cx, |relay, _| relay.projection().seen().to_owned())
    };
    assert_eq!(seen(cx, &outer), "host");
    assert_eq!(seen(cx, &inner), "own", "the child reads the relay's own provider");

    let repaints = Rc::new(RefCell::new(0));
    let count = repaints.clone();
    let _watch = cx.update(|app| app.observe(&inner, move |_, _| *count.borrow_mut() += 1));
    assert_eq!(
        outer.update(cx, |outer, cx| outer.actions(cx).relay()),
        ActionOutcome::Committed
    );
    cx.run_until_parked();
    assert_eq!(seen(cx, &inner), "relayed", "a commit republishes the provided value");
    assert!(*repaints.borrow() > 0, "the reading child repaints");

    inner.update(cx, |inner, cx| inner.rebind(&scope, cx)).unwrap();
    cx.run_until_parked();
    assert_eq!(seen(cx, &inner), "host", "a queued rebind reads the new scope");
}

#[gpui::test]
fn created_and_unmounted_hooks_bracket_the_view_and_outlive_the_last_handle(cx: &mut TestAppContext) {
    use generated_gpui_consumer::lifecycle_counter::{
        ContextScope, LifecycleCounter, LifecycleCounterProps, LifecycleCounterSignal,
    };
    let owner = cx
        .update(|app| LifecycleCounter::mount(LifecycleCounterProps::default(), &ContextScope::default(), app))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(owner.read_with(cx, |owner, _| owner.projection().count().to_owned()), "mounted");
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |_, event, _| {
            let LifecycleCounterSignal::ended(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface { view: Some(owner.clone().into()) });
    cx.run_until_parked();
    assert!(log.borrow().is_empty(), "attaching the view runs no cleanup");
    present(window, cx, None);
    assert_eq!(&*log.borrow(), &["ended"]);
    log.borrow_mut().clear();

    present(window, cx, Some(owner.clone().into()));
    assert!(log.borrow().is_empty(), "a physical remount runs no cleanup");
    let weak = owner.downgrade();
    drop(owner);
    present(window, cx, None);
    assert_eq!(&*log.borrow(), &["ended"], "the last view reference keeps the owner alive for cleanup");
    assert!(weak.upgrade().is_none(), "the owner is released after its cleanup");
}

#[gpui::test]
fn mounted_after_paint_once_per_epoch(cx: &mut TestAppContext) {
    use generated_gpui_consumer::confirmed_counter::{
        ContextScope, LifecycleCounter, LifecycleCounterProps, LifecycleCounterSignal,
    };
    let owner = cx
        .update(|app| LifecycleCounter::mount(LifecycleCounterProps::default(), &ContextScope::default(), app))
        .unwrap();
    cx.run_until_parked();
    let log = Rc::new(RefCell::new(Vec::new()));
    let out = log.clone();
    let _watch = cx.update(|app| {
        app.subscribe(&owner, move |_, event, _| {
            let LifecycleCounterSignal::ended(value) = event;
            out.borrow_mut().push(value.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface { view: None });
    cx.run_until_parked();
    assert!(log.borrow().is_empty());
    present(window, cx, Some(owner.clone().into()));
    present(window, cx, Some(owner.clone().into()));
    assert_eq!(&*log.borrow(), &["confirmation"]);
    present(window, cx, None);
    present(window, cx, Some(owner.clone().into()));
    assert_eq!(&*log.borrow(), &["confirmation", "ended", "confirmation"]);
}
