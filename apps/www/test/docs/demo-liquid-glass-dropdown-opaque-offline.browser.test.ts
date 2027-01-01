// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
import { planWebsiteComponents } from '../../scripts/generate-compiled-components.mjs';
import { VIRTUAL_PREVIEW_ENTRIES } from '../../scripts/compiled-components-manifest.mjs';
import demo from '../../src/content/docs/demo_components/dropdown-menu/demo-liquid-glass-dropdown-menu-opaque.demo';
import { chromeExecutable } from '../helpers/browser-harness';

// Use the same lazy declaration graph and authored composition as the website.
// This offline test checks actual WC interaction; it doesn't claim to exercise Astro.
it('opens, selects and dismisses the opaque authored Dropdown with its real group and label', async () => {
  const repo = process.cwd(),
    dir = await mkdtemp(path.join(tmpdir(), 'glass-dropdown-'));
  try {
    const modules = new Map<string, string>();
    const graph = await planWebsiteComponents(
      () => {},
      undefined,
      (m: { fileName: string; text: string }) => modules.set(m.fileName, m.text)
    );
    const imports: string[] = [];
    for (const role of ['root', 'trigger', 'content', 'group', 'label', 'item']) {
      const id = 'liquid-glass-dropdown-' + role,
        part = VIRTUAL_PREVIEW_ENTRIES.find((e) => e.id === id)!;
      modules.set(id + '.ts', await graph.get(id)!());
      imports.push(
        `import {${part.componentName}} from './${id}.ts';customElements.define('wc-compiled-${id}',${part.componentName});`
      );
    }
    for (const [file, text] of modules) await writeFile(path.join(dir, file), text);
    const bundle = await build({
      stdin: { contents: imports.join('\n'), resolveDir: dir, loader: 'ts' },
      tsconfig: path.join(repo, 'tsconfig.json'),
      bundle: true,
      platform: 'browser',
      format: 'iife',
      write: false,
      nodePaths: [path.join(repo, 'apps/www/node_modules'), path.join(repo, 'node_modules')],
    });
    const browser = await chromium.launch({
      executablePath: await chromeExecutable(),
      chromiumSandbox: true,
      args: [
        '--disable-dev-shm-usage',
        '--disable-background-networking',
        '--disable-component-update',
        '--no-pings',
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
    });
    try {
      const context = await browser.newContext({ offline: true, serviceWorkers: 'block' }),
        page = await context.newPage();
      const errors: string[] = [],
        requests: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await context.route(/^https?:/, (r) => {
        requests.push(r.request().url());
        return r.abort();
      });
      await page.setContent(
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none'"><main></main>`
      );
      await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
      await page.evaluate((recipe) => {
        type Source =
          | string
          | { prototypeId: string; props?: Record<string, unknown>; children?: Source[] };
        function mount(node: Source): Node {
          if (typeof node === 'string') return document.createTextNode(node);
          const el = document.createElement('wc-compiled-' + node.prototypeId);
          Object.assign(el, node.props);
          for (const child of node.children ?? []) el.append(mount(child));
          return el;
        }
        document.querySelector('main')!.append(mount(recipe as Source));
      }, demo.root.children[0]);
      const trigger = page.getByText('Opaque Surface', { exact: true }),
        menu = page.getByRole('menu'),
        group = menu.getByRole('group');
      await trigger.click();
      await menu.waitFor();
      await group.getByText('Solid fallback', { exact: true }).waitFor();
      await group.getByRole('menuitem', { name: 'Export', exact: true }).waitFor();
      await group.getByRole('menuitem', { name: 'Inspect', exact: true }).click();
      await menu.waitFor({ state: 'hidden' });
      await trigger.click();
      await menu.waitFor();
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      expect(errors).toEqual([]);
      expect(requests).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 180_000);
