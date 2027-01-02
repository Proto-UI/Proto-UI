//! A stated background, and blurred copies of it that all glass over it shares.
use crate::glass::{Refusal, Rgb};
use gpui::RenderImage;
use image::{Frame, RgbaImage};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, PoisonError},
};

/// Three channels, and one unused so that a processor can take all four at once.
pub(crate) type Cell = [f32; 4];

/// A background that the application states.
pub struct Source {
    pub(crate) pixmap: Pixmap,
    blurred: Mutex<Blurred>,
}
pub(crate) enum Pixmap {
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
    fn new(pixmap: Pixmap) -> Arc<Self> {
        Arc::new(Self {
            pixmap,
            blurred: Mutex::default(),
        })
    }
    pub fn color(color: Rgb) -> Arc<Self> {
        Self::new(Pixmap::Color(color))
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
        Ok(Self::new(Pixmap::Image { levels, painted }))
    }
    /// The mean colour of about `span` around a place in the scene. Coordinates and spans go from 0
    /// to 1. A place outside has the colour of the nearest edge.
    pub(crate) fn at(&self, x: f32, y: f32, span: [f32; 2]) -> Rgb {
        match &self.pixmap {
            Pixmap::Color(color) => *color,
            Pixmap::Image { levels, .. } => {
                let [width, height] = [levels[0].width(), levels[0].height()];
                let pixels = (span[0] * width as f32).max(span[1] * height as f32);
                let level = (pixels.max(1.) as u32).ilog2() as usize;
                read(&levels[level.min(levels.len() - 1)], x, y)
            }
        }
    }
    /// The part of the blurred source that covers `area`: left, top, right and bottom in a scene of
    /// `scene`, in logical pixels like `sigma`. No logical pixel gets more than `finest` cells.
    pub(crate) fn blurred(
        &self,
        sigma: f32,
        scene: [f32; 2],
        area: [f32; 4],
        finest: f32,
    ) -> Window {
        let levels = match &self.pixmap {
            Pixmap::Color([r, g, b]) => {
                return Window {
                    first: [0.; 2],
                    density: [0.; 2],
                    size: [1; 2],
                    cells: vec![[*r, *g, *b, 0.]],
                }
            }
            Pixmap::Image { levels, .. } => levels,
        };
        let length = [levels[0].width(), levels[0].height()];
        let axes = [0, 1].map(|n| Axis::new(sigma, length[n] as f32 / scene[n], finest));
        let level = axes[0].level.min(axes[1].level).max(0) as usize;
        let image = &levels[level.min(levels.len() - 1)];

        let first = [0, 1].map(|n| (area[n] * axes[n].density - 0.5).floor() as i32);
        let last = [0, 1].map(|n| (area[n + 2] * axes[n].density - 0.5).ceil() as i32);
        let size = [0, 1].map(|n| (last[n] - first[n] + 1) as usize);
        let tile = [first, last].map(|corner| corner.map(|v| v.div_euclid(TILE as i32)));
        let mut blurred = self.blurred.lock().unwrap_or_else(PoisonError::into_inner);
        if blurred.values().map(HashMap::len).sum::<usize>() > MOST_TILES {
            blurred.clear();
        }
        let tiles = blurred.entry(axes.map(|axis| axis.key())).or_default();
        // A hit needs no kernel weights. Misses in the same window share one pair of kernels.
        let mut kernels = None;
        for y in tile[0][1]..=tile[1][1] {
            for x in tile[0][0]..=tile[1][0] {
                let at = [x, y];
                tiles.entry(at).or_insert_with(|| {
                    let kernels = kernels.get_or_insert_with(|| axes.map(Axis::kernel));
                    let texels = [0, 1].map(|n| {
                        let reach = kernels[n].len() as i32 / 2;
                        let start = at[n] * TILE as i32 - reach;
                        let count = TILE + 2 * reach as usize;
                        let length = [image.width(), image.height()][n];
                        axes[n].texels(start, count, length, length as f32 / scene[n])
                    });
                    blur(image, &texels, kernels)
                });
            }
        }

        let tiles = &*tiles;
        let cells = rows(size[0], size[1], [0.; 4], |y, row| {
            let y = first[1] + y as i32;
            let line = y.rem_euclid(TILE as i32) as usize * TILE;
            let mut done = 0;
            while done < row.len() {
                let x = first[0] + done as i32;
                let from = x.rem_euclid(TILE as i32) as usize;
                let count = (TILE - from).min(row.len() - done);
                let tile = &tiles[&[x, y].map(|v| v.div_euclid(TILE as i32))];
                row[done..done + count].copy_from_slice(&tile[line + from..][..count]);
                done += count;
            }
        });
        Window {
            first: [0, 1].map(|n| (first[n] as f32 + 0.5) / axes[n].density),
            density: axes.map(|axis| axis.density),
            size,
            cells,
        }
    }
}

