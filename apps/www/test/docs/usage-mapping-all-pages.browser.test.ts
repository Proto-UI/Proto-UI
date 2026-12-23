// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PROTOTYPE_USAGE_PAGE_DATA } from '../../src/components/prototype-usage-page-data';
import type { PrototypeUsagePageSpec } from '../../src/components/code-example-types';
import { launchBrowser, startServer, stopServer } from '../helpers/browser-harness';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const specs = PROTOTYPE_USAGE_PAGE_DATA as unknown as Record<string, PrototypeUsagePageSpec>;

const HOST_CASES = [
  {
    host: 'wc',
    tabLabel: 'Web Components',
    appPattern: /proto-ui\/components\/wc['"]|@proto\.ui\/adapter-web-component['"]/,
  },
  {
    host: 'react',
    tabLabel: 'React',
    appPattern: /proto-ui\/components\/react['"]|@proto\.ui\/adapter-react['"]/,
  },
  {
    host: 'vue',
    tabLabel: 'Vue',
    appPattern: /proto-ui\/components\/vue['"]|@proto\.ui\/adapter-vue['"]/,
  },
  {
    host: 'vue2',
    tabLabel: 'Vue 2',
    appPattern: /proto-ui\/components\/vue2['"]|@proto\.ui\/adapter-vue2['"]/,
  },
] as const;

let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer('/zh-cn/start-here/quick-start/');
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

type PageErrorRecord = { message: string; stack: string; pageUrl: string };

/** Upstream Starlight starlight-toc.ts getElementHeading recursion — reproduced identically on clean 450444e8. */
function unexpectedPageErrors(errors: readonly PageErrorRecord[]): PageErrorRecord[] {
  return errors.filter((err) => {
    if (err.message !== 'Maximum call stack size exceeded') return true;
    if (err.stack.includes('starlight-toc') || err.stack.includes('getElementHeading'))
      return false;
    const pagePath = new URL(err.pageUrl).pathname;
    const frames = err.stack
      .split('\n')
      .slice(1)
      .map((f) => f.trim())
      .filter((f) => f.startsWith('at '));
    // Production build inlines Starlight's minified TOC walker into the HTML document itself;
    // require every frame to come from that document URL (module bundles under /_astro/ never match).
    const allDocumentInline = frames.every(
      (f) => f.includes(pagePath + ':') && !f.includes('/_astro/')
    );
    return !(allDocumentInline && frames.length >= 15);
  });
}

async function newPage(viewport: { width: number; height: number }): Promise<{
  page: Page;
  pageErrors: PageErrorRecord[];
  close: () => Promise<void>;
}> {
  const context = await browser.newContext({ viewport });
  await context.addInitScript('Error.stackTraceLimit = 50; globalThis.__name = (f) => f;');
  const page = await context.newPage();
  const pageErrors: PageErrorRecord[] = [];
  page.on('pageerror', (error) =>
    pageErrors.push({
      message: error.message,
      stack: error.stack ?? '',
      pageUrl: page.url(),
    })
  );
  return { page, pageErrors, close: () => context.close() };
}

/** Geometric Copy-button vs custom scrollbar clearance (comment 7968042262). */
async function expectCopyScrollbarClearance(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        Number(cs.opacity) > 0.01 &&
        !el.closest('[hidden]')
      );
    };
    const copies = [
      ...document.querySelectorAll(
        '[data-site-copy] [data-demo-ref="copy-button"], [data-site-copy] button'
      ),
    ].filter(visible);
    const tracks = [...document.querySelectorAll('[data-code-scroll-track]')].filter(visible);
    let minAlignedGap = Number.POSITIVE_INFINITY;
    let overlaps = 0;
    for (const c of copies) {
      const cr = c.getBoundingClientRect();
      for (const t of tracks) {
        const tr = t.getBoundingClientRect();
        const ix = Math.max(0, Math.min(cr.right, tr.right) - Math.max(cr.left, tr.left));
        const iy = Math.max(0, Math.min(cr.bottom, tr.bottom) - Math.max(cr.top, tr.top));
        if (ix > 0 && iy > 0) overlaps += 1;
        if (iy > 0) {
          const dx = Math.max(0, Math.max(cr.left - tr.right, tr.left - cr.right));
          if (dx < minAlignedGap) minAlignedGap = dx;
        }
        if (ix > 0) {
          const dy = Math.max(0, Math.max(cr.top - tr.bottom, tr.top - cr.bottom));
          if (dy < minAlignedGap) minAlignedGap = dy;
        }
      }
    }
    return { copyCount: copies.length, trackCount: tracks.length, overlaps, minAlignedGap };
  });
  expect(result.copyCount, `${label}: visible Copy buttons exist`).toBeGreaterThan(0);
  expect(result.trackCount, `${label}: scrollbar tracks mounted`).toBeGreaterThan(0);
  expect(result.overlaps, `${label}: Copy overlaps scrollbar track`).toBe(0);
  expect(
    result.minAlignedGap,
    `${label}: Copy keeps >=6px clearance from a track on the shared axis`
  ).toBeGreaterThanOrEqual(6);
}

