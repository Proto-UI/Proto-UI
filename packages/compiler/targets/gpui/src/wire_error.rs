use crate::ir::{ChildProp, Source, View};
use serde::Deserialize;
use serde_json::value::RawValue;
use std::collections::HashMap;

#[derive(Deserialize)]
struct BoundLocation {
    source: Source,
}

#[derive(Deserialize)]
struct Location {
    source: Option<Source>,
    binding: Option<BoundLocation>,
}

fn source_of(value: &RawValue) -> Option<Source> {
    let site: Location = serde_json::from_str(value.get()).ok()?;
    site.source.or_else(|| site.binding.map(|b| b.source))
        .filter(|s| !s.file.is_empty() && s.start <= s.end)
}

fn message(error: &serde_json::Error) -> String {
    let mut text = error.to_string();
    if error.line() != 0 {
        if let Some(at) = text.rfind(" at line ") { text.truncate(at); }
    }
    text
}

// An internally tagged view can report the end of its parent after buffering its children.
// Recheck the enclosed view with the same decoder and follow only the matching failure.
fn view_error_source(node: &RawValue, expected: &str) -> Option<Source> {
    let failure = serde_json::from_str::<View>(node.get()).err()?;
    if message(&failure) != expected { return None; }
    type Members<'a> = HashMap<String, &'a RawValue>;
    fn items<'a>(members: &Members<'a>, key: &str) -> Vec<&'a RawValue> {
        members.get(key).and_then(|list| serde_json::from_str(list.get()).ok()).unwrap_or_default()
    }
    let members: Members = serde_json::from_str(node.get()).ok()?;
    let mut children = items(&members, "children");
    for arm in items(&members, "cases") {
        if let Ok(fields) = serde_json::from_str::<Members>(arm.get()) {
            children.extend(items(&fields, "children"));
        }
    }
    for child in children {
        if let Some(at) = view_error_source(child, expected) { return Some(at); }
    }
    for field in items(&members, "attributes").into_iter().chain(items(&members, "props")) {
        if serde_json::from_str::<ChildProp>(field.get()).is_err_and(|e| message(&e) == expected) {
            if let Some(at) = source_of(field) { return Some(at); }
        }
    }
    source_of(node)
}

fn original_source(input: &[u8], error: &serde_json::Error) -> Option<Source> {
    let mut node: &RawValue = serde_json::from_slice(input).ok()?;
    let line_start: usize = input.split_inclusive(|&byte| byte == b'\n')
        .take(error.line().saturating_sub(1)).map(<[u8]>::len).sum();
    let byte = input.get(line_start + error.column().saturating_sub(1)).map(std::ptr::from_ref);
    let contains_error = |value: &&RawValue| {
        byte.is_some_and(|at| value.get().as_bytes().as_ptr_range().contains(&at))
    };

    // The primary map-only decode has already rejected these bytes. Borrowed
    // RawValues retain their exact byte ranges in the original input. Walk only
    // enclosing values so a neighboring instruction cannot supply its source.
    let mut location = None;
    loop {
        let text = node.get();
        let child = match text.as_bytes().first() {
            Some(b'{') => {
                if let Some(source) = source_of(node) { location = Some(source); }
                let members: HashMap<String, &RawValue> = serde_json::from_str(text).ok()?;
                if let Some(view) = members.get("view").copied().filter(contains_error) {
                    if let Some(at) = view_error_source(view, &message(error)) { return Some(at); }
                }
                members.into_values().find(contains_error)
            }
            Some(b'[') => {
                let members: Vec<&RawValue> = serde_json::from_str(text).ok()?;
                members.into_iter().find(contains_error)
            }
            _ => None,
        };
        match child {
            Some(child) => node = child,
            None => return location,
        }
    }
}

pub fn diagnostic(input: &[u8], error: serde_json::Error) -> String {
    let location = original_source(input, &error).map(|at| format!("{at}: ")).unwrap_or_default();
    format!("{location}invalid-ir: GPUI wire format: {error}")
}
