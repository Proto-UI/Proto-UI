// C01 re-verification matrix (#2519 C01, source #2518).
//
// Every row is an authored source. Its expectation comes from something other than the
// compiler: ordinary JavaScript executing the same function body, the reference authoring
// surface (fixtures/reference-authoring.mjs), or a literal stated from JavaScript semantics.
// Every cell is one official target: the generated module is executed in its real host
// (React, Vue 3, Vue 2, Web Components under happy-dom) and compared, or the compiler's
// explicit diagnostic is recorded. GPUI cells record the emitter outcome only; native
// execution of a subset lives in c01-reverify-gpui.node-test.mjs, and of the repo's own
// fixtures in gpui-target/gpui-segments/gpui-continuations.
//
// A cell that differs or throws fails the file. Set C01_REVERIFY_OUT to write the matrix as JSON.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import {
  noDefaultSwitch,
  staticSwitch,
  switchSource,
  taggedSwitch,
} from './fixtures/switch-programs.mjs';
import { EDGE_ROWS, referenceText } from './fixtures/c01-edge-rows.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const EMIT = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
  gpui: emitGpui,
};
const WEB = ['react', 'vue3', 'vue2', 'web-components'];
const TARGETS = Object.keys(EMIT);
const root = new URL('./fixtures/c01-reverify/', import.meta.url);
const entry = fileURLToPath(new URL('main.ts', root));
const flush = () => new Promise((resolve) => setImmediate(resolve));
const matrix = [];

function produce(source, files = {}) {
  const program = createProtoProgram({
    rootNames: [entry],
    sourceOverrides: Object.fromEntries([
      [entry, source],
      ...Object.entries(files).map(([name, text]) => [fileURLToPath(new URL(name, root)), text]),
    ]),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName: entry, publicName: 'Probe' });
}

/** A declared diagnostic is a refusal. Any other exception is a defect. */
function emit(target, component, bindings) {
  try {
    return { text: EMIT[target](component, bindings ? { bindings } : undefined) };
  } catch (error) {
    if (error instanceof ComponentIRDiagnostic)
      return { rejected: `[${error.code}/${error.category}] ${error.message}` };
    return { throws: `${error.constructor.name}: ${error.message}` };
  }
}

const load = (text, dependencies, performance) =>
  loadGenerated(text, dependencies, { performance });

