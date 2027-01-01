//! Native GPUI `text-control` tests: official Base Input & Textarea, authoring-native-controls
//! Single & Multi, controlled/uncontrolled ownership, IME composition deferral without reverting
//! accepted candidates, `readOnly`/`disabled` gating, `maxLength`, `resetValue`, and AccessKit.

use generated_gpui_consumer::{
    official_input::{
        ContextScope as InputScope, Part as OfficialInput, PartProps as InputProps,
        PartSignal as InputSignal,
    },
    official_textarea::{
        ContextScope as TextareaScope, Part as OfficialTextarea, PartProps as TextareaProps,
        PartSignal as TextareaSignal,
    },
    text_multi::{Multi, MultiProps, MultiSignal},
    text_single::{Single, SingleProps, SingleSignal},
};
use gpui::{
    div, prelude::*, Entity, EntityInputHandler, FocusHandle, Render, TestAppContext,
    TextInputAction, VisualTestContext, Window,
};
use proto_ui_gpui_support::text_control::{ProtoTextConfig, ProtoTextControl, ProtoTextEditFacts};
use serde_json::Value;
use std::{cell::RefCell, rc::Rc};

struct Host<V>(Entity<V>);
impl<V: Render> Render for Host<V> {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

pub(super) fn find_a11y_node(ui: &mut VisualTestContext, role: &str) -> Value {
    ui.run_until_parked();
    let raw = ui
        .update(|window, _| window.debug_a11y_tree_json())
        .expect("a11y tree");
    let tree: Value = serde_json::from_str(&raw).unwrap();
    tree["nodes"]
        .as_object()
        .unwrap()
        .values()
        .map(|node| node["aria"].clone())
        .find(|aria| aria["role"] == role)
        .unwrap_or_else(|| panic!("missing role {role} in {tree}"))
}

#[gpui::test]
fn uncontrolled_input_edits_blur_change_and_reset_value(cx: &mut TestAppContext) {
    use proto_ui_gpui_support::text_control::{TextInputHints, TextInputHost};
    struct Seen(RefCell<Option<TextInputHints>>);
    impl gpui::Global for Seen {}
    cx.update(|app| {
        app.set_global(Seen(RefCell::new(None)));
        app.set_global(TextInputHost {
            resolve_text: |_, _, id| match id {
                "title" => Some("User".into()),
                "detail" => Some("Account".into()),
                _ => None,
            },
            configure: |_, app, _, hints| {
                *app.global::<Seen>().0.borrow_mut() = Some(hints.clone());
            },
        });
    });
    let props = InputProps {
        name: Some(Some("owner".into())),
        autoComplete: Some(Some("username".into())),
        inputMode: Some(Some("email".into())),
        labelledBy: Some(Some("title".into())),
        describedBy: Some(Some("detail".into())),
        defaultValue: Some(Some("seed".into())),
        placeholder: Some(Some("Type here".into())),
        maxLength: Some(Some(8.0)),
        ariaLabel: Some(Some("Username".into())),
        ..Default::default()
    };
    let input = cx
        .update(|app| OfficialInput::mount(props.clone(), &InputScope::default(), app))
        .ok()
        .unwrap();
    let window = cx.add_window({
        let input = input.clone();
        move |_, _| Host(input)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let events: Rc<RefCell<Vec<(String, String)>>> = Rc::default();
    let log = events.clone();
    let _sub = ui.cx.update(|app| {
        app.subscribe(&input, move |_, ev: &InputSignal, _| match ev {
            InputSignal::valueChange(f) => log
                .borrow_mut()
                .push(("valueChange".into(), f.value.clone())),
            InputSignal::change(f) => log.borrow_mut().push(("change".into(), f.value.clone())),
            _ => {}
        })
    });

    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "seed"));

    ui.simulate_click(
        gpui::point(gpui::px(1.), gpui::px(2.)),
        gpui::Modifiers::default(),
    );
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert!(v.projection().focused()));
    let named = find_a11y_node(&mut ui, "TextInput");
    assert_eq!(named["label"], "User");
    assert_eq!(named["description"], "Account");
    ui.cx.update(|app| {
        let hints = app.global::<Seen>().0.borrow().clone().unwrap();
        assert_eq!(
            (
                hints.name.as_str(),
                hints.auto_complete.as_str(),
                hints.input_mode.as_str()
            ),
            ("owner", "username", "email")
        );
    });
    ui.simulate_keystrokes("end");
    ui.run_until_parked();
    ui.simulate_input("!");
    ui.run_until_parked();

    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "seed!"));
    assert_eq!(&*events.borrow(), &[("valueChange".into(), "seed!".into())]);

    // Updating defaultValue must NOT reset an edited uncontrolled value (C-TEXT-CONTROL-0001-B).
    input.update(&mut ui, |v, cx| {
        v.set_props(
            InputProps {
                value: Some("late-owner".into()),
                defaultValue: Some(Some("next-default".into())),
                labelledBy: None,
                describedBy: None,
                ..props.clone()
            },
            cx,
        );
    });
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "seed!"));

    // Blur commits `change`.
    ui.update(|window, cx| window.blur(cx));
    ui.run_until_parked();
    assert_eq!(
        &*events.borrow(),
        &[
            ("valueChange".into(), "seed!".into()),
            ("change".into(), "seed!".into()),
        ]
    );

    // Check AccessKit node reports TextInput role, value, placeholder, label.
    let node = find_a11y_node(&mut ui, "TextInput");
    assert_eq!(node["value"], "seed!");
    assert_eq!(node["placeholder"], "Type here");
    assert_eq!(node["label"], "Username");

    // resetValue(None) adopts latest defaultValue, returns true, emits no valueChange/change.
    let before_count = events.borrow().len();
    let accepted = input.update(&mut ui, |v, cx| v.actions(cx).resetValue(None));
    ui.run_until_parked();
    assert!(accepted);
    input.read_with(&ui, |v, _| {
        assert_eq!(v.projection().value(), "next-default")
    });
    assert_eq!(events.borrow().len(), before_count);

    // resetValue(Some(...)) canonicalizes CR/LF and strips LF in single-line mode.
    let accepted = input.update(&mut ui, |v, cx| {
        v.actions(cx).resetValue(Some("line1\r\nline2".into()))
    });
    ui.run_until_parked();
    assert!(accepted);
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "line1line2"));
}

