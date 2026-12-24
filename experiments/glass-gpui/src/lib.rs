//! Glass over a stated source: compute the picture on the CPU, paint it as an image.
use gpui::*;
use image::{Frame, RgbaImage};
use std::sync::Arc;

/// A stand-in, the same lens as in the Flutter probe. Nothing here was fitted to Apple's glass.
/// Lengths are logical pixels.
pub struct Model {
    pub zone: f32,
    pub reach: f32,
    pub lift: f32,
    pub rim: f32,
    pub outset: f32,
}
pub const STAND_IN: Model = Model {
    zone: 40.,
    reach: 44.,
    lift: 0.1,
    rim: 4.,
    outset: 48.,
};

/// What the application says is behind the glass, one entry for each logical pixel.
pub enum Source {
    Color([f32; 3]),
    Pixels {
        width: usize,
        height: usize,
        rgb: Vec<[f32; 3]>,
    },
}
impl Source {
    fn at(&self, x: f32, y: f32) -> [f32; 3] {
        match self {
            Source::Color(color) => *color,
            Source::Pixels { width, height, rgb } => {
                let (x, y) = (
                    (x - 0.5).clamp(0., *width as f32 - 1.),
                    (y - 0.5).clamp(0., *height as f32 - 1.),
                );
                let (left, top) = (x as usize, y as usize);
                let (right, bottom) = ((left + 1).min(width - 1), (top + 1).min(height - 1));
                let (fx, fy) = (x - left as f32, y - top as f32);
                std::array::from_fn(|c| {
                    let row = |y: usize| {
                        rgb[y * width + left][c] * (1. - fx) + rgb[y * width + right][c] * fx
                    };
                    row(top) * (1. - fy) + row(bottom) * fy
                })
            }
        }
    }
    /// Relative luminance of the mean below the part.
    pub fn luminance(&self, origin: [f32; 2], size: [f32; 2]) -> f32 {
        let mut mean = [0f32; 3];
        for step in 0..256 {
            let (x, y) = ((step % 16) as f32 + 0.5, (step / 16) as f32 + 0.5);
            let rgb = self.at(origin[0] + x / 16. * size[0], origin[1] + y / 16. * size[1]);
            (0..3).for_each(|c| mean[c] += rgb[c] / 256.);
        }
        let linear = |v: f32| {
            if v <= 0.04045 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * linear(mean[0]) + 0.7152 * linear(mean[1]) + 0.0722 * linear(mean[2])
    }
}

/// The box of the part in device pixels, and the image around it. Straight alpha, BGRA for GPUI.
pub fn compute(
    model: &Model,
    source: &Source,
    size: [u32; 2],
    radius: f32,
    scale: f32,
    origin: [f32; 2],
    press: f32,
) -> RgbaImage {
    let pad = (model.outset * scale).ceil() as u32;
    let (w, h) = (size[0] as f32 / scale, size[1] as f32 / scale);
    let radius = radius.min(w.min(h) / 2.);
    let byte = |v: f32| (v.clamp(0., 1.) * 255. + 0.5) as u8;
    RgbaImage::from_fn(size[0] + 2 * pad, size[1] + 2 * pad, |px, py| {
        let x = (px as f32 + 0.5 - pad as f32) / scale;
        let y = (py as f32 + 0.5 - pad as f32) / scale;
        let (cx, cy) = (x - w / 2., y - h / 2.);
        let (qx, qy) = (cx.abs() - w / 2. + radius, cy.abs() - h / 2. + radius);
        let d = qx.max(0.).hypot(qy.max(0.)) + qx.max(qy).min(0.) - radius;
        if d > 0. {
            let alpha = 0.55 * (-d / 14.).exp() * (1. - d / model.outset).max(0.);
            return if d < model.rim {
                image::Rgba([51, 51, 255, 255])
            } else {
                image::Rgba([0, 0, 0, byte(alpha)])
            };
        }
        let t = (-d / model.zone).clamp(0., 1.);
        let bend = 1. - t * t * (3. - 2. * t);
        let shift = bend * bend * model.reach * (1. + 0.25 * press);
        let length = (cx + 0.001).hypot(cy + 0.001);
        let rgb = source
            .at(
                origin[0] + x - cx / length * shift,
                origin[1] + y - cy / length * shift,
            )
            .map(|v| byte(v * (1. - model.lift) + model.lift));
        image::Rgba([rgb[2], rgb[1], rgb[0], 255])
    })
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ink {
    Dark,
    Light,
}
type Content = Box<dyn Fn(Ink) -> AnyElement>;

/// What a part keeps between frames.
#[derive(Default)]
pub struct Kept {
    key: Option<([u32; 2], [i32; 2], u32, u32)>,
    pub image: Option<Arc<RenderImage>>,
    pub ink: Option<Ink>,
    pub images: usize,
    pub second_layouts: usize,
}

pub struct Glass {
    pub source: Arc<Source>,
    pub radius: f32,
    pub press: f32,
    pub kept: Entity<Kept>,
    pub content: Content,
    /// Makes the image wider than its box, as a control.
    pub extra: u32,
}
impl Element for Glass {
    type RequestLayoutState = (AnyElement, Ink);
    type PrepaintState = Bounds<Pixels>;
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
    ) -> (LayoutId, Self::RequestLayoutState) {
        // The content decides the size, so it is laid out before the glass knows its place.
        let ink = self.kept.read(cx).ink.unwrap_or(Ink::Dark);
        let mut content = (self.content)(ink);
        (content.request_layout(window, cx), (content, ink))
    }
    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        (content, ink): &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Bounds<Pixels> {
        let scale = window.scale_factor();
        // GPUI's layout has already put the box on device pixels, scroll offsets included.
        let device = |v: Pixels| (v.as_f32() * scale).round();
        let (left, top) = (device(bounds.left()), device(bounds.top()));
        let size = [device(bounds.right()) - left, device(bounds.bottom()) - top];
        let pixels = [size[0] as u32 + self.extra, size[1] as u32];
        let origin = [left / scale, top / scale];
        let lum = self.source.luminance(origin, size.map(|v| v / scale));
        let turned = if lum < 0.18 { Ink::Light } else { Ink::Dark };
        if turned != *ink {
            // One more layout, only in the frame where the glass turns.
            *content = (self.content)(turned);
            content.layout_as_root(bounds.size.map(AvailableSpace::Definite), window, cx);
            content.prepaint_at(bounds.origin, window, cx);
            self.kept.update(cx, |kept, _| kept.second_layouts += 1);
        } else {
            content.prepaint(window, cx);
        }
        let key = (
            pixels,
            [left, top].map(|v| (v * 64.) as i32),
            scale.to_bits(),
            self.press.to_bits(),
        );
        let old = self.kept.update(cx, |kept, _| {
            kept.ink = Some(turned);
            if kept.key == Some(key) {
                return None;
            }
            let picture = compute(
                &STAND_IN,
                &self.source,
                pixels,
                self.radius,
                scale,
                origin,
                self.press,
            );
            kept.key = Some(key);
            kept.images += 1;
            kept.image
                .replace(Arc::new(RenderImage::new([Frame::new(picture)])))
        });
        if let Some(old) = old {
            window.drop_image(old).ok();
        }
        let pad = (STAND_IN.outset * scale).ceil();
        Bounds::from_corners(
            point(px((left - pad) / scale), px((top - pad) / scale)),
            point(
                px((left + size[0] + pad) / scale),
                px((top + size[1] + pad) / scale),
            ),
        )
    }
    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        (content, _): &mut Self::RequestLayoutState,
        area: &mut Bounds<Pixels>,
        window: &mut Window,
        cx: &mut App,
    ) {
        let image = self.kept.read(cx).image.clone().unwrap();
        window
            .paint_image(*area, *area, Corners::default(), image, 0, false)
            .unwrap();
        content.paint(window, cx);
    }
}
