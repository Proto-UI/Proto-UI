//! Any value of a form: a text, a number, a boolean, a list of texts or of numbers, or nothing.

#[derive(Clone, Debug, Default)]
pub enum Plain {
    #[default]
    Empty,
    Text(String),
    Number(f64),
    Boolean(bool),
    Texts(Vec<String>),
    Numbers(Vec<f64>),
}

/// Plain values by name, as a Form gives them to the application.
pub type PlainRecord = std::collections::BTreeMap<String, Plain>;

impl Plain {
    /// Whether nothing was given. Zero and a list with an empty text are given.
    pub fn is_empty(&self) -> bool {
        match self {
            Self::Empty | Self::Boolean(false) => true,
            Self::Text(text) => text.is_empty(),
            Self::Texts(texts) => texts.is_empty(),
            Self::Numbers(numbers) => numbers.is_empty(),
            Self::Number(_) | Self::Boolean(true) => false,
        }
    }

    /// The UTF-16 length of a text, and -1 of any other value.
    pub fn text_length(&self) -> f64 {
        match self {
            Self::Text(text) => text.encode_utf16().count() as f64,
            _ => -1.,
        }
    }

    pub fn differs(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Empty, Self::Empty) => false,
            (Self::Text(a), Self::Text(b)) => a != b,
            (Self::Number(a), Self::Number(b)) => crate::diff_f64(*a, *b),
            (Self::Boolean(a), Self::Boolean(b)) => a != b,
            (Self::Texts(a), Self::Texts(b)) => a != b,
            (Self::Numbers(a), Self::Numbers(b)) => {
                a.len() != b.len() || a.iter().zip(b).any(|(a, b)| crate::diff_f64(*a, *b))
            }
            _ => true,
        }
    }
}

impl PartialEq for Plain {
    fn eq(&self, other: &Self) -> bool {
        !self.differs(other)
    }
}

impl From<String> for Plain {
    fn from(text: String) -> Self {
        Self::Text(text)
    }
}
impl From<f64> for Plain {
    fn from(number: f64) -> Self {
        Self::Number(number)
    }
}
impl From<bool> for Plain {
    fn from(on: bool) -> Self {
        Self::Boolean(on)
    }
}
impl From<Vec<String>> for Plain {
    fn from(texts: Vec<String>) -> Self {
        Self::Texts(texts)
    }
}
impl From<Vec<f64>> for Plain {
    fn from(numbers: Vec<f64>) -> Self {
        Self::Numbers(numbers)
    }
}
impl<T: Into<Plain>> From<Option<T>> for Plain {
    fn from(value: Option<T>) -> Self {
        value.map_or(Self::Empty, Into::into)
    }
}
