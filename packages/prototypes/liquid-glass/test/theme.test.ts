import { describe, expect, it } from 'vitest';
import { colorContrast } from '../../../adapters/base/src/material/style';
import { THEME } from '../src/theme';

const channels = (color: string) => {
  const [r, g, b, alpha = 1] = color.startsWith('#')
    ? [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
    : color.match(/[\d.]+/g)!.map(Number);
  return { rgb: [r!, g!, b!], alpha };
};
/** Contrast of a text colour on a fill. A fill that lets the page through needs what is under it. */
const contrast = (mode: 'light' | 'dark', fill: string, ink: string, under = 'background') => {
  const palette: Readonly<Record<string, string>> = THEME[mode];
  const top = channels(palette[fill]!);
  const base = channels(palette[under]!).rgb;
  const mixed = top.rgb.map((value, i) => value * top.alpha + base[i]! * (1 - top.alpha));
  const paint = (rgb: number[]) => [...rgb.map((value) => value / 255), 1] as never;
  return colorContrast(paint(mixed), paint(channels(palette[ink]!).rgb));
};

describe('Liquid Glass theme contrast', () => {
  it.each(['light', 'dark'] as const)('%s keeps readable text on every page fill', (mode) => {
    for (const fill of ['background', 'secondary'])
      for (const ink of ['foreground', 'muted-foreground', 'primary-ink', 'destructive-ink'])
        expect(contrast(mode, fill, ink), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, 'muted', 'muted-foreground')).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['light', 'dark'] as const)(
    '%s tinted controls reach 3:1, and 4.5:1 when strong',
    (mode) => {
      for (const role of ['primary', 'destructive']) {
        expect(contrast(mode, role, `${role}-foreground`), role).toBeGreaterThanOrEqual(3);
        expect(contrast(mode, `${role}-strong`, 'strong-foreground'), role).toBeGreaterThanOrEqual(
          4.5
        );
      }
    }
  );
  it.each(['light', 'dark'] as const)('%s fields and the strong switch are readable', (mode) => {
    for (const fill of ['field', 'field-disabled'])
      for (const ink of ['foreground', 'placeholder'])
        for (const under of ['background', 'secondary'])
          expect(
            contrast(mode, fill, ink, under),
            `${ink} on ${fill} over ${under}`
          ).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, 'switch-on-strong', 'strong-foreground')).toBeGreaterThanOrEqual(4.5);
  });
});
