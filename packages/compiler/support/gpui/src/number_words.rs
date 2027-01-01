//! Numbers as people write them. English is built in; an application writes its other languages itself.
use crate::format_number;
use std::{cell::RefCell, rc::Rc};

/// How a number is written, with the values of `Intl.NumberFormat`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct NumberOptions<'a> {
    pub style: Option<&'a str>,
    pub currency: Option<&'a str>,
    pub currency_display: Option<&'a str>,
    pub currency_sign: Option<&'a str>,
    pub use_grouping: Option<bool>,
    pub minimum_integer_digits: Option<f64>,
    pub minimum_fraction_digits: Option<f64>,
    pub maximum_fraction_digits: Option<f64>,
    pub minimum_significant_digits: Option<f64>,
    pub maximum_significant_digits: Option<f64>,
    pub sign_display: Option<&'a str>,
}

type Writer = Rc<dyn Fn(f64, &str, &NumberOptions) -> Option<String>>;

thread_local! {
    static WRITER: RefCell<Option<Writer>> = const { RefCell::new(None) };
}

/// Writes numbers in the languages of the application, from its main thread. Where it gives
/// `None` a number is written in English. What it writes is also what a text is read by.
pub fn set_number_writer(writer: impl Fn(f64, &str, &NumberOptions) -> Option<String> + 'static) {
    WRITER.with(|held| *held.borrow_mut() = Some(Rc::new(writer)));
}

fn translated(value: f64, locale: &str, options: &NumberOptions) -> Option<String> {
    let writer = WRITER.with(|held| held.borrow().clone());
    writer.and_then(|write| write(value, locale, options))
}

fn write(value: f64, locale: &str, options: &NumberOptions) -> String {
    translated(value, locale, options).unwrap_or_else(|| english(value, options))
}

fn is_plain(locale: &str, options: &NumberOptions) -> bool {
    locale.is_empty() && *options == NumberOptions::default() || !can_format(locale, options)
}

/// `value` in the words of `locale`. Without a locale and options it is the text of JavaScript.
pub fn number_text(value: f64, locale: &str, options: &NumberOptions) -> String {
    if !value.is_finite() || is_plain(locale, options) {
        return format_number(value);
    }
    write(value, locale, options)
}

/// Whether there is such a format. Without one a number is written and read as in JavaScript.
pub fn can_format(locale: &str, o: &NumberOptions) -> bool {
    let one_of = |value: Option<&str>, known: &[&str]| value.map_or(true, |v| known.contains(&v));
    let within =
        |value: Option<f64>, low: f64, high: f64| value.map_or(true, |v| v >= low && v <= high);
    let ordered =
        |low: Option<f64>, high: Option<f64>| low.zip(high).map_or(true, |(low, high)| low <= high);
    let mut parts = locale.split('-');
    let language = parts.next().unwrap_or("");
    let known_locale = locale.is_empty()
        || matches!(language.len(), 2..=3 | 5..=8)
            && language.chars().all(|c| c.is_ascii_alphabetic())
            && parts.all(|part| {
                matches!(part.len(), 1..=8) && part.chars().all(|c| c.is_ascii_alphanumeric())
            });
    let money = o.style == Some("currency");
    let significant = o
        .minimum_significant_digits
        .or(o.maximum_significant_digits);
    let significant = significant.is_some();
    let most = match o.style {
        None | Some("decimal") => o.maximum_fraction_digits.or(Some(20.)),
        _ => o.maximum_fraction_digits,
    };
    known_locale
        && one_of(o.style, &["decimal", "currency", "percent"])
        && o.currency.map_or(!money, |code| {
            code.len() == 3 && code.chars().all(|c| c.is_ascii_alphabetic())
        })
        && one_of(
            o.currency_display,
            &["symbol", "narrowSymbol", "code", "name"],
        )
        && one_of(o.currency_sign, &["standard", "accounting"])
        && one_of(
            o.sign_display,
            &["auto", "always", "never", "exceptZero", "negative"],
        )
        && within(o.minimum_integer_digits, 1., 21.)
        && within(o.minimum_fraction_digits, 0., 100.)
        && within(o.maximum_fraction_digits, 0., 100.)
        // Significant digits outrank the digits after the point.
        && (significant || ordered(o.minimum_fraction_digits, most))
        && within(o.minimum_significant_digits, 1., 21.)
        && within(o.maximum_significant_digits, 1., 21.)
        && ordered(o.minimum_significant_digits, o.maximum_significant_digits)
        // English has no plural names of currencies.
        && (!money || o.currency_display != Some("name") || translated(1., locale, o).is_some())
}

