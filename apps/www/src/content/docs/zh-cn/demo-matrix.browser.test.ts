// @vitest-environment node

import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RUNTIMES, launchBrowser, startServer, stopServer } from './browser-harness';
import {
  matrixHostsReady,
  collectMatrixReadinessDiagnostics,
  type InteractiveFact,
} from './demo-matrix-observation';

import { startMatrixStartupDiagnostic } from './demo-matrix-startup-diagnostic';
import { collectMatrixAccessibilityFacts } from './demo-matrix-accessibility';
import { waitForMatrixInitialization } from './demo-matrix-activation';
import { release03Representatives } from '../../../../test/demo-matrix-representatives';

const MATRIX_ROUTE = '/zh-cn/internal/demo-matrix/';

type MatrixFacts = {
  demos: number;
  previewers: number;
  initialized: number;
  errors: number;
  errorDetails: string[];
  overflow: number;
  overflowDetails: Array<{
    demoId: string;
    adapter: string;
    tag: string;
    ref: string | null;
    className: string;
    text: string;
    left: number;
    right: number;
    width: number;
    outside: number;
    clippingAncestor: string | null;
  }>;
  adapterColumns: string;
  adapterColumnCount: number;
  runtimeRows: Record<string, number>;
  unavailable: string[];
};

const INTERACTIVE_ROLES = [
  'button',
  'checkbox',
  'combobox',
  'menuitem',
  'radio',
  'switch',
  'tab',
  'textbox',
] as const;

type MatrixDiagnosticState = {
  caseName: string;
  phase: string;
  sequence: number;
  pageErrors: Array<{ name: string; message: string; stack: string | null; at: string }>;
  startupDiagnostic?: Awaited<ReturnType<typeof startMatrixStartupDiagnostic>>;
};
const matrixDiagnostics = new WeakMap<Page, MatrixDiagnosticState>();
const diagnosticSourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

