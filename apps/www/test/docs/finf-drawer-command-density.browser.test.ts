// @vitest-environment node
// Official real-browser geometry and input evidence, separate from source-host tests.
import { integrationExecutor } from '../helpers/integration-executor';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
import {
  RUNTIMES,
  COLOR_SCHEMES,
  chromeExecutable,
  startServer,
  stopServer,
  selectRuntime,
  applyColorScheme,
} from '../helpers/browser-harness';

const families = ['shadcn', 'brutalist'] as const;
type Family = (typeof families)[number];
const routeFor = (family: Family) =>
  `/en/ui-libraries/${family === 'brutalist' ? 'brutalist/components' : family}/drawer/`;
const output =
  process.env.PUI_FINF_FEATURE_EVIDENCE_DIR ?? path.join(tmpdir(), 'pui-drawer-command-density');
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
  shadcn: 'internal/contracts/overlay/shadcn-drawer-command-density.presentation.v0.md',
  shadcnProfile: 'spec/prototypes/P-SHADCN-BUTTON.yaml',
  ownership: 'spec/contracts/C-AS-TRIGGER-0001.yaml',
  brutalist: 'internal/contracts/overlay/brutalist-drawer-command-density.presentation.v0.md',
  adaptation:
    'The Shadcn page selects Rhea and composes public outline Buttons directly inside headless Drawer commands. P-SHADCN-BUTTON-RHEA-LUMA-PROFILES and P-SHADCN-BUTTON-WRAP-PROP govern their geometry; New York command density is a separate compatibility contract. Neo retains its own minimum-height/wrapping contract. This is bounded density, not full upstream paint parity or a 44px target guarantee.',
};
const writeJson = (name: string, value: unknown) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n');
let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  await mkdir(output, { recursive: true });
  const sourceHashes: Record<string, string> = {};
  for (const file of [
    references.shadcn,
    references.shadcnProfile,
    references.ownership,
    references.brutalist,
    'packages/prototypes/shadcn/src/button/paint.ts',
    'packages/prototypes/shadcn/src/button/button.proto.ts',
    'packages/prototypes/shadcn/src/button/profiles.ts',
    'packages/prototypes/shadcn/src/drawer/command-paint.ts',
    'packages/prototypes/shadcn/src/style-scope/selection.ts',
    'apps/www/src/content/docs/shadcn-demo-style.ts',
    'packages/prototypes/shadcn/src/drawer/types.ts',
    ...families.flatMap((family) =>
      ['trigger', 'close'].map(
        (part) => `packages/prototypes/${family}/src/drawer/${part}.proto.ts`
      )
    ),
    'apps/www/test/docs/finf-drawer-command-density.browser.test.ts',
    ...['content', 'header', 'footer', 'title'].map(
      (part) => `packages/prototypes/shadcn/src/drawer/${part}.proto.ts`
    ),
    'apps/www/src/content/docs/demo-shadcn-drawer.demo.ts',
    'apps/www/src/content/docs/drawer-command-disabled.shared.ts',
    'packages/prototypes/base/src/drawer/accepted-side.proto.ts',
    'packages/prototypes/base/src/drawer/presentation-context.ts',
    'packages/prototypes/base/src/drawer/content.proto.ts',
  ])
    sourceHashes[file] = createHash('sha256')
      .update(await readFile(file))
      .digest('hex');
  await writeJson('drawer-command-density-source.json', {
    candidate,
    references,
    sourceHashes,
    routes: families.map(routeFor),
    expectedCases: families.length * RUNTIMES.length * COLOR_SCHEMES.length * scenarios.length,
    phase: 'Planned; only terminal case receipts prove execution.',
  });
  try {
    if (!integrationExecutor || !process.env.CANDIDATE_SHA)
      throw new Error('Browser evidence requires an integration executor and its exact checkout.');
    expect(revision).toBe(process.env.CANDIDATE_SHA);
    expect(candidate.cleanExactCommit).toBe(true);
    const requested = process.env.PROTO_UI_BROWSER_BASE_URL;
    if (requested && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(requested).hostname))
      throw new Error('External evidence servers are not allowed.');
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
    await writeJson('drawer-command-density-setup.json', {
      candidate,
      result: 'blocked-before-browser',
      error: String(error),
      screenshots: [],
      unexecuted: [
        '112 family/runtime/theme/scenario cases',
        'actual DOM/computed geometry',
        'root32 typography',
        'pointer hit samples and activation',
        'Close/reopen/Escape',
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

async function metrics(locator: Locator) {
  return locator.evaluate((element) => {
    const rectOf = (node: Element) => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    const describe = (node: Element) => {
      const css = getComputedStyle(node),
        html = node as HTMLElement;
      return {
        tag: node.tagName,
        role: node.getAttribute('role'),
        id: node.id,
        tokens: node.getAttribute('data-pui-style'),
        rect: rectOf(node),
        cssHeight: css.height,
        minHeight: css.minHeight,
        maxHeight: css.maxHeight,
        cssWidth: css.width,
        boxSizing: css.boxSizing,
        display: css.display,
        alignItems: css.alignItems,
        justifyContent: css.justifyContent,
        padding: [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft],
        border: [
          css.borderTopWidth,
          css.borderRightWidth,
          css.borderBottomWidth,
          css.borderLeftWidth,
        ],
        radii: [
          css.borderTopLeftRadius,
          css.borderTopRightRadius,
          css.borderBottomRightRadius,
          css.borderBottomLeftRadius,
        ],
        radiusToken: css.getPropertyValue('--pui-radius-lg').trim(),
        baseRadiusToken: css.getPropertyValue('--pui-radius').trim(),
        whiteSpace: css.whiteSpace,
        overflowWrap: css.overflowWrap,
        textAlign: css.textAlign,
        overflowX: css.overflowX,
        overflowY: css.overflowY,
        boxShadow: css.boxShadow,
        fontSize: css.fontSize,
        lineHeight: css.lineHeight,
        fontWeight: css.fontWeight,
        fontFamily: css.fontFamily,
        availableParentWidth:
          (
            node.closest('[data-drawer-density-lane]') ?? node.parentElement
          )?.getBoundingClientRect().width ?? null,
        parentFont: node.parentElement
          ? {
              size: getComputedStyle(node.parentElement).fontSize,
              lineHeight: getComputedStyle(node.parentElement).lineHeight,
              family: getComputedStyle(node.parentElement).fontFamily,
            }
          : null,
        offset: { width: html.offsetWidth, height: html.offsetHeight },
        client: { width: html.clientWidth, height: html.clientHeight },
        scroll: { width: html.scrollWidth, height: html.scrollHeight },
      };
    };
    return {
      control: describe(element),
      shadowSurfaces: Array.from(
        element.shadowRoot?.querySelectorAll('[data-pui-split-surface],button,[role="button"]') ??
          []
      ).map(describe),
      rootFont: getComputedStyle(document.documentElement).fontSize,
    };
  });
}
function assertDensity(
  actual: Awaited<ReturnType<typeof metrics>>,
  family: Family,
  long: boolean,
  multiline = long
) {
  const c = actual.control,
    rem = Number.parseFloat(actual.rootFont);
  // The actual public Shadcn consumer inherits Rhea, not New York.
  // Draft P-SHADCN-BUTTON-RHEA-LUMA-PROFILES fixes its default at 2rem,
  // px3, 14/20 text and theme radius +8px (pinned 3d98900e style-rhea.css,
  // .cn-button:71-73 and .cn-button-size-default:107-109).
  // P-SHADCN-BUTTON-WRAP-PROP separately retains that minimum with py1.
  // Brutalist keeps its independent cited 2.5rem minimum/px4/py2 contract.
  const neo = family === 'brutalist',
    minimum = (neo ? 2.5 : 2) * rem;
  expect(c.boxSizing).toBe('border-box');
  if (neo || long) expect(Number.parseFloat(c.minHeight)).toBeCloseTo(minimum, 4);
  else expect(c.minHeight === 'auto' || Number.parseFloat(c.minHeight) === 0).toBe(true);
  expect(c.maxHeight).toBe('none');
  if (long || multiline) expect(c.rect.height).toBeGreaterThan(minimum);
  else expect(c.rect.height).toBeCloseTo(minimum, 4);
  expect(c.padding.map(Number.parseFloat)).toEqual(
    neo
      ? [rem / 2, rem, rem / 2, rem]
      : [long ? rem / 4 : 0, rem * 0.75, long ? rem / 4 : 0, rem * 0.75]
  );
  expect(c.border.map(Number.parseFloat)).toEqual(neo ? [2, 2, 2, 2] : [1, 1, 1, 1]);
  expect(Number.parseFloat(c.fontSize)).toBeCloseTo(rem * 0.875, 4);
  expect(Number.parseFloat(c.lineHeight)).toBeCloseTo(rem * 1.25, 4);
  expect(c.fontWeight).toBe('500');
  expect(c.fontFamily).toBe(c.parentFont?.family);
  const radius = c.baseRadiusToken.match(/^([\d.]+)(px|rem)$/);
  expect(radius).not.toBeNull();
  const radiusPx = Number(radius![1]) * (radius![2] === 'rem' ? rem : 1);
  if (neo) expect(radiusPx).toBe(5);
  for (const value of c.radii)
    expect(Number.parseFloat(value)).toBeCloseTo(neo ? radiusPx : radiusPx + 8, 4);
  expect(c.whiteSpace).toBe(neo || long ? 'normal' : 'nowrap');
  if (neo || long) expect(c.overflowWrap).toBe('anywhere');
  if (neo) expect(c.textAlign).toBe('center');
  else {
    // The modern Button centers its flex contents, independently of inherited
    // multiline text alignment (3d98900e bases/base/ui/button.tsx).
    expect(['flex', 'inline-flex']).toContain(c.display);
    expect(c.alignItems).toBe('center');
    expect(c.justifyContent).toBe('center');
  }
  expect(c.scroll.width).toBeLessThanOrEqual(c.client.width + 1);
  expect(c.scroll.height).toBeLessThanOrEqual(c.client.height + 1);
}
async function hitSamples(locator: Locator) {
  return locator.evaluate((control) => {
    const rect = control.getBoundingClientRect();
    const points = [
      ['center', rect.x + rect.width / 2, rect.y + rect.height / 2],
      ['top-inset', rect.x + rect.width / 2, rect.y + 2],
      ['bottom-inset', rect.x + rect.width / 2, rect.bottom - 2],
      ['left-inset', rect.x + 2, rect.y + rect.height / 2],
      ['right-inset', rect.right - 2, rect.y + rect.height / 2],
      ['above', rect.x + rect.width / 2, rect.y - 2],
      ['below', rect.x + rect.width / 2, rect.bottom + 2],
    ] as const;
    const belongs = (node: Element | null) => {
      for (let current = node; current; ) {
        if (current === control) return true;
        current = current.parentElement ?? ((current.getRootNode() as ShadowRoot).host || null);
      }
      return false;
    };
    return points.map(([name, x, y]) => {
      let node = document.elementFromPoint(x, y);
      const chain = [];
      while (node) {
        chain.push({
          tag: node.tagName,
          role: node.getAttribute('role'),
          id: node.id,
          text: node.textContent?.slice(0, 100),
        });
        const deep = node.shadowRoot?.elementFromPoint(x, y);
        if (!deep || deep === node) break;
        node = deep;
      }
      return { name, x, y, belongsToControl: belongs(node), chain };
    });
  });
}
async function clickTopInset(page: Page, locator: Locator, receipts: unknown[], stage: string) {
  await locator.scrollIntoViewIfNeeded();
  const hit = (await hitSamples(locator)).find((sample) => sample.name === 'top-inset');
  const receipt = {
    stage,
    input: 'page.mouse.click',
    x: hit?.x ?? null,
    y: hit?.y ?? null,
    preClickHit: hit ?? null,
    completed: false,
  };
  receipts.push(receipt);
  expect(hit?.belongsToControl, 'Actual border-box inset coordinate must hit this command.').toBe(
    true
  );
  if (!hit) throw new Error('Command has no top-inset sample.');
  // Locator click coordinates use the padding box. Send the measured global
  // border-box point directly so the hit sample and actual input are identical.
  await page.mouse.click(hit.x, hit.y);
  receipt.completed = true;
}
async function panelFor(page: Page, trigger: Locator) {
  await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true');
  const id = await trigger.getAttribute('aria-controls');
  if (!id) throw new Error('Trigger must identify its Content.');
  const panel = page.locator(`[id=${JSON.stringify(id)}][role="dialog"]`);
  await panel.waitFor({ state: 'visible' });
  return panel;
}

// Long labels are consumer inputs through the normal renderer, never textContent
// replacement, synthetic component listeners, or a private business-logic model.
async function mountLongLabel(
  page: Page,
  family: Family,
  runtime: (typeof RUNTIMES)[number],
  label: string,
  width: number
) {
  return page.evaluateHandle(
    async ({ family, runtime, label, width }) => {
      const browserImport = new Function('url', 'return import(url)') as (
        url: string
      ) => Promise<unknown>;
      const { renderDemo } = (await browserImport(
        '/src/components/PrototypePreviewer/demo-renderer.ts'
      )) as typeof import('../../src/components/PrototypePreviewer/demo-renderer');
      const { default: original } = (await browserImport(
        `/src/content/docs/demo-${family}-drawer.demo.ts`
      )) as { default: import('../../src/components/PrototypePreviewer/demo-types').DemoSpec };
      const demo = { ...original, root: structuredClone(original.root) };
      type Child = import('../../src/components/PrototypePreviewer/demo-types').DemoChild;
      function transform(node: Child): Child {
        if (typeof node === 'string' || node.kind === 'text') return node;
        if (
          family === 'shadcn' &&
          node.kind === 'proto' &&
          node.prototypeId === 'shadcn-drawer-content'
        ) {
          const layout = node.children?.find(
            (child) => typeof child !== 'string' && child.kind === 'box'
          );
          const footer =
            layout && typeof layout !== 'string' && layout.kind === 'box'
              ? layout.children?.find(
                  (child) =>
                    typeof child !== 'string' &&
                    child.kind === 'proto' &&
                    child.prototypeId === 'shadcn-drawer-footer'
                )
              : undefined;
          const closes =
            footer && typeof footer !== 'string' && footer.kind === 'proto'
              ? footer.children?.filter(
                  (child) =>
                    typeof child !== 'string' &&
                    child.kind === 'proto' &&
                    child.prototypeId === 'shadcn-drawer-close'
                )
              : undefined;
          const close = closes?.[0];
          if (
            !footer ||
            typeof footer === 'string' ||
            footer.kind !== 'proto' ||
            closes?.length !== 1 ||
            !close ||
            typeof close === 'string' ||
            close.kind !== 'proto' ||
            close.prototypeId !== 'shadcn-drawer-close' ||
            close.ref !== 'close'
          )
            throw new Error('Rhea density fixture requires the authored Footer/Close composition.');
          // This constrained-label fixture promises a full 160/240px lane,
          // not Footer geometry. Place the intact Close > Button group directly
          // in Content so Footer p-4 does not consume the lane a second time.
          // Content/Header/Footer recipes, portal ownership and refs stay intact.
          // The public Footer also owns Submit. Retain it and its setup ref;
          // move only the one intact Close > Button group into the test lane.
          footer.children = footer.children?.filter((child) => child !== close);
          node.children!.push(close);
        }
        if (node.kind === 'proto' && /-drawer-(trigger|close)$/.test(node.prototypeId)) {
          const ref = node.prototypeId.endsWith('trigger') ? 'density-trigger' : 'density-close';
          if (family === 'shadcn') {
            const action = node.children?.[0];
            if (
              !action ||
              typeof action === 'string' ||
              action.kind !== 'proto' ||
              action.prototypeId !== 'shadcn-button' ||
              node.children?.length !== 1
            )
              throw new Error('Rhea Drawer command must directly compose one public Button.');
            // Preserve the authored refs used by its effective-disabled binding.
            action.children = [label];
            action.props = { ...action.props, wrap: true };
          } else {
            node.ref = ref;
            node.children = [label];
          }
          return {
            kind: 'box',
            attrs: {
              'data-drawer-density-lane': ref,
              style: `width: ${width}px; max-width: 100%; min-width: 0`,
            },
            children: [node],
          };
        }
        if (node.children) node.children = node.children.map(transform);
        return node;
      }
      demo.root = transform(demo.root) as typeof demo.root;
      // Drawer is a generic demo, not a cataloged fixed-family projection.
      // Match previewer-client.ts: read the real public preview root and use
      // its normal RuntimeBox composition; it has no data-projection-content.
      const previewer = document.querySelector<HTMLElement>(
        `[data-previewer-id][data-demo-id="demo-${family}-drawer"]`
      );
      if (!previewer) throw new Error('Public Drawer preview root missing');
      const host = document.createElement('div');
      host.dataset.drawerDensityFixture = '';
      // A documented consumer viewport lane avoids the documentation article's
      // own enlarged-text padding consuming the promised 160/240px test width.
      // Only this host box changes; command and panel recipes are untouched.
      host.style.cssText =
        'width: calc(100% - 32px); margin: 16px; min-width: 0; --runtime-box-content-padding: 0';
      document.body.append(host);
      const contentRoot =
        demo.root.kind === 'box'
          ? demo.root
          : demo.root.kind === 'proto'
            ? demo.root.children?.[0]
            : undefined;
      if (!contentRoot || typeof contentRoot === 'string' || contentRoot.kind !== 'box')
        throw new Error('Drawer recipe must retain its consumer layout box.');
      contentRoot.attrs = {
        ...contentRoot.attrs,
        style: 'padding: 0; min-width: 0; width: 100%',
      };
      const { createRuntimePreviewSurface } = (await browserImport(
        '/src/components/PrototypePreviewer/runtime-preview-surface.ts'
      )) as typeof import('../../src/components/PrototypePreviewer/runtime-preview-surface');
      const { runtimePreviewFamily } = (await browserImport(
        '/src/components/site-library-family.ts'
      )) as typeof import('../../src/components/site-library-family');
      const { resolveProjectionThemeSurfaceStyle } = (await browserImport(
        '/src/components/PrototypePreviewer/projection-theme.ts'
      )) as typeof import('../../src/components/PrototypePreviewer/projection-theme');
      const { collectPrototypeIds } = (await browserImport(
        '/src/components/PrototypePreviewer/demo-types.ts'
      )) as typeof import('../../src/components/PrototypePreviewer/demo-types');
      const { loadPrototypes } = (await browserImport(
        '/src/components/PrototypePreviewer/prototype-modules.ts'
      )) as typeof import('../../src/components/PrototypePreviewer/prototype-modules');
      if (runtimePreviewFamily(previewer) !== family)
        throw new Error('Public Drawer preview family does not match the requested fixture');
      const surface = createRuntimePreviewSurface(
        demo,
        family,
        resolveProjectionThemeSurfaceStyle(family, previewer),
        runtime
      );
      const prototypeIds = new Set<string>();
      collectPrototypeIds(surface.demo.root, prototypeIds);
      await loadPrototypes([...prototypeIds]);
      const view = await renderDemo({ host, demo: surface.demo, runtime });
      try {
        await surface.ready;
      } catch (error) {
        await view.destroy();
        host.remove();
        throw error;
      }
      return {
        destroy: async () => {
          await view.destroy();
          host.remove();
        },
      };
    },
    { family, runtime, label, width }
  );
}

async function actualFonts(context: BrowserContext, page: Page, locator: Locator) {
  // Instrumentation only: CDP resolves the real control and its shadow descendants.
  const marker = `font-${Math.random().toString(36).slice(2)}`;
  await locator.evaluate(
    (element, marker) => element.setAttribute('data-density-font-probe', marker),
    marker
  );
  const client = await context.newCDPSession(page);
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const { nodes } = await client.send('DOM.getFlattenedDocument', { depth: -1, pierce: true });
    const root = nodes.find((node) =>
      node.attributes?.some(
        (value, i, attrs) => value === 'data-density-font-probe' && attrs[i + 1] === marker
      )
    );
    if (!root) throw new Error('CDP did not resolve command');
    const ids = new Set([root.nodeId]);
    // Flattened order is not assumed to be parent-first.
    for (let changed = true; changed; ) {
      changed = false;
      for (const node of nodes) {
        if (node.parentId && ids.has(node.parentId) && !ids.has(node.nodeId)) {
          ids.add(node.nodeId);
          changed = true;
        }
        if (ids.has(node.nodeId))
          for (const shadow of node.shadowRoots ?? [])
            if (!ids.has(shadow.nodeId)) {
              ids.add(shadow.nodeId);
              changed = true;
            }
      }
    }
    const fonts = [];
    for (const node of nodes.filter((node) => ids.has(node.nodeId) && node.nodeType === 1))
      fonts.push(
        ...(await client.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId })).fonts
      );
    return fonts;
  } finally {
    await client.detach();
    await locator.evaluate((element) => element.removeAttribute('data-density-font-probe'));
  }
}

