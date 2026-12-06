// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Page, Locator } from 'playwright-core';
import { beforeAll, afterAll, expect, it } from 'vitest';
import {
  RUNTIMES,
  launchBrowser,
  openRoute,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';
const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const output = process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR
  ? path.join(process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR, 'dialog-available-space')
  : undefined;
const observations: unknown[] = [];
let browser: Browser, baseUrl: string;
beforeAll(async () => {
  baseUrl = await startServer('/en/ui-libraries/shadcn/dialog/');
  browser = await launchBrowser();
  if (output) await mkdir(output, { recursive: true });
}, 240_000);
afterAll(async () => {
  if (output)
    await writeFile(
      path.join(output, 'observations.json'),
      JSON.stringify(
        {
          sourceSha,
          probeSha: process.env.PROTO_UI_DIALOG_PROBE_SHA ?? sourceSha,
          subject: process.env.PROTO_UI_DIALOG_SUBJECT ?? 'candidate',
          renderer: 'Astro dev server',
          browser: browser?.version(),
          conditions:
            'Real public Dialog. Viewport resizing and CDP page scale emulate available-space changes; not physical keyboard/notch evidence. Long text and 200% root font are explicit stress fixtures.',
          observations,
        },
        null,
        2
      )
    );
  await browser?.close();
  await stopServer();
}, 60_000);
async function frames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}
async function facts(dialog: Locator) {
  return dialog.evaluate((e) => {
    const r = e.getBoundingClientRect(),
      s = getComputedStyle(e);
    const mask = Array.from(document.body.querySelectorAll('*')).find(
      (n) =>
        n !== e &&
        n.hasAttribute('data-is-present') &&
        n.hasAttribute('data-pui-root') &&
        n.getAttribute('role') !== 'dialog'
    );
    const m = mask?.getBoundingClientRect();
    const v = visualViewport;
    const original = {
      rect: r.toJSON(),
      viewport: {
        width: innerWidth,
        height: innerHeight,
        x: v?.offsetLeft ?? 0,
        y: v?.offsetTop ?? 0,
        visibleWidth: v?.width ?? innerWidth,
        visibleHeight: v?.height ?? innerHeight,
        scale: v?.scale ?? 1,
      },
      mask: m?.toJSON(),
      font: parseFloat(getComputedStyle(document.documentElement).fontSize),
      rendering: {
        dpr: devicePixelRatio,
        fonts: document.fonts.status,
        scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        rootClientWidth: document.documentElement.clientWidth,
        rootClientLeft: document.documentElement.clientLeft,
      },
      paint: {
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        lineHeight: s.lineHeight,
        transitionProperty: s.transitionProperty,
        transitionDuration: s.transitionDuration,
      },
      animations: e.getAnimations().map((a) => ({
        playState: a.playState,
        pending: a.pending,
        property: 'transitionProperty' in a ? a.transitionProperty : null,
      })),
      overflowY: s.overflowY,
      scrollWidth: e.scrollWidth,
      clientWidth: e.clientWidth,
      scrollHeight: e.scrollHeight,
      clientHeight: e.clientHeight,
      scrollTop: e.scrollTop,
      focusInside: e.contains(document.activeElement),
      active: document.activeElement?.outerHTML.slice(0, 300),
      transition: e.getAttribute('data-transition-state'),
      available: {
        width: s.getPropertyValue('--proto-ui-available-region-width'),
        height: s.getPropertyValue('--proto-ui-available-region-height'),
      },
    };
    // These concrete demo recipes each contain one Dialog Root. Scope identity
    // alone would not distinguish two Dialogs mounted by the same previewer.
    const coordinateNames = ['owner', 'family', 'runtime', 'generation'];
    const coordinates = Object.fromEntries(
      coordinateNames.map((name) => [name, e.getAttribute(`data-projection-${name}`)])
    );
    const sameCoordinates = (node: Element) =>
      coordinateNames.every(
        (name) => node.getAttribute(`data-projection-${name}`) === coordinates[name]
      );
    const physicalRoots = Array.from(document.querySelectorAll('[data-pui-root]'));
    const part = (name: string) =>
      physicalRoots.filter(
        (node) =>
          sameCoordinates(node) &&
          node.getAttribute('data-projection-prototype') === `${coordinates.family}-dialog-${name}`
      );
    const masks = part('mask'),
      roots = part('root'),
      contents = part('content');
    const triggers = Array.from(
      document.querySelectorAll('[aria-haspopup="dialog"][aria-controls]')
    ).filter((node) => node.getAttribute('aria-controls') === e.id && sameCoordinates(node));
    const scope = triggers[0]?.closest('[data-projection-scope]');
    const triggerRoot = triggers[0]?.closest(
      '[data-pui-root][data-projection-prototype$="-dialog-root"]'
    );
    const generationHost = scope?.closest('[data-projection-generation-host]');
    const resolved =
      Object.values(coordinates).every(Boolean) &&
      ['shadcn', 'brutalist'].includes(coordinates.family ?? '') &&
      masks.length === 1 &&
      masks[0].hasAttribute('data-is-present') &&
      roots.length === 1 &&
      contents.length === 1 &&
      contents[0] === e &&
      !!e.id &&
      triggers.length === 1 &&
      triggerRoot === roots[0] &&
      scope?.getAttribute('data-projection-scope') === coordinates.owner &&
      ['family', 'runtime', 'generation'].every(
        (name) => scope?.getAttribute(`data-projection-${name}`) === coordinates[name]
      ) &&
      scope?.getAttribute('data-projection-state') === 'ready' &&
      generationHost?.getAttribute('data-projection-owner-host') === coordinates.owner &&
      generationHost?.getAttribute('data-projection-generation-host') === coordinates.generation &&
      generationHost?.getAttribute('data-projection-generation-state') === 'active';
    const attributes = (node: Element) =>
      Object.fromEntries(
        Array.from(node.attributes)
          .filter(({ name }) =>
            /^(id|role|aria-controls|aria-haspopup|data-projection-.+|data-demo-(owner|ref)|data-pui-(root|portal-mount|view-detached|view-pending)|data-is-present|data-transition-state)$/.test(
              name
            )
          )
          .map(({ name, value }) => [name, value])
      );
    const describe = (node: Element) => ({
      tag: node.tagName,
      attributes: attributes(node),
      rect: node.getBoundingClientRect().toJSON(),
      parent: node.parentElement
        ? { tag: node.parentElement.tagName, attributes: attributes(node.parentElement) }
        : null,
    });
    return {
      ...original,
      mask: resolved ? masks[0].getBoundingClientRect().toJSON() : undefined,
      maskIdentity: {
        status: resolved ? 'resolved' : 'unresolved',
        coordinates,
        rootCount: roots.length,
        contentCount: contents.length,
        triggerCount: triggers.length,
        maskCount: masks.length,
        originalFirstMatch: mask ? describe(mask) : null,
        originalRect: original.mask,
        content: describe(e),
        masks: masks.map(describe),
        triggers: triggers.map(describe),
        scope: scope ? attributes(scope) : null,
        generationHost: generationHost ? attributes(generationHost) : null,
      },
    };
  });
}
async function renderedDialogFonts(page: Page, dialog: Locator) {
  const id = await dialog.getAttribute('id');
  if (!id) return { status: 'missing-id', fonts: [] };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    await cdp.send('DOM.getDocument');
    const selector = `[id=${JSON.stringify(id)}]`;
    const expression = `(()=>{const root=document.querySelector(${JSON.stringify(selector)});if(!root)return null;const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);for(let node=walker.nextNode();node;node=walker.nextNode()){if(node.textContent.trim())return node.parentElement;}return null;})()`;
    const { result } = await cdp.send('Runtime.evaluate', {
      expression,
      objectGroup: 'dialog-font-evidence',
    });
    if (!result.objectId) return { status: 'no-text', fonts: [] };
    const { nodeId } = await cdp.send('DOM.requestNode', { objectId: result.objectId });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    return { status: fonts.some((f) => f.glyphCount > 0) ? 'measured' : 'no-glyphs', fonts };
  } finally {
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'dialog-font-evidence' });
    await cdp.detach();
  }
}
async function capture(page: Page, dialog: Locator, id: string) {
  const data = await facts(dialog);
  const platformFonts = id.endsWith('-390-settled')
    ? await renderedDialogFonts(page, dialog)
    : undefined;
  let image;
  if (output) {
    const bytes = await page.screenshot({ path: path.join(output, `${id}.png`) });
    image = { file: `${id}.png`, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  observations.push({
    id,
    sourceSha,
    route: new URL(page.url()).pathname,
    viewport: page.viewportSize(),
    data,
    platformFonts,
    image,
  });
  return data;
}
async function settle(dialog: Locator) {
  await expect
    .poll(() => dialog.getAttribute('data-transition-state'), { timeout: 20_000 })
    .toBe('entered');
  await dialog.evaluate(async (e) => {
    await Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
  });
}
async function readableBrutalistTitle(dialog: Locator, id: string) {
  const fact = await dialog.evaluate((e) => {
    const title = (e.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((id) => document.getElementById(id))
      .find((node) => node && e.contains(node));
    const close = e.querySelector<HTMLElement>('[aria-label="Close"][role="button"]');
    if (!title || !close) return { missing: true as const };
    const titleRect = title.getBoundingClientRect();
    const closeRect = close.getBoundingClientRect();
    const intersect = (rect: DOMRect) =>
      Math.max(0, Math.min(rect.right, closeRect.right) - Math.max(rect.left, closeRect.left)) *
      Math.max(0, Math.min(rect.bottom, closeRect.bottom) - Math.max(rect.top, closeRect.top));
    // Range rectangles follow the painted title lines. A panel fitting the
    // viewport, or its CloseIcon being clickable, cannot establish readable text.
    const lines: Array<{
      rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
      overlapArea: number;
    }> = [];
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) {
          lines.push({ rect: rect.toJSON(), overlapArea: intersect(rect) });
        }
      }
    }
    const titleStyle = getComputedStyle(title);
    const closeStyle = getComputedStyle(close);
    return {
      missing: false as const,
      text: title.textContent?.trim(),
      title: titleRect.toJSON(),
      close: closeRect.toJSON(),
      titleOverlapArea: intersect(titleRect),
      lines,
      titleVisible: title.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      closeVisible: close.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      titleOverflow: [titleStyle.overflowX, titleStyle.overflowY],
      closePosition: closeStyle.position,
      closeShadow: closeStyle.boxShadow,
      scrollTop: e.scrollTop,
    };
  });
  // The caller captures the real screenshot first; preserve geometry too even
  // if this newly discriminating assertion rejects an older source revision.
  observations.push({ id: `${id}-title-clearance`, sourceSha, fact });
  expect(fact.missing, 'Dialog retains its named Title and CloseIcon').toBe(false);
  if (fact.missing) return;
  expect(fact.text).toBe('Edit profile');
  expect(fact.titleVisible, 'Title remains painted').toBe(true);
  expect(fact.closeVisible, 'CloseIcon remains painted').toBe(true);
  expect(fact.title.width).toBeGreaterThan(0);
  expect(fact.title.height).toBeGreaterThan(0);
  expect(fact.close.width).toBeGreaterThan(0);
  expect(fact.close.height).toBeGreaterThan(0);
  expect(fact.lines.length, 'Title has actual laid-out text ranges').toBeGreaterThan(0);
  expect(fact.titleOverlapArea, 'CloseIcon must not cover the Title box').toBe(0);
  for (const line of fact.lines) {
    expect(line.overlapArea, 'CloseIcon must not cover a painted title line').toBe(0);
  }
}
async function reachableActions(
  page: Page,
  dialog: Locator,
  family: 'shadcn' | 'brutalist',
  id: string
) {
  const actions = dialog.getByRole('button');
  const count = await actions.count();
  expect(count).toBeGreaterThan(0);
  if (family === 'shadcn') expect(count, 'Two footer Buttons and one CloseIcon').toBe(3);
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    const action = actions.nth(index);
    await action.scrollIntoViewIfNeeded();
    const fact = await action.evaluate((e) => {
      const dialog = e.closest('[role="dialog"]')!;
      let r = e.getBoundingClientRect();
      const d = dialog.getBoundingClientRect();
      if (r.height > dialog.clientHeight) {
        // A partially visible tall Button can have its center outside the
        // scrollport after scrollIntoViewIfNeeded. Put that same point in view.
        const center = r.top + r.height / 2;
        const scrollportCenter = d.top + dialog.clientTop + dialog.clientHeight / 2;
        dialog.scrollBy({ top: center - scrollportCenter, behavior: 'instant' });
        r = e.getBoundingClientRect();
      }
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const close = e.parentElement?.closest<HTMLElement>('[data-pui-root]');
      const layout = close?.parentElement;
      const layoutRect = layout?.getBoundingClientRect();
      return {
        text: e.textContent?.trim() ?? '',
        closeIcon: e.getAttribute('aria-label') === 'Close',
        scrollWidth: e.scrollWidth,
        clientWidth: e.clientWidth,
        whiteSpace: getComputedStyle(e).whiteSpace,
        overflowWrap: getComputedStyle(e).overflowWrap,
        rootFontSize: getComputedStyle(document.documentElement).fontSize,
        semanticParent: close && {
          style: close.getAttribute('data-pui-style'),
          role: close.getAttribute('role'),
          tabIndex: close.tabIndex,
        },
        layout: layout && {
          prototype: layout.hasAttribute('data-pui-root'),
          role: layout.getAttribute('role'),
          tabIndex: layout.tabIndex,
          minWidth: getComputedStyle(layout).minWidth,
          maxWidth: getComputedStyle(layout).maxWidth,
          left: layoutRect!.left,
          right: layoutRect!.right,
        },
        left: r.left,
        right: r.right,
        contentLeft: d.left + dialog.clientLeft,
        contentRight: d.left + dialog.clientLeft + dialog.clientWidth,
        width: r.width,
        height: r.height,
        hit: !!hit && e.contains(hit),
      };
    });
    names.push(fact.text);
    observations.push({
      id: `${id}-action-${index}`,
      sourceSha,
      viewport: page.viewportSize(),
      fact,
    });
    if (family === 'shadcn' && !fact.closeIcon) {
      // P-SHADCN-DIALOG-CLOSE: the passive consumer box owns sizing while
      // the unstyled Close > Button chain retains just one input surface.
      expect(fact.semanticParent).toEqual({ style: null, role: null, tabIndex: -1 });
      expect(fact.layout).toMatchObject({
        prototype: false,
        role: null,
        tabIndex: -1,
        minWidth: '0px',
        maxWidth: '100%',
      });
      expect(fact.layout!.left).toBeGreaterThanOrEqual(fact.contentLeft - 1);
      expect(fact.layout!.right).toBeLessThanOrEqual(fact.contentRight + 1);
      expect(fact.whiteSpace).toBe('normal');
      expect(fact.overflowWrap).toBe('anywhere');
      expect(
        fact.scrollWidth,
        'The long action label remains inside its Button'
      ).toBeLessThanOrEqual(fact.clientWidth + 1);
    }
    expect(fact.left).toBeGreaterThanOrEqual(fact.contentLeft - 1);
    expect(fact.right).toBeLessThanOrEqual(fact.contentRight + 1);
    expect(fact.width).toBeGreaterThan(0);
    expect(fact.height).toBeGreaterThan(0);
    expect(fact.hit).toBe(true);
    await action.focus();
    expect(
      await action.evaluate(
        (e) => e === document.activeElement || e.contains(document.activeElement)
      )
    ).toBe(true);
  }
  // Verify real sequential navigation, not only programmatic focusability.
  if (count > 1) {
    await actions.first().focus();
    for (let index = 1; index < count; index++) {
      await page.keyboard.press('Tab');
      expect(
        await actions
          .nth(index)
          .evaluate((e) => e === document.activeElement || e.contains(document.activeElement))
      ).toBe(true);
    }
    for (let index = count - 2; index >= 0; index--) {
      await page.keyboard.press('Shift+Tab');
      expect(
        await actions
          .nth(index)
          .evaluate((e) => e === document.activeElement || e.contains(document.activeElement))
      ).toBe(true);
    }
  }
  return names;
}
function bounded(data: Awaited<ReturnType<typeof facts>>) {
  const r = data.rect,
    v = data.viewport,
    g = data.font;
  expect(r.x - v.x).toBeGreaterThanOrEqual(g - 1);
  expect(v.x + v.visibleWidth - r.right).toBeGreaterThanOrEqual(g - 1);
  expect(r.y - v.y).toBeGreaterThanOrEqual(g - 1);
  expect(v.y + v.visibleHeight - r.bottom).toBeGreaterThanOrEqual(g - 1);
  expect(Math.abs(r.x + r.width / 2 - v.x - v.visibleWidth / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(r.y + r.height / 2 - v.y - v.visibleHeight / 2)).toBeLessThanOrEqual(1);
  expect(data.available.width).not.toBe('');
}
for (const family of ['shadcn', 'brutalist'] as const)
  for (const runtime of RUNTIMES) {
    it(`${family}/${runtime}: live available region bounds content, leaves Mask full-size, scrolls long text and restores on close`, async () => {
      const route =
        family === 'shadcn'
          ? '/en/ui-libraries/shadcn/dialog/'
          : '/en/ui-libraries/brutalist/components/dialog/';
      const { context, page, previewer } = await openRoute(browser, baseUrl, route, {
        width: 390,
        height: 900,
      });
      try {
        await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
        await page.evaluate(() => document.fonts.ready);
        // Choose the runtime only after its current generation is published.
        // A visible SSR preview shell alone does not establish an interactive Select.
        await page.waitForFunction(
          () => {
            const root = document.querySelector<HTMLElement>('[data-previewer-id]');
            const scope = root?.querySelector<HTMLElement>('[data-projection-scope]');
            return root?.dataset.projectionMode === 'fixed-family'
              ? scope?.dataset.projectionState === 'ready'
              : !!root?.querySelector('.host [aria-haspopup="dialog"]');
          },
          undefined,
          { timeout: 30_000 }
        );
        const offered = await previewer.getAttribute('data-runtimes');
        if (offered && !JSON.parse(offered).includes(runtime)) {
          throw new Error(`RuntimeNotOffered:${family}/${runtime}:${offered}`);
        }
        await selectRuntime(page, previewer, runtime, '[aria-haspopup="dialog"]', 1);
        const trigger = page.locator('[data-previewer-id] [aria-haspopup="dialog"]').first();
        await trigger.click();
        const controlledId = await trigger.getAttribute('aria-controls');
        expect(controlledId, 'The clicked Trigger identifies its Content').toBeTruthy();
        const dialog = page.locator(`[role="dialog"][id=${JSON.stringify(controlledId)}]`);
        await dialog.waitFor({ state: 'visible' });
        expect(await dialog.count(), 'The clicked Trigger controls one Content').toBe(1);
        expect(await dialog.getAttribute('data-projection-family')).toBe(family);
        expect(await dialog.getAttribute('data-projection-runtime')).toBe(runtime);
        await capture(page, dialog, `${family}-${runtime}-390-immediate`);
        await page.evaluate(() => document.fonts.ready);
        await settle(dialog);
        await frames(page);
        const identity = await dialog.elementHandle();
        for (const width of [390, 430, 320, 1024]) {
          await page.setViewportSize({ width, height: 900 });
          await frames(page);
          const immediate = await capture(
            page,
            dialog,
            `${family}-${runtime}-${width}-resize-immediate`
          );
          // Record both phases before asserting, so historical failures retain
          // a genuinely settled reference without suppressing the early check.
          await settle(dialog);
          await frames(page);
          const data = await capture(page, dialog, `${family}-${runtime}-${width}-settled`);
          if (family === 'brutalist') {
            await readableBrutalistTitle(dialog, `${family}-${runtime}-${width}-settled`);
          }
          bounded(immediate);
          expect(immediate.paint.transitionProperty).not.toBe('all');
          bounded(data);
          expect(data.scrollWidth, 'Content has no hidden horizontal overflow').toBeLessThanOrEqual(
            data.clientWidth + 1
          );
          expect(
            data.maskIdentity.status,
            'Mask identity is unique in the clicked Dialog scope'
          ).toBe('resolved');
          expect(data.mask?.x).toBe(0);
          expect(data.mask?.y).toBe(0);
          expect(data.mask?.width).toBe(width);
          expect(data.mask?.height).toBe(900);
          expect(await identity?.evaluate((e) => e.isConnected)).toBe(true);
        }
        if (family === 'shadcn') {
          // Explicit localized-text stress fixture; preserve the existing text node,
          // prototype, DOM order, handlers and layout. No style override.
          await dialog.getByRole('button', { name: 'Save changes', exact: true }).evaluate((e) => {
            const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.textContent?.trim() === 'Save changes') {
                node.textContent = '保存全部个人资料更改并继续下一步';
                return;
              }
            }
            throw new Error('Missing original action label text node');
          });
        }
        await page.setViewportSize({ width: 390, height: 360 });
        // Test-only content fixture, no geometry/style/measurement override on the component.
        await dialog.evaluate((e) => {
          const paragraph = document.createElement('p');
          paragraph.dataset.dialogLongFixture = '';
          paragraph.textContent =
            'Long content remains readable and every action remains reachable. '.repeat(100);
          e.append(paragraph);
        });
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await settle(dialog);
        await frames(page);
        const long = await capture(page, dialog, `${family}-${runtime}-long-font200`);
        if (family === 'brutalist') {
          await readableBrutalistTitle(dialog, `${family}-${runtime}-long-font200`);
        }
        bounded(long);
        expect(long.scrollWidth, 'Long-content actions fit the inline region').toBeLessThanOrEqual(
          long.clientWidth + 1
        );
        expect(long.overflowY).toBe('auto');
        expect(long.scrollHeight).toBeGreaterThan(long.clientHeight);
        await dialog.evaluate((e) => {
          e.scrollTop = e.scrollHeight;
        });
        await frames(page);
        expect((await facts(dialog)).scrollTop).toBeGreaterThan(0);
        await reachableActions(page, dialog, family, `${family}-${runtime}-long-font200`);
        const longClose = dialog.locator('[data-pui-a11y-actions="activate"]').first();
        await longClose.scrollIntoViewIfNeeded();
        expect(
          await longClose.evaluate((e) => {
            const r = e.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.width > 0 && r.height > 0 && !!hit && e.contains(hit);
          })
        ).toBe(true);
        await capture(page, dialog, `${family}-${runtime}-long-action-reachable`);
        if (family === 'shadcn') {
          // Keep the 390px control and pair it with the actual narrower viewport.
          // Font and long-label fixtures remain identical; no component CSS is injected.
          await page.setViewportSize({ width: 320, height: 360 });
          await settle(dialog);
          await frames(page);
          const narrow = await capture(page, dialog, `${family}-${runtime}-320-long-font200`);
          bounded(narrow);
          expect(
            narrow.scrollWidth,
            '320px / 200% text footer fits the inline region'
          ).toBeLessThanOrEqual(narrow.clientWidth + 1);
          await reachableActions(page, dialog, family, `${family}-${runtime}-320-long-font200`);
          await capture(page, dialog, `${family}-${runtime}-320-long-action-reachable`);
          // A contiguous Latin label discriminates anywhere wrapping from the
          // existing CJK fixture, which also wraps at ordinary line boundaries.
          // Keep the real Button, handlers, passive layout and generated CSS.
          await dialog
            .getByRole('button', {
              name: '保存全部个人资料更改并继续下一步',
              exact: true,
            })
            .evaluate((e) => {
              const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.textContent?.trim() === '保存全部个人资料更改并继续下一步') {
                  node.textContent = 'UnbrokenActionLabel'.repeat(12);
                  return;
                }
              }
              throw new Error('Missing localized action label text node');
            });
          await frames(page);
          const unbroken = await capture(page, dialog, `${family}-${runtime}-320-unbroken-font200`);
          bounded(unbroken);
          expect(
            unbroken.scrollWidth,
            'Unbroken footer fits the inline region'
          ).toBeLessThanOrEqual(unbroken.clientWidth + 1);
          await reachableActions(page, dialog, family, `${family}-${runtime}-320-unbroken-font200`);
          // Restore the localized label so the following zoom phase keeps
          // exercising the CJK label that the unbroken Latin phase replaced.
          await dialog
            .getByRole('button', {
              name: 'UnbrokenActionLabel'.repeat(12),
              exact: true,
            })
            .evaluate((e) => {
              const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.textContent?.trim() === 'UnbrokenActionLabel'.repeat(12)) {
                  node.textContent = '保存全部个人资料更改并继续下一步';
                  return;
                }
              }
              throw new Error('Missing unbroken action label text node');
            });
          await frames(page);
        }
        await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
        await dialog.locator('[data-dialog-long-fixture]').evaluate((e) => e.remove());
        await page.setViewportSize({ width: 430, height: 900 });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
        await settle(dialog);
        await frames(page);
        const zoom = await capture(page, dialog, `${family}-${runtime}-scale2`);
        if (family === 'brutalist') {
          await readableBrutalistTitle(dialog, `${family}-${runtime}-scale2`);
        }
        bounded(zoom);
        expect(zoom.scrollWidth, 'Zoomed actions fit the inline region').toBeLessThanOrEqual(
          zoom.clientWidth + 1
        );
        await reachableActions(page, dialog, family, `${family}-${runtime}-scale2`);
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
        await cdp.detach();
        await frames(page);
        bounded(await capture(page, dialog, `${family}-${runtime}-restored`));
        const close = dialog.locator('[data-pui-a11y-actions="activate"]').first();
        await close.scrollIntoViewIfNeeded();
        await close.click();
        await dialog.waitFor({ state: 'hidden' });
        await expect.poll(() => page.locator('[data-pui-available-space-probe]').count()).toBe(0);
        expect(
          await identity?.evaluate((e) =>
            (e as HTMLElement).style.getPropertyValue('--proto-ui-available-region-width')
          )
        ).toBe('');
        await trigger.click();
        await dialog.waitFor({ state: 'visible' });
        await settle(dialog);
        await frames(page);
        bounded(await capture(page, dialog, `${family}-${runtime}-reopened`));
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
      } catch (error) {
        const id = `${family}-${runtime}-failure`;
        const setup = await page.evaluate(() => ({
          url: location.pathname,
          offeredRuntimes: document
            .querySelector('[data-previewer-id]')
            ?.getAttribute('data-runtimes'),
          controls: Array.from(document.querySelectorAll('[role="combobox"]')).map((e) => ({
            id: e.id,
            text: e.textContent,
            controls: e.getAttribute('aria-controls'),
            expanded: e.getAttribute('aria-expanded'),
          })),
          options: Array.from(document.querySelectorAll('[role="option"]')).map((e) => ({
            text: e.textContent,
            id: e.id,
            visible: (e as HTMLElement).getBoundingClientRect().height > 0,
          })),
          runtimeScopes: Array.from(document.querySelectorAll('[data-projection-scope]')).map(
            (e) => ({
              state: e.getAttribute('data-projection-state'),
              runtime: e.getAttribute('data-projection-runtime'),
              generation: e.getAttribute('data-projection-generation'),
            })
          ),
        }));
        let image;
        if (output) {
          const bytes = await page.screenshot({ path: path.join(output, `${id}.png`) });
          image = { file: `${id}.png`, sha256: createHash('sha256').update(bytes).digest('hex') };
        }
        observations.push({ id, sourceSha, error: String(error), setup, image });
        throw error;
      } finally {
        await context.close();
      }
    }, 150_000);
  }