async function expectInlineCodeNoBackticks(rootLocator: Locator) {
  const summary = rootLocator.locator('[data-code-mapping-summary]').first();
  const guidance = rootLocator.locator('[data-code-example-guidance]').first();
  const hint = rootLocator.locator('[data-code-file-panel]:visible [data-code-panel-hint]').first();
  await expect.poll(() => summary.locator('code').count(), { timeout: 10_000 }).toBeGreaterThan(0);
  for (const item of [summary, guidance, hint]) {
    const text = await item.textContent();
    expect(text?.trim().length).toBeGreaterThan(5);
    expect(text).not.toContain('`');
  }
}

/** Click a host target tab without racing native-to-projected progressive enhancement. */
async function clickHostTargetTab(ce: Locator, host: string, tabLabel: string): Promise<void> {
  const projectedCount = () =>
    ce.locator('[data-code-example-projected-tab][data-code-host-name]').count();
  let projected = false;
  try {
    await expect.poll(projectedCount, { timeout: 45_000 }).toBeGreaterThanOrEqual(4);
    projected = true;
  } catch {
    projected = (await projectedCount()) >= 4;
  }
  const tab = projected
    ? ce
        .locator(`[data-code-example-projected-tab][data-code-host-name="${tabLabel}"]:visible`)
        .first()
    : ce.locator(`[data-code-host-tabs] [data-code-host="${host}"]:visible`).first();
  await tab.click({ timeout: 20_000 });
  await expect
    .poll(
      () => ce.locator('[data-code-host-panel]:visible').first().getAttribute('data-code-host'),
      {
        timeout: 10_000,
      }
    )
    .toBe(host);
}

