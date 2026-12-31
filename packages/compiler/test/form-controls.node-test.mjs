// Native text controls, element relations, press facts and string lists on every Web target.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createControlLabelRef } from '../src/support/control-label.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const sources = {
  'projected': `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-projected',
  setup(def) {
    const props = def.props.define({ display: { type: 'string', default: '' } });
    const value = def.derive<string>('value', (read) => read.get(props.display));
    const control = def.native.textControl({ lineMode: 'multiline', value, defaultValue: 'seed' });
    def.expose.method('resetValue', control.resetValue);
    return (r) => r.nativeControl();
  },
});
`,
  'single': `
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  definePrototype,
} from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-single-text-control',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true },
      defaultValue: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      placeholder: { type: 'string', default: '', empty: 'fallback' },
      required: { type: 'boolean', default: false, empty: 'fallback' },
      autoComplete: { type: 'string', default: '', empty: 'fallback' },
      minLength: { type: 'number', default: -1, empty: 'fallback' },
      maxLength: { type: 'number', default: -1, empty: 'fallback' },
      name: { type: 'string', default: '', empty: 'fallback' },
      controlInputMode: {
        type: 'enum',
        options: ['', 'none', 'text', 'tel', 'url', 'email', 'numeric', 'decimal', 'search'],
        default: '',
        empty: 'fallback',
      },
      controlEnterKeyHint: {
        type: 'enum',
        options: ['', 'enter', 'done', 'go', 'next', 'previous', 'search', 'send'],
        default: '',
        empty: 'fallback',
      },
      labelledBy: { type: 'string', default: '', empty: 'fallback' },
      describedBy: { type: 'string', default: '', empty: 'fallback' },
    });

    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });

    const onLabelActivate = def.action('onLabelActivate', (run) => {
      if (!run.get(props.disabled)) run.focusSelf({ reason: 'pointer' });
    });
    asControlLabel().target(onLabelActivate);

    const accessible = asAccessible();
    accessible.role('textbox');
    accessible.state('disabled', props.disabled);
    accessible.state('readOnly', props.readOnly);
    accessible.relation('labelledBy', { target: props.labelledBy });
    accessible.relation('describedBy', { target: props.describedBy });

    const control = def.native.textControl({
      lineMode: 'single',
      value: props.value,
      defaultValue: props.defaultValue,
      disabled: props.disabled,
      readOnly: props.readOnly,
      placeholder: props.placeholder,
      required: props.required,
      autoComplete: props.autoComplete,
      minLength: props.minLength,
      maxLength: props.maxLength,
      name: props.name,
      inputMode: props.controlInputMode,
      enterKeyHint: props.controlEnterKeyHint,
    });

    def.expose.method('focusSelf', focus.focusSelf);
    def.expose.method('blurSelf', focus.blurSelf);
    def.expose.method('resetValue', control.resetValue);
    def.expose.method('select', control.setSelection);

    return (r) => r.nativeControl();
  },
});
`,
  'multiline': `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-multiline-text-control',
  setup(def) {
    const props = def.props.define({
      defaultValue: { type: 'string', default: '', empty: 'fallback' },
      required: { type: 'boolean', default: false, empty: 'fallback' },
      autoComplete: { type: 'string', default: '', empty: 'fallback' },
      minLength: { type: 'number', default: -1, empty: 'fallback' },
      rows: { type: 'number', default: 2, empty: 'fallback' },
      cols: { type: 'number', default: 20, empty: 'fallback' },
      wrap: { type: 'enum', options: ['soft', 'hard'], default: 'soft', empty: 'fallback' },
    });
    const control = def.native.textControl({
      lineMode: 'multiline',
      defaultValue: props.defaultValue,
      required: props.required,
      autoComplete: props.autoComplete,
      minLength: props.minLength,
      rows: props.rows,
      cols: props.cols,
      wrap: props.wrap,
    });
    def.expose.method('resetValue', control.resetValue);
    return (r) => r.nativeControl();
  },
});
`,
  'relation': `
import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-standalone-relation',
  setup(def) {
    const props = def.props.define({
      labelledBy: { type: 'string', default: '', empty: 'fallback' },
      describedBy: { type: 'string', default: '', empty: 'fallback' },
    });
    const accessible = asAccessible();
    accessible.role('group');
    accessible.relation('labelledBy', { target: props.labelledBy });
    accessible.relation('describedBy', { target: props.describedBy });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
  'press': `
