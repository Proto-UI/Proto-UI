use std::collections::{HashMap, HashSet};

/// Portable list operations for compiled authoring behaviors.
pub fn list_contains<T: PartialEq<Q>, Q: ?Sized>(values: &[T], item: &Q) -> bool {
    values.iter().any(|value| value == item)
}

pub fn list_copy<T: Clone>(values: &[T]) -> Vec<T> {
    values.to_vec()
}

pub fn list_unique<T: PartialEq + Clone>(values: &[T]) -> Vec<T> {
    let mut out = Vec::new();
    for value in values {
        if !out.contains(value) {
            out.push(value.clone());
        }
    }
    out
}

pub fn list_without<T: PartialEq<Q> + Clone, Q: ?Sized>(values: &[T], item: &Q) -> Vec<T> {
    values
        .iter()
        .filter(|value| *value != item)
        .cloned()
        .collect()
}

pub fn list_append<T: Clone, Q: ?Sized + ToOwned<Owned = T>>(values: &[T], item: &Q) -> Vec<T> {
    values
        .iter()
        .cloned()
        .chain(std::iter::once(item.to_owned()))
        .collect()
}

pub fn list_concat<T: Clone>(left: &[T], right: &[T]) -> Vec<T> {
    let mut out = Vec::with_capacity(left.len() + right.len());
    out.extend_from_slice(left);
    out.extend_from_slice(right);
    out
}

pub fn list_retain<T: PartialEq + Clone>(values: &[T], allowed: &[T]) -> Vec<T> {
    values
        .iter()
        .filter(|value| allowed.contains(value))
        .cloned()
        .collect()
}

pub fn list_without_all<T: PartialEq + Clone>(values: &[T], blocked: &[T]) -> Vec<T> {
    values
        .iter()
        .filter(|value| !blocked.contains(value))
        .cloned()
        .collect()
}

pub fn list_join(values: &[String], separator: &str) -> String {
    values.join(separator)
}

pub fn list_take<T: Clone>(values: &[T], count: f64) -> Vec<T> {
    if count.is_nan() || count <= 0.0 {
        return Vec::new();
    }
    if count.is_infinite() {
        return values.to_vec();
    }
    let limit = count.trunc() as usize;
    values.iter().take(limit).cloned().collect()
}

pub fn list_index_of<T: PartialEq<Q>, Q: ?Sized>(values: &[T], item: &Q) -> f64 {
    values
        .iter()
        .position(|value| value == item)
        .map_or(-1.0, |index| index as f64)
}

/// Items by position. An index that is not a whole number inside the list names no item.
fn place(length: usize, index: f64) -> Option<usize> {
    (index >= 0.0 && index < length as f64 && index.fract() == 0.0).then_some(index as usize)
}

pub fn list_at<T: Clone, Q: ?Sized + ToOwned<Owned = T>>(
    values: &[T],
    index: f64,
    fallback: &Q,
) -> T {
    place(values.len(), index).map_or_else(|| fallback.to_owned(), |at| values[at].clone())
}

pub fn list_with<T: Clone, Q: ?Sized + ToOwned<Owned = T>>(
    values: &[T],
    index: f64,
    item: &Q,
) -> Vec<T> {
    let mut out = values.to_vec();
    if let Some(at) = place(values.len(), index) {
        out[at] = item.to_owned();
    }
    out
}

pub fn list_without_at<T: Clone>(values: &[T], index: f64) -> Vec<T> {
    let mut out = values.to_vec();
    if let Some(at) = place(values.len(), index) {
        out.remove(at);
    }
    out
}

/// The sum of the first `end` items, added from the first on.
pub fn list_sum(values: &[f64], end: f64) -> f64 {
    list_take(values, end)
        .iter()
        .fold(0.0, |sum, value| sum + value)
}

/// A hierarchy as two lists: `parents[i]` is the parent of `keys[i]`, or "" at the top level.
fn parent_at<T: AsRef<str>>(parents: &[T], index: usize) -> &str {
    parents.get(index).map_or("", |parent| parent.as_ref())
}

pub fn list_children<T: AsRef<str> + Clone>(keys: &[T], parents: &[T], parent: &str) -> Vec<T> {
    keys.iter()
        .enumerate()
        .filter(|(index, _)| parent_at(parents, *index) == parent)
        .map(|(_, key)| key.clone())
        .collect()
}

