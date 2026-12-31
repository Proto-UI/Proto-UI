//! Applies the style records that `lowerNativeStyles` of the compiler wrote.
//!
//! A record holds resolved longhands, so this file knows no token name. The build reports a token
//! or a longhand that GPUI cannot express, and the generated table then leaves it out.
use crate::letters::{Case, Split};
use gpui::*;
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Value {
    /// The colour of the text, as `currentColor`.
    Current,
    Number(f64),
    /// Pixels and a fraction of the containing block. Only one of them is not zero.
    Length(f32, f32),
    Text(&'static str),
    Shadows(&'static [Shadow]),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shadow {
    pub inset: bool,
    pub x: f32,
    pub y: f32,
    pub blur: f32,
    pub spread: f32,
    pub color: u32,
}

/// A token, its position in the cascade, the least width of the viewport that it needs, and its
/// longhands. A table is sorted by token.
pub type Record = (&'static str, i64, f32, &'static [(&'static str, Value)]);

/// The cascade of the tokens of one element. Each longhand keeps the value of the greatest position,
/// and of the last token among equal ones.
#[derive(Default)]
pub struct Cascade {
    orders: RefCell<HashMap<&'static str, i64>>,
    stated: Cell<Stated>,
    /// The colour of a ring offset. It waits for a token that draws the ring.
    offset: Cell<Option<Value>>,
}

/// What the tokens of an element state that a GPUI style has no place for. The caller gives the
/// letters to the content of the element, and fills its padding box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stated {
    /// Pixels and a share of the font size.
    pub spacing: Option<(f32, f32)>,
    pub case: Option<Case>,
    pub split: Option<Split>,
    pub padding_box: Option<bool>,
}

impl Stated {
    /// `other` wins where it states something.
    pub fn with(self, other: Self) -> Self {
        Self {
            spacing: other.spacing.or(self.spacing),
            case: other.case.or(self.case),
            split: other.split.or(self.split),
            padding_box: other.padding_box.or(self.padding_box),
        }
    }

    fn take(&mut self, name: &str, value: Value) -> bool {
        match (name, value) {
            ("letterSpacing", Value::Length(pixels, em)) => self.spacing = Some((pixels, em)),
            ("textTransform", Value::Text(keyword)) => {
                self.case = Some(match keyword {
                    "uppercase" => Case::Upper,
                    "lowercase" => Case::Lower,
                    "capitalize" => Case::Capital,
                    _ => Case::None,
                })
            }
            ("overflowWrap", Value::Text(keyword)) => {
                self.split = Some(match keyword {
                    "anywhere" => Split::Anywhere,
                    "break-word" => Split::Word,
                    _ => Split::None,
                })
            }
            ("backgroundClip", Value::Text(keyword)) => {
                self.padding_box = Some(keyword == "padding-box")
            }
            _ => return false,
        }
        true
    }

    /// Fills only the padding box, which shows when the border is clear. GPUI fills a shadow without
    /// a blur, so one that is smaller by the border has the shape. Call it when the style is
    /// complete.
    pub fn fill_padding_box(self, style: &mut StyleRefinement) {
        let widths = &style.border_widths;
        let Some(AbsoluteLength::Pixels(width)) = widths.top else {
            return;
        };
        let even = [&widths.right, &widths.bottom, &widths.left].map(|side| *side == widths.top);
        if self.padding_box != Some(true) || width == px(0.) || even.contains(&false) {
            return;
        }
        let Some(color) = style
            .background
            .take()
            .and_then(|fill| fill.color()?.as_solid())
        else {
            return;
        };
        style.box_shadow.get_or_insert_default().push(BoxShadow {
            color,
            offset: point(px(0.), px(0.)),
            blur_radius: px(0.),
            spread_radius: -width,
            inset: false,
        });
    }
}

impl Cascade {
    /// Adds the longhands of `token` in a viewport of this width. A style that is still empty starts
    /// a new element, so one cascade serves elements that take their tokens one after the other.
    /// Generated code resolves the tokens of an element before it sets any other style.
    ///
    /// # Panics
    /// When the table has no such token, because the build did not see it.
    pub fn apply(&self, table: &[Record], viewport: f32, token: &str, style: &mut StyleRefinement) {
        let Ok(at) = table.binary_search_by_key(&token, |record| record.0) else {
            panic!("no native style record for {token:?}");
        };
        let mut orders = self.orders.borrow_mut();
        if *style == StyleRefinement::default() {
            orders.clear();
            self.stated.take();
            self.offset.take();
        }
        let (_, order, from, longhands) = table[at];
        if viewport < from {
            return;
        }
        // Another color can win over that of the neutral line, but glass still replaces the border.
        let line = longhands.iter().any(|(name, _)| *name == "glassLine")
            || style.border_color.is_some_and(is_glass_line);
        for &(name, value) in longhands {
            // The colour of the theme is for a ring that no token colours, also with a clear one.
            // A box that is clipped away stays clear, whatever its opacity.
            let stated = match name {
                "opacity" => orders.contains_key("clip"),
                "ringFallback" => orders.contains_key("ringColor"),
                "ringOffsetFallback" => orders.contains_key("ringOffsetColor"),
                _ => false,
            };
            if !stated && orders.get(name).is_none_or(|set| *set <= order) {
                orders.insert(name, order);
                let mut stated = self.stated.get();
                if stated.take(name, value) {
                    self.stated.set(stated);
                    // The style is not empty any more, so the next token is of the same element.
                    style.visibility = Some(Visibility::Visible);
                } else if matches!(name, "ringOffsetColor" | "ringOffsetFallback") {
                    self.offset.set(Some(value));
                    ring(style);
                } else {
                    set(name, value, style);
                }
            }
        }
        if orders.contains_key("ringWidth") || orders.contains_key("ringFallback") {
            if let Some(color) = self.offset.take() {
                tint(ring(style).1, color);
            }
        }
        if line {
            style.border_color = style.border_color.map(glass_line);
        }
    }

    /// What the tokens of the last element state beyond its style.
    pub fn stated(&self) -> Stated {
        self.stated.get()
    }
}

/// `0xAARRGGBB`
fn argb(value: u32) -> Hsla {
    rgba(value.rotate_left(8)).into()
}

/// Far less than one of the 255 steps of an alpha that a record holds, so nobody can see it.
const LINE: f32 = 1. / 65536.;

/// Marks the color of a border that the edge of glass replaces. The part and its glass share only
/// the style, which has no other place for this.
fn glass_line(color: Hsla) -> Hsla {
    match color.a > 0. && !is_glass_line(color) {
        true => color.alpha(color.a - LINE),
        false => color,
    }
}

pub(crate) fn is_glass_line(color: Hsla) -> bool {
    let steps = (color.a + LINE) * 255.;
    color.a > 0. && (steps - steps.round()).abs() < LINE * 64.
}

impl Value {
    fn px(self) -> Pixels {
        px(match self {
            Value::Number(value) => value as f32,
            Value::Length(value, _) => value,
            _ => 0.,
        })
    }
    fn number(self) -> f32 {
        match self {
            Value::Number(value) => value as f32,
            _ => 0.,
        }
    }
    fn color(self) -> Option<Hsla> {
        match self {
            Value::Number(value) => Some(argb(value as u32)),
            _ => None,
        }
    }
    fn definite(self) -> DefiniteLength {
        match self {
            Value::Length(0., fraction) if fraction != 0. => DefiniteLength::Fraction(fraction),
            _ => self.px().into(),
        }
    }
    fn length(self) -> Length {
        match self {
            Value::Text(_) => Length::Auto,
            _ => self.definite().into(),
        }
    }
}

/// The layers of a ring and of its offset. CSS has the first shadow in front, and GPUI paints each
/// one over those before it, so a style has the layers in the opposite order with these two last.
fn ring(style: &mut StyleRefinement) -> (&mut BoxShadow, &mut BoxShadow) {
    let layers = style.box_shadow.get_or_insert_with(Vec::new);
    if layers.is_empty() {
        let hidden = BoxShadow {
            color: transparent_black(),
            offset: point(px(0.), px(0.)),
            blur_radius: px(0.),
            spread_radius: px(0.),
            inset: false,
        };
        layers.extend([hidden.clone(), hidden]);
    }
    let [.., ring, offset] = &mut layers[..] else {
        unreachable!("a style with shadows has both layers");
    };
    (ring, offset)
}

fn set(name: &str, value: Value, style: &mut StyleRefinement) {
    let keyword = match value {
        Value::Text(text) => text,
        _ => "",
    };
    match name {
        "display" => {
            style.display = Some(match keyword {
                "flex" | "inline-flex" => Display::Flex,
                "grid" | "inline-grid" => Display::Grid,
                "none" => Display::None,
                _ => Display::Block,
            })
        }
        "position" => {
            style.position = Some(if keyword == "absolute" {
                Position::Absolute
            } else {
                Position::Relative
            })
        }
        "flexDirection" => {
            style.flex_direction = Some(match keyword {
                "column" => FlexDirection::Column,
                "row-reverse" => FlexDirection::RowReverse,
                "column-reverse" => FlexDirection::ColumnReverse,
                _ => FlexDirection::Row,
            })
        }
        "flexWrap" => {
            style.flex_wrap = Some(match keyword {
                "wrap" => FlexWrap::Wrap,
                "wrap-reverse" => FlexWrap::WrapReverse,
                _ => FlexWrap::NoWrap,
            })
        }
        "alignItems" => style.align_items = align(keyword),
        "alignSelf" => style.align_self = align(keyword),
        "justifyContent" => {
            style.justify_content = Some(match keyword {
                "center" => JustifyContent::Center,
                "flex-end" => JustifyContent::FlexEnd,
                "space-between" => JustifyContent::SpaceBetween,
                "space-around" => JustifyContent::SpaceAround,
                _ => JustifyContent::FlexStart,
            })
        }
        "gridColumns" => {
            style.grid_cols = Some(GridTemplate {
                repeat: value.number() as u16,
                min_size: GridTemplateMinSize::Zero,
            })
        }
        "gridSpan" => {
            style.grid_location = Some(GridLocation {
                column: match value {
                    Value::Text(_) => GridPlacement::Line(1)..GridPlacement::Line(-1),
                    _ => GridPlacement::Span(value.number() as u16)..GridPlacement::Auto,
                },
                ..Default::default()
            })
        }
        "flexGrow" => style.flex_grow = Some(value.number()),
        "flexShrink" => style.flex_shrink = Some(value.number()),
        "flexBasis" => style.flex_basis = Some(value.length()),
        "rowGap" => style.gap.height = Some(value.definite()),
        "columnGap" => style.gap.width = Some(value.definite()),
        "width" => style.size.width = Some(value.length()),
        "height" => style.size.height = Some(value.length()),
        "aspectRatio" => style.aspect_ratio = Some(value.number()),
        "minWidth" => style.min_size.width = Some(value.length()),
        "minHeight" => style.min_size.height = Some(value.length()),
        "maxWidth" => style.max_size.width = Some(value.length()),
        "maxHeight" => style.max_size.height = Some(value.length()),
        "top" => style.inset.top = Some(value.length()),
        "right" => style.inset.right = Some(value.length()),
        "bottom" => style.inset.bottom = Some(value.length()),
        "left" => style.inset.left = Some(value.length()),
        "paddingTop" => style.padding.top = Some(value.definite()),
        "paddingRight" => style.padding.right = Some(value.definite()),
        "paddingBottom" => style.padding.bottom = Some(value.definite()),
        "paddingLeft" => style.padding.left = Some(value.definite()),
        "marginTop" => style.margin.top = Some(value.length()),
        "marginRight" => style.margin.right = Some(value.length()),
        "marginBottom" => style.margin.bottom = Some(value.length()),
        "marginLeft" => style.margin.left = Some(value.length()),
        "borderTopWidth" => style.border_widths.top = Some(value.px().into()),
        "borderRightWidth" => style.border_widths.right = Some(value.px().into()),
        "borderBottomWidth" => style.border_widths.bottom = Some(value.px().into()),
        "borderLeftWidth" => style.border_widths.left = Some(value.px().into()),
        "borderColor" => style.border_color = value.color(),
        "radiusTopLeft" => style.corner_radii.top_left = Some(value.px().into()),
        "radiusTopRight" => style.corner_radii.top_right = Some(value.px().into()),
        "radiusBottomRight" => style.corner_radii.bottom_right = Some(value.px().into()),
        "radiusBottomLeft" => style.corner_radii.bottom_left = Some(value.px().into()),
        "background" => style.background = value.color().map(Into::into),
        // Without a colour of its own the element takes the one around it, which is `currentColor`.
        "color" => style.text.color = value.color(),
        "fontSize" => style.text.font_size = Some(value.px().into()),
        "lineHeight" => style.text.line_height = Some(value.definite()),
        "fontWeight" => style.text.font_weight = Some(FontWeight(value.number())),
        "fontFamily" => style.text.font_family = Some(SharedString::new_static(keyword)),
        "fontStyle" => {
            style.text.font_style = Some(if keyword == "italic" {
                FontStyle::Italic
            } else {
                FontStyle::Normal
            })
        }
        "fontVariantNumeric" => {
            style.text.font_features = Some(FontFeatures(std::sync::Arc::new(
                if keyword == "tabular-nums" {
                    vec![("tnum".into(), 1)]
                } else {
                    Vec::new()
                },
            )))
        }
        "textOverflow" => {
            style.text.text_overflow =
                (keyword == "ellipsis").then(|| TextOverflow::Truncate("…".into()))
        }
        "clip" => style.opacity = Some(0.),
        "textAlign" => {
            style.text.text_align = Some(match keyword {
                "center" => TextAlign::Center,
                "right" | "end" => TextAlign::Right,
                _ => TextAlign::Left,
            })
        }
        "whiteSpace" => {
            style.text.white_space = Some(if keyword == "nowrap" {
                WhiteSpace::Nowrap
            } else {
                WhiteSpace::Normal
            })
        }
        "textDecoration" => {
            let thickness = px(1.);
            style.text.underline = (keyword == "underline").then(|| UnderlineStyle {
                thickness,
                ..Default::default()
            });
            style.text.strikethrough = (keyword == "line-through").then(|| StrikethroughStyle {
                thickness,
                ..Default::default()
            });
        }
        "opacity" => style.opacity = Some(value.number()),
        "overflowX" => style.overflow.x = Some(overflow(keyword)),
        "overflowY" => style.overflow.y = Some(overflow(keyword)),
        "cursor" => {
            style.mouse_cursor = Some(match keyword {
                "pointer" => CursorStyle::PointingHand,
                "not-allowed" => CursorStyle::OperationNotAllowed,
                "text" => CursorStyle::IBeam,
                _ => CursorStyle::Arrow,
            })
        }
        "ringOffsetWidth" => {
            let (ring, offset) = ring(style);
            let width = ring.spread_radius - offset.spread_radius;
            offset.spread_radius = value.px();
            ring.spread_radius = value.px() + width;
        }
        "ringWidth" => {
            let (ring, offset) = ring(style);
            ring.spread_radius = offset.spread_radius + value.px();
        }
        "ringColor" | "ringFallback" => tint(ring(style).0, value),
        // The offset stays outside the box.
        "ringInset" => ring(style).0.inset = value.number() == 1.,
        "shadow" => {
            if let Value::Shadows(shadows) = value {
                ring(style);
                let layers = style.box_shadow.as_mut().unwrap();
                let shadows = shadows.iter().rev().map(|shadow| BoxShadow {
                    color: argb(shadow.color),
                    offset: point(px(shadow.x), px(shadow.y)),
                    blur_radius: px(shadow.blur),
                    spread_radius: px(shadow.spread),
                    inset: shadow.inset,
                });
                layers.splice(..layers.len() - 2, shadows);
            }
        }
        // An element without a listener lets every press through, and a disabled part ignores them.
        // `nativeStyleDiagnostics` refuses `none` on a part that is enabled and has listeners.
        "pointerEvents" => {}
        // `apply` marks the color of the border.
        "glassLine" => {}
        // GPUI has no transform. A box that moves by its insets keeps its place in the layout.
        "translateX" => style.inset.left = Some(value.length()),
        "translateY" => style.inset.top = Some(value.length()),
        _ => panic!("GPUI has no style property for {name}"),
    }
}

fn tint(layer: &mut BoxShadow, value: Value) {
    if let Some(color) = value.color() {
        layer.color = color;
    }
}

fn align(keyword: &str) -> Option<AlignItems> {
    Some(match keyword {
        "center" => AlignItems::Center,
        "flex-start" => AlignItems::FlexStart,
        "flex-end" => AlignItems::FlexEnd,
        "baseline" => AlignItems::Baseline,
        "stretch" => AlignItems::Stretch,
        _ => return None,
    })
}

fn overflow(keyword: &str) -> Overflow {
    match keyword {
        "hidden" => Overflow::Hidden,
        "clip" => Overflow::Clip,
        _ => Overflow::Visible,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    const TABLE: &[Record] = &[
        (
            "leading-none",
            9,
            0.,
            &[("lineHeight", Value::Length(0., 1.))],
        ),
        (
            "text-sm",
            1,
            0.,
            &[
                ("fontSize", Value::Length(14., 0.)),
                ("lineHeight", Value::Length(20., 0.)),
            ],
        ),
    ];

    #[test]
    fn current_color_takes_the_place_of_a_colour() {
        const TABLE: &[Record] = &[
            ("dark:text-current", 1, 0., &[("color", Value::Current)]),
            (
                "text-white",
                0,
                0.,
                &[("color", Value::Number(4294967295.))],
            ),
        ];
        let (cascade, mut style) = (Cascade::default(), StyleRefinement::default());
        cascade.apply(TABLE, 390., "text-white", &mut style);
        assert!(style.text.color.is_some());
        cascade.apply(TABLE, 390., "dark:text-current", &mut style);
        assert_eq!(style.text.color, None);
    }

    #[test]
    fn a_clipped_box_stays_clear() {
        const TABLE: &[Record] = &[
            ("opacity-100", 1, 0., &[("opacity", Value::Number(1.))]),
            ("sr-only", 0, 0., &[("clip", Value::Text("all"))]),
        ];
        for tokens in [["sr-only", "opacity-100"], ["opacity-100", "sr-only"]] {
            let (cascade, mut style) = (Cascade::default(), StyleRefinement::default());
            for token in tokens {
                cascade.apply(TABLE, 390., token, &mut style);
            }
            assert_eq!(style.opacity, Some(0.));
        }
    }

    #[test]
    fn a_ring_keeps_its_colour_and_its_side() {
        const TABLE: &[Record] = &[
            (
                "ring-2",
                0,
                0.,
                &[
                    ("ringWidth", Value::Length(2., 0.)),
                    ("ringFallback", Value::Number(4278190335.)),
                ],
            ),
            (
                "ring-primary/0",
                1,
                0.,
                &[
                    ("ringColor", Value::Number(0.)),
                    ("ringFallback", Value::Number(4278190335.)),
                ],
            ),
        ];
        let color = |tokens: &[&str]| {
            let (cascade, mut style) = (Cascade::default(), StyleRefinement::default());
            for token in tokens {
                cascade.apply(TABLE, 390., token, &mut style);
            }
            style.box_shadow.unwrap()[0].color
        };
        assert_eq!(color(&["ring-2"]), argb(0xff0000ff));
        assert_eq!(color(&["ring-2", "ring-primary/0"]), argb(0));
        assert_eq!(color(&["ring-primary/0", "ring-2"]), argb(0));
        let mut style = StyleRefinement::default();
        Cascade::default().apply(
            &[("ring-inset", 0, 0., &[("ringInset", Value::Number(1.))])],
            390.,
            "ring-inset",
            &mut style,
        );
        let layers = style.box_shadow.unwrap();
        assert_eq!((layers[0].inset, layers[1].inset), (true, false));
        // The offset shows only with a ring, whichever comes first.
        const OFFSET: Record = (
            "ring-offset-black",
            1,
            0.,
            &[("ringOffsetColor", Value::Number(4278190080.))],
        );
        let offset = |tokens: &[&str]| {
            let (cascade, mut style) = (Cascade::default(), StyleRefinement::default());
            for token in tokens {
                cascade.apply(&[TABLE[0], OFFSET], 390., token, &mut style);
            }
            style.box_shadow.unwrap()[1].color
        };
        // The offset covers the ring, and both cover the shadow.
        const SHADOW: Record = (
            "shadow",
            0,
            0.,
            &[(
                "shadow",
                Value::Shadows(&[Shadow {
                    x: 0.,
                    y: 1.,
                    blur: 2.,
                    spread: 0.,
                    color: 0xff00ff00,
                    inset: false,
                }]),
            )],
        );
        let mut style = StyleRefinement::default();
        for token in ["ring-2", "ring-offset-black", "shadow"] {
            Cascade::default().apply(&[TABLE[0], OFFSET, SHADOW], 390., token, &mut style);
        }
        let layers = style.box_shadow.unwrap();
        assert_eq!(layers.len(), 3);
        assert_eq!(
            (layers[0].color, layers[1].color),
            (argb(0xff00ff00), argb(0xff0000ff))
        );
        assert_eq!(offset(&["ring-offset-black"]), transparent_black());
        assert_eq!(offset(&["ring-offset-black", "ring-2"]), argb(0xff000000));
        assert_eq!(offset(&["ring-2", "ring-offset-black"]), argb(0xff000000));
    }

    /// The order in which generated code styles a root and a `span` inside it.
    #[test]
    fn a_background_can_end_at_the_border() {
        const TABLE: &[Record] = &[
            (
                "bg-clip-padding",
                2,
                0.,
                &[("backgroundClip", Value::Text("padding-box"))],
            ),
            (
                "bg-red",
                1,
                0.,
                &[("background", Value::Number(4294901760.))],
            ),
            (
                "border-4",
                0,
                0.,
                &[
                    ("borderTopWidth", Value::Length(4., 0.)),
                    ("borderRightWidth", Value::Length(4., 0.)),
                    ("borderBottomWidth", Value::Length(4., 0.)),
                    ("borderLeftWidth", Value::Length(4., 0.)),
                ],
            ),
        ];
        let (cascade, mut style) = (Cascade::default(), StyleRefinement::default());
        for token in ["bg-clip-padding", "border-4", "bg-red"] {
            cascade.apply(TABLE, 390., token, &mut style);
        }
        cascade.stated().fill_padding_box(&mut style);
        assert!(style.background.is_none());
        let fill = &style.box_shadow.unwrap()[0];
        assert_eq!((fill.spread_radius, fill.color.a), (px(-4.), 1.));
    }

    #[test]
    fn a_row_keeps_its_own_cascade() {
        let cascade = Cascade::default();
        let (mut root, mut child) = (StyleRefinement::default(), StyleRefinement::default());
        cascade.apply(TABLE, 390., "leading-none", &mut root);
        cascade.apply(TABLE, 390., "text-sm", &mut root);
        assert_eq!(root.text.line_height, Some(relative(1.)));
        cascade.apply(TABLE, 390., "text-sm", &mut child);
        child.display.get_or_insert(Display::Flex);
        assert_eq!(child.text.line_height, Some(px(20.).into()));
        assert_eq!(child.display, Some(Display::Flex));
    }
}
