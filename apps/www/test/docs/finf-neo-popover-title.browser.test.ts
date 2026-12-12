// @vitest-environment node
// Official real-input Web evidence. This does not claim GPUI or upstream pixel parity.
import { integrationExecutor } from '../helpers/integration-executor';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type JSHandle,
  type Locator,
  type Page,
} from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  RUNTIMES,
  COLOR_SCHEMES,
  chromeExecutable,
  startServer,
  stopServer,
  selectRuntime,
  applyColorScheme,
} from '../helpers/browser-harness';
import { startPopoverDomProbe, type PopoverDomProbe } from './popover-public-dom-probe';

const route = '/en/ui-libraries/brutalist/components/popover/';
const demoId = 'demo-brutalist-popover';
const publicControls = { trigger: 'Open popover', close: 'Done' };
const interactionFixture =
  'Explicit native outside button before the public preview; the current public demo has no outside command.';
// The public Neo preview promises this heading/body role in both color schemes.
const expectedNeoFamily = '"DM Sans", ui-sans-serif, system-ui, sans-serif';
const output =
  process.env.PUI_FINF_FEATURE_EVIDENCE_DIR ?? path.join(tmpdir(), 'pui-neo-popover-title');
const revision = execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}']).toString().trim();
const trackedChanges = execFileSync('git', ['diff', '--name-only', 'HEAD']).toString().trim();
const untrackedChanges = execFileSync('git', ['ls-files', '--others', '--exclude-standard'])
  .toString()
  .trim();
const candidate = {
  revision,
  tree,
  cleanExactCommit: !trackedChanges && !untrackedChanges,
  trackedChanges: trackedChanges ? trackedChanges.split('\n') : [],
  untrackedChanges: untrackedChanges ? untrackedChanges.split('\n') : [],
  trackedPatchSha256: createHash('sha256')
    .update(execFileSync('git', ['diff', '--binary', 'HEAD']))
    .digest('hex'),
};
const references = {
  proposal: 'internal/contracts/overlay/brutalist-popover-title.presentation.v0.md',
  upstream: '3306a802724874a85f93079702b2795370a279d4',
  titleBlob: 'f313943b5ee811a6bf9ff5b57de4fee25da3b739',
  cssBlob: '0db21814a42d75973b09ca8de9cad69c6475d115',
  url: 'https://github.com/ekmas/neobrutalism-components/blob/3306a802724874a85f93079702b2795370a279d4/src/components/ui/popover.tsx#L65-L75',
};
const writeJson = (name: string, value: unknown) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n');
let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  await mkdir(output, { recursive: true });
  await writeJson('neo-popover-title-source.json', {
    candidate,
    revision,
    tree,
    references,
    demoId,
    route,
    publicControls,
    interactionFixture,
    expectedCases: RUNTIMES.length * COLOR_SCHEMES.length + RUNTIMES.length,
    typographyCases: RUNTIMES.length * COLOR_SCHEMES.length,
    interactionDiagnosticCases: RUNTIMES.length,
    phase: 'Planned. Only terminal case receipts establish executed results.',
  });
  try {
    if (!integrationExecutor || !process.env.CANDIDATE_SHA)
      throw new Error('Browser evidence requires an integration executor and its exact checkout.');
    expect(revision).toBe(process.env.CANDIDATE_SHA);
    expect(execFileSync('git', ['diff', '--name-only', 'HEAD']).toString().trim()).toBe('');
    expect(
      execFileSync('git', ['ls-files', '--others', '--exclude-standard']).toString().trim()
    ).toBe('');
    const requestedBase = process.env.PROTO_UI_BROWSER_BASE_URL;
    if (
      requestedBase &&
      !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(requestedBase).hostname)
    )
      throw new Error('An external evidence server is not allowed.');
    baseUrl = await startServer('/');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseUrl).hostname))
      throw new Error('Evidence requires this job’s own loopback documentation server.');
    browser = await chromium.launch({
      executablePath: await chromeExecutable(),
      headless: true,
      chromiumSandbox: true,
      args: ['--disable-dev-shm-usage'],
    });
  } catch (error) {
    await writeJson('neo-popover-title-setup.json', {
      candidate,
      revision,
      tree,
      result: 'blocked-before-browser',
      error: String(error),
      screenshots: [],
      unexecuted: [
        'all eight runtime/theme typography cases',
        'all four independent light-theme interaction diagnostics',
        'custom inheritance',
        'real input and lifecycle',
        '320px and 200% root text',
      ],
    });
    throw error;
  }
}, 180_000);

