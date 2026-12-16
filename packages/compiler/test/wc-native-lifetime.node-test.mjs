import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { MANIFEST } from './golden/manifest.mjs';
import { loadProgram, readBaseline } from './golden/harness.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { analyzeComponent } from '../src/middle.ts';
import { emitWebComponentsModule } from '../src/emit/web-components.ts';
import { supportsWebComponentsLocal } from '../src/hosts/web-components.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const compiler = fileURLToPath(new URL('../', import.meta.url));

/** Bundle generated modules beside a client, as local-only-web.node-test.mjs does. */
async function bundle(client, generated) {
  const result = await build({
    stdin: { contents: client, resolveDir: compiler },
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'generated-source',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
            contents: generated[path],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

async function evaluate(t, script, run) {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(run);
  assert.deepEqual(errors, []);
  return result;
}

const both = (ir) => ({
  native: emitWebComponents(ir),
  legacy: emitWebComponentsModule(analyzeComponent(ir, 'web-components')),
});

// A plausible hand-written element with the three lifetime faults: it rebuilds
// on every connection, keeps its state on the instance, and never guards a listener.
const faulty = `
  const labels = ['zero:+0:copied:idle', 'one:-0:copied:active', 'two:NaN:copied:active', 'three:NaN:copied:active', 'four:+0:copied:idle', 'five'];
  export class NativeLocal extends HTMLElement {
    count = 0;
    connectedCallback() {
      const button = this.ownerDocument.createElement('button');
      button.addEventListener('click', () => { this.count++; this.draw(); });
      this.replaceChildren(button);
      this.draw();
    }
    disconnectedCallback() { this.replaceChildren(); }
    draw() { const button = this.querySelector('button'); if (button) button.textContent = labels[this.count]; }
  }
`;

test('a native custom element keeps state across a move, resets it after retirement and ignores its retired button', async (t) => {
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const ir = (await loadProgram(entry)).component;
  assert.equal(supportsWebComponentsLocal(analyzeComponent(ir, 'web-components')), true);
  const generated = { ...both(ir), faulty };
  assert.notEqual(generated.native, generated.legacy);
  typecheckNativeModule(generated.native, 'web-components');
  const client = `
    import { NativeLocal as native } from 'generated:native';
    import { NativeLocal as legacy } from 'generated:legacy';
    import { NativeLocal as faulty } from 'generated:faulty';
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    async function lifetime(name, Element) {
      customElements.define('lifetime-' + name, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const aside = document.body.appendChild(document.createElement('aside'));
      const element = new Element(), trace = {};
      host.append(element); await tick();
      const first = element.querySelector('button');
      trace.initial = first.textContent;
      first.click(); first.click(); await tick();
      trace.clicked = first.textContent;
      // (a) Two moves inside one task never leave the element disconnected at a microtask.
      aside.append(element); host.append(element); await tick();
      trace.moved = [element.querySelector('button') === first, element.textContent];
      // (b) A disconnection that survives the microtask checkpoint retires the view.
      element.remove(); await tick();
      trace.retired = element.childNodes.length;
      first.click(); first.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick();
      trace.retiredButton = first.textContent;
      host.append(element); await tick();
      const second = element.querySelector('button');
      trace.reconnected = [second !== first, second.textContent];
      // (c) The first view's button is not an input of the second view.
      first.click(); await tick();
      trace.oldButton = [second.textContent, first.textContent];
      second.click(); await tick();
      trace.newButton = second.textContent;
      host.remove(); aside.remove();
      return trace;
    }
    window.lifetimes = async () => ({
      native: await lifetime('native', native),
      legacy: await lifetime('legacy', legacy),
      faulty: await lifetime('faulty', faulty),
    });
  `;
  const traces = await evaluate(t, await bundle(client, generated), () => window.lifetimes());
  const zero = 'zero:+0:copied:idle',
    two = 'two:NaN:copied:active';
  assert.deepEqual(traces.native, {
    initial: zero,
    clicked: two,
    moved: [true, two],
    retired: 0,
    retiredButton: two,
    reconnected: [true, zero],
    oldButton: [zero, two],
    newButton: 'one:-0:copied:active',
  });
  assert.deepEqual(traces.legacy, traces.native, 'the old emitter defines this contract');
  // Negative control: each lifetime observation separates a faulty element.
  assert.deepEqual([traces.faulty.initial, traces.faulty.clicked], [zero, two]);
  assert.deepEqual(traces.faulty.moved, [false, two], 'a move replaced the view');
  assert.deepEqual(
    traces.faulty.reconnected,
    [true, 'four:+0:copied:idle'],
    'retirement kept the state and the retired button changed it'
  );
  assert.deepEqual(
    traces.faulty.oldButton,
    ['five', two],
    'the retired button operated the new view'
  );
});

test('generated native Web Components button reconnection rejects stale closures, duplicate move listeners and superseded disconnects', async (t) => {
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const ir = (await loadProgram(entry)).component;
  assert.equal(supportsWebComponentsLocal(analyzeComponent(ir, 'web-components')), true);
  const base = both(ir);
  assert.notEqual(base.native, base.legacy);
  assert.doesNotMatch(base.native, /@proto\.ui\/compiler\/support/);

  const clickGuard =
    '_root.addEventListener("click", () => {\n            if (this.#root !== _root)\n                return;';
  assert.ok(
    base.native.includes(clickGuard),
    'generated native output guards click on current root'
  );
  const staleClosure = base.native.replace(clickGuard, '_root.addEventListener("click", () => {');

  const connectHeader =
    '    #root: HTMLElement | undefined;\n    #epoch = 0;\n    connectedCallback(): void {\n        if (!this.isConnected || this.#root)\n            return;';
  const clickListener =
    '        _root.addEventListener("click", () => {\n            if (this.#root !== _root)\n                return;\n            if (disabled_2(count))\n                return;\n            advance();\n        });';
  assert.ok(
    base.native.includes(connectHeader),
    'generated native output guards connectedCallback'
  );
  assert.ok(
    base.native.includes(clickListener),
    'generated native output binds click listener once'
  );
  const duplicateListener = base.native
    .replace(
      connectHeader,
      '    #root: HTMLElement | undefined;\n    #epoch = 0;\n    #bindClick?: () => void;\n    connectedCallback(): void {\n        if (!this.isConnected)\n            return;\n        if (this.#root) {\n            this.#bindClick?.();\n            return;\n        }'
    )
    .replace(
      clickListener,
      '        this.#bindClick = () => {\n' +
        clickListener
          .split('\n')
          .map((line) => '    ' + line)
          .join('\n') +
        '\n        };\n        this.#bindClick();'
    );

  const epochGuard =
    '        const $epoch = ++this.#epoch;\n        queueMicrotask(() => {\n            if ($epoch !== this.#epoch || this.isConnected)';
  assert.ok(base.native.includes(epochGuard), 'generated native output tracks disconnect epoch');
  const droppedEpoch = base.native.replace(
    epochGuard,
    '        queueMicrotask(() => {\n            if (this.isConnected)'
  );

  const generated = { ...base, staleClosure, duplicateListener, droppedEpoch };
  const client = `
    import { NativeLocal as native } from 'generated:native';
    import { NativeLocal as legacy } from 'generated:legacy';
    import { NativeLocal as staleClosure } from 'generated:staleClosure';
    import { NativeLocal as duplicateListener } from 'generated:duplicateListener';
    import { NativeLocal as droppedEpoch } from 'generated:droppedEpoch';
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    function observeStep(run) {
      const is = Object.is;
      const steps = [];
      try {
        Object.is = (old, next) => {
          if (typeof old === 'number' && typeof next === 'number' && old >= 0 && old <= 3 && next === old + 1) {
            if (!steps.includes(next)) steps.push(next);
          }
          return is(old, next);
        };
        run();
      } finally {
        Object.is = is;
      }
      return steps;
    }
    async function reconnection(name, Element) {
      customElements.define('reconnect-' + name, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const aside = document.body.appendChild(document.createElement('aside'));
      const element = new Element();
      host.append(element); await tick();
      const first = element.querySelector('button');
      first.click(); await tick();
      // Same-task move twice while enabled (count === 1): must keep button and fire once on click.
      aside.append(element); host.append(element); await tick();
      const afterMoveSame =
        element.querySelector('button') === first && element.querySelectorAll('button').length === 1;
      const movedClickSteps = observeStep(() => first.click());
      await tick();
      const afterMoveClick = [afterMoveSame, movedClickSteps, first.textContent];
      // Superseded disconnect must not retire before the latest disconnect microtask checkpoint.
      element.remove();
      host.append(element);
      queueMicrotask(() => { host.append(element); });
      element.remove();
      await tick();
      const superseded = [element.querySelector('button') === first, element.textContent];
      // Real retirement while enabled (count === 2 < 4).
      const retiredWasEnabled = !first.disabled;
      element.remove(); await tick();
      const retiredChildren = element.childNodes.length;
      const retiredBeforeReconnect = observeStep(() => {
        first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await tick();
      // Reconnect builds a fresh button; clicking the enabled retired old button must not enter advance().
      host.append(element); await tick();
      const second = element.querySelector('button');
      const reconnected = [second !== first && element.isConnected, second.textContent];
      const retiredAfterReconnect = observeStep(() => {
        first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await tick();
      const freshClick = observeStep(() => second.click());
      await tick();
      const afterFresh = [second.textContent, first.textContent];
      host.remove(); aside.remove();
      return {
        afterMoveClick,
        superseded,
        retiredWasEnabled,
        retiredChildren,
        retiredBeforeReconnect,
        reconnected,
        retiredAfterReconnect,
        freshClick,
        afterFresh,
      };
    }
    window.reconnections = async () => ({
      native: await reconnection('native', native),
      legacy: await reconnection('legacy', legacy),
      staleClosure: await reconnection('stale-closure', staleClosure),
      duplicateListener: await reconnection('duplicate-listener', duplicateListener),
      droppedEpoch: await reconnection('dropped-epoch', droppedEpoch),
    });
  `;
  const traces = await evaluate(t, await bundle(client, generated), () => window.reconnections());
  const zero = 'zero:+0:copied:idle',
    one = 'one:-0:copied:active',
    two = 'two:NaN:copied:active';
  const expected = {
    afterMoveClick: [true, [2], two],
    superseded: [true, two],
    retiredWasEnabled: true,
    retiredChildren: 0,
    retiredBeforeReconnect: [],
    reconnected: [true, zero],
    retiredAfterReconnect: [],
    freshClick: [1],
    afterFresh: [one, two],
  };
  assert.deepEqual(traces.native, expected);
  assert.deepEqual(traces.legacy, traces.native, 'legacy defines the button reconnection contract');
  // Negative controls: each generated-output mutation must be caught by its dedicated observation.
  assert.deepEqual(
    traces.staleClosure.retiredBeforeReconnect,
    [3],
    'removing the root guard enters the stale closure while retired'
  );
  assert.deepEqual(
    traces.staleClosure.retiredAfterReconnect,
    [4],
    'removing the root guard enters the stale closure after reconnect'
  );
  assert.deepEqual(
    traces.staleClosure.afterFresh,
    [one, two],
    'DOM text alone hides stale-closure entry without action observation'
  );
  assert.deepEqual(
    traces.duplicateListener.afterMoveClick,
    [true, [2, 3, 4], 'four:+0:copied:idle'],
    're-binding click on move causes duplicate action entries on one click'
  );
  assert.deepEqual(
    traces.droppedEpoch.superseded,
    [false, zero],
    'dropping the disconnect epoch retires the button prematurely before the current checkpoint'
  );
});

test('every admitted corpus program behaves as its old Web Components module does', async (t) => {
  const generated = {},
    names = [];
  // The stored IR of each corpus program is the producer output the snapshot test verifies.
  for (const [file, text] of readBaseline()) {
    if (!file.endsWith('/ir.json.golden')) continue;
    const ir = JSON.parse(text);
    let unit;
    try {
      unit = analyzeComponent(ir, 'web-components');
    } catch {
      continue;
    }
    if (!supportsWebComponentsLocal(unit)) continue;
    const index = names.push(file) - 1,
      sources = both(ir);
    generated[`native${index}`] = sources.native;
    generated[`legacy${index}`] = sources.legacy;
  }
  assert.ok(names.length > 1, 'the corpus holds several admitted programs');
  typecheckNativeModule(
    names.map((_, index) => generated[`native${index}`]),
    'web-components'
  );
  const client = `
    ${names.map((_, index) => `import * as native${index} from 'generated:native${index}'; import * as legacy${index} from 'generated:legacy${index}';`).join('\n')}
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const elementOf = module => Object.values(module).find(value => typeof value === 'function' && value.prototype instanceof HTMLElement);
    async function exercise(tag, Element) {
      customElements.define(tag, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const element = new Element(), trace = [];
      const record = () => trace.push(element.innerHTML + '|' + [...element.querySelectorAll('*')].map(node => String(node.disabled) + node.tabIndex).join());
      host.append(element); record(); await tick(); record();
      for (let round = 0; round < 6; round++) {
        for (const node of element.querySelectorAll('*')) node.click();
        record(); await tick(); record();
      }
      const retired = [...element.querySelectorAll('*')];
      host.append(element); record(); await tick(); record();
      element.remove(); record(); await tick(); record();
      for (const node of retired) node.click();
      await tick(); trace.push(retired.map(node => node.outerHTML).join());
      host.append(element); record(); await tick(); record();
      for (const node of element.querySelectorAll('*')) node.click();
      await tick(); record();
      host.remove();
      return trace;
    }
    window.corpus = async () => {
      const out = [];
      ${names.map((_, index) => `out.push([await exercise('corpus-native-${index}', elementOf(native${index})), await exercise('corpus-legacy-${index}', elementOf(legacy${index}))]);`).join('\n')}
      return out;
    };
  `;
  const traces = await evaluate(t, await bundle(client, generated), () => window.corpus());
  let interactive = 0;
  traces.forEach(([native, legacy], index) => {
    assert.ok(native[1].length > 1, `${names[index]} rendered nothing`);
    assert.deepEqual(native, legacy, names[index]);
    if (new Set(native).size > 4) interactive++;
  });
  assert.ok(interactive > 0, 'at least one compared program changes under input');
  t.diagnostic(`${names.length} admitted programs compared, ${interactive} with changing views`);
});
