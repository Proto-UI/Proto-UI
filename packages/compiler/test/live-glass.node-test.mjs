/** One compiled part with the live glass provider, on a page of ordinary elements, on each Web target. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { bundleGlassPart, hosts } from './fixtures/live-glass/bundle.mjs';

const page = `<!doctype html><html lang="en"><style>
  body { margin: 0; font: 17px/1.5 Georgia, serif; color: #1c1c1e; background: #fff }
  article { width: 420px; padding: 20px } h1 { margin: 0 0 8px; font-size: 30px; color: #b3261e }
  .band { height: 110px; border-radius: 12px; background: linear-gradient(120deg, #0b57d0, #7b2ff7 40%, #ff6d00 75%, #ffd600) }
  #parent { position: absolute; left: 90px; top: 110px }
  .glass-card { display: block; box-sizing: border-box; width: 260px; height: 130px; border-radius: 26px; padding: 50px 0; text-align: center; font: 600 20px/30px system-ui, sans-serif; background-color: rgb(255, 255, 255); color: rgb(0, 0, 0) }
  </style><article><h1>An ordinary page</h1><p>These lines are plain text in the document. The glass above them bends, blurs and colours whatever lies there, and nothing on this page knows about it.</p><div class="band"></div><p>More text follows below the coloured band, so that the lower edge of the glass has something to bend as well.</p></article>
  <div id="parent"><div id="app"></div></div></html>`;

test('a compiled part shows live glass on every Web target', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  for (const host of hosts)
    await t.test(host, async () => {
      const content = await bundleGlassPart(host);
      const tab = await browser.newPage({
        viewport: { width: 460, height: 420 },
        deviceScaleFactor: 2,
      });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.stack ?? error.message));
      const settle = () => tab.waitForTimeout(400);
      const last = () => tab.evaluate(() => samples.at(-1));
      const show = (props) =>
        tab.evaluate((next) => {
          window.samples ??= [];
          window.provider ??= createLiveGlassProvider({
            window,
            scheme: () => window.scheme,
            subscribeScheme(invalidate) {
              window.turn = invalidate;
              return () => {};
            },
          });
          const all = {
            label: 'Glass',
            ...next,
            materialProvider: window.provider,
            onSample: (value) => window.samples.push(value),
          };
          if (window.part) window.part.update(all);
          else window.part = mountPart(document.getElementById('app'), all);
        }, props);
      /** Colours of the pixels left of the label, inside the glass. */
      const inside = async () => {
        const shot = await tab.screenshot();
        return tab.evaluate(async (data) => {
          const blob = new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))]);
          const image = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(2 * 120, 2 * 130, 60, 160).data;
          const seen = new Set();
          for (let i = 0; i < pixels.length; i += 4) seen.add(pixels.slice(i, i + 3).join());
          return { colours: seen.size, first: [...pixels.slice(0, 3)] };
        }, shot.toString('base64'));
      };
      const opaque = { colours: 1, first: [255, 255, 255] };
      try {
        await tab.setContent(page);
        await tab.addScriptTag({ content });

        // Without a scheme the part stays opaque, and the report names what is missing.
        await show({ material: 'glass' });
        await settle();
        assert.deepEqual((await last()).diagnostics, ['scheme-missing']);
        assert.deepEqual(await inside(), opaque);

        await tab.evaluate(() => {
          window.scheme = 'light';
          window.turn();
        });
        await settle();
        const sample = await last();
        assert.equal(sample.decision, 'eligible', JSON.stringify(sample));
        assert.equal(sample.selectedProfile.value, 'live-glass-provisional');
        assert.ok((await inside()).colours > 50, 'the page shows through the glass');
        if (process.env.LIVE_GLASS_SHOTS)
          writeFileSync(
            path.join(process.env.LIVE_GLASS_SHOTS, `page-${host}.png`),
            await tab.screenshot()
          );

        // An ancestor that fades takes the backdrop away: the plate appears, not a hole.
        await tab.evaluate(() => (document.getElementById('parent').style.opacity = '0.99'));
        await settle();
        const faded = await inside();
        assert.ok(
          faded.colours < 8 && faded.first.every((channel) => channel > 240),
          JSON.stringify(faded)
        );
        await tab.evaluate(() => (document.getElementById('parent').style.opacity = ''));

        await show({ material: 'opaque' });
        await settle();
        assert.deepEqual(await inside(), opaque);
        await show({ material: 'glass' });
        await settle();
        assert.ok((await inside()).colours > 50);
        await tab.evaluate(() => part.unmount());
        assert.equal(await tab.evaluate(() => document.adoptedStyleSheets.length), 0);

        // A content policy that blocks the filter leaves the opaque part, not a hole.
        await tab.route('http://glass.test/', (route) =>
          route.fulfill({
            contentType: 'text/html',
            headers: { 'content-security-policy': "img-src 'self'" },
            body: page,
          })
        );
        await tab.goto('http://glass.test/');
        await tab.addScriptTag({ content });
        await tab.evaluate(() => (window.scheme = 'light'));
        await show({ material: 'glass' });
        await settle();
        assert.deepEqual((await last()).diagnostics, ['filter-blocked']);
        assert.deepEqual(await inside(), opaque);
        assert.deepEqual(errors, []);
      } finally {
        await tab.close();
      }
    });
});
