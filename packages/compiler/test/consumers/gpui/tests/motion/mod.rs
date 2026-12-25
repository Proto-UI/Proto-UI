//! Root motion on GPUI: springs, growth, opacity, pull, light and glass together.

use generated_gpui_consumer::motion_probes::{
    grow_across_probe, grow_probe, motion_probe, plain_scale_probe,
};
use generated_gpui_consumer::official::glass_button;
use gpui::{
    div, point, prelude::*, px, rgb, size, AppContext, Bounds, Context, DevicePixels, Entity,
    HeadlessAppContext, HeadlessAtlas, InputEvent, Modifiers, MouseButton,
    MouseDownEvent, MouseExitEvent, MouseMoveEvent, MouseUpEvent, NoopTextSystem, PlatformAtlas,
    PlatformHeadlessRenderer, PlatformTextSystem, Point, Pixels, PolychromeSprite, Quad, Rgba,
    RenderGlyphParams, ScaledPixels, Scene, Size, StyleRefinement, Window, WindowHandle,
    AtlasKey, AtlasTile,
};
use image::RgbaImage;
use proto_ui_gpui_support::glass::{scene, Preference, Preferences, Scheme, Source};
use std::{
    borrow::Cow,
    cell::RefCell,
    rc::Rc,
    sync::Arc,
    time::Duration,
};

const PLATE: u32 = 0x336699;
const NEUTRAL: u32 = 0x808080;
const PRIMARY: u32 = 0x0a8dfd;
const DESTRUCTIVE: u32 = 0xff3438;
const INK: u32 = 0x203040;

// ---------------------------------------------------------------------------
// Test text system: shaped like the noop system, but every glyph has a pixel
// so GPUI paints monochrome sprites that carry the current text colour.
// ---------------------------------------------------------------------------

struct InkText;

impl PlatformTextSystem for InkText {
    fn add_fonts(&self, fonts: Vec<Cow<'static, [u8]>>) -> gpui::Result<()> {
        NoopTextSystem.add_fonts(fonts)
    }
    fn all_font_names(&self) -> Vec<String> {
        NoopTextSystem.all_font_names()
    }
    fn font_id(&self, descriptor: &gpui::Font) -> gpui::Result<gpui::FontId> {
        NoopTextSystem.font_id(descriptor)
    }
    fn font_metrics(&self, font_id: gpui::FontId) -> gpui::FontMetrics {
        NoopTextSystem.font_metrics(font_id)
    }
    fn typographic_bounds(
        &self,
        font_id: gpui::FontId,
        glyph_id: gpui::GlyphId,
    ) -> gpui::Result<Bounds<f32>> {
        NoopTextSystem.typographic_bounds(font_id, glyph_id)
    }
    fn advance(
        &self,
        font_id: gpui::FontId,
        glyph_id: gpui::GlyphId,
    ) -> gpui::Result<Size<f32>> {
        NoopTextSystem.advance(font_id, glyph_id)
    }
    fn glyph_for_char(&self, font_id: gpui::FontId, ch: char) -> Option<gpui::GlyphId> {
        NoopTextSystem.glyph_for_char(font_id, ch)
    }
    fn glyph_raster_bounds(
        &self,
        _params: &RenderGlyphParams,
    ) -> gpui::Result<Bounds<DevicePixels>> {
        Ok(Bounds {
            origin: point(DevicePixels(0), DevicePixels(0)),
            size: size(DevicePixels(1), DevicePixels(1)),
        })
    }
    fn rasterize_glyph(
        &self,
        _params: &RenderGlyphParams,
        raster_bounds: Bounds<DevicePixels>,
    ) -> gpui::Result<(Size<DevicePixels>, Vec<u8>)> {
        let width = raster_bounds.size.width.0.max(0) as usize;
        let height = raster_bounds.size.height.0.max(0) as usize;
        Ok((raster_bounds.size, vec![255; width * height]))
    }
    fn layout_line(
        &self,
        text: &str,
        font_size: Pixels,
        runs: &[gpui::FontRun],
    ) -> gpui::LineLayout {
        NoopTextSystem.layout_line(text, font_size, runs)
    }
    fn recommended_rendering_mode(
        &self,
        font_id: gpui::FontId,
        font_size: Pixels,
    ) -> gpui::TextRenderingMode {
        NoopTextSystem.recommended_rendering_mode(font_id, font_size)
    }
}

// ---------------------------------------------------------------------------
// A renderer that keeps the painted quads and sprites and the image bytes put
// into the atlas, so tests read the scene without a GPU.
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct CapturedImage {
    width: u32,
    height: u32,
    bytes: Vec<u8>,
}

#[derive(Clone)]
struct RecordingAtlas {
    inner: Arc<HeadlessAtlas>,
    images: Rc<RefCell<Vec<CapturedImage>>>,
}

impl Default for RecordingAtlas {
    fn default() -> Self {
        Self {
            inner: Arc::new(HeadlessAtlas::default()),
            images: Rc::new(RefCell::new(Vec::new())),
        }
    }
}

