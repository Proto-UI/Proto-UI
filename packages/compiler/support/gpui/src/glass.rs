//! Glass over a background that the application states.
//!
//! GPUI cannot sample what is painted below an element. The application therefore states its
//! background with [`scene`], which also paints it. A glass part inside computes its picture from
//! that source and paints it as an image. Only the source shows through the glass: other content
//! between the scene and the part, and other glass, do not. A part that is painted outside the
//! scene, such as a deferred overlay, has no source and keeps its opaque background.
//!
//! GPUI does not draw a cached view again when the scene around it changes. Notify that view.
use crate::{lens::rows, B, G, I};
use gpui::{accesskit as ak, *};
use image::{Frame, RgbaImage};
use std::{cell::RefCell, fmt, panic::Location, rc::Rc, sync::Arc};

/// Opaque sRGB channels from 0 to 1.
pub type Rgb = [f32; 3];

/// Why a part shows its opaque background instead of glass.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// No scene around the part, or a source with transparent pixels.
    SourceUnavailable,
    SourceTooLarge,
    CornersUnequal,
    /// The part has no opaque background of one colour, which glass falls back to.
    FallbackMissing,
    /// Nobody has stated whether the theme is light or dark.
    SchemeMissing,
    /// This preference asks for no glass, or nobody has stated it.
    Preference(&'static str),
    /// The model has no measured tint.
    TintUnavailable,
    /// GPUI had no room for the picture.
    EngineUnsupported,
}
impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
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

/// A background that the application states.
pub struct Source(Pixmap);
enum Pixmap {
    Color(Rgb),
    Image {
        /// The image, then copies of half the size each.
        levels: Vec<RgbaImage>,
        painted: Arc<RenderImage>,
    },
}
/// The largest side of a texture that WebGPU guarantees.
const LARGEST: u32 = 8192;

impl Source {
    pub fn color(color: Rgb) -> Arc<Self> {
        Arc::new(Self(Pixmap::Color(color)))
    }
    /// An opaque sRGB image. The scene stretches it over its box.
    pub fn image(rgba: RgbaImage) -> Result<Arc<Self>, Refusal> {
        if rgba.width().max(rgba.height()) > LARGEST {
            return Err(Refusal::SourceTooLarge);
        }
        if rgba.is_empty() || rgba.pixels().any(|pixel| pixel[3] != 255) {
            return Err(Refusal::SourceUnavailable);
        }
        let painted = painted(rgba.clone());
        let mut levels = vec![rgba];
        while let Some(last) = levels.last().filter(|last| last.dimensions() != (1, 1)) {
            let [width, height] = [last.width(), last.height()].map(|length| (length / 2).max(1));
            let place = |v: usize, length: u32| (v as f32 + 0.5) / length as f32;
            let half = rows(width as usize, height as usize, [255; 4], |y, row| {
                for (x, to) in row.iter_mut().enumerate() {
                    let mean = read(last, place(x, width), place(y, height));
                    (0..3).for_each(|c| to[c] = (mean[c] * 255.).round() as u8);
                }
            });
            levels.extend(RgbaImage::from_raw(width, height, half.into_flattened()));
        }
        Ok(Arc::new(Self(Pixmap::Image { levels, painted })))
    }
    /// The mean colour of about `span` around a place in the scene. Coordinates and spans go from 0
    /// to 1. A place outside has the colour of the nearest edge.
    fn at(&self, x: f32, y: f32, span: [f32; 2]) -> Rgb {
        match &self.0 {
            Pixmap::Color(color) => *color,
            Pixmap::Image { levels, .. } => {
                let [width, height] = [levels[0].width(), levels[0].height()];
                let pixels = (span[0] * width as f32).max(span[1] * height as f32);
                let level = (pixels.max(1.) as u32).ilog2() as usize;
                read(&levels[level.min(levels.len() - 1)], x, y)
            }
        }
    }
}
fn read(rgba: &RgbaImage, x: f32, y: f32) -> Rgb {
    let axis = |v: f32, length: u32| {
        let v = (v * length as f32 - 0.5).clamp(0., length as f32 - 1.);
        (v as u32, (v as u32 + 1).min(length - 1), v.fract())
    };
    let (left, right, fx) = axis(x, rgba.width());
    let (top, bottom, fy) = axis(y, rgba.height());
    let row = |y| {
        let [a, b] = [left, right].map(|x| rgba.get_pixel(x, y).0.map(f32::from));
        std::array::from_fn::<_, 3, _>(|c| a[c] + (b[c] - a[c]) * fx)
    };
    let (a, b) = (row(top), row(bottom));
    std::array::from_fn(|c| (a[c] + (b[c] - a[c]) * fy) / 255.)
}

