//! What CSS gives to a text and GPUI does not have: letter spacing, `text-transform`, and a line
//! that is as high as the text around it asks for.
//!
//! GPUI passes its own text style down while it lays out the elements. [`within`] does the same for
//! letters, and [`text`] reads them. It also breaks its lines as CSS does: a word stays whole, and a
//! box gets as narrow as its longest word.
use crate::style::Stated;
use gpui::*;
use std::{cell::Cell, rc::Rc, sync::Arc};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Case {
    #[default]
    None,
    Upper,
    Lower,
    Capital,
}

impl Case {
    fn apply(self, text: String) -> SharedString {
        match self {
            Case::None => text.into(),
            Case::Upper => text.to_uppercase().into(),
            Case::Lower => text.to_lowercase().into(),
            Case::Capital => {
                // An apostrophe does not end a word, and a sign does not start one.
                let mut inside = false;
                let mut out = String::with_capacity(text.len());
                for letter in text.chars() {
                    if letter.is_alphabetic() && !inside {
                        out.extend(letter.to_uppercase());
                    } else {
                        out.push(letter);
                    }
                    inside = letter.is_alphanumeric()
                        || letter == '_'
                        || inside && (joins(letter) || matches!(letter, '\'' | '\u{2019}'));
                }
                out.into()
            }
        }
    }
}

/// Where a word can end that is wider than its box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Split {
    #[default]
    None,
    /// After any letter. The word still makes its box as wide as itself where the box has the choice.
    Word,
    /// After any letter.
    Anywhere,
}

/// Whether a sign belongs to the letter before it.
fn joins(letter: char) -> bool {
    matches!(letter, '\u{300}'..='\u{36F}' | '\u{1AB0}'..='\u{1AFF}' | '\u{1DC0}'..='\u{1DFF}'
        | '\u{200D}' | '\u{20D0}'..='\u{20FF}' | '\u{FE00}'..='\u{FE0F}' | '\u{FE20}'..='\u{FE2F}')
}

/// The letters that an element gives to the texts in it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Letters {
    pub spacing: Pixels,
    pub case: Case,
    pub split: Split,
}

thread_local! {
    static AROUND: Cell<Letters> = const {
        Cell::new(Letters { spacing: px(0.), case: Case::None, split: Split::None })
    };
}

impl Letters {
    pub fn around() -> Self {
        AROUND.get()
    }

    /// The letters inside an element with this style, from those around it. A spacing in `em` takes
    /// the font size of the element that states it, and goes down in pixels.
    pub fn of(stated: Stated, style: &StyleRefinement, window: &Window) -> Self {
        let around = AROUND.get();
        let size = style
            .text
            .font_size
            .unwrap_or(window.text_style().font_size);
        Self {
            spacing: stated.spacing.map_or(around.spacing, |(pixels, em)| {
                px(pixels) + size.to_pixels(window.rem_size()) * em
            }),
            case: stated.case.unwrap_or(around.case),
            split: stated.split.unwrap_or(around.split),
        }
    }
}

/// An element that is built when GPUI lays it out, so `build` can read the text style and the
/// letters around it. The texts in it have the letters that `build` returns.
pub fn within(
    build: impl FnOnce(&mut Window, &mut App) -> (AnyElement, Letters) + 'static,
) -> Within {
    Within(Some(Box::new(build)))
}

type Build = Box<dyn FnOnce(&mut Window, &mut App) -> (AnyElement, Letters)>;
pub struct Within(Option<Build>);

impl Element for Within {
    type RequestLayoutState = AnyElement;
    type PrepaintState = ();

    fn id(&self) -> Option<ElementId> {
        None
    }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, AnyElement) {
        let build = self.0.take().expect("an element is laid out once");
        let (mut element, letters) = build(window, cx);
        let around = AROUND.replace(letters);
        let id = element.request_layout(window, cx);
        AROUND.set(around);
        (id, element)
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        element: &mut AnyElement,
        window: &mut Window,
        cx: &mut App,
    ) {
        element.prepaint(window, cx);
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        element: &mut AnyElement,
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) {
        element.paint(window, cx);
    }
}