async function verifyMappedPage(
  page: Page,
  key: string,
  route: string,
  options: { narrow?: boolean } = {}
): Promise<void> {
  const spec = specs[key];
  expect(spec, `catalog spec exists for ${key}`).toBeTruthy();
  const expectedSource = readFileSync(path.join(root, spec.primarySource.sourcePath), 'utf8');

  const response = await page.goto(`${baseUrl}${route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  expect(response?.ok(), `${route} responds OK`).toBe(true);

  const ce = page.locator('[data-code-example][data-usage-mode]').first();
  await ce.scrollIntoViewIfNeeded();
  await expect.poll(() => ce.getAttribute('data-code-example-init'), { timeout: 20_000 }).toBe('1');
  expect(await ce.getAttribute('data-usage-mode')).toBe(spec.mode);
  expect(await ce.locator('[data-code-host-panel]').count()).toBe(6);
  expect(await ce.locator('[data-code-host-overflow]').count()).toBe(0);
  expect(await ce.locator('[data-code-example-wip]').count()).toBe(0);
  expect(await ce.locator('[data-code-host="qt"]').count()).toBe(0);

  for (const { host, tabLabel, appPattern } of HOST_CASES) {
    await clickHostTargetTab(ce, host, tabLabel);

    await expect
      .poll(() => ce.locator('[data-code-host-panel]:visible').count(), { timeout: 10_000 })
      .toBe(1);
    const visPanel = ce.locator('[data-code-host-panel]:visible').first();
    await expect
      .poll(() => visPanel.getAttribute('data-code-host'), { timeout: 10_000 })
      .toBe(host);
    await expect
      .poll(() => visPanel.locator('[data-code-file-panel]:visible').count(), { timeout: 10_000 })
      .toBe(1);

    // App file step selects target-specific application code from the local facade or package Adapter.
    await visPanel.locator('[data-code-mapping-step] a[data-code-mapping-jump]').last().click();
    const visibleCode = visPanel
      .locator('[data-code-file-panel]:visible code[data-raw-code]')
      .first();
    await expect
      .poll(async () => (await visibleCode.getAttribute('data-raw-code')) ?? '', {
        timeout: 10_000,
      })
      .toMatch(appPattern);

    await expectInlineCodeNoBackticks(visPanel);

    // Source step jumps to exact real prototype source bytes and syncs file tree selection.
    const sourceJump = visPanel.locator('[data-code-mapping-step="0"] a[data-code-mapping-jump]');
    await sourceJump.click();
    await expect
      .poll(async () => ((await visibleCode.getAttribute('data-raw-code')) ?? '').trim(), {
        timeout: 10_000,
      })
      .toBe(expectedSource.trim());
    await expect
      .poll(() => sourceJump.getAttribute('data-mapping-current'), { timeout: 10_000 })
      .toBe('true');
    await expect
      .poll(() => sourceJump.getAttribute('aria-current'), { timeout: 10_000 })
      .toBe('true');

    // Command step links to real @proto.ui/cli terminal command for cli mode, and is absent otherwise.
    if (spec.mode === 'cli') {
      const cmdLink = visPanel.locator('[data-code-command-jump]').first();
      expect(await cmdLink.count()).toBe(1);
      await cmdLink.click();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const el = document.activeElement;
            return !!el && el.hasAttribute('data-code-example-command');
          })
        )
        .toBe(true);
      const cmdCode = await visPanel
        .locator('[data-code-example-command] code[data-raw-code]')
        .first()
        .getAttribute('data-raw-code');
      expect(cmdCode).toContain(`@proto.ui/cli@0.3.0 add ${host} ${spec.cliComponent}`);
      expect(cmdCode?.trim()).toBe(`npx @proto.ui/cli@0.3.0 add ${host} ${spec.cliComponent}`);
      // Clicking the command jump leaves the selected source file untouched.
      expect((await visibleCode.getAttribute('data-raw-code'))?.trim() ?? '').toBe(
        expectedSource.trim()
      );
    } else {
      expect(await visPanel.locator('[data-code-example-command]').count()).toBe(0);
      expect(await visPanel.locator('[data-code-command-jump]').count()).toBe(0);
    }

    // Contextual concept card opens with per-target summary and closes on Escape.
    const concept = visPanel.locator('proto-concept').first();
    const trigger = concept.locator('button.proto-concept__trigger');
    await expect.poll(() => trigger.count()).toBe(1);
    await trigger.click();
    await expect
      .poll(() => trigger.getAttribute('aria-expanded'), { timeout: 10_000 })
      .toBe('true');
    const card = concept.locator('[role="note"]');
    await expect.poll(() => card.getAttribute('aria-hidden'), { timeout: 10_000 }).toBe('false');
    const cardSummary = await concept.locator('.proto-concept__summary').textContent();
    expect(cardSummary?.trim().length).toBeGreaterThan(30);
    expect(cardSummary).not.toContain('`');
    expect(cardSummary).toContain(spec.primarySource.fileName);
    if (options.narrow) {
      const cardRect = await card.boundingBox();
      expect(cardRect).not.toBeNull();
      expect(cardRect!.x).toBeGreaterThanOrEqual(0);
      expect(cardRect!.x + cardRect!.width).toBeLessThanOrEqual(390);
    }
    await trigger.press('Escape');
    await expect
      .poll(() => trigger.getAttribute('aria-expanded'), { timeout: 10_000 })
      .toBe('false');
    await expect.poll(() => card.getAttribute('aria-hidden'), { timeout: 10_000 }).toBe('true');

    // Free file selection through the visible file tree (projected Tree or native links).
    await expect
      .poll(
        async () => {
          const treeCount = await visPanel.locator('[data-code-example-tree]').count();
          const nativeVisible = await visPanel.locator('[data-code-file-tabs]:visible').count();
          return treeCount > 0 || nativeVisible > 0;
        },
        { timeout: 20_000 }
      )
      .toBe(true);

    const treeItems = visPanel.locator('[data-code-tree-kind="file"]:visible');
    if ((await treeItems.count()) > 1) {
      const currentPath = spec.primarySource.fileName;
      const paths = await treeItems.evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute('data-code-tree-path') ?? '')
      );
      const nextIndex = paths.findIndex((p) => p && p !== currentPath);
      expect(nextIndex).toBeGreaterThanOrEqual(0);
      const chosen = treeItems.nth(nextIndex);
      const controls = await chosen.getAttribute('aria-controls');
      await chosen.locator('[data-code-tree-label]').first().click();
      expect(controls).toBeTruthy();
      await expect
        .poll(() =>
          visPanel
            .locator(`[data-code-file-panel][id="${controls}"]`)
            .evaluate(
              (p) => p instanceof HTMLElement && !p.hidden && p.getBoundingClientRect().height > 0
            )
        )
        .toBe(true);
      await expect
        .poll(() => chosen.getAttribute('aria-selected'), { timeout: 10_000 })
        .toBe('true');
    } else {
      const nativeTabs = visPanel.locator('[data-code-file-tab]:visible');
      expect(await nativeTabs.count()).toBeGreaterThan(1);
      const nativeTarget = nativeTabs.nth(1);
      const nativeControls = await nativeTarget.getAttribute('aria-controls');
      // Native fallback links live inside a custom ScrollArea whose bottom track
      // overlays partial rows; activate with real keyboard focus + Enter.
      expect(await nativeTarget.isVisible()).toBe(true);
      await nativeTarget.press('Enter');
      expect(nativeControls).toBeTruthy();
      await expect
        .poll(() =>
          visPanel
            .locator(`[data-code-file-panel][id="${nativeControls}"]`)
            .evaluate(
              (p) => p instanceof HTMLElement && !p.hidden && p.getBoundingClientRect().height > 0
            )
        )
        .toBe(true);
    }
  }

  for (const { host, tabLabel } of [
    { host: 'gpui', tabLabel: 'GPUI' },
    { host: 'flutter', tabLabel: 'Flutter' },
  ] as const) {
    await clickHostTargetTab(ce, host, tabLabel);
    const visPanel = ce.locator('[data-code-host-panel]:visible').first();
    expect(await visPanel.locator('[data-code-example-wip]').count()).toBe(0);
    const compileCmd = await visPanel
      .locator('[data-code-example-command] code[data-raw-code]')
      .first()
      .getAttribute('data-raw-code');
    expect(compileCmd).toContain(
      `node packages/compiler/src/cli-entry.mjs compile ${spec.primarySource.sourcePath} --target ${host}`
    );
    const srcCode = await visPanel
      .locator('[data-code-file-panel]:visible code[data-raw-code]')
      .first()
      .getAttribute('data-raw-code');
    expect((srcCode ?? '').trim()).toBe(expectedSource.trim());
  }

  // Layout geometry + Copy/scrollbar spacing on current viewport.
  const layout = await ce.evaluate((el) => {
    const rr = el.getBoundingClientRect();
    return {
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      left: rr.left,
      right: rr.right,
    };
  });
  expect(layout.docScrollW).toBeLessThanOrEqual(layout.innerW);
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(layout.innerW + 1);

  if (options.narrow) {
    // Narrow flowchart: every arrow sits above its own card and below the previous card.
    const flowOk = await ce
      .locator('[data-code-host-panel]:visible .code-example__mapping-steps')
      .evaluate((list) => {
        const items = [...list.querySelectorAll(':scope > li')];
        for (let i = 1; i < items.length; i++) {
          const arrow = items[i].querySelector('.code-example__mapping-arrow');
          const card = items[i].querySelector('a, div');
          const prevCard = items[i - 1].querySelector('a, div');
          if (!arrow || !card || !prevCard) return false;
          const ar = arrow.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          const pr = prevCard.getBoundingClientRect();
          if (!(ar.bottom <= cr.top + 1 && ar.top >= pr.bottom - 1)) return false;
        }
        return true;
      });
    expect(flowOk).toBe(true);
  }

  await expectCopyScrollbarClearance(page, route);
}