const SYMBOLS: &str = "AUD A$|BRL R$|CAD CA$|CNY CN¥|EUR €|GBP £|HKD HK$|ILS ₪|INR ₹|JPY ¥|KRW ₩|MXN MX$|NZD NZ$|PHP ₱|TWD NT$|USD $|VND ₫|XAF FCFA|XCD EC$|XCG Cg.|XOF F\u{202f}CFA|XPF CFPF";
const NARROW: &str = "AFN ؋|AMD ֏|AOA Kz|ARS $|AUD $|AZN ₼|BAM KM|BBD $|BDT ৳|BMD $|BND $|BOB Bs|BSD $|BWP P|BZD $|CAD $|CLP $|CNY ¥|COP $|CRC ₡|CUC $|CUP $|CZK Kč|DKK kr|DOP $|EGP E£|FJD $|FKP £|GEL ₾|GHS GH₵|GIP £|GNF FG|GTQ Q|GYD $|HKD $|HNL L|HRK kn|HUF Ft|IDR Rp|ISK kr|JMD $|KGS ⃀|KHR ៛|KMF CF|KPW ₩|KYD $|KZT ₸|LAK ₭|LBP L£|LKR Rs|LRD $|MGA Ar|MMK K|MNT ₮|MUR Rs|MXN $|MYR RM|NAD $|NGN ₦|NIO C$|NOK kr|NPR Rs|NZD $|PKR Rs|PLN zł|PYG ₲|RON lei|RUB ₽|RWF RF|SBD $|SEK kr|SGD $|SHP £|SRD $|SSP £|STN Db|SYP £|THB ฿|TOP T$|TRY ₺|TTD $|TWD $|UAH ₴|UYU $|XCD $|ZAR R|ZMW ZK";
const WHOLE: &str = "AFN ALL BIF CLP COP DJF GNF HUF IDR IQD IRR ISK JPY KMF KPW KRW LAK LBP MGA MMK PKR PYG RWF SLL SOS SYP UGX VND VUV XAF XOF XPF YER";
const THOUSANDTHS: &str = "BHD JOD KWD LYD OMR TND";

fn symbol(code: &str, display: Option<&str>) -> String {
    let find = |table: &'static str| {
        table
            .split('|')
            .find_map(|entry| entry.strip_prefix(code)?.strip_prefix(' '))
    };
    let found = match display {
        Some("code") => None,
        Some("narrowSymbol") => find(NARROW).or_else(|| find(SYMBOLS)),
        _ => find(SYMBOLS),
    };
    let text = found.unwrap_or(code);
    let spaced = text.ends_with(|c: char| c.is_alphabetic() || c == '.');
    format!("{text}{}", if spaced { "\u{a0}" } else { "" })
}

/// Digits and the place of their decimal point.
struct Decimal {
    digits: Vec<u8>,
    point: i32,
}

impl Decimal {
    fn new(value: f64) -> Self {
        let text = format_number(value);
        let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
        let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
        let digits = whole.bytes().chain(fraction.bytes());
        let mut decimal = Self {
            digits: digits.map(|digit| digit - b'0').collect(),
            point: whole.len() as i32 + exponent.parse::<i32>().unwrap_or(0),
        };
        while decimal.digits.first() == Some(&0) {
            decimal.digits.remove(0);
            decimal.point -= 1;
        }
        if decimal.digits.is_empty() {
            decimal.point = 1;
        }
        decimal
    }

