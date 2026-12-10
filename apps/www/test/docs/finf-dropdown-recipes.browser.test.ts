// @vitest-environment node
// Browser paint and real input evidence only; no native GPUI/Qt or upstream pixel-diff claim.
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
  type Locator,
  type Page,
} from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type * as DropdownEvidence from './finf-dropdown-recipe-evidence';
import {
  RUNTIMES,
  COLOR_SCHEMES,
  chromeExecutable,
  startServer,
  stopServer,
  selectRuntime,
  applyColorScheme,
} from '../helpers/browser-harness';
import {
  DROPDOWN_DEMOS,
  dropdownPreviewSelector,
  dropdownFixtureSelector,
  dropdownEvidenceRecipes,
  dropdownInsetRem,
  observeDropdownItem,
  observeDropdownGeometry,
  observeDropdownGeometries,
  channelsClose,
  hasNamedDropdownGroup,
  type DropdownRecipe,
} from './finf-dropdown-recipe-evidence';

const ROUTE = '/en/ui-libraries/shadcn/dropdown-menu/';
const output =
  process.env.PUI_FINF_FEATURE_EVIDENCE_DIR ?? path.join(tmpdir(), 'pui-finf-dropdown-evidence');
const revision = execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}']).toString().trim();
const references = {
  upstreamCommit: '02cad61166c4c20edbc8a3f71bd720eed4c1f49b',
  url: 'https://github.com/shadcn-ui/ui/blob/02cad61166c4c20edbc8a3f71bd720eed4c1f49b/apps/v4/registry/new-york-v4/ui/dropdown-menu.tsx',
  criteria: [
    'P-SHADCN-DROPDOWN-MENU-ITEM-DESTRUCTIVE-PALETTE',
    'P-SHADCN-DROPDOWN-MENU-LABEL-INSET',
  ],
  limits:
    'Fixed New York fixture tint and physical-left inset; public Rhea inset uses its authored style scope. Pressed is the local New York same-palette extension. No upstream pixel-comparison or native/packed acceptance claim.',
};
const writeJson = (name: string, value: unknown) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n');
let browser: Browser;
let baseUrl = '';
beforeAll(async () => {
  await mkdir(output, { recursive: true });
  await writeJson('dropdown-source.json', {
    revision,
    tree,
    references,
    demos: DROPDOWN_DEMOS,
    runtimes: RUNTIMES,
    schemes: COLOR_SCHEMES,
    recipes: dropdownEvidenceRecipes,
    expectedCases: dropdownEvidenceRecipes.length * RUNTIMES.length * COLOR_SCHEMES.length,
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
      throw new Error('Evidence requires the job’s own loopback documentation server.');
    browser = await chromium.launch({
      executablePath: await chromeExecutable(),
      headless: true,
      chromiumSandbox: true,
      args: ['--disable-dev-shm-usage'],
    });
  } catch (error) {
    await writeJson('dropdown-setup.json', {
      revision,
      tree,
      result: 'blocked-before-browser',
      error: String(error),
      screenshots: [],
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

async function hasFocus(locator: Locator) {
  return locator.evaluate((element) => element === document.activeElement);
}
async function openMenu(page: Page, trigger: Locator) {
  await trigger.click();
  await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true');
  const id = await trigger.getAttribute('aria-controls');
  if (!id) throw new Error('The selected demo trigger must identify its own menu.');
  const menu = page.locator(`[id=${JSON.stringify(id)}][role="menu"]`);
  // The trigger can publish its expanded state before the host mounts the menu.
  await menu.waitFor({ state: 'visible' });
  expect(await menu.count()).toBe(1);
  // Observe the real enter animation; do not inject CSS or hide it with a sleep.
  await expect
    .poll(
      () =>
        menu.evaluate((element) => {
          const style = getComputedStyle(element);
          return (
            style.opacity === '1' &&
            ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(style.transform) &&
            element.getAnimations().every((animation) => animation.playState === 'finished')
          );
        }),
      { timeout: 10_000 }
    )
    .toBe(true);
  return menu;
}
async function palette(item: Locator, percent: number) {
  await expect
    .poll(
      async () => {
        const value = await observeDropdownItem(item, percent);
        return (
          channelsClose(value.backgroundRgba, value.expectedBackgroundRgba) &&
          channelsClose(value.foregroundRgba, value.expectedForegroundRgba) &&
          value.iconRgba !== null &&
          channelsClose(value.iconRgba, value.expectedForegroundRgba)
        );
      },
      { timeout: 10_000 }
    )
    .toBe(true);
  return observeDropdownItem(item, percent);
}
async function icon(item: Locator, pathFragment: string) {
  await expect
    .poll(async () => (await observeDropdownGeometry(item)).icon?.shapes ?? 0)
    .toBeGreaterThan(0);
  const value = await observeDropdownGeometry(item);
  expect(value.icon).toMatchObject({ width: 16, height: 16, viewBox: '0 0 24 24' });
  expect(value.icon!.paths.join('|')).toContain(pathFragment);
  return value;
}

async function mountNewYork(
  page: Page,
  recipe: DropdownRecipe,
  runtime: (typeof RUNTIMES)[number]
) {
  return page.evaluateHandle(
    async ({ recipe, runtime }) => {
      const browserImport = new Function('url', 'return import(url)') as (
        url: string
      ) => Promise<unknown>;
      const { mountNewYorkDropdownFixture } = (await browserImport(
        '/test/docs/finf-dropdown-recipe-evidence.ts'
      )) as typeof DropdownEvidence;
      return mountNewYorkDropdownFixture(recipe, runtime);
    },
    { recipe, runtime }
  );
}

for (const { recipe, profile } of dropdownEvidenceRecipes)
  for (const runtime of RUNTIMES)
    for (const scheme of COLOR_SCHEMES)
      it(`Dropdown ${recipe} ${profile} ${runtime} ${scheme} actual recipe paint and native input`, async () => {
        const id = `dropdown-${recipe}-${profile}-${runtime}-${scheme}`;
        const screenshots: unknown[] = [];
        const errors: unknown[] = [];
        const deniedRequests: string[] = [];
        let stage = 'created';
        let result = 'failed';
        let failure: string | undefined;
        let mouseHeld = false;
        let context: BrowserContext | undefined;
        let diagnosticPage: Page | undefined;
        let fixture: Awaited<ReturnType<typeof mountNewYork>> | undefined;
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        let watchdogExpired = false;
        try {
          context = await browser.newContext({
            viewport: { width: 1280, height: 1000 },
            colorScheme: scheme,
            reducedMotion: 'reduce',
          });
          const page = await context.newPage();
          page.setDefaultTimeout(15_000);
          page.setDefaultNavigationTimeout(30_000);
          diagnosticPage = page;
          watchdog = setTimeout(() => {
            watchdogExpired = true;
            void context
              ?.close()
              .catch((error) => errors.push({ stage: 'watchdog-close', message: String(error) }));
          }, 80_000);
          page.on('pageerror', (error) =>
            errors.push({ stage, url: page.url(), message: String(error) })
          );
          await context.route('**/*', (route) => {
            const requestUrl = new URL(route.request().url());
            if (requestUrl.origin === new URL(baseUrl).origin) return route.continue();
            deniedRequests.push(requestUrl.origin);
            return route.abort();
          });
          stage = 'navigate';
          const response = await page.goto(`${baseUrl}${ROUTE}`, { waitUntil: 'networkidle' });
          expect(response?.status()).toBe(200);
          const publicPreviewer = page.locator(dropdownPreviewSelector(recipe));
          expect(await publicPreviewer.count()).toBe(1);
          await publicPreviewer.scrollIntoViewIfNeeded();
          await publicPreviewer.waitFor({ state: 'visible' });
          stage = 'runtime-readiness';
          const triggerSelector =
            recipe === 'basic' ? '[aria-haspopup="menu"]' : '[data-demo-ref="trigger"]';
          await selectRuntime(page, publicPreviewer, runtime, triggerSelector, 1);
          await applyColorScheme(page, scheme);
          let previewer = publicPreviewer;
          if (profile === 'new-york-v4') {
            stage = 'new-york-fixture';
            fixture = await mountNewYork(page, recipe, runtime);
            expect(
              await fixture.evaluate(({ publicProfile, fixtureProfile }) => ({
                publicProfile,
                fixtureProfile,
              }))
            ).toEqual({ publicProfile: 'rhea', fixtureProfile: 'new-york-v4' });
            previewer = page.locator(dropdownFixtureSelector(recipe));
          }
          const trigger = previewer.locator(triggerSelector);
          expect(await trigger.count()).toBe(1);
          const capture = async (state: string, observation: unknown, menu?: Locator) => {
            stage = `capture:${state}`;
            // Full viewport includes the selected trigger AND its portalled menu.
            const file = `${id}-${state}.png`;
            const bytes = await page.screenshot({ path: path.join(output, file) });
            screenshots.push({
              revision,
              tree,
              demoId: DROPDOWN_DEMOS[recipe],
              profile,
              state,
              file,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              observation,
              triggerBox: await trigger.boundingBox(),
              menuBox: menu ? await menu.boundingBox() : null,
            });
          };
          stage = 'open';
          let menu = await openMenu(page, trigger);
          const ref = (name: string) => menu.locator(`[data-demo-ref="${name}"]`);
          if (recipe === 'destructive') {
            const items = menu.getByRole('menuitem');
            expect(await items.count()).toBe(4);
            expect(await items.allTextContents()).toEqual(['Edit', 'Share', 'Archive', 'Delete']);
            expect(await menu.locator('[role="menuitem"][aria-disabled="true"]').count()).toBe(0);
            const item = ref('delete');
            await expect.poll(() => hasFocus(ref('edit'))).toBe(true);
            await page.mouse.move(0, 0);
            await expect
              .poll(async () => (await observeDropdownItem(item, 0)).backgroundRgba[3])
              .toBe(0);
            const rest = await observeDropdownItem(item, 0);
            expect(channelsClose(rest.foregroundRgba, rest.expectedForegroundRgba)).toBe(true);
            const icons = [];
            for (const [name, shape] of [
              ['edit', 'M21.174'],
              ['share', 'M12 2v13'],
              ['archive', 'M10 12h4'],
              ['delete', 'M3 6h18'],
            ])
              icons.push({ name, geometry: await icon(ref(name!), shape!) });
            expect(await menu.locator('svg').count()).toBe(4);
            await capture('rest', { rest, icons }, menu);
            stage = 'keyboard-focus';
            for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowDown');
            await expect.poll(() => hasFocus(item)).toBe(true);
            await expect.poll(() => item.getAttribute('data-focus-visible')).not.toBeNull();
            const percent = scheme === 'dark' ? 20 : 10;
            await capture('focus', await palette(item, percent), menu);
            stage = 'pointer-pressed';
            await item.hover();
            await page.mouse.down();
            mouseHeld = true;
            await expect.poll(() => item.getAttribute('data-pressed')).not.toBeNull();
            expect(await trigger.getAttribute('aria-expanded')).toBe('true');
            await capture('pressed', await palette(item, percent), menu);
            // Release away from the command, then Escape: avoid synthesizing a command.
            await page.mouse.move(0, 0);
            await page.mouse.up();
            mouseHeld = false;
            await page.keyboard.press('Escape');
            await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
            await expect.poll(() => hasFocus(trigger)).toBe(true);
            stage = 'disabled-keyboard';
            if (!fixture) throw new Error('Destructive evidence requires its New York fixture.');
            // The current public recipe has one Delete Item. Keep the disabled
            // owner check by updating that same Item, then restore it below.
            await fixture.evaluate((view) => view.setDeleteDisabled(true));
            await fixture.evaluate((view) => view.observeSelects());
            menu = await openMenu(page, trigger);
            await expect.poll(() => hasFocus(ref('edit'))).toBe(true);
            await page.keyboard.press('End');
            const disabled = ref('delete');
            await expect.poll(() => hasFocus(disabled)).toBe(true);
            expect(await observeDropdownItem(disabled, percent)).toMatchObject({
              disabled: 'true',
              opacity: '0.5',
              pointerEvents: 'none',
            });
            for (const key of ['Enter', 'Space']) {
              await page.keyboard.press(key);
              expect(await fixture.evaluate((view) => view.selections)).toEqual([]);
              expect(await hasFocus(disabled)).toBe(true);
              expect(await trigger.getAttribute('aria-expanded')).toBe('true');
            }
            await capture('disabled', await palette(disabled, percent), menu);
            stage = 'activate';
            await fixture.evaluate((view) => view.setDeleteDisabled(false));
            await expect.poll(() => disabled.getAttribute('aria-disabled')).toBe('false');
            await page.keyboard.press('ArrowUp');
            await expect.poll(() => hasFocus(ref('archive'))).toBe(true);
            await page.keyboard.press('ArrowDown');
            await expect.poll(() => hasFocus(ref('delete'))).toBe(true);
            await page.keyboard.press('Enter');
            expect(await fixture.evaluate((view) => view.selections)).toEqual([
              { value: 'delete', reason: 'keyboard' },
            ]);
          } else if (recipe === 'basic') {
            stage = 'disabled-keyboard';
            await fixture!.evaluate((view) => view.observeSelects());
            const row = (name: string) => menu.getByRole('menuitem', { name, exact: true });
            await expect.poll(() => hasFocus(row('Profile'))).toBe(true);
            await page.keyboard.press('End');
            const disabled = row('API');
            await expect.poll(() => hasFocus(disabled)).toBe(true);
            const paint = await disabled.evaluate((element) => ({
              disabled: element.getAttribute('aria-disabled'),
              opacity: getComputedStyle(element).opacity,
              pointerEvents: getComputedStyle(element).pointerEvents,
            }));
            expect(paint).toEqual({
              disabled: 'true',
              opacity: '0.5',
              pointerEvents: 'none',
            });
            for (const key of ['Enter', 'Space']) {
              await page.keyboard.press(key);
              expect(await fixture!.evaluate((view) => view.selections)).toEqual([]);
              expect(await hasFocus(disabled)).toBe(true);
              expect(await trigger.getAttribute('aria-expanded')).toBe('true');
            }
            await capture('disabled', paint, menu);
            stage = 'activate-support';
            await page.keyboard.press('ArrowUp');
            await expect.poll(() => hasFocus(row('Support'))).toBe(true);
            await page.keyboard.press('Enter');
            expect(await fixture!.evaluate((view) => view.selections)).toEqual([
              { value: 'support', reason: 'keyboard' },
            ]);
          } else {
            await expect.poll(() => hasFocus(ref('copy'))).toBe(true);
            expect(await menu.getByRole('menuitem').count()).toBe(4);
            expect(await menu.locator('svg').count()).toBe(2);
            const refs = ['copy', 'cut', 'actions-label', 'more-label', 'paste', 'rename'] as const;
            let layout = await observeDropdownGeometries(menu, refs);
            // Every position must come from a single settled browser sample.
            await expect
              .poll(
                async () => {
                  layout = await observeDropdownGeometries(menu, refs);
                  return (
                    layout.settled &&
                    (layout.parts.copy.icon?.shapes ?? 0) > 0 &&
                    (layout.parts.cut.icon?.shapes ?? 0) > 0
                  );
                },
                { timeout: 10_000 }
              )
              .toBe(true);
            const {
              copy,
              cut,
              'actions-label': label,
              'more-label': inset,
              paste,
              rename,
            } = layout.parts;
            for (const [glyph, fragment] of [
              [copy.icon, 'M4 16'],
              [cut.icon, 'M8.12 8.12'],
            ] as const) {
              expect(glyph).toMatchObject({ width: 16, height: 16, viewBox: '0 0 24 24' });
              expect(glyph!.paths.join('|')).toContain(fragment);
            }
            const insetRem = dropdownInsetRem[profile];
            expect(label.paddingLeft).toBeCloseTo(label.rem * 0.5, 3);
            for (const measured of [inset, paste, rename]) {
              expect(measured.paddingLeft).toBeCloseTo(measured.rem * insetRem, 3);
              expect(measured.textX).not.toBeNull();
              expect(measured.textX! - measured.x).toBeCloseTo(measured.rem * insetRem, 3);
              expect(measured.icon).toBeNull();
            }
            if (profile === 'new-york-v4') {
              expect(Math.abs(paste.textX! - copy.textX!)).toBeLessThan(0.5);
            } else {
              // Rhea retains the same icon and gap with a shorter inset.
              expect(copy.x).toBeCloseTo(paste.x, 3);
              expect(copy.textX! - paste.textX!).toBeCloseTo(
                copy.paddingLeft + copy.icon!.width + copy.rem * 0.5 - paste.paddingLeft,
                3
              );
            }
            expect(Math.abs(inset.textX! - rename.textX!)).toBeLessThan(0.5);
            for (const [group, labelName] of [
              ['actions-group', 'actions-label'],
              ['more-group', 'more-label'],
            ]) {
              const labelId = await ref(labelName!).getAttribute('id');
              expect(labelId).toBeTruthy();
              expect(
                hasNamedDropdownGroup(
                  await ref(group!).getAttribute('role'),
                  await ref(group!).getAttribute('aria-labelledby'),
                  labelId
                )
              ).toBe(true);
              expect(await ref(labelName!).getAttribute('tabindex')).toBeNull();
            }
            await capture('inset', { copy, cut, label, inset, paste, rename }, menu);
            // Set the consumer author boundary: Starlight's nearer main[dir] overrides html.
            // Never write direction on the portalled menu or inject its computed-style answer.
            // The visible demo button updates inset through the normal runtime renderer API.
            const originalDirection = await previewer.getAttribute('dir');
            for (const direction of ['ltr', 'rtl'] as const) {
              await previewer.evaluate(
                (element, dir) => element.setAttribute('dir', dir),
                direction
              );
              await expect
                .poll(() => trigger.evaluate((element) => getComputedStyle(element).direction))
                .toBe(direction);
              await expect
                .poll(() => menu.evaluate((element) => getComputedStyle(element).direction))
                .toBe(direction);
              for (const [step, enabled] of [true, false, true].entries()) {
                if (step > 0) {
                  await page.keyboard.press('Escape');
                  await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
                  await previewer.locator('[data-demo-ref="toggle-inset"]').click();
                  menu = await openMenu(page, trigger);
                }
                const observations = [];
                for (const name of ['more-label', 'paste', 'rename']) {
                  await expect
                    .poll(async () => {
                      const geometry = await observeDropdownGeometry(ref(name));
                      return geometry.paddingLeft / geometry.rem;
                    })
                    .toBe(enabled ? insetRem : 0.5);
                  const geometry = await observeDropdownGeometry(ref(name));
                  expect(geometry.paddingRight).toBeCloseTo(geometry.rem * 0.5, 3);
                  expect(geometry.direction).toBe(direction);
                  observations.push({ name, ...geometry });
                }
                await capture(
                  `inset-${direction}-${step}-${enabled ? 'on' : 'off'}`,
                  observations,
                  menu
                );
              }
            }
            await previewer.evaluate((element, original) => {
              if (original === null) element.removeAttribute('dir');
              else element.setAttribute('dir', original);
            }, originalDirection);
            stage = 'passive-label-navigation';
            for (const next of ['cut', 'paste', 'rename']) {
              await page.keyboard.press('ArrowDown');
              await expect.poll(() => hasFocus(ref(next))).toBe(true);
            }
            await page.keyboard.press('End');
            await expect.poll(() => hasFocus(ref('rename'))).toBe(true);
            await page.keyboard.press('Home');
            await expect.poll(() => hasFocus(ref('copy'))).toBe(true);
            await page.keyboard.press('Escape');
            await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
            await expect.poll(() => hasFocus(trigger)).toBe(true);
            menu = await openMenu(page, trigger);
            await ref('paste').click();
          }
          stage = 'closed';
          await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
          await expect.poll(() => hasFocus(trigger)).toBe(true);
          await menu.waitFor({ state: 'hidden' });
          await capture('closed', { focused: await hasFocus(trigger) });
          if (fixture) {
            await fixture.evaluate((view) => view.destroy());
            await fixture.dispose();
            fixture = undefined;
          }
          expect(watchdogExpired).toBe(false);
          expect(errors).toEqual([]);
          expect(deniedRequests).toEqual([]);
          result = 'passed';
        } catch (error) {
          failure = String(error);
          const file = `${id}-failure.png`;
          try {
            if (!diagnosticPage) throw new Error('No page was created for a failure screenshot.');
            const bytes = await diagnosticPage.screenshot({
              path: path.join(output, file),
              timeout: 5_000,
            });
            screenshots.push({
              revision,
              tree,
              state: 'failure',
              stage,
              file,
              sha256: createHash('sha256').update(bytes).digest('hex'),
            });
          } catch (captureError) {
            errors.push({ stage: 'failure-capture', message: String(captureError) });
          }
          throw error;
        } finally {
          if (watchdog) clearTimeout(watchdog);
          if (mouseHeld) await diagnosticPage?.mouse.up().catch(() => {});
          await fixture
            ?.evaluate((view) => view.destroy())
            .catch((error) => {
              errors.push({ stage: 'new-york-fixture-cleanup', message: String(error) });
            });
          try {
            await writeJson(`${id}.json`, {
              revision,
              tree,
              references,
              demoId: DROPDOWN_DEMOS[recipe],
              profile,
              runtime,
              scheme,
              result,
              stage,
              failure,
              errors,
              deniedRequests,
              watchdogExpired,
              browser: browser.version(),
              screenshots,
            });
          } finally {
            await context?.close();
          }
        }
      }, 90_000);
