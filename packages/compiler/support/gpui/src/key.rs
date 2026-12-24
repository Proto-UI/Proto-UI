//! Spells GPUI keys as the W3C `KeyboardEvent.key` values that portable listeners compare with.
use gpui::Keystroke;

pub fn portable_key(stroke: &Keystroke) -> String {
    let named = match stroke.key.as_str() {
        "space" => " ",
        "enter" => "Enter",
        "tab" => "Tab",
        "escape" => "Escape",
        "up" => "ArrowUp",
        "down" => "ArrowDown",
        "left" => "ArrowLeft",
        "right" => "ArrowRight",
        "home" => "Home",
        "end" => "End",
        "pageup" => "PageUp",
        "pagedown" => "PageDown",
        "backspace" => "Backspace",
        "delete" => "Delete",
        "insert" => "Insert",
        "menu" => "ContextMenu",
        "back" => "BrowserBack",
        "forward" => "BrowserForward",
        "shift" => "Shift",
        "control" => "Control",
        "alt" => "Alt",
        "platform" => "Meta",
        "function" => "Fn",
        key => {
            let number = key.strip_prefix('f').and_then(|n| n.parse::<u8>().ok());
            if let Some(number @ 1..=35) = number {
                return format!("F{number}");
            }
            // GPUI names the key cap, which need not be the character that the layout gives.
            if let Some(typed) = stroke.key_char.as_deref().filter(|c| !c.is_empty()) {
                return typed.into();
            }
            // When GPUI supplies no typed character (such as on key-up, parsed keystrokes,
            // or non-text chords), a single-character key cap is the best portable key name.
            if key.chars().count() == 1 {
                return if stroke.modifiers.shift {
                    key.to_uppercase()
                } else {
                    key.into()
                };
            }
            "Unidentified"
        }
    };
    named.into()
}
