import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import {
  lowerNativeStyles,
  nativeStyleDiagnostics,
  printGpuiStyles,
  stylesFor,
} from '../src/targets/native-style.ts';
import { produceComponentIR } from '../src/producer.ts';

const css = {
  'p-2': { declarations: [['padding', '0.5rem']] },
  tall: { declarations: [['height', 'calc(100% - 4px)']] },
  inset: { declarations: [['padding', '50%']] },
  full: { declarations: [['width', '100%']] },
  fill: { declarations: [['background-color', 'var(--fill)']] },
  'dark:fill': { declarations: [['background-color', '#fff']], variants: ['dark'], order: 1 },
  'hover:fill': { declarations: [['background-color', '#fff']], variants: ['hover'] },
  turn: { declarations: [['rotate', '45deg']] },
  float: { declarations: [['float', 'left']] },
  through: { declarations: [['pointer-events', 'none']] },
};
const rule = (token) => css[token] && { variants: [], order: 0, ...css[token] };
const themes = { light: { '--fill': '#ff000080' }, dark: { '--fill': '#000' } };
const lower = (...tokens) => lowerNativeStyles(tokens, { rule, themes });

test('style tokens become typed records for each scheme', () => {
  const { light, dark, rejected } = lower('p-2', 'tall', 'fill', 'dark:fill');
  assert.deepEqual([...rejected], []);
  assert.deepEqual(light['p-2'].set.paddingLeft, [8, 0]);
  assert.deepEqual(light.tall.set.height, [-4, 1]);
  assert.equal(light.fill.set.background, 0x80ff0000);
  assert.equal(dark.fill.set.background, 0xff000000);
  assert.equal(light['dark:fill']?.set.background, undefined);
  assert.equal(dark['dark:fill'].set.background, 0xffffffff);
  assert.match(
    printGpuiStyles('T', light, {}),
    /"tall", 0, 0\., &\[\("height", Value::Length\(-4\., 1\.\)/
  );
});

test('a token without a native form is refused, and the diagnostic is at its place', () => {
  const styles = lower('p-2', 'nothing', 'float', 'hover:fill', 'turn');
  assert.deepEqual([...styles.rejected.keys()].sort(), ['float', 'hover:fill', 'nothing']);
  assert(stylesFor('gpui', styles).rejected.has('turn'));
  assert(!stylesFor('flutter', styles).rejected.has('turn'));
  const refused = (target) => [
    ...stylesFor(target, lower('tall', 'full', 'inset')).rejected.keys(),
  ];
  assert.deepEqual(refused('gpui'), ['tall']);
  assert.deepEqual(refused('flutter'), ['inset']);
  const source = `import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup(def) {
    def.rule({ when: () => true, style: tw('p-2 nothing') });
    return () => null;
  },
});`;
  const found = nativeStyleDiagnostics(compile(source), styles);
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'style-token');
  assert.match(found[0].message, /nothing/);
  assert.match(source.slice(found[0].source.start, found[0].source.end), /nothing/);
});

test('GPUI takes `pointer-events: none` only where no listener would run', () => {
  const styles = stylesFor('gpui', lower('p-2', 'through'));
  assert.equal(styles.rejected.size, 0);
  const found = (when, listens = true) =>
    nativeStyleDiagnostics(
      compile(`import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const disabled = def.state.define('disabled', { initialize: (read) => read.get(props.disabled) });
    const pressed = def.state.define('pressed', { initialize: () => false });
    asAccessible().state('disabled', disabled);
    ${listens ? "def.event.on('pointer.down', def.action('press', (run) => run.set(pressed, true)));" : ''}
    def.rule({ when: (read) => ${when}, style: tw('p-2 through') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`),
      styles,
      'gpui'
    ).map(({ message }) => message);
  assert.deepEqual(found('read.get(disabled)'), []);
  assert.deepEqual(found('true', false), []);
  assert.match(found('true').join(), /through: GPUI cannot take an enabled part/);
  assert.match(found('read.get(pressed)').join(), /through/);
});

function compile(source) {
  const entry = path.join(import.meta.dirname, '__native_style.proto.ts');
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: path.resolve(import.meta.dirname, '../../..'),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const { component, diagnostics } = produceComponentIR(program, {
    fileName: entry,
    publicName: 'native-style',
    exportName: 'default',
  });
  assert(component, JSON.stringify(diagnostics));
  return component;
}
