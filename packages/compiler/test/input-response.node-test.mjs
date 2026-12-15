import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram, PROTO_TARGETS } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { keyFacts, pointerFacts } from '@proto.ui/compiler/support/elements';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { call, factory as f, identifier, member, printNode } from '../src/emit/typescript-ast.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const fixture = new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url);
const checked = authoredSource(fixture, 'InputOwner');
assert.equal(checked.status, 'produced', JSON.stringify(checked.diagnostics));
const ir = checked.component;

function fromSource(predicate, extra = '') {
  const file = fileURLToPath(fixture);
  const source = `import { definePrototype, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';
    ${extra}
    export default definePrototype({ name: 'input-test', setup(def) {
      const enabled = def.state.define<boolean>('enabled', { initialize: () => true });
      def.event.onGlobal('key.down', def.action('run', () => {}), { preventDefault: ${predicate} });
      return view => view.el('button', {}, ['Test']);
    } });`;
  const program = createProtoProgram({
    rootNames: [file],
    project: fileURLToPath(new URL('tsconfig.json', fixture)),
    sourceOverrides: { [file]: source },
  });
  return produceComponentIR(program, { fileName: file, publicName: 'InputTest' });
}

// The immutable boolean has no observable getter. In the control only, trace the
// handler's local capture and negate that operand of the response predicate.
function invertCapturedState(generated) {
  const capture =
    /\baddEventListener\s*\(\s*["']keydown["'][^{]*\{[^{}]*?\bconst\s+[\w$]+\s*=\s*([\w$]+)\s*;/d.exec(
      generated
    );
  assert.ok(capture, 'expected a state capture in the global keydown handler');
  const [start, end] = capture.indices[1];
  const read = call(member(identifier('window'), 'readState'), [identifier(capture[1])]);
  return generated.slice(0, start) + printNode(f.createLogicalNot(read)) + generated.slice(end);
}

function traceInput({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, Vue } = window.consumer;
  const InputTest = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const trace = [];
  window.readState = (value) => {
    trace.push(['state', value]);
    return value;
  };
  let dispose;
  if (target === 'react') {
    const root = createRoot(host);
    flushSync(() => root.render(createElement(InputTest)));
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    const vm = new Vue({ render: (h) => h(InputTest) }).$mount(
      host.appendChild(document.createElement('div'))
    );
    dispose = () => vm.$destroy();
  } else {
    const app = createApp(InputTest);
    app.mount(host);
    dispose = () => app.unmount();
  }
  if (host.querySelector('button')?.textContent !== 'Test') throw Error('InputTest did not mount');
  class Sample extends KeyboardEvent {
    get key() {
      trace.push('key');
      if (this.retire) dispose();
      return super.key;
    }
    preventDefault() {
      trace.push('preventDefault');
      super.preventDefault();
    }
  }
  function dispatch(key, cancelable = true, retire = false) {
    const event = new Sample('keydown', { key, cancelable });
    event.retire = retire;
    return [window.dispatchEvent(event), event.defaultPrevented, trace.splice(0)];
  }
  const result = {
    space: dispatch(' '),
    ordinary: dispatch('a'),
    embedded: dispatch('a b'),
    nonbreaking: dispatch('\u00a0'),
    passive: dispatch(' ', false),
    duringDisposal: dispatch(' ', true, true),
    retired: dispatch(' '),
  };
  host.remove();
  delete window.readState;
  return result;
}

const sdk = {
  react: [
    ['react', 'createElement'],
    ['react-dom/client', 'createRoot'],
    ['react-dom', 'flushSync'],
  ],
  vue2: [['vue', 'default', 'Vue']],
  vue3: [['vue', 'createApp']],
};

async function browserTraces(browser, target, modules) {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const exports = [
    ...sdk[target],
    ...Object.keys(modules).map((name) => [`generated:${name}`, 'InputTest', name]),
  ].map(([module, name, alias]) =>
    printNode(
      f.createExportDeclaration(
        undefined,
        false,
        f.createNamedExports([f.createExportSpecifier(false, alias && name, alias ?? name)]),
        f.createStringLiteral(module)
      )
    )
  );
  const bundle = await build({
    stdin: { contents: exports.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    globalName: 'consumer',
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'input-responses',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
            contents: modules[path],
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const result = {};
    for (const name of Object.keys(modules))
      result[name] = await page.evaluate(traceInput, { target, name });
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

test('an input response can use a pure helper and receives only its own facts and committed state', async (t) => {
  const result = fromSource(
    '(read, facts) => isSpace(facts) && read.get(enabled)',
    "function isSpace(facts: KeyFacts) { return facts.key === ' '; }"
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  for (const [predicate, extra] of [
    ['async () => { await true; return true; }'],
    ['(read: ActionContext) => { read.set(enabled, false); return true; }'],
    [
      '() => helper()',
      'declare function hostCommand(): boolean; function helper() { return hostCommand(); }',
    ],
  ]) {
    const output = fromSource(predicate, extra);
    assert.equal(output.status, 'unavailable', predicate);
    assert.ok(
      output.diagnostics.some(
        (d) => d.category === 'source-invalid' && d.code === 'PUI_INPUT_RESPONSE_EFFECT'
      ),
      JSON.stringify(output.diagnostics)
    );
  }
  assert.equal(
    fromSource('(_read, facts) => facts.pointerButtons === "none"').status,
    'unavailable'
  );
  const always = fromSource('() => true');
  assert.equal(always.status, 'produced', JSON.stringify(always.diagnostics));
  const cases = { helper: result.component, always: always.component };
  for (const [name, predicate] of [
    ['contains', '(_read, facts) => text.contains(facts.key, " ")'],
    ['folded', '(_read, facts) => text.contains(text.fold(facts.key), " ")'],
  ]) {
    const output = fromSource(predicate, "import { text } from '@proto.ui/core/authoring';");
    assert.equal(output.status, 'produced', `${predicate}: ${JSON.stringify(output.diagnostics)}`);
    cases[name] = output.component;
  }
  for (const component of Object.values(cases))
    assert.deepEqual(validateComponent(JSON.parse(JSON.stringify(component))), []);

  const canceled = [false, true, ['key', 'preventDefault']];
  const allowed = [true, false, ['key']];
  const disabled = [true, false, [['state', true], 'key']];
  const retired = [true, false, []];
  const live = { space: canceled, passive: allowed, duringDisposal: allowed, retired };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(sdk))
    await t.test(target, async (t) => {
      for (const method of ['line', 'raw', 'capture', 'toString'])
        t.mock.method(CodeWriter.prototype, method, () => {
          throw Error(`Unexpected legacy emitter for ${target} input responses`);
        });
      const modules = {};
      for (const [name, component] of Object.entries(cases))
        modules[name] = emitters[target](component);
      typecheckNativeModule(Object.values(modules), target);
      modules.disabled = invertCapturedState(modules.helper);
      // Canonical decomposition leaves NBSP intact. Only the generated folded predicate changes.
      modules.canonical = modules.folded.replace(
        printNode(f.createStringLiteral('NFKD')),
        printNode(f.createStringLiteral('NFD'))
      );
      assert.notEqual(modules.canonical, modules.folded);
      assert.deepEqual(await browserTraces(browser, target, modules), {
        helper: { ...live, ordinary: allowed, embedded: allowed, nonbreaking: allowed },
        always: { ...live, ordinary: canceled, embedded: canceled, nonbreaking: canceled },
        contains: { ...live, ordinary: allowed, embedded: canceled, nonbreaking: allowed },
        folded: { ...live, ordinary: allowed, embedded: canceled, nonbreaking: canceled },
        canonical: { ...live, ordinary: allowed, embedded: canceled, nonbreaking: allowed },
        disabled: {
          space: disabled,
          ordinary: disabled,
          embedded: disabled,
          nonbreaking: disabled,
          passive: disabled,
          duringDisposal: disabled,
          retired,
        },
      });
    });
});

test('input purity follows the overloaded implementation even through a typed alias', () => {
  const source = (body) => `function allow(key: string): boolean;
    function allow(key: string) { ${body} }
    const selected: (key: string) => boolean = allow;`;
  const predicate = '(_read, facts) => selected(facts.key)';
  const allowed = fromSource(predicate, source("return key === 'Enter';"));
  assert.equal(allowed.status, 'produced', JSON.stringify(allowed.diagnostics));
  const rejected = fromSource(
    predicate,
    `declare const run: ActionContext; ${source('return run.now() > 0;')}`
  );
  assert.equal(rejected.status, 'unavailable');
  assert.ok(
    rejected.diagnostics.some(
      (d) =>
        d.code === 'PUI_INPUT_RESPONSE_EFFECT' &&
        d.location.line === 3 &&
        /side effects/.test(d.message)
    ),
    JSON.stringify(rejected.diagnostics)
  );
});

test('Structured HIR v6 lowers input connection payloads and validates cleanly', () => {
  assert.equal(ir.version, 6);
  assert.deepEqual(validateComponent(JSON.parse(JSON.stringify(ir))), []);
  const fieldTypes = (name) => {
    const type = ir.connections.find((c) => c.event === name).payload;
    return Object.fromEntries(ir.types[Number(type.slice(5))].fields.map((f) => [f.name, f.type]));
  };
  assert.deepEqual(fieldTypes('pointer.down'), { pointerType: 'text', pointerButtons: 'text' });
  assert.deepEqual(fieldTypes('key.down'), {
    key: 'text',
    code: 'text',
    repeat: 'bool',
    altKey: 'bool',
    ctrlKey: 'bool',
    metaKey: 'bool',
    shiftKey: 'bool',
  });
  const zeroArg = structuredClone(ir);
  const root = zeroArg.connections.find((c) => c.event === 'key.down' && !c.scope);
  zeroArg.connections = [{ event: 'pointer.down', fn: root.fn, source: root.source }];
  assert.doesNotThrow(() => validateComponent(zeroArg));
});

test('the middle end keeps input responses pure and plans atomic Vue publication cells', () => {
  const connection = ir.connections.find((c) => c.response);
  const fields = ir.fields.map((f) => f.binding.id);
  for (const target of PROTO_TARGETS) {
    const unit = analyzeComponent(ir, target);
    const body = unit.bodies.get(ir.id);
    assert.ok(body.behaviors.has(connection.response.when), target);
    assert.equal(body.behaviors.get(connection.response.when).writes.size, 0, target);
    assert.equal(body.behaviors.get(connection.response.when).hasEffects, false, target);
    assert.ok(body.behaviors.has(connection.fn), target);
    assert.equal(body.needsSyncRecord, true, target);
    if (target === 'vue3' || target === 'vue2')
      assert.deepEqual(body.publicationCells, [fields], target);
    else assert.deepEqual(body.publicationCells, [], target);
    for (const name of ['sample', 'sampleOnce']) {
      const { fn } = ir.actions.find((a) => a.name === name);
      const facts = body.behaviors.get(fn);
      assert.ok(facts.writes.has(fields[0]), target);
      assert.ok(facts.emits.size > 0, target);
    }
  }
});

test('pointer samples normalize each host field independently and keys only sample keyboard fields', () => {
  for (const buttons of [-1, 1.5, NaN, Infinity, null, true, '0', undefined]) {
    assert.deepEqual(pointerFacts({ pointerType: 'pen', buttons }), {
      pointerType: 'pen',
      pointerButtons: 'unknown',
    });
  }
  assert.deepEqual(pointerFacts({ button: 0, type: 'mousedown' }), {
    pointerType: 'unknown',
    pointerButtons: 'unknown',
  });
  const keys = {
    key: ' ',
    code: 'Space',
    repeat: false,
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: true,
  };
  assert.deepEqual(
    keyFacts({
      ...keys,
      get pointerType() {
        throw Error('not a pointer');
      },
      get buttons() {
        throw Error('not a pointer');
      },
    }),
    keys
  );
});
