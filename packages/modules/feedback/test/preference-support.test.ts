import { describe, expect, it } from 'vitest';
import { transparencyUnreportable } from '../src/web/preference-support';

/** An engine that knows some features. An unknown feature makes both sides of the query unknown. */
const engine = (features: readonly string[], combines = true) =>
  ({
    matchMedia: (query: string) => ({
      matches: combines && features.some((feature) => query.includes(`(${feature})`)),
    }),
  }) as unknown as Window;

describe('the stated fact that an engine cannot report transparency', () => {
  it('is true only for an engine that proves it knows the syntax and not the feature', () => {
    const motion = 'prefers-reduced-motion';
    const transparency = 'prefers-reduced-transparency';
    expect(transparencyUnreportable(engine([motion]))).toBe(true);
    expect(transparencyUnreportable(engine([motion, transparency]))).toBe(false);
    expect(transparencyUnreportable(engine([motion], false))).toBe(false);
    expect(transparencyUnreportable({} as Window)).toBe(false);
    expect(transparencyUnreportable(null)).toBe(false);
  });
});
