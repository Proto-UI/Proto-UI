import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectLocale, parseCookies, resolveLocaleRedirectPath } from '../src/middleware-locale';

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

  function mountWikiTerm() {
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
          <button class="wiki-term__action wiki-term__copy" type="button" data-copy-text="Anatomy summary">Copy card</button>
        </span>
      </span>
    `;
    const root = document.querySelector<HTMLElement>('[data-wiki-term]')!;
    const trigger = root.querySelector<HTMLAnchorElement>('.wiki-term__trigger')!;
    const copy = root.querySelector<HTMLButtonElement>('.wiki-term__copy')!;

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

    return { root, trigger, copy };
  }

  it('restores original copy label after repeated rapid clicks', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const { copy } = mountWikiTerm();
    copy.click();
    await Promise.resolve();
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

  it('marks hovered/focused card dismissed on Escape and clears on pointerleave/focusout', () => {
    const { root, trigger } = mountWikiTerm();
    trigger.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.dataset.dismissed).toBe('true');
    expect(root.dataset.pinned).toBe('false');

    root.dispatchEvent(new Event('pointerleave'));
    expect(root.dataset.dismissed).toBeUndefined();

    trigger.click();
    expect(root.dataset.pinned).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.dataset.dismissed).toBe('true');

    root.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
    expect(root.dataset.dismissed).toBeUndefined();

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