/// The text style of a block around one inline box.
pub struct Strut {
    system: Rc<WindowTextSystem>,
    style: TextStyle,
    rem: Pixels,
}

impl Strut {
    pub fn new(window: &Window) -> Self {
        Self {
            system: window.text_system().clone(),
            style: window.text_style(),
            rem: window.rem_size(),
        }
    }

    /// What a line of this style has above and below its baseline.
    fn sides(&self, style: &TextStyle) -> (Pixels, Pixels) {
        let size = style.font_size.to_pixels(self.rem);
        let line = style.line_height.to_pixels(size.into(), self.rem);
        let font = self.system.resolve_font(&style.font());
        let above = self.system.ascent(font, size);
        // Some platforms give the descent below zero.
        let below = self.system.descent(font, size).abs();
        let room = (line - above - below) / 2.;
        (room + above, room + below)
    }

    /// Gives the inline box the line of its block: its own text and the block's, on one baseline.
    /// GPUI centres a text in its line, so the box moves by the rest.
    pub fn fit(&self, style: &mut StyleRefinement) {
        let mut own = self.style.clone();
        own.refine(&style.text);
        let (outer, inner) = (self.sides(&self.style), self.sides(&own));
        let (above, below) = (outer.0.max(inner.0), outer.1.max(inner.1));
        let line = above + below;
        style.text.line_height = Some(line.into());
        let shift = above - inner.0 - (line - inner.0 - inner.1) / 2.;
        if shift != px(0.) {
            style.inset.top = Some(shift.into());
        }
    }
}

/// A text with the letters of the elements around it.
pub fn text(value: impl Into<SharedString>) -> Text {
    Text(value.into())
}

pub struct Text(SharedString);

/// The lines of a text as they are written, before the width of the box is known.
#[derive(Clone)]
pub struct Shaped {
    line: ShapedLine,
    /// The ellipsis of a box that cuts its text.
    ellipsis: Option<ShapedLine>,
    line_height: Pixels,
    wraps: bool,
    split: Split,
    scale: f32,
    align: TextAlign,
}

impl Element for Text {
    type RequestLayoutState = Shaped;
    type PrepaintState = Vec<ShapedLine>;

    fn id(&self) -> Option<ElementId> {
        None
    }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }
    fn a11y_role(&self) -> Option<accesskit::Role> {
        Some(accesskit::Role::Label)
    }
    fn write_a11y_info(&self, node: &mut accesskit::Node) {
        node.set_value(self.0.to_string());
    }
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        _: &mut App,
    ) -> (LayoutId, Shaped) {
        let shaped = Shaped::new(&self.0, AROUND.get(), window);
        let measured = shaped.clone();
        let id = window.request_measured_layout(Style::default(), move |known, room, _, _| {
            // The least width of a text: only `Anywhere` counts the places inside a word.
            let least = known.width.is_none() && room.width == AvailableSpace::MinContent;
            let split = match measured.split {
                Split::Anywhere => true,
                Split::Word => !least,
                Split::None => false,
            };
            let width = known.width.or(match room.width {
                AvailableSpace::Definite(width) => Some(width),
                // The longest word.
                AvailableSpace::MinContent => Some(px(0.)),
                AvailableSpace::MaxContent => None,
            });
            let lines = measured.fill(width, split);
            let width = lines
                .iter()
                .map(|line| line.width())
                .fold(px(0.), Pixels::max);
            // GPUI rounds a measured size up to device pixels, so a row of texts gets too wide.
            let near = (width.as_f32() * measured.scale).round() / measured.scale;
            size(px(near), measured.line_height * lines.len() as f32)
        });
        (id, shaped)
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        shaped: &mut Shaped,
        _: &mut Window,
        _: &mut App,
    ) -> Vec<ShapedLine> {
        shaped.fill(Some(bounds.size.width), shaped.split != Split::None)
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        shaped: &mut Shaped,
        lines: &mut Vec<ShapedLine>,
        window: &mut Window,
        cx: &mut App,
    ) {
        let mut origin = bounds.origin;
        for line in lines {
            // A glyph that the atlas has no room for is left out, as GPUI does it.
            let _ = line.paint(
                origin,
                shaped.line_height,
                shaped.align,
                Some(bounds.size.width),
                window,
                cx,
            );
            origin.y += shaped.line_height;
        }
    }
}

