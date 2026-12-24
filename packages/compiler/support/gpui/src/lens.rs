//! Liquid Glass at rest, for one part. `internal/models/liquid-glass/optics.mjs` defines the
//! formulas, and its README the known errors. Lengths are logical pixels.
use crate::{glass::*, optics::*};
use image::{Rgba, RgbaImage};

/// Values on a grid, with straight lines between them.
struct Field<const N: usize> {
    first: [f32; 2],
    step: f32,
    size: [usize; 2],
    cells: Vec<[f32; N]>,
}
impl<const N: usize> Field<N> {
    /// Covers a box of `size` at the origin and `margin` around it.
    fn new(size: [f32; 2], margin: f32, step: f32, value: impl Fn(f32, f32) -> [f32; N]) -> Self {
        let [width, height] =
            size.map(|length| ((length + 2. * margin) / step).ceil() as usize + 1);
        let place = |index: usize| index as f32 * step - margin;
        let cells = (0..width * height)
            .map(|index| value(place(index % width), place(index / width)))
            .collect();
        Self {
            first: [-margin; 2],
            step,
            size: [width, height],
            cells,
        }
    }
    fn blur(mut self, sigma: f32) -> Self {
        let sigma = sigma / self.step;
        let reach = (3. * sigma).ceil() as usize;
        let mut kernel: Vec<f32> = (0..=2 * reach)
            .map(|index| (-0.5 * ((index as f32 - reach as f32) / sigma).powi(2)).exp())
            .collect();
        let sum: f32 = kernel.iter().sum();
        kernel.iter_mut().for_each(|weight| *weight /= sum);
        // Each pass blurs the rows and turns them into columns.
        for _ in 0..2 {
            let [width, height] = self.size;
            let mut turned = vec![[0.; N]; width * height];
            let mut padded = Vec::with_capacity(width + 2 * reach);
            for (y, row) in self.cells.chunks_exact(width).enumerate() {
                padded.clear();
                padded.resize(reach, row[0]);
                padded.extend_from_slice(row);
                padded.resize(width + 2 * reach, row[width - 1]);
                for (x, window) in padded.windows(kernel.len()).enumerate() {
                    let mut value = [0.; N];
                    for (cell, weight) in window.iter().zip(&kernel) {
                        (0..N).for_each(|n| value[n] += cell[n] * weight);
                    }
                    turned[x * height + y] = value;
                }
            }
            self.cells = turned;
            self.size = [height, width];
        }
        self
    }
    fn at(&self, x: f32, y: f32) -> [f32; N] {
        let axis = |v: f32, n: usize| {
            let last = self.size[n] - 1;
            let v = ((v - self.first[n]) / self.step).clamp(0., last as f32);
            let low = (v as usize).min(last.saturating_sub(1));
            (low, (low + 1).min(last), v - low as f32)
        };
        let (left, right, fx) = axis(x, 0);
        let (top, bottom, fy) = axis(y, 1);
        let cell = |x: usize, y: usize| self.cells[y * self.size[0] + x];
        let (a, b, c, d) = (
            cell(left, top),
            cell(right, top),
            cell(left, bottom),
            cell(right, bottom),
        );
        std::array::from_fn(|n| mix(mix(a[n], b[n], fx), mix(c[n], d[n], fx), fy))
    }
}

fn mix(from: f32, to: f32, share: f32) -> f32 {
    from + (to - from) * share
}
fn between(value: f32, from: f32, to: f32) -> f32 {
    ((value - from) / (to - from)).clamp(0., 1.)
}
fn luma([r, g, b]: Rgb) -> f32 {
    0.2126 * r + 0.7152 * g + 0.0722 * b
}
fn table(values: &[f32; 17], position: f32) -> f32 {
    let place = position.clamp(0., 1.) * 16.;
    let index = (place as usize).min(15);
    mix(values[index], values[index + 1], place - index as f32)
}