impl PlatformAtlas for RecordingAtlas {
    fn get_or_insert_with<'a>(
        &self,
        key: AtlasKey,
        build: &mut dyn FnMut() -> gpui::Result<Option<(Size<DevicePixels>, Cow<'a, [u8]>)>>,
    ) -> gpui::Result<Option<AtlasTile>> {
        let image = matches!(&key, AtlasKey::Image(_));
        let images = self.images.clone();
        let mut run = || {
            let value = build();
            if image {
                if let Ok(Some((size, bytes))) = &value {
                    images.borrow_mut().push(CapturedImage {
                        width: size.width.0.max(0) as u32,
                        height: size.height.0.max(0) as u32,
                        bytes: bytes.as_ref().to_vec(),
                    });
                }
            }
            value
        };
        self.inner.get_or_insert_with(key, &mut run)
    }
    fn remove(&self, key: &AtlasKey) {
        self.inner.remove(key);
    }
    fn remove_where(&self, predicate: &mut dyn FnMut(&AtlasKey) -> bool) {
        self.inner.remove_where(predicate);
    }
    fn texture_bytes(&self, texture_id: gpui::AtlasTextureId) -> usize {
        self.inner.texture_bytes(texture_id)
    }
    fn take_glyphs_invalidated(&self) -> bool {
        self.inner.take_glyphs_invalidated()
    }
}

#[derive(Clone, Default)]
struct Painted {
    atlas: RecordingAtlas,
    quads: Rc<RefCell<Vec<Quad>>>,
    images: Rc<RefCell<Vec<PolychromeSprite>>>,
    mono: Rc<RefCell<Vec<gpui::MonochromeSprite>>>,
}

impl PlatformHeadlessRenderer for Painted {
    fn render_scene(&mut self, _: &Scene, _: Size<DevicePixels>) -> gpui::Result<()> {
        Ok(())
    }
    fn render_scene_to_image(
        &mut self,
        scene: &Scene,
        size: Size<DevicePixels>,
    ) -> gpui::Result<RgbaImage> {
        self.quads.replace(scene.quads.clone());
        self.images.replace(scene.polychrome_sprites.clone());
        self.mono.replace(scene.monochrome_sprites.clone());
        Ok(RgbaImage::new(size.width.0 as u32, size.height.0 as u32))
    }
    fn sprite_atlas(&self) -> Arc<dyn PlatformAtlas> {
        Arc::new(self.atlas.clone())
    }
}

impl Painted {
    fn quads(&self) -> Vec<Quad> {
        self.quads.borrow().clone()
    }
    fn images(&self) -> Vec<PolychromeSprite> {
        self.images.borrow().clone()
    }
    fn mono(&self) -> Vec<gpui::MonochromeSprite> {
        self.mono.borrow().clone()
    }
    fn captures(&self) -> Vec<CapturedImage> {
        self.atlas.images.borrow().clone()
    }
    /// The largest filled quad, which is the moving root surface.
    fn surface(&self) -> Quad {
        self.quads()
            .into_iter()
            .filter(|quad| {
                quad.background
                    .as_solid()
                    .is_some_and(|color| color.a > 0.0001)
            })
            .max_by(|a, b| area(a).partial_cmp(&area(b)).unwrap())
            .expect("a filled root surface")
    }
    /// The largest filled quad that is not the full-window scene backdrop.
    fn root_quad(&self) -> Quad {
        self.quads()
            .into_iter()
            .filter(|quad| {
                quad.background
                    .as_solid()
                    .is_some_and(|color| color.a > 0.0001)
                    && quad.bounds.size.width.0 < 300.0
                    && quad.bounds.size.height.0 < 300.0
            })
            .max_by(|a, b| area(a).partial_cmp(&area(b)).unwrap())
            .expect("a filled root quad")
    }
    fn solid_quads(&self) -> Vec<Quad> {
        self.quads()
            .into_iter()
            .filter(|quad| {
                quad.background
                    .as_solid()
                    .is_some_and(|color| color.a > 0.0001)
            })
            .collect()
    }
    fn text_color(&self) -> Rgba {
        let mono = self.mono();
        assert!(!mono.is_empty(), "expected painted text sprites");
        Rgba::from(mono[0].color)
    }
}

fn area(quad: &Quad) -> f32 {
    quad.bounds.size.width.0 * quad.bounds.size.height.0
}

fn background(quad: &Quad) -> Rgba {
    Rgba::from(quad.background.as_solid().expect("solid background"))
}

fn center(bounds: &Bounds<ScaledPixels>) -> (f32, f32) {
    (
        bounds.origin.x.0 + bounds.size.width.0 / 2.0,
        bounds.origin.y.0 + bounds.size.height.0 / 2.0,
    )
}

fn near(actual: f32, expected: f32, tolerance: f32, what: &str) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{what}: {actual} is not within {tolerance} of {expected}"
    );
}

// ---------------------------------------------------------------------------
// Rig for a generated root component used directly as the window root.
// ---------------------------------------------------------------------------

struct Rig<T: Render + 'static> {
    cx: HeadlessAppContext,
    window: WindowHandle<T>,
    entity: Entity<T>,
    painted: Painted,
    scale: f32,
}

fn context_with(painted: Painted) -> HeadlessAppContext {
    let renderer = painted.clone();
    HeadlessAppContext::with_platform(
        Arc::new(InkText),
        Arc::new(()),
        move || Ok(Some(Box::new(renderer.clone()))),
    )
}

fn open_root<T: Render + 'static>(view: T) -> Rig<T> {
    let painted = Painted::default();
    let mut cx = context_with(painted.clone());
    cx.update(|cx| {
        Preferences {
            transparency: Preference::NoPreference,
            contrast: Preference::NoPreference,
            forced_colors: false,
            scheme: Some(Scheme::Light),
        }
        .state(cx)
    });
    let entity = cx.update(|app| app.new(|_| view));
    let root = entity.clone();
    let window = cx
        .open_window(size(px(240.), px(240.)), |_, _| root)
        .unwrap();
    let scale = cx
        .update_window(window.into(), |_, window, _| window.scale_factor())
        .unwrap();
    Rig {
        cx,
        window,
        entity,
        painted,
        scale,
    }
}

