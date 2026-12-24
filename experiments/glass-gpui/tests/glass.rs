// GPUI exports a `test` attribute of its own.
use core::prelude::v1::test;
use glass_gpui::*;
use gpui::prelude::FluentBuilder;
use gpui::*;
use image::RgbaImage;
use std::{sync::Arc, time::Instant};

const WINDOW: (usize, usize) = (390, 240);

/// Squares of 20 × 20 with a line every 40, so that a bend shows.
fn squares() -> Source {
    let colours = [
        [1., 0.23, 0.19],
        [1., 0.8, 0.],
        [0.2, 0.78, 0.35],
        [0., 0.48, 1.],
    ];
    let rgb = (0..WINDOW.0 * WINDOW.1)
        .map(|i| {
            let (x, y) = (i % WINDOW.0, i / WINDOW.0);
            match (x / 20, y / 20) {
                _ if x % 40 == 0 || y % 40 == 0 => [0.; 3],
                (column, row) if (row + column) % 2 == 0 => [1.; 3],
                (column, _) => colours[column % 4],
            }
        })
        .collect();
    Source::Pixels {
        width: WINDOW.0,
        height: WINDOW.1,
        rgb,
    }
}

struct Page {
    source: Arc<Source>,
    kept: Entity<Kept>,
    at: (f32, f32),
    size: (f32, f32),
    press: f32,
    glass: bool,
    extra: u32,
}
impl Render for Page {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let (w, h) = self.size;
        let page = div().size_full().bg(match &*self.source {
            Source::Color([r, g, b]) => Rgba {
                r: *r,
                g: *g,
                b: *b,
                a: 1.,
            },
            _ => rgb(0x8090a0),
        });
        page.when(self.glass, |page| {
            page.child(
                div()
                    .absolute()
                    .left(px(self.at.0))
                    .top(px(self.at.1))
                    .child(Glass {
                        source: self.source.clone(),
                        radius: h / 2.,
                        press: self.press,
                        kept: self.kept.clone(),
                        extra: self.extra,
                        content: Box::new(move |ink| {
                            let color = if ink == Ink::Dark {
                                rgb(0x000000)
                            } else {
                                rgb(0xffffff)
                            };
                            div()
                                .w(px(w))
                                .h(px(h))
                                .flex()
                                .items_center()
                                .justify_center()
                                .text_color(color)
                                .text_size(px(22.))
                                .child("Label")
                                .into_any_element()
                        }),
                    }),
            )
        })
    }
}

struct Stage {
    cx: HeadlessAppContext,
    window: WindowHandle<Page>,
}
impl Stage {
    fn new(source: Source, scale: f32) -> Self {
        let mut cx = HeadlessAppContext::with_platform(
            Arc::new(gpui_renderer_wgpu::CosmicTextSystem::new("DejaVu Sans")),
            Arc::new(()),
            || {
                Ok(Some(Box::new(
                    gpui_renderer_wgpu::WgpuHeadlessRenderer::new()?,
                )))
            },
        );
        let area = size(px(WINDOW.0 as f32), px(WINDOW.1 as f32));
        let window = cx
            .open_window(area, |_, cx| {
                let kept = cx.new(|_| Kept::default());
                cx.new(|_| Page {
                    source: Arc::new(source),
                    kept,
                    at: (75.3, 92.6),
                    size: (240.4, 56.4),
                    press: 0.,
                    glass: true,
                    extra: 0,
                })
            })
            .unwrap();
        cx.simulate_window_scale_factor_change(window.into(), scale);
        Stage { cx, window }
    }
    fn set(&mut self, change: impl FnOnce(&mut Page)) {
        self.window
            .update(&mut self.cx, |page, _, cx| {
                change(page);
                cx.notify()
            })
            .unwrap();
    }
    fn shot(&mut self) -> RgbaImage {
        self.cx.run_until_parked();
        self.cx
            .update_window(self.window.into(), |_, window, cx| {
                window.draw(cx).clear(cx)
            })
            .unwrap();
        self.cx.capture_screenshot(self.window.into()).unwrap()
    }
    fn kept<R>(&mut self, read: impl FnOnce(&Kept) -> R) -> R {
        self.window
            .update(&mut self.cx, |page, _, cx| read(page.kept.read(cx)))
            .unwrap()
    }
}

