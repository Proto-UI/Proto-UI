//! Root capabilities bound to native GPUI facilities: accessible roles, state and activation.

use generated_gpui_consumer::host_bindings::{
    async_region::{AsyncRegion, AsyncRegionProps},
    busy_panel::{BusyPanel, BusyPanelProps},
    choice::{Choice, ChoiceProps, ContextScope},
    guarded_listbox::{GuardedListbox, GuardedListboxProps},
    plain_press::{PlainPress, PlainPressProps},
    popup::{self, Popup},
    press_facts::PressFacts,
    press_watch::PressWatch,
    region::{Region, RegionProps},
    sheet::{Sheet, SheetProps},
    shortcut::Shortcut,
};
use generated_gpui_consumer::official::{live_region, separator, skeleton};
use gpui::{
    accesskit, div, point, prelude::*, px, AnyView, Element, Entity, KeyDownEvent, KeyUpEvent, Keystroke, Modifiers,
    MouseButton, Overflow, PlatformInput, ScrollDelta, ScrollEvent, TestAppContext,
    VisualTestContext, Window,
};

/// The node GPUI would push for this frame's root element.
fn accessible(element: impl IntoElement) -> accesskit::Node {
    let element = element.into_element();
    let mut node = accesskit::Node::new(element.a11y_role().expect("the root reports a role"));
    element.write_a11y_info(&mut node);
    node
}

struct Surface(AnyView);
impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone())
    }
}

#[gpui::test]
fn busy_state_reaches_the_accessibility_node_of_a_named_and_an_unnamed_root(cx: &mut TestAppContext) {
    let props = |loading| AsyncRegionProps { label: "Results".into(), loading };
    let window = cx.add_window(|_, _| AsyncRegion::new(props(false)));
    let region = |cx: &mut TestAppContext| {
        window.update(cx, |view, window, cx| accessible(view.render(window, cx))).unwrap()
    };
    let idle = region(cx);
    assert_eq!((idle.role(), idle.label()), (accesskit::Role::Region, Some("Results")));
    assert!(!idle.is_busy());
    window.update(cx, |view, _, cx| view.set_props(props(true), cx)).unwrap();
    assert!(region(cx).is_busy());
    window.update(cx, |view, _, cx| view.set_props(props(false), cx)).unwrap();
    assert!(!region(cx).is_busy());

    // GPUI reports no node without a role, so an unnamed root is a group.
    let panel = cx.add_window(|_, _| BusyPanel::new(BusyPanelProps { loading: true }));
    let node = panel.update(cx, |view, window, cx| accessible(view.render(window, cx))).unwrap();
    assert_eq!(node.role(), accesskit::Role::Group);
    assert!(node.is_busy());
}

#[gpui::test]
fn conditional_multiselection_updates_the_generated_listbox_node(cx: &mut TestAppContext) {
    let props = |enabled, value| GuardedListboxProps { enabled, value, label: "Options".into() };
    let window = cx.add_window(|_, _| GuardedListbox::new(props(false, false)));
    // AccessKit represents this particular fact as a boolean flag: a fresh
    // node cannot distinguish absence from explicitly clearing the flag.
    for (enabled, value, expected) in [
        (false, false, false),
        (true, false, false),
        (true, true, true),
        (false, true, false),
        (false, false, false),
        (true, false, false),
        (true, true, true),
        (false, true, false),
    ] {
        window.update(cx, |view, _, cx| view.set_props(props(enabled, value), cx)).unwrap();
        let node = window.update(cx, |view, window, cx| accessible(view.render(window, cx))).unwrap();
        assert_eq!((node.role(), node.label()), (accesskit::Role::ListBox, Some("Options")));
        assert_eq!(node.is_multiselectable(), expected);
    }
}

#[test]
fn conditional_multiselection_preserves_an_inner_contribution_only_while_absent() {
    use proto_ui_gpui_support::{accessible_multi_selectable, accessible_multi_selectable_when};
    for (outer_enabled, outer_value, inner_value, expected) in [
        (false, false, true, true),
        (false, true, false, false),
        (true, false, true, false),
        (true, true, false, true),
    ] {
        let inner = accessible_multi_selectable(div(), inner_value);
        let outer = accessible_multi_selectable_when(inner, outer_value, outer_enabled);
        let mut node = accesskit::Node::new(accesskit::Role::ListBox);
        outer.write_a11y_info(&mut node);
        assert_eq!(node.is_multiselectable(), expected);
    }
}

