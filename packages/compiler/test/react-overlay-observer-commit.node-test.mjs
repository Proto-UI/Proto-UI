import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const source = `import { asFocusScope, createAnatomyFamily, definePrototype, tw } from '@proto.ui/core/authoring';
const family = createAnatomyFamily('observer overlay', {
  roles: { root: { actions: { open: [], close: ['string'] } }, opener: {}, surface: {} },
});
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'observer-overlay',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => true });
    const seen = def.state.define<number>('seen', { initialize: () => 0 });
    def.expose.state('seen', seen);
    def.expose.action('flip', def.action('flip', (run) => run.set(open, !run.get(open))));
    def.observe(open, def.action('record', (run) => run.set(seen, run.get(seen) + 1)));
    def.anatomy.claim(family, { role: 'surface' });
    def.view.overlay({ open, portal: true, family, trigger: 'opener' });
    def.view.presence({ present: open, mode: 'transition', duration: 0 });
    asFocusScope({ entry: 'first', restore: 'trigger', trap: false, loop: true });
    return (view) =>
      view.el('section', { style: tw('panel') }, [
        view.get(seen) > 0 ? 'seen' : 'none',
      ]);
  },
});`;

function component() {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'ObsOverlay' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function traceLegacyObserver({ name }) {
  const { createElement, createRoot, flushSync } = window.consumer;
  const Component = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const ref = { current: null };
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Component, { ref })));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const before = ref.current.seen;
  ref.current.flip();
  await Promise.resolve();
  flushSync(() => {});
  const after = ref.current.seen;
  flushSync(() => root.unmount());
  host.remove();
  return [before, after];
}

test('native React preserves overlay observers after commit', async (t) => {
  const ir = component();
  const authored = emitters.react(ir);
  assert.doesNotMatch(authored, /\bbindInputView\b/, 'program must lower natively');
  assert.match(authored, /observeCallback\(record\(\)\)/);
  typecheckNativeModule([authored], 'react');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  assert.deepEqual(
    await inputTraces(browser, 'react', 'ObsOverlay', { authored }, traceLegacyObserver),
    { authored: [0, 1] }
  );
});
