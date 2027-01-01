//! The portable `press.commit` facts of a GPUI click event.
use gpui::{
    AccessibleAction, App, ClickEvent, KeyboardButton, StatefulInteractiveElement, TouchClickEvent,
    Window,
};
use std::rc::Rc;

/// Hears a click of the pointer or the keyboard, and one that assistive technology asks for.
/// Without a listener of its own GPUI plays that request as a mouse press and release, which
/// also ends a drag that the pointer holds elsewhere.
pub fn on_press<E: StatefulInteractiveElement>(
    element: E,
    listener: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> E {
    let listener = Rc::new(listener);
    let requested = listener.clone();
    element
        .on_click(move |event, window, cx| listener(event, window, cx))
        // It carries neither a key nor modifiers, like a tap.
        .on_a11y_action(AccessibleAction::Click, move |_, window, cx| {
            requested(&ClickEvent::Touch(TouchClickEvent::default()), window, cx)
        })
}

/// The key and modifier facts a `press.commit` listener reads.
pub struct PressCommitFacts {
    pub key: String,
    pub alt_key: bool,
    pub ctrl_key: bool,
    pub meta_key: bool,
    pub shift_key: bool,
}

/// Mouse clicks carry an empty key and the modifiers held at mouse release.
/// Keyboard clicks name Enter or Space and GPUI reports them modifier-free.
/// Touch taps carry neither a key nor modifiers.
pub fn press_commit_facts(event: &ClickEvent) -> PressCommitFacts {
    let key = match event {
        ClickEvent::Keyboard(keyboard) => match keyboard.button {
            KeyboardButton::Enter => "Enter",
            KeyboardButton::Space => " ",
        },
        ClickEvent::Mouse(_) | ClickEvent::Touch(_) => "",
    };
    let modifiers = event.modifiers();
    PressCommitFacts {
        key: key.into(),
        alt_key: modifiers.alt,
        ctrl_key: modifiers.control,
        meta_key: modifiers.platform,
        shift_key: modifiers.shift,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{
        point, px, Bounds, KeyboardClickEvent, Modifiers, MouseButton, MouseClickEvent,
        MouseDownEvent, MouseUpEvent, TouchClickEvent,
    };

    #[test]
    fn keyboard_clicks_report_enter_and_space_without_modifiers() {
        for (button, expected) in [
            (KeyboardButton::Enter, "Enter"),
            (KeyboardButton::Space, " "),
        ] {
            let facts = press_commit_facts(&ClickEvent::Keyboard(KeyboardClickEvent {
                button,
                bounds: Bounds::default(),
            }));
            assert_eq!(facts.key, expected);
            assert!(!facts.alt_key && !facts.ctrl_key && !facts.meta_key && !facts.shift_key);
        }
    }

    #[test]
    fn mouse_clicks_carry_release_modifiers_and_an_empty_key() {
        let press_only = Modifiers {
            alt: true,
            shift: true,
            ..Modifiers::default()
        };
        let release = Modifiers {
            control: true,
            platform: true,
            ..Modifiers::default()
        };
        let click = ClickEvent::Mouse(MouseClickEvent {
            down: MouseDownEvent {
                button: MouseButton::Left,
                position: point(px(1.), px(2.)),
                modifiers: press_only,
                click_count: 1,
                first_mouse: false,
            },
            up: MouseUpEvent {
                button: MouseButton::Left,
                position: point(px(1.), px(2.)),
                modifiers: release,
                click_count: 1,
            },
        });
        let facts = press_commit_facts(&click);
        assert_eq!(facts.key, "");
        assert!(facts.ctrl_key && facts.meta_key);
        assert!(!facts.alt_key && !facts.shift_key);
    }

    #[test]
    fn touch_clicks_carry_no_key_and_no_modifiers() {
        let facts = press_commit_facts(&ClickEvent::Touch(TouchClickEvent::default()));
        assert_eq!(facts.key, "");
        assert!(!facts.alt_key && !facts.ctrl_key && !facts.meta_key && !facts.shift_key);
    }
}
