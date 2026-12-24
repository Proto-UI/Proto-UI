import { describe, expect, it } from 'vitest';
import { colorContrast, resolvePaletteColor } from '../../../adapters/base/src/material/style';
import { THEME } from '../src/theme';

const contrast = (mode: 'light' | 'dark', fill: string, ink: string) => {
  const palette: Readonly<Record<string, string>> = THEME[mode];
  return colorContrast(
    resolvePaletteColor(palette[fill], palette)!,
    resolvePaletteColor(palette[ink], palette)!
  );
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
        expect(contrast(mode, fill, ink), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, 'stepper', 'foreground')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, 'switch-on-strong', 'strong-foreground')).toBeGreaterThanOrEqual(4.5);
  });
});