/// Largest difference inside the shape (opaque), and outside it (alpha), away from the label.
fn differences(stage: &mut Stage, scale: f32) -> (usize, u8, u8) {
    let with = stage.shot();
    stage.set(|page| page.glass = false);
    let without = stage.shot();
    stage.set(|page| page.glass = true);
    let (left, top) = ((75.3 * scale).round() as u32, (92.6 * scale).round() as u32);
    let pad = (STAND_IN.outset * scale).ceil() as u32;
    let image = stage.kept(|kept| kept.image.clone().unwrap());
    let (bytes, size) = (image.as_bytes(0).unwrap(), image.size(0));
    let (width, height) = (size.width.0 as u32, size.height.0 as u32);
    let (mut count, mut opaque, mut blended) = (0, 0, 0);
    for y in 0..height {
        for x in 0..width {
            let (sx, sy) = (left + x - pad, top + y - pad);
            let label = (x as f32 - width as f32 / 2.).abs() < 50. * scale
                && (y as f32 - height as f32 / 2.).abs() < 18. * scale;
            if label || sx >= with.width() || sy >= with.height() {
                continue;
            }
            let pixel = &bytes[((y * width + x) * 4) as usize..][..4];
            let alpha = pixel[3] as f32 / 255.;
            for c in 0..3 {
                let below = without.get_pixel(sx, sy)[c] as f32;
                let expected = (pixel[2 - c] as f32 * alpha + below * (1. - alpha)).round() as u8;
                let off = expected.abs_diff(with.get_pixel(sx, sy)[c]);
                if pixel[3] == 255 {
                    count += (off > 0) as usize;
                    opaque = off.max(opaque)
                } else {
                    blended = off.max(blended)
                }
            }
        }
    }
    (count, opaque, blended)
}

#[test]
fn the_window_shows_the_computed_pixels() {
    println!("scale | changed channels, max inside, max outside | image one pixel wider");
    for scale in [1., 1.25, 1.5, 2., 3.] {
        let mut stage = Stage::new(squares(), scale);
        let exact = differences(&mut stage, scale);
        stage
            .shot()
            .save(format!(
                "{}/out/squares-{scale}.png",
                env!("CARGO_MANIFEST_DIR")
            ))
            .ok();
        stage.set(|page| page.extra = 1);
        let control = differences(&mut stage, scale);
        println!("{scale} | {exact:?} | {control:?}");
        assert_eq!((exact.0, exact.1), (0, 0));
        assert!(control.0 > 1000, "resampling has to show");
        assert!(exact.2 <= 1);
    }
}

#[test]
fn the_label_turns_in_the_frame_of_the_glass() {
    for (grey, ink) in [(1., Ink::Dark), (0., Ink::Light)] {
        let mut stage = Stage::new(Source::Color([grey; 3]), 2.);
        let shot = stage.shot();
        // The middle of the label's stem has the ink; the glass has the lifted grey.
        let extreme = (300..460)
            .flat_map(|x| (200..285).map(move |y| (x, y)))
            .map(|(x, y)| shot.get_pixel(x, y)[1]);
        let found = if ink == Ink::Dark {
            extreme.min()
        } else {
            extreme.max()
        };
        println!(
            "grey {grey}: ink {found:?}, layouts {}",
            stage.kept(|kept| kept.second_layouts)
        );
        assert_eq!(found, Some(if ink == Ink::Dark { 0 } else { 255 }));
        stage.set(|page| page.source = Arc::new(Source::Color([1. - grey; 3])));
        stage.set(|page| page.press = 0.5);
        stage.shot();
        println!(
            "  after a turn: {:?}",
            stage.kept(|kept| (kept.ink, kept.second_layouts))
        );
        assert_ne!(stage.kept(|kept| kept.ink), Some(ink));
    }
}

#[test]
fn costs() {
    let source = squares();
    println!("size, scale | compute only, median of 9");
    for (size, scale) in [
        ((240., 56.), 2.),
        ((240., 56.), 3.),
        ((240., 120.), 2.),
        ((360., 240.), 2.),
    ] {
        let device = [(size.0 * scale) as u32, (size.1 * scale) as u32];
        let mut times: Vec<_> = (0..9)
            .map(|i| {
                let start = Instant::now();
                std::hint::black_box(compute(
                    &STAND_IN,
                    &source,
                    device,
                    28.,
                    scale,
                    [20., 20.],
                    i as f32 / 9.,
                ));
                start.elapsed().as_secs_f64() * 1e3
            })
            .collect();
        times.sort_by(f64::total_cmp);
        println!("{size:?} @{scale} | {:.2} ms", times[4]);
    }
    for (name, change) in [("still", 0), ("press step", 1), ("moving", 2)] {
        let mut stage = Stage::new(squares(), 2.);
        stage.shot();
        let before = stage.kept(|kept| kept.images);
        let start = Instant::now();
        for i in 0..60 {
            stage.set(|page| match change {
                1 => page.press = i as f32 / 60.,
                2 => page.at.0 = i as f32,
                _ => {}
            });
            stage
                .cx
                .update_window(stage.window.into(), |_, window, cx| {
                    window.draw(cx).clear(cx)
                })
                .unwrap();
        }
        println!(
            "{name}: {:.2} ms per draw without the GPU, {} images in 60 draws",
            start.elapsed().as_secs_f64() * 1e3 / 60.,
            stage.kept(|kept| kept.images) - before
        );
    }
}
