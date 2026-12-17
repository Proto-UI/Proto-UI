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

const both = (ir, options) => ({
  native: emitWebComponents(ir, options),
  legacy: emitWebComponentsModule(analyzeComponent(ir, 'web-components'), options),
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
/** Two distinct values of a public input, derived from its declared type only. */
function samples(types, type) {
  if (type === 'bool') return [true, false];
  if (type === 'number') return [2.5, -0];
  if (type === 'text') return ['alpha', 'beta'];
  if (type === 'tokens') return [['a'], ['b', 'c']];
  const data = types[Number(type.slice('data:'.length))];
  if (data.kind === 'text-literal') return [data.value, data.value];
  if (data.kind === 'text-list') return [['x'], ['x', 'y']];
  if (data.kind === 'presence') return samples(types, data.value);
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
    surfaces = [];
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
    let sources;
    try {
      sources = both(ir);
    } catch (error) {
      // A rejected public name is rejected identically by the old emitter.
      assert.throws(() => emitWebComponentsModule(unit), { message: error.message });
      continue;
    }
    // Each public surface is driven from its declared types: inputs, handle members, events.
    // An input with a default or an optional type is also left absent.
    const params = (fn) => ir.behaviors.find((item) => item.binding.id === fn).params;
    const absent = (input) =>
      'default' in input ||
      (input.type.startsWith('data:') &&
        ir.types[Number(input.type.slice('data:'.length))].kind === 'presence');
    const clock = JSON.stringify(ir).includes('"cap":"clock"');
    const surface = {
      inputs: ir.props.map((input) => {
        const values = samples(ir.types, input.type);
        return [input.name, [...values, absent(input) ? undefined : values[0]]];
      }),
      members: [
        ...ir.projections.map(({ name }) => [name]),
        ...ir.actions.map(({ name, fn }) => [
          name,
          params(fn).map((param) => samples(ir.types, param.type)[0]),
        ]),
      ],
      events: ir.signals.map(({ name }) => name),
      // A clock reading differs between two runs; only its type is compared.
      clock,
      // A projection is styled through the element's appearance callback.
      appearance: ir.projections.length > 0 && !clock,
      connections: (ir.connections ?? []).length > 0,
    };
    // Trusted host types skip the checked reads, so inputs are compared in both modes.
    const modes = [[sources, false]];
    if (ir.props.length) modes.push([both(ir, { trustedHostTypes: true }), true]);
    for (const [{ native, legacy }, trusted] of modes) {
      const index = names.push(trusted ? `${file} (trusted)` : file) - 1;
      generated[`native${index}`] = native;
      generated[`legacy${index}`] = legacy;
      surfaces.push({ ...surface, trusted });
    }
  }
  assert.ok(names.length > 1, 'the corpus holds several admitted programs');
  typecheckNativeModule(
    names.map((_, index) => generated[`native${index}`]),
    'web-components'
  );
  // Negative controls: the same elements with one fault each. Input setters that do
  // not schedule a render, and a retirement that leaves the public owner live.
  const faults = {
    unscheduled: [(surface) => surface.inputs.length, /this\.#invalidate\?\.\(\);/g],
    unreleased: [(surface) => surface.members.length, /\$owner\w*\.release\(\);/g],
  };
  const controls = Object.entries(faults).flatMap(([fault, [applies, pattern]]) =>
    names.flatMap((_, index) => {
      if (surfaces[index].trusted || !applies(surfaces[index])) return [];
      const name = `${fault}${index}`;
      generated[name] = generated[`native${index}`].replace(pattern, '');
      assert.notEqual(generated[name], generated[`native${index}`], name);
      return [{ fault, index, name }];
    })
  );
  const client = `
    ${names.map((_, index) => `import * as native${index} from 'generated:native${index}'; import * as legacy${index} from 'generated:legacy${index}';`).join('\n')}
    ${controls.map(({ name }) => `import * as ${name} from 'generated:${name}';`).join('\n')}
    const surfaces = ${literal(surfaces)};
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const elementOf = module => Object.values(module).find(value => typeof value === 'function' && value.prototype instanceof HTMLElement);
    const show = value => Object.is(value, -0) ? '-0' : JSON.stringify(value);
    const styles = [projection => ({ outlineWidth: JSON.stringify(projection).length % 7 + 'px' }), () => ({ outlineStyle: 'dotted' }), undefined];
    // Each connected event is driven on every node: pointer, keyboard and a global key.
    const pointer = type => new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, button: 0 });
    const key = (type, key) => new KeyboardEvent(type, { bubbles: true, key });
    const drive = node => {
      for (const type of ['pointerenter', 'pointerdown', 'pointermove', 'pointerup', 'pointerdown', 'pointercancel', 'pointerleave']) node.dispatchEvent(pointer(type));
      for (const type of ['keydown', 'keyup']) node.dispatchEvent(key(type, 'Enter'));
      document.body.dispatchEvent(key('keydown', 'a'));
    };
    async function exercise(tag, Element, { inputs, members, events, clock, appearance, connections }) {
      // Properties set before the upgrade are replayed through the element's accessors.
      const element = document.createElement(tag), trace = [];
      const assign = variant => {
        for (const [name, values] of inputs) element[name] = values[variant];
        if (appearance) element.appearance = styles[variant];
      };
      assign(0);
      customElements.define(tag, Element);
      for (const type of events) element.addEventListener(type, event => trace.push(type + ':' + show(event.detail)));
      // The handle answers before the first connection and is released by retirement.
      const probe = () => trace.push(members.map(([name, args]) => {
        try {
          const value = args ? element[name](...args) : element[name];
          return clock ? JSON.stringify(value, (_, item) => typeof item === 'number' ? 'number' : item) : show(value);
        } catch (error) { return '!' + error.name; }
      }).join());
      const host = document.body.appendChild(document.createElement('main'));
      const record = () => trace.push(element.innerHTML + '|' + [...element.querySelectorAll('*')].map(node => String(node.disabled) + node.tabIndex).join() + '|' + inputs.map(([name]) => { try { return show(element[name]); } catch (error) { return '!' + error.name; } }).join());
      customElements.upgrade(element); probe();
      host.append(element); record(); await tick(); record();
      for (let round = 0; round < 7; round++) {
        for (const node of element.querySelectorAll('*')) node.click();
        if (connections) [element, ...element.querySelectorAll('*')].forEach(drive);
        if (round === 2 || round === 4 || round === 6) assign(round === 2 ? 1 : round === 4 ? 0 : 2);
        if (round === 1 || round === 3 || round === 6) probe();
        record(); await tick(); record();
      }
      const retired = [...element.querySelectorAll('*')];
      host.append(element); record(); await tick(); record();
      element.remove(); record(); await tick(); record(); probe();
      assign(1);
      for (const node of retired) node.click();
      await tick(); trace.push(retired.map(node => node.outerHTML).join());
      host.append(element); record(); await tick(); record(); probe();
      for (const node of element.querySelectorAll('*')) node.click();
      await tick(); record();
      host.remove();
      return trace;
    }
    window.corpus = async () => {
      const out = [];
      ${names.map((_, index) => `out.push([await exercise('corpus-native-${index}', elementOf(native${index}), surfaces[${index}]), await exercise('corpus-legacy-${index}', elementOf(legacy${index}), surfaces[${index}])]);`).join('\n')}
      const controls = [];
      ${controls.map(({ index, name }) => `controls.push(await exercise('corpus-${name}', elementOf(${name}), surfaces[${index}]));`).join('\n')}
      return { out, controls };
    };
  `;
  const { out: traces, controls: broken } = await evaluate(t, await bundle(client, generated), () =>
    window.corpus()
  );
  let interactive = 0;
  traces.forEach(([native, legacy], index) => {
    assert.ok(native[1].length > 1, `${names[index]} rendered nothing`);
    assert.deepEqual(native, legacy, names[index]);
    if (new Set(native).size > 4) interactive++;
  });
  assert.ok(interactive > 0, 'at least one compared program changes under input');
  // Each fault is separated from the old module's trace by some program it applies to.
  const detected = Object.fromEntries(
    Object.keys(faults).map((fault) => [
      fault,
      controls.filter(
        (control, at) =>
          control.fault === fault &&
          JSON.stringify(broken[at]) !== JSON.stringify(traces[control.index][1])
      ).length,
    ])
  );
  for (const fault of Object.keys(faults)) assert.ok(detected[fault] > 0, `${fault} is detected`);
  t.diagnostic(
    `${names.length} admitted programs compared, ${interactive} with changing views; faults detected ${JSON.stringify(detected)} of ${controls.length} controls`
  );
});