/// The parent of `key`, then its parent, up to the top level. A cycle ends at its first repeat.
pub fn list_ancestors<T: AsRef<str> + Clone>(keys: &[T], parents: &[T], key: &str) -> Vec<T> {
    let place = |key: &str| keys.iter().position(|value| value.as_ref() == key);
    let mut found: Vec<T> = Vec::new();
    let mut at = place(key);
    while let Some(parent) = at.and_then(|index| parents.get(index)) {
        let name = parent.as_ref();
        if name.is_empty() || found.iter().any(|value| value.as_ref() == name) {
            break;
        }
        at = place(name);
        found.push(parent.clone());
    }
    found
}

/// Parents before children, only below `expanded` parents. Empty for an invalid hierarchy.
pub fn list_preorder<T: AsRef<str> + Clone>(keys: &[T], parents: &[T], expanded: &[T]) -> Vec<T> {
    let mut place = HashMap::new();
    for (index, key) in keys.iter().enumerate() {
        if key.as_ref().is_empty() || place.insert(key.as_ref(), index).is_some() {
            return Vec::new();
        }
    }
    let mut top = Vec::new();
    let mut below = vec![Vec::new(); keys.len()];
    for index in 0..keys.len() {
        match parent_at(parents, index) {
            "" => top.push(index),
            parent => match place.get(parent) {
                Some(&parent) => below[parent].push(index),
                None => return Vec::new(),
            },
        }
    }
    let open: HashSet<&str> = expanded.iter().map(|key| key.as_ref()).collect();
    let mut shown = Vec::new();
    let mut reached = 0;
    let mut pending: Vec<_> = top.into_iter().rev().map(|index| (index, true)).collect();
    while let Some((index, visible)) = pending.pop() {
        reached += 1;
        if visible {
            shown.push(keys[index].clone());
        }
        let inside = visible && open.contains(keys[index].as_ref());
        pending.extend(below[index].iter().rev().map(|&child| (child, inside)));
    }
    if reached == keys.len() {
        shown
    } else {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_list_items_can_be_borrowed_from_action_arguments() {
        let values = vec![String::from("red"), String::from("青"), String::from("red")];
        let input = String::from("red");
        assert!(list_contains(&values, input.as_str()));
        let remaining = list_without(&values, input.as_str());
        assert_eq!(remaining, ["青"]);
        assert_eq!(list_append(&remaining, "green"), ["青", "green"]);
        assert_eq!(values, ["red", "青", "red"]);
    }

    #[test]
    fn list_ops_preserve_source_order() {
        let values = vec!["a".to_string(), "b".to_string(), "a".to_string()];
        let copied = list_copy(&values);
        assert_eq!(copied, values);
        assert!(list_contains(&values, &"b".to_string()));
        assert_eq!(list_unique(&values), vec!["a", "b"]);
        assert_eq!(list_without(&values, &"a".to_string()), vec!["b"]);
        assert_eq!(
            list_append(&values, &"c".to_string()),
            vec!["a", "b", "a", "c"]
        );
        assert_eq!(list_take(&values, 2.0), vec!["a", "b"]);
        assert!(list_take(&values, -1.0).is_empty());
        assert_eq!(list_index_of(&values, "b"), 1.0);
        assert_eq!(list_index_of(&values, "z"), -1.0);
    }

    #[test]
    fn hierarchy_follows_parents_and_rejects_ambiguous_ones() {
        let list = |text: &str| text.split(',').map(String::from).collect::<Vec<_>>();
        let (keys, parents) = (list("a,c,b,d"), list(",b,a,"));
        assert_eq!(list_children(&keys, &parents, ""), ["a", "d"]);
        assert_eq!(list_ancestors(&keys, &parents, "c"), ["b", "a"]);
        assert!(list_ancestors(&keys, &parents, "z").is_empty());
        assert_eq!(list_preorder(&keys, &parents, &keys), ["a", "b", "c", "d"]);
        assert_eq!(list_preorder(&keys, &parents, &list("b")), ["a", "d"]);
        for (keys, parents) in [("a,a", ","), ("a", "z"), ("a,b", "b,a")] {
            assert!(list_preorder(&list(keys), &list(parents), &list(keys)).is_empty());
        }
        assert_eq!(list_ancestors(&list("a,b"), &list("b,a"), "a"), ["b", "a"]);
    }
}
