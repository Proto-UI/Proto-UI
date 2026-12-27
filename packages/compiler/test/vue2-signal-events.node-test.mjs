import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';

const file = fileURLToPath(
  new URL('./fixtures/authoring-created/created.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-created/tsconfig.json', import.meta.url)
);

function produce(source) {
  const program = createProtoProgram({
    rootNames: [file],
    project,
    sourceOverrides: { [file]: source },
  });
  const result = produceComponentIR(program, {
    fileName: file,
    publicName: 'SynchronousCreated',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function authored(signals, actions) {
  return `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'vue2-signal-events',
  setup(def) {
    const props = def.props.define({ onReady: { type: 'string', default: 'seed' } });
    ${signals}
    ${actions}
    return renderer => renderer.el('div', {}, [renderer.get(props.onReady)]);
  },
});`;
}

test('Vue 2 rejects distinct signals that collapse to one kebab-case event', () => {
  const component = produce(
    authored(
      `const ready = def.expose.event<{ before: string; after: string }>('ready');
    const settled = def.expose.event<{ before: string; after: string }>('Ready');`,
      `const boot = def.action('boot', run => {
      run.emit(ready, { before: 'seed', after: 'ready' });
      run.emit(settled, { before: 'ready', after: 'settled' });
    });
    def.expose.action('boot', boot);`
    )
  );
  assert.throws(
    () => emitVue2(component),
    (error) =>
      error?.code === 'host-name' &&
      /vue2 cannot expose "ready"\. Two signals claim "ready"\./.test(error.message)
  );
  assert.throws(
    () => emitVue3(component),
    (error) => error?.code === 'host-name' && /cannot expose "onReady"/.test(error.message)
  );
});

test('Vue 2 keeps the `onReady` prop separate from the `ready` event listener', () => {
  const component = produce(
    authored(
      `const ready = def.expose.event<string>('ready');`,
      `const ping = def.action('ping', run => run.emit(ready, run.get(props.onReady)));
    def.expose.action('ping', ping);`
    )
  );
  const vue2 = emitVue2(component);
  assert.match(vue2, /Vue\.extend/);
  assert.match(vue2, /\$emit\("ready"/);
  assert.throws(
    () => emitVue3(component),
    (error) => error?.code === 'host-name' && /cannot expose "onReady"/.test(error.message)
  );
});

test('Vue 2 does not merge underscore and camel-case signals that emit different events', () => {
  const component = produce(
    authored(
      `const snake = def.expose.event<string>('foo_bar');
    const camel = def.expose.event<string>('fooBar');`,
      `const fire = def.action('fire', run => {
      run.emit(snake, 'snake');
      run.emit(camel, 'camel');
    });
    def.expose.action('fire', fire);`
    )
  );
  const vue2 = emitVue2(component);
  assert.match(vue2, /\$emit\("foo_bar"/);
  assert.match(vue2, /\$emit\("foo-bar"/);
});
