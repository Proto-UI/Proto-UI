import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as core from '@proto.ui/core';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { createControlLabelRef } from '../src/support/control-label.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'MouseEvent',
  'PointerEvent',
  'KeyboardEvent',
  'FocusEvent',
  'CustomEvent',
  'InputEvent',
  'CompositionEvent',
  'Node',
  'navigator',
  'MutationObserver',
  'ResizeObserver',
  'DOMRect',
  'getComputedStyle',
  'customElements',
]) {
  if (name in window || name === 'window') {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () =>
  new Promise((resolve) => setTimeout(resolve, 0)).then(
    () => new Promise((resolve) => setImmediate(resolve))
  );

function produceSource(fileName, source, publicName, exportName = 'default') {
  const virtualFile = path.resolve(repoRoot, fileName);
  const program = createProtoProgram({
    rootNames: [virtualFile],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [virtualFile]: source },
  });
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `${publicName}: analysis diagnostics ${JSON.stringify(analysis.diagnostics)}`
  );
  const produced = produceComponentIR(program, {
    fileName: virtualFile,
    publicName,
    exportName,
  });
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function produceFile(fileName, publicName, exportName = 'default') {
  const resolved = path.resolve(repoRoot, fileName);
  const program = createProtoProgram({
    rootNames: [resolved],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  const entryDiagnostics = analysis.diagnostics.filter(
    (d) => !d.location?.file || path.resolve(d.location.file) === resolved
  );
  assert.deepEqual(
    entryDiagnostics,
    [],
    `${publicName}: entry diagnostics ${JSON.stringify(entryDiagnostics)}`
  );
  const produced = produceComponentIR(program, {
    fileName: resolved,
    publicName,
    exportName,
  });
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function assertFailsClosed(emitFn, targetName, component, label) {
  assert.throws(
    () => emitFn(component),
    (err) => {
      assert.ok(
        err instanceof ComponentIRDiagnostic,
        `[${label}:${targetName}] Expected ComponentIRDiagnostic, got ${err}`
      );
      assert.equal(err.category, 'backend-missing', `[${label}:${targetName}] category`);
      return true;
    }
  );
}

function loadGenerated(text, dependencies = {}) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

async function loadAdapterAndCheckboxPrototypes() {
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { checkboxRoot, checkboxIndicator } from './packages/prototypes/base/src/checkbox/index.ts';
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: [
      'react',
      'react-dom',
      '@proto.ui/core',
      '@proto.ui/core/authoring',
      '@proto.ui/core/internal',
    ],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
    '@proto.ui/core': core,
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    (name) => (Object.hasOwn(deps, name) ? deps[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

const SINGLE_LINE_TEXT_CONTROL_SOURCE = `
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  definePrototype,
} from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wave0c2-single-text-control',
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

    return (r) => r.nativeControl();
  },
});
`;

const MULTILINE_TEXT_CONTROL_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wave0c2-multiline-text-control',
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
`;

const STANDALONE_RELATION_SOURCE = `
import { asAccessible, definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wave0c2-standalone-relation',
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
`;

const PRESS_COMMIT_FACTS_SOURCE = `
import { definePrototype, type PressCommitFacts } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wave0c2-press-commit-facts',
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
`;

const STRING_LIST_PROPS_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wave0c2-string-list-props',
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
`;

test('Wave 0C-2 Part 1: textControl options/resetValue, accessible.relation, press.commit facts, and string-list default/optional/fallback lower across all 4 Web targets with honest GPUI/Flutter fail-closed behavior', () => {
  const singleIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-single-text.proto.ts',
    SINGLE_LINE_TEXT_CONTROL_SOURCE,
    'Wave0C2SingleText'
  );
  const multiIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-multi-text.proto.ts',
    MULTILINE_TEXT_CONTROL_SOURCE,
    'Wave0C2MultiText'
  );
  const relIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-relation.proto.ts',
    STANDALONE_RELATION_SOURCE,
    'Wave0C2Relation'
  );
  const pressIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-press-facts.proto.ts',
    PRESS_COMMIT_FACTS_SOURCE,
    'Wave0C2PressFacts'
  );
  const listIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-string-list.proto.ts',
    STRING_LIST_PROPS_SOURCE,
    'Wave0C2StringList'
  );

  for (const [label, ir] of [
    ['singleText', singleIr],
    ['multiText', multiIr],
    ['relation', relIr],
    ['pressFacts', pressIr],
    ['stringList', listIr],
  ]) {
    typecheckNativeModule(emitReact(ir), 'react');
    typecheckNativeModule(emitVue3(ir), 'vue3');
    typecheckNativeModule(emitVue2(ir), 'vue2');
    typecheckNativeModule(emitWebComponents(ir), 'web-components');

    if (label !== 'stringList') {
      assertFailsClosed(emitFlutter, 'flutter', ir, label);
    } else {
      assert.ok(emitFlutter(ir).length > 0, 'stringList lowers cleanly on Flutter');
    }
    if (label !== 'stringList' && label !== 'relation') {
      assertFailsClosed(emitGpui, 'gpui', ir, label);
    }
  }

  // Negative control: rows/cols/wrap rejected on single-line textControl
  const invalidSingleFile = path.resolve(
    repoRoot,
    'packages/compiler/test/virtual/wave0c2-bad-single.proto.ts'
  );
  const badProgram = createProtoProgram({
    rootNames: [invalidSingleFile],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: {
      [invalidSingleFile]: `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'bad-single',
          setup(def) {
            def.native.textControl({ lineMode: 'single', rows: 4 });
            return (r) => r.nativeControl();
          },
        });
      `,
    },
  });
  const badProduced = produceComponentIR(badProgram, {
    fileName: invalidSingleFile,
    publicName: 'BadSingle',
  });
  assert.equal(badProduced.status, 'unavailable');
  assert.match(
    badProduced.diagnostics[0]?.message ?? '',
    /rows, cols, and wrap require lineMode "multiline"/
  );
});

test('Wave 0C-2 Part 1 Live: textControl options + resetValue + control-label + accessible.relation execute live on Web Components', async () => {
  const singleIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-live-single.proto.ts',
    SINGLE_LINE_TEXT_CONTROL_SOURCE,
    'Wave0C2LiveSingle'
  );
  const { Wave0C2LiveSingle } = loadGenerated(emitWebComponents(singleIr));
  const singleTag = 'pui-wave0c2-live-single';
  window.customElements.define(singleTag, Wave0C2LiveSingle);

  const el = window.document.createElement(singleTag);
  const labelRef = createControlLabelRef();
  el.defaultValue = 'seed';
  el.placeholder = 'Search';
  el.required = true;
  el.autoComplete = 'off';
  el.minLength = 2;
  el.maxLength = 40;
  el.name = 'query';
  el.controlInputMode = 'search';
  el.controlEnterKeyHint = 'search';
  el.labelledBy = '  lbl-1   lbl-2 ';
  el.describedBy = 'help-1';
  el.instanceAssociations = { controlLabel: labelRef };
  window.document.body.appendChild(el);
  await flush();

  const input = el.querySelector('input');
  assert.ok(input, 'native <input> rendered');
  assert.equal(input.value, 'seed');
  assert.equal(input.placeholder, 'Search');
  assert.equal(input.required, true);
  assert.equal(input.getAttribute('autocomplete'), 'off');
  assert.equal(input.minLength, 2);
  assert.equal(input.maxLength, 40);
  assert.equal(input.name, 'query');
  assert.equal(input.inputMode, 'search');
  assert.equal(input.enterKeyHint, 'search');
  assert.equal(input.getAttribute('aria-labelledby'), 'lbl-1 lbl-2');
  assert.equal(input.getAttribute('aria-describedby'), 'help-1');

  // Whitespace-only relation withdraws attribute
  el.labelledBy = '   ';
  await flush();
  assert.equal(input.hasAttribute('aria-labelledby'), false);

  // Uncontrolled resetValue() & resetValue('explicit')
  input.value = 'dirty';
  assert.equal(el.resetValue(), true);
  assert.equal(input.value, 'seed');
  assert.equal(el.resetValue('explicit\r\nline'), true);
  assert.equal(input.value, 'explicitline');

  // Controlled resetValue returns false and restores owner value
  const controlledEl = window.document.createElement(singleTag);
  controlledEl.value = 'owner';
  window.document.body.appendChild(controlledEl);
  await flush();
  const controlledInput = controlledEl.querySelector('input');
  controlledInput.value = 'candidate';
  assert.equal(controlledEl.resetValue('attempt'), false);
  assert.equal(controlledInput.value, 'owner');

  // Multiline rows/cols/wrap + resetValue
  const multiIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-live-multi.proto.ts',
    MULTILINE_TEXT_CONTROL_SOURCE,
    'Wave0C2LiveMulti'
  );
  const { Wave0C2LiveMulti } = loadGenerated(emitWebComponents(multiIr));
  const multiTag = 'pui-wave0c2-live-multi';
  window.customElements.define(multiTag, Wave0C2LiveMulti);
  const areaHost = window.document.createElement(multiTag);
  areaHost.defaultValue = 'line1\nline2';
  areaHost.rows = 5;
  areaHost.cols = 32;
  areaHost.wrap = 'hard';
  areaHost.required = true;
  window.document.body.appendChild(areaHost);
  await flush();
  const textarea = areaHost.querySelector('textarea');
  assert.ok(textarea, 'native <textarea> rendered');
  assert.equal(textarea.value, 'line1\nline2');
  assert.equal(Number(textarea.rows), 5);
  assert.equal(Number(textarea.cols), 32);
  assert.equal(textarea.wrap, 'hard');
  assert.equal(textarea.required, true);
  textarea.value = 'edited';
  assert.equal(areaHost.resetValue(), true);
  assert.equal(textarea.value, 'line1\nline2');

  el.remove();
  controlledEl.remove();
  areaHost.remove();
});

test('Wave 0C-2 Part 1 Live: press.commit key/modifier facts and string-list default/optional/fallback execute live on Web Components & React', async () => {
  // 1. press.commit facts on Web Components
  const pressIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-live-press.proto.ts',
    PRESS_COMMIT_FACTS_SOURCE,
    'Wave0C2LivePress'
  );
  const { Wave0C2LivePress } = loadGenerated(emitWebComponents(pressIr));
  const pressTag = 'pui-wave0c2-live-press';
  window.customElements.define(pressTag, Wave0C2LivePress);
  const btnHost = window.document.createElement(pressTag);
  window.document.body.appendChild(btnHost);
  await flush();
  const btn = btnHost.querySelector('button');
  assert.ok(btn);

  // Enter suppressed by facts.key === 'Enter'
  btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  btn.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  assert.equal(btnHost.commits, 0);

  // Space accepted with shiftKey fact
  btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', shiftKey: true, bubbles: true }));
  btn.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', shiftKey: true, bubbles: true }));
  assert.equal(btnHost.commits, 1);
  assert.equal(btnHost.lastKey, ' ');
  assert.equal(btnHost.lastShift, true);

  // Ctrl+Space suppressed by facts.ctrlKey
  btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true }));
  btn.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', ctrlKey: true, bubbles: true }));
  assert.equal(btnHost.commits, 1);

  // Pointer click accepted with empty key
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0, shiftKey: false }));
  assert.equal(btnHost.commits, 2);
  assert.equal(btnHost.lastKey, '');
  assert.equal(btnHost.lastShift, false);
  btnHost.remove();

  // 2. string-list default / optional / fallback on Web Components
  const listIr = produceSource(
    'packages/compiler/test/virtual/wave0c2-live-list.proto.ts',
    STRING_LIST_PROPS_SOURCE,
    'Wave0C2LiveList'
  );
  const { Wave0C2LiveList } = loadGenerated(emitWebComponents(listIr));
  const listTag = 'pui-wave0c2-live-list';
  window.customElements.define(listTag, Wave0C2LiveList);
  const listHost = window.document.createElement(listTag);
  window.document.body.appendChild(listHost);
  await flush();
  assert.deepEqual([...listHost.defaults], ['a', 'b']);
  assert.deepEqual([...listHost.fallbackList], ['seed', 'two words']);
  assert.equal(listHost.hasControlled, false);
  assert.deepEqual([...listHost.active], ['seed', 'two words']);

  listHost.fallbackList = ['next'];
  await flush();
  assert.deepEqual([...listHost.fallbackList], ['next']);

  // Invalid value retains previous valid string-list value under empty:'fallback'
  listHost.fallbackList = [123];
  await flush();
  assert.deepEqual([...listHost.fallbackList], ['next']);

  listHost.controlled = ['owner'];
  await flush();
  assert.equal(listHost.hasControlled, true);
  assert.deepEqual([...listHost.active], ['owner']);
  listHost.remove();
});

