//! Glass over a background that the application states.
//!
//! GPUI cannot sample what is painted below an element. The application therefore states its
//! background with [`scene`], which also paints it. A glass part inside computes its picture from
//! that source and paints it as an image. Only the source shows through the glass: other content
//! between the scene and the part, and other glass, do not. A part that is painted outside the
//! scene, such as a deferred overlay, has no source and keeps its opaque background.
//!
//! GPUI does not draw a cached view again when the scene around it changes. Notify that view.
pub use crate::source::Source;
use crate::{
    B, G, I,
    source::{Pixmap, painted},
    style::is_glass_line,
};
use gpui::{accesskit as ak, *};
use image::RgbaImage;
use std::{cell::RefCell, fmt, panic::Location, rc::Rc, sync::Arc};

/// Opaque sRGB channels from 0 to 1.
pub type Rgb = [f32; 3];

/// Why a part shows its opaque background instead of glass.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The part asks for no glass now.
    NoCandidate,
    /// The part asks for more than one glass at once.
    CandidateConflict,
    /// No scene around the part, or one without a size, or a source with transparent pixels.
    SourceUnavailable,
    SourceTooLarge,
    CornersUnequal,
    /// The part has no opaque background of one colour, which glass falls back to.
    FallbackMissing,
    /// Nobody has stated whether the theme is light or dark.
    SchemeMissing,
    /// This preference asks for no glass.
    Preference(&'static str),
    /// Only regular glass has a measured tint.
    TintUnavailable,
    /// GPUI had no room for the picture.
    EngineUnsupported,
}
impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoCandidate => f.write_str("no-active-material-candidate"),
            Self::CandidateConflict => f.write_str("material-candidate-conflict"),
            Self::SourceUnavailable => f.write_str("source-unavailable"),
            Self::SourceTooLarge => f.write_str("source-too-large"),
            Self::CornersUnequal => f.write_str("corners-unequal"),
            Self::FallbackMissing => f.write_str("fallback-missing"),
            Self::SchemeMissing => f.write_str("scheme-missing"),
            Self::TintUnavailable => f.write_str("style-tint-unavailable"),
            Self::EngineUnsupported => f.write_str("engine-unsupported"),
            Self::Preference(name) => write!(f, "preference: {name}"),
        }
    }
}
impl std::error::Error for Refusal {}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Preference {
    #[default]
    Unknown,
    NoPreference,
    /// Less transparency, or more contrast.
    Restricted,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scheme {
    Light,
    Dark,
}

/// What GPUI cannot report. The application states it, once and after each change.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Preferences {
    pub transparency: Preference,
    pub contrast: Preference,
    /// GPUI forces no colours. An application that does states it.
    pub forced_colors: bool,
    /// Of the theme that the application shows, which can differ from that of the window.
    pub scheme: Option<Scheme>,
}
impl Global for Preferences {}
impl Preferences {
    /// States the preferences and draws every window again.
    pub fn state(self, cx: &mut App) {
        cx.set_global(self);
        cx.refresh_windows();
    }
    /// GPUI cannot report transparency and contrast, so glass does not wait for a statement about
    /// them. The report of a part says which preferences nobody has stated.
    fn admit(self) -> Result<(), Refusal> {
        for (name, restricted) in [
            (
                "reduced-transparency",
                self.transparency == Preference::Restricted,
            ),
            ("contrast", self.contrast == Preference::Restricted),
            ("forced-colors", self.forced_colors),
        ] {
            if restricted {
                return Err(Refusal::Preference(name));
            }
        }
        Ok(())
    }
}

/// The scenes around the element that GPUI prepaints now, the nearest last.
#[derive(Default)]
struct Scenes(Vec<(Arc<Source>, Bounds<Pixels>)>);
impl Global for Scenes {}

/// Paints `source` below `element` and states it to the glass inside. `element` must not have a
/// background of its own.
pub fn scene<E: IntoElement>(source: Arc<Source>, element: E) -> impl IntoElement {
    Scene(source, element.into_element())
}
struct Scene<E>(Arc<Source>, E);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Variant {
    Regular,
    Clear,
    /// Strongly blurred, without a bend, and with an even line at its edge.
    Frosted,
}

