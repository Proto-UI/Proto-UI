//! Components from separate files reach each other's Context through the modules that the
//! project build writes for shared declarations.
use generated_gpui_consumer::separate_modules::{
    LevelOwner::{self as owner, LevelOwner, LevelOwnerProps},
    LevelReader::{self as reader, LevelReader, LevelReaderProps},
    List::{self as list, List, ListProps},
};
use gpui::{AppContext, Entity, TestAppContext};

fn new_owner(cx: &mut TestAppContext, seed: &str) -> Entity<LevelOwner> {
    let (props, scope) = (
        LevelOwnerProps { seed: seed.into() },
        owner::ContextScope::default(),
    );
    cx.update(|app| LevelOwner::mount(props, &scope, app))
        .ok()
        .unwrap()
}

fn read(cx: &mut TestAppContext, reader: &Entity<LevelReader>) -> (String, String) {
    reader.read_with(cx, |reader, _| {
        let projection = reader.projection();
        (
            projection.initial().to_owned(),
            projection.current().to_owned(),
        )
    })
}

/// The scope a list hands on, which does not know the key.
fn through_a_list(cx: &mut TestAppContext, owner: &Entity<LevelOwner>) -> reader::ContextScope {
    let shared = owner.read_with(cx, |owner, _| owner.child_scope());
    let scope = list::ContextScope::default().with_shared(shared.shared());
    let list = cx
        .update(|app| List::mount(ListProps::new(), &scope, app))
        .ok()
        .unwrap();
    let inner = list.read_with(cx, |list, _| list.child_scope());
    reader::ContextScope::default().with_shared(inner.shared())
}

#[gpui::test]
fn a_reader_follows_the_owner_that_another_file_holds(cx: &mut TestAppContext) {
    let near = new_owner(cx, "near");
    let scope = through_a_list(cx, &near);
    let reader = cx.update(|app| LevelReader::mount(LevelReaderProps::new(), &scope, app));
    let reader = reader.ok().unwrap();
    assert_eq!(
        read(cx, &reader),
        ("near".into(), "near".into()),
        "not the other key"
    );

    let select = |cx: &mut TestAppContext, owner: &Entity<LevelOwner>, next: &str| {
        owner.update(cx, |owner, cx| owner.actions(cx).select(next.into()))
    };
    select(cx, &near, "nearer");
    assert_eq!(read(cx, &reader), ("near".into(), "nearer".into()));

    let far = new_owner(cx, "far");
    let scope = through_a_list(cx, &far);
    reader
        .update(cx, |reader, cx| reader.rebind(&scope, cx))
        .ok()
        .unwrap();
    select(cx, &near, "gone");
    assert_eq!(read(cx, &reader), ("near".into(), "far".into()));

    // A provider that the caller holds crosses the files like one of a view.
    let held = cx.update(|app| app.new(|_| owner::LEVEL.provider("held".into())));
    let scope = owner::ContextScope::default().with(owner::LEVEL, held);
    let scope = reader::ContextScope::default().with_shared(scope.shared());
    reader
        .update(cx, |reader, cx| reader.rebind(&scope, cx))
        .ok()
        .unwrap();
    assert_eq!(read(cx, &reader), ("near".into(), "held".into()));
}

#[gpui::test]
fn a_reader_without_an_owner_names_the_missing_key(cx: &mut TestAppContext) {
    let scope = reader::ContextScope::default();
    let mounted = cx.update(|app| LevelReader::mount(LevelReaderProps::new(), &scope, app));
    let missing = mounted.err().unwrap();
    assert_eq!(missing.key, "LEVEL");
    assert_eq!(
        missing.key,
        owner::LEVEL.binding_id(),
        "every module names it alike"
    );
}
