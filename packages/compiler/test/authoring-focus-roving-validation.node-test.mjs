import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

function produce(source, publicName) {
  const entry = path.join(import.meta.dirname, `__roving_${publicName}.proto.ts`);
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

function source(options, extra = '', cast = false) {
  return `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'roving-validation-subject',
  setup(def) {
    const props = def.props.define({
      orientation: { type: 'enum', options: ['horizontal', 'vertical', 'both'], default: 'horizontal' },
      loop: { type: 'boolean', default: false },
    });
    const orientation = def.state.define<'horizontal' | 'vertical' | 'both'>('orientation', {
      initialize: (read) => read.get(props.orientation),
    });
    ${extra}
    def.view.focusRoving(${cast ? `(${options} as any)` : options});
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`;
}

test('focusRoving accepts static and narrowed dynamic options', () => {
  const valid = produce(
    source(
      `{
        navigation: 'arrow',
        orientation,
        loop: props.loop,
        entry: 'active',
        selectOnFocus: true,
      }`,
      `const loop = def.state.define<boolean>('loop', { initialize: () => false });`
    ),
    'RovingValid'
  );
  assert.equal(valid.status, 'produced', JSON.stringify(valid.diagnostics));
  const cap = valid.component.capabilities.find((item) => item.kind === 'focusRoving');
  assert.ok(cap);
  assert.deepEqual(cap.policies, { navigation: 'arrow', entry: 'active' });
  assert.ok(cap.inputs.some((input) => input.name === 'orientation'));
  assert.ok(cap.inputs.some((input) => input.name === 'loop'));
});

test('focusRoving rejects invalid option names, policy values, and open dynamic handles', () => {
  const cases = [
    [
      'UnknownOption',
      `{ navigation: 'arrow', bogus: true }`,
      /has no option bogus|Unknown focusRoving/,
    ],
    ['BadNavigation', `{ navigation: 'pointer' }`, /Unknown focusRoving navigation policy pointer/],
    ['BadEntry', `{ entry: 'last' }`, /Unknown focusRoving entry policy last/],
    [
      'BadOrientation',
      `{ orientation: 'diagonal' }`,
      /Unknown focusRoving orientation policy diagonal/,
    ],
    [
      'OpenOrientationHandle',
      `{ orientation: openOrientation }`,
      /must read only vertical \| horizontal \| both/,
      `const openOrientation = def.state.define<string>('orientation', { initialize: () => 'horizontal' });`,
    ],
    [
      'OpenLoopHandle',
      `{ loop: openLoop }`,
      /must read only|bool/i,
      `const openLoop = def.state.define<string>('loop', { initialize: () => 'false' });`,
    ],
  ];
  for (const [name, options, pattern, extra = ''] of cases) {
    const result = produce(source(options, extra, true), name);
    assert.equal(result.status, 'unavailable', `${name}: ${JSON.stringify(result.diagnostics)}`);
    assert.ok(
      result.diagnostics.some((diagnostic) => pattern.test(diagnostic.message)),
      `${name}: ${JSON.stringify(result.diagnostics)}`
    );
  }
});

test('focusRoving.configure rejects invalid runtime option records', () => {
  const bad = produce(
    `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'roving-configure-subject',
  setup(def) {
    const roving = def.view.focusRoving({ navigation: 'arrow', entry: 'first' });
    const apply = def.action('apply', () => {
      roving.configure({ navigation: 'pointer', entry: 'active' } as any);
    });
    def.expose.action('apply', apply);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`,
    'RovingConfigureBad'
  );
  assert.equal(bad.status, 'unavailable', JSON.stringify(bad.diagnostics));
  assert.ok(
    bad.diagnostics.some((diagnostic) =>
      /Invalid focusRoving\.configure option navigation/.test(diagnostic.message)
    ),
    JSON.stringify(bad.diagnostics)
  );
});