let tagSeed = 0;
async function mount(target, text, { props = {}, clock = performance, modules = {} } = {}) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const { Probe } = load(text, { ...(Vue ? { vue: Vue } : {}), ...modules }, clock);
  const host = window.document.body.appendChild(window.document.createElement('main'));
  if (target === 'react') {
    const React = require('react');
    const mounted = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    await React.act(async () => mounted.render(React.createElement(Probe, { ref, ...props })));
    return {
      handle: () => ref.current,
      rendered: () => host.firstElementChild,
      update: (fn) =>
        React.act(async () => {
          await fn();
          await flush();
        }),
      dispose: async () => {
        await React.act(() => mounted.unmount());
        host.remove();
      },
    };
  }
  const update = async (fn) => {
    await fn();
    await Vue?.nextTick();
    await flush();
  };
  if (target === 'vue3') {
    const ref = Vue.ref();
    const app = Vue.createApp({ render: () => Vue.h(Probe, { ref, ...props }) });
    app.mount(host);
    return {
      handle: () => ref.value,
      rendered: () => host.firstElementChild,
      update,
      dispose: () => {
        app.unmount();
        host.remove();
      },
    };
  }
  if (target === 'vue2') {
    const vm = new Vue({ render: (h) => h(Probe, { ref: 'probe', props }) }).$mount(
      host.appendChild(window.document.createElement('div'))
    );
    return {
      handle: () => vm.$refs.probe.handle,
      rendered: () => vm.$el,
      update,
      dispose: () => {
        vm.$destroy();
        host.remove();
      },
    };
  }
  const tag = `c01-probe-${tagSeed++}`;
  window.customElements.define(tag, Probe);
  const element = window.document.createElement(tag);
  Object.assign(element, props);
  host.append(element);
  await flush();
  return {
    handle: () => element,
    rendered: () => {
      // Resolve the emitted contract marker, never the first template child.
      const carrier = element.hasAttribute('data-pui-root-layout')
        ? element
        : Array.from((element.shadowRoot ?? element).children).find(
            (child) =>
              child.getAttribute('part') === 'surface' && child.hasAttribute('data-pui-root-layout')
          );
      assert.ok(carrier, 'an explicit carrier is present');
      return carrier;
    },
    canonicalRootTag: () => (element.hasAttribute('data-pui-root-layout') ? 'div' : undefined),
    update,
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

const show = (value) =>
  JSON.stringify(value, (_key, v) =>
    typeof v === 'number' && !Number.isFinite(v) ? `<${v}>` : v === undefined ? '<undefined>' : v
  );
function same(actual, expected) {
  try {
    assert.deepStrictEqual(JSON.parse(show(actual)), JSON.parse(show(expected)));
    return true;
  } catch {
    return false;
  }
}

/** One cell: execute the generated module and compare it with the independent expectation. */
async function cell(target, component, expected, observe, { bindings, mutate } = {}) {
  const emitted = emit(target, component, bindings?.[target === 'gpui' ? 'gpui' : 'web']);
  if (emitted.rejected) return `rejected: ${emitted.rejected}`;
  if (emitted.throws) return `throws: ${emitted.throws}`;
  if (target === 'gpui') return `emitted, not executed here (${emitted.text.length} chars)`;
  let text = emitted.text;
  if (mutate) {
    text = mutate(text, target);
    assert.notEqual(text, emitted.text, `${target}: the mutation changed nothing`);
  }
  try {
    const actual = await observe(target, text);
    return same(actual, expected)
      ? 'same'
      : `differs: compiled ${show(actual)}, expected ${show(expected)}`;
  } catch (error) {
    return `throws: ${error?.constructor?.name}: ${error?.message}`;
  }
}

async function row(t, group, name, origin, oracle, result, expected, observe, options) {
  const cells = {};
  if (result.status !== 'produced') {
    const refusal = `rejected by producer: ${result.diagnostics
      .map((d) => `[${d.code}/${d.category}/${d.capabilityKey}] ${d.message}`)
      .join(' | ')}`;
    for (const target of TARGETS) cells[target] = refusal;
  } else
    for (const target of TARGETS)
      cells[target] = await cell(target, result.component, expected, observe, options);
  matrix.push({ group, name, origin, oracle, cells });
  for (const [target, outcome] of Object.entries(cells))
    t.diagnostic(`${group} | ${name} | ${target} | ${outcome}`);
  return cells;
}
const wrong = (cells) =>
  Object.entries(cells).filter(([, outcome]) => /^(differs|throws)/.test(outcome));

// ---------------------------------------------------------------------------------------
// A. First-render rows of differential.node-test.mjs, including every row that was once
//    marked `debt` (rest parameter, two closures, ReadContext type name, default parameter,
//    `this` parameter, hook through a helper parameter, tag through a const).
// ---------------------------------------------------------------------------------------
const referenceUrl = new URL('./fixtures/reference-authoring.mjs', import.meta.url).href;
const { renderReference } = await import(referenceUrl);
const head = `import { definePrototype, defineAsHook, type Definition, type Renderer } from '@proto.ui/core/authoring';\n`;
const proto = (setup, prelude = '') =>
  `${head}${prelude}\nexport default definePrototype({ rootSurface: {resolution:{kind:'materialized'},layout:{kind:'neutral'}}, name: 'p', setup${setup} });\n`;
const titleHook = `const useTitle = defineAsHook({ name: 'title', setup: (d: Definition) => d.derive<string>('title', () => 'ok') });`;
const FIRST_RENDER = [
  {
    name: 'state, props and derive feed the first render',
    source: proto(`(def) {
      const props = def.props.define({ label: { type: 'string', default: 'hi' }, size: { type: 'number', default: 1 } });
      const n = def.state.define<number>('n', { initialize: (r) => r.get(props.size) + 1 });
      const d = def.derive('d', (r) => r.get(props.label) + ':' + (r.get(n) > 2 ? 'big' : 'small'));
      return (view) => view.el('div', { tabIndex: 0 }, [view.get(d), view.el('span', {}, [view.get(props.label)])]);
    }`),
    props: [{}, { label: 'yo', size: 5 }],
  },
  {
    name: 'a pure helper and a hook read through their declarations',
    source: proto(
      `(def) {
      const t = useTitle();
      return (view) => view.el('section', {}, [shout(view.get(t), 2), icon(view)]);
    }`,
      `function shout(s: string, times: number): string { return times > 1 ? s + '!' + s : s; }
const icon = (v: Renderer) => v.svg.root({ viewBox: '0 0 4 4', width: 4 }, [v.svg.path({ d: 'M0 0h4', strokeWidth: 2 })]);
${titleHook}`
    ),
  },
  {
    name: 'render helpers bind rest parameters',
    debt: 'historical debt: the render inliner bound a rest parameter to its first argument',
    source: proto(
      `(def) {
      return (view) => view.el('div', {}, [row(view, 'a', 'b'), row(view, 'c')]);
    }`,
      `const row = (v: Renderer, ...kids: string[]) => v.el('i', {}, [kids.length === 2 ? 'two' : 'one']);`
    ),
  },
  {
    name: 'two closures of one helper keep their own captures',
    debt: 'historical debt: R1-cache-keyed-by-declaration',
    source: proto(
      `(def) {
      const a = A(), b = B();
      return (view) => view.el('div', {}, [view.get(a), view.get(b)]);
    }`,
      `function tagged(tag: string) { const fmt = (x: string) => tag + x; return defineAsHook({ name: tag, setup(d: Definition) { return d.derive<string>(tag, () => fmt('!')); } }); }
const A = tagged('a'), B = tagged('b');`
    ),
  },
  {
    name: 'a user type named ReadContext is a value, not the read context',
    debt: 'historical debt: R1-type-name-picks-role',
    source: proto(
      `(def) {
      const n = def.state.define<number>('n', { initialize: () => 1 });
      const d = def.derive('d', (r) => (f(mine) + r.get(n) > 5 ? 'six' : 'one'));
      return (view) => view.el('i', {}, [view.get(d)]);
    }`,
      `interface ReadContext { get(): number }
const mine: ReadContext = { get: () => 5 };
function f(c: ReadContext) { return c.get(); }`
    ),
  },
  {
    name: 'a default parameter fills a missing argument in a text helper',
    debt: 'historical debt: R3-produce-validates, a text helper bound arguments by position',
    source: proto(
      `(def) {
      const props = def.props.define({ n: { type: 'number', default: 1 } });
      const d = def.derive('d', (r) => (add(r.get(props.n)) === 11 ? 'y' : 'n'));
      return (view) => view.el('span', {}, [view.get(d)]);
    }`,
      `function add(a: number, b: number = 10): number { return a + b; }`
    ),
  },
  {
    name: 'an undefined argument selects the default while false and zero remain values',
    source: proto(
      `(def) {
      const d = def.derive('d', () => label(undefined, false, 0));
      return (view) => view.el('span', {}, [view.get(d)]);
    }`,
      `function label(text: string = 'ok', off: boolean = true, count: number = 1): string {
        return off || count !== 0 ? 'wrong' : text;
      }`
    ),
  },
  {
    name: 'a setup with a this parameter reads its definition',
    debt: 'historical debt: R1-raw-parameter-position, `this` was read as the definition',
    source: proto(`(this: void, def) {
      const n = def.state.define<number>('n', { initialize: () => 2 });
      return (view) => view.el('i', {}, [view.get(n) > 1 ? 'big' : 'small']);
    }`),
  },
  {
    name: 'an erased this parameter does not displace the renderer binding',
    source: proto(`(def) {
      const n = def.state.define<number>('n', { initialize: () => 2 });
      return function(this: void, view: Renderer) {
        return view.el('span', {}, [view.get(n) > 1 ? 'two' : 'one']);
      };
    }`),
  },
  {
    name: 'a hook called through a helper parameter',
    debt: 'historical debt: R1, the hook callee check read the type, not the value',
    source: proto(
      `(def) {
      const t = run(useTitle);
      return (view) => view.el('i', {}, [view.get(t)]);
    }`,
      `function run<R>(f: () => R): R { return f(); }\n${titleHook}`
    ),
  },
  {
    name: 'registrations under if, &&, for and try, collected in an array',
    debt: 'historical silent drop: a registration under if, &&, for or try was dropped',
    source: proto(
      `(def) {
      let a = def.derive<string>('plain', () => 'plain');
      if (ON) a = def.derive<string>('a', () => 'if');
      let b = a;
      ON && (b = def.derive<string>('b', () => 'and'));
      const many: (typeof a)[] = [];
      for (const k of ['x', 'y']) many.push(def.derive<string>(k, () => k));
      let c = a;
      try { c = def.derive<string>('c', () => 'try'); } catch {}
      return (view) => view.el('div', {}, [view.get(a), view.get(b), view.get(many[1]), view.get(c)]);
    }`,
      `const ON: boolean = true;`
    ),
  },
  {
    name: 'registrations under if, &&, for and try, kept in reassigned locals',
    debt: 'historical silent drop: a registration under if, &&, for or try was dropped',
    source: proto(
      `(def) {
      let a = def.derive<string>('plain', () => 'plain');
      if (ON) a = def.derive<string>('a', () => 'if');
      let b = a;
      ON && (b = def.derive<string>('b', () => 'and'));
      let last = a;
      for (const k of ['x', 'y']) last = def.derive<string>(k, () => k);
      let c = a;
      try { c = def.derive<string>('c', () => 'try'); } catch {}
      return (view) => view.el('div', {}, [view.get(a), view.get(b), view.get(last), view.get(c)]);
    }`,
      `const ON: boolean = true;`
    ),
  },
  {
    name: 'registrations under if, a conditional, for and try, returned through const bindings',
    debt: 'historical silent drop: a registration under if, &&, for or try was dropped',
    source: proto(
      `(def) {
      const a = underIf(def);
      const b: Text = ON ? def.derive<string>('b', () => 'and') : a;
      const last = underFor(def, a);
      const c = underTry(def, a);
      return (view) => view.el('div', {}, [view.get(a), view.get(b), view.get(last), view.get(c)]);
    }`,
      `const ON: boolean = true;
import type { DerivedHandle } from '@proto.ui/core/authoring';
type Text = DerivedHandle<string>;
function underIf(d: Definition): Text { if (ON) return d.derive<string>('a', () => 'if'); return d.derive<string>('z', () => 'else'); }
function underFor(d: Definition, other: Text): Text { for (const k of ['x', 'y']) { if (k === 'y') return d.derive<string>(k, () => k); } return other; }
function underTry(d: Definition, other: Text): Text { try { return d.derive<string>('c', () => 'try'); } catch { return other; } }`
    ),
  },
  {
    name: 'an early return of a renderer is the renderer',
    debt: 'historical silent drop: an early return of a renderer was ignored',
    source: proto(
      `(def) {
      const n = def.derive<string>('n', () => 'early');
      if (ON) return (view) => view.el('i', {}, [view.get(n)]);
      return (view) => view.el('b', {}, ['late']);
    }`,
      `const ON: boolean = true;`
    ),
  },
  {
    name: 'a handle chosen by a conditional is the chosen handle',
    debt: 'historical silent drop: a handle chosen by FLAG ? a : b lost its registration',
    source: proto(
      `(def) {
      const a = def.derive<string>('a', () => 'A'), b = def.derive<string>('b', () => 'B');
      const pick = FLAG ? a : b;
      return (view) => view.el('span', {}, [view.get(pick)]);
    }`,
      `const FLAG: boolean = false;`
    ),
  },
  {
    name: 'a tag read through a const',
    debt: 'historical debt: R2, an unread tag fell back to div',
    source: proto(
      `(def) {
      return (view) => view.el(TAG, {}, ['x']);
    }`,
      `const TAG = 'section';`
    ),
  },
];

const treeOf = (tag, attrs, children) => {
  const kids = [];
  for (const child of children) {
    if (typeof child !== 'object') {
      const s = String(child);
      if (s && typeof kids.at(-1) === 'string') kids[kids.length - 1] += s;
      else if (s) kids.push(s);
    } else kids.push(child);
  }
  return {
    tag: tag.toLowerCase(),
    attrs: Object.fromEntries(
      Object.entries(attrs)
        .filter(([key, v]) => v !== undefined && v !== false && key !== 'class' && key !== 'style')
        .map(([key, v]) => [key.toLowerCase().replaceAll('-', ''), v === true ? '' : String(v)])
        .sort(([a], [b]) => (a < b ? -1 : 1))
    ),
    children: kids,
  };
};
const referenceTree = (n) =>
  typeof n === 'object' ? treeOf(n.tag, n.attrs, n.children.map(referenceTree)) : n;
function domTree(element, surface = true) {
  const children = [];
  for (const child of element.childNodes) {
    if (child.nodeType === 1) children.push(domTree(child, false));
    else if (child.nodeType === 3) children.push(child.textContent);
  }
  return treeOf(
    element.tagName,
    Object.fromEntries(
      [...element.attributes]
        .filter((a) => !(surface && a.name === 'part' && a.value === 'surface'))
        .map((a) => [a.name, a.value])
    ),
    children
  );
}
async function referenceRender(source, props) {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const url = `data:text/javascript;base64,${Buffer.from(
    js.replace(`'@proto.ui/core/authoring'`, JSON.stringify(referenceUrl))
  ).toString('base64')}`;
  const authored = (await import(url)).default;
  return props.map((values) => referenceTree(renderReference(authored, values)));
}
const firstRender = (props) => async (target, text) => {
  const trees = [];
  for (const values of props) {
    const mounted = await mount(target, text, { props: values });
    try {
      const tree = domTree(mounted.rendered());
      tree.tag = mounted.canonicalRootTag?.() ?? tree.tag;
      trees.push(tree);
    } finally {
      await mounted.dispose();
    }
  }
  return trees;
};

test('A. first-render rows match the reference authoring run on every target, or are declined', async (t) => {
  const failures = [];
  for (const c of FIRST_RENDER) {
    const props = c.props ?? [{}];
    const expected = await referenceRender(c.source, props);
    const cells = await row(
      t,
      'A first render',
      c.name,
      `differential.node-test.mjs${c.debt ? ` (${c.debt})` : ''}`,
      'reference-authoring.mjs executing the authored setup and renderer as plain JavaScript',
      produce(c.source),
      expected,
      firstRender(props)
    );
    failures.push(...wrong(cells).map(([target, outcome]) => `${c.name} / ${target}: ${outcome}`));
  }
  assert.deepEqual(failures, []);
});

// ---------------------------------------------------------------------------------------
// B. Action and task rows from #2518 (producer-evaluation-provenance, source-switch).
//    Ordinary JavaScript runs the same authored body against a trivial context object.
// ---------------------------------------------------------------------------------------
function author(body, prelude = '') {
  return `import { definePrototype, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    ${prelude}
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'evaluation-probe', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const exercise = def.action('exercise', ${body});
      def.expose.action('exercise', exercise);
      def.expose.state('count', count);
      return view => view.el('span', {}, []);
    } });`;
}
const stripImports = (text) => text.replace(/^\s*import [^;]+;/gm, '');
/** The authored body as ordinary JavaScript. `state` names the state handle it closes over. */
function ordinary(body, prelude, argumentLists, { state = 'count', initial = 0, extra = {} } = {}) {
  const js = ts.transpileModule(`${stripImports(prelude)}\nconst action = ${body};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const handle = Symbol(state);
  const names = [state, 'tw', 'text', ...Object.keys(extra)];
  const action = new Function(...names, `${js}\nreturn action;`)(
    handle,
    (...values) => values.flatMap((value) => value.split(/\s+/)),
    referenceText,
    ...Object.values(extra)
  );
  let value = initial,
    reads = 0;
  return argumentLists.map((args) => {
    reads = 0;
    const returned = action(
      {
        now: () => ++reads,
        get: (h) => (assert.equal(h, handle), value),
        set: (h, next) => {
          assert.equal(h, handle);
          value = next;
        },
      },
      ...args
    );
    return { outcome: { status: 'committed', value: returned }, reads, [state]: value };
  });
}
const exerciseAction =
  (argumentLists, { action = 'exercise', state = 'count' } = {}) =>
  async (target, text) => {
    let reads = 0;
    const mounted = await mount(target, text, { clock: { now: () => ++reads } });
    try {
      const out = [];
      for (const args of argumentLists) {
        reads = 0;
        let outcome;
        await mounted.update(() => {
          outcome = mounted.handle()[action](...args);
        });
        out.push({
          outcome: { status: outcome.status, value: outcome.value },
          reads,
          [state]: mounted.handle()[state],
        });
      }
      return out;
    } finally {
      await mounted.dispose();
    }
  };

const lookupHelpers = `
  function key(stamp: number): 'selected' { return 'selected'; }
  function identity(value: number): number { return value; }
  function choose(stamp: number) { return identity; }
  const values = { selected: 10 };
  const functions = { selected: identity };`;
const tokenHelper = `const KEY: string = 'n';
  function token(value: number): string { return 'text-red-500'; }
  function pair(first: number, second: number): string { return 'text-red-500'; }`;
const twImport = `import { tw } from '@proto.ui/core/authoring';\n`;
const SWAP_BODY = `(run) => {
    const first = run.now();
    const second = run.now();
    return { first, second, sum: first + second };
  }`;
const ACTIONS = [
  {
    name: 'record construction evaluates retained, overwritten and projected operands in source order',
    body: `(run) => {
    const first = { z: run.now(), a: run.now() };
    const projected: {} = { lost: run.now() };
    const last = { n: run.now(), [KEY]: run.now() };
    return { z: first.z, a: first.a, n: last.n, after: run.now() };
  }`,
    prelude: `const KEY: string = 'n';`,
  },
  {
    name: 'numeric prelude constants and a same-named action parameter keep distinct values',
    body: `(run, Infinity: number) => ({ local: Infinity, nan: NaN, global: positive() })`,
    prelude: `function positive(): number { return Infinity; }`,
    args: [[23]],
  },
  {
    name: 'bound lookups, short circuiting and conditional arguments preserve the JavaScript trace',
    body: `(run, enabled: boolean): number => {
    const selected = key(run.now());
    const take = enabled && run.now() > 0;
    const skip = take || run.now() > 0;
    return values[selected] + functions[selected](take ? run.now() : (skip ? 5 : run.now())) + run.now();
  }`,
    prelude: lookupHelpers,
    args: [[true], [false]],
  },
  { name: 'two clock reads keep their source order and bindings', body: SWAP_BODY },
  ...[
    ['direct argument', `const value = tw(token(run.now()));`],
    ['multiple helper arguments', `const value = tw(pair(run.now(), run.now()));`],
    ['empty record projection', `const value: {} = { lost: tw(token(run.now())) };`],
    [
      'overwritten property',
      `const value = { n: tw(token(run.now())), [KEY]: tw(token(run.now())) };`,
    ],
    ['inline property projection', `const value = ({ lost: tw(token(run.now())), kept: 3 }).kept;`],
  ].map(([name, initializer]) => ({
    name: `static tw tokens retain runtime evaluation through ${name}`,
    body: `(run): number => { ${initializer} return run.now(); }`,
    prelude: `${twImport}${tokenHelper}`,
  })),
  {
    name: 'literal and captured static tw arguments stay token values',
    body: `(run) => ({ literal: tw('p-2'), captured: tw(TOKEN) })`,
    prelude: `${twImport}const TOKEN = 'text-red-500';`,
  },
  {
    name: 'switch cases accept captured and already evaluated local constants without repeating initializers',
    body: `(run, input: { kind: 'a' } | { kind: 'b' }): number => {
    const local = tag(run.now());
    switch (input.kind) { case local: return run.now(); case CAPTURED: return run.now(); }
  }`,
    prelude: `const CAPTURED = 'b'; function tag(value: number): string { return 'a'; }`,
    args: [[{ kind: 'a' }], [{ kind: 'b' }]],
  },
  {
    name: 'an ordinary data type named ReadContext remains an ordinary function argument',
    body: `(run): number => ordinary({ offset: 99 })`,
    prelude: `interface ReadContext { offset: number }
    function ordinary(value: ReadContext): number { return value.offset; }`,
  },
];

test('B. action rows execute like ordinary JavaScript on every target, or are declined', async (t) => {
  const failures = [];
  const note = (name, cells) =>
    failures.push(...wrong(cells).map(([target, outcome]) => `${name} / ${target}: ${outcome}`));
  for (const c of ACTIONS) {
    const args = c.args ?? [[]];
    note(
      c.name,
      await row(
        t,
        'B action',
        c.name,
        c.origin ?? '#2518 producer-evaluation-provenance.node-test.mjs',
        'ordinary JavaScript executing the authored body',
        produce(author(c.body, c.prelude)),
        ordinary(c.body, c.prelude ?? '', args),
        exerciseAction(args)
      )
    );
  }

  // Multi-file sources: the expectation is stated from JavaScript module semantics.
  note(
    'factory closures',
    await row(
      t,
      'B action',
      're-exported factory closures preserve shorthand captures despite a shadowing parameter',
      '#2518 producer-evaluation-provenance.node-test.mjs',
      'literal from JavaScript closure semantics',
      produce(
        author(
          `(run, value: number) => {
        const one = first();
        const two = second();
        return { first: one.value, second: two.value, alias: alias().value, local: value };
      }`,
          `import { make, first as alias } from './barrel';
       import { first } from './factory';
       const second = make(22);`
        ),
        {
          'factory.ts': `export function make(value: number) { return () => ({ value }); }
        export const first = make(11);`,
          'barrel.ts': `export { make, first } from './factory';`,
        }
      ),
      [33, 44].map((local) => ({
        outcome: { status: 'committed', value: { first: 11, second: 22, alias: 11, local } },
        reads: 0,
        count: 0,
      })),
      exerciseAction([[33], [44]])
    )
  );
  note(
    'context aliases',
    await row(
      t,
      'B action',
      'genuine Context aliases and multiple forwarded Context parameters preserve function behavior',
      '#2518 producer-evaluation-provenance.node-test.mjs',
      'literal from JavaScript semantics: (3+3)+4 written, then 10+10 returned',
      produce(
        `import { definePrototype } from './api.ts';
    import { readBoth, write } from './helpers.ts';
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'aliased-context', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 3 });
      const exercise = def.action('exercise', (run, extra: number): number => {
        const alias = run;
        write(alias, count, readBoth(run, alias, count) + extra);
        return readBoth(alias, run, count);
      });
      def.expose.action('exercise', exercise);
      def.expose.state('count', count);
      return view => view.el('span', {}, []);
    } });`,
        {
          'api.ts': `export { definePrototype } from '@proto.ui/core/authoring';
      export type { ReadContext as Reader, ActionContext as Writer, StateHandle as Cell } from '@proto.ui/core/authoring';`,
          'helpers.ts': `import type { Reader, Writer, Cell } from './api.ts';
      export function readBoth(first: Reader, second: Reader, handle: Cell<number>): number {
        return first.get(handle) + second.get(handle);
      }
      export function write(run: Writer, handle: Cell<number>, value: number): void { run.set(handle, value); }`,
        }
      ),
      [{ outcome: { status: 'committed', value: 20 }, reads: 0, count: 10 }],
      exerciseAction([[4]])
    )
  );

  // Switch selection, default, break and fallthrough (#2517 fix retained by #2518).
  for (const [name, body, selected, args] of [
    ['tagged with default', taggedSwitch, '', ['a', 'b', 'c', 'r', 'z'].map((kind) => [{ kind }])],
    ['tagged without default', noDefaultSwitch, '', [[{ kind: 'a' }], [{ kind: 'z' }]]],
    ...['a', 'b', 'c', 'z'].map((s) => [`static ${s}`, staticSwitch, s, [[]]]),
  ])
    note(
      `switch ${name}`,
      await row(
        t,
        'B action',
        `source switch: ${name}`,
        'source-switch.node-test.mjs (#2517, retained by #2518)',
        'ordinary JavaScript executing the authored switch',
        produce(switchSource(body, selected)),
        ordinary(body, '', args, { state: 'log', initial: '', extra: { SELECTED: selected } }),
        exerciseAction(args, { action: 'choose', state: 'log' })
      )
    );
  assert.deepEqual(failures, []);
});

// Edge catalogue of internal/compiler/review-rules.md: each form matches or is declined.
test('B. edge catalogue rows execute like ordinary JavaScript on every target, or are declined', async (t) => {
  const failures = [];
  for (const c of EDGE_ROWS) {
    const cells = await row(
      t,
      'B edge catalogue',
      c.name,
      'internal/compiler/review-rules.md edge catalogue',
      'ordinary JavaScript executing the authored body',
      produce(author(c.body, c.prelude)),
      ordinary(c.body, c.prelude ?? '', c.args),
      exerciseAction(c.args)
    );
    failures.push(...wrong(cells).map(([target, outcome]) => `${c.name} / ${target}: ${outcome}`));
    // Emission alone cannot show a native difference; c01-reverify-gpui executes these rows.
    if (c.gpuiDebt && cells.gpui.startsWith('emitted')) {
      cells.gpui = `emitted without a diagnostic; STILL WRONG when executed (c01-reverify-gpui): ${c.gpuiDebt}`;
      t.diagnostic(`B edge catalogue | ${c.name} | gpui | ${cells.gpui}`);
    }
  }
  assert.deepEqual(failures, []);
});

// A task row: an aliased task context awaits the declared extern exactly once.
const ALL = `['react', 'vue3', 'vue2', 'web-components', 'gpui']`;
function taskSource(prelude, body, overrides = {}) {
  const fields = {
    effect: "'after-state-commit'",
    lifetime: "'task'",
    async: 'true',
    targets: ALL,
    ...overrides,
  };
  const contract = Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
  return `import { definePrototype, declareExtern, type TaskContext } from '@proto.ui/core/authoring';
  const load = declareExtern<[], string>({ name: 'fixture.context-alias-load', ${contract} });
  ${prelude}
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'task-context-provenance', setup(def) {
      const value = def.state.define<string>('value', { initialize: () => 'initial' });
      const work = def.task<[], void>('work', { policy: 'latest' }, async task => { ${body} });
      def.expose.action('begin', def.action('begin', run => { const actual = run; actual.start(work); }));
      def.expose.state('value', value);
      return view => view.el('span', {}, [view.get(value)]);
    } });`;
}
test('B. an aliased task context awaits the declared extern once and resumes with its result', async (t) => {
  const observe = async (target, text) => {
    let calls = 0,
      resolve;
    const mounted = await mount(target, text, {
      modules: {
        'context-alias-loader': {
          load: () => {
            calls++;
            return new Promise((complete) => {
              resolve = complete;
            });
          },
        },
      },
    });
    try {
      let begun;
      await mounted.update(() => {
        begun = mounted.handle().begin().status;
      });
      const before = { calls, value: mounted.handle().value };
      await mounted.update(() => resolve('real-result'));
      return { begun, before, after: { calls, value: mounted.handle().value } };
    } finally {
      await mounted.dispose();
    }
  };
  const cells = await row(
    t,
    'B task',
    'actual task Context aliases await the declared operation and retain read/write behavior',
    '#2518 producer-evaluation-provenance.node-test.mjs',
    'literal from JavaScript semantics: one call, value unchanged until resolution',
    produce(
      taskSource(
        '',
        `const first = task; const actual = first; const before = actual.get(value);
         const answer = await actual.await(load); actual.set(value, before + '>' + answer);`
      )
    ),
    {
      begun: 'committed',
      before: { calls: 1, value: 'initial' },
      after: { calls: 1, value: 'initial>real-result' },
    },
    observe,
    {
      bindings: {
        web: { 'fixture.context-alias-load': { module: 'context-alias-loader', export: 'load' } },
        gpui: { 'fixture.context-alias-load': { path: 'crate::loader::load' } },
      },
    }
  );
  assert.deepEqual(wrong(cells), []);
});

// ---------------------------------------------------------------------------------------
// C. Programs #2518 requires the compiler to reject. No component may be returned, every
//    diagnostic carries a location, and the diagnostic text is recorded.
// ---------------------------------------------------------------------------------------
const writeHelper = `const KEY: string = 'n';
  function write(run: ActionContext, count: StateHandle<number>): number {
    run.set(count, 1);
    return 7;
  }`;
function anatomySource(body, prelude) {
  return `import { definePrototype, createAnatomyFamily } from '@proto.ui/core/authoring';
    const family = createAnatomyFamily('evaluation-family', { roles: {
      root: {}, member: { states: { label: 'string' }, actions: { activate: [] } }
    } });
    ${prelude}
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'anatomy-evaluation', setup(def) {
      def.anatomy.claim(family, { role: 'root' });
      def.expose.action('exercise', def.action('exercise', ${body}));
      return view => view.el('span', {}, []);
    } });`;
}
const fakeContext = (
  name
) => `import { definePrototype, type StateHandle } from '@proto.ui/core/authoring';
      interface ${name} { get(handle: StateHandle<number>): number }
      const fake: ${name} = { get: _handle => 99 };
      function readCustom(ctx: ${name}, handle: StateHandle<number>): number { return ctx.get(handle); }
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'fake-context', setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const exercise = def.action('exercise', run => { run.set(count, readCustom(fake, count)); });
        def.expose.action('exercise', exercise);
        def.expose.state('count', count);
        return view => view.el('span', {}, []);
      } });`;
const hookSource = (
  prelude,
  calls
) => `import { definePrototype, defineAsHook, type Definition } from '@proto.ui/core/authoring';
    ${prelude}
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'hook-probe', setup(def) {
      ${calls}
      return view => view.el('span', {}, []);
    } });`;
const awaitBody = `const answer = await task.await(load); task.set(value, answer);`;
const REJECTIONS = [
  ...[
    ['overwritten property', `const value = { n: write(run, count), [KEY]: 3 };`],
    ['empty record projection', `const value: {} = { lost: write(run, count) };`],
    ['computed key argument', `const value = { [key(write(run, count))]: 3 };`],
    ['inline property projection', `const value = ({ lost: write(run, count), kept: 3 }).kept;`],
  ].map(([name, initializer]) => [
    `an effectful initializer is not erased by ${name}`,
    author(
      `(run): number => { ${initializer} return run.get(count); }`,
      `${writeHelper}\nfunction key(value: number): string { return 'n'; }`
    ),
    'producer/effectful-result',
  ]),
  ...['NaN', 'Infinity'].map((name) => [
    `a module's ambient ${name} cannot supply the prelude value`,
    author(`(run): number => ${name}`, `declare const ${name}: number;`),
    'producer/identifier',
  ]),
  ...[
    ['projected index', 'values[key(run.now())] + run.now()'],
    ['computed callee', 'functions[key(run.now())](run.now())'],
    ['returned callee', 'choose(run.now())(run.now())'],
  ].map(([name, expression]) => [
    `${name} cannot erase an earlier clock read or failure`,
    author(`(run): number => ${expression}`, lookupHelpers),
    'producer/runtime-reference',
  ]),
  [
    'tw cannot hide an effectful argument inside a discarded property',
    author(
      `(run): number => { const value: {} = { lost: tw(token(write(run, count))) }; return run.get(count); }`,
      `${twImport}${writeHelper}\nfunction token(value: number): string { return 'text-red-500'; }`
    ),
    'producer/effectful-result',
  ],
  ...['input.kind', "'a'"].map((selection) => [
    `a computed switch case is diagnosed for subject ${selection}`,
    author(
      `(run, input: { kind: 'a' } | { kind: 'b' }): number => {
      switch (${selection}) { case tag(run.now()): return run.now(); default: return run.now(); }
    }`,
      `function tag(value: number): string { return 'a'; }`
    ),
    'producer/switch',
  ]),
  [
    'a conditional break in a switch is diagnosed',
    switchSource(`(run, input: Choice): string => {
    switch (input.kind) { case 'a': if (true) break; default: return 'other'; }
    return 'a';
  }`),
    'producer/stmt',
  ],
  ...[
    ['partsOf', 'member', `const selected = run.anatomy.order.partsOf(family, name(run.now()));`],
    ['where', 'label', `const selected = parts.where(name(run.now()), 'x');`],
    ['indexOfState', 'label', `const selected = parts.indexOfState(name(run.now()), 'x');`],
    ['get', 'label', `const selected = parts.at(0).get(name(run.now()));`],
    ['call', 'activate', `parts.at(0).call(name(run.now()));`],
  ].map(([name, value, statement]) => [
    `anatomy ${name} diagnoses a computed name`,
    anatomySource(
      `(run): number => {
      const parts = run.anatomy.order.partsOf(family, 'member');
      ${statement} return run.now();
    }`,
      `function name(value: number): ${JSON.stringify(value)} { return ${JSON.stringify(value)}; }`
    ),
    'producer/anatomy',
  ]),
  ...['ReadContext', 'ActionContext', 'TaskContext', 'InputReadContext', 'Renderer'].map((name) => [
    `an ordinary ${name} object does not acquire a capability by its type name`,
    fakeContext(name),
    undefined,
  ]),
  [
    'an assertion of the genuine Context type cannot turn a fake object into a capability',
    author(
      `(run): number => readCustom(fake, count)`,
      `import type { ReadContext } from '@proto.ui/core/authoring';
    const fake = { get: () => 99 } as unknown as ReadContext;
    function readCustom(ctx: ReadContext, handle: StateHandle<number>): number { return ctx.get(handle); }`
    ),
    'producer/context-argument',
  ],
  [
    'an asserted await cannot drop an argument outside the extern tuple',
    taskSource('', `await (task.await as any)(load, task.now());`),
    'arguments',
  ],
  ...[
    ['unknown target among valid targets', { targets: "['react', 'unsupported' as any]" }],
    ['wrong phase', { effect: "'immediate' as any" }],
    ['wrong lifetime', { lifetime: "'global' as any" }],
    ['synchronous command', { async: 'false as any' }],
  ].map(([name, change]) => [
    `an awaited extern never silently rewrites its contract: ${name}`,
    taskSource('', awaitBody, change),
    'producer/extern',
  ]),
  ...[
    [
      'ordinary object result',
      '',
      `const answer = await fake.await(load); task.set(value, answer);`,
    ],
    ['ordinary object discarded result', '', `await fake.await(load); task.set(value, 'after');`],
    [
      'asserted genuine TaskContext',
      ' as unknown as TaskContext',
      `const answer = await fake.await(load); task.set(value, answer);`,
    ],
  ].map(([name, assertion, call]) => [
    `${name} cannot acquire task.await by its member name`,
    taskSource(
      `const fake = { await: (_command: unknown): Promise<string> => Promise.resolve('fake-result') }${assertion};`,
      call
    ),
    'producer/await',
  ]),
  ...[
    [
      'independent declarations',
      `const first = defineAsHook({ name: 'shared', setup() {} });
     const second = defineAsHook({ name: 'shared', setup() {} });`,
      'first(); second();',
    ],
    [
      'fresh declarations from one factory site',
      `function make(event: string) {
       return defineAsHook({ name: 'shared', setup(def) { def.expose.event(event); } });
     }
     const first = make('first'), second = make('second');`,
      'first(); second();',
    ],
    [
      'a distinct declaration reached during installation',
      `const second = defineAsHook({ name: 'shared', setup() {} });
     const first = defineAsHook({ name: 'shared', setup() { second(); } });`,
      'first();',
    ],
  ].map(([name, prelude, calls]) => [
    `different hooks with one public name decline: ${name}`,
    hookSource(prelude, calls),
    'producer/hook-name-collision',
  ]),
];

