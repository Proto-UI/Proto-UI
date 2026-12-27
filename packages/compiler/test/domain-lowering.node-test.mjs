import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { lowerDomains } from '../src/domains.ts';
import { walkStmts } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';

const fileName = fileURLToPath(new URL('./fixtures/domains.proto.ts', import.meta.url));
const produce = () => {
  const source = `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'domains', setup(def) {
      const focus = asFocusable();
      const again = asFocusable();
      const contrast = def.meta.preference('preference.contrast');
      const sameContrast = def.meta.preference('preference.contrast');
      const motion = def.meta.preference('preference.reducedMotion');
      const initialFocus = def.state.define<boolean>('initialFocus', {
        initialize: read => read.get(focus.focused)
      });
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', again.focusVisible);
      def.expose.state('contrast', contrast);
      def.expose.state('sameContrast', sameContrast);
      def.expose.state('motion', motion);
      def.expose.state('initialFocus', initialFocus);
      return r => r.el('div', {}, [r.get(contrast)]);
    } });`;
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'DomainPanel' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
};

test('setup declares domain handles while the middle end supplies their storage and publishers', () => {
  const ir = produce();
  assert.deepEqual(
    ir.fields.map((field) => field.binding.name),
    ['initialFocus']
  );
  assert.deepEqual(
    ir.domains.map((domain) => domain.kind),
    ['focus', 'preferences']
  );
  assert.equal(ir.domains[1].entries.length, 2, 'repeated preference reads share one declaration');
  assert.ok(ir.capabilities.every((cap) => cap.meta?.publish === undefined));
  assert.ok(ir.behaviors.every((behavior) => !behavior.binding.name.startsWith('publish')));
  validateComponent(ir);

  const lowered = lowerDomains(ir);
  validateComponent(lowered);
  assert.equal(lowered.domains, undefined);
  assert.equal(ir.domains.length, 2, 'lowering leaves the frontend declaration intact');
  assert.deepEqual(
    lowered.fields.map((field) => field.binding.name),
    ['focused', 'focusVisible', 'preference_contrast', 'preference_reducedMotion', 'initialFocus']
  );
  const initializers = new Map(
    lowered.behaviors.map((behavior) => [behavior.binding.id, behavior])
  );
  assert.deepEqual(
    lowered.fields.slice(0, 4).map((field) => initializers.get(field.init).body[0].value),
    [
      { kind: 'lit', value: { kind: 'bool', value: false } },
      { kind: 'lit', value: { kind: 'bool', value: false } },
      { kind: 'lit', value: { kind: 'text', value: 'unknown' } },
      { kind: 'lit', value: { kind: 'text', value: 'unknown' } },
    ]
  );
  assert.equal(lowered.fields[0].binding.id, ir.domains[0].focused.id);
  assert.equal(lowered.fields[1].binding.id, ir.domains[0].focusVisible.id);
  assert.deepEqual(lowered.capabilities.find((cap) => cap.kind === 'preferences').meta.items, [
    { key: 'preference.contrast' },
    { key: 'preference.reducedMotion' },
  ]);
});

test('domain publishers receive the same atomic commit resolution on every web target', () => {
  const ir = produce();
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const unit = analyzeComponent(ir, target);
    for (const kind of ['focus', 'preferences']) {
      const cap = unit.ir.capabilities.find((cap) => cap.kind === kind);
      const publisher = unit.ir.behaviors.find(
        (behavior) => behavior.binding.id === cap.meta.publish
      );
      const statements = [];
      walkStmts(publisher.body, (statement) => statements.push(statement));
      const commits = statements.filter((statement) => statement.kind === 'commit');
      assert.equal(publisher.params.length, 2, `${target} ${kind}`);
      assert.equal(commits.length, 1, `${target} ${kind}`);
      const fields =
        kind === 'focus'
          ? [ir.domains[0].focused.id, ir.domains[0].focusVisible.id]
          : ir.domains[1].entries.map((entry) => entry.binding.id);
      assert.deepEqual(commits[0].fields, fields, `${target} ${kind}`);
      assert.deepEqual(commits[0].effects, []);
      assert.equal(
        unit.bodies.get(ir.id).behaviors.get(publisher.binding.id).execution.resolved,
        true
      );
    }
  }
});

test('generated domain implementation IDs preserve authored bindings on collision', () => {
  const ir = produce();
  const source = ir.source;
  const collision = {
    binding: { id: 'domain:focus:publish', name: 'authored', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [],
  };
  const input = { ...ir, behaviors: [...ir.behaviors, collision] };
  const lowered = lowerDomains(input);
  validateComponent(lowered);
  assert.equal(
    lowered.capabilities.find((cap) => cap.kind === 'focus').meta.publish,
    'domain:focus:publish:1'
  );
  assert.equal(
    lowered.behaviors.find((behavior) => behavior.binding.id === collision.binding.id),
    collision
  );
  assert.equal(
    new Set(lowered.behaviors.map((behavior) => behavior.binding.id)).size,
    lowered.behaviors.length
  );
});