async function textBounds(locator: Locator) {
  return locator.evaluate((control) => {
    const rect = control.getBoundingClientRect();
    const css = getComputedStyle(control);
    const lines: {
      x: number;
      y: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
    }[] = [];
    const visit = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent?.trim() || node.parentElement?.closest('style,script')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects())
          if (r.width && r.height)
            lines.push({
              x: r.x,
              y: r.y,
              right: r.right,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            });
      }
      if (root instanceof Element) {
        if (root.shadowRoot) visit(root.shadowRoot);
        for (const child of root.querySelectorAll('*'))
          if (child.shadowRoot) visit(child.shadowRoot);
      }
    };
    visit(control);
    return {
      lines,
      bounds: {
        x: rect.x + parseFloat(css.borderLeftWidth),
        y: rect.y + parseFloat(css.borderTopWidth),
        right: rect.right - parseFloat(css.borderRightWidth),
        bottom: rect.bottom - parseFloat(css.borderBottomWidth),
      },
    };
  });
}

const scenarios = [
  { id: 'default', root: 16, viewport: 1280, label: '' },
  { id: 'root32-narrow', root: 32, viewport: 320, label: '' },
  { id: 'root32-wide', root: 32, viewport: 1280, label: '' },
  ...([16, 32] as const).flatMap((root) => [
    {
      id: `sentence-root${root}`,
      root,
      viewport: 320,
      label: 'Save drawer settings with a readable label. '.repeat(3),
    },
    {
      id: `unbroken-root${root}`,
      root,
      viewport: 320,
      label: 'DrawerSettingsIdentifierWithoutAnySpaces'.repeat(3),
    },
  ]),
];
for (const family of families)
  for (const runtime of RUNTIMES)
    for (const scheme of COLOR_SCHEMES)
      for (const scenario of scenarios) {
        const id = `drawer-density-${family}-${runtime}-${scheme}-${scenario.id}`;
        it(
          id,
          async () => {
            let context: BrowserContext | undefined, page: Page | undefined;
            let fixture: Awaited<ReturnType<typeof mountLongLabel>> | undefined;
            let stage = 'created',
              result = 'failed',
              failure: string | undefined;
            const observations: Record<string, unknown> = {},
              screenshots: unknown[] = [],
              pointerInputs: unknown[] = [];
            const errors: string[] = [],
              deniedRequests: string[] = [];
            try {
              context = await browser.newContext({
                viewport: { width: scenario.viewport, height: 1000 },
                colorScheme: scheme,
                reducedMotion: 'reduce',
                locale: 'en-US',
                timezoneId: 'UTC',
              });
              await context.route('**/*', (request) => {
                const url = new URL(request.request().url());
                if (url.origin === new URL(baseUrl).origin) return request.continue();
                deniedRequests.push(url.origin);
                return request.abort();
              });
              page = await context.newPage();
              // Observe the existing trusted input without inserting an await into
              // reopen/Escape, changing its target, or manufacturing readiness.
              await page.addInitScript(() => {
                const rows: unknown[] = [];
                (window as any).__drawerInputTrace = rows;
                let keydowns = 0;
                const snapshot = (label: string, event?: Event) => {
                  if (rows.length >= 96) return;
                  try {
                    const surfaces = Array.from(
                      document.querySelectorAll<HTMLElement>(
                        '[role="dialog"],[data-demo-ref="root"],[data-demo-ref="trigger"],[data-demo-ref="content"]'
                      )
                    ).map((el) => {
                      const vm = (el as any).__vue__;
                      const state = vm?.__pui;
                      const exposed = vm?.getExposes?.();
                      const session = state?.owner?.session;
                      const overlay = session?.caps?.getPort?.('overlay');
                      return {
                        tag: el.tagName,
                        id: el.id,
                        ref: el.getAttribute('data-demo-ref'),
                        connected: el.isConnected,
                        display: getComputedStyle(el).display,
                        visibility: getComputedStyle(el).visibility,
                        pending: !!el.closest('[data-pui-view-pending]'),
                        detached: !!el.closest('[data-pui-view-detached]'),
                        expanded: el.getAttribute('aria-expanded'),
                        transitionAttribute: el.getAttribute('data-transition-state'),
                        open: exposed?.open?.get?.(),
                        transition: exposed?.transitionState?.get?.(),
                        overlayOpen: overlay?.isOpen?.(),
                        viewReady: state?.viewReady,
                        focusIngressReady: state?.focusIngressReady,
                        hasView: state?.owner?.hasView,
                        shouldExist: vm?.__puiShouldExist,
                        gateEnabled: state?.eventGate?.isEnabled?.(),
                        viewIntent: session?.viewIntent?.getSnapshot?.(),
                        overlayReason: overlay?.getLastReason?.(),
                        pendingCommit: state?.pendingCommit,
                      };
                    });
                    rows.push({
                      label,
                      time: performance.now(),
                      keydowns,
                      target: event?.target instanceof Element ? event.target.tagName : null,
                      active: document.activeElement?.tagName,
                      defaultPrevented: event?.defaultPrevented,
                      surfaces,
                    });
                  } catch (error) {
                    rows.push({ label, error: String(error) });
                  }
                };
                window.addEventListener(
                  'click',
                  (event) => {
                    snapshot('click-capture', event);
                    queueMicrotask(() => snapshot('click-microtask', event));
                  },
                  { capture: true, passive: true }
                );
                window.addEventListener(
                  'keydown',
                  (event) => {
                    if (event.key !== 'Escape') return;
                    keydowns++;
                    snapshot('escape-capture', event);
                    queueMicrotask(() => snapshot('escape-microtask', event));
                    requestAnimationFrame(() => snapshot('escape-next-frame', event));
                  },
                  { capture: true, passive: true }
                );
                window.addEventListener(
                  'keydown',
                  (event) => {
                    if (event.key === 'Escape') snapshot('escape-bubble', event);
                  },
                  { passive: true }
                );
              });
              page.setDefaultTimeout(15_000);
              page.setDefaultNavigationTimeout(30_000);
              page.on('pageerror', (error) => errors.push(`${stage}: ${String(error)}`));
              const capture = async (state: string) => {
                const file = `${id}-${state}.png`,
                  bytes = await page!.screenshot({ path: path.join(output, file) });
                screenshots.push({
                  candidate,
                  state,
                  file,
                  sha256: createHash('sha256').update(bytes).digest('hex'),
                  capturedAt: new Date().toISOString(),
                  environment: await page!.evaluate(() => ({
                    viewport: { width: innerWidth, height: innerHeight },
                    dpr: devicePixelRatio,
                    fonts: document.fonts.status,
                    rootFont: getComputedStyle(document.documentElement).fontSize,
                  })),
                });
              };
              stage = 'navigate';
              expect(
                (
                  await page.goto(baseUrl + routeFor(family), { waitUntil: 'networkidle' })
                )?.status()
              ).toBe(200);
              const previewer = page.locator(
                `[data-previewer-id][data-demo-id="demo-${family}-drawer"]`
              );
              await previewer.scrollIntoViewIfNeeded();
              await selectRuntime(page, previewer, runtime, '[data-demo-ref="root"]', 1);
              await applyColorScheme(page, scheme);
              await page.evaluate((root) => {
                document.documentElement.style.fontSize = `${root}px`;
              }, scenario.root);
              const width = scenario.root === 16 ? 160 : 240;
              if (scenario.label)
                fixture = await mountLongLabel(page, family, runtime, scenario.label, width);
              await page.evaluate(() => document.fonts.ready);
              const trigger = scenario.label
                ? page.locator(
                    `[data-drawer-density-fixture] [data-demo-ref="${family === 'shadcn' ? 'trigger-action' : 'density-trigger'}"]`
                  )
                : family === 'shadcn'
                  ? previewer.locator('[data-demo-ref="trigger-action"]')
                  : previewer
                      .getByRole('button', { name: 'Open Drawer', exact: true })
                      .and(previewer.locator('[aria-expanded][aria-controls]'));
              // All four adapters project the group's ARIA onto its innermost
              // public Button surface; the outer Drawer anchor is stripped.
              // Use that same surface for panel lookup, geometry and pointer input.
              const triggerSurface = trigger;
              const record = async (name: string, control: Locator) => {
                await control.scrollIntoViewIfNeeded();
                const actual = await metrics(control),
                  fonts = await actualFonts(context!, page!, control),
                  text = await textBounds(control),
                  hits = await hitSamples(control);
                observations[name] = { actual, fonts, text, hits };
                expect(actual.rootFont).toBe(`${scenario.root}px`);
                const lineCount = new Set(text.lines.map((line) => Math.round(line.y))).size;
                assertDensity(actual, family, Boolean(scenario.label), lineCount > 1);
                if (scenario.viewport === 1280) expect(lineCount).toBe(1);
                expect(fonts.some((font) => font.glyphCount > 0)).toBe(true);
                // Density preserves the consumer's inherited font family. CDP
                // records the actual painted face; a theme token does not prove
                // DM Sans selection and this slice adds no such requirement.
                expect(text.lines.length).toBeGreaterThan(0);
                for (const line of text.lines) {
                  expect(line.x).toBeGreaterThanOrEqual(text.bounds.x - 1);
                  expect(line.right).toBeLessThanOrEqual(text.bounds.right + 1);
                  expect(line.y).toBeGreaterThanOrEqual(text.bounds.y - 1);
                  expect(line.bottom).toBeLessThanOrEqual(text.bounds.bottom + 1);
                }
                if (scenario.label) {
                  // Keep the original promised lane width. Whether the fixture
                  // should instead exercise a constrained Rhea lane is a separate
                  // acceptance decision; no relaxed width is applied here.
                  expect(actual.control.availableParentWidth).toBeCloseTo(width, 3);
                  expect(actual.control.rect.width).toBeLessThanOrEqual(width + 1);
                  expect(
                    new Set(text.lines.map((line) => Math.round(line.y))).size
                  ).toBeGreaterThan(1);
                }
                for (const hit of hits)
                  if (hit.name.endsWith('inset') || hit.name === 'center')
                    expect(hit.belongsToControl).toBe(true);
                for (const hit of hits)
                  if (hit.name === 'above' || hit.name === 'below')
                    expect(hit.belongsToControl).toBe(false);
                await capture(name);
              };
              stage = 'trigger';
              await record(stage, triggerSurface);
              await clickTopInset(page, triggerSurface, pointerInputs, 'open');
              const panel = await panelFor(page, trigger);
              if (family === 'shadcn') {
                const structure = await panel.evaluate((node) => {
                  const css = getComputedStyle(node);
                  return {
                    display: css.display,
                    direction: css.flexDirection,
                    padding: [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft],
                    rootFont: getComputedStyle(document.documentElement).fontSize,
                  };
                });
                // Rhea keeps the same flex-column structure with p-4, rather
                // than New York's zero-padding outer Content (repo source:
                // packages/prototypes/shadcn/src/drawer/recipes.ts).
                expect(structure.display).toBe('flex');
                expect(structure.direction).toBe('column');
                const panelPadding = Number.parseFloat(structure.rootFont);
                expect(structure.padding.map(Number.parseFloat)).toEqual([
                  panelPadding,
                  panelPadding,
                  panelPadding,
                  panelPadding,
                ]);
              }
              const close = scenario.label
                ? panel.locator(
                    `[data-demo-ref="${family === 'shadcn' ? 'close-action' : 'density-close'}"]`
                  )
                : family === 'shadcn'
                  ? panel.locator('[data-demo-ref="close"] [data-demo-ref="close-action"]')
                  : panel.getByRole('button', { name: 'Cancel', exact: true });
              stage = 'close';
              await record(stage, close);
              if (family === 'brutalist') {
                const closePaint = await metrics(close);
                for (const surface of [closePaint.control, ...closePaint.shadowSurfaces]) {
                  // Preserve existing focus-ring spread while rejecting an
                  // offset or blurred elevation shadow on this Close consumer.
                  for (const shadow of surface.boxShadow.split(/,(?![^()]*\))/)) {
                    const lengths = shadow.match(/-?[\d.]+px/g) ?? [];
                    expect(
                      lengths.slice(0, 3).every((length) => Number.parseFloat(length) === 0)
                    ).toBe(true);
                  }
                }
              }
              // Focus rings may be zero-radius box shadows; never infer upstream noShadow
              // from a token. Retain actual boxShadow and surface metrics for review.
              await clickTopInset(page, close, pointerInputs, 'close');
              await panel.waitFor({ state: 'hidden' });
              await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
              stage = 'reopen-escape';
              await clickTopInset(page, triggerSurface, pointerInputs, 'reopen');
              await panelFor(page, trigger);
              await page.keyboard.press('Escape');
              await panel.waitFor({ state: 'hidden' });
              await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
              await capture('closed');
              if (fixture) {
                await fixture.evaluate((view) => view.destroy());
                await fixture.dispose();
                fixture = undefined;
                expect(await page.locator('[data-drawer-density-fixture]').count()).toBe(0);
                await expect.poll(() => panel.count()).toBe(0);
              }
              expect(errors).toEqual([]);
              expect(deniedRequests).toEqual([]);
              result = 'passed';
            } catch (error) {
              failure = String(error);
              if (page)
                try {
                  const file = `${id}-failure.png`,
                    bytes = await page.screenshot({
                      path: path.join(output, file),
                      timeout: 5_000,
                    });
                  screenshots.push({
                    candidate,
                    stage,
                    file,
                    sha256: createHash('sha256').update(bytes).digest('hex'),
                  });
                } catch (captureError) {
                  errors.push(`failure capture: ${String(captureError)}`);
                }
              throw error;
            } finally {
              // Read only after the unchanged assertions have succeeded or failed.
              if (page) {
                try {
                  observations.inputTrace = await page.evaluate(
                    () => (window as any).__drawerInputTrace ?? []
                  );
                } catch (error) {
                  observations.inputTraceError = String(error);
                }
              }
              try {
                await writeJson(`${id}.json`, {
                  candidate,
                  references,
                  family,
                  runtime,
                  scheme,
                  scenario,
                  stage,
                  result,
                  failure,
                  observations,
                  screenshots,
                  pointerInputs,
                  errors,
                  deniedRequests,
                  browser: browser.version(),
                  limit:
                    'Root scaling is not browser zoom. Long-label fixture changes consumer text/container width and enables wrap on the actual Rhea Button surface without breaking its direct Drawer trigger group. No full paint, GPUI, or complete accessibility certification.',
                });
              } finally {
                await context?.close();
              }
            }
          },
          120_000
        );
      }
