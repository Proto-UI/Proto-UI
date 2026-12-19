import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultWebMetaGetter, createDefaultWebPreferenceSource } from '../src';
import { createWebMaterialPreferences } from '../src/material/preferences';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  vi.restoreAllMocks();
});

describe('BF-2: preference sources fail closed on invalid or partial host media queries', () => {
  it('web-preference-source returns unknown when matches throws or is non-boolean, and rolls back partial listeners', () => {
    const removed: number[] = [];
    const entries = [
      {
        get matches() {
          return 'yes' as unknown as boolean;
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(() => removed.push(0)),
      },
      {
        get matches() {
          throw new Error('media read failure');
        },
        addEventListener: vi.fn(() => {
          throw new Error('add failure');
        }),
        removeEventListener: vi.fn(() => removed.push(1)),
      },
    ];
    let index = 0;
    const doc = {
      defaultView: {
        matchMedia: vi.fn(() => entries[index++ % entries.length]),
      },
    } as unknown as Document;

    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const off = source.subscribe(['preference.reducedMotion'], vi.fn());
    cleanups.push(off);

    expect(getter('preference.reducedMotion')).toBe('unknown');
    expect(removed).toEqual([0, 1]);
  });

  it('material preferences fail closed on missing query, throwing matches, or non-boolean matches', () => {
    const partialWin = {
      matchMedia(query: string) {
        if (query === '(prefers-reduced-motion: reduce)') {
          throw new Error('unsupported');
        }
        return {
          matches: query === '(prefers-reduced-motion: no-preference)',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        };
      },
    } as unknown as Window;

    expect(createWebMaterialPreferences(partialWin).current().reducedMotion).toBe('unknown');

    const badMatchWin = {
      matchMedia(query: string) {
        if (query === '(forced-colors: none)') {
          return {
            get matches() {
              return 1 as unknown as boolean;
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          };
        }
        if (query === '(prefers-contrast: more)') {
          return {
            get matches() {
              throw new Error('matches threw');
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          };
        }
        return {
          matches: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        };
      },
    } as unknown as Window;

    const snapshot = createWebMaterialPreferences(badMatchWin).current();
    expect(snapshot.forcedColors).toBe('unknown');
    expect(snapshot.contrast).toBe('unknown');
  });
});
