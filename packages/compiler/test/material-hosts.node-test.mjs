import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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

async function verifyNoBaseStyle(page) {
  const bare = await page.evaluate(() => window.materialTest.blurSamples.at(-1));
  assert.equal(bare.decision, 'unavailable');
  assert.deepEqual(bare.requestedIntent, { kind: 'some', value: 'adaptive-blur' });
  assert.deepEqual(bare.diagnostics, ['unresolved-owned-opaque-fallback']);

  const button = page.locator('#app button.surface-regular');
  assert.equal(await button.evaluate((el) => el.classList.contains('glass-root')), false);
  const first = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.deepEqual(first.diagnostics, ['transparency-or-contrast-override']);
  await page.evaluate(() => {
    const { prefSource } = window.materialTest;
    // Even a matching pair added by the consumer cannot supply the missing authored style.
    const blur = [...document.querySelectorAll('#app div')].find((el) => el.textContent === 'Blur');
    blur.classList.add('blur-panel', 'bg-card', 'text-card-foreground');
    prefSource.set('preference.reducedTransparency', 'no-preference');
    prefSource.set('preference.contrast', 'no-preference');
    prefSource.set('preference.forcedColors', 'none');
  });
  await settle(page);
  const before = await page.evaluate(() => window.materialTest.blurSamples.at(-1));
  assert.deepEqual(before.diagnostics, ['unresolved-owned-opaque-fallback']);
  await page.evaluate(() =>
    window.materialTest.update({ blurMode: 'opaque', variant: 'prominent' })
  );
  await settle(page);
  const after = await page.evaluate(() => {
    const t = window.materialTest;
    return {
      bare: t.blurSamples.at(-1),
      blurFrames: t.compositorProvider.committed.length,
      glass: t.glassSamples.at(-1),
      fill: t.glassProvider.committed.at(-1)?.fallback.fill,
    };
  });
  assert.ok(after.bare.revision > bare.revision);
  assert.deepEqual(after.bare.requestedIntent, { kind: 'none' });
  assert.deepEqual(after.bare.diagnostics, [
    'no-active-material-candidate',
    'unresolved-owned-opaque-fallback',
  ]);
  assert.equal(after.blurFrames, 0);
  assert.equal(after.glass.decision, 'eligible');
  assert.ok(after.glass.revision > first.revision);
  assert.ok(Math.abs(after.fill[0] - 30 / 255) < 0.02);
  await page.evaluate(() => window.materialTest.dispose());
  await settle(page);
  assert.equal(await page.evaluate(() => window.materialTest.palette.listenerCount()), 0);
  assert.equal(await page.evaluate(() => window.materialTest.prefSource.listenerCount()), 0);
  assert.ok((await page.evaluate(() => window.materialTest.glassProvider.released)) >= 1);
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

  // 5. The prominent rule switches the authored fill while the previous frame still owns its reservation.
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
  const regular = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(regular.decision, 'eligible');
  // 此 provider 无法在同一帧调整内容，移除配色方案后仍应保留该诊断。
  assert.deepEqual(regular.diagnostics, ['appearance-held']);

  // Removing the scheme leaves the opaque pair intact. A palette update alone re-admits glass.
  await page.evaluate(() => window.materialTest.palette.setScheme());
  await settle(page);
  const withoutScheme = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(withoutScheme.decision, 'opaque-fallback');
  assert.deepEqual(withoutScheme.diagnostics, ['appearance-held', 'scheme-missing']);
  assert.equal(
    await glassBtn.evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(220, 230, 240)'
  );
  await page.evaluate(() => window.materialTest.palette.setScheme('light'));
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

  // 9. A replacement provider must never receive the candidate withdrawn in the same render.
  await page.evaluate(() => {
    const t = window.materialTest;
    return t.update({ material: 'opaque', glassProvider: t.replacementProvider });
  });
  await settle(page);
  const withdrawn = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(withdrawn.decision, 'opaque-fallback');
  assert.deepEqual(withdrawn.diagnostics, ['no-active-material-candidate']);
  assert.equal(
    await page.evaluate(() => window.materialTest.replacementProvider.committed.length),
    0
  );

  await page.evaluate(() => window.materialTest.update({ material: 'auto' }));
  await settle(page);
  const resumed = await page.evaluate(() => {
    const t = window.materialTest;
    const frame = t.replacementProvider.committed.at(-1);
    return {
      sample: t.glassSamples.at(-1),
      generation: frame?.generation,
      revision: frame?.revision,
    };
  });
  assert.equal(resumed.sample.decision, 'eligible');
  assert.equal(resumed.generation, resumed.sample.generation);
  assert.equal(resumed.revision, resumed.sample.revision);

  // An independent preference replacement blocks paint. Restoring the permissive source
  // alongside withdrawal must not briefly re-admit the previous candidate.
  await page.evaluate(() => {
    const t = window.materialTest;
    return t.update({ preferenceSource: t.replacementPreferences });
  });
  await settle(page);
  const blocked = await page.evaluate(() => {
    const t = window.materialTest;
    return { sample: t.glassSamples.at(-1), frames: t.replacementProvider.committed.length };
  });
  assert.equal(blocked.sample.decision, 'opaque-fallback');
  assert.deepEqual(blocked.sample.diagnostics, ['transparency-or-contrast-override']);
  await page.evaluate(() => {
    const t = window.materialTest;
    return t.update({ material: 'opaque', preferenceSource: t.prefSource });
  });
  await settle(page);
  const restored = await page.evaluate(() => {
    const t = window.materialTest;
    return {
      diagnostics: t.glassSamples.at(-1)?.diagnostics,
      frames: t.replacementProvider.committed.length,
      listeners: t.replacementPreferences.listenerCount(),
    };
  });
  assert.deepEqual(restored.diagnostics, ['no-active-material-candidate']);
  assert.equal(restored.frames, blocked.frames);
  assert.equal(restored.listeners, 0);

  // 10. A translucent CSS override invalidates the otherwise opaque authored pair.
  await page.evaluate(() => {
    const t = window.materialTest;
    return t.update({ material: 'auto', variant: 'clear', glassProvider: t.glassProvider });
  });
  await settle(page);
  const unavailable = await page.evaluate(() => window.materialTest.glassSamples.at(-1));
  assert.equal(unavailable.decision, 'unavailable');
  assert.deepEqual(unavailable.diagnostics, ['unresolved-owned-opaque-fallback']);

  // 11. A provider of the owned scene admits the surface.
  await page.evaluate(() => window.materialTest.sceneProvider.setFacts({ ready: true }));
  await settle(page);
  const sceneAfter = await page.evaluate(() => window.materialTest.sceneSamples.at(-1));
  assert.equal(sceneAfter.decision, 'eligible');

  // 12. Keyed replacement and final unmount release leases cleanly and leak zero preference listeners.
  await page.evaluate(() => window.materialTest.update({ variant: 'regular', buttonKey: 1 }));
  await settle(page);
  await page.evaluate(() => window.materialTest.dispose());
  await settle(page);
  assert.equal(await page.evaluate(() => window.materialTest.palette.listenerCount()), 0);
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
  const compile = (sourceOverrides) => {
    const program = createProtoProgram({
      rootNames: [fileName],
      currentDirectory: repoRoot,
      project: fixtureConfig,
      sourceOverrides,
    });
    const compiled = produceComponentIR(program, {
      fileName,
      exportName: 'MaterialHarness',
      publicName: 'MaterialHarness',
    });
    assert.equal(compiled.status, 'produced', JSON.stringify(compiled.diagnostics));
    return compiled.component;
  };
  const authored = compile();
  // Keep the same consumers and material declarations. Removing just the base styles
  // leaves the button with its conditional rules and the blur panel with no style at all.
  let noBaseStyleSource = await readFile(fixtureUrl, 'utf8');
  for (const rule of [
    "    def.rule({ when: () => true, style: tw('glass-root') });",
    "    def.rule({ when: () => true, style: tw('blur-panel bg-card text-card-foreground') });",
  ]) {
    assert.equal(noBaseStyleSource.split(rule).length, 2, 'remove exactly one complete base Rule');
    noBaseStyleSource = noBaseStyleSource.replace(rule, '');
  }
  const noBaseStyle = compile({ [fileName]: noBaseStyleSource });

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
          const authored = 'bg-background text-foreground';
          root.className = authored;
          root.style.cssText =
            'width:120px;height:40px;border-radius:12px;background-color:#f0f0f0;color:#141414';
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
          surface.commitStyle(authored);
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

  const runHost = async (host, component, verify, name) => {
    await t.test(name, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, name),
        host,
        component,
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
            .bg-secondary { background-color: rgb(220, 230, 240); }
            .text-secondary-foreground { color: rgb(10, 20, 30); }
            .bg-primary { background-color: rgb(30, 120, 220); }
            .text-primary-foreground { color: rgb(255, 255, 255); }
            .bg-card { background-color: rgb(245, 245, 245); }
            .text-card-foreground { color: rgb(15, 23, 42); }
            .glass-root,
            .press-root {
              display: inline-block;
              width: 120px;
              height: 40px;
              border-radius: 12px;
              border: 0;
            }
            .surface-regular, .surface-prominent { width: 120px; height: 40px; border-radius: 12px; }
            .surface-clear { background-color: rgba(255, 255, 255, 0.5); }
            .blur-panel {
              width: 140px;
              height: 48px;
              border-radius: 8px;
            }
            .glass-native {
              display: block;
              width: 120px;
              height: 40px;
              border-radius: 12px;
              border: 0;
            }
          </style>
          <main id="app"></main>
        `);
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await verify(page, host === 'vue2' || host === 'vue3');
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
  };
  for (const host of Object.keys(emitters)) {
    await runHost(host, authored, verifyMaterialLifecycle, host);
    await runHost(host, noBaseStyle, verifyNoBaseStyle, `${host} without base styles`);
  }
});