async function persistReadinessDiagnostic(
  page: Page,
  phase: string,
  outcome: string,
  error?: unknown
): Promise<void> {
  const state = matrixDiagnostics.get(page);
  if (!state) return;
  state.phase = phase;
  const sequence = ++state.sequence;
  const header = {
    sourceSha: diagnosticSourceSha,
    caseName: state.caseName,
    phase,
    outcome,
    sequence,
    at: new Date().toISOString(),
    viewport: page.viewportSize(),
    error:
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack ?? null }
        : error == null
          ? null
          : String(error),
  };
  // Emit before any page evaluation so a blocked renderer cannot erase the
  // precise case/phase at the outer runner's existing termination boundary.
  console.log(`[demo-matrix-readiness] ${JSON.stringify(header)}`);
  const root =
    process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;
  if (!root) return;
  const directory = join(root, 'demo-matrix', 'readiness');
  const file = join(
    directory,
    `${page.viewportSize()?.width ?? 0}-${state.caseName.replace(/[^a-zA-Z0-9]+/g, '-').slice(-110)}-${sequence}-${phase}.json`
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await mkdir(directory, { recursive: true });
    // Write the durable header first. Snapshot timeout affects diagnostics only,
    // never either original 60-second wait, assertions, or availability.
    await writeFile(
      file,
      JSON.stringify(
        { ...header, pageErrors: [...state.pageErrors], snapshot: null, snapshotStatus: 'pending' },
        null,
        2
      )
    );
    const snapshot = await Promise.race([
      page.evaluate(collectMatrixReadinessDiagnostics, RUNTIMES.length),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Read-only diagnostic snapshot unavailable within 1000ms')),
          1000
        );
      }),
    ]);
    await writeFile(
      file,
      JSON.stringify(
        { ...header, pageErrors: [...state.pageErrors], snapshot, snapshotStatus: 'captured' },
        null,
        2
      )
    );
  } catch (snapshotError) {
    console.error(`[demo-matrix-diagnostic-unavailable] ${String(snapshotError)}`);
    await writeFile(
      file,
      JSON.stringify(
        {
          ...header,
          pageErrors: [...state.pageErrors],
          snapshot: null,
          snapshotStatus: 'unavailable',
          snapshotError: String(snapshotError),
        },
        null,
        2
      )
    ).catch((writeError) =>
      console.error(`[demo-matrix-diagnostic-write-error] ${String(writeError)}`)
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function observeMatrixWait(
  page: Page,
  phase: string,
  wait: () => Promise<unknown>
): Promise<void> {
  await persistReadinessDiagnostic(page, phase, 'started');
  try {
    await wait();
  } catch (error) {
    await persistReadinessDiagnostic(page, phase, 'failed', error);
    throw error;
  }
  await persistReadinessDiagnostic(page, phase, 'passed');
}

async function openMatrixRoute(viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const state: MatrixDiagnosticState = {
    caseName: expect.getState().currentTestName ?? 'unknown-case',
    phase: 'route-open',
    sequence: 0,
    pageErrors: [],
  };
  matrixDiagnostics.set(page, state);
  // Forward browser-side milestones as they happen. After a timeout the
  // renderer may be too busy to return a new diagnostic snapshot.
  const progressPrefix = '[demo-matrix-progress] ';
  page.on('console', (message) => {
    const line = message.text();
    if (!line.startsWith(progressPrefix)) return;
    console.log(
      `${progressPrefix}${JSON.stringify({
        sourceSha: diagnosticSourceSha,
        caseName: state.caseName,
        viewport: page.viewportSize(),
        ...JSON.parse(line.slice(progressPrefix.length)),
      })}`
    );
  });
  page.on('pageerror', (error) => {
    const entry = {
      name: error.name,
      message: error.message.slice(0, 8000),
      stack: error.stack?.slice(0, 8000) ?? null,
      at: new Date().toISOString(),
    };
    if (state.pageErrors.length < 100) state.pageErrors.push(entry);
    console.error(
      `[demo-matrix-pageerror] ${JSON.stringify({ sourceSha: diagnosticSourceSha, caseName: state.caseName, phase: state.phase, ...entry })}`
    );
  });
  const evidenceDirectory =
    process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;
  if (
    process.env.PROTO_UI_MATRIX_STARTUP_PROFILE === '1' &&
    evidenceDirectory &&
    state.caseName.endsWith(
      'mounts the 0.3 prototype representative set in every official Web adapter'
    )
  ) {
    state.startupDiagnostic = await startMatrixStartupDiagnostic(page, {
      enabled: true,
      directory: evidenceDirectory,
      sourceSha: diagnosticSourceSha,
      caseName: state.caseName,
      origin: new URL(baseUrl).origin,
      phase: () => state.phase,
      // This suite launches and exclusively owns the Browser. Browser-wide
      // tracing/counters require their own opt-in in addition to page profiling.
      ownedBrowser: process.env.PROTO_UI_MATRIX_BROWSER_DIAGNOSTIC === '1' ? browser : undefined,
    });
  }
  await persistReadinessDiagnostic(page, 'route-open', 'started');
  try {
    // Preserve openRoute's exact navigation and first-visible-preview boundary.
    await page.goto(`${baseUrl}${MATRIX_ROUTE}`, { waitUntil: 'networkidle' });
    await page.locator('[data-previewer-id]').first().waitFor({ state: 'visible' });
    // The Matrix page owns its demo modules. The development server delivers
    // and transforms them one at a time, which is the page load that precedes
    // the initialization phase. Delivering them here keeps the inited-count
    // deadline below measuring previewer initialization, not module delivery.
    // The page-owned bootstrap installs delivery on the current Matrix element;
    // Astro retirement revokes that callback rather than retaining a global API.
    await page.waitForFunction(() => {
      const matrix = document.querySelector<HTMLElement & { warmDemoModules?: unknown }>(
        '[data-demo-matrix]'
      );
      return typeof matrix?.warmDemoModules === 'function';
    });
    const delivery = await page.evaluate(async () => {
      const matrix = document.querySelector<
        HTMLElement & {
          warmDemoModules?: () => Promise<{ delivered: number; registered: number } | null>;
        }
      >('[data-demo-matrix]');
      const result = await matrix?.warmDemoModules?.();
      if (!result) throw new Error('The current Matrix module delivery was retired.');
      return result;
    });
    console.log(
      `[demo-matrix-readiness] demo modules delivered: ${delivery.delivered}/${delivery.registered}`
    );
    // Every registered demo module has to reach the browser. A module that
    // fails to load is dropped by the delivery step, and the Matrix would then
    // measure an initialization phase over fewer demos than it claims.
    expect(delivery.registered).toBeGreaterThan(0);
    expect(delivery.delivered).toBe(delivery.registered);
    await retainRepresentativeDemos(page);
  } catch (error) {
    await persistReadinessDiagnostic(page, 'route-open', 'failed', error);
    await state.startupDiagnostic?.finish();
    await context.close();
    throw error;
  }
  await persistReadinessDiagnostic(page, 'route-open', 'passed');
  return { context, page };
}

async function waitForMatrix(page: Page): Promise<void> {
  await observeMatrixWait(page, 'inited-count', () =>
    waitForMatrixInitialization(page, RUNTIMES.length, 180_000, 250)
  );

  // A connected skeleton or laid-out staging generation is not a completed
  // projection. Observe the existing commit boundary, never signature parity.
  await observeMatrixWait(page, 'committed-host-readiness', () =>
    page.waitForFunction(matrixHostsReady, undefined, { timeout: 120_000 })
  );
}

async function readMatrixFacts(page: Page): Promise<MatrixFacts> {
  return page.evaluate((runtimeIds) => {
    const root = document.documentElement;
    const adapters = [...document.querySelectorAll<HTMLElement>('.demo-matrix__adapter')];
    const runtimeRows = Object.fromEntries(
      runtimeIds.map((runtime) => [
        runtime,
        adapters.filter((adapter) =>
          adapter
            .getAttribute('aria-label')
            ?.endsWith(
              runtime === 'wc'
                ? 'Web Components'
                : runtime === 'vue2'
                  ? 'Vue 2'
                  : runtime[0].toUpperCase() + runtime.slice(1)
            )
        ).length,
      ])
    );
    const firstGrid = document.querySelector<HTMLElement>('.demo-matrix__adapters');
    const firstColumns = new Set(
      [...(firstGrid?.querySelectorAll<HTMLElement>(':scope > .demo-matrix__adapter') ?? [])].map(
        (adapter) => Math.round(adapter.getBoundingClientRect().left)
      )
    );
    const errorPreviewers = [...document.querySelectorAll('[data-previewer-id]')].filter(
      (previewer) => previewer.textContent?.includes('[Preview Error]')
    );
    return {
      demos: document.querySelectorAll('.demo-matrix__item').length,
      previewers: document.querySelectorAll('[data-previewer-id]').length,
      initialized: document.querySelectorAll('[data-previewer-id][data-inited="1"]').length,
      errors: errorPreviewers.length,
      errorDetails: errorPreviewers.map(
        (previewer) =>
          `${previewer.closest('.demo-matrix__adapter')?.getAttribute('aria-label')} (${previewer.getAttribute('data-previewer-id')}): ${previewer.textContent}`
      ),
      overflow: root.scrollWidth - root.clientWidth,
      // Keep raw geometry, including which descendants are inside an intentional
      // scroll/clip surface. Such content is useful diagnosis, not page overflow.
      overflowDetails: Array.from(
        document.querySelectorAll<HTMLElement>('.demo-matrix__adapter, .demo-matrix__adapter *')
      )
        .flatMap((element) => {
          const rect = element.getBoundingClientRect();
          if (!rect.width || !rect.height || (rect.left >= 0 && rect.right <= root.clientWidth))
            return [];
          let clippingAncestor: string | null = null;
          for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
            if (
              ['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(ancestor).overflowX)
            ) {
              clippingAncestor = `${ancestor.tagName.toLowerCase()}[data-demo-ref="${ancestor.getAttribute('data-demo-ref') ?? ''}"]`;
              break;
            }
          }
          return [
            {
              demoId: element.closest('.demo-matrix__item')?.id ?? '',
              adapter: element.closest('.demo-matrix__adapter')?.getAttribute('aria-label') ?? '',
              tag: element.tagName.toLowerCase(),
              ref: element.getAttribute('data-demo-ref'),
              className: element.getAttribute('class') ?? '',
              text: (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 160),
              left: rect.left,
              right: rect.right,
              width: rect.width,
              outside: Math.max(-rect.left, rect.right - root.clientWidth),
              clippingAncestor,
            },
          ];
        })
        .sort(
          (a, b) =>
            Number(!!a.clippingAncestor) - Number(!!b.clippingAncestor) || b.outside - a.outside
        )
        .slice(0, 40),
      adapterColumns: firstGrid ? getComputedStyle(firstGrid).gridTemplateColumns : '',
      adapterColumnCount: firstColumns.size,
      runtimeRows,
      unavailable: adapters.flatMap((adapter) => {
        const reason = adapter.getAttribute('data-unavailable');
        return reason ? [reason] : [];
      }),
    };
  }, RUNTIMES);
}

/**
 * Failure-only facts for one demo whose accessible controls disagree across
 * runtimes. The control list alone cannot tell an unrendered host from a host
 * that rendered different controls.
 */
async function readInteractiveDiagnostic(page: Page, demoId: string) {
  return page.evaluate((id) => {
    const item = document.getElementById(id);
    return [...(item?.querySelectorAll<HTMLElement>('.demo-matrix__adapter') ?? [])].map(
      (adapter) => {
        const previewer = adapter.querySelector<HTMLElement>('[data-previewer-id]');
        const root = adapter.querySelector<HTMLElement>('[data-pui-root]');
        return {
          adapter: adapter.getAttribute('aria-label'),
          previewerDataset: previewer ? { ...previewer.dataset } : null,
          rootPresent: Boolean(root),
          rootTag: root?.tagName.toLowerCase() ?? null,
          rootDescendants: root ? root.querySelectorAll('*').length : 0,
          rootControls: [...(root ?? adapter).querySelectorAll('button,[role="button"],a[href]')]
            .slice(0, 12)
            .map(
              (element) =>
                `${element.tagName.toLowerCase()}|${element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''}`
            ),
          html: (root?.outerHTML ?? adapter.innerHTML).slice(0, 1200),
        };
      }
    );
  }, demoId);
}

/**
 * Read only rendered, non-zero-sized controls. Portaled dialog/menu parts are
 * present in the document while closed, but are not part of the visible
 * matrix surface until the corresponding trigger opens them.
 */
async function readInteractiveFacts(page: Page): Promise<Record<string, InteractiveFact[][]>> {
  const observed = await collectMatrixAccessibilityFacts(page, INTERACTIVE_ROLES);
  const evidenceRoot =
    process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;
  if (evidenceRoot) {
    const directory = join(evidenceRoot, 'demo-matrix');
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'interactive-accessibility.json'),
      JSON.stringify({ sourceSha: diagnosticSourceSha, ...observed }, null, 2)
    );
  }
  return observed.facts;
}

