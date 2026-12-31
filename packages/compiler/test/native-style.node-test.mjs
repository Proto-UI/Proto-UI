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
import { emitGpui } from '../src/targets/gpui.ts';
import { produceComponentIR } from '../src/producer.ts';

const css = {
  'p-2': { declarations: [['padding', '0.5rem']] },
  tall: { declarations: [['height', 'calc(100% - 4px)']] },
  inset: { declarations: [['padding', '50%']] },
  full: { declarations: [['width', '100%']] },
  inside: { declarations: [['box-sizing', 'border-box']] },
  outside: { declarations: [['box-sizing', 'content-box']] },
  fill: { declarations: [['background-color', 'var(--fill)']] },
  'dark:fill': { declarations: [['background-color', '#fff']], variants: ['dark'], order: 1 },
  'hover:fill': { declarations: [['background-color', '#fff']], variants: ['hover'] },
  turn: { declarations: [['rotate', '45deg']] },
  float: { declarations: [['float', 'left']] },
  row: {
    declarations: [
      ['display', 'flex'],
      ['column-gap', '8px'],
    ],
  },
  middle: { declarations: [['justify-content', 'center']] },
  edge: { declarations: [['border-bottom-color', '#f00']] },
  edges: { declarations: [['border-color', '#0f0']], order: 1 },
  gone: { declarations: [['display', 'none']] },
  least: { declarations: [['width', 'calc(8px*max(1,2))']] },
  half: {
    declarations: [
      ['--pui-scale-x', '50%'],
      ['--pui-scale-y', 'calc(1/4)'],
    ],
  },
  wrong: { declarations: [['--pui-scale-x', '8px']] },
  upper: { declarations: [['text-transform', 'uppercase']] },
  late: { declarations: [['transition-delay', '500ms']] },
  overline: { declarations: [['text-decoration-line', 'overline']] },
  'sm:slow': { declarations: [['transition-duration', '500ms']], from: 640 },
  widest: { declarations: [['width', 'max-content']] },
  share: { declarations: [['line-height', '200%']] },
  serif: { declarations: [['font-family', 'ui-serif, Georgia, serif']] },
  own: { declarations: [['font-family', 'var(--pui-font-sans)']] },
  other: { declarations: [['font-family', '"Papyrus", sans-serif']] },
  code: { declarations: [['font-family', 'ui-monospace, Menlo, monospace']] },
  over: { declarations: [['opacity', '150%']] },
  fitted: { declarations: [['max-width', 'fit-content']] },
  ring: { declarations: [['--pui-ring-color', 'var(--ring)']] },
  halo: { declarations: [['--pui-ring-shadow', '0 0 0 1px var(--pui-ring)']] },
  current: { declarations: [['--pui-ring-color', 'currentColor']] },
  hue: { declarations: [['color', 'oklch(0.7 0.2 180)']] },
  turned: { declarations: [['color', 'oklch(0.7 0.2 0.5turn)']] },
  through: { declarations: [['pointer-events', 'none']] },
  neutral: { declarations: [['border-color', 'var(--pui-border)']] },
  same: { declarations: [['border-color', 'var(--pui-input)']] },
};
const rule = (token) => css[token] && { variants: [], order: 0, ...css[token] };
const themes = { light: { '--fill': '#ff000080' }, dark: { '--fill': '#000' } };
const lower = (...tokens) => lowerNativeStyles(tokens, { rule, themes });