/// A box with circular corners.
struct Shape {
    size: [f32; 2],
    radius: f32,
}
impl Shape {
    /// The depth below the edge and the unit direction inward.
    fn edge(&self, x: f32, y: f32) -> (f32, [f32; 2]) {
        let axis = |v: f32, length: f32| {
            let v = v - length / 2.;
            (v.abs() - (length / 2. - self.radius), -v.signum())
        };
        let (x, right) = axis(x, self.size[0]);
        let (y, down) = axis(y, self.size[1]);
        if x > 0. && y > 0. {
            let length = x.hypot(y);
            let inward = [right * x / length, down * y / length];
            (self.radius - length, inward)
        } else if x > y {
            (self.radius - x, [right, 0.])
        } else {
            (self.radius - y, [0., down])
        }
    }
}

/// The colour inside the shape before the rim, from the blurred source and the wide average.
enum Colour {
    Clear,
    Small {
        tone: f32,
        luma: f32,
        chroma: f32,
        average: f32,
    },
    Large {
        lift: f32,
        luma: f32,
        bend: f32,
        chroma: f32,
        wide_luma: f32,
        wide_chroma: f32,
    },
}
impl Colour {
    /// Glass whose content does not turn keeps the appearance of the scheme.
    fn small(scheme: Scheme, average: f32) -> Self {
        let (tone, luma, chroma, slope) = match scheme {
            Scheme::Light => (
                &GLASS_SMALL_TONE_LIGHT,
                GLASS_SMALL_LUMA_LIGHT,
                GLASS_SMALL_CHROMA_LIGHT,
                GLASS_SMALL_CHROMA_SLOPE_LIGHT,
            ),
            Scheme::Dark => (
                &GLASS_SMALL_TONE_DARK,
                GLASS_SMALL_LUMA_DARK,
                GLASS_SMALL_CHROMA_DARK,
                GLASS_SMALL_CHROMA_SLOPE_DARK,
            ),
        };
        Self::Small {
            tone: table(tone, average),
            luma,
            chroma: chroma + slope * average,
            average,
        }
    }
    fn large(scheme: Scheme, side: f32) -> Self {
        let share = between(side, GLASS_LARGE_SIDE_A, GLASS_LARGE_SIDE_B);
        let sized = |a, b| mix(a, b, share);
        match scheme {
            Scheme::Light => Self::Large {
                lift: sized(GLASS_LARGE_LIFT_LIGHT_A, GLASS_LARGE_LIFT_LIGHT_B),
                luma: sized(GLASS_LARGE_LUMA_LIGHT_A, GLASS_LARGE_LUMA_LIGHT_B),
                bend: sized(GLASS_LARGE_BEND_LIGHT_A, GLASS_LARGE_BEND_LIGHT_B),
                chroma: GLASS_LARGE_CHROMA_LIGHT,
                wide_luma: sized(GLASS_LARGE_WIDE_LUMA_LIGHT_A, GLASS_LARGE_WIDE_LUMA_LIGHT_B),
                wide_chroma: GLASS_LARGE_WIDE_CHROMA_LIGHT,
            },
            Scheme::Dark => Self::Large {
                lift: sized(GLASS_LARGE_LIFT_DARK_A, GLASS_LARGE_LIFT_DARK_B),
                luma: sized(GLASS_LARGE_LUMA_DARK_A, GLASS_LARGE_LUMA_DARK_B),
                bend: sized(GLASS_LARGE_BEND_DARK_A, GLASS_LARGE_BEND_DARK_B),
                chroma: GLASS_LARGE_CHROMA_DARK,
                wide_luma: sized(GLASS_LARGE_WIDE_LUMA_DARK_A, GLASS_LARGE_WIDE_LUMA_DARK_B),
                wide_chroma: GLASS_LARGE_WIDE_CHROMA_DARK,
            },
        }
    }
    fn of(&self, local: Rgb, wide: impl FnOnce() -> Rgb) -> Rgb {
        let near = luma(local);
        match *self {
            Self::Clear => local.map(|v| GLASS_CLEAR_LIFT + GLASS_CLEAR_GAIN * v),
            Self::Small {
                tone,
                luma,
                chroma,
                average,
            } => local.map(|v| tone + luma * (near - average) + chroma * (v - near)),
            Self::Large {
                lift,
                luma: gain,
                bend,
                chroma,
                wide_luma,
                wide_chroma,
            } => {
                let wide = wide();
                let far = luma(wide);
                let tone = lift + gain * near + bend * near * near + wide_luma * far;
                std::array::from_fn(|n| {
                    tone + chroma * (local[n] - near) + wide_chroma * (wide[n] - far)
                })
            }
        }
        .map(|v| v.clamp(0., 1.))
    }
}

