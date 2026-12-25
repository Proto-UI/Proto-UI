import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

type Theme = 'auto' | 'dark' | 'light';
type ThemeProviderApi = {
  updatePickers(theme?: Theme): void;
};
type ThemeWindow = Window &
  typeof globalThis & {
    StarlightThemeProvider?: ThemeProviderApi;
    __puiThemeMqlBound?: boolean;
  };

const source = readFileSync(
  resolve(process.cwd(), 'apps/www/src/components/override/ThemeProvider.astro'),
  'utf8'
);
const inlineScript = source.match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];

if (!inlineScript) {
  throw new Error('ThemeProvider.astro must include an inline initialization script');
}

describe('documentation theme provider compatibility', () => {
  it('turns the page crossfade on in the document, not in a stylesheet that can come late', () => {
    const inlineStyle = source.match(/<style is:inline>([\s\S]*?)<\/style>/)?.[1];
    expect(inlineStyle).toMatch(/no-preference[\s\S]*@view-transition\s*\{\s*navigation: auto/);
  });

  it('defines the Starlight picker API used by the built-in mobile theme select', () => {
    const themeWindow = window as ThemeWindow;
    Reflect.deleteProperty(themeWindow, 'StarlightThemeProvider');
    Reflect.deleteProperty(themeWindow, '__puiThemeMqlBound');
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
      })),
    });
    document.body.innerHTML = `
      <starlight-theme-select>
        <select>
          <option value="auto">Auto</option>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
        <svg class="label-icon"><path data-icon="old"></path></svg>
      </starlight-theme-select>
      <template id="starlight-theme-icons">
        <svg class="light"><path data-icon="light"></path></svg>
        <svg class="dark"><path data-icon="dark"></path></svg>
      </template>
    `;

    window.eval(inlineScript);

    expect(themeWindow.StarlightThemeProvider).toBeDefined();
    themeWindow.StarlightThemeProvider?.updatePickers('dark');
    expect(document.querySelector('select')?.value).toBe('dark');
    expect(document.querySelector('svg.label-icon path')?.getAttribute('data-icon')).toBe('dark');
  });

  it('registers the media query change listener only once across repeated inline executions', () => {
    const themeWindow = window as ThemeWindow;
    Reflect.deleteProperty(themeWindow, 'StarlightThemeProvider');
    Reflect.deleteProperty(themeWindow, '__puiThemeMqlBound');
    localStorage.clear();
    const listeners: Array<() => void> = [];
    const mql = {
      matches: true,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'change') listeners.push(cb);
      }),
    };
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => mql),
    });
    document.body.innerHTML = '';

    window.eval(inlineScript);
    window.eval(inlineScript);

    expect(mql.addEventListener).toHaveBeenCalledTimes(1);
    const changes = vi.fn();
    document.addEventListener('starlight-theme:change', changes);
    try {
      mql.matches = false;
      for (const listener of listeners) listener();
      expect(changes).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('starlight-theme:change', changes);
      Reflect.deleteProperty(themeWindow, '__puiThemeMqlBound');
    }
  });
});
