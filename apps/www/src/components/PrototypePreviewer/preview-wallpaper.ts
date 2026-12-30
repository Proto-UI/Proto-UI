/** The wallpaper's own size, in CSS pixels. Only this rectangle is ever laid out. */
export const WALLPAPER = { width: 1280, height: 800 } as const;

type Ribbon = readonly [colors: readonly [string, string], points: readonly number[]];
const LIGHT: readonly Ribbon[] = [
  [
    ['#8fc2ff', '#5b8dff'],
    [0, 250, 300, 60, 700, 420, 1280, 130],
  ],
  [
    ['#ffc89a', '#ff8f7d'],
    [0, 390, 340, 210, 760, 560, 1280, 300],
  ],
  [
    ['#b79bff', '#7f7bf5'],
    [0, 510, 380, 360, 760, 690, 1280, 430],
  ],
  [
    ['#6fdccf', '#2fa9c9'],
    [0, 650, 360, 520, 820, 800, 1280, 590],
  ],
];
const DARK: readonly Ribbon[] = [
  [
    ['#1f4d8f', '#15326b'],
    [0, 250, 300, 60, 700, 420, 1280, 130],
  ],
  [
    ['#8a4a3c', '#6c2f45'],
    [0, 390, 340, 210, 760, 560, 1280, 300],
  ],
  [
    ['#4a3b91', '#2f2a6b'],
    [0, 510, 380, 360, 760, 690, 1280, 430],
  ],
  [
    ['#1d6b6f', '#0f4058'],
    [0, 650, 360, 520, 820, 800, 1280, 590],
  ],
];

/** Covers a canvas with the wallpaper: one scale for both axes, centred, the rest cut off. A canvas
 * of another shape shows more or less of the same picture and never a stretched one. */
export function paintWallpaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dark: boolean
) {
  const scale = Math.max(width / WALLPAPER.width, height / WALLPAPER.height);
  ctx.save();
  ctx.translate((width - WALLPAPER.width * scale) / 2, (height - WALLPAPER.height * scale) / 2);
  ctx.scale(scale, scale);
  const sky = ctx.createLinearGradient(0, 0, WALLPAPER.width, WALLPAPER.height);
  sky.addColorStop(0, dark ? '#101a30' : '#e4f0ff');
  sky.addColorStop(1, dark ? '#251a38' : '#ffe9dc');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WALLPAPER.width, WALLPAPER.height);
  for (const [[from, to], [x0, y0, x1, y1, x2, y2, x3, y3]] of dark ? DARK : LIGHT) {
    const paint = ctx.createLinearGradient(0, 0, WALLPAPER.width, 260);
    paint.addColorStop(0, from);
    paint.addColorStop(1, to);
    ctx.fillStyle = paint;
    ctx.beginPath();
    ctx.moveTo(x0!, y0!);
    ctx.bezierCurveTo(x1!, y1!, x2!, y2!, x3!, y3!);
    ctx.lineTo(WALLPAPER.width, WALLPAPER.height);
    ctx.lineTo(0, WALLPAPER.height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
