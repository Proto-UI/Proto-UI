//! Parts of one anatomy family: drawn order, membership, the nearest root and failed lookups.
//! The list and its rows run once from separate modules and once from a single module.

use gpui::{
    div, prelude::*, px, AnyElement, AnyView, Context, Entity, StyleRefinement, TestAppContext,
    Window,
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

/// The rows a list draws; cached views are redrawn only when they change.
#[derive(Default)]
struct Rows {
    views: RefCell<Vec<AnyView>>,
    cached: Cell<bool>,
}
type Shown = Rc<Rows>;
impl Rows {
    fn set<V: Render>(&self, rows: &[&Entity<V>]) {
        *self.views.borrow_mut() = rows.iter().map(|row| (*row).clone().into()).collect();
    }
    fn draw(&self) -> AnyElement {
        let size = || StyleRefinement::default().w(px(20.)).h(px(20.));
        let views = self.views.borrow().clone();
        let views = views.into_iter().map(|view| match self.cached.get() {
            true => view.cached(size()).into_any_element(),
            false => view.into_any_element(),
        });
        // Drawn from the bottom up, a new first row leaves the others where they are.
        div()
            .flex()
            .flex_col_reverse()
            .children(views)
            .into_any_element()
    }
}

struct Surface(Vec<AnyView>);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().children(self.0.clone())
    }
}

