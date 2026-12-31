//! Where glass takes its background from, and what a part shows when it cannot be glass.

use crate::support::ObservedText;
use generated_gpui_consumer::official::glass_button;
use gpui::{
    deferred, div, point, prelude::*, px, rgb, rgba, size, Bounds, BoxShadow, Context,
    DevicePixels, Div, Entity, HeadlessAppContext, HeadlessAtlas, Hsla, PlatformAtlas,
    PlatformHeadlessRenderer, Quad, ScaledPixels, Size, StyleRefinement, Window, WindowHandle,
};
use image::{Rgba as Pixel, RgbaImage};
use proto_ui_gpui_support::{
    glass::*,
    lens::lens,
    style::{Cascade, Record, Value},
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
    sync::Arc,
};

const PLATE: u32 = 0x336699;
const PRIMARY: u32 = 0x0a8dfd;
const DESTRUCTIVE: u32 = 0xff3438;
/// Device pixels of the test platform.
const SCALE: f32 = 2.;

thread_local! {
    /// What the model was asked to draw.
    static DRAWN: RefCell<Vec<Input>> = const { RefCell::new(Vec::new()) };
}
/// Not an optical model: records its input and draws one grey with an outset of 4.
fn model(input: &Input) -> Picture {
    DRAWN.with_borrow_mut(|drawn| drawn.push(input.clone()));
    let side = |length: f32| (length * input.scale).round() as u32 + 8;
    let (width, height) = (side(input.size.width), side(input.size.height));
    Picture {
        rgba: RgbaImage::from_pixel(width, height, Pixel([9, 9, 9, 255])),
        outset: 4,
    }
}

/// Keeps the images and the filled boxes of a captured scene.
#[derive(Clone, Default)]
struct Painted {
    atlas: Arc<HeadlessAtlas>,
    images: Rc<RefCell<Vec<Bounds<ScaledPixels>>>>,
    fills: Rc<RefCell<Vec<Option<Hsla>>>>,
    /// How many outer shadows lie over an image.
    shaded: Rc<Cell<usize>>,
    /// The opacity of each outer shadow.
    shades: Rc<RefCell<Vec<f32>>>,
    /// The width of each box with a border that shows.
    borders: Rc<RefCell<Vec<f32>>>,
}
impl PlatformHeadlessRenderer for Painted {
    fn render_scene(&mut self, _: &gpui::Scene, _: Size<DevicePixels>) -> gpui::Result<()> {
        Ok(())
    }
    fn render_scene_to_image(
        &mut self,
        scene: &gpui::Scene,
        size: Size<DevicePixels>,
    ) -> gpui::Result<RgbaImage> {
        self.images.replace(
            scene
                .polychrome_sprites
                .iter()
                .map(|sprite| sprite.bounds)
                .collect(),
        );
        let image = scene
            .polychrome_sprites
            .iter()
            .map(|sprite| sprite.order)
            .max();
        let over = scene
            .shadows
            .iter()
            .filter(|shadow| !shadow.inset.as_bool() && Some(shadow.order) > image);
        self.shaded.set(over.count());
        let outer = scene
            .shadows
            .iter()
            .filter(|shadow| !shadow.inset.as_bool());
        self.shades
            .replace(outer.map(|shadow| shadow.color.a).collect());
        self.fills.replace(
            scene
                .quads
                .iter()
                .map(|quad| quad.background.as_solid())
                .collect(),
        );
        let bordered = |quad: &&Quad| quad.border_widths.top.0 > 0. && quad.border_color.a > 0.;
        self.borders.replace(
            scene
                .quads
                .iter()
                .filter(bordered)
                .map(|quad| quad.bounds.size.width.0 / SCALE)
                .collect(),
        );
        Ok(RgbaImage::new(size.width.0 as u32, size.height.0 as u32))
    }
    fn sprite_atlas(&self) -> Arc<dyn PlatformAtlas> {
        self.atlas.clone()
    }
}