async function chooseGlobalAdapter(page: Page, runtime: string): Promise<void> {
  const root = page.locator('wc-shadcn-select-root[data-adapter-select-root]').first();
  await root.locator('wc-shadcn-select-trigger').click();
  await page
    .locator(
      `wc-shadcn-select-content[data-transition-state="entered"] wc-shadcn-select-item[data-value="${runtime}"]`
    )
    .click({ force: true });
  await page.waitForFunction(
    (selected) =>
      document.querySelector<HTMLElement>('wc-shadcn-select-root[data-adapter-select-root]')
        ?.dataset.value === selected,
    runtime,
    { timeout: 10_000 }
  );
}

let browser: Browser;
let baseUrl = '';
let matrixSelection: ReturnType<typeof release03Representatives>;

/** Keep one deterministic representative for every 0.3 prototype. The full
 * page remains the diagnostic surface; the scheduled smoke measures the
 * prototype-level acceptance set rather than 4,756 variant mounts. */
async function retainRepresentativeDemos(page: Page) {
  const selected = matrixSelection.selected;
  const result = await page.evaluate((ids) => {
    const wanted = new Set(ids);
    const missing = ids.filter((id) => !document.getElementById(id));
    let removed = 0;
    for (const item of document.querySelectorAll('.demo-matrix__item')) {
      if (wanted.has(item.id)) continue;
      item.remove();
      removed++;
    }
    const metrics = document.querySelectorAll('.demo-matrix__summary .demo-matrix__metric');
    if (metrics[0]) metrics[0]!.textContent = String(ids.length);
    if (metrics[2]) metrics[2]!.textContent = String(ids.length * 4);
    document.documentElement.dataset.matrixSelection = '0.3-prototypes';
    return {
      missing,
      removed,
      demos: document.querySelectorAll('.demo-matrix__item').length,
      previewers: document.querySelectorAll('[data-previewer-id]').length,
    };
  }, selected);
  expect(result.missing, 'representative demo missing from the Matrix').toEqual([]);
  expect(result.demos).toBe(selected.length);
  expect(result.previewers).toBe(selected.length * RUNTIMES.length);
  const evidenceRoot =
    process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;
  if (evidenceRoot) {
    const directory = join(evidenceRoot, 'demo-matrix');
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'selection.json'),
      JSON.stringify({ sourceSha: diagnosticSourceSha, ...matrixSelection, ...result }, null, 2)
    );
  }
  console.log(
    `[demo-matrix-readiness] representative selection: ${selected.length}/${matrixSelection.demos} demos, ${matrixSelection.covered.length} prototypes, ${result.previewers} previewers`
  );
}

