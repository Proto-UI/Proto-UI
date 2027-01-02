//! Liquid Glass at rest, for one part. `internal/models/liquid-glass/optics.mjs` defines the
//! formulas, and its README the known errors. Lengths are logical pixels.
use crate::{
    glass::*,
    optics::*,
    source::{rows, Cell},
};
use image::RgbaImage;
use std::{
    cell::{OnceCell, RefCell},
    rc::Rc,
};

/// The shadow of a shape on a coarse grid, from 0 to 1.
struct Cover {
    step: f32,
    margin: f32,
    width: usize,
    cells: Vec<f32>,
}
impl Cover {
    /// `blur` is a sigma, `down` how far the shadow lies below the shape and `grow` how much larger it is.
    fn new(shape: &Shape, margin: f32, [blur, down, grow]: [f32; 3]) -> Self {
        let step = blur / 6.;
        let [width, height] =
            (shape.size).map(|length| ((length + 2. * margin) / step).ceil() as usize + 2);
        let kernel: [f32; 43] =
            std::array::from_fn(|n| (-0.5 * ((n as f32 - 21.) / 6.).powi(2)).exp());
        let sum: f32 = kernel.iter().sum();
        let mut cells = vec![0.; width * height];
        for (index, cell) in cells.iter_mut().enumerate() {
            let [x, y] = [index % width, index / width].map(|n| n as f32 * step - margin);
            // A box that is larger on every side, with corners rounder by as much, is only deeper.
            let depth = shape.edge(x, y - down).0 + grow;
            *cell = (depth / step + 0.5).clamp(0., 1.);
        }
        for (stride, count) in [(1, width), (width, height)] {
            let sharp = cells.clone();
            for (index, cell) in cells.iter_mut().enumerate() {
                let at = index / stride % count;
                let first = index - at * stride;
                // There is no shape beyond the grid.
                let near = at.saturating_sub(21)..(at + 22).min(count);
                *cell = near
                    .map(|to| sharp[first + to * stride] * kernel[to + 21 - at])
                    .sum::<f32>()
                    / sum;
            }
        }
        Self {
            step,
            margin,
            width,
            cells,
        }
    }
    fn at(&self, x: f32, y: f32) -> f32 {
        let [x, y] = [x, y].map(|v| (v + self.margin) / self.step);
        let index = y as usize * self.width + x as usize;
        let line = |index| mix(self.cells[index], self.cells[index + 1], x.fract());
        mix(line(index), line(index + self.width), y.fract())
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
    Tinted(Rgb),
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
                GLASS_SMALL_LUMA_DARK_BLACK * (1.0 - average),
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
                chroma: sized(GLASS_LARGE_CHROMA_LIGHT_A, GLASS_LARGE_CHROMA_LIGHT_B),
                wide_luma: sized(GLASS_LARGE_WIDE_LUMA_LIGHT_A, GLASS_LARGE_WIDE_LUMA_LIGHT_B),
                wide_chroma: sized(
                    GLASS_LARGE_WIDE_CHROMA_LIGHT_A,
                    GLASS_LARGE_WIDE_CHROMA_LIGHT_B,
                ),
            },
            Scheme::Dark => Self::Large {
                lift: sized(GLASS_LARGE_LIFT_DARK_A, GLASS_LARGE_LIFT_DARK_B),
                luma: sized(GLASS_LARGE_LUMA_DARK_A, GLASS_LARGE_LUMA_DARK_B),
                bend: sized(GLASS_LARGE_BEND_DARK_A, GLASS_LARGE_BEND_DARK_B),
                chroma: sized(GLASS_LARGE_CHROMA_DARK_A, GLASS_LARGE_CHROMA_DARK_B),
                wide_luma: sized(GLASS_LARGE_WIDE_LUMA_DARK_A, GLASS_LARGE_WIDE_LUMA_DARK_B),
                wide_chroma: sized(
                    GLASS_LARGE_WIDE_CHROMA_DARK_A,
                    GLASS_LARGE_WIDE_CHROMA_DARK_B,
                ),
            },
        }
    }
    fn of(&self, local: Rgb, wide: Rgb) -> Rgb {
        let near = luma(local);
        match *self {
            Self::Clear => local.map(|v| GLASS_CLEAR_LIFT + GLASS_CLEAR_GAIN * v),
            Self::Tinted(fill) => fill,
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

/// What a pixel of the shape needs besides the source. The place of the part does not matter.
#[derive(Clone, Copy, Default)]
struct Pixel {
    /// From the pixel to the place in the blurred source, in logical pixels.
    shift: [f32; 2],
    /// From the pixel to the place outside whose colour the rim of regular glass reflects.
    outside: [f32; 2],
    rim: f32,
    /// How much of the pixel the shape covers.
    share: f32,
}
#[derive(Clone, Copy, PartialEq)]
struct Kind {
    size: [f32; 2],
    radius: f32,
    scale: f32,
    variant: Variant,
}
/// Everything about glass of one kind that no source changes.
struct Plan {
    kind: Kind,
    side: f32,
    blur: f32,
    /// How far outside the rim reads the blurred source.
    outside: f32,
    /// Device pixels.
    outset: usize,
    size: [usize; 2],
    pixels: Vec<Pixel>,
    /// The footprint is fixed. Only the colours under it change as a part moves.
    samples: OnceCell<Vec<[f32; 2]>>,
    /// The share of the full shadow in every pixel of the picture, or nothing without one.
    cast: Vec<f32>,
    /// The share of the line of frosted glass outside the edge, in the same pixels.
    line: Vec<f32>,
}
impl Plan {
    fn new(kind: Kind) -> Self {
        let Kind {
            size,
            radius,
            scale,
            ..
        } = kind;
        let shape = Shape { size, radius };
        let side = size[0].min(size[1]);
        let regular = kind.variant == Variant::Regular;
        let frosted = kind.variant == Variant::Frosted;
        let (zone, reach, blur) = if frosted {
            (0., 0., GLASS_BLUR_FROSTED)
        } else if regular {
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
        let outside = if !regular {
            0.
        } else if side < GLASS_TURN_SIDE {
            GLASS_RIM_OUTSIDE_SMALL * side
        } else {
            GLASS_RIM_OUTSIDE_LARGE
        };
        let (down, right) = GLASS_RIM_ANGLE.to_radians().sin_cos();
        let box_size = size.map(|length| ((length * scale).round() as usize).max(1));
        let place = |pixel: usize| (pixel as f32 + 0.5) / scale;
        let pixels = rows(box_size[0], box_size[1], Pixel::default(), |row, pixels| {
            let y = place(row);
            for (column, pixel) in pixels.iter_mut().enumerate() {
                let x = place(column);
                let (depth, inward) = shape.edge(x, y);
                pixel.share = (depth * scale + 0.5).clamp(0., 1.);
                let depth = depth.max(0.);
                if depth < zone {
                    let near = 1. - depth / zone;
                    let shift = reach * (1. - (1. - near * near).sqrt());
                    let way = if regular && side >= GLASS_TURN_SIDE {
                        let pull = |v, length| GLASS_LENS_PULL * (2. * v / length - 1.);
                        let way = [inward[0] - pull(x, size[0]), inward[1] - pull(y, size[1])];
                        way.map(|v| v / way[0].hypot(way[1]))
                    } else {
                        inward
                    };
                    pixel.shift = way.map(|v| v * shift);
                }
                if depth < GLASS_RIM_WIDTH {
                    let facing = (inward[0] * right + inward[1] * down).abs();
                    pixel.rim = if frosted {
                        1.
                    } else {
                        (GLASS_RIM_ACROSS + GLASS_RIM_ALONG * facing)
                            * (1. - GLASS_RIM_SLOPE * depth)
                    };
                    pixel.outside = inward.map(|v| -v * outside);
                }
            }
        });

        let (mut outset, mut cast, mut line) = (0, Vec::new(), Vec::new());
        if regular || frosted {
            let sizes = if frosted {
                [GLASS_FROSTED_SHADOW_BLUR, GLASS_FROSTED_SHADOW_DOWN, 0.]
            } else {
                [GLASS_SHADOW_BLUR, GLASS_SHADOW_DOWN, GLASS_SHADOW_GROW]
            };
            let around = 3. * sizes[0] + sizes[1] + sizes[2];
            outset = (around * scale).ceil() as usize;
            let cover = Cover::new(&shape, outset as f32 / scale, sizes);
            let [width, height] = box_size.map(|length| length + 2 * outset);
            let place = |pixel: usize| (pixel as f32 + 0.5 - outset as f32) / scale;
            if frosted {
                line = rows(width, height, 0., |row, line| {
                    for (column, line) in line.iter_mut().enumerate() {
                        let depth = shape.edge(place(column), place(row)).0;
                        *line = ((depth + GLASS_RIM_WIDTH) * scale + 0.5).clamp(0., 1.);
                    }
                });
            }
            cast = rows(width, height, 0., |row, cast| {
                let y = place(row);
                for (column, cast) in cast.iter_mut().enumerate() {
                    let x = place(column);
                    let share = (shape.edge(x, y).0 * scale + 0.5).clamp(0., 1.);
                    if share < 1. {
                        *cast = cover.at(x, y) * (1. - share);
                    }
                }
            });
        }
        Self {
            kind,
            side,
            blur,
            outside,
            outset,
            size: box_size,
            pixels,
            samples: OnceCell::new(),
            cast,
            line,
        }
    }
    /// The plan of an earlier part of the same kind, if one of the last eight.
    fn of(kind: Kind) -> Rc<Self> {
        thread_local! {
            static KEPT: RefCell<Vec<Rc<Plan>>> = const { RefCell::new(Vec::new()) };
        }
        KEPT.with_borrow_mut(|kept| {
            let plan = match kept.iter().position(|plan| plan.kind == kind) {
                Some(index) => kept.remove(index),
                None => Rc::new(Self::new(kind)),
            };
            kept.truncate(7);
            kept.insert(0, plan.clone());
            plan
        })
    }
}

/// The mean luma of the source under the shape and a margin around it.
fn average(input: &Input, plan: &Plan) -> f32 {
    let side = plan.side;
    let step = (side / 32.).max(0.5 / input.scale);
    let samples = plan.samples.get_or_init(|| {
        let shape = Shape {
            size: [input.size.width, input.size.height],
            radius: input.radius,
        };
        let margin = GLASS_SMALL_MARGIN * side;
        let places = |length: f32| {
            let length = length + 2. * margin;
            let count = (length / step).ceil();
            (0..count as usize).map(move |index| (index as f32 + 0.5) * length / count - margin)
        };
        let mut samples = Vec::new();
        for y in places(input.size.height) {
            for x in places(input.size.width) {
                if shape.edge(x, y).0 >= -margin {
                    samples.push([x, y]);
                }
            }
        }
        samples
    });
    let mut sum = 0.;
    for &[x, y] in samples {
        sum += luma(input.behind(x, y, step));
    }
    sum / samples.len().max(1) as f32
}

/// How much black small glass casts at most.
fn small_shadow(dark: bool, average: f32) -> f32 {
    if dark {
        GLASS_SHADOW_SMALL_DARK
    } else if average > GLASS_SHADOW_SMALL_LIGHT_TO {
        GLASS_SHADOW_SMALL_LIGHT_WHITE
    } else {
        mix(
            GLASS_SHADOW_SMALL_LIGHT,
            GLASS_SHADOW_SMALL_LIGHT_HIGH,
            between(
                average,
                GLASS_SHADOW_SMALL_LIGHT_FROM,
                GLASS_SHADOW_SMALL_LIGHT_TO,
            ),
        )
    }
}

/// Opaque fill of tinted regular glass at rest: `tintFill` in `optics.mjs`. The dark look is the
/// tint itself; the light look shades it by its saturation and the mean luma of the backdrop.
fn tint_fill(scheme: Scheme, side: f32, average: f32, tint: Rgb) -> Rgb {
    if scheme == Scheme::Dark {
        return tint;
    }
    let most = tint[0].max(tint[1]).max(tint[2]);
    let least = tint[0].min(tint[1]).min(tint[2]);
    let saturation = if most != 0. { 1. - least / most } else { 0. };
    let shade = GLASS_TINT_SHADE_LIGHT * (GLASS_TINT_SHADE_CHROMA * saturation).clamp(0., 1.);
    let fade = if side < GLASS_TURN_SIDE {
        between(
            average,
            GLASS_TINT_SHADE_SMALL_FROM,
            GLASS_TINT_SHADE_SMALL_TO,
        )
    } else {
        1.
    };
    tint.map(|channel| channel * (1. - shade * fade * (1. - average)))
}

/// Light over an opaque fill: the tint-dark rule in the dark look, the clear rule in the light one.
fn tint_rim_light(dark: bool, fill: Rgb) -> Rgb {
    let (lift, luma_gain, gain) = if dark {
        (
            GLASS_RIM_TINT_DARK_LIFT,
            GLASS_RIM_TINT_DARK_LUMA,
            GLASS_RIM_TINT_DARK_GAIN,
        )
    } else {
        (
            GLASS_RIM_CLEAR_LIFT,
            GLASS_RIM_CLEAR_LUMA,
            GLASS_RIM_CLEAR_GAIN,
        )
    };
    let tone = lift + luma_gain * luma(fill);
    std::array::from_fn(|n| (tone + gain * fill[n]).min(1.))
}

/// Draws the glass of the provisional constants.
pub fn lens(input: &Input) -> Picture {
    let regular = input.variant == Variant::Regular;
    let frosted = input.variant == Variant::Frosted;
    let dark = input.variant != Variant::Clear && input.scheme == Scheme::Dark;
    let plan = Plan::of(Kind {
        size: [input.size.width, input.size.height],
        radius: input.radius,
        scale: input.scale,
        variant: input.variant,
    });
    let plan = &*plan;
    // The most that the shadow takes away, and what it adds of the wide average.
    let mean = || average(input, plan);
    let (colour, most, added) = if let Some(tint) = input.tint {
        let average = if dark { 0. } else { mean() };
        let (most, wide_share) = if plan.side >= GLASS_TURN_SIDE {
            if dark {
                (GLASS_SHADOW_COVER_DARK, GLASS_SHADOW_WIDE_DARK)
            } else {
                (GLASS_SHADOW_COVER_LIGHT, GLASS_SHADOW_WIDE_LIGHT)
            }
        } else {
            (small_shadow(dark, average), 0.)
        };
        (
            Colour::Tinted(tint_fill(input.scheme, plan.side, average, tint)),
            most,
            wide_share / most,
        )
    } else if frosted {
        let most = if dark {
            GLASS_FROSTED_SHADOW_DARK
        } else {
            GLASS_FROSTED_SHADOW_LIGHT
        };
        (Colour::large(input.scheme, plan.side), most, 0.)
    } else if !regular {
        (Colour::Clear, 0., 0.)
    } else if plan.side >= GLASS_TURN_SIDE {
        let (most, added) = if dark {
            (GLASS_SHADOW_COVER_DARK, GLASS_SHADOW_WIDE_DARK)
        } else {
            (GLASS_SHADOW_COVER_LIGHT, GLASS_SHADOW_WIDE_LIGHT)
        };
        (Colour::large(input.scheme, plan.side), most, added / most)
    } else {
        let average = mean();
        let colour = Colour::small(input.scheme, average);
        (colour, small_shadow(dark, average), 0.)
    };

    let step = 1. / input.scale;
    let origin = [input.origin.x, input.origin.y];
    let window = |sigma: f32, around: f32, finest: f32| {
        let area = [
            origin[0] - around,
            origin[1] - around,
            origin[0] + input.size.width + around,
            origin[1] + input.size.height + around,
        ];
        let scene = [input.scene.width, input.scene.height];
        input.source.blurred(sigma, scene, area, finest)
    };
    // An opaque tint uses only its fill and rim. Small regular glass casts a black shadow
    // and uses its scalar mean, so there is no wide texture to sample for that variant.
    let local = input
        .tint
        .is_none()
        .then(|| window(plan.blur, plan.outside, f32::INFINITY));
    let outset = plan.outset as f32 * step;
    // A part narrower than 8 pt casts too little shadow for a finer average to show.
    let wide = (matches!(colour, Colour::Large { .. }) || added != 0.)
        .then(|| window(GLASS_WIDE_BLUR * plan.side, outset, 1.));

    // Glass keeps the appearance of its scheme, so the rim does too.
    let tint_light = input.tint.map(|fill| tint_rim_light(dark, fill));
    let rim = |glass: Rgb, local: Rgb, outside: Rgb, strength: f32| {
        let (near, far) = (luma(glass), luma(outside));
        if frosted {
            let [lift, gain, chroma] = if dark {
                [
                    GLASS_FROSTED_RIM_DARK_LIFT,
                    GLASS_FROSTED_RIM_DARK_LUMA,
                    GLASS_FROSTED_RIM_DARK_CHROMA,
                ]
            } else {
                [
                    GLASS_FROSTED_RIM_LIGHT_LIFT,
                    GLASS_FROSTED_RIM_LIGHT_LUMA,
                    GLASS_FROSTED_RIM_LIGHT_CHROMA,
                ]
            };
            let tone = lift + gain * near;
            return glass.map(|v| (tone + chroma * (v - near)).clamp(0., 1.));
        }
        std::array::from_fn(|n| {
            let light = if let Some(light) = &tint_light {
                light[n]
            } else if !regular {
                GLASS_RIM_CLEAR_LIFT
                    + GLASS_RIM_CLEAR_LUMA * luma(local)
                    + GLASS_RIM_CLEAR_GAIN * local[n]
            } else if dark {
                GLASS_RIM_DARK_LIFT
                    + GLASS_RIM_DARK_LUMA * near
                    + GLASS_RIM_DARK_CHROMA * (glass[n] - near)
                    + GLASS_RIM_DARK_OUTSIDE * (outside[n] - far)
            } else {
                GLASS_RIM_LIGHT_LIFT
                    + GLASS_RIM_LIGHT_CHROMA * (glass[n] - near)
                    + GLASS_RIM_LIGHT_OUTSIDE * (outside[n] - far)
            };
            mix(glass[n], light.min(1.), strength).clamp(0., 1.)
        })
    };
    // The cast to a byte keeps the value between 0 and 255.
    let byte = |v: f32| (v * 255. + 0.5) as u8;
    let black = if dark {
        GLASS_FROSTED_LINE_DARK
    } else {
        GLASS_FROSTED_LINE_LIGHT
    };
    // The line lies over the shadow. Both are black, so together they leave the product.
    let shadow = |cast: f32, line: f32| 1. - (1. - most * cast) * (1. - black * line);
    let shade = |cast: f32, line: f32, wide: &Cell| {
        let [r, g, b, _] = wide.map(|v| byte(v * added));
        [r, g, b, byte(shadow(cast, line))]
    };
    let [width, height] = plan.size.map(|length| length + 2 * plan.outset);
    let mut far = vec![[0.; 4]; if wide.is_some() { width } else { 0 }];
    let left = 0.5 * step - outset + origin[0];
    let mut scan = wide.as_ref().map(|wide| wide.scan(left, step, width));
    let solid = if let Colour::Tinted(rgb) = colour {
        let [r, g, b] = rgb.map(byte);
        Some([r, g, b, 255])
    } else {
        None
    };
    let pixels = rows(width, height, [0; 4], |row, to| {
        let y = (row as f32 + 0.5) * step - outset + origin[1];
        let cast = plan
            .cast
            .get(row * width..(row + 1) * width)
            .unwrap_or_default();
        let line = |column: usize| match plan.line.get(row * width + column) {
            Some(line) => *line,
            None => 0.,
        };
        if let Some(scan) = &mut scan {
            scan(y, &mut far);
            for (column, ((to, cast), wide)) in to.iter_mut().zip(cast).zip(&far).enumerate() {
                *to = shade(*cast, line(column), wide);
            }
        } else {
            for (to, cast) in to.iter_mut().zip(cast) {
                to[3] = byte(shadow(*cast, 0.));
            }
        }
        let Some(row) = row
            .checked_sub(plan.outset)
            .filter(|row| *row < plan.size[1])
        else {
            return;
        };
        let pixels = &plan.pixels[row * plan.size[0]..][..plan.size[0]];
        for (column, pixel) in pixels.iter().enumerate() {
            if pixel.share == 0. {
                continue;
            }
            let column = column + plan.outset;
            if let Some(fill) = solid {
                if pixel.share == 1. && pixel.rim == 0. {
                    to[column] = fill;
                    continue;
                }
            }
            let x = left + column as f32 * step;
            let at = |[across, down]: [f32; 2]| {
                let Some(local) = local.as_ref() else {
                    return [0.; 3];
                };
                let [r, g, b, _] = local.at(x + across, y + down);
                [r, g, b]
            };
            let read = at(pixel.shift);
            let far = far.get(column).copied().unwrap_or_default();
            let mut glass = colour.of(read, [far[0], far[1], far[2]]);
            if pixel.rim > 0. {
                let outside = if regular { at(pixel.outside) } else { read };
                glass = rim(glass, read, outside, pixel.rim);
            }
            let mut alpha = pixel.share;
            if alpha < 1. {
                // `cast` is already 0 inside the shape; the line needs the same share.
                let cast = shadow(
                    cast.get(column).copied().unwrap_or_default(),
                    line(column) * (1. - pixel.share),
                );
                alpha += cast;
                glass = std::array::from_fn(|n| {
                    (glass[n] * pixel.share + far[n] * added * cast) / alpha
                });
            }
            let [r, g, b] = glass.map(byte);
            to[column] = [r, g, b, byte(alpha)];
        }
    });
    Picture {
        rgba: RgbaImage::from_raw(width as u32, height as u32, pixels.into_flattened())
            .unwrap_or_default(),
        outset: plan.outset as u32,
    }
}