impl<T: Render + 'static> Rig<T> {
    fn refresh(&mut self) {
        let any = self.window.into();
        self.cx
            .update_window(any, |_, window, cx| {
                window.simulate_next_frame(cx);
                window.refresh();
            })
            .unwrap();
        self.cx.run_until_parked();
        self.capture();
    }
    fn capture(&mut self) {
        self.cx.run_until_parked();
        self.cx
            .capture_screenshot(self.window.into())
            .unwrap();
        self.cx.run_until_parked();
    }
    fn advance(&mut self, millis: u64) {
        self.cx.advance_clock(Duration::from_millis(millis));
        self.refresh();
    }
    fn send(&mut self, event: impl InputEvent) {
        let any = self.window.into();
        self.cx
            .update_window(any, |_, window, cx| {
                window.dispatch_event(event.to_platform_input(), cx);
            })
            .unwrap();
        self.cx.run_until_parked();
        self.capture();
    }
    fn logical_center(&self) -> Point<Pixels> {
        let (x, y) = center(&self.painted.surface().bounds);
        point(px(x / self.scale), px(y / self.scale))
    }
}

fn root_style(style: &mut StyleRefinement, background: u32, radius: f32) {
    style.size.width = Some(px(100.).into());
    style.size.height = Some(px(40.).into());
    style.background = Some(rgb(background).into());
    let corner = Some(px(radius).into());
    style.corner_radii.top_left = corner;
    style.corner_radii.top_right = corner;
    style.corner_radii.bottom_right = corner;
    style.corner_radii.bottom_left = corner;
    style.text.color = Some(rgb(INK).into());
}

fn mouse_down(position: Point<Pixels>) -> MouseDownEvent {
    MouseDownEvent {
        button: MouseButton::Left,
        position,
        modifiers: Modifiers::default(),
        click_count: 1,
        first_mouse: false,
    }
}

fn mouse_up(position: Point<Pixels>) -> MouseUpEvent {
    MouseUpEvent {
        button: MouseButton::Left,
        position,
        modifiers: Modifiers::default(),
        click_count: 1,
    }
}

fn mouse_move(position: Point<Pixels>, pressed: bool) -> MouseMoveEvent {
    MouseMoveEvent {
        position,
        pressed_button: pressed.then_some(MouseButton::Left),
        modifiers: Modifiers::default(),
    }
}

fn mouse_exit(position: Point<Pixels>) -> MouseExitEvent {
    MouseExitEvent {
        position,
        pressed_button: Some(MouseButton::Left),
        modifiers: Modifiers::default(),
    }
}

fn scale_props(scale: f64) -> plain_scale_probe::PlainScaleProbeProps {
    plain_scale_probe::PlainScaleProbeProps {
        scale,
        response: 0.4,
        damping: 1.0,
    }
}

fn motion_props(scale: f64, opacity: f64, pull: f64, light: f64) -> motion_probe::MotionProbeProps {
    motion_probe::MotionProbeProps {
        scale,
        opacity,
        response: 0.4,
        damping: 1.0,
        pull,
        light,
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[test]
fn transitions_follow_the_spring_and_retarget_without_a_jump() {
    use plain_scale_probe::PlainScaleProbe;
    let mut rig = open_root(
        PlainScaleProbe::new(scale_props(1.0))
            .with_style_projection(|_, style| root_style(style, PLATE, 20.)),
    );
    rig.refresh();
    let start = rig.painted.surface();
    let start_center = center(&start.bounds);
    assert!(start.bounds.size.width.0 > 0.0 && start.bounds.size.height.0 > 0.0);
    near(start.corner_radii.top_left.0, 20.0 * rig.scale, 1.0, "rest radius");

    // A changed target does not jump on the first look.
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(scale_props(1.2), cx));
    rig.refresh();
    let waiting = rig.painted.surface();
    near(waiting.bounds.size.width.0, start.bounds.size.width.0, 1.0, "first look width");
    near(waiting.bounds.size.height.0, start.bounds.size.height.0, 1.0, "first look height");

    rig.advance(100);
    let moving = rig.painted.surface();
    assert!(moving.bounds.size.width.0 > start.bounds.size.width.0 + 1.0);
    assert!(moving.bounds.size.width.0 < start.bounds.size.width.0 * 1.2 - 1.0);
    let ratio = moving.bounds.size.width.0 / moving.bounds.size.height.0;
    near(ratio, start.bounds.size.width.0 / start.bounds.size.height.0, 0.05, "uniform scale");
    near(center(&moving.bounds).0, start_center.0, 1.0, "moving center x");
    near(center(&moving.bounds).1, start_center.1, 1.0, "moving center y");

    // Retargeting keeps the place and speed of the last painted frame.
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(scale_props(0.8), cx));
    rig.refresh();
    let retargeted = rig.painted.surface();
    near(retargeted.bounds.size.width.0, moving.bounds.size.width.0, 1.0, "retarget width");
    near(retargeted.bounds.size.height.0, moving.bounds.size.height.0, 1.0, "retarget height");

    rig.advance(100);
    let turning = rig.painted.surface();
    assert!(turning.bounds.size.width.0 < moving.bounds.size.width.0 - 1.0);

    rig.advance(2000);
    let settled = rig.painted.surface();
    near(settled.bounds.size.width.0, start.bounds.size.width.0 * 0.8, 1.5, "settled width");
    near(settled.bounds.size.height.0, start.bounds.size.height.0 * 0.8, 1.5, "settled height");
    near(settled.corner_radii.top_left.0, start.corner_radii.top_left.0 * 0.8, 1.5, "scaled radius");
    near(center(&settled.bounds).0, start_center.0, 1.0, "settled center x");
    near(center(&settled.bounds).1, start_center.1, 1.0, "settled center y");
    let settled_color = background(&settled);
    near(settled_color.a, 1.0, 0.01, "settled alpha");

    // Returning to rest restores the element's own surface.
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(scale_props(1.0), cx));
    rig.refresh();
    rig.advance(2000);
    let restored = rig.painted.surface();
    near(restored.bounds.size.width.0, start.bounds.size.width.0, 1.0, "restored width");
    near(restored.bounds.size.height.0, start.bounds.size.height.0, 1.0, "restored height");
    near(restored.corner_radii.top_left.0, start.corner_radii.top_left.0, 1.0, "restored radius");
    let restored_color = background(&restored);
    let start_color = background(&start);
    for (got, want) in [
        (restored_color.r, start_color.r),
        (restored_color.g, start_color.g),
        (restored_color.b, start_color.b),
        (restored_color.a, start_color.a),
    ] {
        near(got, want, 0.01, "restored background");
    }
}

