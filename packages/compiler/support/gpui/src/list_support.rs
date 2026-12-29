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
    }
}
