import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram, PROTO_TARGETS } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { keyFacts, pointerFacts } from '@proto.ui/compiler/support/elements';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { authoredSource } from './fixtures/authoring-source.mjs';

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

test('an input response can use a pure helper and receives only its own facts and committed state', () => {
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
  assert.equal(fromSource('() => true').status, 'produced');
  for (const predicate of [
    '(_read, facts) => text.contains(facts.key, " ")',
    '(_read, facts) => text.contains(text.fold(facts.key), " ")',
  ]) {
    const output = fromSource(predicate, "import { text } from '@proto.ui/core/authoring';");
    assert.equal(output.status, 'produced', `${predicate}: ${JSON.stringify(output.diagnostics)}`);
    assert.deepEqual(validateComponent(JSON.parse(JSON.stringify(output.component))), []);
  }
});

test('input purity follows the overloaded implementation even through a typed alias', () => {
  const source = (body) => `function allow(key: string): boolean;
    function allow(key: string) { ${body} }
    const selected: (key: string) => boolean = allow;`;
  const predicate = '(_read, facts) => selected(facts.key)';
  const allowed = fromSource(predicate, source("return key === 'Enter';"));
  assert.equal(allowed.status, 'produced', JSON.stringify(allowed.diagnostics));
  const rejected = fromSource(predicate, `declare const run: ActionContext; ${source('return run.now() > 0;')}`);
  assert.equal(rejected.status, 'unavailable');
  assert.ok(rejected.diagnostics.some((d) => d.code === 'PUI_INPUT_RESPONSE_EFFECT' && d.location.line === 3 && /side effects/.test(d.message)), JSON.stringify(rejected.diagnostics));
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
