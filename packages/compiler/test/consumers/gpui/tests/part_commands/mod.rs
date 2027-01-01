//! What one part of a family asks another part to do: an action with arguments, and the focus.
//! The owner and its choices run once from separate modules and once from a single module.

use gpui::{
    AnyView, Context, Entity, IntoElement, TestAppContext, VisualTestContext, Window, div,
    prelude::*,
};
use std::{cell::RefCell, rc::Rc};

struct Surface(AnyView);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().child(self.0.clone())
    }
}

macro_rules! part_commands {
    ($name:ident, $group:ident, $choice:ident, $within:expr) => {
        mod $name {
            use super::*;
            use generated_gpui_consumer::part_commands::{
                $choice::{self as choice, Choice, ChoiceProps, ChoiceSignal},
                $group::{self as group, Group, GroupProps},
            };

            type Shown = Rc<RefCell<Vec<Entity<Choice>>>>;

            /// The owner in a window, with one choice for each label.
            fn shown<'a>(
                cx: &'a mut TestAppContext,
                labels: &[(&str, bool)],
            ) -> (Entity<Group>, Shown, VisualTestContext) {
                let within: fn(&group::ContextScope) -> choice::ContextScope = $within;
                let scope = group::ContextScope::default();
                let owner = cx
                    .update(|app| Group::mount(GroupProps::new(), &scope, app))
                    .ok()
                    .unwrap();
                let scope = owner.read_with(cx, |owner, _| within(&owner.child_scope()));
                let choices: Vec<_> = labels
                    .iter()
                    .map(|(label, disabled)| {
                        let props = ChoiceProps {
                            label: (*label).into(),
                            disabled: *disabled,
                        };
                        cx.update(|app| Choice::mount(props, &scope, app))
                            .ok()
                            .unwrap()
                    })
                    .collect();
                let shown: Shown = Rc::new(RefCell::new(choices));
                let drawn = shown.clone();
                owner.update(cx, |owner, cx| {
                    let draw = move |_: &mut Window, _: &mut gpui::App| {
                        div().children(drawn.borrow().clone()).into_any_element()
                    };
                    owner.set_content(draw, cx)
                });
                let view = owner.clone();
                let window = cx.add_window(|_, _| Surface(view.into()));
                let mut ui = VisualTestContext::from_window(window.into(), cx);
                ui.update(|window, _| window.activate_window());
                ui.run_until_parked();
                (owner, shown, ui)
            }

            fn marks(ui: &VisualTestContext, shown: &Shown) -> Vec<f64> {
                let read = |choice: &Entity<Choice>| {
                    choice.read_with(ui, |choice, _| choice.projection().marks())
                };
                shown.borrow().iter().map(read).collect()
            }

            fn focus(ui: &mut VisualTestContext, choice: &Entity<Choice>) {
                ui.update(|window, app| {
                    choice.update(app, |choice, cx| choice.actions(cx).focusSelf(window))
                });
                ui.run_until_parked();
            }

            /// The labels in the order in which a key press reaches them.
            fn walk(ui: &mut VisualTestContext, owner: &Entity<Group>, key: &str) -> String {
                ui.simulate_keystrokes(key);
                ui.run_until_parked();
                owner.read_with(ui, |owner, _| owner.projection().active().into())
            }

            #[gpui::test]
            fn a_key_reaches_the_owner_which_marks_and_focuses_the_next_choice(
                cx: &mut TestAppContext,
            ) {
                let labels = [("a", false), ("b", true), ("c", false), ("d", false)];
                let (owner, shown, mut ui) = shown(cx, &labels);
                let first = shown.borrow()[0].clone();
                focus(&mut ui, &first);
                assert_eq!(
                    walk(&mut ui, &owner, "right"),
                    "c",
                    "it skips the disabled one"
                );
                assert_eq!(marks(&ui, &shown), [0., 0., 1., 0.]);
                // The next key goes to the choice that has the focus now.
                drop(first);
                let removed = shown.borrow_mut().remove(0);
                drop(removed);
                owner.update(&mut ui, |_, cx| cx.notify());
                ui.run_until_parked();
                assert_eq!(walk(&mut ui, &owner, "right"), "d");
                assert_eq!(marks(&ui, &shown), [0., 1., 1.]);
                assert_eq!(walk(&mut ui, &owner, "right"), "c", "it wraps");
                assert_eq!(marks(&ui, &shown), [0., 2., 1.]);
            }

            #[gpui::test]
            fn a_command_follows_the_event_before_it_and_skips_a_disabled_focus(
                cx: &mut TestAppContext,
            ) {
                let (_owner, shown, mut ui) = shown(cx, &[("a", true), ("b", false)]);
                let (first, second) = (shown.borrow()[0].clone(), shown.borrow()[1].clone());
                focus(&mut ui, &second);
                let seen = Rc::new(RefCell::new(Vec::new()));
                let (events, target) = (seen.clone(), first.clone());
                let _watch = ui.update(|_, app| {
                    app.subscribe(&second, move |_, _: &ChoiceSignal, app| {
                        events
                            .borrow_mut()
                            .push(target.read(app).projection().marks());
                    })
                });
                second.update(&mut ui, |choice, cx| {
                    choice.actions(cx).visit();
                    choice.actions(cx).visit();
                });
                ui.run_until_parked();
                assert_eq!(*seen.borrow(), [0., 1.], "each event, then its command");
                assert_eq!(marks(&ui, &shown), [2., 0.]);
                // The disabled choice takes the action and leaves the focus where it is.
                ui.update(|window, app| {
                    assert!(window.focused(app).is_some());
                });
                assert_eq!(walk(&mut ui, &_owner, "end"), "b");
                assert_eq!(marks(&ui, &shown), [2., 1.]);
            }

            #[gpui::test]
            fn a_choice_takes_the_focus_itself_unless_it_is_disabled(cx: &mut TestAppContext) {
                let (_owner, shown, mut ui) = shown(cx, &[("a", false), ("b", true), ("c", false)]);
                let mut take = |index: usize| {
                    let choice = shown.borrow()[index].clone();
                    choice.update(&mut ui, |choice, cx| {
                        choice.actions(cx).take();
                    });
                    ui.run_until_parked();
                    ui.update(|window, app| window.focused(app).expect("a choice has the focus"))
                };
                let first = take(0);
                assert_eq!(take(1), first);
                assert_ne!(take(2), first);
            }

            #[gpui::test]
            fn a_part_that_retires_first_neither_asks_nor_answers(cx: &mut TestAppContext) {
                for leaves in [1, 0] {
                    let (_owner, shown, mut ui) = shown(cx, &[("a", false), ("b", false)]);
                    let from = shown.borrow()[1].downgrade();
                    let left = shown.borrow()[leaves].downgrade();
                    let dropped = shown.clone();
                    let _watch = ui.update(|_, app| {
                        let choice = from.upgrade().unwrap();
                        app.subscribe(&choice, move |_, _: &ChoiceSignal, _| {
                            let left = dropped.borrow_mut().remove(leaves);
                            drop(left);
                        })
                    });
                    // The handle that starts the visit is gone when the queue runs.
                    ui.update(|_, app| {
                        from.update(app, |choice, cx| {
                            choice.actions(cx).visit();
                        })
                        .unwrap();
                    });
                    ui.run_until_parked();
                    assert!(left.upgrade().is_none(), "it retired");
                    assert_eq!(marks(&ui, &shown), [0.], "{leaves} left");
                }
            }

            #[gpui::test]
            fn a_request_brings_back_the_value_of_the_action_or_says_that_the_part_was_gone(
                cx: &mut TestAppContext,
            ) {
                let (owner, shown, mut ui) = shown(cx, &[("a", false), ("b", false)]);
                // A part that leaves also moves the choice, so the answer is one of several values.
                let seen = Rc::new(RefCell::new(Vec::new()));
                let log = seen.clone();
                let _seen = ui.update(|_, app| {
                    app.observe(&owner, move |owner, app| {
                        log.borrow_mut()
                            .push(owner.read(app).projection().active().to_owned());
                    })
                });
                for (label, leaves, answer) in [
                    ("absent", false, "declined"),
                    ("a", false, "accepted"),
                    ("absent", true, "invalid"),
                ] {
                    ui.update(|_, app| {
                        owner.update(app, |owner, cx| {
                            owner.actions(cx).probe(label.into());
                        });
                        assert!(!seen.borrow().iter().any(|at| at == answer), "not yet");
                        // The part is gone when its turn comes.
                        let left = leaves.then(|| shown.borrow_mut().remove(0));
                        drop(left);
                    });
                    ui.run_until_parked();
                    assert!(
                        seen.borrow().iter().any(|at| at == answer),
                        "{answer}: {seen:?}"
                    );
                }
            }
        }
    };
}

part_commands!(separate_modules, group_part, choice_part, |scope| {
    choice::ContextScope::default().with_shared(scope.shared())
});
part_commands!(one_module, selector, selector, Clone::clone);
