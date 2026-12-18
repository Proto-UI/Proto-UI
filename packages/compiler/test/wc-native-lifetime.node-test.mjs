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
  const { connections: buttonConnections, ...buttonIrWithoutConnections } = buttonIr;
  const divIr = {
    ...buttonIrWithoutConnections,
    view: { ...buttonIr.view, tag: 'div', activate: buttonConnections[0].fn },
  };
  assert.equal(supportsWebComponentsLocal(analyzeComponent(divIr, 'web-components')), true);
  const buttonNative = emitWebComponents(buttonIr);
  const divNative = emitWebComponents(divIr);
  const divLegacy = emitWebComponentsModule(analyzeComponent(divIr, 'web-components'));
  typecheckNativeModule([buttonNative, divNative], 'web-components');

  // Concrete generated-output negative controls: stripping either guard must fail the probe.
  const dropInactive = buttonNative.replace(
    /if \(button !== this\.#root \|\| !this\.isConnected\)\s*return;/,
    ''
  );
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

test('generated native Web Components button reconnection rejects stale closures, duplicate move listeners and superseded disconnects', async (t) => {
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const ir = (await loadProgram(entry)).component;
  assert.equal(supportsWebComponentsLocal(analyzeComponent(ir, 'web-components')), true);
  const base = both(ir);
  assert.notEqual(base.native, base.legacy);
  assert.doesNotMatch(base.native, /@proto\.ui\/compiler\/support/);

  const clickGuard =
    'button.addEventListener("click", () => {\n            if (button !== this.#root || !this.isConnected)\n                return;';
  assert.ok(
    base.native.includes(clickGuard),
    'generated native output guards click on current root'
  );
  const staleClosure = base.native.replace(clickGuard, 'button.addEventListener("click", () => {');

  const connectHeader =
    '    #root?: HTMLButtonElement;\n    #epoch: number = 0;\n    connectedCallback() {\n        if (this.#root || !this.isConnected)\n            return;';
  const clickListener =
    '        button.addEventListener("click", () => {\n            if (button !== this.#root || !this.isConnected)\n                return;\n            if (disabled_2(count))\n                return;\n            advance();\n        });';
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
      '    #root?: HTMLButtonElement;\n    #epoch: number = 0;\n    #bindClick?: () => void;\n    connectedCallback() {\n        if (!this.isConnected)\n            return;\n        if (this.#root) {\n            this.#bindClick?.();\n            return;\n        }'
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
    '        const $epoch = ++this.#epoch;\n        queueMicrotask(() => {\n            if ($epoch !== this.#epoch || (this.isConnected || !this.#root))';
  assert.ok(base.native.includes(epochGuard), 'generated native output tracks disconnect epoch');
  const droppedEpoch = base.native.replace(
    epochGuard,
    '        queueMicrotask(() => {\n            if (this.isConnected || !this.#root)'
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
        // A text input restricted to options takes its first and last option.
        const values = input.options
          ? [input.options[0], input.options.at(-1)]
          : samples(ir.types, input.type);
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
      // Consumed Context is answered by the surrounding providers, a value per variant.
      contexts: ir.consumes.map(({ key }) => {
        const declared = ir.keys.find((item) => item.binding.id === key);
        return [declared.debugName, samples(ir.types, declared.binding.type)];
      }),
      // Provided Context is requested by a child through the module's exported key.
      provided: ir.provides.flatMap(({ key }) => {
        const declared = ir.keys.find((item) => item.binding.id === key);
        return declared.exportName ? [[declared.exportName, declared.debugName]] : [];
      }),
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
  // A geometry choice that keeps its previous shapes, and a controlled input write
  // that does not reach local state. A fault applies where its
  // pattern occurs in the native module.
  const faults = {
    unscheduled: [(surface) => surface.inputs.length, /this\.#invalidate\?\.\(\);/g],
    unreleased: [(surface) => surface.members.length, /\$owner\w*\.release\(\);/g],
    accumulated: [() => true, /\$r\w*\.deleteContents\(\);/g],
    unpublished: [() => true, /this\.#view\?\.publish\d+\(\);/g],
    // A reader that keeps its old subscriptions, and a provider that never notifies.
    unsubscribed: [() => true, /this\.#off\d+\?\.\(\);/g],
    silent: [() => true, /(this|\$host\w*)\.#provider\d+\.publish\(\);/g],
  };
  const controls = Object.entries(faults).flatMap(([fault, [applies, pattern]]) =>
    names.flatMap((_, index) => {
      if (
        surfaces[index].trusted ||
        !applies(surfaces[index]) ||
        !generated[`native${index}`].match(pattern)
      )
        return [];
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
    // SVG nodes have no click(); they receive the same event a pointer would send.
    const press = node => node.click ? node.click() : node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const drive = node => {
      for (const type of ['pointerenter', 'pointerdown', 'pointermove', 'pointerup', 'pointerdown', 'pointercancel', 'pointerleave']) node.dispatchEvent(pointer(type));
      for (const type of ['keydown', 'keyup']) node.dispatchEvent(key(type, 'Enter'));
      document.body.dispatchEvent(key('keydown', 'a'));
    };
    // A context-request provider for every consumed key, answering by debug name.
    const provider = (contexts, variant) => {
      const node = document.body.appendChild(document.createElement('main')), subscribers = new Set();
      node.addEventListener('context-request', event => {
        const entry = contexts.find(([name]) => name === event.context.debugName);
        if (!entry) return;
        event.stopPropagation();
        const notify = () => event.callback(() => entry[1][node.variant], release);
        const release = () => void subscribers.delete(notify);
        subscribers.add(notify);
        notify();
      });
      node.variant = variant;
      node.publish = next => { node.variant = next; for (const notify of [...subscribers]) notify(); };
      node.subscribers = subscribers;
      return node;
    };
    let trace;
    // An error a callback reports is part of the trace, not a page failure.
    window.addEventListener('error', event => { trace?.push('error:' + event.error?.name); event.preventDefault(); });
    async function exercise(tag, module, { inputs, members, events, clock, appearance, connections, contexts, provided }) {
      const Element = elementOf(module);
      // Properties set before the upgrade are replayed through the element's accessors.
      const element = document.createElement(tag);
      trace = [];
      const log = trace;
      // A child that requests each provided key, before connection and on every delivery.
      const child = provided.length ? element.appendChild(document.createElement('span')) : undefined;
      const request = () => {
        for (const [name, debugName] of provided) {
          const event = new Event('context-request', { bubbles: true, composed: true });
          Object.assign(event, { context: module[name], contextTarget: child, subscribe: true, callback: read => {
            try { log.push(debugName + '=' + show(read())); } catch (error) { log.push(debugName + '!' + error.name); }
          } });
          child.dispatchEvent(event);
        }
      };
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
      const host = provider(contexts, 0), aside = provider(contexts, 1);
      const record = () => trace.push(host.subscribers.size + ':' + aside.subscribers.size + '|' + element.innerHTML + '|' + [...element.querySelectorAll('*')].map(node => String(node.disabled) + node.tabIndex).join() + '|' + inputs.map(([name]) => { try { return show(element[name]); } catch (error) { return '!' + error.name; } }).join());
      customElements.upgrade(element); probe(); request();
      host.append(element); record(); await tick(); record();
      for (let round = 0; round < 7; round++) {
        for (const node of element.querySelectorAll('*')) press(node);
        if (connections) [element, ...element.querySelectorAll('*')].forEach(drive);
        // Round 5 writes the same values again after clicks: a controlled input republishes.
        if (round >= 2 && round !== 3) assign(round === 2 ? 1 : round === 6 ? 2 : 0);
        if (round === 1 || round === 3 || round === 6) probe();
        // Context: a provider publishes, a same-task move between providers, a move to none.
        if (round === 1) host.publish(1);
        if (round === 3) { aside.append(element); host.append(element); aside.append(element); }
        if (round === 4) { aside.publish(0); document.body.append(element); }
        if (round === 5) host.append(element);
        record(); await tick(); record();
      }
      const retired = [...element.querySelectorAll('*')];
      host.append(element); record(); await tick(); record();
      element.remove(); record(); await tick(); record(); probe();
      assign(1);
      for (const node of retired) press(node);
      await tick(); trace.push(retired.map(node => node.outerHTML).join());
      host.append(element); record(); await tick(); record(); probe();
      for (const node of element.querySelectorAll('*')) press(node);
      await tick(); record();
      host.publish(0); aside.publish(1); await tick(); record();
      host.remove(); aside.remove();
      trace = undefined;
      return log;
    }
    window.corpus = async () => {
      const out = [];
      ${names.map((_, index) => `out.push([await exercise('corpus-native-${index}', native${index}, surfaces[${index}]), await exercise('corpus-legacy-${index}', legacy${index}, surfaces[${index}])]);`).join('\n')}
      const controls = [];
      ${controls.map(({ index, name }) => `controls.push(await exercise('corpus-${name}', ${name}, surfaces[${index}]));`).join('\n')}
      return { out, controls };
    };
  `;
  const { out: traces, controls: broken } = await evaluate(t, await bundle(client, generated), () =>
    window.corpus()
  );
  let interactive = 0;
  const reported = new Set(),
    delivered = new Set();
  traces.forEach(([native, legacy], index) => {
    assert.ok(native[1].length > 1, `${names[index]} rendered nothing`);
    assert.deepEqual(native, legacy, names[index]);
    if (new Set(native).size > 4) interactive++;
    for (const entry of native)
      if (entry.startsWith('error:')) reported.add(entry.slice('error:'.length));
      else if (/^\w+[=!]/.test(entry) && surfaces[index].provided.length) delivered.add(index);
  });
  // Readers outside any provider report it; provider children receive values.
  assert.ok(reported.has('MissingProviderError'), [...reported].join());
  assert.ok(delivered.size > 0, 'a provided Context reached its child');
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
    `${names.length} admitted programs compared, ${interactive} with changing views, ${delivered.size} providing; reported ${[...reported].join()}; faults detected ${JSON.stringify(detected)} of ${controls.length} controls`
  );
});