#[test]
fn grow_and_grow_across_size_the_painted_root() {
    use grow_across_probe::GrowAcrossProbe;
    use grow_probe::GrowProbe;

    // grow adds CSS pixels to the longer side and keeps the aspect ratio when growAcross is absent.
    let mut grow = open_root(
        GrowProbe::new(grow_probe::GrowProbeProps {
            grow: 0.0,
            response: 0.26,
            damping: 0.62,
        })
        .with_style_projection(|_, style| root_style(style, PLATE, 20.)),
    );
    grow.refresh();
    let base = grow.painted.surface();
    grow.entity.update(&mut grow.cx, |view, cx| {
        view.set_props(grow_probe::GrowProbeProps {
            grow: 16.0,
            response: 0.26,
            damping: 0.62,
        }, cx)
    });
    grow.refresh();
    near(
        grow.painted.surface().bounds.size.width.0,
        base.bounds.size.width.0,
        1.0,
        "grow starts from rest",
    );
    grow.advance(2000);
    let grown = grow.painted.surface();
    near(grown.bounds.size.width.0, base.bounds.size.width.0 * 1.16, 1.5, "grow width");
    near(grown.bounds.size.height.0, base.bounds.size.height.0 * 1.16, 1.5, "grow height");
    near(center(&grown.bounds).0, center(&base.bounds).0, 1.0, "grow center x");
    near(center(&grown.bounds).1, center(&base.bounds).1, 1.0, "grow center y");
    grow.entity
        .update(&mut grow.cx, |view, cx| {
            view.set_props(
                grow_probe::GrowProbeProps {
                    grow: 0.0,
                    response: 0.26,
                    damping: 0.62,
                },
                cx,
            )
        });
    grow.refresh();
    grow.advance(2000);
    near(grow.painted.surface().bounds.size.width.0, base.bounds.size.width.0, 1.0, "grow returns");

    // growAcross names the growth of the shorter side and sets the lean of the shape.
    let mut across = open_root(
        GrowAcrossProbe::new(grow_across_probe::GrowAcrossProbeProps {
            grow: 0.0,
            growAcross: 0.0,
            response: 0.4,
            damping: 1.0,
        })
        .with_style_projection(|_, style| root_style(style, PLATE, 20.)),
    );
    across.refresh();
    let base = across.painted.surface();
    across.entity.update(&mut across.cx, |view, cx| {
        view.set_props(
            grow_across_probe::GrowAcrossProbeProps {
                grow: 20.0,
                growAcross: 10.0,
                response: 0.4,
                damping: 1.0,
            },
            cx,
        )
    });
    across.refresh();
    across.advance(2000);
    let leaned = across.painted.surface();
    // 100 x 40: grow 20 makes 1.2, and growAcross 10 names 1.25 down.
    near(leaned.bounds.size.width.0, base.bounds.size.width.0 * 1.2, 1.5, "lean width");
    near(leaned.bounds.size.height.0, base.bounds.size.height.0 * 1.25, 1.5, "lean height");
    near(center(&leaned.bounds).0, center(&base.bounds).0, 1.0, "lean center x");
    near(center(&leaned.bounds).1, center(&base.bounds).1, 1.0, "lean center y");
}