macro_rules! ordered_parts {
    ($name:ident, $list:ident, $row:ident, $within:expr) => {
        mod $name {
            use super::*;
            use generated_gpui_consumer::ordered_parts::{
                $list::{self as list, List, ListProps},
                $row::{self as row, Row, RowProps},
            };
            use proto_ui_gpui_support::{ActionOutcome, SegmentFailure};

            fn within(scope: &list::ContextScope) -> row::ContextScope {
                let within: fn(&list::ContextScope) -> row::ContextScope = $within;
                within(scope)
            }

            fn new_list(
                cx: &mut TestAppContext,
                scope: &list::ContextScope,
            ) -> (Entity<List>, Shown) {
                let shown = Shown::default();
                let content = shown.clone();
                let list = cx
                    .update(|app| List::mount(ListProps::new(), scope, app))
                    .ok()
                    .unwrap();
                list.update(cx, |list, cx| {
                    list.set_content(move |_, _| content.draw(), cx)
                });
                (list, shown)
            }

            fn new_row(
                cx: &mut TestAppContext,
                label: &str,
                scope: &row::ContextScope,
            ) -> Entity<Row> {
                let props = RowProps {
                    label: label.into(),
                };
                cx.update(|app| Row::mount(props, scope, app)).ok().unwrap()
            }

            fn show(
                cx: &mut TestAppContext,
                list: &Entity<List>,
                shown: &Shown,
                rows: &[&Entity<Row>],
            ) {
                shown.set(rows);
                list.update(cx, |_, cx| cx.notify());
                cx.run_until_parked();
            }

            /// Enabled rows, the first of them, and the place of `label` among them.
            fn survey(
                cx: &mut TestAppContext,
                list: &Entity<List>,
                label: &str,
            ) -> (f64, String, f64) {
                list.update(cx, |list, cx| {
                    assert_eq!(
                        list.actions(cx).survey(label.into()),
                        ActionOutcome::Committed
                    );
                    let seen = list.projection();
                    (seen.count(), seen.first().into(), seen.place())
                })
            }

            fn locate(cx: &mut TestAppContext, row: &Entity<Row>) -> (ActionOutcome, f64) {
                row.update(cx, |row, cx| {
                    let outcome = row.actions(cx).locate();
                    (outcome, row.projection().index())
                })
            }

            #[gpui::test]
            fn lookups_follow_the_drawn_order_and_the_committed_states(cx: &mut TestAppContext) {
                let (list, shown) = new_list(cx, &list::ContextScope::default());
                let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
                // Joined in one order and drawn in another.
                let [c, a, b] = ["c", "a", "b"].map(|label| new_row(cx, label, &scope));
                let view = list.clone();
                let window = cx.add_window(|_, _| Surface(vec![view.into()]));
                let changes = |cx: &mut TestAppContext| {
                    list.read_with(cx, |list, _| list.projection().changes())
                };
                show(cx, &list, &shown, &[&a, &b, &c]);
                assert_eq!(survey(cx, &list, "c"), (3., "a".into(), 2.));
                assert_eq!(changes(cx), 1.);

                show(cx, &list, &shown, &[&c, &a, &b]);
                assert_eq!(survey(cx, &list, "a"), (3., "c".into(), 1.));
                assert_eq!(locate(cx, &b), (ActionOutcome::Committed, 2.));
                assert_eq!(changes(cx), 2.);
                show(cx, &list, &shown, &[&c, &a, &b]);
                assert_eq!(changes(cx), 2., "an unchanged order is not a change");

                // Read in the same update, before anything is drawn again.
                cx.update(|app| {
                    c.update(app, |row, cx| row.actions(cx).disable());
                    list.update(app, |list, cx| list.actions(cx).survey("a".into()));
                    assert_eq!(list.read(app).projection().first(), "a");
                });
                cx.run_until_parked();
                assert_eq!(changes(cx), 2.);

                show(cx, &list, &shown, &[&b]);
                assert_eq!(survey(cx, &list, "a"), (1., "b".into(), -1.));
                assert_eq!(changes(cx), 3.);
                show(cx, &list, &shown, &[]);
                assert_eq!(survey(cx, &list, "b"), (0., "".into(), -1.));
                assert_eq!(changes(cx), 4.);

                show(cx, &list, &shown, &[&a]);
                window
                    .update(cx, |_, window, _| window.remove_window())
                    .unwrap();
                cx.run_until_parked();
                assert_eq!(
                    survey(cx, &list, "a").0,
                    0.,
                    "a closed window draws no part"
                );
            }

            #[gpui::test]
            fn an_observed_input_reads_the_order_of_the_frame_it_changes_with(
                cx: &mut TestAppContext,
            ) {
                let (list, shown) = new_list(cx, &list::ContextScope::default());
                let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
                let [a, b, c] = ["a", "b", "c"].map(|label| new_row(cx, label, &scope));
                let view = list.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                let noticed = |cx: &mut TestAppContext| {
                    [&c, &a, &b].map(|row| row.read_with(cx, |row, _| row.projection().noticed()))
                };
                shown.cached.set(true);
                show(cx, &list, &shown, &[&a, &b]);
                assert_eq!(
                    noticed(cx),
                    [-1., 0., 1.],
                    "a created hook sees the first frame"
                );
                cx.update(|app| {
                    for (row, label) in [(&a, "a2"), (&b, "b2")] {
                        let props = RowProps {
                            label: label.into(),
                        };
                        row.update(app, |row, cx| row.set_props(props, cx));
                    }
                    shown.set(&[&c, &a, &b]);
                    list.update(app, |_, cx| cx.notify());
                });
                cx.run_until_parked();
                assert_eq!(noticed(cx), [0., 1., 2.]);
            }

            #[gpui::test]
            fn a_part_belongs_to_the_nearest_root_and_follows_a_new_scope(cx: &mut TestAppContext) {
                let (outer, outer_shown) = new_list(cx, &list::ContextScope::default());
                let outer_scope = outer.read_with(cx, |list, _| list.child_scope());
                let (inner, inner_shown) = new_list(cx, &outer_scope);
                let inner_scope = inner.read_with(cx, |list, _| list.child_scope());
                let a = new_row(cx, "a", &within(&outer_scope));
                let b = new_row(cx, "b", &within(&inner_scope));
                *outer_shown.views.borrow_mut() = vec![a.clone().into(), inner.clone().into()];
                let view = outer.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                show(cx, &inner, &inner_shown, &[&b]);
                assert_eq!(survey(cx, &outer, "b"), (1., "a".into(), -1.));
                assert_eq!(survey(cx, &inner, "b"), (1., "b".into(), 0.));

                b.update(cx, |row, cx| row.rebind(&within(&outer_scope), cx))
                    .ok()
                    .unwrap();
                cx.run_until_parked();
                assert_eq!(survey(cx, &outer, "b"), (2., "a".into(), 1.));
                assert_eq!(survey(cx, &inner, "b").0, 0.);
            }

            #[gpui::test]
            fn a_failed_lookup_ends_the_action_without_a_commit(cx: &mut TestAppContext) {
                let (list, shown) = new_list(cx, &list::ContextScope::default());
                let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
                let a = new_row(cx, "a", &scope);
                let view = list.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                show(cx, &list, &shown, &[&a]);
                let pick = |cx: &mut TestAppContext, index: f64| {
                    list.update(cx, |list, cx| {
                        let outcome = list.actions(cx).pick(index);
                        (
                            outcome,
                            list.projection().first().to_owned(),
                            list.projection().count(),
                        )
                    })
                };
                for index in [1., -1., 0.5, f64::NAN] {
                    let (outcome, first, count) = pick(cx, index);
                    let failed = ActionOutcome::Failed(SegmentFailure {
                        reason: "missing-anatomy-part",
                        ..failure(outcome)
                    });
                    assert_eq!(
                        (outcome, first.as_str(), count),
                        (failed, "", 1.),
                        "{index}"
                    );
                }
                assert_eq!(pick(cx, 0.), (ActionOutcome::Committed, "a".into(), -1.));

                let alone = new_row(cx, "alone", &row::ContextScope::default());
                assert_eq!(failure(locate(cx, &alone).0).reason, "missing-anatomy-root");
            }

            #[gpui::test]
            fn a_new_part_among_cached_views_gets_its_own_place(cx: &mut TestAppContext) {
                let (list, shown) = new_list(cx, &list::ContextScope::default());
                let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
                let [a, b, c] = ["a", "b", "c"].map(|label| new_row(cx, label, &scope));
                let view = list.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                shown.cached.set(true);
                show(cx, &list, &shown, &[&a, &b]);
                assert_eq!(survey(cx, &list, "b"), (2., "a".into(), 1.));
                show(cx, &list, &shown, &[&c, &a, &b]);
                assert_eq!(survey(cx, &list, "a"), (3., "c".into(), 1.));
            }

            fn failure(outcome: ActionOutcome) -> SegmentFailure {
                match outcome {
                    ActionOutcome::Failed(failure) => failure,
                    other => panic!("expected a failure, got {other:?}"),
                }
            }
        }
    };
}

ordered_parts!(separate_modules, list_part, row_part, |scope| {
    row::ContextScope::default().with_anatomy(scope.anatomy())
});
ordered_parts!(one_module, rows, rows, Clone::clone);
