import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

function produce(source, publicName) {
  const entry = path.join(import.meta.dirname, `__cmi_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  return produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
}

const CONTEXT_MENU_INPUT_SOURCE = `
import {
  createAnatomyFamily,
  definePrototype,
  type ContextMenuInputIntent,
} from '@proto.ui/core/authoring';

const family = createAnatomyFamily('context-menu-input', {
  roles: { root: {}, item: {} },
});

export default definePrototype({
  name: 'context-menu-input-subject',
  setup(def) {
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    def.anatomy.claim(family, { role: 'item' });
    const onIntent = def.action<[ContextMenuInputIntent], boolean>('onIntent', (_run, intent) => {
      return intent.origin === 'pointer';
    });
    def.view.contextMenuInput({
      anatomy: family,
      inputRole: 'item',
      disabled,
      onIntent,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

test('view.contextMenuInput lowers to a contextMenuInput capability and emits its web target', () => {
  const result = produce(CONTEXT_MENU_INPUT_SOURCE, 'ContextMenuInputSubject');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const cap = ir.capabilities.find((item) => item.kind === 'contextMenuInput');
  assert.ok(cap);
  assert.ok(cap.callback);
  assert.deepEqual(cap.meta?.regions, {
    family: ir.families.find((item) => item.debugName === 'context-menu-input').id,
    inputRole: 'item',
  });
  assert.ok(cap.inputs.some((input) => input.name === 'disabled'));
  assert.ok(ir.capabilities.some((item) => item.kind === 'anatomy' && item.meta?.role === 'item'));

  const react = emitReact(ir);
  assert.match(react, /ContextMenuInputTarget/);
  assert.match(react, /contextMenuInputAccepted/);
  assert.match(react, /\$contextMenuInput\.attach\(/);
  assert.match(react, /\$contextMenuInput\.sync\(/);
  assert.match(react, /new ContextMenuInputTarget\(\)/);
});

test('Flutter rejects contextMenuInput with an explicit diagnostic', () => {
  const result = produce(CONTEXT_MENU_INPUT_SOURCE, 'ContextMenuInputNative');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.throws(
    () => emitFlutter(result.component),
    (error) => /context-menu input recognition|contextMenuInput/.test(error.message)
  );
});

test('GPUI asks the action at once, also where a body queues its publications', () => {
  const direct = emitGpui(produce(CONTEXT_MENU_INPUT_SOURCE, 'ContextMenuInputGpui').component);
  assert.match(direct, /p::context_menu::ContextMenuInput::new\(/);
  assert.match(direct, /match self\.__pui_value_\d+\(cx, sample\)/);

  const observed = CONTEXT_MENU_INPUT_SOURCE.replace(
    'def.view.contextMenuInput(',
    `def.observe(disabled, def.action('note', (run) => run.set(disabled, false)));
    def.view.contextMenuInput(`
  )
    .replace('return intent', 'run.set(disabled, true);\n      return intent')
    .replace('(_run,', '(run,');
  const { component } = produce(observed, 'ContextMenuInputQueued');
  assert.match(emitGpui(component), /__pui_submit_value_\d+\(cx, sample, reply\)/);
});

test('contextMenuInput requires an anatomy family, a declared role, and the claimed input role', () => {
  const cases = [
    [
      'MissingFamily',
      `def.anatomy.claim(family, { role: 'item' });
       const onIntent = def.action<[ContextMenuInputIntent], boolean>('onIntent', () => true);
       def.view.contextMenuInput({ inputRole: 'item', onIntent } as any);`,
      /contextMenuInput requires an anatomy family/,
    ],
    [
      'UnknownRole',
      `def.anatomy.claim(family, { role: 'item' });
       const onIntent = def.action<[ContextMenuInputIntent], boolean>('onIntent', () => true);
       def.view.contextMenuInput({ anatomy: family, inputRole: 'missing', onIntent } as any);`,
      /inputRole must name a role/,
    ],
    [
      'UnclaimedRole',
      `def.anatomy.claim(family, { role: 'root' });
       const onIntent = def.action<[ContextMenuInputIntent], boolean>('onIntent', () => true);
       def.view.contextMenuInput({ anatomy: family, inputRole: 'item', onIntent } as any);`,
      /requires the component to claim its input role/,
    ],
    [
      'VoidCallback',
      `def.anatomy.claim(family, { role: 'item' });
       const onIntent = def.action<[ContextMenuInputIntent], void>('onIntent', () => {});
       def.view.contextMenuInput({ anatomy: family, inputRole: 'item', onIntent } as any);`,
      /contextMenuInput|callback/i,
    ],
    [
      'WrongCallbackPayload',
      `def.anatomy.claim(family, { role: 'item' });
       const onIntent = def.action<[string], boolean>('onIntent', () => true);
       def.view.contextMenuInput({ anatomy: family, inputRole: 'item', onIntent } as any);`,
      /contextMenuInput|callback|intent/i,
    ],
  ];
  for (const [name, body, pattern] of cases) {
    const source = `import {
  createAnatomyFamily,
  definePrototype,
  type ContextMenuInputIntent,
} from '@proto.ui/core/authoring';
const family = createAnatomyFamily('context-menu-input', { roles: { root: {}, item: {} } });
export default definePrototype({
  name: 'context-menu-input-invalid',
  setup(def) {
    ${body}
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`;
    const result = produce(source, name);
    assert.equal(result.status, 'unavailable', `${name}: ${JSON.stringify(result.diagnostics)}`);
    assert.ok(
      result.diagnostics.some((diagnostic) => pattern.test(diagnostic.message)),
      `${name}: ${JSON.stringify(result.diagnostics)}`
    );
  }
});