afterAll(async () => {
  try {
    await browser?.close();
  } finally {
    await stopServer();
  }
}, 60_000);

async function focused(locator: Locator) {
  return locator.evaluate((element) => element.matches(':focus'));
}

async function focusSnapshot(page: Page) {
  return page.evaluate(() => {
    const activeChain = [];
    let active = document.activeElement;
    while (active) {
      activeChain.push({
        tag: active.tagName.toLowerCase(),
        id: active.id,
        role: active.getAttribute('role'),
        tabIndex: (active as HTMLElement).tabIndex,
        text: active.textContent?.trim().slice(0, 120),
      });
      active = active.shadowRoot?.activeElement ?? null;
    }
    return { documentHasFocus: document.hasFocus(), activeChain };
  });
}

async function open(page: Page, trigger: Locator, domProbe?: PopoverDomProbe) {
  await domProbe?.mark('open.beforeTriggerClick');
  await trigger.click();
  await domProbe?.mark('open.afterTriggerClick');
  await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true');
  const id = await trigger.getAttribute('aria-controls');
  if (!id) throw new Error('Popover trigger must identify its content.');
  const panel = page.locator(`[id=${JSON.stringify(id)}][role="dialog"]`);
  await panel.waitFor({ state: 'visible' });
  await domProbe?.mark('open.afterPanelVisible');
  return panel;
}

async function titleFor(page: Page, panel: Locator) {
  const id = await panel.getAttribute('aria-labelledby');
  if (!id) throw new Error('The live Title must name Content.');
  const title = page.locator(`[id=${JSON.stringify(id)}]`);
  expect(await title.count()).toBe(1);
  return title;
}

async function typography(locator: Locator) {
  return locator.evaluate((element, expectedFamily) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    // Independent browser-normalized oracle; never overwrite the Title under test.
    const probe = document.createElement('span');
    probe.style.fontFamily = expectedFamily;
    document.body.append(probe);
    const expectedHeadingFamily = getComputedStyle(probe).fontFamily;
    probe.remove();
    return {
      expectedHeadingFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      fontWeight: style.fontWeight,
      fontFamily: style.fontFamily,
      resolvedHeadingFamily: style.getPropertyValue('--pui-font-heading').trim(),
      resolvedBodyFamily: style.getPropertyValue('--pui-font-sans').trim(),
      background: style.backgroundColor,
      foreground: style.color,
      borderColor: style.borderColor,
      fonts: {
        status: document.fonts.status,
        dmSansCheck: document.fonts.check('700 16px "DM Sans"'),
        // These are font availability receipts, not proof of each rendered glyph.
        faces: Array.from(document.fonts).map((face) => ({
          family: face.family,
          weight: face.weight,
          status: face.status,
        })),
      },
      ancestry: (() => {
        const entries = [];
        let ancestor = element.parentElement;
        while (ancestor && entries.length < 12) {
          const computed = getComputedStyle(ancestor);
          entries.push({
            tag: ancestor.tagName.toLowerCase(),
            theme: ancestor.getAttribute('data-theme'),
            className: ancestor.className,
            headingFamily: computed.getPropertyValue('--pui-font-heading').trim(),
            bodyFamily: computed.getPropertyValue('--pui-font-sans').trim(),
            background: computed.getPropertyValue('--pui-background').trim(),
            fontSize: computed.fontSize,
          });
          ancestor = ancestor.parentElement;
        }
        return entries;
      })(),
      text: element.textContent,
      id: element.id,
      rootSize: getComputedStyle(document.documentElement).fontSize,
      titleTokens: element.getAttribute('data-pui-style'),
      bounds: { x: box.x, right: box.right, width: box.width, height: box.height },
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  }, expectedNeoFamily);
}