#[gpui::test]
fn controlled_input_restores_rejected_edits_and_accepts_owner_updates(cx: &mut TestAppContext) {
    let base_props = InputProps {
        value: Some("fixed".into()),
        ..Default::default()
    };
    let input = cx
        .update(|app| OfficialInput::mount(base_props.clone(), &InputScope::default(), app))
        .ok()
        .unwrap();
    let window = cx.add_window({
        let input = input.clone();
        move |_, _| Host(input)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let accept_edits = Rc::new(RefCell::new(false));
    let proposals: Rc<RefCell<Vec<String>>> = Rc::default();
    let accept_flag = accept_edits.clone();
    let proposals_log = proposals.clone();
    let props_for_sub = base_props.clone();
    let _sub = ui.cx.update(|app| {
        app.subscribe(&input, move |entity, ev: &InputSignal, app| {
            if let InputSignal::valueChange(f) = ev {
                proposals_log.borrow_mut().push(f.value.clone());
                if *accept_flag.borrow() {
                    let accepted_val = f.value.clone();
                    let next = InputProps {
                        value: Some(accepted_val),
                        ..props_for_sub.clone()
                    };
                    entity.update(app, |v, cx| {
                        v.set_props(next, cx);
                    });
                }
            }
        })
    });

    ui.update(|window, cx| {
        input.update(cx, |v, cx| v.actions(cx).focusSelf(window));
    });
    ui.run_until_parked();

    // Rejected edit: proposal emitted, editor restores to owner truth "fixed".
    ui.simulate_input("x");
    ui.run_until_parked();
    assert_eq!(&*proposals.borrow(), &["fixedx"]);
    let node = find_a11y_node(&mut ui, "TextInput");
    assert_eq!(node["value"], "fixed");
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "fixed"));

    // Accepted edit: subscriber updates props.value, editor keeps "fixed!".
    *accept_edits.borrow_mut() = true;
    ui.simulate_input("!");
    ui.run_until_parked();
    assert_eq!(&*proposals.borrow(), &["fixedx", "fixed!"]);
    let node = find_a11y_node(&mut ui, "TextInput");
    assert_eq!(node["value"], "fixed!");
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "fixed!"));

    // 省略后续 value 仍须保留挂载时确定的受控模式和最近的所有者值。
    input.update(&mut ui, |v, cx| v.set_props(InputProps::default(), cx));
    ui.run_until_parked();
    assert_eq!(find_a11y_node(&mut ui, "TextInput")["value"], "fixed!");

    // Controlled resetValue retains owner truth and returns false.
    let accepted = input.update(&mut ui, |v, cx| {
        v.actions(cx).resetValue(Some("ignored".into()))
    });
    ui.run_until_parked();
    assert!(!accepted);
    let node = find_a11y_node(&mut ui, "TextInput");
    assert_eq!(node["value"], "fixed!");
}

