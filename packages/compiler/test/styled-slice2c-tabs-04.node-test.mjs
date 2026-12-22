import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as core from '@proto.ui/core';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const SLOT_ROOT_ENTRIES = [
  {
    id: 'brutalist/tabs/root.proto.ts',
    family: 'brutalist',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/tabs/root.proto.ts'),
    publicName: 'BrutalistTabsRoot',
    tagName: 'pui-slice2c-brutalist-tabs-root',
    baseTokens: ['flex', 'gap-3', 'text-foreground'],
    verticalTokens: ['flex-row', 'items-start'],
  },
  {
    id: 'duostrap/tabs/root.proto.ts',
    family: 'duostrap',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/tabs/root.proto.ts'),
    publicName: 'DuostrapTabsRoot',
    tagName: 'pui-slice2c-duostrap-tabs-root',
    baseTokens: ['flex', 'min-w-0', 'gap-3', 'text-foreground'],
    verticalTokens: ['flex-row', 'items-start'],
  },
  {
    id: 'liquid-glass/tabs/root.proto.ts',
    family: 'liquid-glass',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/tabs/root.proto.ts'),
    publicName: 'LiquidGlassTabsRoot',
    tagName: 'pui-slice2c-liquid-glass-tabs-root',
    baseTokens: ['flex', 'min-w-0', 'gap-3', 'text-foreground'],
    verticalTokens: ['flex-row', 'items-start'],
  },
  {
    id: 'shadcn/tabs/root.proto.ts',
    family: 'shadcn',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/tabs/root.proto.ts'),
    publicName: 'ShadcnTabsRoot',
    tagName: 'pui-slice2c-shadcn-tabs-root',
    baseTokens: ['flex', 'gap-2'],
    verticalTokens: [],
  },
];