#[test]
fn opacity_and_reduced_motion_follow_the_reference() {
    use motion_probe::MotionProbe;
    use plain_scale_probe::PlainScaleProbe;

    // Opacity fades with the same spring as size and snaps back to the baseline.
    let mut rig = open_root(
        MotionProbe::new(motion_props(1.0, 1.0, 0.0, 0.0))
            .with_style_projection(|_, style| root_style(style, PLATE, 12.)),
    );
    rig.refresh();
    let base = rig.painted.surface();
    near(background(&base).a, 1.0, 0.01, "opaque start");
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(motion_props(1.0, 0.5, 0.0, 0.0), cx));
    rig.refresh();
    near(background(&rig.painted.surface()).a, 1.0, 0.01, "opacity waits for the first frame");
    rig.advance(100);
    let fading = background(&rig.painted.surface());
    assert!(fading.a > 0.55 && fading.a < 0.99, "{fading:?}");
    rig.advance(2000);
    let faded = rig.painted.surface();
    near(background(&faded).a, 0.5, 0.02, "faded alpha");
    near(faded.bounds.size.width.0, base.bounds.size.width.0, 1.0, "fade keeps size");
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(motion_props(1.0, 1.0, 0.0, 0.0), cx));
    rig.refresh();
    rig.advance(2000);
    let restored = rig.painted.surface();
    near(background(&restored).a, 1.0, 0.01, "opacity restored");
    near(restored.bounds.size.width.0, base.bounds.size.width.0, 1.0, "opacity restore size");

    // Reduced motion snaps size and skips pulling, but keeps the fade and the light.
    let mut reduced = open_root(
        MotionProbe::new(motion_props(1.0, 1.0, 1.0, 1.0))
            .with_style_projection(|_, style| root_style(style, NEUTRAL, 12.)),
    );
    reduced.cx.update(|cx| cx.set_reduce_motion(true));
    reduced.refresh();
    let base = reduced.painted.surface();
    reduced.entity
        .update(&mut reduced.cx, |view, cx| {
            view.set_props(motion_props(1.2, 1.0, 1.0, 1.0), cx)
        });
    reduced.refresh();
    let snapped = reduced.painted.surface();
    near(snapped.bounds.size.width.0, base.bounds.size.width.0 * 1.2, 1.5, "reduced size");
    reduced.advance(2000);
    let held_base = reduced.painted.surface();
    let center_point = reduced.logical_center();
    reduced.send(mouse_down(center_point));
    reduced.send(mouse_move(
        point(px(center_point.x.as_f32() + 140.0), center_point.y),
        true,
    ));
    reduced.advance(100);
    let pulled = reduced.painted.surface();
    near(pulled.bounds.size.width.0, held_base.bounds.size.width.0, 1.0, "reduced pull width");
    near(pulled.bounds.size.height.0, held_base.bounds.size.height.0, 1.0, "reduced pull height");
    near(center(&pulled.bounds).0, center(&held_base.bounds).0, 1.0, "reduced pull x");
    assert_eq!(reduced.painted.images().len(), 1, "the light still appears");
    reduced.send(mouse_up(point(
        px(center_point.x.as_f32() + 140.0),
        center_point.y,
    )));
    reduced.advance(2000);
    reduced.entity
        .update(&mut reduced.cx, |view, cx| {
            view.set_props(motion_props(1.0, 0.5, 0.0, 0.0), cx)
        });
    reduced.refresh();
    near(background(&reduced.painted.surface()).a, 1.0, 0.01, "reduced fade starts at one");
    reduced.advance(100);
    let fading = background(&reduced.painted.surface());
    assert!(fading.a > 0.55 && fading.a < 0.99, "reduced keeps the fade: {fading:?}");
    reduced.advance(2000);
    near(background(&reduced.painted.surface()).a, 0.5, 0.02, "reduced fade arrives");

    // An unusable spring settles at once.
    let mut invalid = open_root(
        PlainScaleProbe::new(plain_scale_probe::PlainScaleProbeProps {
            scale: 1.0,
            response: 0.0,
            damping: 1.0,
        })
        .with_style_projection(|_, style| root_style(style, PLATE, 12.)),
    );
    invalid.refresh();
    let base = invalid.painted.surface();
    invalid.entity.update(&mut invalid.cx, |view, cx| {
        view.set_props(
            plain_scale_probe::PlainScaleProbeProps {
                scale: 1.5,
                response: 0.0,
                damping: 1.0,
            },
            cx,
        )
    });
    invalid.refresh();
    near(
        invalid.painted.surface().bounds.size.width.0,
        base.bounds.size.width.0 * 1.5,
        1.5,
        "invalid spring snaps",
    );
}

#[test]
fn pull_and_light_follow_a_primary_pointer() {
    use motion_probe::MotionProbe;
    let mut rig = open_root(
        MotionProbe::new(motion_props(1.0, 1.0, 1.0, 1.0))
            .with_style_projection(|_, style| root_style(style, NEUTRAL, 12.)),
    );
    rig.refresh();
    let base = rig.painted.surface();
    let base_center = center(&base.bounds);
    let start_ink = rig.painted.text_color();
    near(start_ink.a, 1.0, 0.01, "ink at rest");
    assert!(rig.painted.images().is_empty());

    let center_point = rig.logical_center();
    rig.send(mouse_down(center_point));
    assert_eq!(rig.painted.images().len(), 1, "the light appears on press");
    let pressed_center = center(&rig.painted.surface().bounds);
    near(pressed_center.0, base_center.0, 1.0, "press does not pull yet");
    assert_ne!(rig.painted.text_color().a, 1.0, "the label is lightened");

    let moved = point(px(center_point.x.as_f32() + 140.0), center_point.y);
    rig.send(mouse_move(moved, true));
    near(
        rig.painted.surface().bounds.size.width.0,
        base.bounds.size.width.0,
        1.0,
        "move does not jump",
    );
    rig.advance(100);
    let pulling = rig.painted.surface();
    let pull_center = center(&pulling.bounds);
    assert!(pull_center.0 > base_center.0 + 1.0, "the root leads the pointer");
    assert!(pulling.bounds.size.width.0 > base.bounds.size.width.0 + 1.0, "width stretches");
    assert!(pulling.bounds.size.height.0 < base.bounds.size.height.0 - 1.0, "height gives way");
    let images = rig.painted.images();
    assert_eq!(images.len(), 1, "one light image");
    let (light_x, light_y) = center(&images[0].bounds);
    near(light_x, pull_center.0, 2.0, "light follows the root x");
    near(light_y, pull_center.1, 2.0, "light follows the root y");

    rig.send(mouse_up(moved));
    rig.advance(100);
    // The light stays after release for EVEN_STAY, and the body springs back.
    let releasing = rig.painted.surface();
    assert!(
        center(&releasing.bounds).0 < pull_center.0,
        "the body starts returning"
    );
    assert_eq!(rig.painted.images().len(), 1, "the light stays while fading");
    rig.advance(2000);
    let restored = rig.painted.surface();
    near(restored.bounds.size.width.0, base.bounds.size.width.0, 1.0, "pull returns width");
    near(restored.bounds.size.height.0, base.bounds.size.height.0, 1.0, "pull returns height");
    near(center(&restored.bounds).0, base_center.0, 1.0, "pull returns x");
    near(center(&restored.bounds).1, base_center.1, 1.0, "pull returns y");
    assert!(rig.painted.images().is_empty(), "the light is gone");
    near(rig.painted.text_color().a, 1.0, 0.01, "ink restored");
    near(rig.painted.text_color().r, start_ink.r, 0.01, "ink colour restored");
}