const SUITE_GROUPS: ReadonlyArray<{
  name: string;
  cases: ReadonlyArray<{ key: string; route: string }>;
}> = [
  {
    name: 'zh-cn cli family pages across base, shadcn, brutalist (non-Button)',
    cases: [
      { key: 'shadcn/dialog', route: '/zh-cn/ui-libraries/shadcn/dialog/' },
      { key: 'base/switch', route: '/zh-cn/ui-libraries/base/switch/' },
      { key: 'brutalist/components/card', route: '/zh-cn/ui-libraries/brutalist/components/card/' },
      { key: 'shadcn/tooltip', route: '/zh-cn/ui-libraries/shadcn/tooltip/' },
    ],
  },
  {
    name: 'en cli family pages and Button baseline',
    cases: [
      { key: 'base/select', route: '/en/ui-libraries/base/select/' },
      { key: 'shadcn/select', route: '/en/ui-libraries/shadcn/select/' },
      { key: 'brutalist/components/label', route: '/en/ui-libraries/brutalist/components/label/' },
      { key: 'shadcn/button', route: '/zh-cn/ui-libraries/shadcn/button/' },
    ],
  },
  {
    name: 'workspace-source pages in both locales',
    cases: [
      { key: 'duostrap/select', route: '/zh-cn/ui-libraries/duostrap/select/' },
      { key: 'liquid-glass/tabs', route: '/zh-cn/ui-libraries/liquid-glass/tabs/' },
      { key: 'duostrap/toast', route: '/en/ui-libraries/duostrap/toast/' },
      { key: 'liquid-glass/select', route: '/en/ui-libraries/liquid-glass/select/' },
    ],
  },
  {
    name: 'package pages and unified Lucide index Usage view',
    cases: [
      { key: 'lucide/icons', route: '/zh-cn/ui-libraries/lucide/icons/' },
      { key: 'base/tooltip', route: '/en/ui-libraries/base/tooltip/' },
      { key: 'lucide/index', route: '/zh-cn/ui-libraries/lucide/' },
      { key: 'lucide/index', route: '/en/ui-libraries/lucide/' },
    ],
  },
];

