import { readWebViewportWidth } from './web-viewport-source';
import { readWebStyleSupport } from './web-style-support-source';
import { readWebPreference } from './web-preference-source';
export type WebColorScheme = 'light' | 'dark';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

function getDocument(): Document | null {
  return typeof document !== 'undefined' ? document : null;
}

function getWindow(): Window | null {
  return typeof window !== 'undefined' ? window : null;
}

/**
 * Resolves the effective Web color scheme used by Proto UI adapters.
 * Explicit host theme markers win; the system preference is only a fallback.
 */
export function resolveWebColorScheme(
  doc: Document | null = getDocument(),
  view: Window | null = doc ? doc.defaultView : getWindow()
): WebColorScheme {
  const root = doc?.documentElement ?? null;
  const theme = root?.dataset.theme;

  if (theme === 'dark' || root?.classList.contains('dark')) return 'dark';
  if (theme === 'light' || root?.classList.contains('light')) return 'light';

  if (typeof view?.matchMedia === 'function') {
    return view.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light';
  }

  return 'light';
}

export function createDefaultWebMetaGetter(
  doc = typeof document === 'undefined' ? undefined : document
): (key: string) => unknown {
  return (key: string) => {
    const view = doc ? doc.defaultView : getWindow();
    if (key === 'colorScheme') return resolveWebColorScheme(doc ?? null, view);
    if (key === 'preference.colorScheme') {
      const root = doc?.documentElement ?? null;
      const theme = root?.dataset?.theme;
      if (theme === 'dark' || root?.classList?.contains('dark')) return 'dark';
      if (theme === 'light' || root?.classList?.contains('light')) return 'light';
      return readWebPreference(doc, key);
    }

    if (key === 'reducedMotion') {
      if (typeof view?.matchMedia === 'function') {
        return view.matchMedia(REDUCED_MOTION_MEDIA_QUERY).matches ? 'reduce' : 'no-preference';
      }
      return 'no-preference';
    }

    return (
      readWebPreference(doc, key) ?? readWebStyleSupport(doc, key) ?? readWebViewportWidth(doc, key)
    );
  };
}
