use icu_normalizer::DecomposingNormalizerBorrowed;
use icu_properties::{
    props::{GeneralCategory, GeneralCategoryGroup},
    CodePointMapData,
};

// Byte offset and whether the boundary splits the non-BMP scalar at that byte.
// Negative indices walk back from the end, so a short suffix stays cheap.
fn utf16_boundary(value: &str, index: f64) -> (usize, bool) {
    let mut left = index.abs() as usize;
    if index < 0.0 {
        for (byte, c) in value.char_indices().rev() {
            if left <= c.len_utf16() {
                return (byte, left < c.len_utf16());
            }
            left -= c.len_utf16();
        }
        (0, false)
    } else {
        for (byte, c) in value.char_indices() {
            if left < c.len_utf16() {
                return (byte, left != 0);
            }
            left -= c.len_utf16();
        }
        (value.len(), false)
    }
}

/// The text without case, accents and compatibility forms, as a search compares it.
pub fn fold_text(value: &str) -> String {
    let category = CodePointMapData::<GeneralCategory>::new();
    DecomposingNormalizerBorrowed::new_nfkd()
        .normalize_iter(value.chars())
        .filter(|c| !GeneralCategoryGroup::Mark.contains(category.get(*c)))
        .collect::<String>()
        .to_lowercase()
}

pub fn slice_utf16(value: &str, start: f64, end: f64) -> String {
    let from = utf16_boundary(value, start.trunc());
    let to = utf16_boundary(value, end.trunc());
    if from >= to {
        return String::new();
    }
    // A split pair always occupies four UTF-8 bytes. Copy intact text directly.
    let first = if from.1 { from.0 + 4 } else { from.0 };
    let mut result = String::with_capacity(to.0 - first + 3 * (from.1 as usize + to.1 as usize));
    if from.1 {
        result.push(char::REPLACEMENT_CHARACTER);
    }
    result.push_str(&value[first..to.0]);
    if to.1 {
        result.push(char::REPLACEMENT_CHARACTER);
    }
    result
}

/// The characters of `value` that stand in `characters`, in the order of `value`.
pub fn keep_text(value: &str, characters: &str) -> String {
    value
        .chars()
        .filter(|character| characters.contains(*character))
        .collect()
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
        assert_eq!(keep_text("1a 🦀2-", "🦀0123"), "1🦀2");
    }

    #[test]
    fn agrees_with_materialized_utf16_ranges() {
        let offsets = [
            f64::NEG_INFINITY,
            -8.0,
            -3.5,
            -2.0,
            -1.0,
            -0.5,
            0.0,
            1.0,
            2.0,
            3.5,
            4.0,
            8.0,
            f64::INFINITY,
            f64::NAN,
        ];
        for text in ["", "ascii", "🦀", "a🦀b🦀", "界e\u{301}🦀"] {
            let units: Vec<_> = text.encode_utf16().collect();
            let offset = |n: f64| {
                let index = n.trunc();
                if index < 0.0 {
                    units.len().saturating_sub((-index) as usize)
                } else {
                    (index as usize).min(units.len())
                }
            };
            for start in offsets {
                for end in offsets {
                    let from = offset(start);
                    let expected = String::from_utf16_lossy(&units[from..offset(end).max(from)]);
                    assert_eq!(
                        slice_utf16(text, start, end),
                        expected,
                        "{text} {start} {end}"
                    );
                }
            }
        }
    }
}