#[gpui::test]
fn accessible_activation_toggles_a_named_checkbox_until_it_is_disabled(cx: &mut TestAppContext) {
    let props = |disabled| ChoiceProps { label: "Remember me".into(), disabled };
    let choice = cx.update(|app| Choice::mount(props(false), &ContextScope::default(), app)).unwrap();
    let window = cx.add_window(|_, _| Surface(choice.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let check = |ui: &mut VisualTestContext, toggled, disabled: bool| {
        ui.run_until_parked();
        let node = ui.update(|window, app| {
            choice.update(app, |view, cx| accessible(view.render(window, cx)))
        });
        assert_eq!((node.role(), node.label()), (accesskit::Role::CheckBox, Some("Remember me")));
        assert_eq!((node.toggled(), node.is_disabled()), (Some(toggled), disabled));
        // Assistive technology activates through the click GPUI replays for this action.
        assert_eq!(node.supports_action(accesskit::Action::Click), !disabled);
    };
    let click = |ui: &mut VisualTestContext| {
        let inside = point(px(5.), px(5.));
        ui.simulate_mouse_move(inside, None, Modifiers::default());
        ui.simulate_click(inside, Modifiers::default());
    };
    check(&mut ui, accesskit::Toggled::False, false);
    click(&mut ui);
    check(&mut ui, accesskit::Toggled::True, false);
    choice.update(&mut ui, |view, cx| view.set_props(props(true), cx));
    check(&mut ui, accesskit::Toggled::True, true);
    click(&mut ui);
    check(&mut ui, accesskit::Toggled::True, true);
    choice.read_with(&ui, |view, _| assert_eq!(view.projection().mounts(), 1.));
}

#[gpui::test]
fn press_commits_carry_click_keys_and_mouse_release_modifiers(cx: &mut TestAppContext) {
    let facts = cx.new(|_| {
        PressFacts::new(Default::default()).with_style_projection(|_, style| {
            style.size.width = Some(px(40.).into());
            style.size.height = Some(px(40.).into());
        })
    });
    let window = cx.add_window(|_, _| Surface(facts.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();

    let read = |ui: &VisualTestContext| {
        facts.read_with(ui, |view, _| {
            let p = view.projection();
            (
                p.lastKey().to_owned(),
                p.alt(),
                p.ctrl(),
                p.meta(),
                p.shift(),
            )
        })
    };
    let click = |ui: &mut VisualTestContext, modifiers: Modifiers| {
        ui.simulate_click(point(px(20.), px(20.)), modifiers);
        ui.run_until_parked();
    };
    let key = |ui: &mut VisualTestContext, name: &'static str| {
        let keystroke = Keystroke::parse(name).unwrap();
        let down = PlatformInput::KeyDown(KeyDownEvent {
            keystroke: keystroke.clone(),
            is_held: false,
            prefer_character_input: false,
        });
        ui.update(|window, app| window.dispatch_event(down, app));
        let up = PlatformInput::KeyUp(KeyUpEvent { keystroke });
        ui.update(|window, app| window.dispatch_event(up, app));
        ui.run_until_parked();
    };

    click(
        &mut ui,
        Modifiers {
            control: true,
            shift: true,
            ..Modifiers::default()
        },
    );
    assert_eq!(read(&ui), ("".into(), false, true, false, true));

    click(
        &mut ui,
        Modifiers {
            alt: true,
            platform: true,
            ..Modifiers::default()
        },
    );
    assert_eq!(read(&ui), ("".into(), true, false, true, false));

    ui.update(|window, app| window.focus_next(app));
    ui.run_until_parked();
    key(&mut ui, "enter");
    assert_eq!(read(&ui), ("Enter".into(), false, false, false, false));
    key(&mut ui, "space");
    assert_eq!(read(&ui), (" ".into(), false, false, false, false));
}

#[gpui::test]
fn a_changing_role_and_the_facts_gpui_cannot_build_reach_the_node(cx: &mut TestAppContext) {
    use accesskit::{Live, Orientation, Role};
    use live_region::{LiveRegion, LiveRegionProps};
    use separator::{Separator, SeparatorProps};

    let cx = cx.add_empty_window();
    let separator = |orientation: &str, decorative| SeparatorProps {
        orientation: Some(Some(orientation.into())),
        decorative: Some(Some(decorative)),
    };
    let view = cx.update(|_, cx| cx.new(|_| Separator::new(separator("vertical", false))));
    let mut read = |props| {
        view.update_in(cx, |view, window, cx| {
            view.set_props(props, cx);
            let node = accessible(view.render(window, cx));
            (node.role(), node.orientation(), node.is_hidden())
        })
    };
    let vertical = read(separator("vertical", false));
    assert_eq!(vertical, (Role::Splitter, Some(Orientation::Vertical), false));
    assert_eq!(read(separator("vertical", true)), (Role::Group, None, true));
    let horizontal = read(separator("horizontal", false));
    assert_eq!(horizontal, (Role::Splitter, Some(Orientation::Horizontal), false));

    for (politeness, atomic, role, live) in [
        ("polite", true, Role::Status, Live::Polite),
        ("assertive", false, Role::Alert, Live::Assertive),
    ] {
        let props = LiveRegionProps {
            politeness: Some(Some(politeness.into())),
            atomic: Some(Some(atomic)),
        };
        let view = cx.update(|_, cx| cx.new(|_| LiveRegion::new(props)));
        let node = view.update_in(cx, |view, window, cx| accessible(view.render(window, cx)));
        assert_eq!((node.role(), node.live()), (role, Some(live)));
        assert_eq!(node.is_live_atomic(), atomic);
    }
    let skeleton = cx.update(|_, cx| {
        cx.new(|_| skeleton::Skeleton::new(Default::default(), |_, _| {}))
    });
    let node = skeleton.update_in(cx, |view, window, cx| accessible(view.render(window, cx)));
    assert!(node.is_hidden());
}

#[gpui::test]
fn input_around_a_bare_or_portalled_root_reaches_its_listeners(cx: &mut TestAppContext) {
    let shortcut = cx.new(|_| Shortcut::new(Default::default()));
    let window = cx.add_window(|_, _| Surface(shortcut.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    // A chord types no character. The key that it names still is one, as in a browser.
    for (typed, key) in [("a", "a"), ("ctrl-k", "k"), ("cmd-shift-k", "K"), ("escape", "Escape")] {
        ui.simulate_keystrokes(typed);
        shortcut.read_with(&ui, |view, _| assert_eq!(view.projection().pressed(), key));
    }

    let watch = cx.new(|_| {
        PressWatch::new(Default::default()).with_style_projection(|_, style| {
            style.size.width = Some(px(40.).into());
            style.size.height = Some(px(40.).into());
        })
    });
    let window = cx.add_window(|_, _| Surface(watch.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_mouse_down(point(px(5.), px(5.)), MouseButton::Left, Modifiers::default());
    ui.simulate_mouse_up(point(px(90.), px(90.)), MouseButton::Left, Modifiers::default());
    watch.read_with(&ui, |view, _| assert_eq!(view.projection().cancelled(), 1.));

    let popup = cx
        .update(|app| Popup::mount(Default::default(), &popup::ContextScope::default(), app))
        .unwrap();
    let window = cx.add_window(|_, _| Surface(popup.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, app| {
        window.activate_window();
        window.focus_next(app);
        assert!(window.focused(app).is_none(), "a negative index is no tab stop");
    });
    ui.simulate_keystrokes("escape");
    popup.read_with(&ui, |view, _| {
        let state = view.projection();
        assert_eq!((state.closed(), state.created(), state.focused()), (1., true, false));
    });
    // It names the chord itself, so it takes a Space that GPUI's click ignores.
    let open = |ui: &mut VisualTestContext, key: &'static str| {
        let keystroke = Keystroke::parse(key).unwrap();
        let event = KeyDownEvent { keystroke, is_held: false, prefer_character_input: false };
        ui.update(|window, app| window.dispatch_event(PlatformInput::KeyDown(event), app).propagate)
    };
    let shown = popup.clone();
    ui.update(|window, app| shown.update(app, |view, cx| view.actions(cx).focusSelf(window)));
    ui.run_until_parked();
    assert!(popup.read_with(&ui, |view, _| view.projection().focused()));
    assert!(!open(&mut ui, "ctrl-space") && open(&mut ui, "shift-space"));
}

#[gpui::test]
fn a_press_that_ends_early_keeps_focus_and_a_disabled_region_its_place(cx: &mut TestAppContext) {
    let sized = |side: f32| move |style: &mut gpui::StyleRefinement| {
        style.size.width = Some(px(side).into());
        style.size.height = Some(px(side).into());
    };
    let (at, none) = (point(px(5.), px(5.)), Modifiers::default());
    let press = cx.new(|cx| {
        PlainPress::new(Default::default(), cx)
            .with_style_projection(move |_, style| sized(40.)(style))
    });
    let window = cx.add_window(|_, _| Surface(press.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    let counts = |ui: &VisualTestContext| {
        press.read_with(ui, |view, _| (view.projection().pressed(), view.projection().cancelled()))
    };
    ui.simulate_mouse_down(at, MouseButton::Left, none);
    ui.deactivate_window();
    ui.update(|window, _| window.activate_window());
    ui.run_until_parked();
    ui.simulate_mouse_up(at, MouseButton::Left, none);
    assert_eq!(counts(&ui), (0., 1.));
    ui.simulate_keystrokes("enter");
    ui.simulate_event(KeyUpEvent { keystroke: Keystroke::parse("enter").unwrap() });
    assert_eq!(counts(&ui), (1., 1.), "the button still has the focus");
    for disabled in [true, false] {
        press.update(&mut ui, |view, cx| view.set_props(PlainPressProps { disabled, hidden: false }, cx));
        ui.run_until_parked();
        assert!(ui.update(|window, app| window.focused(app).is_none()), "disabling gives it up");
    }

    let region = cx.new(|_| {
        Region::new(Default::default())
            .with_style_projection(move |_, style| {
                sized(100.)(style);
                style.overflow.y = Some(Overflow::Scroll);
            })
            .with_content(|_, _| {
                let mark = div().size(px(10.)).debug_selector(|| "mark".into());
                div().h(px(1000.)).child(mark).into_any_element()
            })
    });
    let window = cx.add_window(|_, _| Surface(region.clone().into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_event(ScrollEvent {
        position: at,
        delta: ScrollDelta::Pixels(point(px(0.), px(-80.))),
        ..Default::default()
    });
    ui.run_until_parked();
    for disabled in [true, false] {
        region.update(&mut ui, |view, cx| view.set_props(RegionProps { disabled }, cx));
        ui.run_until_parked();
        assert_eq!(ui.debug_bounds("mark").unwrap().origin.y, px(-80.));
    }
}

#[gpui::test]
fn a_sheet_slides_with_its_content_and_follows_a_hand(cx: &mut TestAppContext) {
    let sheet = cx.new(|_| {
        Sheet::new(Default::default())
            .with_content(|_, _| {
                div().size(px(100.)).debug_selector(|| "inside".into()).into_any_element()
            })
            .with_style_projection(|_, style| {
                style.size.width = Some(px(100.).into());
                style.size.height = Some(px(100.).into());
            })
    });
    let shown = sheet.clone();
    let window = cx.add_window(|_, _| Surface(shown.into()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let set = |ui: &mut VisualTestContext, open, drag, held| {
        sheet.update(ui, |view, cx| view.set_props(SheetProps { open, drag, held }, cx));
        ui.run_until_parked();
    };
    let later = |ui: &mut VisualTestContext, ms| {
        std::thread::sleep(std::time::Duration::from_millis(ms));
        sheet.update(ui, |_, cx| cx.notify());
        ui.run_until_parked();
        ui.debug_bounds("inside").map(|bounds| f32::from(bounds.origin.y))
    };
    assert_eq!(later(&mut ui, 1), None);
    set(&mut ui, true, 0., false);
    let first = later(&mut ui, 5).expect("the content is there while it slides in");
    assert!(first > 0. && first <= 100., "{first}");
    assert_eq!(later(&mut ui, 400), Some(0.));
    set(&mut ui, true, 30., true);
    assert_eq!(later(&mut ui, 1), Some(30.), "a hand moves it at once");
    set(&mut ui, false, 0., false);
    let leaving = later(&mut ui, 5).expect("the content stays while it slides out");
    assert!(leaving > 30. && leaving < 100., "{leaving}");
    assert_eq!(later(&mut ui, 600), None);
}

#[gpui::test]
fn a_hidden_button_takes_no_space_input_or_focus(cx: &mut TestAppContext) {
    struct Beside(Entity<PlainPress>);
    impl gpui::Render for Beside {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let mark = div().size(px(10.)).debug_selector(|| "mark".into());
            div().flex().child(self.0.clone()).child(mark)
        }
    }
    let press = cx.new(|cx| {
        PlainPress::new(Default::default(), cx).with_style_projection(|_, style| {
            style.display = Some(gpui::Display::Flex);
            style.size.width = Some(px(40.).into());
            style.size.height = Some(px(40.).into());
        })
    });
    let window = cx.add_window(|_, _| Beside(press.clone()));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    let mark = |ui: &mut VisualTestContext| ui.debug_bounds("mark").unwrap().origin.x;
    let focused = |ui: &mut VisualTestContext| ui.update(|window, app| window.focused(app).is_some());
    let next = |ui: &mut VisualTestContext| ui.update(|window, app| window.focus_next(app));
    next(&mut ui);
    assert_eq!((mark(&mut ui), focused(&mut ui)), (px(40.), true));
    for (hidden, side) in [(true, px(0.)), (false, px(40.))] {
        press.update(&mut ui, |view, cx| {
            view.set_props(PlainPressProps { disabled: false, hidden }, cx)
        });
        ui.run_until_parked();
        assert_eq!((mark(&mut ui), focused(&mut ui)), (side, false));
        ui.simulate_click(point(px(15.), px(15.)), Modifiers::default());
        next(&mut ui);
        assert_eq!(focused(&mut ui), !hidden);
    }
    press.read_with(&ui, |view, _| assert_eq!(view.projection().pressed(), 1.));
}
