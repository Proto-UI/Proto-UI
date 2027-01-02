//! Run with `cargo run --release --example glass_refresh` in the support crate.
//! Measures warmed CPU optics while moving over a stated image, excluding GPUI upload and paint.
use gpui::{point, size};
use image::{Rgba, RgbaImage};
use proto_ui_gpui_support::{
    glass::{Input, Quality, Scheme, Source, Variant},
    lens::lens,
};
use std::hint::black_box;
use web_time::Instant;

fn main() {
    let backdrop = RgbaImage::from_fn(1000, 740, |x, y| {
        Rgba([
            (x * 3 + y * 7) as u8,
            (x * 15 + y * 8) as u8,
            (x * 2 + y * 23) as u8,
            255,
        ])
    });
    let source = Source::image(backdrop).unwrap();
    for (variant, height, scheme, tint) in [
        (Variant::Regular, 48., Scheme::Light, None),
        (Variant::Regular, 48., Scheme::Dark, Some([0.3, 0.7, 0.2])),
        (Variant::Regular, 86., Scheme::Light, None),
        (Variant::Clear, 86., Scheme::Dark, None),
        (Variant::Frosted, 86., Scheme::Light, None),
    ] {
        for quality in [Quality::Full, Quality::Balanced, Quality::Economy] {
            let mut input = Input {
                size: size(360., height),
                origin: point(11., 10.),
                scene: size(500., 370.),
                scale: 2. * quality.density(),
                radius: 21.,
                scheme,
                variant,
                tint,
                source: source.clone(),
            };
            let mut times = Vec::with_capacity(32);
            for frame in 0..40 {
                input.origin.x = 11. + frame as f32 * 1.55;
                let start = Instant::now();
                let _picture = black_box(lens(black_box(&input)));
                if frame >= 8 {
                    times.push(start.elapsed());
                }
            }
            times.sort_unstable();
            println!(
                "{variant:?} {scheme:?} tinted={} 360x{height}@2 {quality:?} p50={:?} p95={:?}",
                tint.is_some(),
                times[15],
                times[30]
            );
        }
    }
}