struct Page {
    source: Option<Arc<Source>>,
    variant: Variant,
    tint: bool,
    deferred: bool,
    /// Gives the scene no height.
    flat: bool,
    style: fn(Div) -> Div,
    kept: Kept,
    /// How many glasses the part asks for.
    asks: usize,
}
impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let part = (self.style)(div().w(px(40.)).h(px(20.)).bg(rgb(PLATE)).rounded_full());
        let slot = Slot {
            source: Scope::InAppBackdrop,
            follows_glass: true,
        };
        let candidate = Candidate {
            variant: self.variant,
            tint: self.tint,
            press: true,
        };
        let candidates = [
            (false, candidate),
            (self.asks > 0, candidate),
            (self.asks > 1, candidate),
        ];
        let part = glass(part, slot, candidates, self.kept.clone(), model);
        let part = if self.deferred {
            deferred(part).into_any_element()
        } else {
            part.into_any_element()
        };
        let room = if self.flat {
            div().w(px(100.)).h(px(0.)).child(part)
        } else {
            div().size(px(100.)).pt(px(30.)).pl(px(50.)).child(part)
        };
        div().p(px(10.)).child(match &self.source {
            Some(source) => scene(source.clone(), room).into_any_element(),
            None => room.into_any_element(),
        })
    }
}

struct Stage {
    cx: HeadlessAppContext,
    window: WindowHandle<Page>,
    painted: Painted,
}
impl Stage {
    fn new(preferences: Option<Preferences>, change: impl FnOnce(&mut Page)) -> Self {
        DRAWN.take();
        let painted = Painted::default();
        let slot = painted.clone();
        let mut cx = HeadlessAppContext::with_platform(
            Arc::new(ObservedText::default()),
            Arc::new(()),
            move || Ok(Some(Box::new(slot.clone()))),
        );
        if let Some(preferences) = preferences {
            cx.update(|cx| preferences.state(cx));
        }
        let mut page = Page {
            source: Some(Source::color([0.5; 3])),
            variant: Variant::Regular,
            tint: false,
            deferred: false,
            flat: false,
            style: |part| part,
            kept: Kept::default(),
            asks: 1,
        };
        change(&mut page);
        let window = cx
            .open_window(size(px(200.), px(200.)), |_, cx| cx.new(|_| page))
            .unwrap();
        let mut stage = Self {
            cx,
            window,
            painted,
        };
        stage.show(|_| {});
        stage
    }
    fn show(&mut self, change: impl FnOnce(&mut Page)) {
        let window = self.window;
        window
            .update(&mut self.cx, |page, _, cx| {
                change(page);
                cx.notify();
            })
            .unwrap();
        self.cx.run_until_parked();
        self.cx.capture_screenshot(window.into()).unwrap();
        self.cx.run_until_parked();
    }
    fn has_plate(&self) -> bool {
        self.painted
            .fills
            .borrow()
            .contains(&Some(rgb(PLATE).into()))
    }
    fn outcome(&mut self) -> Result<Shown, Refusal> {
        let report = self
            .window
            .update(&mut self.cx, |page, _, _| page.kept.report())
            .unwrap()
            .unwrap();
        assert_eq!(report.requested, Scope::InAppBackdrop);
        report.outcome
    }
}
fn shown(appearance_held: bool) -> Result<Shown, Refusal> {
    Ok(Shown {
        source: Scope::OwnedScene,
        appearance_held,
        press_held: true,
        transparency_unknown: false,
        contrast_unknown: false,
    })
}
fn allowed() -> Option<Preferences> {
    let none = Preference::NoPreference;
    Some(Preferences {
        transparency: none,
        contrast: none,
        forced_colors: false,
        scheme: Some(Scheme::Dark),
    })
}

