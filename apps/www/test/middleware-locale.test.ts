import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BaseButton } from '../src/generated/compiled/wc/base-button';
import {
  detectLocale,
  isAssetPath,
  parseCookies,
  resolveLocaleRedirectPath,
} from '../src/middleware-locale';

function extractInlineScript(filePath: string): string {
  const source = readFileSync(filePath, 'utf8');
  const match = source.match(/<script\s+is:inline>([\s\S]*?)<\/script>/);
  if (!match?.[1]) {
    throw new Error(`Missing inline script in ${filePath}`);
  }
  return match[1];
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function makeRequest(headers: Record<string, string>): Request {
  const normalized = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );
  return {
    headers: {
      get: (name: string) => normalized.get(name.toLowerCase()) ?? null,
    },
  } as unknown as Request;
}

describe('middleware-locale', () => {
  it('parses cookies preserving embedded equals signs and tolerates malformed percent-encoding', () => {
    expect(parseCookies('token=abc==; malformed=%E0%A4%A; preferred-locale=zh-cn; empty')).toEqual({
      token: 'abc==',
      malformed: '%E0%A4%A',
      'preferred-locale': 'zh-cn',
      empty: '',
    });
  });

  it('respects Accept-Language quality ordering and ignores q=0 entries', () => {
    const englishFirst = makeRequest({
      'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.5',
    });
    expect(detectLocale(englishFirst)).toBe('en');

    const chineseFirst = makeRequest({
      'accept-language': 'fr-FR;q=0.9,zh-CN;q=0.8,en;q=0.7',
    });
    expect(detectLocale(chineseFirst)).toBe('zh-cn');

    const chineseRejected = makeRequest({
      'accept-language': 'zh-CN;q=0, en;q=0.5',
    });
    expect(detectLocale(chineseRejected)).toBe('en');

    const invalidQ = makeRequest({
      'accept-language': 'zh-CN;q=bogus, en;q=0.4',
    });
    expect(detectLocale(invalidQ)).toBe('en');

    const malformedCookie = makeRequest({
      cookie: 'broken=%E0%A4%A; preferred-locale=zh-cn',
      'accept-language': 'en-US',
    });
    expect(detectLocale(malformedCookie)).toBe('zh-cn');
  });

  it('preserves query strings when redirecting unlocalized routes', () => {
    const url = new URL('https://proto-ui.dev/getting-started/?adapter=react&tab=install');
    const request = makeRequest({
      'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.4',
    });
    expect(resolveLocaleRedirectPath(url, request)).toBe(
      '/en/getting-started/?adapter=react&tab=install'
    );
    expect(resolveLocaleRedirectPath(new URL('https://proto-ui.dev/'), request)).toBeNull();
    expect(resolveLocaleRedirectPath(new URL('https://proto-ui.dev/en/docs/'), request)).toBeNull();
  });

  it('enforces segment boundaries on asset prefixes so /api-reference and similar routes still redirect', () => {
    const request = makeRequest({ 'accept-language': 'en-US' });

    expect(isAssetPath('/_astro/chunk.js')).toBe(true);
    expect(isAssetPath('/assets')).toBe(true);
    expect(isAssetPath('/assets/logo.svg')).toBe(true);
    expect(isAssetPath('/api')).toBe(true);
    expect(isAssetPath('/api/health')).toBe(true);

    expect(isAssetPath('/api-reference/')).toBe(false);
    expect(isAssetPath('/assets-guide/')).toBe(false);
    expect(isAssetPath('/_astro-docs/')).toBe(false);

    expect(resolveLocaleRedirectPath(new URL('https://proto-ui.dev/api-reference/'), request)).toBe(
      '/en/api-reference/'
    );
    expect(resolveLocaleRedirectPath(new URL('https://proto-ui.dev/assets-guide/'), request)).toBe(
      '/en/assets-guide/'
    );
    expect(
      resolveLocaleRedirectPath(new URL('https://proto-ui.dev/api/health'), request)
    ).toBeNull();
  });

  it('canonicalizes mixed-case BCP-47 locale prefixes without double-prefixing', () => {
    const englishRequest = makeRequest({ 'accept-language': 'en-US' });
    const chineseRequest = makeRequest({ 'accept-language': 'zh-CN' });

    expect(
      resolveLocaleRedirectPath(
        new URL('https://proto-ui.dev/zh-CN/getting-started/?adapter=react'),
        englishRequest
      )
    ).toBe('/zh-cn/getting-started/?adapter=react');
    expect(resolveLocaleRedirectPath(new URL('https://proto-ui.dev/ZH-CN'), englishRequest)).toBe(
      '/zh-cn'
    );
    expect(
      resolveLocaleRedirectPath(new URL('https://proto-ui.dev/EN/docs/?tab=1'), chineseRequest)
    ).toBe('/en/docs/?tab=1');
    expect(
      resolveLocaleRedirectPath(
        new URL('https://proto-ui.dev/zh-cn/getting-started/'),
        englishRequest
      )
    ).toBeNull();
  });
});