test('C. programs the compiler must refuse are refused with a located diagnostic on every target', async (t) => {
  const failures = [];
  for (const [name, source, capability] of REJECTIONS) {
    let result, thrown;
    try {
      result = produce(source);
    } catch (error) {
      thrown = error;
    }
    const cells = {};
    const outcome = thrown
      ? `throws: ${thrown.constructor.name}: ${thrown.message}`
      : result.status === 'produced'
        ? 'STILL PRODUCED: the producer returned a component'
        : `rejected by producer: ${result.diagnostics
            .map((d) => `[${d.code}/${d.category}/${d.capabilityKey}] ${d.message}`)
            .join(' | ')}`;
    for (const target of TARGETS) cells[target] = outcome;
    matrix.push({
      group: 'C rejection',
      name,
      origin: '#2518 provenance / hook-identity / source-switch suites',
      oracle:
        'the program is outside the supported slice; a diagnostic is the only correct outcome',
      cells,
    });
    t.diagnostic(`C rejection | ${name} | all targets | ${outcome}`);
    if (thrown || result.status === 'produced') failures.push(`${name}: ${outcome}`);
    else {
      if (result.component !== undefined)
        failures.push(`${name}: a component accompanied the refusal`);
      if (!result.diagnostics.some((d) => d.location))
        failures.push(`${name}: no located diagnostic`);
      if (capability && !result.diagnostics.some((d) => d.capabilityKey === capability))
        failures.push(`${name}: expected ${capability}, got ${outcome}`);
    }
  }
  assert.deepEqual(failures, []);
});