#[test]
fn glass_reads_the_stated_scene_at_its_own_place_and_keeps_its_picture() {
    // Red grows to the right and green grows down, one level for each pixel of the scene.
    let ramp = RgbaImage::from_fn(100, 100, |x, y| Pixel([x as u8, y as u8, 0, 255]));
    let mut stage = Stage::new(allowed(), |page| {
        page.source = Some(Source::image(ramp).unwrap())
    });
    let scale = stage
        .cx
        .update_window(stage.window.into(), |_, w, _| w.scale_factor())
        .unwrap();
    let [input] = &DRAWN.take()[..] else {
        panic!("expected one picture")
    };
    assert_eq!((input.size, input.radius), (size(40., 20.), 10.));
    assert_eq!(
        (input.origin, input.scene),
        (point(50., 30.), size(100., 100.))
    );
    assert_eq!(input.scheme, Scheme::Dark);
    let level = |rgb: Rgb| rgb.map(|v| (v * 255. * 100.).round() / 100.);
    assert_eq!(level(input.behind(0.5, 0.5, 1.)), [50., 30., 0.]);
    assert_eq!(level(input.behind(8., 4., 1.)), [57.5, 33.5, 0.]);
    assert_eq!(level(input.behind(500., -500., 1.)), [99., 0., 0.]);

    // The picture lies around the box of the part, in place of its background.
    let edge = |v: f32| px(v).scale(scale);
    let outset = ScaledPixels::from(4.);
    let part = Bounds::new(point(edge(60.), edge(40.)), size(edge(40.), edge(20.)));
    let room = Bounds::new(point(edge(10.), edge(10.)), size(edge(100.), edge(100.)));
    assert_eq!(*stage.painted.images.borrow(), [room, part.dilate(outset)]);
    assert!(!stage.has_plate());

    stage.show(|_| {});
    assert_eq!(DRAWN.take().len(), 0, "nothing changed");
    stage.show(|page| page.source = Some(Source::color([0.; 3])));
    assert_eq!(DRAWN.take()[0].behind(3., 3., 1.), [0.; 3]);
    assert_eq!(stage.outcome(), shown(true));
    stage.show(|page| page.variant = Variant::Clear);
    assert_eq!(DRAWN.take().len(), 1);
    assert_eq!(stage.outcome(), shown(false));
}

#[test]
fn a_part_that_cannot_be_glass_keeps_its_background_and_says_why() {
    let state = |change: fn(&mut Preferences)| {
        let mut preferences = allowed().unwrap();
        change(&mut preferences);
        Some(preferences)
    };
    type Change = fn(&mut Page);
    let cases: [(Option<Preferences>, Change, Refusal); 13] = [
        (None, |_| {}, Refusal::SchemeMissing),
        (
            state(|stated| stated.transparency = Preference::Restricted),
            |_| {},
            Refusal::Preference("reduced-transparency"),
        ),
        (
            state(|stated| stated.contrast = Preference::Restricted),
            |_| {},
            Refusal::Preference("contrast"),
        ),
        (
            state(|stated| stated.forced_colors = true),
            |_| {},
            Refusal::Preference("forced-colors"),
        ),
        (
            state(|stated| stated.scheme = None),
            |_| {},
            Refusal::SchemeMissing,
        ),
        (
            allowed(),
            |page| page.source = None,
            Refusal::SourceUnavailable,
        ),
        (
            allowed(),
            |page| page.deferred = true,
            Refusal::SourceUnavailable,
        ),
        (
            allowed(),
            |page| page.flat = true,
            Refusal::SourceUnavailable,
        ),
        (
            allowed(),
            |page| {
                page.tint = true;
                page.variant = Variant::Clear;
            },
            Refusal::TintUnavailable,
        ),
        (allowed(), |page| page.asks = 0, Refusal::NoCandidate),
        (allowed(), |page| page.asks = 2, Refusal::CandidateConflict),
        (
            allowed(),
            |page| page.style = |part| part.rounded_tl_none(),
            Refusal::CornersUnequal,
        ),
        (
            allowed(),
            |page| page.style = |part| part.bg(rgba(0x33669980)),
            Refusal::FallbackMissing,
        ),
    ];
    for (index, (preferences, change, refusal)) in cases.into_iter().enumerate() {
        let mut stage = Stage::new(preferences, change);
        assert_eq!(stage.outcome(), Err(refusal), "case {index}");
        assert_eq!(DRAWN.take().len(), 0, "case {index}");
        assert!(stage.painted.images.borrow().is_empty(), "case {index}");
        assert!(
            stage.has_plate() || refusal == Refusal::FallbackMissing,
            "case {index}"
        );
    }
    // Glass goes away with a stated restriction and comes back when only unknowns remain.
    let mut stage = Stage::new(allowed(), |_| {});
    let mut restricted = allowed().unwrap();
    restricted.contrast = Preference::Restricted;
    stage.cx.update(|cx| restricted.state(cx));
    stage.show(|_| {});
    assert!(stage.has_plate());
    assert_eq!(stage.outcome(), Err(Refusal::Preference("contrast")));

    let mut unknown = allowed().unwrap();
    unknown.contrast = Preference::Unknown;
    stage.cx.update(|cx| unknown.state(cx));
    stage.show(|_| {});
    assert!(!stage.has_plate());
    assert_eq!(
        stage.outcome(),
        Ok(Shown {
            contrast_unknown: true,
            ..shown(true).unwrap()
        })
    );

    let clear = RgbaImage::from_pixel(2, 2, Pixel([0, 0, 0, 254]));
    assert_eq!(Source::image(clear).err(), Some(Refusal::SourceUnavailable));
}

