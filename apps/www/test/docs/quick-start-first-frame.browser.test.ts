// @vitest-environment node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changedFirstFrameGeometry } from './quick-start-first-frame-geometry';
import {
  earlyOwnershipBoundaryIsNative,
  isQuickStartReactRuntime,
} from './quick-start-runtime-gate';
import { quickStartOwnershipReady } from './quick-start-first-frame-ownership';
import { PREFERRED_ADAPTER_KEY } from '../../src/components/adapter-preference-key';
import { launchBrowser, startServer, stopServer, RUNTIMES } from '../helpers/browser-harness';

const route = '/zh-cn/start-here/quick-start/#_top';
const directory =
  process.env.PUI_QUICK_START_EVIDENCE_DIR ??
  path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'quick-start-first-frame');
let browser: Browser;
let baseUrl: string;
let source: { sha: string; tree: string; dirty: boolean };
beforeAll(async () => {
  source = {
    sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    tree: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim(),
    dirty: !!execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      encoding: 'utf8',
    }).trim(),
  };
  await mkdir(directory, { recursive: true });
  baseUrl = await startServer(route);
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

const targets = {
  title: 'h1[data-site-typography="h1"]',
  description: '[data-site-typography="tagline"]',
  release: '.doc-stage-notice',
  releaseTitle: '.doc-stage-notice__title',
  releaseBody: '.doc-stage-notice__body',
  note: '.starlight-aside--note',
  noteTitle: '.starlight-aside--note .starlight-aside__title',
  noteBody: '.starlight-aside--note .starlight-aside__content p',
  following: '[data-doc-flow] > p',
  stepTitle: '[data-docs-step] > h3.docs-step__title',
};
function readPageFrame({
  selectors,
  observe = false,
}: {
  selectors: typeof targets;
  observe?: boolean;
}) {
  // quick-start-code-paint-start
  function readCodeTextPaint(owner: HTMLElement, pre: HTMLElement) {
    const pres = owner.querySelectorAll('pre');
    const container = pre.closest<HTMLElement>('[data-code-scroll-root]');
    if (
      pres.length !== 1 ||
      pres[0] !== pre ||
      pre.closest('[data-code-shell]') !== owner ||
      container?.closest('[data-code-shell]') !== owner
    )
      throw new Error('Quick Start code paint requires its unique owned native pre');
    let viewport = pre;
    if (container.hasAttribute('data-code-scroll-ready')) {
      const viewports = container.querySelectorAll<HTMLElement>('[data-code-scroll-viewport]');
      if (viewports.length !== 1 || !viewports[0]!.contains(pre))
        throw new Error('Quick Start code paint requires its unique containing viewport');
      viewport = viewports[0]!;
    }
    const box = (rect: DOMRect) => ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
    const content = box(pre.getBoundingClientRect());
    const frame = viewport.getBoundingClientRect();
    const clip = {
      x: frame.x + viewport.clientLeft,
      y: frame.y + viewport.clientTop,
      width: viewport.clientWidth,
      height: viewport.clientHeight,
    };
    const css = getComputedStyle(viewport);
    const clips = (overflow: string) => ['auto', 'scroll', 'hidden', 'clip'].includes(overflow);
    const paint = { ...content };
    for (const [coordinate, size, overflow] of [
      ['x', 'width', css.overflowX],
      ['y', 'height', css.overflowY],
    ] as const) {
      if (!clips(overflow)) continue;
      const start = Math.max(content[coordinate], clip[coordinate]);
      const end = Math.min(content[coordinate] + content[size], clip[coordinate] + clip[size]);
      paint[coordinate] = start;
      paint[size] = Math.max(0, end - start);
    }
    const code = pre.querySelector('code');
    if (!code?.textContent?.trim()) throw new Error('Quick Start code text must remain readable');
    const range = owner.ownerDocument.createRange();
    range.selectNodeContents(code);
    return {
      paint,
      content,
      viewport: clip,
      overflow: { x: css.overflowX, y: css.overflowY },
      glyphs: box(range.getBoundingClientRect()),
    };
  }
  // quick-start-code-paint-end
  const read = () => {
    const anchor = document.querySelector(selectors.title)!.getBoundingClientRect();
    const values = Object.fromEntries(
      Object.entries(selectors).map(([key, selector]) => {
        const owner = document.querySelector<HTMLElement>(selector)!;
        const leaf = owner.querySelector<HTMLElement>('[data-typography-prototype]') ?? owner;
        const rect = owner.getBoundingClientRect();
        const css = getComputedStyle(leaf);
        return [
          key,
          {
            text: owner.textContent?.trim(),
            x: rect.x - anchor.x,
            y: rect.y - anchor.y,
            width: rect.width,
            height: rect.height,
            fontSize: css.fontSize,
            fontWeight: css.fontWeight,
            fontFamily: css.fontFamily,
            lineHeight: css.lineHeight,
            letterSpacing: css.letterSpacing,
            color: css.color,
            fontFaceReady: document.fonts.check(
              `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
              owner.textContent ?? ''
            ),
            visible:
              !!rect.width && !!rect.height && getComputedStyle(owner).visibility === 'visible',
          },
        ];
      })
    );
    const note = document.querySelector<HTMLElement>(selectors.note)!;
    const plane = ['ready', 'retained'].includes(note.dataset.noteSurfaceView ?? '')
      ? note.querySelector<HTMLElement>('.site-note-surface-paint')
      : null;
    const paint = plane ? getComputedStyle(plane) : getComputedStyle(note, '::before');
    const header = document
      .querySelector<HTMLElement>('[data-docs-site-header]')!
      .getBoundingClientRect();
    const pageOverflow =
      document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const overflowing =
      pageOverflow > 1
        ? [...document.querySelectorAll<HTMLElement>('body *')].flatMap((element) => {
            const rect = element.getBoundingClientRect();
            if (
              !rect.width ||
              (rect.right <= document.documentElement.clientWidth + 1 &&
                rect.left >= -1 &&
                element.scrollWidth <= element.clientWidth + 1)
            )
              return [];
            const css = getComputedStyle(element);
            return [
              {
                tag: element.tagName,
                id: element.id,
                className: element.getAttribute('class'),
                text: element.textContent?.slice(0, 70),
                x: rect.x,
                y: rect.y,
                width: rect.width,
                right: rect.right,
                clientWidth: element.clientWidth,
                scrollWidth: element.scrollWidth,
                position: css.position,
                display: css.display,
                visibility: css.visibility,
                opacity: css.opacity,
                overflowX: css.overflowX,
                inertOwner: element.closest('[inert]')?.outerHTML.slice(0, 500),
                generation: element
                  .closest('[data-projection-generation-state]')
                  ?.getAttribute('data-projection-generation-state'),
              },
            ];
          })
        : [];
    // Read the actually painted owner at each publication boundary, rather
    // than comparing hidden candidates or the header's outer box alone.
    const sample = (node: Element | null, pseudo?: string) => {
      if (!node) return null;
      const css = getComputedStyle(node, pseudo);
      const rect = node.getBoundingClientRect();
      return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        background: css.backgroundColor,
        color: css.color,
        borders: [
          css.borderTopWidth,
          css.borderRightWidth,
          css.borderBottomWidth,
          css.borderLeftWidth,
        ],
        borderColors: [
          css.borderTopColor,
          css.borderRightColor,
          css.borderBottomColor,
          css.borderLeftColor,
        ],
        radius: css.borderTopLeftRadius,
        shadow: css.boxShadow,
        fontFamily: css.fontFamily,
        fontSize: css.fontSize,
        fontWeight: css.fontWeight,
        lineHeight: css.lineHeight,
        fontReady: document.fonts.check(
          `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
          node.textContent ?? ''
        ),
        opacity: css.opacity,
        stroke: css.stroke,
        strokeWidth: css.strokeWidth,
        fill: css.fill,
        shapes:
          node.localName === 'svg'
            ? [...node.querySelectorAll('path,circle,line,rect,polyline,ellipse,polygon')].map(
                (shape) => ({
                  tag: shape.localName,
                  attrs: Object.fromEntries(
                    ['d', 'cx', 'cy', 'r', 'x1', 'x2', 'y1', 'y2', 'points'].flatMap((key) =>
                      shape.hasAttribute(key) ? [[key, shape.getAttribute(key)]] : []
                    )
                  ),
                })
              )
            : null,
        visible:
          rect.width > 0 &&
          rect.height > 0 &&
          css.visibility === 'visible' &&
          css.display !== 'none',
      };
    };
    const headerRoot = document.querySelector<HTMLElement>('[data-docs-site-header]')!;
    const menu = headerRoot.hasAttribute('data-site-menu-ready')
      ? headerRoot.querySelector('[data-site-menu-button]')
      : headerRoot.querySelector('[data-site-header-fallback-summary]');
    const searchRoot = headerRoot.querySelector<HTMLElement>('site-search')!;
    const searchReady = ['ready', 'retained'].includes(searchRoot.dataset.searchView ?? '');
    const search = searchReady
      ? searchRoot.querySelector('[data-projection-generation-state="active"] [data-open-modal]')
      : searchRoot.querySelector('[data-search-startup-button]');
    const code = document.querySelector<HTMLElement>(
      '#quick-start-cli-help[data-code-shell][data-code-presentation="docs"]'
    );
    if (!code || code !== document.querySelector('[data-site-code-surface="frame"]'))
      throw new Error('Quick Start help must be the real first docs code frame');
    const caption = code.querySelector<HTMLElement>(':scope > [data-code-file-header]');
    if (!caption) throw new Error('Quick Start help must retain its native docs caption');
    const nativePre = code.querySelector('pre')!;
    const codeTextPaint = readCodeTextPaint(code, nativePre);
    const codeText = sample(nativePre)!;
    // ScrollArea adopts the same pre as intrinsic-width content. Its visible
    // paint stays within the native scroll viewport; raw extent is diagnostic.
    Object.assign(codeText, codeTextPaint.paint, {
      visible: codeText.visible && codeTextPaint.paint.width > 0 && codeTextPaint.paint.height > 0,
    });
    const surface = (owner: HTMLElement) => {
      const live = ['ready', 'retained'].includes(owner.dataset.codeSurfaceView ?? '');
      const plane = live
        ? owner.querySelector(':scope > .site-code-surface-mount .site-code-surface-paint')
        : owner;
      return sample(plane, live ? undefined : '::before');
    };
    const identityHost = window as typeof window & { __startupNativeNodes?: Element[] };
    const nativeNodes = [
      code,
      caption,
      nativePre,
      code.querySelector('code')!,
      headerRoot.querySelector('[data-site-header-desktop-navigation] a')!,
    ];
    identityHost.__startupNativeNodes ??= nativeNodes;
    const chrome = {
      nativeNodesPreserved: nativeNodes.every(
        (node, index) => node === identityHost.__startupNativeNodes![index] && node.isConnected
      ),
      menu: sample(menu),
      // Diagnostics only: the visible-owner and every-frame assertions below
      // remain authoritative, including the original fragment route.
      menuPublication: menu
        ? {
            tag: menu.localName,
            ready: headerRoot.hasAttribute('data-site-menu-ready'),
            display: getComputedStyle(menu).display,
            visibility: getComputedStyle(menu).visibility,
            transitionProperty: getComputedStyle(menu).transitionProperty,
            transitionDuration: getComputedStyle(menu).transitionDuration,
            ancestors: (() => {
              const facts = [];
              for (let node: Element | null = menu; node; node = node.parentElement) {
                const css = getComputedStyle(node);
                if (
                  node === menu ||
                  node.hasAttribute('hidden') ||
                  node.hasAttribute('inert') ||
                  node.hasAttribute('data-pui-view-pending') ||
                  css.visibility !== 'visible' ||
                  css.display === 'none'
                )
                  facts.push({
                    tag: node.localName,
                    hidden: node.hasAttribute('hidden'),
                    inert: node.hasAttribute('inert'),
                    pending: node.hasAttribute('data-pui-view-pending'),
                    generation: node.getAttribute('data-projection-generation-state'),
                    display: css.display,
                    visibility: css.visibility,
                  });
              }
              return facts;
            })(),
            transitions: menu
              .getAnimations()
              .flatMap((animation) =>
                animation instanceof CSSTransition
                  ? [{ property: animation.transitionProperty, currentTime: animation.currentTime }]
                  : []
              ),
          }
        : null,
      menuGlyph: sample(menu?.querySelector('.site-header-menu-icon') ?? null),
      search: sample(search),
      searchLabel: sample(search?.querySelector('.site-search-label') ?? null),
      searchShortcut: sample(search?.querySelector('.site-search-shortcut') ?? null),
      searchShortcutText: search?.querySelector('.site-search-shortcut')?.textContent?.trim(),
      searchOverflow: search ? search.scrollWidth - search.clientWidth : null,
      searchGlyph: sample(search?.querySelector('svg') ?? null),
      code: surface(code),
      codeCaption: sample(caption),
      codeText,
      codeTextPaint,
      searchReady,
      searchDisabled:
        search?.getAttribute('aria-disabled') === 'true' ||
        search?.hasAttribute('disabled') === true,
      // Copy and stored Runtime availability are separate command-state
      // transitions; the passive code frame must never wait for either.
      copyReady: !!code.querySelector(
        '[data-site-copy][data-copy-view="ready"] [data-demo-ref="copy-button"]'
      ),
    };
    return {
      chrome,
      geometry: {
        header: { x: header.x, y: header.y, width: header.width, height: header.height },
        title: {
          viewportX: anchor.x,
          viewportY: anchor.y,
          documentX: anchor.x + scrollX,
          documentY: anchor.y + scrollY,
        },
        scroll: { x: scrollX, y: scrollY },
      },
      overflowing,
      values,
      paint: {
        background: paint.backgroundColor,
        borderColor: paint.borderTopColor,
        borderWidth: paint.borderTopWidth,
        borderRadius: paint.borderTopLeftRadius,
      },
      ready: note.dataset.noteSurfaceView,
      runtime: note.dataset.noteSurfaceRuntime,
      fontStatus: document.fonts.status,
      theme: document.documentElement.dataset.theme,
      pageOverflow,
    };
  };
  if (observe) {
    const state = { running: true, frames: [] as ReturnType<typeof read>[] };
    const host = window as typeof window & { __quickStartFrames?: typeof state };
    host.__quickStartFrames = state;
    let previous = '';
    const frame = () => {
      if (!state.running) return;
      const value = read();
      const serialized = JSON.stringify(value);
      if (serialized !== previous) {
        state.frames.push(value);
        previous = serialized;
      }
      requestAnimationFrame(frame);
    };
    frame();
  }
  return read();
}
async function measure(page: Page) {
  return page.evaluate(readPageFrame, { selectors: targets });
}
async function beforeReleaseDeadline<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Pre-module ${label} did not settle within 15s`)),
          15_000
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function captureViewport(
  page: Page,
  file: string,
  clip?: { x: number; y: number; width: number; height: number }
) {
  // Playwright's screenshot convenience method also awaits document.fonts.ready.
  // Chromium's public captureScreenshot captures the real current surface
  // without waiting for the intentionally paused deferred-module document load.
  const session = await page.context().newCDPSession(page);
  try {
    const screenshot = await beforeReleaseDeadline(
      session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false,
        ...(clip ? { clip: { ...clip, scale: 1 } } : {}),
      }),
      'viewport capture'
    );
    await writeFile(file, Buffer.from(screenshot.data, 'base64'));
  } finally {
    await session.detach();
  }
}
async function waitForCapturedFonts(page: Page) {
  // FontFaceSet.ready also waits for document loading. Deferred module requests
  // are intentionally paused here, so that whole-document promise would await
  // this test's own release gate. Load only the already-painted target faces.
  // CSS Font Loading §3: https://drafts.csswg.org/css-font-loading/#fontfaceset-interface
  await beforeReleaseDeadline(
    page.evaluate(async (selectors) => {
      await Promise.all(
        [
          ...Object.values(selectors),
          '[data-search-startup-button]',
          '[data-site-header-fallback-summary]',
          '#quick-start-cli-help[data-code-presentation="docs"] pre',
          '#quick-start-cli-help > [data-code-file-header]',
        ].map((selector) => {
          const owner = document.querySelector<HTMLElement>(selector)!;
          const leaf = owner.querySelector<HTMLElement>('[data-typography-prototype]') ?? owner;
          const css = getComputedStyle(leaf);
          return document.fonts.load(
            `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
            owner.textContent ?? ''
          );
        })
      );
    }, targets),
    'required fonts'
  );
}
async function checkpoint(page: Page, name: string, phase: string) {
  await writeFile(
    path.join(directory, `${name}-progress.json`),
    JSON.stringify({ source, url: page.url(), phase, checkedAt: new Date().toISOString() }, null, 2)
  );
}
async function captureFailure(page: Page, name: string, failure: unknown) {
  const detail: { source: typeof source; failure: string; captureError?: string } = {
    source,
    failure: failure instanceof Error ? (failure.stack ?? failure.message) : String(failure),
  };
  // This cannot depend on the selectors or font/ready conditions that failed.
  try {
    await captureViewport(page, path.join(directory, `${name}-failure.png`));
  } catch (error) {
    detail.captureError = String(error);
  }
  await writeFile(path.join(directory, `${name}-failure.json`), JSON.stringify(detail, null, 2));
}
async function record(page: Page, name: string, context: Record<string, unknown> = {}) {
  const result = await measure(page);
  // The whole document viewport stays visible, including content outside the
  // note; a hidden-page/skeleton workaround cannot satisfy these artifacts.
  await captureViewport(page, path.join(directory, `${name}.png`));
  await writeFile(
    path.join(directory, `${name}.json`),
    JSON.stringify(
      {
        source,
        browser: browser.version(),
        url: page.url(),
        viewport: page.viewportSize(),
        kind: 'same-source stylesheet-ready pre-module versus hydrated',
        ...context,
        result,
      },
      null,
      2
    )
  );
  return result;
}
async function stopFrameTrace(page: Page, name: string) {
  const frames = await page.evaluate(() => {
    const host = window as typeof window & {
      __quickStartFrames?: { running: boolean; frames: ReturnType<typeof readPageFrame>[] };
    };
    const state = host.__quickStartFrames;
    if (!state) return [];
    state.running = false;
    return state.frames;
  });
  await writeFile(
    path.join(directory, `${name}-frame-transitions.json`),
    JSON.stringify({ source, frames }, null, 2)
  );
  return frames;
}
function compare(
  before: Awaited<ReturnType<typeof measure>>,
  after: Awaited<ReturnType<typeof measure>>
) {
  for (const key of Object.keys(targets)) {
    const initial = before.values[key]!;
    const final = after.values[key]!;
    expect(initial.visible, `${key} readable before modules`).toBe(true);
    expect(initial.fontFaceReady, `${key} required font faces ready before modules`).toBe(true);
    expect(final.fontFaceReady, `${key} required font faces ready after modules`).toBe(true);
    expect(final.visible, `${key} readable after modules`).toBe(true);
    expect(final.text, `${key} authored text preserved`).toBe(initial.text);
    for (const coordinate of ['x', 'y', 'width', 'height'] as const)
      expect(
        Math.abs(final[coordinate] - initial[coordinate]),
        `${key}.${coordinate}`
      ).toBeLessThanOrEqual(1);
    if (key === 'stepTitle')
      expect(final.letterSpacing, `${key}.letterSpacing`).toBe(initial.letterSpacing);
    if (!['release', 'note'].includes(key)) {
      for (const property of [
        'fontSize',
        'fontWeight',
        'fontFamily',
        'lineHeight',
        'color',
      ] as const)
        expect(final[property], `${key}.${property}`).toBe(initial[property]);
    }
  }
  expect(
    changedFirstFrameGeometry(before.geometry, after.geometry),
    'header and complete page position remain stable in every frame'
  ).toEqual([]);
  expect(after.chrome.searchShortcutText).toBe(before.chrome.searchShortcutText);
  expect(after.chrome.searchOverflow).toBeLessThanOrEqual(1);
  for (const dimension of ['x', 'y', 'width', 'height'] as const)
    expect(
      Math.abs(
        after.chrome.codeTextPaint.glyphs[dimension] - before.chrome.codeTextPaint.glyphs[dimension]
      ),
      `code text glyphs.${dimension}`
    ).toBeLessThanOrEqual(1);
  expect(
    after.chrome.nativeNodesPreserved,
    'native code and navigation nodes survive every frame'
  ).toBe(true);
  for (const key of [
    'menu',
    'menuGlyph',
    'search',
    'searchGlyph',
    'searchLabel',
    'searchShortcut',
    'code',
    'codeCaption',
    'codeText',
  ] as const) {
    const initial = before.chrome[key];
    const next = after.chrome[key];
    expect(initial, `${key} SSR owner exists`).not.toBeNull();
    expect(next, `${key} every-frame painted owner exists`).not.toBeNull();
    if (!initial || !next) continue;
    // Existing compact layout omits textual labels in both states. Keep its
    // policy stable; the command and glyph must remain visible.
    if (key === 'searchLabel' || key === 'searchShortcut')
      expect(next.visible, `${key} responsive visibility`).toBe(initial.visible);
    else {
      expect(initial.visible, `${key} SSR paint visible`).toBe(true);
      expect(next.visible, `${key} remains visible`).toBe(true);
    }
    for (const dimension of ['x', 'y', 'width', 'height'] as const)
      expect(
        Math.abs(next[dimension] - initial[dimension]),
        `${key}.${dimension}`
      ).toBeLessThanOrEqual(1);
    for (const property of [
      'background',
      'color',
      'borders',
      'borderColors',
      'radius',
      'shadow',
    ] as const)
      expect(next[property], `${key}.${property}`).toEqual(initial[property]);
    if (key === 'searchGlyph')
      for (const property of ['stroke', 'strokeWidth', 'fill', 'shapes'] as const)
        expect(next[property], `${key}.${property}`).toEqual(initial[property]);
    // Passive planes contain no text. Compare fonts for actual labels, native caption and code.
    if (['search', 'searchLabel', 'searchShortcut', 'codeCaption', 'codeText'].includes(key)) {
      for (const property of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight'] as const)
        expect(next[property], `${key}.${property}`).toEqual(initial[property]);
      expect(initial.fontReady, `${key} initial actual font`).toBe(true);
      expect(next.fontReady, `${key} every-frame actual font`).toBe(true);
    }
    if (key === 'search') {
      expect(before.chrome.searchDisabled, 'SSR Search honestly unavailable').toBe(true);
      expect(initial.opacity, 'public disabled Button recipe').toBe('0.5');
      expect(next.opacity, 'only public disabled-to-ready opacity exception').toBe(
        after.chrome.searchDisabled ? '0.5' : '1'
      );
    } else expect(next.opacity, `${key}.opacity`).toBe(initial.opacity);
  }
  expect(after.paint).toEqual(before.paint);
  expect(before.pageOverflow).toBeLessThanOrEqual(1);
  expect(after.pageOverflow, JSON.stringify(after.overflowing)).toBeLessThanOrEqual(1);
}

const conditions = [
  { width: 1280, height: 1000, colorScheme: 'light' as const },
  { width: 390, height: 1000, colorScheme: 'dark' as const },
];
describe('quick-start first-frame continuity', () => {
  const journeys = [
    ...RUNTIMES.flatMap((runtime) =>
      conditions.map((condition) => ({
        runtime,
        condition,
        locale: 'zh-cn',
        platform: 'default',
        userAgent: undefined as string | undefined,
      }))
    ),
    ...['zh-cn', 'en'].flatMap((locale) =>
      [320, 390, 1280].map((width) => ({
        runtime: 'react' as const,
        condition: { width, height: 1000, colorScheme: 'light' as const },
        locale,
        platform: 'apple',
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      }))
    ),
  ];
  for (const { runtime, condition, locale, platform, userAgent } of journeys) {
    it(`${runtime} ${locale} ${platform} ${condition.width} ${condition.colorScheme}: readable first paint, cold hydration and refresh`, async () => {
      const context = await browser.newContext({
        viewport: condition,
        colorScheme: condition.colorScheme,
        userAgent,
      });
      const page = await context.newPage();
      const errors: string[] = [];
      const consoleErrors: Array<{ at: number; text: string; location: unknown }> = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && consoleErrors.length < 32)
          consoleErrors.push({
            at: Date.now(),
            text: message.text(),
            location: message.location(),
          });
      });
      await page.addInitScript(
        ({ runtime, key }) => {
          localStorage.setItem(key, runtime);
        },
        { runtime, key: PREFERRED_ADAPTER_KEY }
      );
      try {
        for (const navigation of ['cold', 'refresh'] as const) {
          let release!: () => void;
          const scripts = new Promise<void>((resolve) => {
            release = resolve;
          });
          // Delay only executable modules, never HTML/CSS/fonts. This exposes
          // the actual shipped SSR surface rather than a reconstructed fixture.
          await page.route('**/*', async (request) => {
            if (request.request().resourceType() === 'script') await scripts;
            await request.continue();
          });
          const loading =
            navigation === 'cold'
              ? page.goto(`${baseUrl}/${locale}/start-here/quick-start/#_top`, {
                  waitUntil: 'commit',
                })
              : page.reload({ waitUntil: 'commit' });
          const prefix = `${runtime}-${condition.width}-${condition.colorScheme}-${navigation}${platform === 'apple' ? `-apple-${locale}` : ''}`;
          try {
            await checkpoint(page, prefix, 'navigation-commit');
            await loading;
            await checkpoint(page, prefix, 'native-content');
            await page.locator(targets.noteBody).waitFor({ state: 'visible' });
            await checkpoint(page, prefix, 'native-styles');
            await page.waitForFunction(() => {
              const title = document.querySelector('h1[data-site-typography="h1"]');
              return (
                title &&
                getComputedStyle(title).fontSize === '30px' &&
                document.styleSheets.length > 0
              );
            });
            await checkpoint(page, prefix, 'target-font-faces');
            await waitForCapturedFonts(page);
            await checkpoint(page, prefix, 'first-frame-capture');
            const before = await record(page, `${prefix}-first-frame`);
            expect(before.ready).toBeUndefined();
            await page.evaluate(readPageFrame, { selectors: targets, observe: true });
            release();
            await checkpoint(page, prefix, 'hydration');
            await page.waitForFunction(
              (runtime) => {
                const note = document.querySelector<HTMLElement>('.starlight-aside--note');
                const code = document.querySelector<HTMLElement>(
                  '#quick-start-cli-help[data-code-shell][data-code-presentation="docs"]'
                );
                return (
                  note?.dataset.noteSurfaceView === 'ready' &&
                  document.querySelector('site-search')?.getAttribute('data-search-view') ===
                    'ready' &&
                  code === document.querySelector('[data-site-code-surface="frame"]') &&
                  code?.getAttribute('data-code-surface-view') === 'ready' &&
                  !!code.querySelector(':scope > [data-code-file-header]') &&
                  note.dataset.noteSurfaceRuntime === runtime &&
                  document
                    .querySelector('.doc-stage-notice__title')
                    ?.getAttribute('data-typography-runtime') === runtime
                );
              },
              runtime,
              { timeout: 45_000 }
            );
            await page.evaluate(async () => {
              await document.fonts.ready;
              await new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
              );
            });
            const after = await record(page, `${prefix}-hydrated`);
            const frames = await stopFrameTrace(page, prefix);
            expect(
              frames.length,
              'at least one real pre-release frame was observed'
            ).toBeGreaterThan(0);
            compare(before, after);
            for (const frame of frames) compare(before, frame);
            expect(errors).toEqual([]);
            await checkpoint(page, prefix, 'passed');
            if (navigation === 'refresh' && runtime === 'react' && platform === 'default') {
              // Additional component evidence after every original first-frame
              // assertion and trace. Never substitute this for the page-top shots
              // or the full CodeExample browser acceptance matrix.
              const example = page.locator('[data-code-example]').first();
              await example.scrollIntoViewIfNeeded();
              await example
                .locator('[data-code-example-tablist="host"] [role="tab"]')
                .last()
                .waitFor();
              await example
                .locator(
                  '[data-code-host-panel]:visible [data-copy-view="ready"] [data-demo-ref="copy-button"]'
                )
                .first()
                .waitFor({ state: 'visible' });
              const componentPrefix = `${prefix}-code-example`;
              await writeFile(
                path.join(directory, `${componentPrefix}.json`),
                JSON.stringify(
                  {
                    ...source,
                    url: page.url(),
                    viewport: page.viewportSize(),
                    colorScheme: condition.colorScheme,
                    contentHost: 'react',
                    copyRuntime: runtime,
                    chromeRuntime: 'wc',
                    stage: 'additional-post-first-frame-component-diagnostic',
                    fullCodeExampleAcceptance: false,
                  },
                  null,
                  2
                )
              );
              await captureViewport(page, path.join(directory, `${componentPrefix}.png`));
              const init = page.locator('[data-cli-init-output]');
              const generatedBrowser = init.locator(
                '[data-cli-init-tabs][data-cli-init-tabs-init="1"]'
              );
              await generatedBrowser.waitFor();
              // The native fallback remains in the DOM after real Tabs publish.
              // Follow the one accessible file tablist, keeping strict ownership.
              const generatedFileTabs = generatedBrowser.getByRole('tablist');
              expect(await generatedFileTabs.count()).toBe(1);
              expect(await generatedFileTabs.getAttribute('data-code-example-tablist')).toBe(
                'file'
              );
              await init.scrollIntoViewIfNeeded();
              await writeFile(
                path.join(directory, `${prefix}-cli-init.json`),
                JSON.stringify(
                  {
                    ...source,
                    url: page.url(),
                    viewport: page.viewportSize(),
                    colorScheme: condition.colorScheme,
                    cliVersion: await init.getAttribute('data-cli-version'),
                    stage: 'additional-cli-init-diagnostic',
                    fullCodeExampleAcceptance: false,
                  },
                  null,
                  2
                )
              );
              await captureViewport(page, path.join(directory, `${prefix}-cli-init.png`));
              const initCommand = page.locator('#quick-start-init-command');
              await initCommand.evaluate((node) => node.scrollIntoView({ block: 'center' }));
              await writeFile(
                path.join(directory, `${prefix}-cli-init-command.json`),
                JSON.stringify(
                  {
                    ...source,
                    url: page.url(),
                    viewport: page.viewportSize(),
                    colorScheme: condition.colorScheme,
                    stage: 'additional-cli-init-command-diagnostic',
                    fullCodeExampleAcceptance: false,
                  },
                  null,
                  2
                )
              );
              await captureViewport(page, path.join(directory, `${prefix}-cli-init-command.png`));
              for (const [filePath, label] of [
                ['proto-ui/config.json', 'config'],
                ['src/styles/proto-ui-style.css', 'style'],
              ] as const) {
                const item = generatedFileTabs.locator(
                  `[role="tab"][data-cli-file-path="${filePath}"]`
                );
                expect(await item.count()).toBe(1);
                await item.click();
                const detail = generatedBrowser.locator('[data-cli-file-panel]:visible');
                expect(await detail.locator('[data-code-file-title]').textContent()).toBe(filePath);
                await detail
                  .locator('[data-copy-view="ready"] [data-demo-ref="copy-button"]')
                  .waitFor({ state: 'visible' });
                const capturePosition = await generatedBrowser.evaluate(async (node) => {
                  const headerBottom = () =>
                    Math.max(
                      0,
                      ...[...document.querySelectorAll('header')].map((header) => {
                        const rect = header.getBoundingClientRect();
                        return rect.top <= 1 && rect.bottom > 0 ? rect.bottom : 0;
                      })
                    );
                  window.scrollBy({
                    top: node.getBoundingClientRect().top - headerBottom() - 16,
                    behavior: 'instant',
                  });
                  await new Promise(requestAnimationFrame);
                  await new Promise(requestAnimationFrame);
                  const rect = node.getBoundingClientRect();
                  const clip = {
                    x: Math.max(0, rect.left),
                    y: Math.max(0, rect.top),
                    width: Math.min(innerWidth, rect.right) - Math.max(0, rect.left),
                    height: Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top),
                  };
                  return {
                    top: rect.top,
                    headerBottom: headerBottom(),
                    bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                    clip: { ...clip, x: clip.x + scrollX, y: clip.y + scrollY },
                    clipCoordinates: 'page',
                    scroll: { x: scrollX, y: scrollY },
                    partial: clip.width < rect.width || clip.height < rect.height,
                    viewportHeight: innerHeight,
                  };
                });
                expect(capturePosition.top).toBeGreaterThanOrEqual(capturePosition.headerBottom);

                const content = await detail.locator('code').getAttribute('data-raw-code');
                await writeFile(
                  path.join(directory, `${prefix}-cli-init-${label}.json`),
                  JSON.stringify(
                    {
                      ...source,
                      url: page.url(),
                      viewport: page.viewportSize(),
                      colorScheme: condition.colorScheme,
                      file: filePath,
                      captureKind: 'visible-file-browser-region',
                      capturePosition,
                      sourceSha256: createHash('sha256')
                        .update(content ?? '')
                        .digest('hex'),
                      stage: 'additional-generated-file-diagnostic',
                      fullCodeExampleAcceptance: false,
                    },
                    null,
                    2
                  )
                );
                await writeFile(
                  path.join(directory, `${prefix}-cli-init-${label}-viewport.json`),
                  JSON.stringify(
                    {
                      ...source,
                      url: page.url(),
                      viewport: page.viewportSize(),
                      colorScheme: condition.colorScheme,
                      file: filePath,
                      sourceSha256: createHash('sha256')
                        .update(content ?? '')
                        .digest('hex'),
                      captureKind: 'viewport',
                      capturePosition,
                      stage: 'additional-generated-file-viewport-diagnostic',
                      fullCodeExampleAcceptance: false,
                    },
                    null,
                    2
                  )
                );
                await captureViewport(
                  page,
                  path.join(directory, `${prefix}-cli-init-${label}-viewport.png`)
                );
                // Element screenshots can recenter an oversized element beneath the fixed header.
                // Capture only the actual visible intersection, alongside the unmodified viewport.
                await captureViewport(
                  page,
                  path.join(directory, `${prefix}-cli-init-${label}.png`),
                  {
                    x: capturePosition.clip.x - capturePosition.scroll.x,
                    y: capturePosition.clip.y - capturePosition.scroll.y,
                    width: capturePosition.clip.width,
                    height: capturePosition.clip.height,
                  }
                );
                const capturePositionAfter = await generatedBrowser.evaluate((node) => ({
                  top: node.getBoundingClientRect().top,
                  headerBottom: Math.max(
                    0,
                    ...[...document.querySelectorAll('header')].map((header) => {
                      const rect = header.getBoundingClientRect();
                      return rect.top <= 1 && rect.bottom > 0 ? rect.bottom : 0;
                    })
                  ),
                }));
                await writeFile(
                  path.join(directory, `${prefix}-cli-init-${label}-position-after.json`),
                  JSON.stringify(
                    {
                      ...source,
                      file: filePath,
                      capturePositionAfter,
                      stage: 'after-file-browser-region-capture',
                    },
                    null,
                    2
                  )
                );
                expect(capturePositionAfter.top).toBeGreaterThanOrEqual(
                  capturePositionAfter.headerBottom
                );
              }
              const directoryCode = generatedBrowser.locator('[data-code-file-panel]:visible');
              await directoryCode.evaluate((node) => node.scrollIntoView({ block: 'center' }));
              const scroll = await directoryCode.locator('pre').evaluate((node) => {
                node.scrollLeft = node.scrollWidth;
                return {
                  left: node.scrollLeft,
                  maximum: node.scrollWidth - node.clientWidth,
                  clientWidth: node.clientWidth,
                  scrollWidth: node.scrollWidth,
                };
              });
              await writeFile(
                path.join(directory, `${prefix}-cli-init-scroll-end.json`),
                JSON.stringify(
                  {
                    ...source,
                    url: page.url(),
                    viewport: page.viewportSize(),
                    colorScheme: condition.colorScheme,
                    scroll,
                    stage: 'additional-generated-source-scroll-diagnostic',
                    file: await directoryCode.locator('[data-code-file-title]').textContent(),
                    fullCodeExampleAcceptance: false,
                  },
                  null,
                  2
                )
              );
              await captureViewport(
                page,
                path.join(directory, `${prefix}-cli-init-scroll-end.png`)
              );
              expect(Math.abs(scroll.left - scroll.maximum)).toBeLessThanOrEqual(1);
            }
          } catch (error) {
            await captureFailure(page, prefix, error);
            throw error;
          } finally {
            release();
            // Preserve collected transitions even when readiness or geometry fails.
            try {
              await stopFrameTrace(page, prefix);
            } finally {
              await writeFile(
                path.join(directory, `${prefix}-console-errors.json`),
                JSON.stringify({ source, errors, consoleErrors }, null, 2)
              );
              await page.unrouteAll({ behavior: 'wait' });
            }
          }
        }
      } finally {
        await context.close();
      }
    }, 150_000);
  }
  for (const focusOwner of ['menu', 'content-link'] as const)
    for (const phase of ['early-native', 'settled-runtime'] as const)
      it(`React ${phase}: ${focusOwner} ownership at the actual navigation/upgrade boundary`, async () => {
        const context = await browser.newContext({ viewport: conditions[0] });
        const page = await context.newPage();
        await page.addInitScript(
          (key) => localStorage.setItem(key, 'react'),
          PREFERRED_ADAPTER_KEY
        );
        const heldRuntimeRequests: string[] = [];
        await page.addInitScript(() => {
          (window as any).__ownershipInput = [];
          for (const type of ['keydown', 'pointerdown'])
            document.addEventListener(
              type,
              (event) => {
                (window as any).__ownershipInput.push({
                  type: event.type,
                  trusted: event.isTrusted,
                  key: event instanceof KeyboardEvent ? event.key : null,
                  shift: event instanceof KeyboardEvent ? event.shiftKey : null,
                });
              },
              true
            );
        });
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route('**/*', async (request) => {
          if (
            request.request().resourceType() === 'script' &&
            (phase === 'early-native' || isQuickStartReactRuntime(request.request().url()))
          ) {
            heldRuntimeRequests.push(request.request().url());
            await gate;
          }
          await request.continue();
        });
        try {
          await page.goto(`${baseUrl}${route}`, { waitUntil: 'commit' });
          if (phase === 'settled-runtime') {
            await page.waitForLoadState('domcontentloaded');
            await page.waitForFunction(
              () => location.hash === '#_top' && document.querySelector(':target')?.id === '_top'
            );
            // Native fragment navigation places the sequential starting point at
            // the heading. A real pointer click on empty Header padding places it
            // back in the Header, then only trusted forward Tab acquires the owner.
            // This is explicitly mixed pointer/keyboard input, not keyboard-only.
            const header = page.locator('[data-docs-site-header]');
            const point = await header.evaluate((element) => {
              const r = element.getBoundingClientRect();
              return { x: r.left + 1, y: r.top + 1 };
            });
            await page.evaluate(({ x, y }) => {
              const hit = document.elementFromPoint(x, y);
              if (
                !hit?.closest('[data-docs-site-header]') ||
                hit.closest('a,button,summary,input,select,[tabindex]')
              )
                throw new Error('Header pointer starting point must be non-interactive padding');
            }, point);
            await page.mouse.click(point.x, point.y);
            const target =
              focusOwner === 'menu'
                ? '[data-site-menu-button]'
                : '[data-site-header-desktop-navigation] a';
            let acquired = false;
            for (let step = 0; step < 8; step++) {
              await page.keyboard.press('Tab');
              acquired = await page.evaluate(
                (selector) => document.activeElement === document.querySelector(selector),
                target
              );
              if (acquired) break;
            }
            expect(acquired, 'trusted forward Tab reaches the actual Header owner').toBe(true);
          }
          await page
            .locator('#quick-start-cli-help[data-code-presentation="docs"] pre')
            .first()
            .waitFor();
          await page.evaluate(
            ({ focusOwner, phase }) => {
              const code = document.querySelector(
                '#quick-start-cli-help[data-code-presentation="docs"] pre'
              ) as HTMLElement;
              if (
                !code ||
                code.closest('[data-site-code-surface="frame"]') !==
                  document.querySelector('[data-site-code-surface="frame"]')
              )
                throw new Error(
                  'Ownership selection must use the first Quick Start help code frame'
                );
              const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
              let text = walker.nextNode()!;
              while (text && !text.textContent?.trim()) text = walker.nextNode()!;
              const range = document.createRange();
              range.selectNodeContents(text);
              const selection = getSelection()!;
              selection.removeAllRanges();
              selection.addRange(range);
              const target =
                focusOwner === 'menu'
                  ? (document.querySelector(
                      phase === 'early-native'
                        ? '[data-site-header-fallback-summary]'
                        : '[data-site-menu-button]'
                    ) as HTMLElement)
                  : (document.querySelector(
                      '[data-site-header-desktop-navigation] a'
                    ) as HTMLElement);
              if (phase === 'early-native') target.focus({ preventScroll: true });
              else if (document.activeElement !== target)
                throw new Error('Range setup displaced keyboard focus');
              const describe = (node: Node | null, includePaint = true) => {
                const element = node instanceof Element ? node : node?.parentElement;
                return element
                  ? {
                      tag: element.localName,
                      id: element.id,
                      connected: element.isConnected,
                      ancestors: !includePaint
                        ? undefined
                        : (() => {
                            const facts = [];
                            for (
                              let node: Element | null = element;
                              node;
                              node = node.parentElement
                            ) {
                              const css = getComputedStyle(node);
                              if (
                                node === element ||
                                node.hasAttribute('hidden') ||
                                node.hasAttribute('inert') ||
                                node.hasAttribute('data-pui-view-pending') ||
                                css.visibility !== 'visible' ||
                                css.display === 'none'
                              )
                                facts.push({
                                  tag: node.localName,
                                  hidden: node.hasAttribute('hidden'),
                                  inert: node.hasAttribute('inert'),
                                  pending: node.hasAttribute('data-pui-view-pending'),
                                  generation: node.getAttribute('data-projection-generation-state'),
                                  display: css.display,
                                  visibility: css.visibility,
                                });
                            }
                            return facts;
                          })(),
                      attributes: Object.fromEntries(
                        [...element.attributes]
                          .filter((attribute) =>
                            /^(?:data-site|data-typography|tabindex|href|hidden|inert)/.test(
                              attribute.name
                            )
                          )
                          .map((attribute) => [attribute.name, attribute.value])
                      ),
                    }
                  : null;
              };
              const trace: unknown[] = [];
              const observe = (kind: string, details: Record<string, unknown> = {}) => {
                if (trace.length < 160)
                  trace.push({
                    kind,
                    at: performance.now(),
                    readyState: document.readyState,
                    hash: location.hash,
                    fragmentTarget: document.querySelector(':target')?.id ?? null,
                    applicationOwnership: {
                      focused:
                        focusOwner === 'menu'
                          ? document.activeElement?.hasAttribute('data-site-menu-button')
                          : document.activeElement === target,
                      codeSame:
                        document.querySelector(
                          '#quick-start-cli-help[data-code-presentation="docs"] pre'
                        ) === code,
                      textRetained: text.isConnected && code.contains(text),
                      selectionSame:
                        selection.anchorNode === text &&
                        selection.anchorOffset === 0 &&
                        selection.focusNode === text &&
                        selection.focusOffset === text.textContent?.length &&
                        selection.toString() === text.textContent,
                    },
                    menuReady: document
                      .querySelector('[data-docs-site-header]')
                      ?.hasAttribute('data-site-menu-ready'),
                    active: describe(document.activeElement, !kind.endsWith('-call')),
                    ...details,
                  });
              };
              for (const kind of ['focusin', 'focusout', 'selectionchange'])
                document.addEventListener(
                  kind,
                  (event) =>
                    observe(kind, {
                      target: describe(event.target as Node),
                      relatedTarget: describe((event as FocusEvent).relatedTarget as Node | null),
                      stack: event.type === 'selectionchange' ? undefined : new Error().stack,
                    }),
                  true
                );
              // focus-method-observation-start
              for (const method of ['focus', 'blur'] as const) {
                const original = HTMLElement.prototype[method];
                HTMLElement.prototype[method] = function (this: HTMLElement, ...args: any[]) {
                  // Observing must never turn a native return/throw into another
                  // outcome, including a borrowed method with an invalid receiver.
                  try {
                    observe(`${method}-call`, {
                      target:
                        this instanceof HTMLElement ? { tag: this.localName, id: this.id } : null,
                      stack: new Error().stack,
                    });
                  } catch {
                    /* Diagnostic failure cannot interfere with native behavior. */
                  }
                  return Reflect.apply(original, this, args);
                };
              }
              // focus-method-observation-end
              for (const kind of ['DOMContentLoaded', 'astro:page-load'])
                document.addEventListener(kind, () => observe(kind), { once: true });
              for (const kind of ['load', 'pageshow', 'hashchange'])
                window.addEventListener(kind, () => observe(kind));
              const originalSet = selection.setBaseAndExtent;
              selection.setBaseAndExtent = function (...args) {
                observe('selection-write-before', { stack: new Error().stack });
                try {
                  return Reflect.apply(originalSet, this, args);
                } finally {
                  observe('selection-write-after');
                }
              };
              observe('before-release');
              (window as any).__startupOwnership = {
                trace,
                describe,
                observe,
                initialFocusCorrect: document.activeElement === target,
                code,
                text,
                focus: document.activeElement,
                anchor: selection.anchorNode,
                offset: selection.anchorOffset,
                extent: selection.focusNode,
                extentOffset: selection.focusOffset,
                selected: selection.toString(),
              };
            },
            { focusOwner, phase }
          );
          const initial = await page.evaluate((phase) => {
            const saved = (window as any).__startupOwnership;
            const selection = getSelection()!;
            return {
              phase,
              hash: location.hash,
              fragmentTarget: document.querySelector(':target')?.id ?? null,
              menuEnhanced: document
                .querySelector('[data-docs-site-header]')
                ?.hasAttribute('data-site-menu-ready'),
              codeEnhanced: !!document.querySelector('[data-code-surface-view="ready"]'),
              typographyEnhanced: !!document.querySelector('[data-typography-runtime]'),
              input: (window as any).__ownershipInput,
              focused: saved.initialFocusCorrect && document.activeElement === saved.focus,
              focus: saved.describe(document.activeElement),
              selectionNonempty: selection.toString().trim().length > 0,
              selectionSame:
                selection.anchorNode === saved.anchor &&
                selection.anchorOffset === saved.offset &&
                selection.focusNode === saved.extent &&
                selection.focusOffset === saved.extentOffset &&
                selection.toString() === saved.selected,
              selection: {
                text: selection.toString(),
                rangeCount: selection.rangeCount,
                anchor: saved.describe(selection.anchorNode),
                anchorOffset: selection.anchorOffset,
                extent: saved.describe(selection.focusNode),
                focusOffset: selection.focusOffset,
              },
            };
          }, phase);
          await writeFile(
            path.join(directory, `react-${focusOwner}-${phase}-ownership-initial.json`),
            JSON.stringify({ source, initial, heldRuntimeRequests }, null, 2)
          );
          await captureViewport(
            page,
            path.join(directory, `react-${focusOwner}-${phase}-ownership-before.png`)
          );
          // Preconditions must succeed before gated scripts resume. A fixture's own
          // selection/focus setup failure must not be attributed to hydration.
          expect(initial.focused, 'native focus acquired before script release').toBe(true);
          expect(
            initial.selectionNonempty,
            'native code selection acquired before script release'
          ).toBe(true);
          expect(initial.selectionSame, 'native selection retained before script release').toBe(
            true
          );
          expect(initial.hash).toBe('#_top');
          expect(
            heldRuntimeRequests.length,
            'the declared gate really holds a request'
          ).toBeGreaterThan(0);
          if (phase === 'settled-runtime') {
            expect(initial.fragmentTarget).toBe('_top');
            expect(initial.menuEnhanced).toBe(true); // eager Header is covered by early-native
            expect(initial.codeEnhanced).toBe(false);
            expect(initial.typographyEnhanced).toBe(false);
            expect(
              initial.input.some(
                (event: any) =>
                  event.type === 'keydown' && event.key === 'Tab' && event.trusted && !event.shift
              )
            ).toBe(true);
            expect(heldRuntimeRequests.every(isQuickStartReactRuntime)).toBe(true);
          } else expect(initial.fragmentTarget).toBeNull();
          release();
          await page.waitForFunction(quickStartOwnershipReady);
          await page.waitForLoadState('load');
          const facts = await page.evaluate((focusOwner) => {
            const saved = (window as any).__startupOwnership;
            const selection = getSelection()!;
            return {
              initialSelectionNonempty: saved.selected.trim().length > 0,
              codeSame:
                document.querySelector(
                  '#quick-start-cli-help[data-code-presentation="docs"] pre'
                ) === saved.code,
              textRetained: saved.text.isConnected && saved.code.contains(saved.text),
              selectionSame:
                selection.anchorNode === saved.anchor &&
                selection.anchorOffset === saved.offset &&
                selection.focusNode === saved.extent &&
                selection.focusOffset === saved.extentOffset &&
                selection.toString() === saved.selected,
              focused:
                focusOwner === 'menu'
                  ? document.activeElement?.hasAttribute('data-site-menu-button')
                  : document.activeElement === saved.focus,
            };
          }, focusOwner);
          const diagnostics = await page.evaluate(() => {
            const saved = (window as any).__startupOwnership;
            saved.observe('after-upgrade');
            const typography = document.querySelector('.doc-stage-notice__title');
            return {
              typography: {
                owner: typography?.getAttribute('data-typography-owner'),
                runtime: typography?.getAttribute('data-typography-runtime'),
                generation: typography?.getAttribute('data-typography-generation'),
              },
              initialFocusCorrect: saved.initialFocusCorrect,
              originalFocus: saved.describe(saved.focus),
              actualFocus: saved.describe(document.activeElement),
              trace: saved.trace,
            };
          });
          // Persist failures before the strict assertion: identity and retained
          // selection alone cannot establish that no intermediate blur occurred.
          await writeFile(
            path.join(directory, `react-${focusOwner}-${phase}-ownership.json`),
            JSON.stringify(
              {
                source,
                phase,
                facts,
                diagnostics,
                endToEndEarlyInputDebt:
                  phase === 'early-native'
                    ? {
                        passed: facts.focused,
                        boundary: 'pending initial native fragment navigation',
                        productFixClaimed: false,
                      }
                    : null,
              },
              null,
              2
            )
          );
          await captureViewport(
            page,
            path.join(directory, `react-${focusOwner}-${phase}-ownership-after.png`)
          );
          expect(diagnostics.initialFocusCorrect).toBe(true);
          if (phase === 'early-native') {
            expect(
              earlyOwnershipBoundaryIsNative(diagnostics.trace, focusOwner),
              'only the observed native fragment boundary may explain early focus loss'
            ).toBe(true);
            // Retain the original red endpoint as explicit native experience debt.
            // This arm proves application handoff at DCL, not end-to-end focus retention.
            expect(facts.focused, 'pending native fragment still takes focus').toBe(false);
          }
          if (phase === 'settled-runtime') {
            expect(facts.focused).toBe(true);
            expect(diagnostics.trace.filter((event: any) => event.kind === 'focusout')).toEqual([]);
          }
          expect(facts).toEqual({
            initialSelectionNonempty: true,
            codeSame: true,
            textRetained: true,
            selectionSame: true,
            ...(phase === 'settled-runtime' ? { focused: true } : { focused: false }),
          });
        } catch (error) {
          const name = `react-${focusOwner}-${phase}-ownership`;
          await captureFailure(page, name, error);
          try {
            const trace = await page.evaluate(
              () => (window as any).__startupOwnership?.trace ?? []
            );
            await writeFile(
              path.join(directory, `${name}-trace.json`),
              JSON.stringify({ source, trace }, null, 2)
            );
          } catch {
            /* Keep the original test failure if diagnostic collection fails. */
          }
          throw error;
        } finally {
          release();
          await page.unrouteAll({ behavior: 'wait' });
          await context.close();
        }
      }, 90_000);
  for (const condition of conditions)
    it(`no JavaScript ${condition.width}, system ${condition.colorScheme}: SSR dark note and text remain readable`, async () => {
      const context = await browser.newContext({
        javaScriptEnabled: false,
        viewport: condition,
        colorScheme: condition.colorScheme,
      });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}${route}`);
        // Starlight's shipped HTML is data-theme=dark. The system preference
        // only changes it through the inline provider, which is disabled here.
        // Keep the historical filename, but label it as a requested preference,
        // never as proof of rendered light coverage.
        const name = `no-javascript-${condition.width}-${condition.colorScheme}`;
        const reading = await page.evaluate(() => {
          const rect = (selector: string) => {
            const value = document.querySelector(selector)!.getBoundingClientRect();
            return { x: value.x, y: value.y, right: value.right, bottom: value.bottom };
          };
          return {
            fragmentTarget: document.querySelector(':target')?.id ?? null,
            title: rect('h1[data-site-typography="h1"]'),
            note: rect('.starlight-aside--note'),
            viewport: { width: innerWidth, height: innerHeight },
          };
        });
        const actualTheme = await page.locator('html').getAttribute('data-theme');
        const context = {
          kind: 'shipped no-JavaScript SSR, initial fragment reading viewport',
          requestedColorScheme: condition.colorScheme,
          actualTheme,
          themeCoverage: { dark: actualTheme === 'dark', light: actualTheme === 'light' },
          themeLimitation:
            'The shipped SSR is fixed dark; a light system preference cannot run the theme provider without JavaScript.',
          initialFragmentReading: reading,
        };
        const result = await record(page, name, context);
        expect(result.theme, 'actual no-JS theme, independent of requested system preference').toBe(
          'dark'
        );
        expect(reading.fragmentTarget).toBe('_top');
        for (const key of ['title', 'note'] as const) {
          expect(reading[key].x, `${key} inside the reading viewport`).toBeGreaterThanOrEqual(0);
          expect(reading[key].y, `${key} inside the reading viewport`).toBeGreaterThanOrEqual(0);
          expect(reading[key].right).toBeLessThanOrEqual(reading.viewport.width);
          expect(reading[key].bottom).toBeLessThanOrEqual(reading.viewport.height);
        }
        for (const value of Object.values(result.values)) expect(value.visible).toBe(true);
        expect(result.paint.borderWidth).toBe('1px');
        for (const key of [
          'menu',
          'menuGlyph',
          'search',
          'searchGlyph',
          'code',
          'codeCaption',
          'codeText',
        ] as const)
          expect(result.chrome[key]?.visible, `${key} no-JS visible`).toBe(true);
        expect(result.chrome.searchDisabled).toBe(true);
        expect(result.chrome.code?.background).not.toBe('rgba(0, 0, 0, 0)');
        expect(await page.locator('[data-search-startup-button]').isDisabled()).toBe(true);
        expect(result.ready).toBeUndefined();
        expect(result.pageOverflow).toBeLessThanOrEqual(1);
        // Fragment navigation legitimately leaves the long no-JS directory
        // above the article. Capture the real document start separately rather
        // than claiming off-screen header controls were in the reading image.
        await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
        const top = await record(page, `${name}-document-top`, {
          ...context,
          kind: 'shipped no-JavaScript SSR, explicit document-start viewport',
        });
        expect(top.geometry.scroll.y).toBe(0);
        for (const key of ['menu', 'search'] as const) {
          expect(top.chrome[key]!.y).toBeGreaterThanOrEqual(0);
          expect(top.chrome[key]!.y + top.chrome[key]!.height).toBeLessThanOrEqual(
            condition.height
          );
        }
        const summary = page.locator('[data-site-header-fallback-summary]');
        expect(await summary.isVisible()).toBe(true);
        expect(
          await page.locator('[data-site-header-panel] [data-site-header-preferences]').count()
        ).toBe(1);
        await summary.click();
        expect(await page.locator('[data-site-header-preferences]').isVisible()).toBe(true);
        await record(page, `${name}-menu-open`, {
          ...context,
          kind: 'shipped no-JavaScript SSR, native details menu opened',
        });
      } finally {
        await context.close();
      }
    }, 60_000);
});