async function persistNarrowMatrix(page: Page, width: number, facts: MatrixFacts): Promise<void> {
  const evidenceRoot =
    process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;
  if (!evidenceRoot) return;
  const directory = join(evidenceRoot, 'demo-matrix');
  await mkdir(directory, { recursive: true });
  const source = {
    sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: !!execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      encoding: 'utf8',
    }).trim(),
  };
  const demoId =
    facts.overflowDetails.find((detail) => !detail.clippingAncestor)?.demoId ||
    'demo-base-transition';
  const screenshot = `matrix-${width}.png`;
  await writeFile(
    join(directory, `matrix-${width}.json`),
    JSON.stringify(
      {
        schemaVersion: 1,
        source,
        capturedAt: new Date().toISOString(),
        screenshot,
        viewport: page.viewportSize(),
        screenshotDemoId: demoId,
        facts,
      },
      null,
      2
    )
  );
  // Persist the primary overflow/owner facts before screenshot acquisition.
  await page
    .locator(`[id="${demoId}"] .demo-matrix__adapter`)
    .first()
    .screenshot({ path: join(directory, screenshot) });
}

beforeAll(async () => {
  matrixSelection = release03Representatives();
  baseUrl = await startServer(MATRIX_ROUTE);
  browser = await launchBrowser();
}, 150_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

describe.sequential('Website Demo Matrix browser smoke', () => {
  it('mounts the 0.3 prototype representative set in every official Web adapter', async () => {
    const { context, page } = await openMatrixRoute({
      width: 1440,
      height: 900,
    });

    try {
      await waitForMatrix(page);
      const facts = await readMatrixFacts(page);
      expect(facts.demos).toBe(matrixSelection.selected.length);
      // The internal matrix deliberately compares each prototype across supported Web adapters.
      expect(facts.unavailable).toEqual([]);
      expect(facts.previewers).toBe(matrixSelection.selected.length * RUNTIMES.length);
      expect(facts.initialized).toBe(facts.previewers);
      expect(facts.errors, facts.errorDetails.join('\n\n')).toBe(0);
      expect(facts.overflow, JSON.stringify(facts.overflowDetails, null, 2)).toBeLessThanOrEqual(0);
      expect(facts.adapterColumnCount).toBe(RUNTIMES.length);
      for (const runtime of RUNTIMES) {
        expect(facts.runtimeRows[runtime], runtime).toBe(facts.demos);
      }

      const interactive = await readInteractiveFacts(page);
      for (const [demoId, adapters] of Object.entries(interactive)) {
        const signatures = adapters.map((controls) =>
          controls.map(({ role, name }) => `${role}|${name}`)
        );
        try {
          expect(
            signatures.flat().every((signature) => signature.endsWith('|') === false),
            `${demoId} has an unnamed visible interactive control`
          ).toBe(true);
          expect(
            new Set(signatures.map((signature) => JSON.stringify(signature))).size,
            `${demoId} accessible controls differ across runtimes: ${JSON.stringify(Object.fromEntries(RUNTIMES.map((runtime, index) => [runtime, signatures[index]])))}`
          ).toBeLessThanOrEqual(1);
        } catch (error) {
          console.log(
            `[demo-matrix-interactive-diagnostic] ${JSON.stringify(await readInteractiveDiagnostic(page, demoId))}`
          );
          throw error;
        }
      }

      const waitForAdapterBroadcast = () =>
        page.evaluate(
          () =>
            new Promise<boolean>((resolve) => {
              document.addEventListener('proto-adapter:change', () => resolve(true), {
                once: true,
              });
            })
        );
      const vue2Broadcast = waitForAdapterBroadcast();
      await chooseGlobalAdapter(page, 'vue2');
      await vue2Broadcast;
      const reactBroadcast = waitForAdapterBroadcast();
      await chooseGlobalAdapter(page, 'react');
      await reactBroadcast;
    } finally {
      await persistReadinessDiagnostic(page, 'case-finally', 'observed');
      await matrixDiagnostics.get(page)?.startupDiagnostic?.finish();
      await context.close();
    }
  }, 360_000);

  for (const width of [320, 390]) {
    it(`keeps the matrix readable at ${width}px`, async () => {
      const { context, page } = await openMatrixRoute({
        width,
        height: 900,
      });

      try {
        await waitForMatrix(page);
        const facts = await readMatrixFacts(page);
        await persistNarrowMatrix(page, width, facts);
        expect(facts.errors, facts.errorDetails.join('\n\n')).toBe(0);
        expect(facts.overflow, JSON.stringify(facts.overflowDetails, null, 2)).toBeLessThanOrEqual(
          0
        );
        expect(facts.adapterColumnCount).toBe(1);
        expect(facts.unavailable).toEqual([]);
        expect(facts.previewers).toBe(matrixSelection.selected.length * RUNTIMES.length);
      } finally {
        await persistReadinessDiagnostic(page, 'case-finally', 'observed');
        await context.close();
      }
    }, 360_000);
  }

  it('moves focus into the Base Dialog content in every runtime', async () => {
    const { context, page } = await openMatrixRoute({
      width: 1440,
      height: 900,
    });

    const runtimeLabels: Record<string, string> = {
      wc: 'Web Components',
      react: 'React',
      vue: 'Vue',
      vue2: 'Vue 2',
    };

    try {
      const dialogRow = page.locator('#demo-base-dialog');
      await dialogRow.scrollIntoViewIfNeeded();
      await page.waitForFunction(
        (expectedCount) => {
          const row = document.getElementById('demo-base-dialog');
          if (!row) return false;
          const previewers = [...row.querySelectorAll<HTMLElement>('[data-previewer-id]')];
          if (previewers.length !== expectedCount) return false;
          return previewers.every((root) => {
            if (root.dataset.inited !== '1') return false;
            const host = root.querySelector<HTMLElement>('.host');
            if (!host) return false;
            if (root.dataset.projectionMode === 'fixed-family') {
              return (
                root.dataset.projectionState === 'ready' &&
                Array.from(host.children).some(
                  (child) => child.getAttribute('data-projection-generation-state') === 'active'
                )
              );
            }
            return (
              host.childElementCount > 0 && !host.hasAttribute('data-previewer-startup-pending')
            );
          });
        },
        RUNTIMES.length,
        { timeout: 60_000 }
      );

      for (const runtime of RUNTIMES) {
        const region = dialogRow.locator(
          `.demo-matrix__adapter[aria-label="demo-base-dialog ${runtimeLabels[runtime]}"]`
        );
        const trigger = region.locator('[aria-haspopup="dialog"]');
        await trigger.scrollIntoViewIfNeeded();
        const contentId = await trigger.getAttribute('aria-controls');
        expect(contentId, `${runtime} dialog controls`).toBeTruthy();
        await trigger.click();

        await page.waitForFunction(
          (id) => {
            const content = id ? document.getElementById(id) : null;
            return Boolean(
              content &&
              getComputedStyle(content).display !== 'none' &&
              document.activeElement &&
              content.contains(document.activeElement)
            );
          },
          contentId,
          { timeout: 10_000 }
        );

        const cancel = page
          .locator(`[id="${contentId}"] [data-pui-a11y-actions="activate"]`)
          .first();
        await cancel.click();
        await page.waitForFunction(
          (id) => {
            const content = id ? document.getElementById(id) : null;
            return !content || getComputedStyle(content).display === 'none';
          },
          contentId,
          { timeout: 10_000 }
        );
        await expect
          .poll(() => trigger.evaluate((element) => document.activeElement === element), {
            timeout: 10_000,
          })
          .toBe(true);
      }
    } finally {
      await persistReadinessDiagnostic(page, 'case-finally', 'observed');
      await context.close();
    }
  }, 180_000);
});