    /// Keeps `count` digits, a half rounded away from zero.
    fn round(&mut self, count: i32) {
        if count >= self.digits.len() as i32 {
            return;
        }
        let up = count >= 0 && self.digits[count as usize] >= 5;
        self.digits.truncate(count.max(0) as usize);
        if up {
            let mut at = self.digits.len();
            loop {
                if at == 0 {
                    self.digits.insert(0, 1);
                    self.point += 1;
                    break;
                }
                at -= 1;
                if self.digits[at] < 9 {
                    self.digits[at] += 1;
                    break;
                }
                self.digits[at] = 0;
            }
        }
        while self.digits.last() == Some(&0) {
            self.digits.pop();
        }
    }

    /// The digits before and after the point, with at least as many as asked.
    fn write(&self, whole: usize, fraction: usize) -> (String, String) {
        let digit = |at: i32| {
            let found = usize::try_from(at).ok().and_then(|at| self.digits.get(at));
            char::from(b'0' + found.copied().unwrap_or(0))
        };
        let length = self.digits.len() as i32;
        let first = (self.point - whole as i32).min(0);
        let last = length.max(self.point + fraction as i32);
        (
            (first..self.point).map(digit).collect(),
            (self.point..last).map(digit).collect(),
        )
    }
}

fn english(value: f64, o: &NumberOptions) -> String {
    let count = |given: Option<f64>| given.map(|given| given as i32);
    let code = o.currency.unwrap_or("").to_ascii_uppercase();
    let mut number = Decimal::new(value.abs());
    let usual = match o.style {
        Some("currency") if WHOLE.contains(&code) => (0, 0),
        Some("currency") if THOUSANDTHS.contains(&code) => (3, 3),
        Some("currency") => (2, 2),
        Some("percent") => (0, 0),
        _ => (0, 20),
    };
    if o.style == Some("percent") && !number.digits.is_empty() {
        number.point += 2;
    }
    let (least, most) = (
        count(o.minimum_significant_digits),
        count(o.maximum_significant_digits),
    );
    let fraction = if least.or(most).is_some() {
        number.round(most.unwrap_or(21));
        // A zero has one significant digit before its point.
        let start = if number.digits.is_empty() {
            1
        } else {
            number.point
        };
        least.unwrap_or(1) - start
    } else {
        let (least, most) = (
            count(o.minimum_fraction_digits),
            count(o.maximum_fraction_digits),
        );
        number.round(number.point + most.unwrap_or(usual.1.max(least.unwrap_or(0))));
        least.unwrap_or(usual.0.min(most.unwrap_or(usual.0)))
    };
    let zero = number.digits.is_empty();
    if zero {
        number.point = 0;
    }
    let whole = count(o.minimum_integer_digits).unwrap_or(1).max(1) as usize;
    let (whole, fraction) = number.write(whole, fraction.max(0) as usize);
    let mut text = String::new();
    for (at, digit) in whole.chars().enumerate() {
        if at > 0 && (whole.len() - at) % 3 == 0 && o.use_grouping != Some(false) {
            text.push(',');
        }
        text.push(digit);
    }
    if !fraction.is_empty() {
        text.push('.');
        text.push_str(&fraction);
    }
    let negative = value.is_sign_negative();
    let sign = match o.sign_display {
        Some("never") => "",
        Some("exceptZero") if zero => "",
        Some("always" | "exceptZero") if !negative => "+",
        Some("negative") if zero => "",
        _ if negative => "-",
        _ => "",
    };
    match o.style {
        Some("currency") => {
            let symbol = symbol(&code, o.currency_display);
            if sign == "-" && o.currency_sign == Some("accounting") {
                format!("({symbol}{text})")
            } else {
                format!("{sign}{symbol}{text}")
            }
        }
        Some("percent") => format!("{sign}{text}%"),
        _ => format!("{sign}{text}"),
    }
}