// ---------------------------------------------------------------------------------------
// D. Generated-artifact negative controls. The compiler and the source are untouched; only
//    the emitted text is edited, it still loads, and the semantic comparison must fail.
// ---------------------------------------------------------------------------------------
test('D. deliberately broken generated output is caught by the same comparisons', async (t) => {
  const escaped = [];
  // D1: swap two clock reads. Call count and sum are unchanged; only the trace differs.
  const read = /const\s+[\w$]+\s*=\s*performance\.now\(\);/;
  const pair = new RegExp(`(${read.source})(\\s+)(${read.source})`);
  const swapped = await row(
    t,
    'D negative control',
    'swapped clock reads in the generated action',
    'mutation of the output for "two clock reads keep their source order and bindings"',
    'ordinary JavaScript executing the authored body',
    produce(author(SWAP_BODY)),
    ordinary(SWAP_BODY, '', [[]]),
    exerciseAction([[]]),
    { mutate: (text) => text.replace(pair, '$3$2$1') }
  );
  // D2: the historical R2 failure, an authored tag replaced by div.
  const tagCase = FIRST_RENDER.find((c) => c.name === 'a tag read through a const');
  const retagged = await row(
    t,
    'D negative control',
    'generated tag "section" rewritten to "div"',
    'mutation of the output for "a tag read through a const"',
    'reference-authoring.mjs',
    produce(tagCase.source),
    await referenceRender(tagCase.source, [{}]),
    firstRender([{}]),
    { mutate: (text) => text.replaceAll('"section"', '"div"') }
  );
  // D3: a switch that loses its break falls through in the generated module.
  const args = ['a', 'b', 'c', 'r', 'z'].map((kind) => [{ kind }]);
  const fellThrough = await row(
    t,
    'D negative control',
    'generated tagged switch with its early return replaced by a different value',
    'mutation of the output for "source switch: tagged with default"',
    'ordinary JavaScript executing the authored switch',
    produce(switchSource(taggedSwitch)),
    ordinary(taggedSwitch, '', args, { state: 'log', initial: '' }),
    exerciseAction(args, { action: 'choose', state: 'log' }),
    { mutate: (text) => text.replaceAll('"early"', '"late"') }
  );
  for (const [name, cells] of [
    ['swap', swapped],
    ['tag', retagged],
    ['switch', fellThrough],
  ])
    for (const target of WEB)
      if (!cells[target].startsWith('differs'))
        escaped.push(`${name} / ${target}: ${cells[target]}`);
  assert.deepEqual(escaped, []);
});

test.after(() => {
  if (process.env.C01_REVERIFY_OUT)
    writeFileSync(process.env.C01_REVERIFY_OUT, JSON.stringify(matrix, null, 2));
});
