//! Parts of one anatomy family: drawn order, membership, the nearest root and failed lookups.
//! The list and its rows run once from separate modules and once from a single module.

use gpui::{
    deferred, div, prelude::*, px, uniform_list, AnyElement, AnyView, Context, Entity,
    StyleRefinement, TestAppContext, UniformListScrollHandle, Window,
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

type Draw = Rc<dyn Fn() -> AnyElement>;

/// What a list draws in its slot. Cached views are redrawn only when they change.
#[derive(Default)]
struct Rows {
    draw: RefCell<Option<Draw>>,
    cached: Cell<bool>,
}
type Shown = Rc<Rows>;
impl Rows {
    fn set<V: Render>(&self, rows: &[&Entity<V>]) {
        let rows: Vec<_> = rows.iter().map(|row| (*row).clone()).collect();
        let cached = self.cached.get();
        self.show(move || {
            let views = rows
                .iter()
                .map(|row| if cached { cell(row) } else { plain(row) });
            // Drawn from the bottom up, a new first row leaves the others where they are.
            div()
                .flex()
                .flex_col_reverse()
                .children(views)
                .into_any_element()
        });
    }
    fn show(&self, draw: impl Fn() -> AnyElement + 'static) {
        *self.draw.borrow_mut() = Some(Rc::new(draw));
    }
    fn draw(&self) -> AnyElement {
        let draw = self.draw.borrow().clone();
        draw.map_or_else(|| div().into_any_element(), |draw| draw())
    }
}
fn plain<V: Render>(row: &Entity<V>) -> AnyElement {
    row.clone().into_any_element()
}
fn cell<V: Render>(row: &Entity<V>) -> AnyElement {
    let size = StyleRefinement::default().w(px(20.)).h(px(20.));
    AnyView::from(row.clone()).cached(size).into_any_element()
}

struct Surface(Vec<AnyView>);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().children(self.0.clone())
    }
}