describe('index.astro root locale redirect script', () => {
  const script = extractInlineScript('apps/www/src/pages/index.astro');

  function runRootRedirect(options: {
    cookie?: string;
    storage?: string;
    languages?: string[];
    language?: string;
    pathname?: string;
    search?: string;
    hash?: string;
  }): string[] {
    const replaced: string[] = [];
    const fn = new Function('window', 'document', 'navigator', 'localStorage', script);
    fn(
      {
        location: {
          pathname: options.pathname ?? '/',
          search: options.search ?? '',
          hash: options.hash ?? '',
          replace: (target: string) => replaced.push(target),
        },
      },
      { cookie: options.cookie ?? '' },
      {
        languages: options.languages,
        language: options.language ?? '',
      },
      {
        getItem: () => options.storage ?? '',
      }
    );
    return replaced;
  }

  it('tolerates malformed cookies, scans all navigator.languages, and preserves search+hash', () => {
    expect(
      runRootRedirect({
        cookie: 'preferred-locale=%E0%A4%A',
        languages: ['fr-FR', 'zh-CN', 'en-US'],
        search: '?adapter=vue',
        hash: '#hero',
      })
    ).toEqual(['/zh-cn/?adapter=vue#hero']);
  });
});

describe('WikiTerm.astro inline behavior and CSS contract', () => {
  const source = readFileSync('apps/www/src/components/WikiTerm.astro', 'utf8');
  const script = extractInlineScript('apps/www/src/components/WikiTerm.astro');
  const registration = source.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!registration) throw new Error('Missing WikiTerm client script');
  const register = new Function('BaseButton', registration.replace(/^\s*import\s+[^;]+;/m, ''));

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mountWikiTerm() {
    // Happy DOM replaces an element that it upgrades, so its listeners would be lost.
    register(BaseButton);
    document.body.innerHTML = `
      <span
        class="wiki-term"
        data-wiki-term
        data-copy-success="Copied"
        data-term-href="/en/wiki/anatomy/"
        id="wiki-term-anatomy"
      >
        <a class="wiki-term__trigger" href="/en/wiki/anatomy/" aria-expanded="false">Anatomy</a>
        <span class="wiki-term__card" role="note" id="wiki-term-anatomy-card">
          <pui-wiki-copy-button class="wiki-term__action wiki-term__copy" data-copy-text="Anatomy summary">Copy card</pui-wiki-copy-button>
        </span>
      </span>
    `;
    const root = document.querySelector<HTMLElement>('[data-wiki-term]')!;
    const trigger = root.querySelector<HTMLAnchorElement>('.wiki-term__trigger')!;
    const card = root.querySelector<HTMLElement>('.wiki-term__card')!;

    const origDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'currentScript');
    Object.defineProperty(document, 'currentScript', {
      configurable: true,
      get: () => ({ previousElementSibling: root }),
    });
    try {
      new Function(script)();
    } finally {
      if (origDescriptor) Object.defineProperty(document, 'currentScript', origDescriptor);
      else delete (document as unknown as Record<string, unknown>).currentScript;
    }

    const copy = root.querySelector<BaseButton>('.wiki-term__copy')!;
    return { root, trigger, card, copy };
  }

  it('restores original copy label after repeated rapid clicks', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    const { trigger, copy } = mountWikiTerm();
    trigger.click();
    expect(copy).toBeInstanceOf(BaseButton);
    expect(copy.getAttribute('role')).toBe('button');
    expect(copy.textContent).toBe('Copy card');
    copy.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledWith('Anatomy summary');
    expect(copy.textContent).toBe('Copied');

    vi.advanceTimersByTime(600);
    copy.click();
    await Promise.resolve();
    expect(copy.textContent).toBe('Copied');

    vi.advanceTimersByTime(600);
    // First timer was cancelled, so label is still "Copied" 600ms after the second click.
    expect(copy.textContent).toBe('Copied');

    vi.advanceTimersByTime(600);
    expect(copy.textContent).toBe('Copy card');
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('respects disabled state, copies once on Enter and retires late feedback on removal', async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const writeText = vi.fn(() => promise);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { root, trigger, copy } = mountWikiTerm();
    trigger.click();
    copy.disabled = true;
    await Promise.resolve();
    expect(copy.getAttribute('aria-disabled')).toBe('true');
    expect(copy.tabIndex).toBe(-1);
    copy.click();
    expect(writeText).not.toHaveBeenCalled();

    copy.disabled = false;
    await Promise.resolve();
    expect(copy.tabIndex).toBe(0);
    copy.focus();
    copy.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    copy.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    expect(writeText).toHaveBeenCalledOnce();
    root.remove();
    resolve();
    await promise;
    expect(copy.textContent).toBe('Copy card');
  });

  it('tracks card visibility on focus, hover and pinning and restores focus on Escape', () => {
    const { root, trigger, card, copy } = mountWikiTerm();

    // Hidden card starts inert and aria-hidden.
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);
    expect(card.inert).toBe(true);

    // Keyboard focus reveals the card without pinning it.
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    expect(root.dataset.pinned).not.toBe('true');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(card.inert).toBe(false);
    trigger.blur();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.inert).toBe(true);

    // Opening via trigger click reveals the card to assistive tech and keyboard navigation.
    trigger.click();
    expect(root.dataset.pinned).toBe('true');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(card.hasAttribute('inert')).toBe(false);
    expect(card.inert).toBe(false);

    // Focusing an action inside the card and pressing Escape moves focus back to trigger and makes card inert/aria-hidden.
    copy.focus();
    expect(document.activeElement).toBe(copy);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.dataset.dismissed).toBe('true');
    expect(root.dataset.pinned).toBe('false');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);
    expect(card.inert).toBe(true);

    // Moving pointer away while trigger retains focus must not re-open the dismissed card.
    root.dispatchEvent(new Event('pointerleave'));
    expect(root.dataset.dismissed).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);

    // Leaving focus from root clears dismissed while keeping the card hidden/inert.
    trigger.blur();
    root.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
    expect(root.dataset.dismissed).toBeUndefined();
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);

    // Hover-only dismissal clears dismissed once pointer leaves.
    root.dispatchEvent(new Event('pointerenter'));
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(card.hasAttribute('inert')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.dataset.dismissed).toBe('true');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);
    root.dispatchEvent(new Event('pointerleave'));
    expect(root.dataset.dismissed).toBeUndefined();
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);

    // Re-opening via click restores interactive accessibility on the card.
    trigger.click();
    expect(root.dataset.pinned).toBe('true');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(card.hasAttribute('inert')).toBe(false);
    expect(card.inert).toBe(false);

    // Escape while trigger is focused also hides and marks inert.
    trigger.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.dataset.dismissed).toBe('true');
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);

    root.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
    expect(root.dataset.dismissed).toBeUndefined();
    expect(card.getAttribute('aria-hidden')).toBe('true');
    expect(card.hasAttribute('inert')).toBe(true);

    expect(source).toContain(".wiki-term:not([data-dismissed='true']):hover .wiki-term__card,");
    expect(source).toContain(
      ".wiki-term:not([data-dismissed='true']):focus-within .wiki-term__card,"
    );
  });
});

describe('AdapterSelect.astro localization', () => {
  it('localizes accessible label and placeholder by route locale', () => {
    const source = readFileSync('apps/www/src/components/override/AdapterSelect.astro', 'utf8');
    expect(source).toContain("const selectLabel = isChinese ? '选择适配器' : 'Select runtime';");
    expect(source).toContain('<span id={labelId} class="sr-only">{selectLabel}</span>');
    expect(source).toContain('<SelectValue data-placeholder={selectLabel}>Runtime</SelectValue>');
  });
});