async function defaultTypography(title: Locator, panel: Locator) {
  const actual = await typography(title);
  const container = await typography(panel);
  const rem = Number.parseFloat(actual.rootSize);
  expect(Number.parseFloat(actual.fontSize)).toBeCloseTo(rem, 5);
  expect(Number.parseFloat(actual.lineHeight)).toBeCloseTo(Number.parseFloat(actual.fontSize), 5);
  expect(actual.fontWeight).toBe('700');
  // Resource availability is required, but remains distinct from glyph usage.
  expect(actual.fonts.status).toBe('loaded');
  expect(actual.fonts.dmSansCheck).toBe(true);
  expect(actual.fonts.faces).toEqual(
    expect.arrayContaining([expect.objectContaining({ family: 'DM Sans', status: 'loaded' })])
  );
  for (const surface of [actual, container]) {
    expect(surface.resolvedHeadingFamily).toBe(expectedNeoFamily);
    expect(surface.resolvedBodyFamily).toBe(expectedNeoFamily);
    expect(surface.fontFamily).toBe(surface.expectedHeadingFamily);
  }
  expect(actual.fontSize).toBe(container.fontSize);
  return { title: actual, content: container };
}

for (const runtime of RUNTIMES)
  for (const scheme of COLOR_SCHEMES) {
    const id = `neo-popover-title-${runtime}-${scheme}`;
    it(
      id,
      async () => {
        let context: BrowserContext | undefined;
        let page: Page | undefined;
        let domProbe: PopoverDomProbe | undefined;
        let stage = 'created';
        let result = 'failed';
        let failure: string | undefined;
        const screenshots: unknown[] = [];
        const errors: string[] = [];
        const deniedRequests: string[] = [];
        const observations: Record<string, unknown> = {};
        try {
          context = await browser.newContext({
            viewport: { width: 1280, height: 1000 },
            colorScheme: scheme,
            reducedMotion: 'reduce',
            locale: 'en-US',
            timezoneId: 'UTC',
          });
          page = await context.newPage();
          page.setDefaultTimeout(15_000);
          page.setDefaultNavigationTimeout(30_000);
          page.on('pageerror', (error) => errors.push(`${stage}: ${String(error)}`));
          await context.route('**/*', (request) => {
            const url = new URL(request.request().url());
            if (url.origin === new URL(baseUrl).origin) return request.continue();
            deniedRequests.push(url.origin);
            return request.abort();
          });
          stage = 'navigate';
          const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
          expect(response?.status()).toBe(200);
          const previewer = page.locator('[data-previewer-id]').first();
          expect(await previewer.getAttribute('data-demo-id')).toBe(demoId);
          await previewer.scrollIntoViewIfNeeded();
          await selectRuntime(page, previewer, runtime, '[data-demo-ref="root"]', 1);
          await applyColorScheme(page, scheme);
          await page.evaluate(() => document.fonts.ready);
          const trigger = previewer.getByRole('button', {
            name: publicControls.trigger,
            exact: true,
          });
          domProbe = await startPopoverDomProbe(page, trigger);
          const capture = async (state: string, observation: unknown) => {
            const file = `${id}-${state}.png`;
            const bytes = await page!.screenshot({ path: path.join(output, file) });
            screenshots.push({
              revision,
              tree,
              demoId,
              state,
              file,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              observation,
              environment: await page!.evaluate(() => ({
                viewport: { width: innerWidth, height: innerHeight },
                dpr: devicePixelRatio,
                fonts: document.fonts.status,
                rootSize: getComputedStyle(document.documentElement).fontSize,
              })),
            });
          };
          stage = 'default-title';
          let panel = await open(page, trigger, domProbe);
          let title = await titleFor(page, panel);
          expect(await panel.getAttribute('aria-modal')).toBe('false');
          expect(await title.getAttribute('tabindex')).toBeNull();
          // Preserve the independent typography and theme-scope observations
          // before assertions so a portal/theme defect cannot erase the evidence.
          observations.default = {
            title: await typography(title),
            content: await typography(panel),
          };
          observations.themeScope = {
            boundary:
              'The public demo opts Content into Preview-owned portal theme projection; the Title recipe remains independent.',
            titleHeadingVariablePresent: Boolean(
              (observations.default as { title: { resolvedHeadingFamily: string } }).title
                .resolvedHeadingFamily
            ),
            glyphLimit:
              'CSS family and font availability do not prove the font used by every glyph.',
            debt: (observations.default as { title: { resolvedHeadingFamily: string } }).title
              .resolvedHeadingFamily
              ? null
              : 'Missing portal heading variable violates the public demo theme expectation; fallback alone cannot pass.',
          };
          await capture('default', observations.default);
          await defaultTypography(title, panel);

          stage = 'explicit-ancestor-inheritance';
          const original = await panel.evaluate((element) => {
            const node = element as HTMLElement;
            const previous = { fontSize: node.style.fontSize, lineHeight: node.style.lineHeight };
            // Explicit test fixture only: style the existing ancestor, never Title.
            node.style.fontSize = '19px';
            node.style.lineHeight = '31px';
            return previous;
          });
          const inherited = await typography(title);
          expect(inherited).toMatchObject({
            fontSize: '19px',
            lineHeight: '19px',
            fontWeight: '700',
          });
          observations.inherited = inherited;
          await capture('inherited', inherited);
          await panel.evaluate((element, previous) => {
            const node = element as HTMLElement;
            node.style.fontSize = previous.fontSize;
            node.style.lineHeight = previous.lineHeight;
          }, original);
          await defaultTypography(title, panel);

          stage = 'close-and-pointer-reopen';
          await panel.getByRole('button', { name: publicControls.close, exact: true }).click();
          await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
          panel = await open(page, trigger, domProbe);
          title = await titleFor(page, panel);
          observations.reopened = await defaultTypography(title, panel);
          await capture('reopened', observations.reopened);
          await panel.getByRole('button', { name: publicControls.close, exact: true }).click();
          await panel.waitFor({ state: 'hidden' });

          stage = 'narrow-200-percent-root-text';
          await domProbe.mark('narrow.beforeViewportChange');
          await page.setViewportSize({ width: 320, height: 1000 });
          await domProbe.mark('narrow.afterViewportChange-beforeFontChange');
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          });
          await domProbe.mark('narrow.afterFontChange-beforeTriggerScroll');
          await trigger.scrollIntoViewIfNeeded();
          await domProbe.mark('narrow.afterTriggerScroll-beforeOpen');
          panel = await open(page, trigger, domProbe);
          await domProbe.mark('narrow.afterOpen');
          title = await titleFor(page, panel);
          await title.evaluate((element) => {
            element.textContent = 'Long Popover settings title for readable narrow screen layout';
          });
          observations.narrowText = await defaultTypography(title, panel);
          const narrow = await typography(title);
          const bounds = await typography(panel);
          await domProbe.mark('narrow.afterNarrowMetrics');
          expect(bounds.bounds.x).toBeGreaterThanOrEqual(-1);
          expect(bounds.bounds.right).toBeLessThanOrEqual(321);
          expect(narrow.bounds.x).toBeGreaterThanOrEqual(bounds.bounds.x - 1);
          expect(narrow.bounds.right).toBeLessThanOrEqual(bounds.bounds.right + 1);
          expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.clientWidth + 1);
          await domProbe.mark('narrow.beforeScreenshot');
          await capture('320px-200-percent-root-text', {
            ...(observations.narrowText as object),
            limit:
              '200% root text-size fixture, not physical browser zoom or upstream pixel parity.',
          });
          await domProbe.mark('narrow.afterScreenshot-beforeFinalCloseClick');
          await panel.getByRole('button', { name: publicControls.close, exact: true }).click();
          await domProbe.mark('narrow.afterFinalCloseClick');
          await panel.waitFor({ state: 'hidden' });
          expect(errors).toEqual([]);
          expect(deniedRequests).toEqual([]);
          result = 'passed';
        } catch (error) {
          failure = String(error);
          await domProbe?.mark(`${stage}.journeyRejected`);
          if (page) {
            try {
              observations.failureFocus = await focusSnapshot(page);
              const file = `${id}-failure.png`;
              const bytes = await page.screenshot({
                path: path.join(output, file),
                timeout: 5_000,
              });
              screenshots.push({
                revision,
                tree,
                stage,
                file,
                sha256: createHash('sha256').update(bytes).digest('hex'),
              });
            } catch (captureError) {
              errors.push(`failure capture: ${String(captureError)}`);
            }
          }
          throw error;
        } finally {
          try {
            observations.publicDomTimeline = await domProbe?.finish();
            await writeJson(`${id}.json`, {
              revision,
              tree,
              references,
              demoId,
              runtime,
              scheme,
              stage,
              result,
              failure,
              errors,
              deniedRequests,
              observations,
              screenshots,
              browser: browser.version(),
            });
          } finally {
            await context?.close();
          }
        }
      },
      120_000
    );
  }