impl Shaped {
    fn new(text: &SharedString, letters: Letters, window: &Window) -> Self {
        let mut style = window.text_style();
        let spacing = letters.spacing;
        if spacing != px(0.) {
            // CSS joins no letters that have a space between them.
            let mut features = style.font_features.0.to_vec();
            features.extend(["liga", "clig"].map(|name| (name.into(), 0)));
            style.font_features = FontFeatures(Arc::new(features));
        }
        // CSS joins the spaces and the line breaks of the source.
        let words: Vec<_> = text.split_ascii_whitespace().collect();
        let text = letters.case.apply(words.join(" "));
        let font_size = style.font_size.to_pixels(window.rem_size());
        let line_height = style
            .line_height
            .to_pixels(font_size.into(), window.rem_size());
        let shape = |text: &str| {
            let run = style.to_run(text.len());
            let system = window.text_system();
            let text = SharedString::from(text.to_string());
            space(system.shape_line(text, font_size, &[run], None), spacing)
        };
        Self {
            line: shape(&text),
            ellipsis: match &style.text_overflow {
                Some(TextOverflow::Truncate(mark)) => Some(shape(mark)),
                _ => None,
            },
            line_height: window.pixel_snap(line_height),
            scale: window.scale_factor(),
            wraps: style.white_space == WhiteSpace::Normal,
            split: letters.split,
            align: style.text_align,
        }
    }

    /// The lines in a box of this width.
    fn fill(&self, width: Option<Pixels>, split: bool) -> Vec<ShapedLine> {
        // A box with the width of its text can lose this much of it to rounding.
        let width = width.map(|width| width + px(0.51 / self.scale));
        match (width, &self.ellipsis) {
            (Some(width), _) if self.wraps => wrap(&self.line, width, split),
            (Some(width), Some(mark)) if self.line.width() > width => {
                vec![cut(&self.line, mark, width)]
            }
            _ => vec![self.line.clone()],
        }
    }
}

/// Puts the spacing after each letter.
fn space(mut line: ShapedLine, spacing: Pixels) -> ShapedLine {
    if spacing == px(0.) {
        return line;
    }
    let text = line.text.clone();
    let mut count = 0.;
    // The glyphs of one letter, such as its accent, have one index or are signs after it.
    let mut last = None;
    let runs = line
        .runs
        .iter()
        .map(|run| ShapedRun {
            font_id: run.font_id,
            glyphs: run
                .glyphs
                .iter()
                .map(|glyph| {
                    let mut glyph = glyph.clone();
                    let sign = text[glyph.index..].chars().next().is_some_and(joins);
                    if last.is_some_and(|last| last != glyph.index) && !sign {
                        count += 1.;
                    }
                    last = Some(glyph.index);
                    glyph.position.x += spacing * count;
                    glyph
                })
                .collect(),
        })
        .collect();
    if last.is_some() {
        count += 1.;
    }
    *line = Arc::new(LineLayout {
        font_size: line.font_size,
        width: line.width + spacing * count,
        ascent: line.ascent,
        descent: line.descent,
        len: line.len,
        runs,
    });
    line
}

/// A space where a line can end. The others hold the words beside them together.
fn is_space(letter: char) -> bool {
    letter.is_whitespace() && !matches!(letter, '\u{A0}' | '\u{2007}' | '\u{202F}')
}