/// Direction marks are no syntax of numbers, and every space groups alike.
fn clean(text: &str) -> String {
    text.chars()
        .filter(|c| !matches!(c, '\u{61c}' | '\u{200e}' | '\u{200f}'))
        .map(|c| {
            if matches!(c, '\u{a0}' | '\u{202f}') {
                ' '
            } else {
                c
            }
        })
        .collect()
}

/// How a format separates and groups, read off what it writes.
struct Symbols {
    digits: Vec<char>,
    decimal: String,
    group: String,
    minus: String,
    primary: usize,
    secondary: usize,
}

impl Symbols {
    fn digit(&self, c: char) -> Option<u8> {
        let wide = ('\u{ff10}'..='\u{ff19}')
            .contains(&c)
            .then(|| c as u32 - 0xff10);
        let own = self.digits.iter().position(|digit| *digit == c);
        own.map(|at| at as u8)
            .or_else(|| c.to_digit(10).or(wide).map(|digit| digit as u8))
    }

    fn of(locale: &str, options: &NumberOptions) -> Self {
        let simple = NumberOptions {
            use_grouping: Some(false),
            ..Default::default()
        };
        let digits = (0..10)
            .filter_map(|n| clean(&write(f64::from(n), locale, &simple)).chars().last())
            .collect();
        let mut symbols = Self {
            digits,
            decimal: ".".into(),
            group: ",".into(),
            minus: "-".into(),
            primary: 3,
            secondary: 3,
        };
        let below = clean(&write(-1., locale, &simple));
        let minus: String = below
            .chars()
            .take_while(|c| symbols.digit(*c).is_none())
            .collect();
        if !minus.is_empty() {
            symbols.minus = minus;
        }
        let probe = NumberOptions {
            style: options.style,
            currency: options.currency,
            currency_display: options.currency_display,
            currency_sign: options.currency_sign,
            use_grouping: Some(true),
            minimum_fraction_digits: Some(1.),
            maximum_fraction_digits: Some(2.),
            ..Default::default()
        };
        let shown = clean(&write(-1_234_567_890_123.45, locale, &probe));
        // The runs of digits with what stands before each.
        let mut runs: Vec<(String, usize)> = Vec::new();
        let mut between = String::new();
        let mut inside = false;
        for c in shown.chars() {
            if symbols.digit(c).is_none() {
                between.push(c);
                inside = false;
            } else if inside {
                runs.last_mut().unwrap().1 += 1;
            } else {
                runs.push((std::mem::take(&mut between), 1));
                inside = true;
            }
        }
        if runs.len() > 1 {
            symbols.decimal = runs.pop().unwrap().0;
        }
        if runs.len() > 1 {
            symbols.primary = runs[runs.len() - 1].1;
            symbols.group = runs.pop().unwrap().0;
            symbols.secondary = if runs.len() > 1 {
                runs[runs.len() - 1].1
            } else {
                symbols.primary
            };
        }
        symbols
    }