/// Everything that a picture of glass depends on. Lengths are logical pixels.
#[derive(Clone)]
pub struct Input {
    /// The box of the part. GPUI has put its edges on device pixels.
    pub size: Size<f32>,
    pub radius: f32,
    /// Device pixels for each logical pixel.
    pub scale: f32,
    pub variant: Variant,
    pub scheme: Scheme,
    /// The opaque style fill of tinted glass, channels from 0 to 1. `None` draws untinted glass.
    pub tint: Option<Rgb>,
    pub source: Arc<Source>,
    /// The top left of the part in the scene.
    pub origin: Point<f32>,
    pub scene: Size<f32>,
}
impl Input {
    /// The mean colour that the scene shows in a square of `span` around a place of the part.
    pub fn behind(&self, x: f32, y: f32, span: f32) -> Rgb {
        self.source.at(
            (self.origin.x + x) / self.scene.width,
            (self.origin.y + y) / self.scene.height,
            [span / self.scene.width, span / self.scene.height],
        )
    }
    fn same(&self, other: &Self) -> bool {
        let rest = |i: &Self| {
            (
                (i.size, i.radius, i.scale, i.origin, i.scene, i.tint),
                (i.variant, i.scheme),
            )
        };
        Arc::ptr_eq(&self.source, &other.source) && rest(self) == rest(other)
    }
}
/// sRGB with straight alpha: opaque in the shape, with alpha for the shadow and rim outside it.
pub struct Picture {
    pub rgba: RgbaImage,
    /// Device pixels around the box of the part, on every side.
    pub outset: u32,
}
/// The optical model, such as [`lens`](crate::lens::lens).
pub type Draw = fn(&Input) -> Picture;

/// Where glass comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    OwnedScene,
    InAppBackdrop,
}
/// What a part says about its material, whichever glass it asks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Slot {
    pub source: Scope,
    /// Whether the content asks to turn between dark and light with the glass.
    pub follows_glass: bool,
}
/// One glass that a part can ask for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Candidate {
    pub variant: Variant,
    /// Whether the glass asks for the background colour of the part.
    pub tint: bool,
    /// Whether the glass asks to change its form under a press.
    pub press: bool,
}

/// Glass that a part has painted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shown {
    /// Always the stated scene, also for a part that asks for the whole backdrop.
    pub source: Scope,
    /// The content asks to turn with the glass, but the glass keeps the appearance of the scheme.
    pub appearance_held: bool,
    /// The glass asks to change its form under a press, but it stays as at rest.
    pub press_held: bool,
    /// Nobody has stated this preference, and GPUI cannot report it.
    pub transparency_unknown: bool,
    pub contrast_unknown: bool,
}
/// What a part asked for and what it shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Report {
    pub requested: Scope,
    pub outcome: Result<Shown, Refusal>,
}

/// The picture of one part. Its view keeps it between frames.
#[derive(Clone, Default)]
pub struct Kept(Rc<RefCell<State>>);
#[derive(Default)]
struct State {
    picture: Option<(Input, Arc<RenderImage>, u32)>,
    refusal: Option<Refusal>,
    report: Option<Report>,
}

impl Kept {
    /// What the part showed in the last frame that painted it.
    pub fn report(&self) -> Option<Report> {
        self.0.borrow().report
    }
}