macro_rules! ordered_parts {
    ($name:ident, $list:ident, $row:ident, $within:expr) => {
        pub mod $name {
            use super::*;
            use generated_gpui_consumer::ordered_parts::{
                $list::{self as list, List, ListProps},
                $row::{self as row, Row, RowProps},
            };
            use proto_ui_gpui_support::{ActionOutcome, SegmentFailure};

            pub(super) fn within(scope: &list::ContextScope) -> row::ContextScope {
                let within: fn(&list::ContextScope) -> row::ContextScope = $within;
                within(scope)
            }

            pub(super) fn new_list(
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

            pub(super) fn new_row(
                cx: &mut TestAppContext,
                label: &str,
                scope: &row::ContextScope,
            ) -> Entity<Row> {
                let props = RowProps {
                    label: label.into(),
                };
                cx.update(|app| Row::mount(props, scope, app)).ok().unwrap()
            }

            pub(super) fn show(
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
            pub(super) fn survey(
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

            pub(super) fn locate(
                cx: &mut TestAppContext,
                row: &Entity<Row>,
            ) -> (ActionOutcome, f64) {
                row.update(cx, |row, cx| {
                    let outcome = row.actions(cx).locate();
                    (outcome, row.projection().index())
                })
            }

            fn identify(cx: &mut TestAppContext, row: &Entity<Row>) -> String {
                row.update(cx, |row, cx| {
                    assert_eq!(row.actions(cx).identify(), ActionOutcome::Committed);
                    row.projection().ownId().to_owned()
                })
            }

            fn track(cx: &mut TestAppContext, list: &Entity<List>, id: &str) -> (String, f64) {
                list.update(cx, |list, cx| {
                    assert_eq!(list.actions(cx).track(id.into()), ActionOutcome::Committed);
                    let seen = list.projection();
                    (seen.firstId().to_owned(), seen.place())
                })
            }

            #[gpui::test]
            fn identity_follows_the_drawn_entity_through_filter_reorder_and_replacement(
                cx: &mut TestAppContext,
            ) {
                let (list, shown) = new_list(cx, &list::ContextScope::default());
                let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
                let [a, b, replacement] = [(); 3].map(|_| new_row(cx, "same", &scope));
                let view = list.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                show(cx, &list, &shown, &[&a, &b]);
                let (one, two) = (identify(cx, &a), identify(cx, &b));
                assert!(!one.is_empty() && !two.is_empty());
                assert_ne!(one, two);
                assert_eq!(track(cx, &list, &two), (one.clone(), 1.));
                assert_eq!(track(cx, &list, "").1, -1.);

                show(cx, &list, &shown, &[&b, &a]);
                assert_eq!(track(cx, &list, &one), (two.clone(), 1.));
                b.update(cx, |row, cx| row.actions(cx).disable());
                assert_eq!(track(cx, &list, &two), (one.clone(), -1.));
                assert_eq!(track(cx, &list, &one).1, 0.);
                assert_eq!(identify(cx, &b), two, "filtered out but still drawn");

                show(cx, &list, &shown, &[&b, &replacement]);
                assert_eq!(identify(cx, &a), "", "the old entity is still alive");
                let new_id = identify(cx, &replacement);
                assert!(!new_id.is_empty());
                assert_ne!(new_id, one);
                assert_eq!(track(cx, &list, &one), (new_id, -1.));
                show(cx, &list, &shown, &[]);
                assert_eq!(track(cx, &list, &two), (String::new(), -1.));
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
                let last = |cx: &mut TestAppContext| {
                    list.read_with(cx, |list, _| list.projection().last())
                };
                assert_eq!(last(cx), 1., "a subscriber hears after the hooks");
                let parent = list.clone();
                let _relabels = cx.update(|app| {
                    app.subscribe(&b, move |_, event: &row::RowSignal, app| {
                        let row::RowSignal::relabel(label) = event;
                        parent.update(app, |list, cx| list.actions(cx).survey(label.clone()));
                    })
                });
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
                let place = list.read_with(cx, |list, _| list.projection().place());
                assert_eq!(place, 2., "a listener reads the same order");
                assert_eq!(last(cx), 2., "a subscriber reads what the observers wrote");
            }

            #[gpui::test]
            fn a_part_belongs_to_the_nearest_root_and_follows_a_new_scope(cx: &mut TestAppContext) {
                let (outer, outer_shown) = new_list(cx, &list::ContextScope::default());
                let outer_scope = outer.read_with(cx, |list, _| list.child_scope());
                let (inner, inner_shown) = new_list(cx, &outer_scope);
                let inner_scope = inner.read_with(cx, |list, _| list.child_scope());
                let a = new_row(cx, "a", &within(&outer_scope));
                let b = new_row(cx, "b", &within(&inner_scope));
                let (first, second) = (a.clone(), inner.clone());
                outer_shown.show(move || {
                    div()
                        .child(plain(&first))
                        .child(plain(&second))
                        .into_any_element()
                });
                let view = outer.clone();
                cx.add_window(|_, _| Surface(vec![view.into()]));
                show(cx, &inner, &inner_shown, &[&b]);
                assert_eq!(survey(cx, &outer, "b"), (1., "a".into(), -1.));
                assert_eq!(survey(cx, &inner, "b"), (1., "b".into(), 0.));
                let id = identify(cx, &b);
                assert_eq!(track(cx, &outer, &id).1, -1.);
                assert_eq!(track(cx, &inner, &id).1, 0.);

                b.update(cx, |row, cx| row.rebind(&within(&outer_scope), cx))
                    .ok()
                    .unwrap();
                cx.run_until_parked();
                assert_eq!(survey(cx, &outer, "b"), (2., "a".into(), 1.));
                assert_eq!(survey(cx, &inner, "b").0, 0.);
                assert_eq!(identify(cx, &b), id);
                assert_eq!(track(cx, &outer, &id).1, 1.);
                assert_eq!(track(cx, &inner, &id).1, -1.);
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
                let outcome = alone.update(cx, |row, cx| row.actions(cx).identify());
                assert_eq!(failure(outcome).reason, "missing-anatomy-root");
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
    row::ContextScope::default().with_shared(scope.shared())
});
ordered_parts!(one_module, rows, rows, Clone::clone);

#[gpui::test]
fn official_toggle_group_normalizes_text_list_defaults(cx: &mut TestAppContext) {
    use generated_gpui_consumer::separate_modules::ToggleGroupRoot::{
        ContextScope, Part, PartProps,
    };
    let styled = Rc::new(Cell::new(false));
    let painted = styled.clone();
    let scope = ContextScope::new(move |_, _| painted.set(true));
    let mount = |cx: &mut TestAppContext, props| {
        cx.update(|app| Part::mount(props, &scope, app))
            .ok()
            .unwrap()
    };
    let empty = mount(cx, PartProps::new());
    assert!(empty.read_with(cx, |group, _| group.projection().value().is_empty()));

    let group = mount(
        cx,
        PartProps {
            multiple: Some(Some(true)),
            defaultValue: Some(Some(["", "青", "red", "青"].map(String::from).into())),
            ..PartProps::new()
        },
    );
    let view = group.clone();
    cx.add_window(|_, _| Surface(vec![view.into()]));
    cx.run_until_parked();
    assert!(styled.get());
    group.read_with(cx, |group, _| {
        assert_eq!(group.projection().value().as_slice(), ["青", "red"]);
    });
}

mod places {
    //! What GPUI draws late, reuses, measures or hides still gets its place in the tree.
    use super::{separate_modules::*, *};
    use generated_gpui_consumer::ordered_parts::{
        list_part::{ContextScope, List},
        row_part::Row,
    };
    use gpui::{Display, Pixels};

    type Mounted = (Entity<List>, Shown, Vec<Entity<Row>>);

    fn mount(cx: &mut TestAppContext, labels: &str) -> Mounted {
        let (list, shown) = new_list(cx, &ContextScope::default());
        let scope = within(&list.read_with(cx, |list, _| list.child_scope()));
        let rows = labels
            .chars()
            .map(|label| new_row(cx, &label.to_string(), &scope));
        let rows = rows.collect();
        open(cx, &list);
        (list, shown, rows)
    }
    fn open(cx: &mut TestAppContext, list: &Entity<List>) -> gpui::WindowHandle<Surface> {
        let view = list.clone();
        cx.add_window(|_, _| Surface(vec![view.into()]))
    }
    fn draw(
        cx: &mut TestAppContext,
        (list, shown, _): &Mounted,
        content: impl Fn() -> AnyElement + 'static,
    ) {
        shown.show(content);
        list.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
    }
    /// The labels in order, read back by index.
    fn order(cx: &mut TestAppContext, list: &Entity<List>) -> String {
        let count = survey(cx, list, "").0 as usize;
        let label = |index: usize, cx: &mut TestAppContext| {
            list.update(cx, |list, cx| {
                list.actions(cx).pick(index as f64);
                list.projection().first().to_owned()
            })
        };
        (0..count).map(|index| label(index, cx)).collect()
    }
    fn announced(cx: &mut TestAppContext, list: &Entity<List>) -> f64 {
        list.read_with(cx, |list, _| list.projection().changes())
    }

    #[gpui::test]
    fn plain_cached_list_and_deferred_rows_follow_the_tree(cx: &mut TestAppContext) {
        let mounted = mount(cx, "abcde");
        let (list, _, rows) = &mounted;
        let [a, b, c, d, e] = [0, 1, 2, 3, 4].map(|index| rows[index].clone());

        let mixed = [a.clone(), b.clone(), c.clone()];
        draw(cx, &mounted, move || {
            let [a, b, c] = &mixed;
            div()
                .child(cell(a))
                .child(plain(b))
                .child(cell(c))
                .into_any_element()
        });
        assert_eq!(order(cx, list), "abc");

        let listed = rows.clone();
        draw(cx, &mounted, move || {
            let (items, last) = (listed[..3].to_vec(), &listed[3]);
            let items = uniform_list("rows", 3, move |range, _, _| {
                range.map(|index| plain(&items[index])).collect::<Vec<_>>()
            });
            div()
                .child(items.h(px(200.)))
                .child(plain(last))
                .into_any_element()
        });
        assert_eq!(order(cx, list), "abcd");

        draw(cx, &mounted, move || {
            let popup = deferred(div().child(plain(&c)).child(cell(&d)));
            let first = div().child(plain(&a)).child(plain(&b));
            first.child(popup).child(plain(&e)).into_any_element()
        });
        assert_eq!(order(cx, list), "abcde");
    }

    #[gpui::test]
    fn a_part_that_moves_past_reused_views_gets_its_new_place(cx: &mut TestAppContext) {
        let mounted = mount(cx, "abcd");
        let (list, _, rows) = &mounted;
        let columns = |columns: [&'static [usize]; 2]| {
            let rows = rows.clone();
            move || {
                let column = |of: &[usize]| {
                    div()
                        .flex_col()
                        .w(px(50.))
                        .children(of.iter().map(|index| cell(&rows[*index])))
                };
                div()
                    .flex()
                    .children(columns.map(column))
                    .into_any_element()
            }
        };
        draw(cx, &mounted, columns([&[0, 1], &[2, 3]]));
        assert_eq!((order(cx, list), announced(cx, list)), ("abcd".into(), 1.));
        draw(cx, &mounted, columns([&[0], &[2, 3, 1]]));
        assert_eq!((order(cx, list), announced(cx, list)), ("acdb".into(), 2.));
    }

    #[gpui::test]
    fn a_hidden_row_stays_and_a_measured_row_never_joins(cx: &mut TestAppContext) {
        let mounted = mount(cx, "abcdefghij");
        let (list, _, rows) = &mounted;
        rows[1].update(cx, |row, cx| {
            row.set_style_projection(|_, style| style.display = Some(Display::None), cx)
        });
        let (hides, above) = (Rc::new(Cell::new(false)), rows.clone());
        let hidden = hides.clone();
        draw(cx, &mounted, move || {
            let wrapped = div()
                .when(hidden.get(), |div| div.hidden())
                .child(plain(&above[2]));
            let first = div().child(plain(&above[0])).child(plain(&above[1]));
            first
                .child(wrapped)
                .child(plain(&above[3]))
                .into_any_element()
        });
        assert_eq!(
            order(cx, list),
            "abcd",
            "a row that hides itself is still a part"
        );
        hides.set(true);
        list.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert_eq!(
            order(cx, list),
            "abd",
            "GPUI does not draw below a hidden ancestor"
        );

        let (items, scroll) = (rows.clone(), UniformListScrollHandle::new());
        rows[1].update(cx, |row, cx| row.set_style_projection(|_, _| (), cx));
        scroll.scroll_to_item(6, gpui::ScrollStrategy::Top);
        draw(cx, &mounted, move || {
            let items = items.clone();
            let count = items.len();
            let items = uniform_list("rows", count, move |range, _, _| {
                let row = |index: usize| div().h(px(20.)).child(plain(&items[index]));
                range.map(row).collect::<Vec<_>>()
            });
            items
                .h(Pixels::from(40.))
                .track_scroll(&scroll)
                .into_any_element()
        });
        assert_eq!(order(cx, list), "gh", "the list measures its first row");
    }

    #[gpui::test]
    fn every_window_keeps_its_own_places(cx: &mut TestAppContext) {
        let mounted = mount(cx, "abc");
        let (list, _, rows) = &mounted;
        let cells = rows.clone();
        draw(cx, &mounted, move || {
            div().children(cells.iter().map(cell)).into_any_element()
        });
        let second = open(cx, list);
        cx.run_until_parked();
        assert_eq!((order(cx, list), announced(cx, list)), ("abc".into(), 1.));
        second
            .update(cx, |_, window, _| window.remove_window())
            .unwrap();
        cx.run_until_parked();
        rows[1].update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert_eq!((order(cx, list), announced(cx, list)), ("abc".into(), 1.));
    }

    #[gpui::test]
    fn a_preference_that_arrives_with_a_frame_reads_the_order_of_that_frame(
        cx: &mut TestAppContext,
    ) {
        use generated_gpui_consumer::ordered_parts::motion::{
            ContextScope, MotionList, MotionListProps,
        };
        let scope = ContextScope::default();
        let list = cx.update(|app| MotionList::mount(MotionListProps::new(), &scope, app));
        let list = list.ok().unwrap();
        let view = list.clone();
        cx.add_window(|_, _| Surface(vec![view.into()]));
        let seen = |cx: &mut TestAppContext| {
            cx.run_until_parked();
            list.read_with(cx, |list, _| list.projection().seen().to_owned())
        };
        assert_eq!(seen(cx), "no-preference:b ");
        cx.update(|app| app.set_reduce_motion(true));
        assert_eq!(seen(cx), "no-preference:b reduce:b ");
    }
    #[gpui::test]
    fn a_geometry_sample_and_a_literal_state_follow_the_parts_of_the_frame(
        cx: &mut TestAppContext,
    ) {
        use generated_gpui_consumer::ordered_parts::{
            measured::{ContextScope, MeasuredList, MeasuredListProps},
            row_part,
        };
        use proto_ui_gpui_support::ActionOutcome;
        let scope = ContextScope::default();
        let list = cx.update(|app| MeasuredList::mount(MeasuredListProps::new(), &scope, app));
        let list = list.ok().unwrap();
        let scope = list.read_with(cx, |list, _| list.child_scope());
        let scope = row_part::ContextScope::default().with_shared(scope.shared());
        let rows = ["a", "b", "c"].map(|label| {
            let props = row_part::RowProps {
                label: label.into(),
            };
            cx.update(|app| row_part::Row::mount(props, &scope, app))
                .ok()
                .unwrap()
        });
        let (shown, view) = (Shown::default(), list.clone());
        let content = shown.clone();
        let high = std::rc::Rc::new(std::cell::Cell::new(200.));
        let tall = high.clone();
        list.update(cx, |list, cx| {
            list.set_style_projection(|_, style| style.size.height = Some(px(40.).into()), cx);
            let rows = move || div().h(px(tall.get())).flex_none().child(content.draw());
            list.set_content(move |_, _| rows().into_any_element(), cx)
        });
        shown.set(&[&rows[0], &rows[1]]);
        cx.add_window(|_, _| Surface(vec![view.into()]));
        cx.run_until_parked();
        shown.set(&[&rows[0], &rows[1], &rows[2]]);
        high.set(300.);
        list.update(cx, |list, cx| {
            let mut props = MeasuredListProps::new();
            props.revision = 2.;
            list.set_props(props, cx);
        });
        cx.run_until_parked();
        list.update(cx, |list, cx| {
            assert_eq!(list.projection().counts(), "two three ");
            assert_eq!(list.projection().scrollCounts(), "two three ");
            assert_eq!(list.actions(cx).judge(2.), ActionOutcome::Committed);
        });
        list.update(cx, |list, cx| {
            let ActionOutcome::Failed(failure) = list.actions(cx).judge(3.) else {
                panic!("the state has one value, but its part is missing");
            };
            assert_eq!(failure.reason, "missing-anatomy-part");
            assert_eq!(list.projection().tones(), 1.);
        });
    }

    #[gpui::test]
    fn a_part_that_is_a_button_reads_its_place_on_focus_and_keeps_it_through_a_press(
        cx: &mut TestAppContext,
    ) {
        use generated_gpui_consumer::ordered_parts::button_row::{
            ButtonRow, ButtonRowProps, ContextScope as ButtonScope,
        };
        use gpui::{point, Modifiers, MouseButton, VisualTestContext};
        let (list, shown) = new_list(cx, &ContextScope::default());
        let scope = list.read_with(cx, |list, _| list.child_scope());
        let a = new_row(cx, "a", &within(&scope));
        let scope = ButtonScope::default().with_shared(scope.shared());
        let props = |disabled| ButtonRowProps {
            label: "b".into(),
            disabled,
        };
        let b = cx
            .update(|app| ButtonRow::mount(props(false), &scope, app))
            .ok()
            .unwrap();
        let rows = (a.clone(), b.clone());
        shown.show(move || {
            let button = div().size(px(40.)).child(plain(&rows.1));
            div().child(button).child(plain(&rows.0)).into_any_element()
        });
        let ui = &mut VisualTestContext::from_window(open(cx, &list).into(), cx);
        ui.run_until_parked();
        let at = point(px(5.), px(5.));
        let set = |ui: &mut VisualTestContext, disabled| {
            b.update(ui, |row, cx| row.set_props(props(disabled), cx));
            ui.run_until_parked();
        };
        let presses = |ui: &VisualTestContext| b.read_with(ui, |row, _| row.projection().presses());

        let noticed = |ui: &VisualTestContext| b.read_with(ui, |row, _| row.projection().noticed());
        ui.update(|window, _| window.activate_window());
        ui.run_until_parked();
        assert_eq!(noticed(ui), -1.);
        ui.update(|window, app| window.focus_next(app));
        ui.run_until_parked();
        assert_eq!(
            noticed(ui),
            0.,
            "focus alone draws the frame that the observer waits for"
        );

        ui.simulate_mouse_down(at, MouseButton::Left, Modifiers::default());
        set(ui, true);
        assert_eq!(locate(ui, &a).1, 1., "the reset keeps the part before it");
        set(ui, false);
        ui.simulate_mouse_up(at, MouseButton::Left, Modifiers::default());
        assert_eq!((presses(ui), locate(ui, &a).1), (0., 1.));
        ui.simulate_click(at, Modifiers::default());
        assert_eq!(presses(ui), 1.);
    }
}


// Exercise the native runtime's logical lease directly, independently of the compiler's
// retained presence producer. The same view has either a drawn part or a logical leaf.
mod retained_members {
    use super::*;
    use gpui::FocusHandle;
    use proto_ui_gpui_support::anatomy::{self, Parts, Tree};

    struct Row {
        parts: Entity<Parts<String>>,
        label: String,
        visible: bool,
        focus: FocusHandle,
    }

    impl Render for Row {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let parts = Some(self.parts.clone());
            let owner = cx.entity_id();
            let state = self.label.clone();
            if self.visible {
                let row = div().size(px(20.)).track_focus(&self.focus);
                anatomy::part(row, parts, owner, state).into_any_element()
            } else {
                anatomy::retained_part(parts, owner, state, Some(self.focus.clone()))
                    .into_any_element()
            }
        }
    }

    struct List {
        tree: Tree,
        rows: Vec<Entity<Row>>,
    }

    impl Render for List {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let rows = div().flex().flex_col().children(self.rows.clone());
            anatomy::root(rows, &self.tree)
        }
    }

    #[gpui::test]
    fn a_retained_member_keeps_its_id_and_state_without_a_surface_or_focus(
        cx: &mut TestAppContext,
    ) {
        let tree = Tree::default();
        let parts = cx.new(|_| Parts::new(&tree));
        let rows = ["a", "b"].map(|name| {
            cx.new(|cx| Row {
                parts: parts.clone(),
                label: name.into(),
                visible: false,
                focus: cx.focus_handle(),
            })
        });
        let members = rows.to_vec();
        let window = cx.add_window(|_, _| List { tree, rows: members });
        let window_id = window
            .update(cx, |_, window, _| {
                window.activate_window();
                window.window_handle().window_id()
            })
            .unwrap();
        let label_order = |cx: &mut TestAppContext| {
            parts.read_with(cx, |parts, _| {
                parts
                    .all()
                    .iter()
                    .map(|part| part.state.clone())
                    .collect::<Vec<_>>()
            })
        };
        let ids = |cx: &mut TestAppContext| {
            parts.read_with(cx, |parts, _| {
                parts.all().iter().map(|part| part.id()).collect::<Vec<_>>()
            })
        };
        let surface = |cx: &mut TestAppContext| {
            parts.read_with(cx, |parts, _| parts.first_surface(window_id))
        };
        let owner = rows[0].entity_id();
        let handle = rows[0].read_with(cx, |row, _| row.focus.clone());
        let focus = |cx: &mut TestAppContext| {
            cx.update(|app| anatomy::focus(&parts, owner, &handle, app));
            cx.run_until_parked();
        };
        let focused = |cx: &mut TestAppContext| {
            window
                .update(cx, |_, window, _| handle.is_focused(window))
                .unwrap()
        };
        let set_visible = |cx: &mut TestAppContext, visible| {
            rows[0].update(cx, |row, cx| {
                row.visible = visible;
                cx.notify();
            });
            cx.run_until_parked();
        };

        cx.run_until_parked();
        assert_eq!(label_order(cx), ["a", "b"]);
        let original = ids(cx);
        assert_eq!(original.len(), 2);
        assert_ne!(original[0], original[1]);
        assert_eq!(surface(cx), None);
        assert_eq!(
            parts.read_with(cx, |parts, _| parts.end_surfaces(window_id)),
            None
        );
        focus(cx);
        assert!(!focused(cx));

        rows[1].update(cx, |row, cx| {
            row.visible = true;
            cx.notify();
        });
        cx.run_until_parked();
        let surfaces = parts
            .read_with(cx, |parts, _| parts.end_surfaces(window_id))
            .expect("only the second row is drawn");
        assert_eq!(
            surfaces.map(|(owner, _)| owner),
            [rows[1].entity_id(); 2]
        );
        assert!(surface(cx).is_some(), "the retained first member is not a surface");
        focus(cx);
        assert!(!focused(cx));
        rows[1].update(cx, |row, cx| {
            row.visible = false;
            cx.notify();
        });
        cx.run_until_parked();

        set_visible(cx, true);
        assert_eq!(ids(cx), original);
        assert_eq!(surface(cx).expect("drawn part").size.width, px(20.));
        focus(cx);
        assert!(focused(cx));

        set_visible(cx, false);
        assert_eq!(ids(cx), original);
        assert_eq!(surface(cx), None);
        assert!(!focused(cx));
        focus(cx);
        assert!(!focused(cx));

        rows[0].update(cx, |row, cx| {
            row.label = "a revised".into();
            let owner = cx.entity_id();
            row.parts.update(cx, |parts, _| parts.publish(owner, row.label.clone()));
            cx.notify();
        });
        cx.run_until_parked();
        assert_eq!(label_order(cx), ["a revised", "b"]);
        assert_eq!(ids(cx), original);
        set_visible(cx, true);
        assert_eq!(ids(cx), original);
        assert!(surface(cx).is_some());
        set_visible(cx, false);
        window
            .update(cx, |list, _, cx| {
                list.rows.reverse();
                cx.notify();
            })
            .unwrap();
        cx.run_until_parked();
        assert_eq!(ids(cx), [original[1].clone(), original[0].clone()]);
        window
            .update(cx, |list, _, cx| {
                list.rows.pop();
                cx.notify();
            })
            .unwrap();
        cx.run_until_parked();
        assert_eq!(ids(cx), [original[1].clone()]);
        assert!(!parts.read_with(cx, |parts, _| parts.holds(owner)));
        assert_eq!(surface(cx), None);
    }
}