/// GPUI takes blue first and multiplies by alpha itself.
fn painted(mut rgba: RgbaImage) -> Arc<RenderImage> {
    rgba.pixels_mut().for_each(|pixel| pixel.0.swap(0, 2));
    Arc::new(RenderImage::new([Frame::new(rgba)]))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Preference {
    #[default]
    Unknown,
    NoPreference,
    /// Less transparency, more contrast, or forced colours.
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
    pub forced_colors: Preference,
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
    /// The only place that decides what an unstated preference means.
    fn admit(self) -> Result<(), Refusal> {
        for (name, preference) in [
            ("reduced-transparency", self.transparency),
            ("contrast", self.contrast),
            ("forced-colors", self.forced_colors),
        ] {
            if preference != Preference::NoPreference {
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
                (i.size, i.radius, i.scale, i.origin, i.scene),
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

/// Where a part asks its glass to come from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    OwnedScene,
    InAppBackdrop,
}
#[derive(Clone, Copy, PartialEq)]
pub struct Request {
    pub source: Scope,
    /// Whether the content asks to turn between dark and light with the glass.
    pub follows_glass: bool,
    pub variant: Variant,
    /// Whether the glass asks for the background colour of the part.
    pub tint: bool,
}

/// Glass that a part has painted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shown {
    /// Always the stated scene, also for a part that asks for the whole backdrop.
    pub source: Scope,
    /// The content asks to turn with the glass, but the glass keeps the appearance of the scheme.
    pub appearance_held: bool,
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
    reported: Option<Report>,
}

/// Paints glass in place of the background of `element`, or leaves the background when it cannot.
/// `report` runs after a frame that shows something else than the last one.
pub fn glass<E: Element + Styled>(
    element: E,
    request: Request,
    kept: Kept,
    draw: Draw,
    report: impl Fn(Report, &mut App) + 'static,
) -> impl Element {
    Glass {
        element,
        request,
        kept,
        draw,
        report: Rc::new(report),
    }
}
struct Glass<E> {
    element: E,
    request: Request,
    kept: Kept,
    draw: Draw,
    report: Rc<dyn Fn(Report, &mut App)>,
}
impl<E: Element + Styled> Glass<E> {
    fn input(&mut self, bounds: B, window: &Window, cx: &App) -> Result<Input, Refusal> {
        let preferences = cx.try_global::<Preferences>().copied().unwrap_or_default();
        preferences.admit()?;
        let scheme = preferences.scheme.ok_or(Refusal::SchemeMissing)?;
        let (source, scene) = cx
            .try_global::<Scenes>()
            .and_then(|scenes| scenes.0.last().cloned())
            .ok_or(Refusal::SourceUnavailable)?;
        let style = self.element.style();
        style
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
        if self.request.tint {
            return Err(Refusal::TintUnavailable);
        }
        let size = bounds.size.map(Pixels::as_f32);
        Ok(Input {
            size,
            radius: radius.as_f32().min(size.width.min(size.height) / 2.),
            scale: window.scale_factor(),
            variant: self.request.variant,
            scheme,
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
    fn show(&mut self, bounds: B, window: &mut Window, cx: &mut App) {
        let mut state = self.kept.0.borrow_mut();
        let outcome = match (state.refusal, &state.picture) {
            (Some(refusal), _) => Err(refusal),
            (None, None) => return,
            (None, Some((input, image, outset))) => {
                let area = bounds.dilate(px(*outset as f32 / input.scale));
                if paint(area, image, window) {
                    self.element.style().background = None;
                    Ok(Shown {
                        source: Scope::OwnedScene,
                        appearance_held: self.request.follows_glass
                            && self.request.variant == Variant::Regular,
                    })
                } else {
                    Err(Refusal::EngineUnsupported)
                }
            }
        };
        let report = Report {
            requested: self.request.source,
            outcome,
        };
        if state.reported != Some(report) {
            state.reported = Some(report);
            let send = self.report.clone();
            cx.defer(move |cx| send(report, cx));
        }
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
        match &self.0 .0 {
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