const BRUTALIST_CONTENT_ENTRY = {
  id: 'brutalist/tabs/content.proto.ts',
  fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/tabs/content.proto.ts'),
  publicName: 'BrutalistTabsContent',
};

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

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  const resolvedEntry = path.resolve(fileName);
  const entryDiagnostics = analysis.diagnostics.filter(
    (d) => !d.location?.file || path.resolve(d.location.file) === resolvedEntry
  );
  assert.deepEqual(
    entryDiagnostics,
    [],
    `${publicName}: entry diagnostics ${JSON.stringify(entryDiagnostics)}`
  );
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function produceComposedVirtual(relativeName, source, publicName) {
  const entry = path.resolve(repoRoot, 'packages/prototypes', relativeName);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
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

async function loadAdapterAndPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { default as baseTabsRoot } from './packages/prototypes/base/src/tabs/root.proto.ts';
        export { tabsContent as brutalistTabsContent } from './packages/prototypes/brutalist/src/tabs/index.ts';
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

const classTokens = (el) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort();
const adapterTokens = (el) =>
  (el?.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort();

test('Styled Slice 2C: per-file independent IR & lowering across all 5 zero-collision Tabs prototypes', () => {
  const wcModules = [];

  for (const entry of SLOT_ROOT_ENTRIES) {
    const component = produceSingleFile(entry.fileName, entry.publicName);
    const wcCode = emitWebComponents(component);
    assert.ok(wcCode.length > 0, `${entry.id}: web-components emitted code`);
    assert.match(wcCode, /syncHostClasses/, `${entry.id}: WC uses bare-slot host class sync`);
    wcModules.push(wcCode);

    // Slot-root style-rule is honestly WC-only; React/Vue3/Vue2/GPUI/Flutter fail closed.
    assertFailsClosed(emitReact, 'react', component, entry.id);
    assertFailsClosed(emitVue3, 'vue3', component, entry.id);
    assertFailsClosed(emitVue2, 'vue2', component, entry.id);
    assertFailsClosed(emitGpui, 'gpui', component, entry.id);
    assertFailsClosed(emitFlutter, 'flutter', component, entry.id);
  }
  typecheckNativeModule(wcModules, 'web-components');

  // BrutalistTabsContent (element root): lowers on React/Vue3/Vue2, fails closed on WC (hidden) & GPUI/Flutter.
  const contentIr = produceSingleFile(
    BRUTALIST_CONTENT_ENTRY.fileName,
    BRUTALIST_CONTENT_ENTRY.publicName
  );
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const code = emit(contentIr);
    assert.ok(code.length > 0, `${BRUTALIST_CONTENT_ENTRY.id}: ${target} emitted code`);
    typecheckNativeModule([code], target);
  }
  assert.throws(
    () => emitWebComponents(contentIr),
    (err) =>
      err instanceof ComponentIRDiagnostic &&
      err.code === 'host-name' &&
      err.category === 'backend-missing' &&
      err.message.includes('hidden'),
    `${BRUTALIST_CONTENT_ENTRY.id}: WC must fail closed on hidden collision`
  );
  assertFailsClosed(emitGpui, 'gpui', contentIr, BRUTALIST_CONTENT_ENTRY.id);
  assertFailsClosed(emitFlutter, 'flutter', contentIr, BRUTALIST_CONTENT_ENTRY.id);
});

test('Styled Slice 2C: compiled Web Components TabsRoot preserves direct light-DOM parent and orientation classes across all 4 families', async () => {
  for (const entry of SLOT_ROOT_ENTRIES) {
    const component = produceSingleFile(entry.fileName, entry.publicName);
    const exportsObj = loadGenerated(emitWebComponents(component));
    const Ctor = exportsObj[entry.publicName];
    assert.ok(Ctor, `${entry.id}: exported custom element class`);
    window.customElements.define(entry.tagName, Ctor);

    const host = window.document.body.appendChild(window.document.createElement('main'));
    const rootEl = window.document.createElement(entry.tagName);
    const listChild = window.document.createElement('div');
    listChild.textContent = 'List';
    rootEl.append(listChild);
    host.append(rootEl);
    await flush();

    try {
      // Bare r.slot() guarantees direct light-DOM parentNode === rootEl (no extra wrapper div).
      assert.equal(listChild.parentNode, rootEl, `${entry.id}: direct light-DOM child`);
      assert.equal(rootEl.getAttribute('role'), 'group', `${entry.id}: role=group on host`);

      const initialTokens = new Set(classTokens(rootEl));
      for (const token of entry.baseTokens) {
        assert.ok(initialTokens.has(token), `${entry.id}: initial token ${token}`);
      }
      assert.ok(initialTokens.has('flex-col'), `${entry.id}: horizontal -> flex-col`);

      rootEl.orientation = 'vertical';
      await flush();
      const verticalTokens = new Set(classTokens(rootEl));
      assert.ok(!verticalTokens.has('flex-col'), `${entry.id}: vertical removes flex-col`);
      for (const token of entry.verticalTokens) {
        assert.ok(verticalTokens.has(token), `${entry.id}: vertical token ${token}`);
      }
    } finally {
      host.remove();
      await flush();
    }
  }
});

test('Styled Slice 2C: BrutalistTabsContent executes on React/Vue3/Vue2 and matches React Adapter exact token & attribute parity', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const Vue3 = require('vue');
  const Vue2 = require('vue2');
  const loaded = await loadAdapterAndPrototypes();
  const adapt = loaded.createReactAdapter(React);

  const ir = produceComposedVirtual(
    'brutalist/src/tabs/__verify_slice2c_content.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      import BaseRoot from '../../../base/src/tabs/root.proto';
      import Content from './content.proto';
      export default definePrototype({
        name: 'brutalist-tabs-content-shell',
        setup() {
          return (r) => r.el('div', {}, [
            r.child(BaseRoot, { key: 'root', props: {} }),
            r.child(Content, { key: 'content', props: {} }),
          ]);
        },
      });
    `,
    'BrutalistTabsContentShell'
  );

  // React Adapter vs Compiled React parity (both active and hidden panels)
  {
    const ABaseRoot = adapt(loaded.baseTabsRoot);
    const AContent = adapt(loaded.brutalistTabsContent);
    const { BaseRoot: CRoot, Content: CContent } = loadGenerated(emitReact(ir));
    assert.ok(CRoot && CContent, 'react exported BaseRoot and Content');

    const adapterHost = window.document.body.appendChild(window.document.createElement('div'));
    const compiledHost = window.document.body.appendChild(window.document.createElement('div'));
    const adapterRoot = createRoot(adapterHost);
    const compiledRoot = createRoot(compiledHost);
    try {
      await React.act(async () => {
        adapterRoot.render(
          React.createElement(
            ABaseRoot,
            { defaultValue: 'a' },
            React.createElement(AContent, { value: 'a', keepMounted: true }, 'Panel A'),
            React.createElement(AContent, { value: 'b', keepMounted: true }, 'Panel B')
          )
        );
        compiledRoot.render(
          React.createElement(
            CRoot,
            { defaultValue: 'a' },
            React.createElement(CContent, { value: 'a', keepMounted: true }, 'Panel A'),
            React.createElement(CContent, { value: 'b', keepMounted: true }, 'Panel B')
          )
        );
        await flush();
      });

      const aPanels = [...adapterHost.querySelectorAll('[role="tabpanel"]')];
      const cPanels = [...compiledHost.querySelectorAll('[role="tabpanel"]')];
      assert.equal(aPanels.length, 2, 'adapter renders 2 tabpanels');
      assert.equal(cPanels.length, 2, 'compiled renders 2 tabpanels');

      for (const [idx, label] of [
        [0, 'active'],
        [1, 'hidden'],
      ]) {
        assert.deepEqual(
          classTokens(cPanels[idx]),
          adapterTokens(aPanels[idx]),
          `brutalist tabs content ${label} token parity`
        );
        assert.equal(
          cPanels[idx].getAttribute('aria-hidden'),
          aPanels[idx].getAttribute('aria-hidden'),
          `brutalist tabs content ${label} aria-hidden parity`
        );
      }
      assert.ok(!new Set(classTokens(cPanels[0])).has('hidden'), 'active panel visible');
      assert.ok(new Set(classTokens(cPanels[1])).has('hidden'), 'inactive panel hidden');
    } finally {
      await React.act(async () => {
        adapterRoot.unmount();
        compiledRoot.unmount();
      });
      adapterHost.remove();
      compiledHost.remove();
    }
  }

  // Vue 3 live execution
  {
    const { BaseRoot: CRoot, Content: CContent } = loadGenerated(emitVue3(ir), { vue: Vue3 });
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const app = Vue3.createApp({
      render: () =>
        Vue3.h(CRoot, { defaultValue: 'a' }, () => [
          Vue3.h(CContent, { value: 'a', keepMounted: true }, () => 'Panel A'),
          Vue3.h(CContent, { value: 'b', keepMounted: true }, () => 'Panel B'),
        ]),
    });
    app.mount(host);
    await Vue3.nextTick();
    await flush();
    try {
      const panels = [...host.querySelectorAll('[role="tabpanel"]')];
      assert.equal(panels.length, 2, 'vue3 renders 2 tabpanels');
      assert.ok(new Set(classTokens(panels[0])).has('min-h-28'), 'vue3 active panel tokens');
      assert.ok(!new Set(classTokens(panels[0])).has('hidden'), 'vue3 active panel shown');
      assert.ok(new Set(classTokens(panels[1])).has('hidden'), 'vue3 inactive panel hidden');
    } finally {
      app.unmount();
      host.remove();
    }
  }

  // Vue 2 live execution
  {
    const { BaseRoot: CRoot, Content: CContent } = loadGenerated(emitVue2(ir), { vue: Vue2 });
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const vm = new Vue2({
      render(h) {
        return h(CRoot, { props: { defaultValue: 'a' } }, [
          h(CContent, { props: { value: 'a', keepMounted: true } }, ['Panel A']),
          h(CContent, { props: { value: 'b', keepMounted: true } }, ['Panel B']),
        ]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue2.nextTick();
    await flush();
    try {
      const panels = [...vm.$el.querySelectorAll('[role="tabpanel"]')];
      assert.equal(panels.length, 2, 'vue2 renders 2 tabpanels');
      assert.ok(new Set(classTokens(panels[0])).has('min-h-28'), 'vue2 active panel tokens');
      assert.ok(!new Set(classTokens(panels[0])).has('hidden'), 'vue2 active panel shown');
      assert.ok(new Set(classTokens(panels[1])).has('hidden'), 'vue2 inactive panel hidden');
    } finally {
      vm.$destroy();
      host.remove();
    }
  }
});