#[gpui::test]
fn read_only_disabled_and_max_length_gating(cx: &mut TestAppContext) {
    // 1. maxLength = 0 must block all user insertions; negative/NaN must be dropped (unlimited).
    let zero_props = InputProps {
        defaultValue: Some(Some("".into())),
        maxLength: Some(Some(0.0)),
        ..Default::default()
    };
    let input = cx
        .update(|app| OfficialInput::mount(zero_props.clone(), &InputScope::default(), app))
        .ok()
        .unwrap();
    let window = cx.add_window({
        let input = input.clone();
        move |_, _| Host(input)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    ui.update(|window, cx| {
        input.update(cx, |v, cx| v.actions(cx).focusSelf(window));
    });
    ui.run_until_parked();
    ui.simulate_input("a");
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), ""));

    // Drop maxLength with -1 -> typing succeeds.
    input.update(&mut ui, |v, cx| {
        v.set_props(
            InputProps {
                maxLength: Some(Some(-1.0)),
                ..zero_props.clone()
            },
            cx,
        );
    });
    ui.run_until_parked();
    ui.simulate_input("ok");
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "ok"));

    // 2. readOnly blocks edits (typing & backspace) while keeping AccessKit read_only.
    input.update(&mut ui, |v, cx| {
        v.set_props(
            InputProps {
                readOnly: Some(Some(true)),
                maxLength: Some(Some(-1.0)),
                ..zero_props.clone()
            },
            cx,
        );
    });
    ui.run_until_parked();
    ui.simulate_input("!");
    ui.simulate_keystrokes("backspace");
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "ok"));
    input.read_with(&ui, |v, _| assert!(v.projection().readOnly()));

    // 3. disabled blurs focus and blocks edits.
    input.update(&mut ui, |v, cx| {
        v.set_props(
            InputProps {
                disabled: Some(Some(true)),
                readOnly: Some(Some(false)),
                maxLength: Some(Some(-1.0)),
                ..zero_props.clone()
            },
            cx,
        );
    });
    ui.run_until_parked();
    ui.simulate_input("z");
    ui.run_until_parked();
    input.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "ok"));
    input.read_with(&ui, |v, _| {
        assert!(v.projection().disabled());
        assert!(!v.projection().focused());
    });
}