    fn number(&self, text: &str, percent: bool) -> Option<f64> {
        let mut source: String = text
            .chars()
            .map(|c| self.digit(c).map_or(c, |digit| char::from(b'0' + digit)))
            .collect();
        let mut negative = false;
        for minus in [self.minus.as_str(), "-", "\u{2212}"] {
            if let Some(rest) = source.strip_prefix(minus) {
                source = rest.into();
                negative = true;
                break;
            }
        }
        if !negative && source.starts_with('+') {
            source.remove(0);
        }
        let mut parts = source.split(self.decimal.as_str());
        let chunks: Vec<&str> = parts.next()?.split(self.group.as_str()).collect();
        let fraction = parts.next().unwrap_or("");
        let digits = |text: &str| text.bytes().all(|c| c.is_ascii_digit());
        let last = chunks.len() - 1;
        let grouped = last == 0
            || chunks[last].len() == self.primary
                && chunks[1..last].iter().all(|c| c.len() == self.secondary)
                && (1..=self.secondary).contains(&chunks[0].len());
        let whole = chunks.concat();
        if parts.next().is_some()
            || !grouped
            || !digits(&whole)
            || !digits(fraction)
            || whole.is_empty() && fraction.is_empty()
        {
            return None;
        }
        let sign = if negative { "-" } else { "" };
        let value: f64 = format!("{sign}0{whole}.{fraction}0").parse().ok()?;
        let value = if percent { value / 100. } else { value };
        value.is_finite().then_some(value)
    }
}

/// The number of a text as JavaScript writes it.
fn plain_number(text: &str) -> Option<f64> {
    let text = text.trim();
    let known = text
        .bytes()
        .all(|c| c.is_ascii_digit() || matches!(c, b'.' | b'e' | b'E' | b'+' | b'-'));
    let value: f64 = known.then_some(text)?.parse().ok()?;
    value.is_finite().then_some(value)
}

/// The number that `text` writes in that format, with or without its adornments, or NaN.
pub fn number_from(text: &str, locale: &str, options: &NumberOptions) -> f64 {
    if is_plain(locale, options) {
        return plain_number(text).unwrap_or(f64::NAN);
    }
    let symbols = Symbols::of(locale, options);
    let percent = options.style == Some("percent");
    let source = clean(text);
    let source = source.trim();
    if let Some(value) = symbols.number(source, percent) {
        return value;
    }
    // What stands around the digits must be exactly what the format writes around that number.
    let around = |text: &str| -> Option<(String, String, String)> {
        let is_digit = |c: char| symbols.digit(c).is_some();
        let first = text.find(is_digit)?;
        let last = text.rfind(is_digit)?;
        let end = last + text[last..].chars().next()?.len_utf8();
        Some((
            text[..first].into(),
            text[first..end].into(),
            text[end..].into(),
        ))
    };
    let Some((prefix, middle, suffix)) = around(source) else {
        return f64::NAN;
    };
    let Some(amount) = symbols.number(&middle, percent) else {
        return f64::NAN;
    };
    [amount, -amount]
        .into_iter()
        .find(|value| {
            around(&clean(&write(*value, locale, options)))
                .is_some_and(|written| written.0 == prefix && written.2 == suffix)
        })
        .unwrap_or(f64::NAN)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What the application writes in its languages is also what a text is read by.
    #[test]
    fn an_application_writes_and_reads_its_own_language() {
        let plain = NumberOptions::default();
        set_number_writer(|value, locale, options| {
            (locale == "de-DE").then(|| {
                let decimal = NumberOptions {
                    style: None,
                    currency: None,
                    currency_display: None,
                    ..*options
                };
                let words = english(value, &decimal);
                let swapped = words.chars().map(|c| match c {
                    ',' => '.',
                    '.' => ',',
                    c => c,
                });
                let unit = options.currency.map_or("", |_| "\u{a0}€");
                swapped.collect::<String>() + unit
            })
        });
        assert_eq!(number_text(-1234.5, "de-DE", &plain), "-1.234,5");
        assert_eq!(number_from("-1.234,5", "de-DE", &plain), -1234.5);
        assert!(number_from("1,234.5", "de-DE", &plain).is_nan());
        let names = NumberOptions {
            style: Some("currency"),
            currency: Some("EUR"),
            currency_display: Some("name"),
            ..plain
        };
        assert!(can_format("de-DE", &names) && !can_format("en-US", &names));
        assert_eq!(number_from("8 €", "de-DE", &names), 8.);
        assert!(number_from("8 £", "de-DE", &names).is_nan());
    }
}