import { definePrototype, type PressCommitFacts } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-press-commit-facts',
  setup(def) {
    const commits = def.state.define<number>('commits', { initialize: () => 0 });
    const lastKey = def.state.define<string>('lastKey', { initialize: () => '' });
    const lastShift = def.state.define<boolean>('lastShift', { initialize: () => false });
    const lastCtrl = def.state.define<boolean>('lastCtrl', { initialize: () => false });

    const onCommit = def.action<[PressCommitFacts], void>('onCommit', (run, facts) => {
      if (facts.key === 'Enter' || facts.ctrlKey) return;
      run.set(commits, run.get(commits) + 1);
      run.set(lastKey, facts.key);
      run.set(lastShift, facts.shiftKey);
      run.set(lastCtrl, facts.ctrlKey);
    });

    def.event.on('press.commit', onCommit);
    def.expose.state('commits', commits);
    def.expose.state('lastKey', lastKey);
    def.expose.state('lastShift', lastShift);
    def.expose.state('lastCtrl', lastCtrl);

    return (r) => r.el('button', {}, [r.slot()]);
  },
});
`,
  'list': `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-string-list-props',
  setup(def) {
    const props = def.props.define({
      defaults: { type: 'string-list', default: ['a', 'b'] },
      fallbackList: { type: 'string-list', default: ['seed', 'two words'], empty: 'fallback' },
      controlled: { type: 'string-list', optional: true },
    });
    const hasControlled = def.derive<boolean>(
      'hasControlled',
      (read) => read.get(props.controlled).kind === 'present'
    );
    const active = def.derive<readonly string[]>('active', (read) => {
      const c = read.get(props.controlled);
      return c.kind === 'present' ? c.value : read.get(props.fallbackList);
    });
    def.expose.state('defaults', props.defaults);
    def.expose.state('fallbackList', props.fallbackList);
    def.expose.state('hasControlled', hasControlled);
    def.expose.state('active', active);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
};
const component = createParts(
  [],
  Object.fromEntries(Object.entries(sources).map(([name, source]) => [`base/form-${name}`, source]))
);
const irs = Object.fromEntries(
  Object.keys(sources).map((name) => [name, component(`base/form-${name}`)])
);

test('the native targets compile a form control or refuse it as not lowered', () => {
  const refuses = (emit, name) =>
    assert.throws(
      () => emit(irs[name], { onWarning: () => {} }),
      (error) => error instanceof ComponentIRDiagnostic && error.category === 'backend-missing',
      name
    );
  // Flutter cannot yet focus a native editor through its label.
  refuses(emitFlutter, 'single');
  const multilineWarnings = [];
  const multilineFlutter = emitFlutter(irs.multiline, {
    onWarning: (warning) => multilineWarnings.push(warning.message),
  });
  assert.match(multilineFlutter, /TextField\b/);
  for (const dropped of ['minLength', 'cols', 'wrap'])
    assert.ok(
      multilineWarnings.some((message) => message.includes(`without its ${dropped}.`)),
      dropped
    );
  const relationWarnings = [];
  assert.ok(emitFlutter(irs.relation, { onWarning: (warning) => relationWarnings.push(warning) }));
  assert.deepEqual(relationWarnings.map(({ message }) => message.replace(/^\S+ /, '')).sort(), [
    'flutter compiles this part without its accessible describedBy. Flutter Semantics has no describedBy relation.',
    'flutter compiles this part without its accessible labelledBy. Flutter Semantics has no labelledBy relation.',
  ]);
  assert.match(emitGpui(irs.projected), /ProtoTextControl::new/);
  assert.match(emitFlutter(irs.projected), /TextField\b/);
  const gpuiMultiline = emitGpui(irs.multiline);
  assert.match(gpuiMultiline, /ProtoTextControl::new/);
  assert.match(gpuiMultiline, /pub fn resetValue/);
  assert.match(gpuiMultiline, /min_length:/);
  assert.match(gpuiMultiline, /cols:/);
  assert.match(gpuiMultiline, /wrap:/);
  // The label focuses the editor, which shares the focus handle of its part.
  assert.match(emitGpui(irs.single), /self\.__pui_focus_self\(cx\)/);
  assert.ok(emitFlutter(irs.list));
  // No key reaches a part that takes no focus. The modifiers are those held at the press.
  const press = emitFlutter(irs.press);
  assert.match(press, /key: '',/);
  for (const [fact, key] of [
    ['altKey', 'Alt'],
    ['ctrlKey', 'Control'],
    ['metaKey', 'Meta'],
    ['shiftKey', 'Shift'],
  ])
    assert.ok(press.includes(`${fact}: HardwareKeyboard.instance.is${key}Pressed`), fact);
  // GPUI reads the activation key and mouse release modifiers from the ClickEvent.
  const gpuiPress = emitGpui(irs.press);
  assert.match(gpuiPress, /ev: &g::ClickEvent/);
  assert.match(gpuiPress, /p::press_commit_facts\(ev\)/);
  assert.match(gpuiPress, /key: __pui_press_0\.key/);
  for (const [fact, field] of [
    ['altKey', 'alt_key'],
    ['ctrlKey', 'ctrl_key'],
    ['metaKey', 'meta_key'],
    ['shiftKey', 'shift_key'],
  ])
    assert.match(gpuiPress, new RegExp(`${fact}: __pui_press_0\\.${field}`), fact);
});

