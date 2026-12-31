#[derive(Clone, Debug, PartialEq)]
pub enum DynamicValue {
    Null,
    Boolean(bool),
    Number(f64),
    Text(String),
    List(Vec<DynamicValue>),
}

impl DynamicValue {
    fn matches(&self, leaf: &str, depth: usize) -> bool {
        if depth > 0 {
            return matches!(self, Self::List(items) if items.iter().all(|v| v.matches(leaf, depth - 1)));
        }
        match self {
            Self::Null => leaf == "null",
            Self::Boolean(_) => leaf == "boolean",
            Self::Number(value) => leaf == "number" && value.is_finite(),
            Self::Text(_) => leaf == "string",
            Self::List(_) => false,
        }
    }

    pub fn admitted(&self, branches: &[(&str, usize)]) -> bool {
        branches.iter().any(|&(leaf, depth)| self.matches(leaf, depth))
    }
}

impl From<bool> for DynamicValue {
    fn from(value: bool) -> Self { Self::Boolean(value) }
}
impl From<String> for DynamicValue {
    fn from(value: String) -> Self { Self::Text(value) }
}
impl From<f64> for DynamicValue {
    fn from(value: f64) -> Self { Self::Number(value) }
}
impl<T: Into<DynamicValue>> From<Vec<T>> for DynamicValue {
    fn from(value: Vec<T>) -> Self {
        Self::List(value.into_iter().map(Into::into).collect())
    }
}

#[derive(Clone, Debug, Default)]
pub struct OpenRecord(Vec<(String, DynamicValue)>);

impl OpenRecord {
    pub fn entries(&self) -> &[(String, DynamicValue)] { &self.0 }

    pub fn with_key(&self, key: &str, value: DynamicValue) -> Self {
        let mut next = self.clone();
        if let Some((_, previous)) = next.0.iter_mut().find(|(name, _)| name == key) {
            *previous = value;
        } else {
            next.0.push((key.to_owned(), value));
        }
        next
    }

    pub fn admitted(&self, branches: &[(&str, usize)]) -> bool {
        self.0.iter().all(|(_, value)| value.admitted(branches))
    }
}

impl PartialEq for OpenRecord {
    fn eq(&self, other: &Self) -> bool {
        self.0.len() == other.0.len() && self.0.iter().all(|entry| other.0.contains(entry))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_in_place_and_compares_by_key() {
        let first = OpenRecord::default().with_key("20", true.into()).with_key("3", false.into());
        let second = first.with_key("20", (-0.0).into());
        assert_eq!(first.entries()[0].1, DynamicValue::Boolean(true));
        assert_eq!(second.entries()[0].0, "20");
        assert_eq!(second, OpenRecord::default().with_key("3", false.into()).with_key("20", 0.0.into()));
    }

    #[test]
    fn one_whole_list_must_match_one_branch() {
        let domain = &[("number", 1), ("boolean", 1)];
        assert!(DynamicValue::from(vec![true, false]).admitted(domain));
        assert!(!DynamicValue::List(vec![1.0.into(), true.into()]).admitted(domain));
        assert!(!DynamicValue::from(vec![f64::INFINITY]).admitted(domain));
        assert!(!DynamicValue::from(vec![f64::NAN]).admitted(domain));
    }
}
