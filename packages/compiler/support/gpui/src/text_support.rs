pub fn slice_utf16(value: &str, start: f64, end: f64) -> String {
    let units: Vec<_> = value.encode_utf16().collect();
    let offset = |n: f64| {
        let index = n.trunc();
        if index < 0.0 {
            units.len().saturating_sub((-index) as usize)
        } else {
            (index as usize).min(units.len())
        }
    };
    let from = offset(start);
    let to = offset(end);
    String::from_utf16_lossy(&units[from..to.max(from)])
}

pub fn trim_text(value: &str) -> String {
    value
        .trim_matches(|c: char| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()))
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editor_offsets() {
        assert_eq!(slice_utf16("a🦀b", 1.5, -1.0), "🦀");
        assert_eq!(slice_utf16("a🦀b", 2.0, 8.0), "�b");
        assert_eq!(slice_utf16("a🦀b", f64::NAN, 2.0), "a�");
        assert_eq!(slice_utf16("a🦀b", 3.0, 1.0), "");
        assert_eq!(trim_text("\u{feff}\t\u{85}\n"), "\u{85}");
    }
}
