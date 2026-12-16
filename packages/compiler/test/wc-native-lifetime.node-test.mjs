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

test('native custom elements suppress retired-enabled and disabled action entry on button and non-button roots', async (t) => {
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const buttonIr = (await loadProgram(entry)).component;
  const divIr = {
    ...buttonIr,
    connections: [],
    view: { ...buttonIr.view, tag: 'div', activate: buttonIr.connections[0].fn },
  };
  assert.equal(supportsWebComponentsLocal(analyzeComponent(divIr, 'web-components')), true);
  const buttonNative = emitWebComponents(buttonIr);
  const divNative = emitWebComponents(divIr);
  const divLegacy = emitWebComponentsModule(analyzeComponent(divIr, 'web-components'));
  typecheckNativeModule([buttonNative, divNative], 'web-components');

  // Concrete generated-output negative controls: stripping either guard must fail the probe.
  const dropInactive = buttonNative.replace(/if \(this\.#root !== _root\)\s*return;/, '');
  const dropDisabled = buttonNative.replace(/if \(disabled_2\(count\)\)\s*return;/, '');
  const dropDivDisabled = divNative.replace(/if \(disabled_2\(count\)\)\s*return;/, '');
  assert.notEqual(dropInactive, buttonNative);
  assert.notEqual(dropDisabled, buttonNative);
  assert.notEqual(dropDivDisabled, divNative);

  const generated = {
    buttonNative,
    divNative,
    divLegacy,
    dropInactive,
    dropDisabled,
    dropDivDisabled,
  };
  const client = `
    import { NativeLocal as buttonNative } from 'generated:buttonNative';
    import { NativeLocal as divNative } from 'generated:divNative';
    import { NativeLocal as divLegacy } from 'generated:divLegacy';
    import { NativeLocal as dropInactive } from 'generated:dropInactive';
    import { NativeLocal as dropDisabled } from 'generated:dropDisabled';
    import { NativeLocal as dropDivDisabled } from 'generated:dropDivDisabled';
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    function countSteps(match, fn) {
      const is = Object.is;
      let hits = 0;
      Object.is = (old, next) => {
        if (typeof old === 'number' && typeof next === 'number' && match(old, next)) hits++;
        return is(old, next);
      };
      try { fn(); } finally { Object.is = is; }
      return hits;
    }
    async function probe(name, Element, selector) {
      customElements.define('guard-' + name, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const el = new Element();
      host.append(el); await tick();
      const first = el.querySelector(selector);
      first.click(); first.click(); await tick();
      // Retire while enabled (count === 2), reconnect a fresh owner, then click the retired node.
      el.remove(); await tick();
      host.append(el); await tick();
      const second = el.querySelector(selector);
      const retiredEntries = countSteps((old, next) => old === 2 && next === 3, () => {
        first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      // Five synchronous clicks in one task cross count === 4 before microtask render sets .disabled.
      const preRenderOverflow = countSteps((old, next) => old >= 4 && next === old + 1, () => {
        for (let i = 0; i < 5; i++) second.click();
      });
      await tick();
      const disabledProp = Boolean(second.disabled);
      const disabledAttr = selector === 'button' ? second.hasAttribute('disabled') : null;
      const postRenderOverflow = countSteps((old, next) => old >= 4 && next === old + 1, () => {
        second.click();
        second.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      host.remove();
      return {
        fresh: second !== first,
        retiredEntries,
        preRenderOverflow,
        disabledProp,
        disabledAttr,
        postRenderOverflow,
      };
    }
    window.guardProbes = async () => ({
      buttonNative: await probe('btn-native', buttonNative, 'button'),
      divNative: await probe('div-native', divNative, 'div'),
      divLegacy: await probe('div-legacy', divLegacy, 'div'),
      dropInactive: await probe('drop-inactive', dropInactive, 'button'),
      dropDisabled: await probe('drop-disabled', dropDisabled, 'button'),
      dropDivDisabled: await probe('drop-div-disabled', dropDivDisabled, 'div'),
    });
  `;
  const result = await evaluate(t, await bundle(client, generated), () => window.guardProbes());
  assert.deepEqual(result.buttonNative, {
    fresh: true,
    retiredEntries: 0,
    preRenderOverflow: 0,
    disabledProp: true,
    disabledAttr: true,
    postRenderOverflow: 0,
  });
  assert.deepEqual(result.divNative, {
    fresh: true,
    retiredEntries: 0,
    preRenderOverflow: 0,
    disabledProp: true,
    disabledAttr: null,
    postRenderOverflow: 0,
  });
  assert.deepEqual(result.divNative, result.divLegacy);
  assert.ok(result.dropInactive.retiredEntries > 0, 'missing inactive guard must be detected');
  assert.ok(
    result.dropDisabled.preRenderOverflow > 0,
    'missing disabled guard must fail sync overflow'
  );
  assert.ok(
    result.dropDisabled.postRenderOverflow > 0,
    'missing disabled guard must fail synthetic click'
  );
  assert.ok(
    result.dropDivDisabled.preRenderOverflow > 0 && result.dropDivDisabled.postRenderOverflow > 0,
    'missing disabled guard on non-button element must fail both click paths'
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