/// Paints glass in place of the background of `element`, or leaves the background when it cannot.
/// A candidate counts when its condition holds.
pub fn glass<E: Element + Styled>(
    element: E,
    slot: Slot,
    candidates: impl IntoIterator<Item = (bool, Candidate)>,
    kept: Kept,
    draw: Draw,
) -> impl Element {
    let mut active = candidates
        .into_iter()
        .filter_map(|(active, candidate)| active.then_some(candidate));
    let candidate = match (active.next(), active.next()) {
        (None, _) => Err(Refusal::NoCandidate),
        (Some(candidate), None) => Ok(candidate),
        _ => Err(Refusal::CandidateConflict),
    };
    Glass {
        element,
        slot,
        candidate,
        kept,
        draw,
    }
}
struct Glass<E> {
    element: E,
    slot: Slot,
    candidate: Result<Candidate, Refusal>,
    kept: Kept,
    draw: Draw,
}
impl<E: Element + Styled> Glass<E> {
    fn input(&mut self, bounds: B, window: &Window, cx: &App) -> Result<Input, Refusal> {
        let candidate = self.candidate?;
        let preferences = cx.try_global::<Preferences>().copied().unwrap_or_default();
        preferences.admit()?;
        let scheme = preferences.scheme.ok_or(Refusal::SchemeMissing)?;
        let (source, scene) = cx
            .try_global::<Scenes>()
            .and_then(|scenes| scenes.0.last().cloned())
            .filter(|(_, scene)| scene.size.width > px(0.) && scene.size.height > px(0.))
            .ok_or(Refusal::SourceUnavailable)?;
        let style = self.element.style();
        let fill = style
            .background
            .as_ref()
            .and_then(|fill| fill.color()?.as_solid())
            .filter(|color| color.a == 1.)
            .ok_or(Refusal::FallbackMissing)?;
        let corners = &style.corner_radii;
        let [radius, others @ ..] = [
            corners.top_left,
            corners.top_right,
            corners.bottom_right,
            corners.bottom_left,
        ]
        .map(|corner| corner.map_or(px(0.), |corner| corner.to_pixels(window.rem_size())));
        if others.iter().any(|other| *other != radius) {
            return Err(Refusal::CornersUnequal);
        }
        let tint = if candidate.tint {
            if candidate.variant != Variant::Regular {
                return Err(Refusal::TintUnavailable);
            }
            let fill = fill.to_rgb();
            Some([fill.r, fill.g, fill.b])
        } else {
            None
        };
        let size = bounds.size.map(Pixels::as_f32);
        Ok(Input {
            size,
            radius: radius.as_f32().min(size.width.min(size.height) / 2.),
            scale: window.scale_factor(),
            variant: candidate.variant,
            scheme,
            tint,
            source,
            origin: (bounds.origin - scene.origin).map(Pixels::as_f32),
            scene: scene.size.map(Pixels::as_f32),
        })
    }
    /// Brings the kept picture up to date.
    fn place(&mut self, bounds: B, window: &mut Window, cx: &mut App) {
        let input = self.input(bounds, window, cx);
        let mut state = self.kept.0.borrow_mut();
        state.refusal = input.as_ref().err().copied();
        let current = |input: &Input| {
            state
                .picture
                .as_ref()
                .is_some_and(|kept| kept.0.same(input))
        };
        if input.as_ref().is_ok_and(current) {
            return;
        }
        // An empty box, as in a hidden part, has nothing to draw.
        let next = input
            .ok()
            .filter(|input| input.size.width > 0. && input.size.height > 0.);
        let next = next.map(|input| {
            let Picture { rgba, outset } = (self.draw)(&input);
            (input, painted(rgba), outset)
        });
        if let Some((_, old, _)) = std::mem::replace(&mut state.picture, next) {
            // GPUI drops it after the last frame that shows it.
            let _ = window.drop_image(old);
        }
    }
    /// Paints the kept picture and withdraws the background that it replaces.
    fn show(&mut self, bounds: B, window: &mut Window, cx: &App) {
        let preferences = cx.try_global::<Preferences>().copied().unwrap_or_default();
        let mut state = self.kept.0.borrow_mut();
        let outcome = match (state.refusal, &state.picture) {
            (Some(refusal), _) => Err(refusal),
            (None, None) => {
                state.report = None;
                return;
            }
            (None, Some((input, image, outset))) => {
                let area = bounds.dilate(px(*outset as f32 / input.scale));
                // The glass has a shadow of its own in place of that of the style. A ring stays, and the
                // glass covers what it has inside the shape. The element paints the rest of its style
                // over the glass.
                let radii = Corners::all(px(input.radius));
                let style = self.element.style();
                let opacity = style.opacity.unwrap_or(1.);
                let (inner, mut outer): (Vec<_>, Vec<_>) = style
                    .box_shadow
                    .take()
                    .unwrap_or_default()
                    .into_iter()
                    .partition(|shadow| shadow.inset);
                style.box_shadow = Some(inner);
                outer.retain(|ring| ring.blur_radius == px(0.) && ring.offset == Point::default());
                for shadow in &mut outer {
                    shadow.color = shadow.color.opacity(opacity);
                }
                window.paint_drop_shadows(bounds, radii, &outer);
                if paint(area, image, window) {
                    let style = self.element.style();
                    style.background = None;
                    // The edge of the glass takes the place of the neutral line.
                    style.border_color = style.border_color.filter(|line| !is_glass_line(*line));
                    Ok(Shown {
                        source: Scope::OwnedScene,
                        appearance_held: self.slot.follows_glass
                            && input.variant == Variant::Regular,
                        press_held: self.candidate.is_ok_and(|candidate| candidate.press),
                        transparency_unknown: preferences.transparency == Preference::Unknown,
                        contrast_unknown: preferences.contrast == Preference::Unknown,
                    })
                } else {
                    Err(Refusal::EngineUnsupported)
                }
            }
        };
        state.report = Some(Report {
            requested: self.slot.source,
            outcome,
        });
    }
}

