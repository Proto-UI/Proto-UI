import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const fixtureUrl = new URL('./fixtures/authoring-material/material.proto.ts.txt', import.meta.url);
const fixtureConfig = fileURLToPath(
  new URL('./fixtures/authoring-material/tsconfig.json', import.meta.url)
);

const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );

async function setPref(page, key, value) {
  await page.evaluate(([k, v]) => window.materialTest.prefSource.set(k, v), [key, value]);
  await settle(page);
}

async function verifyMaterialLifecycle(page, verifyPress = false) {
  const glassBtn = page.locator('#app button.glass-root');

  // 1. Unknown preferences start fail-closed without faking optical eligibility.
  const initialSample = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(initialSample.decision, 'opaque-fallback');
  assert.deepEqual(initialSample.diagnostics, ['transparency-or-contrast-override']);
  assert.equal(await page.evaluate(() => window.materialTest.glassProvider.committed.length), 0);
  assert.equal(await page.evaluate(() => window.materialTest.nativeProvider.committed.length), 0);

  // 2. Affirmative preferences admit self-optical liquid-glass with transparent reservation and press rest.
  await page.evaluate(() => {
    const p = window.materialTest.prefSource;
    p.set('preference.reducedMotion', 'no-preference');
    p.set('preference.reducedTransparency', 'no-preference');
    p.set('preference.contrast', 'no-preference');
    p.set('preference.forcedColors', 'none');
  });
  await settle(page);

  const eligible = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(eligible.decision, 'eligible');
  assert.deepEqual(eligible.requestedIntent, { kind: 'some', value: 'liquid-glass' });
  assert.deepEqual(eligible.selectedBackend, { kind: 'some', value: 'self-optical' });
  assert.deepEqual(eligible.effectiveMotion, { kind: 'some', value: 'press' });
  assert.equal(
    await glassBtn.evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgba(0, 0, 0, 0)'
  );
  const firstFrame = await page.evaluate(() => window.materialTest.glassProvider.committed.at(-1));
  assert.equal(firstFrame.candidate.deformation.phase, 'rest');
  assert.ok(Math.abs(firstFrame.fallback.fill[0] - 220 / 255) < 0.02);
  for (const [selector, tag] of [
    ['#app input.glass-native', 'INPUT'],
    ['#app textarea.glass-native', 'TEXTAREA'],
  ]) {
    const native = await page.evaluate((selector) => {
      const root = document.querySelector(selector);
      const frame = window.materialTest.nativeProvider.committed.findLast(
        (item) => item.root === root
      );
      return (
        frame && {
          tag: frame.root.tagName,
          backend: frame.policy.selectedBackend,
          dataset: root.dataset.materialBackend,
          background: getComputedStyle(root).backgroundColor,
        }
      );
    }, selector);
    assert.ok(native, `${selector} receives a material frame`);
    assert.equal(native.tag, tag);
    assert.equal(native.backend, 'self-optical');
    assert.equal(native.dataset, 'self-optical');
    assert.equal(native.background, 'rgba(0, 0, 0, 0)');
  }
  if (verifyPress) await verifyVuePressCandidateTransition(page);

  // 3. Pointer press moves liquid-glass deformation from rest to pressed and back to rest.
  const box = await glassBtn.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await settle(page);
  const pressedFrame = await page.evaluate(() =>
    window.materialTest.glassProvider.committed.at(-1)
  );
  assert.equal(pressedFrame.candidate.deformation.phase, 'pressed');
  await page.mouse.up();
  await settle(page);
  const releasedFrame = await page.evaluate(() =>
    window.materialTest.glassProvider.committed.at(-1)
  );
  assert.equal(releasedFrame.candidate.deformation.phase, 'rest');

  // 4. Live reduced-motion transition fires observer, updates rule class, and downgrades deformation to static.
  await setPref(page, 'preference.reducedMotion', 'reduce');
  const reducedText = await glassBtn.textContent();
  assert.equal(reducedText, 'Glass(Reduced)');
  assert.ok(await glassBtn.evaluate((el) => el.classList.contains('reduced-motion')));
  assert.ok((await page.evaluate(() => window.materialTest.motionEvents)).includes('reduce'));
  const staticSample = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(staticSample.decision, 'eligible');
  assert.deepEqual(staticSample.effectiveMotion, { kind: 'some', value: 'static' });
  await setPref(page, 'preference.reducedMotion', 'no-preference');

  // 5. Dynamic prominent style rule measures updated opaque fill color rather than transparent reservation.
  await page.evaluate(() => window.materialTest.update({ variant: 'prominent' }));
  await settle(page);
  const prominentSample = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(prominentSample.decision, 'eligible');
  const prominentFrame = await page.evaluate(() =>
    window.materialTest.glassProvider.committed.at(-1)
  );
  assert.equal(prominentFrame.candidate.tint, 'style-fill');
  assert.ok(Math.abs(prominentFrame.fallback.fill[0] - 30 / 255) < 0.02);
  assert.ok(Math.abs(prominentFrame.fallback.fill[1] - 120 / 255) < 0.02);
  assert.ok(Math.abs(prominentFrame.fallback.fill[2] - 220 / 255) < 0.02);

  // 6. Candidate conflict immediately releases the optical lease and restores opaque fallback fill.
  const releasedBeforeConflict = await page.evaluate(
    () => window.materialTest.glassProvider.released
  );
  await page.evaluate(() => window.materialTest.update({ variant: 'conflict' }));
  await settle(page);
  const conflictSample = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(conflictSample.decision, 'opaque-fallback');
  assert.deepEqual(conflictSample.diagnostics, ['material-candidate-conflict']);
  assert.equal(
    await page.evaluate(() => window.materialTest.glassProvider.released),
    releasedBeforeConflict + 1
  );
  assert.equal(
    await glassBtn.evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(220, 230, 240)'
  );

  // Re-admit regular variant before checking preference overrides and backend compatibility.
  await page.evaluate(() => window.materialTest.update({ variant: 'regular' }));
  await settle(page);
  assert.equal(
    (await page.evaluate(() => window.materialTest.glassSamples.at(-1))).decision,
    'eligible'
  );

  // 7. Reduced transparency, forced colors, and contrast overrides immediately release lease and restore style.
  for (const [key, val] of [
    ['preference.reducedTransparency', 'reduce'],
    ['preference.forcedColors', 'active'],
    ['preference.contrast', 'more'],
  ]) {
    const priorReleased = await page.evaluate(() => window.materialTest.glassProvider.released);
    await setPref(page, key, val);
    const blocked = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
    assert.equal(blocked.decision, 'opaque-fallback');
    assert.equal(
      await page.evaluate(() => window.materialTest.glassProvider.released),
      priorReleased + 1
    );
    assert.equal(
      await glassBtn.evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(220, 230, 240)'
    );
    await setPref(page, key, key === 'preference.forcedColors' ? 'none' : 'no-preference');
  }

  // 8. browser-compositor backend is rejected for liquid-glass while admitted for adaptive-blur.
  await page.evaluate(() => window.materialTest.useCompositorForGlass(true));
  await settle(page);
  const mismatch = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(mismatch.decision, 'opaque-fallback');
  assert.deepEqual(mismatch.diagnostics, ['intent-backend-mismatch']);

  const blurEligible = await page.evaluate(() => window.materialTest.blurSamples.at(-1));
  assert.equal(blurEligible.decision, 'eligible');
  assert.deepEqual(blurEligible.selectedBackend, { kind: 'some', value: 'browser-compositor' });

  // Switch back to self-optical for withdrawal/clear/keyed tests.
  await page.evaluate(() => window.materialTest.useCompositorForGlass(false));
  await settle(page);

  // 9. Opaque material prop withdraws optical realization.
  await page.evaluate(() => window.materialTest.update({ material: 'opaque' }));
  await settle(page);
  const withdrawn = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(withdrawn.decision, 'opaque-fallback');
  assert.deepEqual(withdrawn.diagnostics, ['no-active-material-candidate']);

  // 10. Translucent fallback reports unresolved-owned-opaque-fallback (unavailable).
  await page.evaluate(() => window.materialTest.update({ material: 'auto', variant: 'clear' }));
  await settle(page);
  const unavailable = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(unavailable.decision, 'unavailable');
  assert.deepEqual(unavailable.diagnostics, ['unresolved-owned-opaque-fallback']);

  // 11. owned-scene paintReservation: 'required' holds until provider confirms readiness.
  const sceneBefore = await page.evaluate(() => window.materialTest.sceneSamples.at(-1));
  assert.equal(sceneBefore.decision, 'opaque-fallback');
  assert.deepEqual(sceneBefore.diagnostics, ['paint-reservation-unavailable']);
  await page.evaluate(() => window.materialTest.sceneProvider.setReservation('ready'));
  await settle(page);
  const sceneAfter = await page.evaluate(() => window.materialTest.sceneSamples.at(-1));
  assert.equal(sceneAfter.decision, 'eligible');

  // 12. Keyed replacement and final unmount release leases cleanly and leak zero preference listeners.
  await page.evaluate(() => window.materialTest.update({ variant: 'regular', buttonKey: 1 }));
  await settle(page);
  await page.evaluate(() => window.materialTest.dispose());
  await settle(page);
  assert.equal(await page.evaluate(() => window.materialTest.prefSource.listenerCount()), 0);
  assert.ok((await page.evaluate(() => window.materialTest.glassProvider.released)) >= 1);
  assert.ok((await page.evaluate(() => window.materialTest.compositorProvider.released)) >= 1);
  assert.ok((await page.evaluate(() => window.materialTest.sceneProvider.released)) >= 1);
  assert.ok((await page.evaluate(() => window.materialTest.nativeProvider.released)) >= 2);
}