test('a single-line control rejects the options of a multiline one', () => {
  const invalid = createParts([], {
    'base/form-invalid': `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'form-invalid',
  setup(def) {
    def.native.textControl({ lineMode: 'single', rows: 4 });
    return (r) => r.nativeControl();
  },
});`,
  });
  assert.throws(
    () => invalid('base/form-invalid'),
    /rows, cols, and wrap require lineMode \\?"multiline\\?"/
  );
});

// happy-dom keeps some of these as properties only.
const facts = (el, names) =>
  Object.fromEntries(names.map((name) => [name, el.getAttribute(name) ?? el[name]]));

for (const target of Object.keys(webEmitters)) {
  const mountPart = (name, props = {}) =>
    mount(target, { name: 'Part', use: loadCompiled(target, irs[name]).Part, props });

  test(`${target}: every form module type-checks`, () => {
    for (const ir of Object.values(irs)) typecheckNativeModule(webEmitters[target](ir), target);
  });

  test(`${target}: a single-line control takes its options, resets and names its label`, async () => {
    const props = {
      defaultValue: 'seed',
      placeholder: 'Search',
      required: true,
      autoComplete: 'off',
      minLength: 2,
      maxLength: 40,
      name: 'query',
      controlInputMode: 'search',
      controlEnterKeyHint: 'search',
      labelledBy: '  lbl-1   lbl-2 ',
      describedBy: 'help-1',
      instanceAssociations: Object.freeze({ controlLabel: createControlLabelRef() }),
    };
    const mounted = await mountPart('single', props);
    const input = mounted.host.querySelector('input');
    assert.equal(input.value, 'seed');
    assert.equal(input.required, true);
    const given = {
      placeholder: 'Search',
      autocomplete: 'off',
      minlength: '2',
      maxlength: '40',
      name: 'query',
      inputmode: 'search',
      enterKeyHint: 'search',
      'aria-labelledby': 'lbl-1 lbl-2',
      'aria-describedby': 'help-1',
    };
    assert.deepEqual(facts(input, Object.keys(given)), given);
    await mounted.setProps({ ...props, labelledBy: '   ' });
    assert.equal(input.hasAttribute('aria-labelledby'), false, 'white space names nothing');

    const { resetValue } = mounted.handle('Part');
    const reset = (...args) => resetValue.apply(mounted.handle('Part'), args);
    input.value = 'dirty';
    assert.equal(reset(), true);
    assert.equal(input.value, 'seed');
    assert.equal(reset('explicit\r\nline'), true);
    assert.equal(input.value, 'explicitline');

    const select = (...args) => mounted.handle('Part').select(...args);
    const range = () => [input.selectionStart, input.selectionEnd, input.selectionDirection];
    assert.equal(select(8, 2), true);
    assert.deepEqual(range(), [2, 8, 'backward']);
    for (const invalid of [
      [-1, 2],
      [0.5, 2],
      [0, NaN],
    ])
      assert.equal(select(...invalid), false);
    assert.deepEqual(range(), [2, 8, 'backward'], 'a refused range changes nothing');
    assert.equal(select(0, 99), true);
    assert.deepEqual(range(), [0, 12, 'forward']);
    input.dispatchEvent(new window.Event('compositionstart', { bubbles: true }));
    assert.equal(select(1, 1), false, 'a composition keeps its caret');
    input.dispatchEvent(new window.Event('compositionend', { bubbles: true }));
    await mounted.dispose();
  });

  test(`${target}: a projected editor remains controlled across empty values, composition and reset`, async () => {
    const mounted = await mountPart('projected');
    try {
      const editor = mounted.host.querySelector('textarea');
      assert.equal(editor.value, '');
      await mounted.setProps({ display: 'owner' });
      assert.equal(editor.value, 'owner');
      editor.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true }));
      editor.value = '候';
      await mounted.setProps({ display: 'next' });
      assert.equal(editor.value, '候');
      editor.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true }));
      await Promise.resolve();
      assert.equal(editor.value, 'next');
      await mounted.setProps({ display: '' });
      editor.value = 'candidate';
      assert.equal(mounted.handle('Part').resetValue('attempt'), false);
      assert.equal(editor.value, '');
    } finally {
      await mounted.dispose();
    }
  });

  test(`${target}: a controlled value stays with its owner on reset`, async () => {
    const mounted = await mountPart('single', { value: 'owner' });
    const input = mounted.host.querySelector('input');
    input.value = 'candidate';
    assert.equal(mounted.handle('Part').resetValue('attempt'), false);
    assert.equal(input.value, 'owner');
    await mounted.dispose();
  });

  test(`${target}: a multiline control takes its size and resets`, async () => {
    const mounted = await mountPart('multiline', {
      defaultValue: 'line1\nline2',
      rows: 5,
      cols: 32,
      wrap: 'hard',
      required: true,
    });
    const area = mounted.host.querySelector('textarea');
    assert.equal(area.value, 'line1\nline2');
    assert.equal(area.required, true);
    assert.deepEqual(facts(area, ['rows', 'cols', 'wrap']), {
      rows: '5',
      cols: '32',
      wrap: 'hard',
    });
    area.value = 'edited';
    assert.equal(mounted.handle('Part').resetValue(), true);
    assert.equal(area.value, 'line1\nline2');
    await mounted.dispose();
  });

  test(`${target}: a press action reads the key and modifiers`, async () => {
    const mounted = await mountPart('press');
    const button = mounted.host.querySelector('button');
    const seen = () => {
      const { commits, lastKey, lastShift } = mounted.handle('Part');
      return { commits, lastKey, lastShift };
    };
    const key = (init) =>
      mounted.run(() => {
        for (const type of ['keydown', 'keyup'])
          button.dispatchEvent(new window.KeyboardEvent(type, { bubbles: true, ...init }));
      });
    await key({ key: 'Enter' });
    assert.equal(seen().commits, 0, 'the action refuses Enter');
    await key({ key: ' ', shiftKey: true });
    assert.deepEqual(seen(), { commits: 1, lastKey: ' ', lastShift: true });
    await key({ key: ' ', ctrlKey: true });
    assert.equal(seen().commits, 1, 'the action refuses Ctrl');
    await mounted.run(() =>
      button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 0 }))
    );
    assert.deepEqual(seen(), { commits: 2, lastKey: '', lastShift: false });
    await mounted.dispose();
  });

  test(`${target}: a string list has a default, a fallback and an owner`, async () => {
    const mounted = await mountPart('list');
    const seen = () => {
      const { defaults, fallbackList, hasControlled, active } = mounted.handle('Part');
      return [[...defaults], [...fallbackList], hasControlled, [...active]];
    };
    assert.deepEqual(seen(), [['a', 'b'], ['seed', 'two words'], false, ['seed', 'two words']]);
    await mounted.setProps({ fallbackList: ['next'] });
    assert.deepEqual(seen(), [['a', 'b'], ['next'], false, ['next']]);
    await mounted.setProps({ fallbackList: [123] });
    assert.deepEqual(seen()[1], ['next'], 'an invalid list keeps the last valid one');
    await mounted.setProps({ controlled: ['owner'] });
    assert.deepEqual(seen().slice(2), [true, ['owner']]);
    await mounted.dispose();
  });
}