#[test]
fn glass_is_shown_by_default_when_preferences_are_unknown() {
    // Only the scheme is stated, as an application that cannot report preferences gives it.
    let stated = Preferences {
        scheme: Some(Scheme::Light),
        ..Preferences::default()
    };
    let mut stage = Stage::new(Some(stated), |_| {});
    assert!(!stage.has_plate());
    assert_eq!(stage.painted.images.borrow().len(), 1);
    assert_eq!(
        stage.outcome(),
        Ok(Shown {
            transparency_unknown: true,
            contrast_unknown: true,
            ..shown(true).unwrap()
        })
    );
    assert_eq!(DRAWN.take()[0].scheme, Scheme::Light);

    // Clear glass is shown too, and each preference states which one it leaves unknown.
    let next = Preferences {
        transparency: Preference::NoPreference,
        ..stated
    };
    stage.cx.update(|cx| next.state(cx));
    stage.show(|page| page.variant = Variant::Clear);
    assert_eq!(
        stage.outcome(),
        Ok(Shown {
            transparency_unknown: false,
            contrast_unknown: true,
            ..shown(false).unwrap()
        })
    );
}

#[test]
fn the_lens_draws_the_colours_and_shifts_measured_on_the_simulator() {
    let draw = |variant, scheme, side: f32, source| {
        lens(&Input {
            size: size(240., side),
            radius: 24.,
            scale: 1.,
            variant,
            scheme,
            tint: None,
            source,
            origin: point(0., 0.),
            scene: size(240., side),
        })
    };
    // The values of internal/models/liquid-glass/optics.test.mjs, without glass that turns.
    use {Scheme::*, Variant::*};
    for (variant, scheme, side, backdrop, expected) in [
        (Clear, Light, 120., 0x000000, [19, 19, 19]),
        (Clear, Dark, 120., 0x808080, [152, 152, 152]),
        (Regular, Light, 120., 0xc08080, [254, 211, 214]),
        (Regular, Light, 120., 0x408040, [183, 222, 184]),
        (Regular, Dark, 120., 0x8080c0, [59, 57, 97]),
        (Regular, Light, 56., 0x80c080, [202, 239, 202]),
        (Regular, Dark, 56., 0x804040, [86, 46, 46]),
    ] {
        let color = rgb(backdrop);
        let picture = draw(
            variant,
            scheme,
            side,
            Source::color([color.r, color.g, color.b]),
        );
        let (width, height) = picture.rgba.dimensions();
        let shown = picture.rgba.get_pixel(width / 2, height / 2);
        assert_eq!(shown[3], 255);
        for channel in 0..3 {
            let error = i32::from(shown[channel]) - expected[channel];
            assert!(error.abs() <= 5, "{side} over {backdrop:06x}: {shown:?}");
        }
        // Only regular glass casts a shadow. It ends inside the picture.
        assert_eq!(picture.outset > 0, variant == Regular);
        if variant == Regular {
            let shadow = picture
                .rgba
                .get_pixel(width / 2, height - picture.outset + 4)[3];
            assert!(shadow > 3 && shadow < 50, "{shadow}");
            assert_eq!(picture.rgba.get_pixel(0, height / 2)[3], 0);
        }
    }
    // One level for each pixel, so that a colour names the place that it comes from.
    let ramp = RgbaImage::from_fn(240, 1, |x, _| Pixel([x as u8, x as u8, x as u8, 255]));
    let ramp = Source::image(ramp).unwrap();
    // A part that opens from nothing.
    for variant in [Clear, Regular] {
        let picture = lens(&Input {
            size: size(0.2, 40.),
            radius: 0.1,
            scale: 2.,
            variant,
            scheme: Light,
            tint: None,
            source: ramp.clone(),
            origin: point(100., 0.),
            scene: size(240., 56.),
        });
        assert_eq!(picture.rgba.width(), 1 + 2 * picture.outset);
    }
    for (side, x, shift) in [(56., 8, 11.3), (120., 4, 24.)] {
        let picture = draw(Clear, Light, side, ramp.clone());
        let level = f32::from(picture.rgba.get_pixel(x, side as u32 / 2)[0]);
        let place = (level - 0.0741 * 255.) / 1.0405;
        let error = place - x as f32 - shift;
        assert!(error.abs() <= 2.5, "{side} at {x}: {error}");
    }
}