/// Whether a line can end between two letters: after a space, after a hyphen inside a word, and on
/// each side of a CJK letter. A closing sign stays at the end of its line and an opening one at the
/// start.
fn breaks(before: char, after: char) -> bool {
    let cjk = |letter| matches!(letter, '\u{2E80}'..='\u{9FFF}' | '\u{AC00}'..='\u{D7AF}' | '\u{F900}'..='\u{FAFF}' | '\u{FF01}'..='\u{FF60}');
    let opens = matches!(
        before,
        '(' | '['
            | '{'
            | '\u{2018}'
            | '\u{201C}'
            | '（'
            | '［'
            | '｛'
            | '｟'
            | '〈'
            | '《'
            | '「'
            | '『'
            | '【'
            | '〔'
            | '〖'
            | '〘'
            | '〚'
            | '〝'
    );
    let closes = matches!(
        after,
        ')' | ']'
            | '}'
            | ','
            | '.'
            | ':'
            | ';'
            | '!'
            | '?'
            | '%'
            | '/'
            | '\u{2019}'
            | '\u{201D}'
            | '\u{2026}'
            | '，'
            | '．'
            | '：'
            | '；'
            | '！'
            | '？'
            | '）'
            | '］'
            | '｝'
            | '｠'
            | '、'
            | '。'
            | '〉'
            | '》'
            | '」'
            | '』'
            | '】'
            | '〕'
            | '〗'
            | '〙'
            | '〛'
            | '〞'
            | '〟'
            | '々'
            | '・'
            | '〜'
    );
    if after.is_whitespace() || (before.is_whitespace() && !is_space(before)) {
        return false;
    }
    is_space(before)
        || (before == '-' && after.is_alphanumeric())
        || (cjk(before) || cjk(after)) && !opens && !closes && !joins(after)
}

/// Splits a line at the last place where it fits. A word that is wider than the box stays whole,
/// or ends after the last letter that fits.
fn wrap(line: &ShapedLine, width: Pixels, split: bool) -> Vec<ShapedLine> {
    let mut lines = Vec::new();
    let mut rest = line.clone();
    loop {
        let text = rest.text.clone();
        let mut fits = None;
        let mut before = None;
        for (at, letter) in text.char_indices() {
            if before.is_some_and(|before| breaks(before, letter)) {
                let end = text[..at].trim_end_matches(is_space).len();
                if rest.x_for_index(end) > width && fits.is_some() {
                    break;
                }
                fits = Some((end, at));
                if rest.x_for_index(end) > width {
                    break;
                }
            }
            before = Some(letter);
        }
        if split && fits.is_none_or(|(end, _)| rest.x_for_index(end) > width) {
            // The first letter stays, also when it does not fit.
            let ends = |at: usize| rest.x_for_index(at) <= width;
            fits = text
                .char_indices()
                .filter(|(_, letter)| !joins(*letter))
                .map(|(at, _)| at)
                .skip(1)
                .enumerate()
                .take_while(|&(count, at)| count == 0 || ends(at))
                .last()
                .map(|(_, at)| (at, at));
        }
        let Some((end, start)) = fits.filter(|_| rest.width() > width) else {
            lines.push(rest);
            return lines;
        };
        // The space at the end of a line takes no room.
        lines.push(rest.split_at(end).0);
        rest = rest.split_at(start).1;
    }
}

/// The start of a line that fits before `mark`, and `mark`.
fn cut(line: &ShapedLine, mark: &ShapedLine, width: Pixels) -> ShapedLine {
    let end = line
        .text
        .char_indices()
        .map(|(at, _)| at)
        .take_while(|&at| line.x_for_index(at) + mark.width() <= width)
        .last()
        .unwrap_or(0);
    let mut line = line.split_at(end).0;
    let mut runs = line.runs.clone();
    let at = line.width();
    for run in &mark.runs {
        let mut run = run.clone();
        run.glyphs.translate(end, at);
        runs.push(run);
    }
    *line = Arc::new(LineLayout {
        font_size: line.font_size,
        width: at + mark.width(),
        ascent: line.ascent,
        descent: line.descent,
        len: end,
        runs,
    });
    line
}

#[cfg(test)]
mod tests {
    use super::{breaks, Case};

    #[test]
    fn a_word_starts_where_css_starts_it() {
        let capital = |text: &str| Case::Capital.apply(text.into());
        assert_eq!(
            capital("(it's) well-known 3d a/b"),
            "(It's) Well-Known 3d A/B"
        );
        assert!(breaks(' ', 'k') && breaks('-', 'k'));
        assert!(breaks('好', '你') && !breaks('好', '，') && !breaks('（', '好'));
        assert!(!breaks('\u{A0}', 'k') && !breaks('0', '\u{A0}'));
    }
}