#[test]
fn a_press_that_leaves_waits_for_the_pointer_to_rise() {
    use motion_probe::MotionProbe;
    let mut rig = open_root(
        MotionProbe::new(motion_props(1.0, 1.0, 1.0, 1.0))
            .with_style_projection(|_, style| root_style(style, NEUTRAL, 12.)),
    );
    rig.refresh();
    let base = rig.painted.surface();
    let base_center = center(&base.bounds);
    let center_point = rig.logical_center();
    rig.send(mouse_down(center_point));
    rig.send(mouse_move(
        point(px(center_point.x.as_f32() + 140.0), center_point.y),
        true,
    ));
    rig.advance(100);
    let pulled = rig.painted.surface();
    assert!(center(&pulled.bounds).0 > base_center.0 + 1.0);
    assert_eq!(rig.painted.images().len(), 1);

    // A mouse that left does not end the pressed state until the button rises.
    rig.send(mouse_exit(point(px(-10.), px(-10.))));
    rig.entity
        .update(&mut rig.cx, |view, cx| view.set_props(motion_props(1.0, 1.0, 0.0, 0.0), cx));
    rig.refresh();
    rig.advance(100);
    assert_eq!(rig.painted.images().len(), 1, "the light stays with the contact");
    assert!(
        center(&rig.painted.surface().bounds).0 > base_center.0 + 1.0,
        "the deferred spec did not take the pull yet"
    );

    rig.send(mouse_up(center_point));
    rig.advance(2000);
    let restored = rig.painted.surface();
    near(restored.bounds.size.width.0, base.bounds.size.width.0, 1.0, "deferred width");
    near(center(&restored.bounds).0, base_center.0, 1.0, "deferred x");
    assert!(rig.painted.images().is_empty(), "the light is released once the pointer rises");
    near(rig.painted.text_color().a, 1.0, 0.01, "ink restored after deferral");
}