struct Shelf(Entity<glass_button::Button>);
impl Render for Shelf {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        scene(
            Source::color([0.5; 3]),
            div().size(px(200.)).child(self.0.clone()),
        )
    }
}

#[test]
fn an_official_button_shows_the_glass_that_its_rules_ask_for() {
    let painted = Painted::default();
    let slot = painted.clone();
    let mut cx = HeadlessAppContext::with_platform(
        Arc::new(ObservedText::default()),
        Arc::new(()),
        move || Ok(Some(Box::new(slot.clone()))),
    );
    cx.update(|cx| allowed().unwrap().state(cx));
    let tokens = |token: &str, style: &mut StyleRefinement| match token {
        "bg-secondary" => style.background = Some(rgb(PLATE).into()),
        "bg-primary" => style.background = Some(rgb(PRIMARY).into()),
        "bg-destructive" => style.background = Some(rgb(DESTRUCTIVE).into()),
        "rounded-full" => {
            let round = Some(px(9999.).into());
            style.corner_radii.top_left = round;
            style.corner_radii.top_right = round;
            style.corner_radii.bottom_right = round;
            style.corner_radii.bottom_left = round;
        }
        _ => {}
    };
    let button = cx.update(|cx| {
        let scope = glass_button::ContextScope::new(tokens);
        glass_button::Button::mount(glass_button::ButtonProps::new(), &scope, cx).unwrap()
    });
    button.update(&mut cx, |view, cx| {
        view.set_style_projection(
            |_, style| {
                style.size.width = Some(px(40.).into());
                style.size.height = Some(px(20.).into());
            },
            cx,
        );
    });
    let shown = button.clone();
    let window = cx
        .open_window(size(px(200.), px(200.)), |_, cx| cx.new(|_| Shelf(shown)))
        .unwrap();
    let props = |variant: Option<&str>, material: Option<&str>| glass_button::ButtonProps {
        variant: variant.map(|name| Some(name.into())),
        material: material.map(|name| Some(name.into())),
        ..glass_button::ButtonProps::new()
    };
    let glass = Ok(Shown {
        source: Scope::OwnedScene,
        appearance_held: false,
        press_held: true,
        transparency_unknown: false,
        contrast_unknown: false,
    });
    for (variant, material, fill, outcome) in [
        (None, None, PLATE, glass),
        (None, Some("opaque"), PLATE, Err(Refusal::NoCandidate)),
        (Some("prominent"), None, PRIMARY, glass),
        (Some("destructive"), None, DESTRUCTIVE, glass),
        (Some("regular"), None, PLATE, glass),
    ] {
        button.update(&mut cx, |view, cx| {
            view.set_props(props(variant, material), cx);
        });
        cx.run_until_parked();
        cx.capture_screenshot(window.into()).unwrap();
        let report = button
            .read_with(&cx, |view, _| view.glass_report())
            .unwrap();
        assert_eq!(report.requested, Scope::InAppBackdrop);
        assert_eq!(report.outcome, outcome);
        assert_eq!(painted.images.borrow().len(), usize::from(outcome.is_ok()));
        let kept_fill = painted.fills.borrow().contains(&Some(rgb(fill).into()));
        assert_eq!(kept_fill, outcome.is_err(), "{variant:?} {material:?}");
    }

    // Without a statement on transparency and contrast the official button shows glass too.
    cx.update(|cx| {
        Preferences {
            scheme: Some(Scheme::Dark),
            ..Preferences::default()
        }
        .state(cx)
    });
    cx.run_until_parked();
    cx.capture_screenshot(window.into()).unwrap();
    cx.run_until_parked();
    let report = button
        .read_with(&cx, |view, _| view.glass_report())
        .unwrap();
    assert_eq!(
        report.outcome,
        Ok(Shown {
            transparency_unknown: true,
            contrast_unknown: true,
            ..glass.unwrap()
        })
    );
    assert_eq!(painted.images.borrow().len(), 1);
    assert!(!painted.fills.borrow().contains(&Some(rgb(PLATE).into())));
}

