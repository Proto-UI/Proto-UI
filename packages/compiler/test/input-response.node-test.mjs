import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { keyFacts, pointerFacts } from '@proto.ui/compiler/support/elements';
import { validateComponent, verifyGenerated } from '@proto.ui/compiler/targets/validate';
import { lower, TARGETS } from '../src/middle/index.ts';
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
});

test('IR v5 admits old zero-argument connections and validates the facts and predicate on new registrations', () => {
  assert.equal(ir.version, 5);
  assert.doesNotThrow(() =>
    validateComponent(JSON.parse(JSON.stringify(ir)), { verifyGenerated: true })
  );
  assert.deepEqual(verifyGenerated(ir).findings, []);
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
  const legacy = structuredClone(ir);
  const root = legacy.connections.find((c) => c.event === 'key.down' && !c.scope);
  legacy.connections = [{ event: 'pointer.down', fn: root.fn, source: root.source }];
  assert.doesNotThrow(() => validateComponent(legacy));

  function rejects(code, change) {
    const copy = structuredClone(ir);
    const c = copy.connections.find((c) => c.response);
    const when = copy.behaviors.find((fn) => fn.binding.id === c.response.when);
    change(copy, c, when);
    assert.throws(() => validateComponent(copy), { code });
  }
  rejects('ir-shape', (_, c) => {
    c.scope = 'document';
  });
  rejects('ir-shape', (_, c) => {
    c.event = 'press.start';
  });
  rejects('type-mismatch', (_, c) => {
    c.event = 'pointer.move';
  });
  rejects('type-mismatch', (copy, c) => {
    copy.types[Number(c.payload.slice(5))].fields[0].type = 'number';
  });
  rejects('wrong-arity', (_, c) => {
    delete c.payload;
  });
  rejects('wrong-arity', (_, __, when) => {
    when.params[0].type = 'number';
  });
  rejects('illegal-effect', (_, c) => {
    c.response.kind = 'stop-propagation';
  });
  rejects('illegal-effect', (_, c) => {
    c.response.when = c.fn;
  });
  rejects('type-mismatch', (_, __, when) => {
    when.binding.type = 'unit';
  });
  rejects('illegal-effect', (copy, _, when) => {
    when.dependencies.push(copy.consumes[0].binding.id);
  });
  rejects('dependency-missing', (_, __, when) => {
    when.dependencies.length = 0;
  });
  rejects('illegal-effect', (copy, _, when) => {
    when.blocks[0].instructions.push({
      kind: 'write',
      target: copy.fields[0].binding.id,
      value: { kind: 'bool', value: false },
      source: copy.source,
    });
  });
});

test('the middle end keeps the response pure, queues host reads and prepares their payloads before publication', () => {
  const connection = ir.connections.find((c) => c.response);
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const program = lower(ir, TARGETS[target], { forms: ['resolved-segments'] });
    const entries = program.segments.get(ir.id);
    assert.ok(program.facts.get(ir.id).behaviors.has(connection.response.when), target);
    assert.ok(entries.has(connection.fn), target);
    assert.ok(!entries.has(connection.response.when), target);
    const fields = ir.fields.map((f) => f.binding.id);
    if (target.startsWith('vue')) assert.deepEqual(program.cells.get(ir.id), [fields]);
    for (const name of ['sample', 'sampleOnce']) {
      const { fn } = ir.actions.find((a) => a.name === name);
      assert.ok(program.reentry.get(ir.id).mayReenter.has(fn), target);
      const { segment } = entries.get(fn);
      assert.deepEqual(segment.staged, [fields[0]]);
      const delivery = segment.statements.at(-1);
      assert.equal(delivery.kind, 'post-commit');
      assert.deepEqual(delivery.fields, [fields[0]]);
      assert.equal(delivery.effects.length, name === 'sample' ? 2 : 1);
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
