import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applySiteLibraryFamily,
  requireSiteLibraryFamily,
  resolveSiteLibraryFamily,
  runtimePreviewFamily,
  siteButtonTag,
  siteControlTags,
} from './site-library-family';

describe('website library family scope', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-site-library-family');
    document.body.innerHTML =
      '<main data-site-family-scope data-site-library-family="shadcn"></main>';
  });

  it.each([
    '/ui-libraries/brutalist/',
    '/en/ui-libraries/brutalist/tooltip/',
    '/zh-cn/ui-libraries/brutalist/button/',
    '/ui-libraries/brutalist',
  ])('resolves Brutalist library route %s without reading runtime preference', (path) => {
    expect(resolveSiteLibraryFamily(path)).toBe('brutalist');
  });

  it.each(['/ui-libraries/duostrap/', '/en/ui-libraries/duostrap/button/'])(
    'resolves the Bootstrap library route %s',
    (path) => {
      expect(resolveSiteLibraryFamily(path)).toBe('duostrap');
    }
  );

  it.each([
    '/',
    '/en/',
    '/zh-cn/start-here/',
    '/en/ui-libraries/base/toggle/',
    '/en/ui-libraries/shadcn/radio-group/',
    '/en/ui-libraries/brutalist-other/',
  ])('retains the default family for %s', (path) => {
    expect(resolveSiteLibraryFamily(path)).toBe('shadcn');
  });

  it('exposes actual family tag identities', () => {
    expect(siteButtonTag('shadcn')).toBe('wc-site-shadcn-button');
    expect(siteButtonTag('liquid-glass')).toBe('wc-site-liquid-glass-button');
    const { Button: brutalistButton, ...brutalistSelectTags } = siteControlTags('brutalist');
    expect(brutalistButton).toBe('wc-site-brutalist-button');
    expect(Object.values(brutalistSelectTags).every((tag) => tag.startsWith('wc-brutalist-'))).toBe(
      true
    );
    const { Button: shadcnButton, ...shadcnSelectTags } = siteControlTags('shadcn');
    expect(shadcnButton).toBe('wc-site-shadcn-button');
    expect(Object.values(shadcnSelectTags).every((tag) => tag.startsWith('wc-shadcn-'))).toBe(true);
  });

  it('emits family mutations only for scope markers whose value changes', () => {
    const attr = 'data-site-library-family';
    const html = document.documentElement;
    const current = document.querySelector<HTMLElement>('main')!;
    html.setAttribute(attr, 'shadcn');
    const stale = document.createElement('section');
    stale.dataset.siteFamilyScope = '';
    stale.setAttribute(attr, 'brutalist');
    document.body.append(stale);
    const observer = new MutationObserver(() => {});
    observer.observe(html, { attributes: true, subtree: true, attributeFilter: [attr] });
    try {
      applySiteLibraryFamily(document, 'shadcn');
      expect(observer.takeRecords().map(({ target }) => target)).toEqual([stale]);
      expect(stale.getAttribute(attr)).toBe('shadcn');

      applySiteLibraryFamily(document, 'brutalist');
      expect(observer.takeRecords().map(({ target }) => target)).toEqual([html, current, stale]);
      expect([html, current, stale].map((scope) => scope.getAttribute(attr))).toEqual([
        'brutalist',
        'brutalist',
        'brutalist',
      ]);
    } finally {
      observer.disconnect();
    }
  });

  it('updates only application scope markers on successful commit and can restore them', () => {
    document.documentElement.style.setProperty('--pui-background', 'canonical-shadcn');
    localStorage.setItem('preferred-prototypes-adapter', 'vue2');
    applySiteLibraryFamily(document, 'brutalist');
    expect(document.documentElement.dataset.siteLibraryFamily).toBe('brutalist');
    expect(document.querySelector<HTMLElement>('main')?.dataset.siteLibraryFamily).toBe(
      'brutalist'
    );
    expect(document.documentElement.style.getPropertyValue('--pui-background')).toBe(
      'canonical-shadcn'
    );
    expect(localStorage.getItem('preferred-prototypes-adapter')).toBe('vue2');
    applySiteLibraryFamily(document, 'shadcn');
    expect(document.querySelector<HTMLElement>('main')?.dataset.siteLibraryFamily).toBe('shadcn');
    document.documentElement.style.removeProperty('--pui-background');
  });

  it('selects actual family prototypes in every website-owned document control', () => {
    for (const path of [
      'override/AdapterSelect.astro',
      'override/LanguageSelect.astro',
      'override/ThemeToggle.astro',
      'PrototypePreviewer/CodePanel.astro',
      'InstallCommandCard.astro',
    ]) {
      const source = readFileSync(`apps/www/src/components/${path}`, 'utf8');
      expect(source).toContain(
        path.endsWith('CodePanel.astro')
          ? 'resolvePreviewControlFamily(Astro.url.pathname'
          : 'resolveSiteLibraryFamily(Astro.url.pathname)'
      );
      expect(source).toContain(
        path.endsWith('CodePanel.astro') ? 'siteButtonTag(' : 'siteControlTags('
      );
      expect(source).not.toContain('<wc-shadcn-');
    }
  });

  it('leaves Copy paint to the actual family Prototype recipe', () => {
    const css = readFileSync('apps/www/src/styles/code-surfaces.css', 'utf8');
    expect(css).not.toContain('.docs-code-copy');
    expect(css).not.toContain('.expressive-code .copy button');
    expect(css).toContain('[data-site-button]');
    expect(css).not.toContain('wc-shadcn-button[hidden]');
  });

  it('prefers data-preview-control-family over an enclosing site library family scope', () => {
    const main = document.querySelector<HTMLElement>('main')!;
    const previewer = document.createElement('div');
    previewer.dataset.previewControlFamily = 'liquid-glass';
    const child = document.createElement('div');
    previewer.append(child);
    main.append(previewer);
    expect(runtimePreviewFamily(child)).toBe('liquid-glass');

    previewer.dataset.projectionFamily = 'brutalist';
    expect(runtimePreviewFamily(child)).toBe('brutalist');
  });

  it('does not overwrite the canonical projection theme with application family tokens', () => {
    const css = readFileSync('apps/www/src/styles/site-library-family.css', 'utf8');
    expect(css).not.toMatch(/--pui-[\w-]+\s*:/);
    expect(css).toContain('--color-background: var(--site-brutalist-background)');
    expect(css).toContain('--site-surface-radius: 0');
  });
});

it('admits only complete homepage family compositions', () => {
  expect(requireSiteLibraryFamily('shadcn')).toBe('shadcn');
  expect(requireSiteLibraryFamily('brutalist')).toBe('brutalist');
  expect(requireSiteLibraryFamily('duostrap')).toBe('duostrap');
  expect(requireSiteLibraryFamily('liquid-glass')).toBe('liquid-glass');
  for (const family of ['unknown', undefined, null])
    expect(() => requireSiteLibraryFamily(family)).toThrow(/unsupported whole-site family/);
});