#[test]
fn the_light_paints_its_texture_rim_and_label() {
    use motion_probe::MotionProbe;
    let mut rig = open_root(
        MotionProbe::new(motion_props(1.0, 1.0, 0.0, 1.0))
            .with_style_projection(|_, style| root_style(style, PRIMARY, 12.)),
    );
    rig.refresh();
    let base = rig.painted.surface();
    let start_ink = rig.painted.text_color();
    assert!(rig.painted.images().is_empty());
    assert!(rig.painted.captures().is_empty());

    let center_point = rig.logical_center();
    rig.send(mouse_down(center_point));
    rig.advance(50);
    let surface = rig.painted.surface();
    near(surface.bounds.size.width.0, base.bounds.size.width.0, 1.0, "light keeps size");

    // The light texture is drawn over the root with opaque pixels in the middle.
    assert_eq!(rig.painted.images().len(), 1);
    let (light_x, light_y) = center(&rig.painted.images()[0].bounds);
    near(light_x, center(&surface.bounds).0, 2.0, "light center x");
    near(light_y, center(&surface.bounds).1, 2.0, "light center y");
    let captures = rig.painted.captures();
    let texture = captures.last().expect("a light texture");
    near(texture.width as f32, 100.0 * rig.scale, 3.0, "texture width");
    near(texture.height as f32, 40.0 * rig.scale, 3.0, "texture height");
    assert_eq!(
        texture.bytes.len(),
        texture.width as usize * texture.height as usize * 4
    );
    let strongest = texture
        .bytes
        .chunks_exact(4)
        .map(|pixel| pixel[3])
        .max()
        .unwrap_or(0);
    assert!(strongest > 40, "the light texture is painted: {strongest}");

    // A tinted fill lifts its colour and paints an inset rim over the root.
    let rim = rig
        .painted
        .solid_quads()
        .into_iter()
        .find(|quad| quad.bounds.size.width.0 < surface.bounds.size.width.0 - 1.0)
        .expect("a filled rim quad");
    let rim_color = background(&rim);
    let levels = [
        (PRIMARY >> 16) as f64,
        ((PRIMARY >> 8) & 0xff) as f64,
        (PRIMARY & 0xff) as f64,
    ];
    for (channel, level) in levels.into_iter().enumerate() {
        let expected = (level * 1.125).min(255.0) / 255.0;
        let got = match channel {
            0 => rim_color.r,
            1 => rim_color.g,
            _ => rim_color.b,
        };
        near(got, expected as f32, 0.02, "rim channel");
    }
    near(rim_color.a, (1.0 - (-0.05f64 / 0.02).exp()) as f32, 0.03, "rim alpha");
    let across = surface.bounds.size.width.0 / base.bounds.size.width.0;
    let inset = across * rig.scale;
    near(
        rim.bounds.origin.x.0 - surface.bounds.origin.x.0,
        inset,
        1.0,
        "rim left inset",
    );
    near(
        rim.bounds.origin.y.0 - surface.bounds.origin.y.0,
        inset,
        1.0,
        "rim top inset",
    );

    // The label mixes toward white and becomes translucent while lit.
    let lit_ink = rig.painted.text_color();
    let base_ink = Rgba::from(rgb(INK));
    near(lit_ink.a, 0.75, 0.02, "label opacity");
    for (got, base) in [
        (lit_ink.r, base_ink.r),
        (lit_ink.g, base_ink.g),
        (lit_ink.b, base_ink.b),
    ] {
        assert!(got > base && got < 1.0, "label whitened: {got} from {base}");
    }

    rig.send(mouse_up(center_point));
    rig.advance(2000);
    let restored = rig.painted.surface();
    near(restored.bounds.size.width.0, base.bounds.size.width.0, 1.0, "light restored size");
    assert!(rig.painted.images().is_empty(), "light texture removed");
    assert!(
        rig.painted.solid_quads().iter().all(|quad| {
            (quad.bounds.size.width.0 - restored.bounds.size.width.0).abs() < 1.0
                && (quad.bounds.size.height.0 - restored.bounds.size.height.0).abs() < 1.0
        }),
        "rim removed"
    );
    near(rig.painted.text_color().a, 1.0, 0.01, "label restored");
    near(rig.painted.text_color().r, start_ink.r, 0.01, "label colour restored");
}

// ---------------------------------------------------------------------------
// Glass together with motion.
// ---------------------------------------------------------------------------

struct Shelf(Entity<glass_button::Button>);

impl Render for Shelf {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        scene(
            Source::color([0.5; 3]),
            div()
                .size(px(200.))
                .pt(px(30.))
                .pl(px(50.))
                .child(self.0.clone()),
        )
    }
}

fn tokens(token: &str, style: &mut StyleRefinement) {
    match token {
        "bg-secondary" => style.background = Some(rgb(PLATE).into()),
        "bg-primary" => style.background = Some(rgb(PRIMARY).into()),
        "bg-destructive" => style.background = Some(rgb(DESTRUCTIVE).into()),
        "text-primary-foreground" => style.text.color = Some(rgb(INK).into()),
        "rounded-full" => {
            let round = Some(px(9999.).into());
            style.corner_radii.top_left = round;
            style.corner_radii.top_right = round;
            style.corner_radii.bottom_right = round;
            style.corner_radii.bottom_left = round;
        }
        _ => {}
    }
}

fn allowed() -> Preferences {
    Preferences {
        transparency: Preference::NoPreference,
        contrast: Preference::NoPreference,
        forced_colors: false,
        scheme: Some(Scheme::Dark),
    }
}

fn glass_rig(
    preferences: Preferences,
    props: glass_button::ButtonProps,
) -> (Rig<Shelf>, Entity<glass_button::Button>) {
    let painted = Painted::default();
    let mut cx = context_with(painted.clone());
    cx.update(|cx| preferences.state(cx));
    let button = cx.update(|cx| {
        let scope = glass_button::ContextScope::new(tokens);
        glass_button::Button::mount(props, &scope, cx).unwrap()
    });
    button.update(&mut cx, |view, cx| {
        view.set_style_projection(
            |_, style| {
                style.size.width = Some(px(100.).into());
                style.size.height = Some(px(40.).into());
                style.text.color = Some(rgb(INK).into());
            },
            cx,
        );
    });
    let shelf = cx.update(|app| app.new(|_| Shelf(button.clone())));
    let root = shelf.clone();
    let window = cx
        .open_window(size(px(200.), px(200.)), |_, _| root)
        .unwrap();
    let scale = cx
        .update_window(window.into(), |_, window, _| window.scale_factor())
        .unwrap();
    (
        Rig {
            cx,
            window,
            entity: shelf,
            painted,
            scale,
        },
        button,
    )
}

fn sampled_fill(capture: &CapturedImage) -> [f64; 3] {
    let mut sum = [0.0; 3];
    for fx in [0.3f64, 0.5, 0.7] {
        let x = ((fx * f64::from(capture.width)).floor() as u32).min(capture.width - 1);
        for fy in [0.3f64, 0.5, 0.7] {
            let y = ((fy * f64::from(capture.height)).floor() as u32).min(capture.height - 1);
            let offset = ((y * capture.width + x) * 4) as usize;
            // The renderer stores RGB as BGRA bytes.
            for (channel, byte) in [(0, 2usize), (1, 1), (2, 0)] {
                sum[channel] += f64::from(capture.bytes[offset + byte]) / 9.0;
            }
        }
    }
    [sum[0].round(), sum[1].round(), sum[2].round()]
}