/// Cells along one side of a tile.
const TILE: usize = 64;
/// 32 MB. A source with more starts again.
const MOST_TILES: usize = 512;
/// Tiles by the grid and the blur, then by their place.
type Blurred = HashMap<[(i32, u32); 2], HashMap<[i32; 2], Vec<Cell>>>;

/// The grid of a blur in one direction.
#[derive(Clone, Copy)]
struct Axis {
    /// A cell is two to this power pixels of the image wide.
    level: i32,
    /// In cells.
    sigma: f32,
    /// Cells for each logical pixel.
    density: f32,
}
impl Axis {
    /// The blur is at least 4 cells wide, so that straight lines between them are at most half a
    /// level of 255 off, unless `finest` forbids it.
    fn new(sigma: f32, density: f32, finest: f32) -> Self {
        let wanted = (sigma * density / 4.).log2().floor();
        let level = wanted.max((density / finest).log2().ceil()) as i32;
        let density = density * 2_f32.powi(-level);
        Self {
            level,
            sigma: sigma * density,
            density,
        }
    }
    fn key(self) -> (i32, u32) {
        (self.level, self.sigma.to_bits())
    }
    /// Without the blur that taking the mean of the pixels in a cell has already done.
    fn kernel(self) -> Vec<f32> {
        let done = (1. - 4_f32.powi(-self.level.max(0))) / 12.;
        let sigma = (self.sigma * self.sigma - done).max(1e-4).sqrt();
        let reach = (3.5 * sigma).ceil();
        let mut kernel: Vec<f32> = (0..=2 * reach as usize)
            .map(|index| (-0.5 * ((index as f32 - reach) / sigma).powi(2)).exp())
            .collect();
        let sum: f32 = kernel.iter().sum();
        kernel.iter_mut().for_each(|weight| *weight /= sum);
        kernel
    }
    /// The pixels of an image that each cell is the mean of, with their weights. The image has
    /// `density` pixels for each logical pixel and repeats its edge.
    fn texels(self, first: i32, count: usize, length: u32, density: f32) -> Vec<Texels> {
        let width = density / self.density;
        let clamp = |v: f32| v.clamp(0., length as f32 - 1.) as usize;
        (first..first + count as i32)
            .map(|cell| {
                let middle = (cell as f32 + 0.5) * width;
                if width > 1.5 {
                    let start = (middle - width / 2.).round();
                    let count = width.round() as usize;
                    let texel = |n| (clamp(start + n as f32), 1. / count as f32);
                    return (0..count).map(texel).collect();
                }
                let low = (middle - 0.5 + 1e-3).floor();
                let share = (middle - 0.5 - low).max(0.);
                if share < 2e-3 {
                    return vec![(clamp(low), 1.)];
                }
                vec![(clamp(low), 1. - share), (clamp(low + 1.), share)]
            })
            .collect()
    }
}
type Texels = Vec<(usize, f32)>;

fn add(row: &mut [Cell], from: &[Cell], weight: f32) {
    for (to, from) in row.iter_mut().zip(from) {
        (0..4).for_each(|n| to[n] += from[n] * weight);
    }
}

/// One tile, from the pixels of its cells and of those around it.
fn blur(
    image: &RgbaImage,
    [across, down]: &[Vec<Texels>; 2],
    kernels: &[Vec<f32>; 2],
) -> Vec<Cell> {
    let bytes = image.as_raw();
    let stride = image.width() as usize * 4;
    let mut lines = vec![[0.; 4]; down.len() * TILE];
    let mut sharp = vec![[0.; 4]; across.len()];
    for (line, texels) in lines.chunks_exact_mut(TILE).zip(down) {
        sharp.fill([0.; 4]);
        for (y, weight) in texels {
            let row = &bytes[y * stride..][..stride];
            for (to, texels) in sharp.iter_mut().zip(across) {
                for (x, share) in texels {
                    let weight = weight * share / 255.;
                    (0..3).for_each(|c| to[c] += f32::from(row[x * 4 + c]) * weight);
                }
            }
        }
        for (index, weight) in kernels[0].iter().enumerate() {
            add(line, &sharp[index..], *weight);
        }
    }
    let mut tile = vec![[0.; 4]; TILE * TILE];
    for (y, row) in tile.chunks_exact_mut(TILE).enumerate() {
        for (index, weight) in kernels[1].iter().enumerate() {
            add(row, &lines[(y + index) * TILE..], *weight);
        }
    }
    tile
}

