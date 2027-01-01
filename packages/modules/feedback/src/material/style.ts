import { getSemanticGroupKeyV0 } from '@proto.ui/core';
import { isOpaqueRgba, type Rgba } from './shared-policy';

export type MaterialPalette = Readonly<Record<string, string | Rgba | Readonly<{ role: string }>>>;
export type MaterialPaletteSnapshot = Readonly<{
  revision: number;
  colors: MaterialPalette;
  /** Stated by the theme or the app. Without it the part stays opaque; no colour is read for it. */
  scheme?: 'light' | 'dark';
}>;
export type MaterialPaletteSource = {
  current(): MaterialPaletteSnapshot;
  subscribe(invalidate: () => void): () => void;
};
export function resolvePaletteColor(
  value: MaterialPalette[string] | undefined,
  palette: MaterialPalette,
  seen?: Set<string>
): Rgba | null {
  while (value && typeof value === 'object' && 'role' in value) {
    const { role } = value;
    if (!Object.hasOwn(palette, role) || seen?.has(role)) return null;
    (seen ??= new Set()).add(role);
    value = palette[role];
  }
  if (isOpaqueRgba(value)) return Object.freeze([...value]) as Rgba;
  if (typeof value !== 'string') return null;
  if (/^#[\da-f]{3}$/i.test(value)) value = '#' + [...value.slice(1)].map((c) => c + c).join('');
  if (/^#[\da-f]{6}$/i.test(value))
    return Object.freeze([
      parseInt(value.slice(1, 3), 16) / 255,
      parseInt(value.slice(3, 5), 16) / 255,
      parseInt(value.slice(5, 7), 16) / 255,
      1,
    ]);
  const rgb = value.match(
    /^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/
  );
  const result = rgb
    ? [
        Number(rgb[1]) / 255,
        Number(rgb[2]) / 255,
        Number(rgb[3]) / 255,
        rgb[4] ? Number(rgb[4]) : 1,
      ]
    : null;
  return isOpaqueRgba(result) ? Object.freeze(result) : null;
}
export function rgbaCss(value: Rgba) {
  return `rgb(${value
    .slice(0, 3)
    .map((v) => v * 255)
    .join(', ')})`;
}
export function colorContrast(a: Rgba, b: Rgba) {
  const luminance = (c: Rgba) =>
    c
      .slice(0, 3)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Resolves only the governed, already post-patch token IR. Computed CSS is not
 * used to invent an owner, select a palette role, or complete a missing fill. */
/** The fill of a style, which may let through what lies behind it, or nothing if it is no such fill. */
export function resolveRestFill(
  tokens: readonly string[],
  palette: MaterialPalette
): readonly [number, number, number, number] | null {
  const fills = tokens.filter((token) => getSemanticGroupKeyV0(token) === 'bg-');
  const [, role, share = '100'] = /^bg-([a-z-]+)(?:\/(\d+))?$/.exec(fills[0] ?? '') ?? [];
  if (fills.length !== 1 || !role || !Object.hasOwn(palette, role)) return null;
  const color = resolvePaletteColor(palette[role], palette);
  return color && [color[0], color[1], color[2], Number(share) / 100];
}

export function resolveMaterialStyle(
  tokens: readonly string[],
  palette: MaterialPalette,
  minimumContrast = 4.5
) {
  const paint: string[] = [],
    foregrounds: string[] = [];
  const competingPaint: Array<'background-image' | 'backdrop' | 'coat'> = [];
  let provenance: 'post-patch-complete' | 'selector-dependent' | 'unknown' = 'post-patch-complete';
  for (const token of tokens) {
    // 占位文字的颜色不会改变编辑器自身的底色或正文色。
    if (/^placeholder:text-[a-z][a-z0-9-]*$/.test(token)) continue;
    if (/^selection:[^:]+$/.test(token)) continue;
    if (/^bg-(clip|origin)-/.test(token)) provenance = 'unknown';
    if (token.includes(':')) {
      provenance = 'selector-dependent';
      continue;
    }
    if (/^(backdrop-)/.test(token)) competingPaint.push('backdrop');
    if (/^(bg-(gradient|linear|radial|conic)|from-|via-|to-)/.test(token))
      competingPaint.push('background-image');
    const group = getSemanticGroupKeyV0(token);
    if (group === 'bg-') paint.push(token);
    if (group === 'text-color') foregrounds.push(token);
  }
  const resolve = (token: string | undefined, prefix: string) => {
    if (!token) return null;
    const role = token.slice(prefix.length);
    if (role.includes('/') || role === 'transparent' || role === 'current') return null;
    if (role === 'white') return resolvePaletteColor('#ffffff', palette);
    if (role === 'black') return resolvePaletteColor('#000000', palette);
    return Object.hasOwn(palette, role) ? resolvePaletteColor(palette[role], palette) : null;
  };
  const fill = paint.length === 1 ? resolve(paint[0], 'bg-') : null;
  const foreground = foregrounds.length === 1 ? resolve(foregrounds[0], 'text-') : null;
  if (!fill || !foreground || colorContrast(fill, foreground) < minimumContrast)
    provenance = 'unknown';
  return Object.freeze({
    provenance,
    fill,
    foreground,
    competingPaint: Object.freeze(competingPaint),
    fillTokens: Object.freeze(paint),
    tokens: Object.freeze([...tokens]),
  });
}
