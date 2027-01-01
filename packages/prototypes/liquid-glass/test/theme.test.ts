import { describe, expect, it } from 'vitest';
import { colorContrast } from '@proto.ui/module-feedback/internal/style';
import { PANEL_FILL_DESTRUCTIVE_STRONG } from '../src/overlay-surface';
import { THEME } from '../src/theme';

const channels = (color: string) => {
  const [r, g, b, alpha = 1] = color.startsWith('#')
    ? [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
    : color.match(/[\d.]+/g)!.map(Number);
  return { rgb: [r!, g!, b!], alpha };
};
/** Contrast of a text colour on a fill. A fill that lets the page through needs what is under it. */
const contrast = (
  mode: 'light' | 'dark',
  fill: string,
  ink: string,
  under = 'background',
  share = 1
) => {
  const palette: Readonly<Record<string, string>> = THEME[mode];
  const top = channels(palette[fill]!);
  const base = channels(palette[under]!).rgb;
  const alpha = top.alpha * share;
  const mixed = top.rgb.map((value, i) => value * alpha + base[i]! * (1 - alpha));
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
  it.each(['light', 'dark'] as const)(
    '%s red commands in a panel reach 4.5:1 with increased contrast',
    (mode) => {
      // `PANEL_FILL_DESTRUCTIVE_STRONG` and the current red row of a menu: half the grey fill.
      expect(PANEL_FILL_DESTRUCTIVE_STRONG).toBe('bg-fill/50 text-destructive-ink');
      expect(contrast(mode, 'fill', 'destructive-ink', 'secondary', 0.5)).toBeGreaterThanOrEqual(
        4.5
      );
      // The whole fill would not do.
      expect(contrast(mode, 'fill', 'destructive-ink', 'secondary')).toBeLessThan(4.5);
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
  it.each(['light', 'dark'] as const)(
    '%s flat button press brightens towards white and preserves >= 4.5:1 text contrast',
    (mode) => {
      const palette: Readonly<Record<string, string>> = THEME[mode];
      const base = channels(palette.secondary!).rgb;
      const compositeLuma = (fill: string) => {
        const top = channels(palette[fill]!);
        const mixed = top.rgb.map((v, i) => v * top.alpha + base[i]! * (1 - top.alpha));
        return 0.2126 * mixed[0]! + 0.7152 * mixed[1]! + 0.0722 * mixed[2]!;
      };
      expect(compositeLuma('fill-pressed')).toBeGreaterThan(compositeLuma('fill'));
      for (const fill of ['fill', 'fill-pressed']) {
        expect(
          contrast(mode, fill, 'foreground', 'secondary'),
          `foreground on ${fill}`
        ).toBeGreaterThanOrEqual(4.5);
      }
      if (mode === 'light') {
        expect(
          contrast('light', 'fill-pressed', 'destructive-ink', 'secondary'),
          'light destructive-ink on fill-pressed'
        ).toBeGreaterThanOrEqual(4.5);
        expect(contrast('light', 'fill-pressed', 'destructive-ink', 'secondary')).toBeGreaterThan(
          contrast('light', 'fill', 'destructive-ink', 'secondary')
        );
      }
    }
  );
});
