import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const fixture = path.join(root, 'packages/compiler/test/fixtures/authoring-equals');
const entry = path.join(fixture, 'parity.proto.ts.txt');
const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'host-dblclick-probe',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const onDblclick = def.action('onDblclick', (run) => {
      run.set(count, run.get(count) + 1);
    });
    def.event.on('host:dblclick', onDblclick);
    def.expose.state('count', count);
    return (render) => render.el('div', {}, [render.slot()]);
  },
});
`;

function compile(text) {
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: root,
    project: path.join(fixture, 'tsconfig.json'),
    sourceOverrides: { [entry]: text },
  });
  return produceComponentIR(program, { fileName: entry, publicName: 'HostDblclickProbe' });
}

test('host:dblclick lowers to a root DOM dblclick listener on Web targets, and natively only counts the clicks of a press', () => {
  const produced = compile(source);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const connection = produced.component.connections?.find((c) => c.event === 'host:dblclick');
  assert.ok(connection);
  assert.equal(connection.scope, undefined);
  assert.equal(connection.payload, undefined);
  assert.equal(connection.response, undefined);

  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ]) {
    const code = emit(produced.component);
    assert.match(code, /addEventListener\("dblclick"/, target);
    assert.doesNotMatch(code, /host:dblclick/, target);
  }
  assert.throws(() => emitFlutter(produced.component), {
    category: 'backend-missing',
  });
  assert.throws(() => emitGpui(produced.component), {
    category: 'backend-missing',
    message: /needs a press\.commit beside it/,
  });
  const pressed = source.replace(
    "    def.event.on('host:dblclick'",
    "    def.event.on('press.commit', def.action('press', () => {}));\n    def.event.on('host:dblclick'"
  );
  assert.match(emitGpui(compile(pressed).component), /if ev\.click_count\(\) == 2 \{/);
});

test('host:dblclick rejects action payloads', () => {
  const bad = compile(`import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'host-dblclick-bad',
  setup(def) {
    const onDblclick = def.action<[number], void>('onDblclick', (_run, _value) => {});
    def.event.on('host:dblclick', onDblclick);
    return (render) => render.el('div', {}, [render.slot()]);
  },
});
`);
  assert.notEqual(bad.status, 'produced');
  assert.ok(
    bad.diagnostics.some((d) => /Host event host:dblclick is local, payload-free/.test(d.message)),
    JSON.stringify(bad.diagnostics)
  );
});

test('host:dblclick rejects declared payload tuples regardless of callback arity', () => {
  for (const [label, action] of [
    [
      'no callback params',
      "const onDblclick = def.action<[number], void>('onDblclick', () => {});",
    ],
    ['only run param', "const onDblclick = def.action<[number], void>('onDblclick', (run) => {});"],
    [
      'tuple alias',
      "type Payload = [number]; const onDblclick = def.action<Payload, void>('onDblclick', () => {});",
    ],
  ]) {
    const bad = compile(`import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'host-dblclick-bad-tuple',
  setup(def) {
    ${action}
    def.event.on('host:dblclick', onDblclick);
    return (render) => render.el('div', {}, [render.slot()]);
  },
});
`);
    assert.notEqual(bad.status, 'produced', label);
    assert.ok(
      bad.diagnostics.some((d) =>
        /Host event host:dblclick is local, payload-free/.test(d.message)
      ),
      label + ': ' + JSON.stringify(bad.diagnostics)
    );
  }

  for (const typeArgs of ['[]', undefined]) {
    const generic = typeArgs ? `<${typeArgs}, void>` : '';
    const good = compile(`import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'host-dblclick-good-arity',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const onDblclick = def.action${generic}('onDblclick', (run) => {
      run.set(count, run.get(count) + 1);
    });
    def.event.on('host:dblclick', onDblclick);
    def.expose.state('count', count);
    return (render) => render.el('div', {}, [render.slot()]);
  },
});
`);
    assert.equal(good.status, 'produced', typeArgs + ': ' + JSON.stringify(good.diagnostics));
  }
});