for (const group of SUITE_GROUPS) {
  it(
    group.name,
    async () => {
      for (const item of group.cases) {
        const { page, pageErrors, close } = await newPage({ width: 1280, height: 1000 });
        try {
          await verifyMappedPage(page, item.key, item.route);
          if (item.key === 'lucide/index') {
            // Usage contains one unified mapped browser carrying the authored Check + Saved example.
            expect(await page.locator('main [data-code-example]').count()).toBe(1);
            const ce = page.locator('[data-code-example][data-usage-mode]').first();
            const visPanel = ce.locator('[data-code-host-panel]:visible').first();
            await visPanel
              .locator('[data-code-mapping-step] a[data-code-mapping-jump]')
              .last()
              .click();
            const raw = await visPanel
              .locator('[data-code-file-panel]:visible code[data-raw-code]')
              .first()
              .getAttribute('data-raw-code');
            expect(raw).toContain('lucideCheckIcon');
            const allCodes = await visPanel
              .locator('[data-code-file-panel] code[data-raw-code]')
              .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-raw-code') ?? ''));
            expect(allCodes.some((code) => code.includes('Saved'))).toBe(true);
          }
          expect(unexpectedPageErrors(pageErrors), `${item.route} unexpected page errors`).toEqual(
            []
          );
        } finally {
          await close();
        }
      }
    },
    360_000
  );
}