/// Values on a grid in logical pixels, with straight lines between them.
pub(crate) struct Window {
    /// The place of the first cell.
    first: [f32; 2],
    /// Cells for each logical pixel.
    density: [f32; 2],
    size: [usize; 2],
    cells: Vec<Cell>,
}
impl Window {
    fn axis(&self, v: f32, n: usize) -> (usize, usize, f32) {
        let last = self.size[n] - 1;
        let v = ((v - self.first[n]) * self.density[n]).clamp(0., last as f32);
        let low = v as usize;
        (low, (low + 1).min(last), v - low as f32)
    }
    #[inline]
    pub(crate) fn at(&self, x: f32, y: f32) -> Cell {
        if self.cells.len() == 1 {
            return self.cells[0];
        }
        let (left, right, fx) = self.axis(x, 0);
        let (top, bottom, fy) = self.axis(y, 1);
        let line = |y: usize| {
            let row = &self.cells[y * self.size[0]..][..self.size[0]];
            mix4(&row[left], &row[right], fx)
        };
        mix4(&line(top), &line(bottom), fy)
    }
    /// Rows of a regular grid. Horizontal filter weights and the work buffer last a whole draw.
    pub(crate) fn scan(
        &self,
        x: f32,
        step: f32,
        width: usize,
    ) -> impl FnMut(f32, &mut [Cell]) + '_ {
        let count = if self.cells.len() == 1 { 0 } else { width };
        let columns: Vec<_> = (0..count)
            .map(|index| self.axis(x + index as f32 * step, 0))
            .collect();
        let mut line = Vec::with_capacity(self.size[0]);
        move |y, row| {
            if self.cells.len() == 1 {
                row.fill(self.cells[0]);
                return;
            }
            let (top, bottom, fy) = self.axis(y, 1);
            let [top, bottom] =
                [top, bottom].map(|y| &self.cells[y * self.size[0]..][..self.size[0]]);
            line.clear();
            line.extend(top.iter().zip(bottom).map(|(a, b)| mix4(a, b, fy)));
            for (to, &(left, right, fx)) in row.iter_mut().zip(&columns) {
                *to = mix4(&line[left], &line[right], fx);
            }
        }
    }
}
fn mix4(a: &Cell, b: &Cell, share: f32) -> Cell {
    std::array::from_fn(|n| a[n] + (b[n] - a[n]) * share)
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
pub(crate) fn painted(mut rgba: RgbaImage) -> Arc<RenderImage> {
    rgba.pixels_mut().for_each(|pixel| pixel.0.swap(0, 2));
    Arc::new(RenderImage::new([Frame::new(rgba)]))
}

/// Fills rows of `width` values.
pub(crate) fn rows<T: Clone>(
    width: usize,
    height: usize,
    empty: T,
    mut fill: impl FnMut(usize, &mut [T]),
) -> Vec<T> {
    let mut all = vec![empty; width * height];
    for (y, row) in all.chunks_exact_mut(width).enumerate() {
        fill(y, row);
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        glass::{Input, Scheme, Variant},
        lens::lens,
    };
    use gpui::{point, size};
    use image::Rgba;

    #[test]
    fn moving_parts_prepare_only_the_blurs_their_pixels_need() {
        let source = Source::image(RgbaImage::from_fn(160, 128, |x, y| {
            Rgba([x as u8, y as u8, (255 - x) as u8, 255])
        }))
        .unwrap();
        let mut input = Input {
            size: size(40., 20.),
            origin: point(12., 24.),
            scene: size(160., 128.),
            scale: 1.,
            radius: 8.,
            scheme: Scheme::Dark,
            variant: Variant::Regular,
            tint: Some([0.3, 0.7, 0.2]),
            source: source.clone(),
        };
        let count = || source.blurred.lock().unwrap().len();
        let flat = lens(&input);
        input.origin.x = 70.;
        assert_eq!(flat.rgba, lens(&input).rgba);
        assert_eq!(count(), 0);

        input.tint = None;
        let first = lens(&input);
        assert_eq!(count(), 1);
        input.origin.x = 12.;
        assert_ne!(first.rgba, lens(&input).rgba);
        input.origin.x = 70.;
        assert_eq!(first.rgba, lens(&input).rgba);
        assert_eq!(count(), 1);

        // Large glass adds a wide shadow even when its fill is tinted.
        input.size = size(80., 80.);
        input.tint = Some([0.3, 0.7, 0.2]);
        let shadow = lens(&input);
        assert_eq!(count(), 2);
        input.origin.x = 12.;
        assert_ne!(shadow.rgba, lens(&input).rgba);
        input.tint = None;
        lens(&input);
        assert_eq!(count(), 3);
    }
}
