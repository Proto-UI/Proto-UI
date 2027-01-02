import type { GlassQuality } from './glass-sampling';
import { transparencyUnreportable } from '@proto.ui/module-feedback/web';
import type { MaterialPolicyInput } from '@proto.ui/module-feedback/internal/shared-policy';
/**
 * How much work a page allows for glass, from `data-glass-level` on its root element. `full` draws
 * at the density of the screen, `light` with one pixel per CSS pixel, `off` draws no glass.
 */
export type GlassLevel = 'full' | 'light' | 'off';
export type WebMaterialPreferences = {
  current(): MaterialPolicyInput['preferences'];
  /** Absent means `full`. */
  level?(): GlassLevel;
  quality?(): GlassQuality;
  adaptive?(): boolean;
  subscribe(invalidate: () => void): () => void;
};
const windows = new WeakMap<WebMaterialPreferences, Window>();

/** Rebind only our known window-backed source. An arbitrary custom provider
 * retains its own policy and subscription contract across host adoption. */
export function resolveWebMaterialPreferences(
  preferences: WebMaterialPreferences | undefined,
  window: Window
): WebMaterialPreferences {
  const owner = preferences && windows.get(preferences);
  return !preferences || (owner && owner !== window)
    ? createWebMaterialPreferences(window)
    : preferences;
}

/** Unsupported preference queries remain unknown, independently of motion. */
export function createWebMaterialPreferences(window: Window): WebMaterialPreferences {
  const query = (text: string) => {
    try {
      return window.matchMedia?.(text) ?? null;
    } catch {
      return null;
    }
  };
  const motion = [
    query('(prefers-reduced-motion: no-preference)'),
    query('(prefers-reduced-motion: reduce)'),
  ];
  const transparency = [
    query('(prefers-reduced-transparency: no-preference)'),
    query('(prefers-reduced-transparency: reduce)'),
  ];
  const contrast = [
    query('(prefers-contrast: no-preference)'),
    query('(prefers-contrast: more)'),
    query('(prefers-contrast: less)'),
    query('(prefers-contrast: custom)'),
  ];
  const forced = [query('(forced-colors: none)'), query('(forced-colors: active)')];
  const select = <T extends string>(
    queries: (MediaQueryList | null)[],
    values: T[]
  ): T | 'unknown' => {
    let match: T | undefined;
    try {
      for (let i = 0; i < queries.length; i += 1) {
        const q = queries[i];
        if (!q) return 'unknown';
        const matches = q.matches;
        if (matches === false) continue;
        if (matches !== true || match !== undefined) return 'unknown';
        match = values[i];
      }
    } catch {
      return 'unknown';
    }
    return match ?? 'unknown';
  };
  let unreportable: boolean | undefined;
  const root = window.document?.documentElement;
  const preferences: WebMaterialPreferences = {
    level: () => {
      const level = root?.dataset.glassLevel;
      return level === 'light' || level === 'off' ? level : 'full';
    },
    quality: () => {
      const quality = root?.dataset.glassQuality;
      return quality === 'balanced' || quality === 'economy' ? quality : 'full';
    },
    adaptive: () => root?.dataset.glassAdaptive === 'on',
    current: () => {
      const reducedTransparency = select(transparency, ['no-preference', 'reduce']);
      // Asked once, and only of an engine without an answer.
      if (reducedTransparency === 'unknown') unreportable ??= transparencyUnreportable(window);
      return {
        reducedMotion: select(motion, ['no-preference', 'reduce']),
        reducedTransparency,
        contrast: select(contrast, ['no-preference', 'more', 'less', 'custom']),
        forcedColors: select(forced, ['none', 'active']),
        ...(unreportable ? { transparencyUnreportable: true } : {}),
      };
    },
    subscribe(fn) {
      const all = [...motion, ...transparency, ...contrast, ...forced].filter((q) => q !== null);
      const registered: MediaQueryList[] = [];
      let live = true;
      // Each subscription owns a distinct listener even if callers share their
      // callback. A failed host removal must not keep a retired sink reachable.
      const listener = () => {
        if (live) fn();
      };
      const marker = root && new (window as Window & typeof globalThis).MutationObserver(listener);
      const dispose = () => {
        if (!live) return;
        live = false;
        marker?.disconnect();
        fn = () => {};
        let failure: unknown;
        let failed = false;
        for (const q of registered.splice(0)) {
          try {
            q.removeEventListener('change', listener);
          } catch (error) {
            if (!failed) {
              failure = error;
              failed = true;
            }
          }
        }
        if (failed) throw failure;
      };
      try {
        marker?.observe(root, {
          attributes: true,
          attributeFilter: ['data-glass-level', 'data-glass-quality', 'data-glass-adaptive'],
        });
        for (const q of all) {
          // Include the failing call in rollback: a host can install its
          // listener before reporting a registration failure.
          registered.push(q);
          q.addEventListener('change', listener);
        }
      } catch (error) {
        try {
          dispose();
        } catch {
          // Preserve the registration failure after attempting every removal.
        }
        throw error;
      }
      return dispose;
    },
  };
  windows.set(preferences, window);
  return preferences;
}