#[gpui::test]
fn multiline_textarea_preserves_newlines_and_reports_multiline_role(cx: &mut TestAppContext) {
    let props = TextareaProps {
        defaultValue: Some(Some("first".into())),
        rows: Some(Some(4.0)),
        ..Default::default()
    };
    let textarea = cx
        .update(|app| OfficialTextarea::mount(props.clone(), &TextareaScope::default(), app))
        .ok()
        .unwrap();
    let window = cx.add_window({
        let textarea = textarea.clone();
        move |_, _| Host(textarea)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let values: Rc<RefCell<Vec<String>>> = Rc::default();
    let log = values.clone();
    let _sub = ui.cx.update(|app| {
        app.subscribe(&textarea, move |_, ev: &TextareaSignal, _| {
            if let TextareaSignal::valueChange(f) = ev {
                log.borrow_mut().push(f.value.clone());
            }
        })
    });

    ui.update(|window, cx| {
        textarea.update(cx, |v, cx| v.actions(cx).focusSelf(window));
    });
    ui.run_until_parked();
    ui.simulate_keystrokes("enter");
    ui.simulate_input("second");
    ui.run_until_parked();

    textarea.read_with(&ui, |v, _| {
        assert_eq!(v.projection().value(), "first\nsecond")
    });
    let node = find_a11y_node(&mut ui, "MultilineTextInput");
    assert_eq!(node["value"], "first\nsecond");

    // resetValue preserves LF in multiline mode.
    let accepted = textarea.update(&mut ui, |v, cx| {
        v.actions(cx).resetValue(Some("a\r\nb".into()))
    });
    ui.run_until_parked();
    assert!(accepted);
    textarea.read_with(&ui, |v, _| assert_eq!(v.projection().value(), "a\nb"));
}

#[gpui::test]
fn authoring_native_controls_single_and_multi_report_text_edit_facts(cx: &mut TestAppContext) {
    let single = cx.new(|cx| Single::new(SingleProps::default(), cx));
    let multi = cx.new(|cx| Multi::new(MultiProps::default(), cx));
    let window = cx.add_window({
        let single = single.clone();
        move |_, _| Host(single)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let facts_log: Rc<RefCell<Vec<(String, String, bool, Option<(f64, f64, String)>)>>> =
        Rc::default();
    let log = facts_log.clone();
    let _sub = ui.cx.update(|app| {
        app.subscribe(&single, move |_, ev: &SingleSignal, _| {
            let SingleSignal::edited(f) = ev;
            let sel = f
                .selection
                .as_some()
                .map(|s| (s.value.start, s.value.end, s.value.direction.clone()));
            log.borrow_mut()
                .push((f.r#type.clone(), f.value.clone(), f.composing, sel));
        })
    });

    ui.update(|window, cx| {
        single.update(cx, |v, cx| v.actions(cx).focusSelf(window));
    });
    ui.run_until_parked();
    ui.simulate_input("!");
    ui.simulate_keystrokes("shift-left");
    ui.run_until_parked();

    let recorded = facts_log.borrow();
    assert_eq!(recorded.len(), 3);
    // The focus says where the caret stands.
    assert_eq!(recorded[0].0, "selectionChange");
    assert_eq!(recorded[0].3, Some((7.0, 7.0, "none".into())));
    assert_eq!(recorded[1].0, "input");
    assert_eq!(recorded[1].1, "initial!");
    assert!(!recorded[1].2);
    assert_eq!(recorded[1].3, Some((8.0, 8.0, "none".into())));
    assert_eq!(recorded[2].0, "selectionChange");
    assert_eq!(recorded[2].3, Some((7.0, 8.0, "backward".into())));

    drop(recorded);
    let mut select = |anchor: f64, focus: f64| {
        let accepted = single.update(&mut ui, |v, cx| v.actions(cx).select(anchor, focus));
        ui.run_until_parked();
        accepted
    };
    assert!(select(5.0, 1.0));
    assert!(
        select(5.0, 1.0),
        "the same range is held and not reported again"
    );
    assert!(!select(-1.0, 2.0) && !select(0.5, 2.0) && !select(0.0, f64::NAN));
    assert_eq!(facts_log.borrow().len(), 4);
    let last = facts_log.borrow().last().cloned().unwrap();
    assert_eq!(
        (last.0.as_str(), last.1.as_str()),
        ("selectionChange", "initial!")
    );
    assert_eq!(last.3, Some((1.0, 5.0, "backward".into())));
    assert!(select(0.0, 99.0));
    ui.simulate_input("x");
    ui.run_until_parked();
    assert_eq!(facts_log.borrow().last().unwrap().1, "x");
    let multi_sub_ok = Rc::new(RefCell::new(false));
    let flag = multi_sub_ok.clone();
    let _msub = ui.cx.update(|app| {
        app.subscribe(&multi, move |_, _: &MultiSignal, _| {
            *flag.borrow_mut() = true;
        })
    });
    multi.update(&mut ui, |v, cx| {
        v.actions(cx).rename("-field".into());
    });
    let second = ui.cx.add_window(move |_, _| Host(multi.clone()));
    let mut second_ui = VisualTestContext::from_window(second.into(), &mut ui.cx);
    second_ui.update(|window, _| window.activate_window());
    second_ui.run_until_parked();
    second_ui.simulate_click(
        gpui::point(gpui::px(1.), gpui::px(2.)),
        gpui::Modifiers::default(),
    );
    second_ui.simulate_input("abc");
    second_ui.run_until_parked();
    assert!(*multi_sub_ok.borrow());
}

#[gpui::test]
fn pointer_undo_and_assistive_technology_reach_the_selection(cx: &mut TestAppContext) {
    use gpui::{point, px, Modifiers, MouseButton};
    let props = InputProps {
        defaultValue: Some(Some("one two three".into())),
        ariaLabel: Some(Some("Words".into())),
        ..Default::default()
    };
    let input = cx
        .update(|app| OfficialInput::mount(props, &InputScope::default(), app))
        .ok()
        .unwrap();
    let window = cx.add_window({
        let input = input.clone();
        move |_, _| Host(input)
    });
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    let press = |ui: &mut VisualTestContext, x: f32, click_count: usize| {
        ui.simulate_event(gpui::MouseDownEvent {
            position: point(px(x), px(4.)),
            modifiers: Modifiers::default(),
            button: MouseButton::Left,
            click_count,
            first_mouse: false,
        });
        ui.run_until_parked();
    };
    let selection = |ui: &mut VisualTestContext| {
        let tree = ui
            .update(|window, _| window.debug_a11y_tree_json())
            .unwrap();
        assert!(
            tree.contains("one two three"),
            "the text run is missing in {tree}"
        );
        ui.simulate_keystrokes("ctrl-c");
        ui.update(|_, cx| cx.read_from_clipboard().and_then(|item| item.text()))
            .unwrap_or_default()
    };

    // A drag that starts before the text and ends past it takes it all.
    press(&mut ui, 0., 1);
    ui.simulate_mouse_move(
        point(px(900.), px(4.)),
        MouseButton::Left,
        Modifiers::default(),
    );
    assert_eq!(selection(&mut ui), "one two three");
    ui.simulate_mouse_up(
        point(px(900.), px(4.)),
        MouseButton::Left,
        Modifiers::default(),
    );
    ui.simulate_mouse_move(point(px(0.), px(4.)), None, Modifiers::default());
    assert_eq!(selection(&mut ui), "one two three");

    press(&mut ui, 1., 2);
    assert_eq!(selection(&mut ui), "one");
    ui.simulate_input("1");
    ui.simulate_input("2");
    ui.run_until_parked();
    assert_eq!(
        input.read_with(&ui, |input, _| input.projection().value().to_owned()),
        "12 two three"
    );
    // What was typed over the selection is one step.
    ui.simulate_keystrokes("ctrl-z");
    let value = |ui: &mut VisualTestContext| {
        input.read_with(ui, |input, _| input.projection().value().to_owned())
    };
    assert_eq!(value(&mut ui), "one two three");

    let word = if cfg!(target_os = "macos") {
        "alt"
    } else {
        "ctrl"
    };
    ui.simulate_keystrokes(&format!("end {word}-shift-left"));
    assert_eq!(selection(&mut ui), "three");
    ui.simulate_keystrokes(&format!("{word}-left {word}-backspace"));
    assert_eq!(value(&mut ui), "two three");
    ui.simulate_keystrokes(&format!("{word}-right {word}-delete"));
    assert_eq!(value(&mut ui), "two");
}

struct ImeHarness {
    focus: FocusHandle,
    control: ProtoTextControl,
    owner_value: String,
    accept_on_commit: bool,
    events: Rc<RefCell<Vec<ProtoTextEditFacts>>>,
}

impl ImeHarness {
    fn on_edit(&mut self, cx: &mut Context<Self>, facts: ProtoTextEditFacts) {
        self.events.borrow_mut().push(facts.clone());
        if self.accept_on_commit && !facts.composing && facts.kind == "input" {
            self.owner_value = facts.value.clone();
            self.control.sync(self.config(), cx);
        } else if facts.kind == "compositionStart" {
            // Simulate unrelated owner prop sync during active composition with unchanged value.
            self.control.sync(self.config(), cx);
        }
    }

    fn config(&self) -> ProtoTextConfig {
        ProtoTextConfig {
            multiline: false,
            value: Some(self.owner_value.clone()),
            enter_key_hint: "search".into(),
            ..Default::default()
        }
    }
}

impl Render for ImeHarness {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.control.sync(self.config(), cx);
        div()
            .size_full()
            .track_focus(&self.focus)
            .child(self.control.element(&self.focus))
    }
}

#[gpui::test]
fn controlled_ime_composition_defers_and_never_reverts_accepted_candidates(
    cx: &mut TestAppContext,
) {
    let events: Rc<RefCell<Vec<ProtoTextEditFacts>>> = Rc::default();
    let window = cx.add_window({
        let events = events.clone();
        move |_, cx| {
            let focus = cx.focus_handle().tab_stop(true);
            let config = ProtoTextConfig {
                multiline: false,
                value: Some("a".into()),
                enter_key_hint: "search".into(),
                ..Default::default()
            };
            let control =
                ProtoTextControl::new(config, cx.weak_entity(), Some(ImeHarness::on_edit), cx);
            ImeHarness {
                focus,
                control,
                owner_value: "a".into(),
                accept_on_commit: true,
                events,
            }
        }
    });
    let harness = window.root(cx).unwrap();
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    ui.run_until_parked();

    let state_entity = harness.read_with(&ui, |h, _| h.control.entity().clone());
    let focus = harness.read_with(&ui, |h, _| h.focus.clone());
    ui.update(|window, cx| window.focus(&focus, cx));
    ui.run_until_parked();

    // Verify enterKeyHint maps to TextInputAction::Search on GPUI TextInputConfiguration.
    ui.update(|window, cx| {
        let cfg = state_entity.update(cx, |s, cx| s.text_input_configuration(window, cx));
        assert_eq!(cfg.input_action, TextInputAction::Search);
    });

    // 1. Begin IME composition: "a" -> "ani" (owner sync with unchanged "a" during composition must NOT overwrite!).
    ui.update(|window, cx| {
        state_entity.update(cx, |s, cx| {
            s.replace_and_mark_text_in_range(None, "ni", None, window, cx);
        });
    });
    ui.run_until_parked();
    assert_eq!(harness.read_with(&ui, |h, _| h.control.text()), "ani");
    ui.update(|window, cx| {
        let marked = state_entity.update(cx, |s, cx| s.marked_text_range(window, cx));
        assert_eq!(marked, Some(1..3));
    });

    // 2. Update IME candidate: "ani" -> "a你".
    ui.update(|window, cx| {
        state_entity.update(cx, |s, cx| {
            s.replace_and_mark_text_in_range(None, "你", None, window, cx);
        });
    });
    ui.run_until_parked();
    assert_eq!(harness.read_with(&ui, |h, _| h.control.text()), "a你");

    // 3. Commit IME candidate: "a你" -> "a你好". Owner accepts via sync -> MUST NEVER revert!
    ui.update(|window, cx| {
        state_entity.update(cx, |s, cx| {
            s.replace_text_in_range(None, "你好", window, cx);
        });
    });
    ui.run_until_parked();
    assert_eq!(harness.read_with(&ui, |h, _| h.control.text()), "a你好");

    // 4. Reject a subsequent IME composition: owner refuses -> MUST restore to "a你好" after commit.
    harness.update(&mut ui, |h, _| h.accept_on_commit = false);
    ui.update(|window, cx| {
        state_entity.update(cx, |s, cx| {
            s.replace_and_mark_text_in_range(None, "x", None, window, cx);
        });
    });
    ui.run_until_parked();
    assert_eq!(harness.read_with(&ui, |h, _| h.control.text()), "a你好x");
    ui.update(|window, cx| {
        state_entity.update(cx, |s, cx| {
            s.replace_text_in_range(None, "xy", window, cx);
        });
    });
    ui.run_until_parked();
    assert_eq!(harness.read_with(&ui, |h, _| h.control.text()), "a你好");

    // Verify canonical event sequence includes compositionStart, compositionUpdate, compositionEnd, input.
    let kinds: Vec<&'static str> = events.borrow().iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"compositionStart"));
    assert!(kinds.contains(&"compositionUpdate"));
    assert!(kinds.contains(&"compositionEnd"));
    assert!(kinds.contains(&"input"));
}