type Prepaint<E> = <E as Element>::PrepaintState;
type Layout<E> = <E as Element>::RequestLayoutState;

/// The members that a wrapper passes on.
macro_rules! forward {
    ($field:tt) => {
        type RequestLayoutState = Layout<E>;
        type PrepaintState = Prepaint<E>;
        fn id(&self) -> Option<ElementId> {
            self.$field.id()
        }
        fn source_location(&self) -> Option<&'static Location<'static>> {
            self.$field.source_location()
        }
        fn a11y_role(&self) -> Option<ak::Role> {
            self.$field.a11y_role()
        }
        fn write_a11y_info(&self, node: &mut ak::Node) {
            self.$field.write_a11y_info(node);
        }
        fn a11y_synthetic_children(
            &mut self,
            state: &mut Prepaint<E>,
            builder: &mut A11ySubtreeBuilder,
        ) {
            self.$field.a11y_synthetic_children(state, builder);
        }
        fn request_layout(
            &mut self,
            id: G,
            inspector: I,
            window: &mut Window,
            cx: &mut App,
        ) -> (LayoutId, Layout<E>) {
            self.$field.request_layout(id, inspector, window, cx)
        }
    };
}

impl<E: Element> Element for Scene<E> {
    forward!(1);
    fn prepaint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Layout<E>,
        window: &mut Window,
        cx: &mut App,
    ) -> Prepaint<E> {
        cx.default_global::<Scenes>()
            .0
            .push((self.0.clone(), bounds));
        let state = self.1.prepaint(id, inspector, bounds, layout, window, cx);
        cx.default_global::<Scenes>().0.pop();
        state
    }
    fn paint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Layout<E>,
        state: &mut Prepaint<E>,
        window: &mut Window,
        cx: &mut App,
    ) {
        match &self.0.pixmap {
            Pixmap::Color([r, g, b]) => {
                window.paint_quad(fill(
                    bounds,
                    Rgba {
                        r: *r,
                        g: *g,
                        b: *b,
                        a: 1.,
                    },
                ));
            }
            Pixmap::Image { painted, .. } => {
                paint(bounds, painted, window);
            }
        }
        self.1
            .paint(id, inspector, bounds, layout, state, window, cx);
    }
}

/// Whether the atlas had room for the image.
fn paint(bounds: B, image: &Arc<RenderImage>, window: &mut Window) -> bool {
    window
        .paint_image(bounds, bounds, Corners::default(), image.clone(), 0, false)
        .is_ok()
}

impl<E: Element + Styled> Element for Glass<E> {
    forward!(element);
    fn prepaint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Layout<E>,
        window: &mut Window,
        cx: &mut App,
    ) -> Prepaint<E> {
        self.place(bounds, window, cx);
        self.element
            .prepaint(id, inspector, bounds, layout, window, cx)
    }
    fn paint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Layout<E>,
        state: &mut Prepaint<E>,
        window: &mut Window,
        cx: &mut App,
    ) {
        self.show(bounds, window, cx);
        self.element
            .paint(id, inspector, bounds, layout, state, window, cx);
    }
}
#[cfg(test)]
mod tests {
    use super::{Input, Picture, Preference, Preferences, Refusal, Rgb, Scheme, Source, Variant};
    use crate::lens::lens;
    use gpui::{point, size};

    fn draw(scheme: Scheme, side: f32, backdrop: Rgb, tint: Option<Rgb>) -> Picture {
        lens(&Input {
            size: size(2. * side, side),
            radius: 12.,
            scale: 1.,
            variant: Variant::Regular,
            scheme,
            tint,
            source: Source::color(backdrop),
            origin: point(0., 0.),
            scene: size(2. * side, side),
        })
    }