#[test]
fn glass_and_motion_move_and_light_the_same_root() {
    let (mut rig, button) = glass_rig(
        allowed(),
        glass_button::ButtonProps {
            variant: Some(Some("prominent".into())),
            ..glass_button::ButtonProps::new()
        },
    );
    rig.refresh();
    let report = button
        .read_with(&rig.cx, |view, _| view.glass_report())
        .expect("a glass report");
    assert_eq!(report.requested, proto_ui_gpui_support::glass::Scope::InAppBackdrop);
    assert!(report.outcome.is_ok(), "{:?}", report.outcome);
    let base_images = rig.painted.images();
    assert_eq!(base_images.len(), 1, "glass at rest");
    let base_glass = base_images[0].bounds;
    let (base_x, base_y) = center(&base_glass);
    let base_captures = rig.painted.captures();
    let glass_picture = base_captures[0].clone();

    let center_point = point(px(base_x / rig.scale), px(base_y / rig.scale));
    rig.send(mouse_down(center_point));
    rig.advance(2000);
    let report = button
        .read_with(&rig.cx, |view, _| view.glass_report())
        .expect("a glass report");
    assert!(report.outcome.is_ok(), "glass stays while held: {:?}", report.outcome);
    let images = rig.painted.images();
    assert_eq!(images.len(), 2, "glass and light sprites");
    let glass = images[0].bounds;
    let light = images[1].bounds;
    let grow = 1.0 + 16.0 / 100.0;
    near(glass.size.width.0, base_glass.size.width.0 * grow, 2.0, "glass width grows");
    near(glass.size.height.0, base_glass.size.height.0 * grow, 2.0, "glass height grows");
    near(center(&glass).0, base_x, 1.0, "glass center x");
    near(center(&glass).1, base_y, 1.0, "glass center y");
    near(light.size.width.0, 100.0 * rig.scale * grow, 2.5, "light width");
    near(light.size.height.0, 40.0 * rig.scale * grow, 2.5, "light height");
    near(center(&light).0, base_x, 1.5, "light center x");
    near(center(&light).1, base_y, 1.5, "light center y");

    // The tinted glass light takes its base colour from the glass picture itself.
    let fill = sampled_fill(&glass_picture);
    let rim = rig
        .painted
        .solid_quads()
        .into_iter()
        .find(|quad| quad.bounds.size.width.0 < light.size.width.0 - 1.0)
        .expect("a glass light rim");
    let rim_color = background(&rim);
    for (channel, level) in fill.into_iter().enumerate() {
        let expected = ((level * 1.125).min(255.0) / 255.0) as f32;
        let got = match channel {
            0 => rim_color.r,
            1 => rim_color.g,
            _ => rim_color.b,
        };
        near(got, expected, 0.02, "glass rim channel");
    }
    near(rim_color.a, 1.0, 0.03, "glass rim alpha");

    rig.send(mouse_up(center_point));
    rig.advance(2000);
    let report = button
        .read_with(&rig.cx, |view, _| view.glass_report())
        .expect("a glass report");
    assert!(report.outcome.is_ok(), "glass after release: {:?}", report.outcome);
    let images = rig.painted.images();
    assert_eq!(images.len(), 1, "the light leaves the glass at rest");
    near(images[0].bounds.size.width.0, base_glass.size.width.0, 1.5, "glass width returns");
    near(images[0].bounds.size.height.0, base_glass.size.height.0, 1.5, "glass height returns");
    near(center(&images[0].bounds).0, base_x, 1.0, "glass returns to its place");
    near(center(&images[0].bounds).1, base_y, 1.0, "glass returns to its place y");
    assert_eq!(rig.painted.solid_quads().len(), 1, "the rim is gone");
}

#[test]
fn official_button_drops_the_light_when_contrast_or_forced_colors_ask() {
    for (name, preferences) in [
        (
            "contrast",
            Preferences {
                contrast: Preference::Restricted,
                ..allowed()
            },
        ),
        (
            "forced colors",
            Preferences {
                forced_colors: true,
                ..allowed()
            },
        ),
    ] {
        let (mut rig, button) = glass_rig(preferences, glass_button::ButtonProps::new());
        rig.refresh();
        let report = button
            .read_with(&rig.cx, |view, _| view.glass_report())
            .expect("a glass report");
        assert!(report.outcome.is_err(), "{name}: glass is refused");
        assert!(rig.painted.images().is_empty(), "{name}: no glass image");
        let base = rig.painted.root_quad();
        let base_captures = rig.painted.captures();
        assert!(base_captures.is_empty(), "{name}: no glass image bytes");
        let center_point = point(
            px(center(&base.bounds).0 / rig.scale),
            px(center(&base.bounds).1 / rig.scale),
        );
        rig.send(mouse_down(center_point));
        rig.advance(2000);
        let grown = rig.painted.root_quad();
        near(grown.bounds.size.width.0, base.bounds.size.width.0 * 1.16, 1.5, name);
        near(grown.bounds.size.height.0, base.bounds.size.height.0 * 1.16, 1.5, name);
        assert!(
            rig.painted.images().is_empty(),
            "{name}: no light image on a held button"
        );
        assert!(
            rig.painted.captures().is_empty(),
            "{name}: no light texture was built"
        );
        rig.send(mouse_up(center_point));
        rig.advance(2000);
        near(
            rig.painted.root_quad().bounds.size.width.0,
            base.bounds.size.width.0,
            1.0,
            name,
        );
    }
}