it('quick-start walkthrough in both locales maps button.proto.ts, facade, app and Vue 2 (no Vue 2 WIP)', async () => {
  const buttonSource = readFileSync(
    path.join(root, 'packages/prototypes/shadcn/src/button/button.proto.ts'),
    'utf8'
  );
  for (const locale of ['zh-cn', 'en'] as const) {
    const { page, pageErrors, close } = await newPage({ width: 1280, height: 1000 });
    try {
      await page.goto(`${baseUrl}/${locale}/start-here/quick-start/`, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      const ce = page.locator('[data-code-example]').first();
      await ce.scrollIntoViewIfNeeded();
      await expect
        .poll(() => ce.getAttribute('data-code-example-init'), { timeout: 20_000 })
        .toBe('1');
      expect(await ce.getAttribute('data-usage-mode')).toBe('cli');
      expect(await ce.locator('[data-code-example-mapping]').count()).toBeGreaterThanOrEqual(4);

      // Authored WC guidance override survives alongside built guidance for other hosts.
      const wcPanel = ce.locator('[data-code-host-panel][data-code-host="wc"]');
      expect(await wcPanel.locator('[data-code-example-guidance]').textContent()).toContain(
        'file://'
      );

      for (const { host, tabLabel } of HOST_CASES) {
        await clickHostTargetTab(ce, host, tabLabel);
        const visPanel = ce.locator('[data-code-host-panel]:visible').first();
        expect(await visPanel.locator('[data-code-example-wip]').count()).toBe(0);

        await visPanel.locator('[data-code-mapping-step] a[data-code-mapping-jump]').last().click();
        const appCode = await visPanel
          .locator('[data-code-file-panel]:visible code[data-raw-code]')
          .first()
          .getAttribute('data-raw-code');
        if (host === 'wc') {
          expect(appCode).toContain('../proto-ui/components/wc');
          const allAppCodes = await visPanel
            .locator('[data-code-file-panel] code[data-raw-code]')
            .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-raw-code') ?? ''));
          expect(allAppCodes.some((code) => code.includes('Proto UI'))).toBe(true);
        } else {
          expect(appCode).toContain('Proto UI');
        }
        if (host === 'vue2') expect(appCode).toContain('../proto-ui/components/vue2');
        await expectInlineCodeNoBackticks(visPanel);

        await visPanel.locator('[data-code-mapping-step="0"] a[data-code-mapping-jump]').click();
        const srcCode = await visPanel
          .locator('[data-code-file-panel]:visible code[data-raw-code]')
          .first()
          .getAttribute('data-raw-code');
        expect((srcCode ?? '').trim()).toBe(buttonSource.trim());
      }
      expect(unexpectedPageErrors(pageErrors)).toEqual([]);
    } finally {
      await close();
    }
  }
}, 300_000);

it('390px narrow viewport: non-Button mapping flow, concept cards, Copy clearance and zero overflow', async () => {
  const routes = [
    { key: 'shadcn/dialog', route: '/zh-cn/ui-libraries/shadcn/dialog/' },
    { key: 'duostrap/select', route: '/en/ui-libraries/duostrap/select/' },
    { key: 'lucide/index', route: '/zh-cn/ui-libraries/lucide/' },
  ];
  for (const item of routes) {
    const { page, pageErrors, close } = await newPage({ width: 390, height: 844 });
    try {
      await verifyMappedPage(page, item.key, item.route, { narrow: true });
      expect(unexpectedPageErrors(pageErrors)).toEqual([]);
    } finally {
      await close();
    }
  }
}, 360_000);

it('mapping jumps expand collapsed tree folders and reveal deep facade file in scrollport', async () => {
  for (const route of ['/zh-cn/ui-libraries/shadcn/dialog/', '/en/ui-libraries/duostrap/select/']) {
    const { page, pageErrors, close } = await newPage({ width: 1280, height: 1000 });
    try {
      await page.goto(`${baseUrl}${route}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      const ce = page.locator('[data-code-example][data-usage-mode]').first();
      await ce.scrollIntoViewIfNeeded();
      await expect
        .poll(() => ce.getAttribute('data-code-example-init'), { timeout: 20_000 })
        .toBe('1');
      await clickHostTargetTab(ce, 'react', 'React');
      await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });
      const visPanel = ce.locator('[data-code-host-panel]:visible').first();
      await expect
        .poll(() => visPanel.locator('[data-code-example-tree]').count(), { timeout: 30_000 })
        .toBeGreaterThan(0);

      const facadePath = 'proto-ui/components/react/index.ts';
      const folder = visPanel.locator(
        '[data-code-tree-path="proto-ui"][data-code-tree-kind="folder"]'
      );
      await expect.poll(() => folder.count(), { timeout: 10_000 }).toBe(1);
      if ((await folder.getAttribute('aria-expanded')) !== 'false') {
        await folder.locator('[data-code-tree-label]').first().click();
        await expect
          .poll(() => folder.getAttribute('aria-expanded'), { timeout: 10_000 })
          .toBe('false');
      }
      const facadeItem = visPanel.locator(`[data-code-tree-path="${facadePath}"]`);
      await expect.poll(() => facadeItem.isVisible(), { timeout: 10_000 }).toBe(false);

      const facadeJump = visPanel.locator(`[data-code-mapping-jump="${facadePath}"]`).first();
      await facadeJump.scrollIntoViewIfNeeded();
      await facadeJump.click();
      await expect
        .poll(() => facadeItem.getAttribute('aria-selected'), { timeout: 10_000 })
        .toBe('true');
      await expect.poll(() => facadeItem.isVisible(), { timeout: 10_000 }).toBe(true);
      await expect
        .poll(() =>
          facadeItem.evaluate((el) => {
            const port =
              el.closest('[data-code-scroll-viewport]') ?? el.closest('[data-code-tree-scroll]');
            if (!port) return false;
            const r = el.getBoundingClientRect();
            const p = port.getBoundingClientRect();
            return r.height > 0 && r.top >= p.top - 2 && r.bottom <= p.bottom + 2;
          })
        )
        .toBe(true);
      const facadeCode = await visPanel
        .locator('[data-code-file-panel]:visible code[data-raw-code]')
        .first()
        .getAttribute('data-raw-code');
      expect(facadeCode).toContain('adapter-react');
      expect(unexpectedPageErrors(pageErrors)).toEqual([]);
    } finally {
      await close();
    }
  }
}, 240_000);