    fn center(picture: &Picture) -> [u8; 4] {
        picture
            .rgba
            .get_pixel(picture.rgba.width() / 2, picture.rgba.height() / 2)
            .0
    }

    #[test]
    fn tinted_glass_draws_its_style_fill_with_its_rim_and_no_glow() {
        let blue = [13. / 255., 141. / 255., 253. / 255.];
        let tinted = draw(Scheme::Dark, 100., [0.5; 3], Some(blue));
        let untinted = draw(Scheme::Dark, 100., [0.5; 3], None);
        let fill = center(&tinted);
        assert_eq!(fill[3], 255);
        for (channel, want) in [13, 141, 253].into_iter().enumerate() {
            let got = i32::from(fill[channel]);
            assert!((got - want).abs() <= 1, "fill {fill:?}");
        }
        // Untinted glass of the same shape is neutral and far from the blue fill.
        let plain = center(&untinted);
        assert!(
            fill[2].abs_diff(plain[2]) > 80,
            "tinted {fill:?} vs plain {plain:?}"
        );

        // Another fill draws another colour: a red fill stays red at its centre.
        let red = center(&draw(
            Scheme::Dark,
            100.,
            [0.5; 3],
            Some([1., 52. / 255., 56. / 255.]),
        ));
        assert!(i32::from(red[0]) - i32::from(red[1]) > 150, "red {red:?}");

        // The rim lights the edge from the fill itself, without bleeding outside the shape.
        let rim = tinted
            .rgba
            .get_pixel(tinted.rgba.width() / 2, tinted.outset)
            .0;
        assert_eq!(rim[3], 255);
        assert_ne!(rim, fill, "rim {rim:?} vs fill {fill:?}");
        assert_eq!(
            tinted.rgba.get_pixel(0, tinted.rgba.height() / 2)[3],
            0,
            "no glow outside tinted glass"
        );
    }

    #[test]
    fn tinted_light_fill_is_shaded_by_the_backdrop_average() {
        // Exact tintFill values of the model for these backdrops (optics.test.mjs).
        for (side, level, tint, want) in [
            (56., 126., [0., 136., 255.], [0, 125, 234]),
            (74., 115., [47., 206., 39.], [43, 188, 36]),
            (100., 202., [255., 204., 0.], [247, 197, 0]),
        ] {
            let tint = tint.map(|c| c / 255.);
            let backdrop = [level / 255.; 3];
            let pixel = center(&draw(Scheme::Light, side, backdrop, Some(tint)));
            assert_eq!(pixel[3], 255);
            for channel in 0..3 {
                assert!(
                    i32::from(pixel[channel]).abs_diff(want[channel]) <= 2,
                    "side {side} level {level}: {pixel:?} != {want:?}"
                );
            }
        }

        // As the backdrop darkens smoothly, a small light fill fades without a step.
        let mut last: Option<u8> = None;
        for step in 0..8 {
            let level = (16 + 5 * step) as f32 / 255.;
            let blue = center(&draw(
                Scheme::Light,
                56.,
                [level; 3],
                Some([0., 136. / 255., 1.]),
            ))[2];
            if let Some(previous) = last {
                assert!(
                    blue <= previous && previous - blue <= 8,
                    "smooth fade {previous} -> {blue}"
                );
            }
            last = Some(blue);
        }
    }

    #[test]
    fn preferences_admit_still_refuses_glass_for_restricted_or_forced_colours() {
        assert_eq!(Preferences::default().admit(), Ok(()));
        let cases: [(fn(&mut Preferences), &str); 3] = [
            (
                |p: &mut Preferences| p.transparency = Preference::Restricted,
                "reduced-transparency",
            ),
            (
                |p: &mut Preferences| p.contrast = Preference::Restricted,
                "contrast",
            ),
            (
                |p: &mut Preferences| p.forced_colors = true,
                "forced-colors",
            ),
        ];
        for (change, expected) in cases {
            let mut preferences = Preferences::default();
            change(&mut preferences);
            assert_eq!(
                preferences.admit(),
                Err(Refusal::Preference(expected)),
                "{expected}"
            );
        }
    }
}