test('style tokens become typed records for each scheme', () => {
  const { light, dark, rejected } = lower('p-2', 'tall', 'least', 'half', 'fill', 'dark:fill');
  assert.deepEqual([...rejected], []);
  assert.deepEqual(light['p-2'].set.paddingLeft, [8, 0]);
  assert.deepEqual(light.tall.set.height, [-4, 1]);
  assert.deepEqual(light.least.set.width, [16, 0]);
  assert.deepEqual(light.half.set, { scaleX: 0.5, scaleY: 0.25 });
  assert(lower('wrong').rejected.has('wrong'));
  assert.equal(light.fill.set.background, 0x80ff0000);
  assert.equal(dark.fill.set.background, 0xff000000);
  assert.equal(light['dark:fill']?.set.background, undefined);
  assert.equal(dark['dark:fill'].set.background, 0xffffffff);
  assert.match(
    printGpuiStyles('T', light, {}),
    /"tall", 0, 0\., &\[\("height", Value::Length\(-4\., 1\.\)/
  );
});

test('only the neutral line gives way to the edge of glass', () => {
  const grey = { '--pui-border': '#ddd', '--pui-input': '#ddd' };
  const styles = lowerNativeStyles(['neutral', 'same'], {
    rule,
    themes: { light: grey, dark: grey },
  });
  for (const target of ['flutter', 'gpui']) {
    const { light, rejected } = stylesFor(target, styles);
    assert.equal(rejected.size, 0);
    assert.deepEqual([light.neutral.set.glassLine, light.same.set.glassLine], [1, undefined]);
  }
});

test('a color without a native form is refused, and never becomes the color of the text', () => {
  const ring = (value) =>
    lowerNativeStyles(['ring', 'halo', 'current'], {
      rule,
      themes: { light: { '--ring': value, '--pui-ring': value }, dark: {} },
    }).rejected;
  assert.match(ring('hsl(0 100% 50%)').get('ring'), /^--pui-ring-color: hsl/);
  assert.match(ring('hsl(0 100% 50%)').get('halo'), /^--pui-ring-shadow: hsl/);
  const { light } = lower('current', 'hue', 'turned');
  assert.equal(light.current.set.ringColor, null);
  assert.equal(light.hue.set.color, 0xff00c4a3);
  assert.equal(light.turned.set.color, light.hue.set.color);
});

test('a font, a delay and an opacity that no native host has', () => {
  const light = { '--pui-font-sans': '"DM Sans", sans-serif' };
  const styles = lowerNativeStyles(
    ['late', 'overline', 'share', 'widest', 'sm:slow', 'serif', 'own', 'other', 'code', 'over'],
    {
      rule,
      themes: { light, dark: light },
    }
  );
  assert.deepEqual(
    [...styles.rejected.keys()],
    ['late', 'overline', 'share', 'widest', 'sm:slow', 'serif', 'other']
  );
  assert.equal(styles.light.own.set.fontFamily, 'sans');
  assert.equal(styles.light.code.set.fontFamily, 'mono');
  assert.equal(styles.light.over.set.opacity, 1);
});

test('Flutter lets the color of a border compete with the color of a side', () => {
  const { light } = stylesFor('flutter', lower('edge', 'edges'));
  assert.deepEqual(Object.keys(light.edge.set), ['borderBottomColor']);
  assert.equal(light.edges.set.borderBottomColor, 0xff00ff00);
  assert.equal(light.edges.set.borderColor, undefined);
  assert.equal(stylesFor('gpui', lower('edges')).light.edges.set.borderColor, 0xff00ff00);
});

test('a token without a native form is refused, and the diagnostic is at its place', () => {
  const styles = lower('p-2', 'nothing', 'float', 'hover:fill', 'turn');
  assert.deepEqual([...styles.rejected.keys()].sort(), ['float', 'hover:fill', 'nothing']);
  assert.deepEqual([...lower('inside', 'outside').rejected.keys()], ['outside']);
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

for (const [target, name] of [
  ['gpui', 'GPUI'],
  ['flutter', 'Flutter'],
])
  test(`${name} takes \`pointer-events: none\` only where no listener would run`, () => {
    const styles = stylesFor(target, lower('p-2', 'through'));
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
        target
      ).map(({ message }) => message);
    assert.deepEqual(found('read.get(disabled)'), []);
    assert.deepEqual(found('true', false), []);
    assert.match(found('true').join(), new RegExp(`through: ${name} cannot take an enabled part`));
    assert.match(found('read.get(pressed)').join(), /through/);
  });

test('Flutter changes the letters of a slot only', () => {
  const found = (child, target = 'flutter') =>
    nativeStyleDiagnostics(
      compile(`import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup() {
    return (r) => r.el('div', { style: tw('upper') }, [${child}]);
  },
});`),
      stylesFor(target, lower('upper')),
      target
    ).map(({ message }) => message);
  assert.match(found("'Own'").join(), /upper: Flutter does not change the letters/);
  assert.deepEqual(found('r.slot()'), []);
  assert(stylesFor('flutter', lower('fitted')).rejected.has('fitted'));
});

test('Flutter does not hide a part that receives input', () => {
  const found = (target, listens) =>
    nativeStyleDiagnostics(
      compile(`import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup(def) {
    const off = def.state.define('off', { initialize: () => false });
    ${listens ? "def.event.on('press.commit', def.action('hide', (run) => run.set(off, true)));" : ''}
    def.rule({ when: (read) => read.get(off), style: tw('gone') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`),
      stylesFor(target, lower('gone')),
      target
    ).map(({ message }) => message);
  assert.match(found('flutter', true).join(), /gone: Flutter cannot take the input/);
  assert.deepEqual(found('flutter', false), []);
  assert.deepEqual(found('gpui', true), []);
});

test('a relative GPUI icon has a box of that size around it', () => {
  const icon = (size) =>
    emitGpui(
      compile(`import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup() {
    return (r) => r.el('div', {}, [r.svg.root({ viewBox: '0 0 8 8', width: '${size}', height: '${size}' }, [])]);
  },
});`)
    );
  assert.match(icon('50%'), /g::div\(\)\s*\.w\(g::relative\(0\.5\)\)\s*\.h\(g::relative\(0\.5\)\)/);
  // The drawing fills that box. With its own share it would have a quarter of the size.
  assert.match(icon('50%'), /\.attr\("width", "100%"\)\s*\.attr\("height", "100%"\)/);
  assert.doesNotMatch(icon('16'), /g::relative/);
});

test('Flutter refuses the flow of a part that holds its own elements', () => {
  const found = (target, children, style = 'p-2 row') =>
    nativeStyleDiagnostics(
      compile(`import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-style',
  setup() {
    return (r) => r.el('div', { style: tw('${style}') }, [${children}]);
  },
});`),
      stylesFor(target, lower('p-2', 'row', 'middle')),
      target
    ).map(({ message }) => message);
  const two = "r.el('span', {}, ['A']), r.el('span', {}, ['B'])";
  assert.match(found('flutter', two).join(), /row: Flutter does not lay out the elements/);
  assert.match(found('flutter', "r.el('span', {}, ['A'])", 'middle').join(), /middle/);
  assert.deepEqual(found('flutter', 'r.slot()', 'row middle'), []);
  assert.deepEqual(found('gpui', two), []);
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
    publicName: 'NativeStyle',
    exportName: 'default',
  });
  assert(component, JSON.stringify(diagnostics));
  return component;
}
