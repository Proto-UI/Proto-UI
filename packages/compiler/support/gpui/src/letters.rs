//! What CSS gives to a text and GPUI does not have: letter spacing, `text-transform`, and a line
//! that is as high as the text around it asks for.
//!
//! GPUI passes its own text style down while it lays out the elements. [`within`] does the same for
//! letters, and [`text`] reads them. A text without either of them is a plain GPUI text.
use crate::style::Stated;
use gpui::*;
use std::{cell::Cell, sync::Arc};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Case {
    #[default]
    None,
    Upper,
    Lower,
    Capital,
}

impl Case {
    fn apply(self, text: SharedString) -> SharedString {
        match self {
            Case::None => text,
            Case::Upper => text.to_uppercase().into(),
            Case::Lower => text.to_lowercase().into(),
            Case::Capital => {
                let mut start = true;
                let mut out = String::with_capacity(text.len());
                for letter in text.chars() {
                    if start {
                        out.extend(letter.to_uppercase());
                    } else {
                        out.push(letter);
                    }
                    start = letter.is_whitespace() || letter == '-';
                }
                out.into()
            }
        }
    }
}

/// The letters that an element gives to the texts in it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Letters {
    pub spacing: Pixels,
    pub case: Case,
}

thread_local! {
    static AROUND: Cell<Letters> = const {
        Cell::new(Letters { spacing: px(0.), case: Case::None })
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

impl IntoElement for Within {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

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
    system: Arc<WindowTextSystem>,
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

pub enum Shown {
    Plain(AnyElement),
    Spaced(Spaced),
}

#[derive(Clone)]
pub struct Spaced {
    lines: Vec<ShapedLine>,
    /// The text again, and an ellipsis with its spacing, for a box that cuts it.
    ellipsis: Option<ShapedLine>,
    line_height: Pixels,
    wraps: bool,
    align: TextAlign,
}

impl IntoElement for Text {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for Text {
    type RequestLayoutState = Shown;
    type PrepaintState = Vec<ShapedLine>;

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
    ) -> (LayoutId, Shown) {
        let letters = AROUND.get();
        let value = letters.case.apply(self.0.clone());
        if letters.spacing == px(0.) {
            let mut element = value.into_any_element();
            return (element.request_layout(window, cx), Shown::Plain(element));
        }
        let spaced = Spaced::new(&value, letters.spacing, window);
        let measured = spaced.clone();
        let id = window.request_measured_layout(Style::default(), move |known, room, _, _| {
            let width = known.width.or(match room.width {
                AvailableSpace::Definite(width) => Some(width),
                _ => None,
            });
            let lines = measured.fill(width);
            size(
                lines
                    .iter()
                    .map(|line| line.width())
                    .fold(px(0.), Pixels::max)
                    .ceil(),
                measured.line_height * lines.len() as f32,
            )
        });
        (id, Shown::Spaced(spaced))
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        shown: &mut Shown,
        window: &mut Window,
        cx: &mut App,
    ) -> Vec<ShapedLine> {
        match shown {
            Shown::Plain(element) => {
                element.prepaint(window, cx);
                Vec::new()
            }
            Shown::Spaced(spaced) => spaced.fill(Some(bounds.size.width)),
        }
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        shown: &mut Shown,
        lines: &mut Vec<ShapedLine>,
        window: &mut Window,
        cx: &mut App,
    ) {
        match shown {
            Shown::Plain(element) => element.paint(window, cx),
            Shown::Spaced(spaced) => {
                let mut origin = bounds.origin;
                for line in lines {
                    // A glyph that the atlas has no room for is left out, as GPUI does it.
                    let _ = line.paint(
                        origin,
                        spaced.line_height,
                        spaced.align,
                        Some(bounds.size.width),
                        window,
                        cx,
                    );
                    origin.y += spaced.line_height;
                }
            }
        }
    }
}

impl Spaced {
    fn new(text: &str, spacing: Pixels, window: &Window) -> Self {
        let mut style = window.text_style();
        // CSS joins no letters that have a space between them.
        let mut features = style.font_features.0.to_vec();
        features.extend(["liga", "clig"].map(|name| (name.into(), 0)));
        style.font_features = FontFeatures(Arc::new(features));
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
            lines: text.split('\n').map(shape).collect(),
            ellipsis: match &style.text_overflow {
                Some(TextOverflow::Truncate(mark)) => Some(shape(mark)),
                _ => None,
            },
            line_height: window.pixel_snap(line_height),
            wraps: style.white_space == WhiteSpace::Normal,
            align: style.text_align,
        }
    }

    /// The lines in a box of this width.
    fn fill(&self, width: Option<Pixels>) -> Vec<ShapedLine> {
        let Some(width) = width else {
            return self.lines.clone();
        };
        self.lines
            .iter()
            .flat_map(|line| match &self.ellipsis {
                _ if self.wraps => wrap(line, width),
                Some(mark) if line.width() > width => vec![cut(line, mark, width)],
                _ => vec![line.clone()],
            })
            .collect()
    }
}

/// Puts the spacing after each letter.
fn space(mut line: ShapedLine, spacing: Pixels) -> ShapedLine {
    let mut count = 0.;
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
                    glyph.position.x += spacing * count;
                    count += 1.;
                    glyph
                })
                .collect(),
        })
        .collect();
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

/// Whether a line can end between two letters: after a space, after a hyphen inside a word, and on
/// each side of a CJK letter.
fn breaks(before: char, after: char) -> bool {
    let cjk = |letter| matches!(letter, '\u{2E80}'..='\u{9FFF}' | '\u{AC00}'..='\u{D7AF}' | '\u{F900}'..='\u{FAFF}');
    if after.is_whitespace() {
        return false;
    }
    before.is_whitespace()
        || (before == '-' && after.is_alphanumeric())
        || cjk(before)
        || cjk(after)
}

/// Splits a line at the last place where it fits. A word that is wider than the box stays whole.
fn wrap(line: &ShapedLine, width: Pixels) -> Vec<ShapedLine> {
    let mut lines = Vec::new();
    let mut rest = line.clone();
    loop {
        let text = rest.text.clone();
        let mut fits = None;
        let mut before = None;
        for (at, letter) in text.char_indices() {
            if before.is_some_and(|before| breaks(before, letter)) {
                let end = text[..at].trim_end().len();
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
