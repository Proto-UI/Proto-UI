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

/** Two distinct values of a public input, derived from its declared type only. */
function samples(types, type) {
  if (type === 'bool') return [true, false];
  if (type === 'number') return [2.5, -0];
  if (type === 'text') return ['alpha', 'beta'];
  if (type === 'tokens') return [['a'], ['b', 'c']];
  const data = types[Number(type.slice('data:'.length))];
  if (data.kind === 'text-literal') return [data.value, data.value];
  if (data.kind === 'text-list') return [['x'], ['x', 'y']];
  if (data.kind === 'presence') return [samples(types, data.value)[0], undefined];
  const record = (fields, variant) =>
    Object.fromEntries(fields.map((field) => [field.name, samples(types, field.type)[variant]]));
  if (data.kind === 'record') return [record(data.fields, 0), record(data.fields, 1)];
  const arm = (item, variant) => ({
    [data.discriminant]: item.tag,
    ...samples(types, item.payload)[variant],
  });
  return [arm(data.cases[0], 0), arm(data.cases.at(-1), 1)];
}

/** JavaScript source for a sample. JSON would turn -0 into 0 and an omitted value into null. */
const literal = (value) =>
  value === undefined
    ? 'undefined'
    : Object.is(value, -0)
      ? '-0'
      : Array.isArray(value)
        ? `[${value.map(literal).join()}]`
        : value && typeof value === 'object'
          ? `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${literal(item)}`)}}`
          : JSON.stringify(value);

test('every admitted corpus program behaves as its old Web Components module does', async (t) => {
  const generated = {},
    names = [],
    inputs = [];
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
    inputs.push(ir.props.map((input) => [input.name, samples(ir.types, input.type)]));
  }
  assert.ok(names.length > 1, 'the corpus holds several admitted programs');
  typecheckNativeModule(
    names.map((_, index) => generated[`native${index}`]),
    'web-components'
  );
  // Negative control: the same elements with input setters that do not schedule a render.
  const controls = names.flatMap((_, index) => (inputs[index].length ? [index] : []));
  for (const index of controls)
    generated[`unscheduled${index}`] = generated[`native${index}`].replaceAll(
      'this.#invalidate?.();',
      ''
    );
  const client = `
    ${names.map((_, index) => `import * as native${index} from 'generated:native${index}'; import * as legacy${index} from 'generated:legacy${index}';`).join('\n')}
    ${controls.map((index) => `import * as unscheduled${index} from 'generated:unscheduled${index}';`).join('\n')}
    const inputs = ${literal(inputs)};
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const elementOf = module => Object.values(module).find(value => typeof value === 'function' && value.prototype instanceof HTMLElement);
    async function exercise(tag, Element, inputs) {
      // Properties set before the upgrade are replayed through the element's accessors.
      const element = document.createElement(tag), trace = [];
      const assign = variant => { for (const [name, values] of inputs) element[name] = values[variant]; };
      assign(0);
      customElements.define(tag, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const record = () => trace.push(element.innerHTML + '|' + [...element.querySelectorAll('*')].map(node => String(node.disabled) + node.tabIndex).join() + '|' + inputs.map(([name]) => Object.is(element[name], -0) ? '-0' : JSON.stringify(element[name])).join());
      host.append(element); record(); await tick(); record();
      for (let round = 0; round < 6; round++) {
        for (const node of element.querySelectorAll('*')) node.click();
        if (round === 2 || round === 4) assign(round === 2 ? 1 : 0);
        record(); await tick(); record();
      }
      const retired = [...element.querySelectorAll('*')];
      host.append(element); record(); await tick(); record();
      element.remove(); record(); await tick(); record();
      assign(1);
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
      ${names.map((_, index) => `out.push([await exercise('corpus-native-${index}', elementOf(native${index}), inputs[${index}]), await exercise('corpus-legacy-${index}', elementOf(legacy${index}), inputs[${index}])]);`).join('\n')}
      const controls = [];
      ${controls.map((index) => `controls.push(await exercise('corpus-unscheduled-${index}', elementOf(unscheduled${index}), inputs[${index}]));`).join('\n')}
      return { out, controls };
    };
  `;
  const { out: traces, controls: unscheduled } = await evaluate(
    t,
    await bundle(client, generated),
    () => window.corpus()
  );
  let interactive = 0;
  traces.forEach(([native, legacy], index) => {
    assert.ok(native[1].length > 1, `${names[index]} rendered nothing`);
    assert.deepEqual(native, legacy, names[index]);
    if (new Set(native).size > 4) interactive++;
  });
  assert.ok(interactive > 0, 'at least one compared program changes under input');
  // An input-driven view separates an element that misses a scheduled render.
  const detected = controls.filter(
    (index, at) => JSON.stringify(unscheduled[at]) !== JSON.stringify(traces[index][1])
  );
  assert.ok(detected.length > 0, 'an unscheduled input write is detected');
  t.diagnostic(
    `${names.length} admitted programs compared, ${interactive} with changing views, ${detected.length} of ${controls.length} unscheduled input writes detected`
  );
});