#[test]
fn tinted_glass_paints_its_style_fill_and_keeps_its_opaque_fallback() {
    const TINT_FILL: u32 = 0x0a8dfd;
    let stage_for = |preferences: Option<Preferences>| {
        Stage::new(preferences, |page| {
            page.tint = true;
            page.style = |part| part.bg(rgb(TINT_FILL)).shadow_md();
        })
    };
    let mut stage = stage_for(allowed());
    assert_eq!(stage.outcome(), shown(true));
    assert_eq!(
        stage.painted.shaded.get(),
        0,
        "the shadow stays under the glass"
    );
    assert!(!stage.has_plate());
    assert!(
        !stage
            .painted
            .fills
            .borrow()
            .contains(&Some(rgb(TINT_FILL).into())),
        "glass replaces its background"
    );
    assert_eq!(stage.painted.images.borrow().len(), 1);
    let [input] = &DRAWN.take()[..] else {
        panic!("expected one picture")
    };
    assert!(stage.painted.shades.borrow().is_empty());
    let expected = rgb(TINT_FILL);
    let tint = input.tint.expect("tinted input");
    assert!((tint[0] - expected.r).abs() < 0.01, "{tint:?}");
    assert!((tint[1] - expected.g).abs() < 0.01, "{tint:?}");
    assert!((tint[2] - expected.b).abs() < 0.01, "{tint:?}");
    // The input draws a real blue-tinted lens fill, visibly unlike untinted glass.
    let model_input = Input {
        size: size(200., 100.),
        radius: 24.,
        scale: 1.,
        variant: Variant::Regular,
        scheme: Scheme::Dark,
        tint: input.tint,
        source: Source::color([0.5; 3]),
        origin: point(0., 0.),
        scene: size(200., 100.),
    };
    let untinted_input = Input {
        tint: None,
        ..model_input.clone()
    };
    let tinted_rgba = lens(&model_input).rgba;
    let untinted_rgba = lens(&untinted_input).rgba;
    let mid = |img: &RgbaImage| img.get_pixel(img.width() / 2, img.height() / 2).0;
    let (tinted_mid, untinted_mid) = (mid(&tinted_rgba), mid(&untinted_rgba));
    assert_eq!(tinted_mid[3], 255);
    assert!(
        tinted_mid[2].abs_diff(untinted_mid[2]) > 80,
        "tinted {tinted_mid:?} vs untinted {untinted_mid:?}"
    );

    // Changing the style fill changes the picture of the glass.
    stage.show(|page| page.style = |part| part.bg(rgb(DESTRUCTIVE)));
    let [recoloured] = &DRAWN.take()[..] else {
        panic!("a new fill must draw a new picture")
    };
    assert_ne!(recoloured.tint, Some(tint));

    // Every restricted or forced-colour preference falls back to the opaque style fill.
    let restrictions: [(fn(&mut Preferences), &str); 3] = [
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
    for (index, (restrict, name)) in restrictions.into_iter().enumerate() {
        let mut stated = allowed().unwrap();
        restrict(&mut stated);
        let mut fallback_stage = stage_for(Some(stated));
        assert_eq!(
            fallback_stage.outcome(),
            Err(Refusal::Preference(name)),
            "{name}"
        );
        assert!(
            fallback_stage
                .painted
                .fills
                .borrow()
                .contains(&Some(rgb(TINT_FILL).into())),
            "{name}: opaque style fill stays visible"
        );
        assert!(fallback_stage.painted.images.borrow().is_empty(), "{index}");
        assert_eq!(DRAWN.take().len(), 0, "{name}: no glass drawn");
    }
    // Its own shadow takes the place of that of the style. A ring stays, with the opacity of its part.
    let ringed = Stage::new(allowed(), |page| {
        page.style = |part| {
            let mut ring = part.shadow_md().opacity(0.5);
            ring.style().box_shadow.as_mut().unwrap().push(BoxShadow {
                color: gpui::black(),
                offset: gpui::point(px(0.), px(0.)),
                blur_radius: px(0.),
                spread_radius: px(2.),
                inset: false,
            });
            ring
        }
    });
    assert_eq!(*ringed.painted.shades.borrow(), [0.5]);
    assert_eq!(ringed.painted.shaded.get(), 0);
}

/// Only the neutral line of the part itself gives way, also below a color that wins over it, and only
/// while the part shows glass.
#[test]
fn the_edge_of_glass_takes_the_place_of_the_neutral_line() {
    const fn border(color: u32) -> (&'static str, Value) {
        ("borderColor", Value::Number(color as f64))
    }
    const LINE: u32 = 0xffdddddd;
    const TABLE: &[Record] = &[
        (
            "line",
            0,
            0.,
            &[("glassLine", Value::Number(1.)), border(LINE)],
        ),
        ("other", 1, 0., &[border(0xffff0000)]),
        ("same", 0, 0., &[border(LINE)]),
    ];
    fn styled(part: Div, tokens: &[&str]) -> Div {
        let mut own = StyleRefinement::default();
        let cascade = Cascade::default();
        for token in tokens {
            cascade.apply(TABLE, 390., token, &mut own);
        }
        let mut part = part.border_2();
        part.style().border_color = own.border_color;
        part
    }
    let borders = |stage: &Stage| {
        let mut widths = stage.painted.borders.take();
        widths.sort_by(f32::total_cmp);
        // Each side is a quad.
        widths.dedup();
        widths
    };
    let reduced = Preferences {
        transparency: Preference::Restricted,
        ..allowed().unwrap()
    };
    type Style = fn(Div) -> Div;
    let cases: [(Style, &[f32], &[f32]); 3] = [
        (|part| styled(part, &["line"]), &[], &[40.]),
        (|part| styled(part, &["line", "other"]), &[], &[40.]),
        (
            |part| {
                styled(part, &["same"]).child(styled(div().size(px(10.)).rounded_full(), &["line"]))
            },
            &[10., 40.],
            &[10., 40.],
        ),
    ];
    for (style, shown, refused) in cases {
        for (preferences, expected) in [(allowed(), shown), (Some(reduced), refused)] {
            let stage = Stage::new(preferences, |page| page.style = style);
            assert_eq!(borders(&stage), expected);
        }
    }
}
