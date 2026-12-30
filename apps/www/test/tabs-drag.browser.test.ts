// @vitest-environment node

import { mkdtemp } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createServer as createViteServer,
  type ViteDevServer,
} from '../../workspace/node_modules/vite/dist/node/index.js';
import { launchBrowser } from './helpers/browser-harness';

let server: Server;
let vite: ViteDevServer;
let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  vite = await createViteServer({
    cacheDir: await mkdtemp(path.join(tmpdir(), 'proto-tabs-drag-')),
    configFile: fileURLToPath(new URL('./fixtures/tabs-drag/vite.config.ts', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
  });
  server = createServer(vite.middlewares);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The fixture has no TCP address.');
  baseUrl = `http://127.0.0.1:${address.port}`;
  browser = await launchBrowser();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await vite?.close();
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
}, 60_000);

/** From, the way, and the exact list of asked values. Tabs are 100 px wide, 'a' is selected. */
const CASES = [
  { name: 'from a to c', way: [50, 150, 250], changes: ['c'] },
  { name: 'from a to c and back over a', way: [50, 250, 60], changes: [] },
  { name: 'from b, not selected, to c', way: [150, 200, 250], changes: ['c'] },
  { name: 'from b to c and back over b', way: [150, 250, 160], changes: ['b'] },
  { name: 'from a to c, which is disabled', way: [50, 150, 250], changes: [], off: 'c' },
  { name: 'a press on b', way: [150], changes: ['b'] },
  { name: 'a press on b without draggable', way: [150], changes: ['b'], draggable: false },
];

describe.sequential('Base Tabs, one request for each gesture of a real pointer', () => {
  for (const runtime of ['wc', 'react'])
    for (const touch of [false, true])
      it(`${runtime}, ${touch ? 'touch' : 'mouse'}`, async () => {
        const context = await browser.newContext({ hasTouch: touch });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const cdp = await context.newCDPSession(page);
        const seen: Record<string, string[]> = {};
        try {
          for (const { name, way, off, draggable = true } of CASES) {
            await page.goto(
              `${baseUrl}/?${new URLSearchParams({
                runtime,
                draggable: String(draggable),
                ...(off ? { off } : {}),
              })}`
            );
            const list = page.locator('[role=tablist]');
            await expect.poll(() => page.locator('[role=tab][aria-selected=true]').count()).toBe(1);
            const box = (await list.boundingBox())!;
            const at = (x: number) => ({ x: box.x + x, y: box.y + box.height / 2 });
            const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
              cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: x === undefined ? [] : [{ ...at(x), id: 1 }],
              });
            const steps = way.flatMap((x, i) =>
              i ? [0.25, 0.5, 0.75, 1].map((t) => way[i - 1]! + (x - way[i - 1]!) * t) : []
            );
            if (touch) await send('touchStart', way[0]);
            else {
              await page.mouse.move(at(way[0]!).x, at(way[0]!).y);
              await page.mouse.down();
            }
            for (const x of steps)
              if (touch) await send('touchMove', x);
              else await page.mouse.move(at(x).x, at(x).y);
            if (touch) await send('touchEnd');
            else await page.mouse.up();
            // Long enough for the click that a browser makes of a touch.
            await page.waitForTimeout(350);
            seen[name] = await page.evaluate(() => [...window.tabsDrag.changes]);
          }
          expect(seen).toEqual(
            Object.fromEntries(CASES.map(({ name, changes }) => [name, changes]))
          );
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      }, 60_000);
});