test('Wave 0C-2 Part 2: Base CheckboxIndicator compiles independently across all 4 Web targets and preserves React Adapter composition parity with 0.3 CheckboxRoot', async () => {
  const indIr = produceFile(
    'packages/prototypes/base/src/checkbox/indicator.proto.ts',
    'CheckboxIndicator'
  );

  typecheckNativeModule(emitReact(indIr), 'react');
  typecheckNativeModule(emitVue3(indIr), 'vue3');
  typecheckNativeModule(emitVue2(indIr), 'vue2');
  typecheckNativeModule(emitWebComponents(indIr), 'web-components');
  assertFailsClosed(emitGpui, 'gpui', indIr, 'BaseCheckboxIndicator');
  assertFailsClosed(emitFlutter, 'flutter', indIr, 'BaseCheckboxIndicator');

  // Verify compiled React module loads cleanly
  const { CheckboxIndicator: CompiledCheckboxIndicator } = loadGenerated(emitReact(indIr), {
    react: React,
  });
  assert.ok(
    CompiledCheckboxIndicator &&
      (typeof CompiledCheckboxIndicator === 'function' ||
        typeof CompiledCheckboxIndicator === 'object')
  );

  // Live React Adapter parity: 0.3 CheckboxRoot + 0.4 CheckboxIndicator composition
  const {
    createReactAdapter,
    checkboxRoot: checkboxRootProto,
    checkboxIndicator: checkboxIndicatorProto,
  } = await loadAdapterAndCheckboxPrototypes();
  const AdaptToReact = createReactAdapter(React);
  const AdaptedCheckboxRoot = AdaptToReact(checkboxRootProto);
  const AdaptedCheckboxIndicator = AdaptToReact(checkboxIndicatorProto);

  const pairHost = window.document.body.appendChild(window.document.createElement('div'));
  const pairRoot = createRoot(pairHost);
  const indRef = React.createRef();
  await act(async () => {
    pairRoot.render(
      React.createElement(
        AdaptedCheckboxRoot,
        { defaultIndeterminate: true },
        React.createElement(AdaptedCheckboxIndicator, { ref: indRef }, '✓')
      )
    );
  });
  const rootEl = pairHost.firstElementChild;
  assert.ok(rootEl);
  assert.equal(rootEl.getAttribute('role'), 'checkbox');
  assert.equal(rootEl.getAttribute('aria-checked'), 'mixed');
  assert.equal(pairHost.textContent, '✓');
  assert.equal(indRef.current?.getExposes?.()?.indeterminate?.get?.(), true);
  assert.equal(indRef.current?.getExposes?.()?.checked?.get?.(), false);

  // Space toggles checked and clears indeterminate -> 0.4 indicator syncs live via CHECKBOX_CONTEXT
  await act(async () => {
    rootEl.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    rootEl.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
  });
  assert.equal(rootEl.getAttribute('aria-checked'), 'true');
  assert.equal(indRef.current?.getExposes?.()?.indeterminate?.get?.(), false);
  assert.equal(indRef.current?.getExposes?.()?.checked?.get?.(), true);

  await act(async () => {
    pairRoot.unmount();
  });
  pairHost.remove();
});