/// What regular glass casts around itself.
struct Shadow {
    cover: Field<1>,
    wide: Field<3>,
    /// The share of the backdrop that a full shadow takes away.
    most: f32,
    /// The colour of the shadow for each part of the wide average.
    gain: f32,
}

/// Draws the glass of the provisional constants.
pub fn lens(input: &Input) -> Picture {
    let size = [input.size.width, input.size.height];
    let shape = Shape {
        size,
        radius: input.radius,
    };
    let side = size[0].min(size[1]);
    let regular = input.variant == Variant::Regular;
    let (zone, reach, blur) = if regular {
        let share = between(side, GLASS_BLUR_SIDE_SMALL, GLASS_BLUR_SIDE_LARGE);
        (
            GLASS_LENS_ZONE_REGULAR,
            GLASS_LENS_REACH_REGULAR,
            mix(GLASS_BLUR_REGULAR_SMALL, GLASS_BLUR_REGULAR_LARGE, share),
        )
    } else {
        (
            GLASS_LENS_ZONE_CLEAR,
            GLASS_LENS_REACH_CLEAR,
            GLASS_BLUR_CLEAR,
        )
    };
    let zone = GLASS_LENS_ZONE_MAX.min(zone * side);
    let reach = GLASS_LENS_REACH_MAX.min(reach * side);

    // A third of the blur is fine enough: straight lines are then at most 1 level of 255 off.
    let step = (blur / 3.).max(1. / input.scale);
    let sharp = Field::new(size, 3. * blur, step, |x, y| input.behind(x, y, step));
    let colour = if !regular {
        Colour::Clear
    } else if side >= GLASS_TURN_SIDE {
        Colour::large(input.scheme, side)
    } else {
        let step = side / 32.;
        let margin = GLASS_SMALL_MARGIN * side;
        let cells = Field::new(size, margin, step, |x, y| {
            let inside = f32::from(shape.edge(x, y).0 >= -margin);
            [luma(input.behind(x, y, step)) * inside, inside]
        });
        let [sum, count] =
            (cells.cells.iter()).fold([0.; 2], |sum, cell| [sum[0] + cell[0], sum[1] + cell[1]]);
        Colour::small(input.scheme, sum / count.max(1.))
    };
    let local = sharp.blur(blur);

    let around = if regular {
        3. * GLASS_SHADOW_BLUR + GLASS_SHADOW_DOWN
    } else {
        0.
    };
    let shadow = regular.then(|| {
        let step = GLASS_SHADOW_BLUR / 6.;
        let cover = Field::new(size, around, step, |x, y| {
            let depth = shape.edge(x, y - GLASS_SHADOW_DOWN).0;
            [(depth / step + 0.5).clamp(0., 1.)]
        });
        let sigma = GLASS_WIDE_BLUR * side;
        let step = sigma / 4.;
        let wide = Field::new(size, around + 3. * sigma, step, |x, y| {
            input.behind(x, y, step)
        });
        let (most, added) = match input.scheme {
            _ if side < GLASS_TURN_SIDE => (GLASS_SHADOW_COVER_SMALL, GLASS_SHADOW_WIDE_SMALL),
            Scheme::Light => (GLASS_SHADOW_COVER_LIGHT, GLASS_SHADOW_WIDE_LIGHT),
            Scheme::Dark => (GLASS_SHADOW_COVER_DARK, GLASS_SHADOW_WIDE_DARK),
        };
        Shadow {
            cover: cover.blur(GLASS_SHADOW_BLUR),
            wide: wide.blur(sigma),
            most,
            gain: added / most,
        }
    });

    let rim = mix(
        GLASS_RIM_SMALL,
        GLASS_RIM_LARGE,
        between(side, GLASS_RIM_SIDE_SMALL, GLASS_RIM_SIDE_LARGE),
    );
    let inside = |x: f32, y: f32, depth: f32, inward: [f32; 2]| {
        let near = (1. - depth / zone).clamp(0., 1.);
        let shift = reach * (1. - (1. - near * near).sqrt());
        let wide = || {
            shadow
                .as_ref()
                .map_or([0.; 3], |shadow| shadow.wide.at(x, y))
        };
        let way = if regular && side >= GLASS_TURN_SIDE {
            let pull = |v: f32, length: f32| GLASS_LENS_PULL * (2. * v / length - 1.);
            let [right, down] = [inward[0] - pull(x, size[0]), inward[1] - pull(y, size[1])];
            let length = right.hypot(down);
            [right / length, down / length]
        } else {
            inward
        };
        let glass = colour.of(local.at(x + shift * way[0], y + shift * way[1]), wide);
        if depth >= GLASS_RIM_WIDTH {
            return glass;
        }
        let facing = (inward[0] + inward[1]).abs() * std::f32::consts::FRAC_1_SQRT_2;
        let strength =
            rim * (GLASS_RIM_ACROSS + GLASS_RIM_ALONG * facing) * (1. - GLASS_RIM_SLOPE * depth);
        let peak = glass.into_iter().fold(0., f32::max);
        let tone = luma(glass);
        glass.map(|v| {
            let more = if regular && input.scheme == Scheme::Dark {
                GLASS_RIM_DARK_LIFT
                    + GLASS_RIM_DARK_GAIN * v
                    + GLASS_RIM_DARK_PEAK * peak
                    + GLASS_RIM_DARK_LUMA * tone
            } else {
                let rest = 1. - GLASS_RIM_LIGHT_PEAK - GLASS_RIM_LIGHT_LUMA;
                1. - GLASS_RIM_LIGHT_PEAK * peak - GLASS_RIM_LIGHT_LUMA * tone - rest * v
            };
            (v + strength * more).clamp(0., 1.)
        })
    };
    let outset = (around * input.scale).ceil() as u32;
    let pixel = |x: u32, y: u32| {
        let [x, y] = [x, y].map(|v| (v as f32 + 0.5 - outset as f32) / input.scale);
        let (depth, inward) = shape.edge(x, y);
        let share = (depth * input.scale + 0.5).clamp(0., 1.);
        let mut alpha = share;
        let mut colour = [0.; 3];
        if share > 0. {
            colour = inside(x, y, depth.max(0.), inward).map(|v| v * share);
        }
        if let Some(shadow) = shadow.as_ref().filter(|_| share < 1.) {
            let cast = shadow.most * shadow.cover.at(x, y)[0] * (1. - share);
            if cast > 0.5 / 255. {
                let wide = shadow.wide.at(x, y);
                alpha += cast;
                (0..3).for_each(|n| colour[n] += cast * shadow.gain * wide[n]);
            }
        }
        if alpha == 0. {
            return Rgba([0; 4]);
        }
        let [r, g, b] = colour.map(|v| (v / alpha * 255.).round() as u8);
        Rgba([r, g, b, (alpha * 255.).round() as u8])
    };
    let [width, height] = size.map(|length| (length * input.scale).round() as u32 + 2 * outset);
    Picture {
        rgba: RgbaImage::from_fn(width, height, pixel),
        outset,
    }
}
