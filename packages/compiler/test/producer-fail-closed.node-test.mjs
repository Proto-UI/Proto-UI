import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { numberBits } from '../src/ir.ts';
import { produceComponentIR } from '../src/producer.ts';

const fileName = fileURLToPath(new URL('./fixtures/fail-closed.proto.ts', import.meta.url));
const produce = (body, declarations = '') => {
  const source = `
    import { definePrototype, type Definition, type Renderer } from '@proto.ui/core/authoring';
    ${declarations}
    export default definePrototype({ name: 'fail-closed', setup(def) {
      ${body}
    } });`;
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName, publicName: 'Panel' });
};

for (const [name, body, diagnostic] of [
  [
    'a runtime tag never silently becomes div',
    `const state = def.state.define<boolean>('flag', { initialize: () => true });
     return r => r.el(r.get(state) ? 'button' : 'span');`,
    'producer/view-tag',
  ],
  [
    'an unsupported literal tag does not enter portable IR',
    `return r => r.el('script');`,
    'producer/view-tag',
  ],
  [
    'the native sentinel requires its renderer operation',
    `return r => r.el('native-control');`,
    'producer/view-tag',
  ],
  [
    'unknown el options fail despite an any assertion',
    `return r => r.el('div', { unknown: true } as any);`,
    'options',
  ],
  [
    'unknown undefined el options are not silently discarded',
    `return r => r.el('div', { missing: undefined } as any);`,
    'options',
  ],
  [
    'unknown captured render options are checked',
    `const options = { tabIndex: 0, unexpected: true }; return r => r.el('div', options);`,
    'options',
  ],
  [
    'onMounted does not become onUnmounted',
    `const action = def.action('mount', () => {});
     (def.lifecycle as any).onMounted(action); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'lifecycle rejects a non-action instead of omitting it',
    `(def.lifecycle as any).onCreated(() => {}); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'unknown prop types never become string',
    `def.props.define({ count: { type: 'integer', default: 1 } } as any); return r => r.el('div');`,
    'props',
  ],
  [
    'unknown property schema fields are diagnosed',
    `def.props.define({ count: { type: 'number', fallbak: 1 } } as any); return r => r.el('div');`,
    'options',
  ],
  [
    'a capability does not ignore another capability option',
    `def.view.scroll({ mode: 'vertical', lineMode: 'single' } as any); return r => r.el('div');`,
    'options',
  ],
  [
    'a capability callback cannot be forged with any',
    `def.view.scroll({ onSample: () => {} } as any); return r => r.el('div');`,
    'capability-callback',
  ],
  [
    'unknown context operations do not disappear',
    `(def.context as any).publish(null); return r => r.el('div');`,
    'context',
  ],
  [
    'unknown expose operations do not disappear',
    `(def.expose as any).unknown('wrong', null); return r => r.el('div');`,
    'expose',
  ],
  [
    'same-named methods do not manufacture a renderer capability',
    `const impostor = { el: (tag: string) => 'not a node' as any };
     return r => impostor.el('div');`,
    'producer/view',
  ],
]) {
  test(name, () => {
    const result = produce(body);
    assert.equal(result.status, 'unavailable', JSON.stringify(result));
    assert.equal(result.component, undefined);
    assert.ok(
      result.diagnostics.some((item) => item.capabilityKey === diagnostic),
      JSON.stringify(result.diagnostics)
    );
    assert.ok(result.diagnostics.every((item) => item.location?.line > 0));
  });
}

test('constant captured tags resolve to their own value', () => {
  const result = produce(
    `const tags = ['span', 'button']; const tag = tags[1]; return r => r.el(tag);`
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.view.tag, 'button');
});

test('recorded closure values preserve NaN, negative zero and distinct factory calls', () => {
  const result = produce(`
    function value(captured: number) { return () => captured; }
    const first = def.derive<number>('first', value(-0));
    const second = def.derive<number>('second', value(NaN));
    const third = def.derive<number>('third', value(Infinity));
    def.expose.state('first', first); def.expose.state('second', second); def.expose.state('third', third);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.behaviors.map((behavior) => behavior.body[0].value.value.bits),
    [numberBits(-0), numberBits(NaN), numberBits(Infinity)]
  );
});

test('render helper factories retain their separate captured tag and text values', () => {
  const result = produce(
    `
    const first = make('button', 'a'), second = make('span', 'b');
    return r => r.el('section', {}, [first(r), second(r)]);
  `,
    `function make(tag: string, text: string) { return (r: Renderer) => r.el(tag, {}, [text]); }`
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.view.children.map((child) => child.tag),
    ['button', 'span']
  );
  const reads = new Map(
    result.component.behaviors.map((behavior) => [behavior.binding.id, behavior])
  );
  assert.deepEqual(
    result.component.view.children.map(
      (child) => reads.get(child.children[0].value).body[0].value.value.value
    ),
    ['a', 'b']
  );
});

test('lifecycle registrations retain their declared phase', () => {
  const result = produce(`
    const created = def.action('created', () => {}), disposed = def.action('disposed', () => {});
    def.lifecycle.onCreated(created); def.lifecycle.onUnmounted(disposed);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const names = new Map(
    result.component.behaviors.map((behavior) => [behavior.binding.id, behavior.binding.name])
  );
  assert.deepEqual(
    result.component.created.map((id) => names.get(id)),
    ['created']
  );
  assert.deepEqual(
    result.component.unmounted.map((id) => names.get(id)),
    ['disposed']
  );
});

test('action return types are inferred from the actual callback', () => {
  const result = produce(`
    const read = def.action('read', () => 7);
    def.expose.action('read', read);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.behaviors[0].binding.type, 'number');
});
