import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const fixture = path.join(root, 'packages/compiler/test/fixtures/authoring-equals');
const entry = path.join(fixture, 'parity.proto.ts.txt');
const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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

test('host:dblclick lowers to a root DOM dblclick listener on Web targets and rejects native targets', () => {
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
  for (const [target, emit] of [
    ['gpui', emitGpui],
    ['flutter', emitFlutter],
  ]) {
    assert.throws(
      () => emit(produced.component),
      (error) => error instanceof ComponentIRDiagnostic && error.category === 'backend-missing',
      target
    );
  }
});

test('host:dblclick rejects action payloads', () => {
  const bad = compile(`import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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
