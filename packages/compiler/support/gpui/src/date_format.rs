//! The words of a date. English is built in; an application writes its other languages itself.
use std::{cell::RefCell, rc::Rc};

/// The parts of a date that a text names, with the values of `Intl.DateTimeFormat`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DateOptions<'a> {
    pub date_style: Option<&'a str>,
    pub weekday: Option<&'a str>,
    pub year: Option<&'a str>,
    pub month: Option<&'a str>,
    pub day: Option<&'a str>,
}

/// A day of the Gregorian calendar.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CivilDate {
    pub year: u32,
    /// 1 to 12.
    pub month: u32,
    /// 1 to 31.
    pub day: u32,
    /// 0 is Sunday.
    pub weekday: u32,
}

type Writer = Rc<dyn Fn(CivilDate, &str, &DateOptions) -> Option<String>>;

thread_local! {
    static WRITER: RefCell<Option<Writer>> = const { RefCell::new(None) };
}

/// Writes dates in the languages of the application, from its main thread. Where it gives
/// `None` a date is written in English.
pub fn set_date_writer(writer: impl Fn(CivilDate, &str, &DateOptions) -> Option<String> + 'static) {
    WRITER.with(|held| *held.borrow_mut() = Some(Rc::new(writer)));
}

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const WEEKDAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// The date `civil` (yyyy-mm-dd) in the words of `locale`; empty when there is no such date.
pub fn format_date(civil: &str, locale: &str, options: &DateOptions) -> String {
    let Some(date) = parse(civil) else {
        return String::new();
    };
    let writer = WRITER.with(|held| held.borrow().clone());
    writer
        .and_then(|write| write(date, locale, options))
        .unwrap_or_else(|| english(date, options))
}

fn parse(civil: &str) -> Option<CivilDate> {
    let bytes = civil.as_bytes();
    let digits = |from: usize, to: usize| {
        bytes[from..to].iter().try_fold(0, |value, byte| {
            byte.is_ascii_digit()
                .then(|| value * 10 + u32::from(byte - b'0'))
        })
    };
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let (year, month, day) = (digits(0, 4)?, digits(5, 7)?, digits(8, 10)?);
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let last = match month {
        2 => 28 + u32::from(leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    if day == 0 || day > last {
        return None;
    }
    // Zeller's congruence, whose year begins in March. 400 years hold whole weeks.
    let early = month < 3;
    let (y, m) = (year + 400 - u32::from(early), month + 12 * u32::from(early));
    let weekday = (day + 13 * (m + 1) / 5 + y + y / 4 - y / 100 + y / 400 + 6) % 7;
    Some(CivilDate {
        year,
        month,
        day,
        weekday,
    })
}

fn english(date: CivilDate, options: &DateOptions) -> String {
    let styled = |weekday, year, month| DateOptions {
        date_style: None,
        weekday,
        year: Some(year),
        month: Some(month),
        day: Some("numeric"),
    };
    let o = match options.date_style {
        Some("full") => styled(Some("long"), "numeric", "long"),
        Some("long") => styled(None, "numeric", "long"),
        Some("medium") => styled(None, "numeric", "short"),
        Some("short") => styled(None, "2-digit", "numeric"),
        _ => *options,
    };
    let word = |name: &str, style: &str| match style {
        "narrow" => name[..1].to_string(),
        "short" => name[..3].to_string(),
        _ => name.to_string(),
    };
    let number = |value: u32, style: &str| match style {
        "2-digit" => format!("{:02}", value % 100),
        _ => value.to_string(),
    };
    let weekday = o
        .weekday
        .map(|style| word(WEEKDAYS[date.weekday as usize], style));
    let day = o.day.map(|style| number(date.day, style));
    let year = o.year.map(|style| number(date.year, style));
    let named = !matches!(o.month, None | Some("numeric" | "2-digit"));
    let month = o.month.map(|style| {
        if named {
            word(MONTHS[date.month as usize - 1], style)
        } else {
            number(date.month, style)
        }
    });
    let rest = match month {
        Some(month) if named => {
            let comma = if day.is_some() { "," } else { "" };
            let first = [Some(month), day].into_iter().flatten();
            let first = first.collect::<Vec<_>>().join(" ");
            year.map_or(first.clone(), |year| format!("{first}{comma} {year}"))
        }
        month => [month, day, year]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("/"),
    };
    match weekday {
        None if rest.is_empty() => format!("{}/{}/{}", date.month, date.day, date.year),
        None => rest,
        Some(weekday) if rest.is_empty() => weekday,
        Some(weekday) if o.month.is_none() && o.year.is_none() => format!("{rest} {weekday}"),
        Some(weekday) => format!("{weekday}, {rest}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_date_is_a_day_that_exists() {
        for none in [
            "",
            "2026-02-29",
            "2026-13-01",
            "2026-1-011",
            "2026-00-10",
            "2026-04-31",
        ] {
            assert_eq!(format_date(none, "en-US", &DateOptions::default()), "");
        }
        assert_eq!(parse("2024-02-29").unwrap().weekday, 4);
        assert_eq!(parse("0000-01-01").unwrap().weekday, 6);
        assert_eq!(parse("2026-12-31").unwrap().weekday, 4);
    }

    #[test]
    fn english_dates_are_those_of_the_web() {
        let none = DateOptions::default();
        for (options, text) in [
            (none, "10/5/2026"),
            (
                DateOptions {
                    date_style: Some("full"),
                    ..none
                },
                "Monday, October 5, 2026",
            ),
            (
                DateOptions {
                    weekday: Some("long"),
                    day: Some("numeric"),
                    ..none
                },
                "5 Monday",
            ),
            (
                DateOptions {
                    date_style: Some("short"),
                    ..none
                },
                "10/5/26",
            ),
            (
                DateOptions {
                    month: Some("long"),
                    year: Some("numeric"),
                    ..none
                },
                "October 2026",
            ),
            (
                DateOptions {
                    weekday: Some("short"),
                    month: Some("numeric"),
                    day: Some("2-digit"),
                    ..none
                },
                "Mon, 10/05",
            ),
        ] {
            assert_eq!(format_date("2026-10-05", "en-US", &options), text);
        }
    }
}
