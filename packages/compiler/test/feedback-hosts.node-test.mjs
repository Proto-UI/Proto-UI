import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const source = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);
test('caller content and vector geometry follow live host inputs', async (t) => {
  const { component } = authoredSource(source, 'Feedback');
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-feedback-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        component,
        host === 'react' ? 'feedback-consumer.tsx' : 'feedback-consumer.ts',
        'shared/feedback-inputs.ts'
      );
      const page = await browser.newPage();
      try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent('<main id="app"></main>');
        await page.addScriptTag({ content });
        await page.locator('section > div > input').fill('typed');
        await page.evaluate(() => {
          window.saved = document.querySelector('input');
          window.saved.addEventListener(
            'change',
            () => (window.changes = (window.changes ?? 0) + 1)
          );
        });
        const snapshot = () =>
          page.evaluate(() => {
            const [fixed, dynamic] = document.querySelectorAll('svg');
            return {
              slot: [
                document.querySelector('section').textContent,
                document.querySelectorAll('input').length,
                document.querySelector('section > div > input') === window.saved,
                window.saved.value,
              ],
              attributes: [
                'width',
                'height',
                'stroke-width',
                'stroke',
                'fill',
                'viewBox',
                'stroke-linecap',
                'stroke-linejoin',
              ].map((name) => fixed.getAttribute(name)),
              namespaces: [...document.querySelectorAll('svg, svg *')].every(
                (node) => node.namespaceURI === 'http://www.w3.org/2000/svg'
              ),
              fixed: fixed.querySelector('path').getAttribute('d'),
              dynamic: [...dynamic.querySelectorAll('*')].map((node) => node.localName),
            };
          });
        const initial = await snapshot();
        assert.deepEqual(await page.locator('u').allTextContents(), ['before', 'end']);
        assert.deepEqual(initial.slot, ['beforebeforeafter', 1, true, 'typed']);
        assert.deepEqual(initial.attributes, [
          '24',
          '24',
          '2',
          'black',
          'none',
          '0 0 24 24',
          'round',
          'round',
        ]);
        assert.equal(initial.namespaces, true);
        assert.deepEqual(initial.dynamic, ['path']);
        await page.evaluate(() => window.toggle());
        assert.equal(await page.locator('section').getAttribute('class'), 'active');
        assert.deepEqual(await snapshot(), initial);
        await page.evaluate(() => window.update());
        const next = await snapshot();
        assert.deepEqual(await page.locator('u').allTextContents(), ['changed', 'end']);
        assert.deepEqual(next.slot, ['changedchangedafter', 1, true, 'typed']);
        assert.deepEqual(next.attributes, [
          '36',
          '36',
          '4',
          'blue',
          'red',
          '0 0 24 24',
          'round',
          'round',
        ]);
        assert.equal(next.namespaces, true);
        assert.equal(next.fixed, 'M1 2L9 10');
        assert.deepEqual(next.dynamic, ['g', 'circle', 'path']);
        assert.equal(await page.locator('svg g').getAttribute('transform'), 'translate(1 1)');
        assert.equal(
          await page.evaluate(() => {
            window.saved.dispatchEvent(new Event('change'));
            return window.changes;
          }),
          1
        );
        if (host === 'web-components') {
          assert.deepEqual(
            await page.evaluate(async () => {
              const frame = document.createElement('iframe');
              document.body.append(frame);
              const app = document.querySelector('main');
              const dynamic = app.querySelector('feedback-dynamic');
              const root = dynamic.querySelector('svg');
              const target = frame.contentDocument;
              const wrap = app.querySelector('feedback-wrap');
              const typed = window.saved;
              try {
                target.body.append(dynamic, wrap);
                dynamic.name = 'curve';
                await Promise.resolve();
                const moved = dynamic.querySelector('svg') === root;
                const path =
                  root.querySelector('path') instanceof frame.contentWindow.SVGPathElement;
                const input = wrap.querySelector('input') === typed && typed.value === 'typed';
                app.append(dynamic, wrap);
                dynamic.name = 'ring';
                await Promise.resolve();
                return {
                  moved,
                  path,
                  input,
                  restored: root.querySelector('circle') instanceof SVGCircleElement,
                };
              } finally {
                frame.remove();
              }
            }),
            { moved: true, path: true, input: true, restored: true }
          );
          assert.deepEqual(
            await page.evaluate(async () => {
              const host = document.querySelector('feedback-wrap');
              const item = document.createElement('em');
              host.append(item);
              await Promise.resolve();
              const inserted = item.parentElement === host.querySelector('section > div');
              host.remove();
              await Promise.resolve();
              const restored = item.parentElement === host;
              document.querySelector('main').append(host);
              return [
                inserted,
                restored,
                item.parentElement === host.querySelector('section > div'),
                host.querySelector('input') === window.saved,
              ];
            }),
            [true, true, true, true]
          );
          assert.deepEqual(
            await page.evaluate(async () => {
              const app = document.querySelector('main');
              const content = app.querySelector('feedback-content');
              const first = content.firstElementChild;
              const next = content.nextSibling;
              app.remove();
              await Promise.resolve();
              const kept = content.parentNode === app && content.nextSibling === next;
              document.body.append(app);
              return [
                kept,
                content.isConnected,
                content.firstElementChild === first,
                content.textContent,
              ];
            }),
            [true, true, true, 'changedend']
          );
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