// Public-demo interaction diagnostics with an explicit outside consumer remain
// separate from typography.
// Existing Shadcn/source regression assertions remain unchanged; this observational
// case does not claim the next native Tab must land on a named outside button.
for (const runtime of RUNTIMES) {
  const id = `neo-popover-title-interaction-diagnostic-${runtime}-light`;
  it(
    id,
    async () => {
      let context: BrowserContext | undefined;
      let page: Page | undefined;
      let outsideFixture: JSHandle<HTMLButtonElement> | undefined;
      let stage = 'created';
      let result = 'failed';
      let failure: string | undefined;
      const errors: string[] = [];
      const deniedRequests: string[] = [];
      const observations: Record<string, unknown> = {};
      const screenshots: unknown[] = [];
      try {
        context = await browser.newContext({
          viewport: { width: 1280, height: 1000 },
          colorScheme: 'light',
          reducedMotion: 'reduce',
          locale: 'en-US',
          timezoneId: 'UTC',
        });
        page = await context.newPage();
        page.setDefaultTimeout(15_000);
        page.on('pageerror', (error) => errors.push(`${stage}: ${String(error)}`));
        await context.route('**/*', (request) => {
          const url = new URL(request.request().url());
          if (url.origin === new URL(baseUrl).origin) return request.continue();
          deniedRequests.push(url.origin);
          return request.abort();
        });
        stage = 'navigate';
        const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
        expect(response?.status()).toBe(200);
        const previewer = page.locator('[data-previewer-id]').first();
        expect(await previewer.getAttribute('data-demo-id')).toBe(demoId);
        await previewer.scrollIntoViewIfNeeded();
        await selectRuntime(page, previewer, runtime, '[data-demo-ref="root"]', 1);
        await applyColorScheme(page, 'light');
        const trigger = previewer.getByRole('button', {
          name: publicControls.trigger,
          exact: true,
        });
        outsideFixture = await previewer.evaluateHandle((element) => {
          const outside = document.createElement('button');
          outside.type = 'button';
          outside.dataset.neoPopoverOutsideFixture = '';
          outside.textContent = 'Outside focus target';
          element.before(outside);
          return outside;
        });
        const outside = page.locator('[data-neo-popover-outside-fixture]');
        expect(await outside.count()).toBe(1);
        observations.outsideConsumer = interactionFixture;
        let panel = await open(page, trigger);
        const capture = async (state: string) => {
          const file = `${id}-${state}.png`;
          const bytes = await page!.screenshot({ path: path.join(output, file) });
          screenshots.push({
            revision,
            tree,
            demoId,
            state,
            file,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          });
        };

        stage = 'title-name-lifecycle-diagnostic';
        if (runtime === 'wc') {
          let title = await titleFor(page, panel);
          const titleId = await title.getAttribute('id');
          const titleLocation = await title.evaluateHandle((element) => ({
            parent: element.parentElement,
            nextSibling: element.nextSibling,
            text: element.textContent,
          }));
          await title.evaluate((element) => {
            element.textContent = 'Updated Popover settings';
          });
          await expect
            .poll(() =>
              page!
                .getByRole('dialog', {
                  name: 'Updated Popover settings',
                  exact: true,
                })
                .count()
            )
            .toBe(1);
          const retainedTitle = await title.elementHandle();
          if (!retainedTitle) throw new Error('Title handle disappeared.');
          await retainedTitle.evaluate((element) => element.remove());
          await expect.poll(() => panel.getAttribute('aria-labelledby')).toBeNull();
          observations.titleAfterRemoval = {
            labelledBy: await panel.getAttribute('aria-labelledby'),
            fallbackLabel: await panel.getAttribute('aria-label'),
            knownDebt:
              'Fallback naming is observed on the current Dimensions consumer separately from Title typography; this is not complete naming acceptance.',
          };
          await capture('title-removed');
          await titleLocation.evaluate((location, child) => {
            if (!location.parent) throw new Error('Original Title parent disappeared.');
            location.parent.insertBefore(child, location.nextSibling);
          }, retainedTitle);
          await retainedTitle.dispose();
          title = await titleFor(page, panel);
          expect(await title.getAttribute('id')).toBe(titleId);
          await title.evaluate(
            (element, text) => {
              element.textContent = text;
            },
            await titleLocation.evaluate((location) => location.text)
          );
          await titleLocation.dispose();
          observations.titleLifecycle =
            'WC native disconnect/reconnect at the original parent observed; fallback-label behavior is reported separately.';
        } else {
          observations.titleLifecycle =
            'Renderer-driven isolated Title removal/remount remains untested.';
        }

        stage = 'native-tab-target-diagnostic';
        observations.beforeTab = await focusSnapshot(page);
        await page.keyboard.press('Tab');
        observations.afterTab = {
          ...(await focusSnapshot(page)),
          outsideFocused: await focused(outside),
          triggerExpanded: await trigger.getAttribute('aria-expanded'),
          panelVisible: await panel.isVisible(),
          limit:
            'Observed native Tab target only; no assumption that one Tab reaches the named Outside button.',
        };
        await capture('native-tab-target');

        stage = 'explicit-outside-click';
        if ((await trigger.getAttribute('aria-expanded')) !== 'true')
          panel = await open(page, trigger);
        await panel.waitFor({ state: 'visible' });
        expect(await trigger.getAttribute('aria-expanded')).toBe('true');
        observations.beforeExplicitOutsideClick = {
          ...(await focusSnapshot(page)),
          triggerExpanded: await trigger.getAttribute('aria-expanded'),
          panelVisible: await panel.isVisible(),
        };
        await outside.click();
        await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
        await panel.waitFor({ state: 'hidden' });
        await expect.poll(() => focused(outside)).toBe(true);
        observations.explicitOutsideClick = {
          ...(await focusSnapshot(page)),
          closed: true,
          outsideFocused: true,
          input:
            'Playwright pointer click on the explicit native outside consumer; may dismiss via pointer.outside before focus moves. Not a pure-focus or Tab-order claim.',
        };
        await capture('explicit-outside-click');

        stage = 'escape-and-focus-return';
        panel = await open(page, trigger);
        await page.keyboard.press('Escape');
        await panel.waitFor({ state: 'hidden' });
        await expect.poll(() => focused(trigger)).toBe(true);
        observations.escape = {
          ...(await focusSnapshot(page)),
          triggerFocused: true,
          closed: true,
        };
        expect(errors).toEqual([]);
        expect(deniedRequests).toEqual([]);
        result = 'observed-and-explicit-interactions-passed-with-recorded-debt';
      } catch (error) {
        failure = String(error);
        if (page) {
          try {
            observations.failureFocus = await focusSnapshot(page);
            const file = `${id}-failure.png`;
            const bytes = await page.screenshot({ path: path.join(output, file), timeout: 5_000 });
            screenshots.push({
              revision,
              tree,
              stage,
              file,
              sha256: createHash('sha256').update(bytes).digest('hex'),
            });
          } catch (captureError) {
            errors.push(`failure capture: ${String(captureError)}`);
          }
        }
        throw error;
      } finally {
        try {
          await writeJson(`${id}.json`, {
            candidate,
            revision,
            tree,
            references,
            demoId,
            publicControls,
            interactionFixture,
            runtime,
            scheme: 'light',
            coverage:
              'public-demo interaction diagnostics with an explicit native outside consumer, not complete naming or natural Tab-order acceptance',
            stage,
            result,
            failure,
            errors,
            deniedRequests,
            observations,
            screenshots,
            browser: browser.version(),
          });
        } finally {
          try {
            await outsideFixture
              ?.evaluate((element) => element.remove())
              .finally(() => outsideFixture?.dispose());
          } finally {
            await context?.close();
          }
        }
      }
    },
    120_000
  );
}