async function verifyVuePressCandidateTransition(page) {
  const pressButton = page.locator('#app button.press-root');
  await page.evaluate(() => {
    const p = window.materialTest.prefSource;
    p.set('preference.reducedMotion', 'no-preference');
    p.set('preference.reducedTransparency', 'no-preference');
    p.set('preference.contrast', 'no-preference');
    p.set('preference.forcedColors', 'none');
  });
  await settle(page);
  const initialCandidate = await page.evaluate(
    () => window.materialTest.pressProvider.committed.at(-1)?.candidate.variant
  );
  assert.equal(initialCandidate, 'clear');

  const box = await pressButton.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await settle(page);

  const candidates = await page.evaluate(() =>
    window.materialTest.pressProvider.committed.map((frame) => frame.candidate.variant)
  );
  assert.deepEqual(candidates.slice(-2), ['clear', 'regular']);
  assert.equal(
    await page.evaluate(
      () => window.materialTest.pressProvider.committed.at(-1)?.candidate.variant
    ),
    'regular'
  );
  await page.mouse.up();
  await settle(page);
}

test('preferences and material feedback run consistently across all four Web targets', async (t) => {
  const fileName = fileURLToPath(fixtureUrl);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project: fixtureConfig,
  });
  const compiled = produceComponentIR(program, {
    fileName,
    exportName: 'MaterialHarness',
    publicName: 'MaterialHarness',
  });
  assert.equal(compiled.status, 'produced', JSON.stringify(compiled.diagnostics));

  const dir = await mkdtemp(path.join(tmpdir(), 'proto-material-hosts-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  await t.test(
    'adoption transfers the default media listeners and preserves explicit sources',
    async () => {
      const { outputFiles } = await build({
        stdin: {
          contents: `export { PreferenceObserver } from '@proto.ui/compiler/support/preferences';
          export { MaterialSurface } from '@proto.ui/compiler/support/material';`,
          resolveDir: path.join(repoRoot, 'packages/compiler'),
        },
        globalName: 'support',
        bundle: true,
        write: false,
      });
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: outputFiles[0].text });
        const snapshots = await page.evaluate(() => {
          const frame = document.createElement('iframe');
          document.body.append(frame);
          const target = frame.contentDocument;
          const root = document.createElement('div');
          document.body.append(root);
          const life = new AbortController();
          const keys = ['preference.reducedTransparency'];
          const observer = new support.PreferenceObserver(keys);
          const surface = new support.MaterialSurface();
          const active = [0, 0];
          let subscriptions = 0;
          let releases = 0;
          const custom = {
            get: () => 'reduce',
            subscribe() {
              subscriptions++;
              return () => releases++;
            },
          };
          for (const [index, doc] of [document, target].entries()) {
            const win = doc.defaultView;
            const match = win.matchMedia.bind(win);
            win.matchMedia = (query) => {
              const list = match(query);
              if (!query.startsWith('(prefers-reduced-transparency:')) return list;
              const add = list.addEventListener.bind(list);
              const remove = list.removeEventListener.bind(list);
              list.addEventListener = (...args) => {
                add(...args);
                active[index]++;
              };
              list.removeEventListener = (...args) => {
                remove(...args);
                active[index]--;
              };
              return list;
            };
          }
          const geometry = {
            current: () => ({
              root,
              generation: 1,
              revision: 1,
              bounds: root.getBoundingClientRect(),
              measurable: true,
            }),
            listen(signal, publish) {
              const resize = new ResizeObserver(() => publish(this.current()));
              resize.observe(root);
              signal.addEventListener('abort', () => resize.disconnect(), { once: true });
            },
          };
          const slot = {
            version: 2,
            shape: { kind: 'rounded-rect', geometry: 'style' },
            source: { kind: 'in-app-backdrop' },
            fallback: { fill: 'style', foreground: 'style' },
          };
          const readings = [];
          observer.attach(root, life.signal, ([value]) => readings.push(value));
          surface.attach(geometry, root, life.signal, slot, () => []);
          const steps = [];
          const sample = () => steps.push([...active, subscriptions, releases]);
          sample();
          target.body.append(target.adoptNode(root));
          observer.update();
          surface.update();
          sample();
          observer.update(custom);
          surface.update(custom);
          sample();
          document.body.append(document.adoptNode(root));
          observer.update(custom);
          surface.update(custom);
          sample();
          const explicit = readings.at(-1);
          observer.update();
          surface.update();
          sample();
          life.abort();
          sample();
          return { steps, retired: observer.get(keys[0]), explicit };
        });
        assert.deepEqual(errors, []);
        assert.deepEqual(snapshots, {
          steps: [
            [2, 0, 0, 0],
            [0, 2, 0, 0],
            [0, 0, 2, 0],
            [0, 0, 2, 0],
            [2, 0, 2, 2],
            [0, 0, 2, 2],
          ],
          retired: 'unknown',
          explicit: 'reduce',
        });
      } finally {
        await page.close();
      }
    }
  );

  for (const host of Object.keys(emitters)) {
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        compiled.component,
        host === 'react' ? 'material-client.tsx' : 'material-client.ts',
        'shared/material.ts'
      );
      const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
      try {
        await page.setContent(`
          <style>
            .glass-root {
              display: inline-block;
              width: 120px;
              height: 40px;
              border-radius: 12px;
              border: 0;
              color: rgb(10, 20, 30);
            }
            .press-root {
              display: inline-block;
              width: 120px;
              height: 40px;
              border-radius: 12px;
              border: 0;
              background-color: rgb(220, 230, 240);
              color: rgb(10, 20, 30);
            }
            .surface-regular { background-color: rgb(220, 230, 240); }
            .surface-prominent { background-color: rgb(30, 120, 220); color: rgb(255, 255, 255); }
            .surface-clear { background-color: rgba(255, 255, 255, 0.5); }
            .blur-panel {
              width: 140px;
              height: 48px;
              border-radius: 8px;
              background-color: rgb(245, 245, 245);
              color: rgb(15, 23, 42);
            }
            .glass-native {
              display: block;
              width: 120px;
              height: 40px;
              border-radius: 12px;
              border: 0;
              background-color: rgb(220, 230, 240);
              color: rgb(10, 20, 30);
            }
          </style>
          <main id="app"></main>
        `);
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await verifyMaterialLifecycle(page, host === 'vue2' || host === 'vue3');
        assert.deepEqual(errors, []);
      } catch (err) {
        if (errors.length) {
          throw new AggregateError([err, ...errors], `${err}\n${errors.join('\n')}`);
        }
        throw err;
      } finally {
        await page.close();
      }
    });
  }
});
