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

const SLICE2A_ENTRIES = [
  // Shadcn Collapsible (3/3)
  {
    id: 'shadcn/collapsible/root.proto.ts',
    family: 'shadcn',
    group: 'collapsible',
    part: 'root',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/collapsible/root.proto.ts'),
    publicName: 'ShadcnCollapsibleRoot',
    wcMemberCollision: null,
  },
  {
    id: 'shadcn/collapsible/trigger.proto.ts',
    family: 'shadcn',
    group: 'collapsible',
    part: 'trigger',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/collapsible/trigger.proto.ts'),
    publicName: 'ShadcnCollapsibleTrigger',
    wcMemberCollision: null,
  },
  {
    id: 'shadcn/collapsible/content.proto.ts',
    family: 'shadcn',
    group: 'collapsible',
    part: 'content',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/collapsible/content.proto.ts'),
    publicName: 'ShadcnCollapsibleContent',
    wcMemberCollision: 'hidden',
  },
  // Brutalist Collapsible (3/3)
  {
    id: 'brutalist/collapsible/root.proto.ts',
    family: 'brutalist',
    group: 'collapsible',
    part: 'root',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/collapsible/root.proto.ts'),
    publicName: 'BrutalistCollapsibleRoot',
    wcMemberCollision: null,
  },
  {
    id: 'brutalist/collapsible/trigger.proto.ts',
    family: 'brutalist',
    group: 'collapsible',
    part: 'trigger',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/brutalist/src/collapsible/trigger.proto.ts'
    ),
    publicName: 'BrutalistCollapsibleTrigger',
    wcMemberCollision: null,
  },
  {
    id: 'brutalist/collapsible/content.proto.ts',
    family: 'brutalist',
    group: 'collapsible',
    part: 'content',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/brutalist/src/collapsible/content.proto.ts'
    ),
    publicName: 'BrutalistCollapsibleContent',
    wcMemberCollision: 'hidden',
  },
  // Duostrap Collapsible (2/3; content deferred pending 0.4 asTransition + style.presence)
  {
    id: 'duostrap/collapsible/root.proto.ts',
    family: 'duostrap',
    group: 'collapsible',
    part: 'root',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/collapsible/root.proto.ts'),
    publicName: 'DuostrapCollapsibleRoot',
    wcMemberCollision: null,
  },
  {
    id: 'duostrap/collapsible/trigger.proto.ts',
    family: 'duostrap',
    group: 'collapsible',
    part: 'trigger',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/duostrap/src/collapsible/trigger.proto.ts'
    ),
    publicName: 'DuostrapCollapsibleTrigger',
    wcMemberCollision: null,
  },
  // Liquid Glass Collapsible (3/3)
  {
    id: 'liquid-glass/collapsible/root.proto.ts',
    family: 'liquid-glass',
    group: 'collapsible',
    part: 'root',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/collapsible/root.proto.ts'
    ),
    publicName: 'LiquidGlassCollapsibleRoot',
    wcMemberCollision: null,
  },
  {
    id: 'liquid-glass/collapsible/trigger.proto.ts',
    family: 'liquid-glass',
    group: 'collapsible',
    part: 'trigger',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/collapsible/trigger.proto.ts'
    ),
    publicName: 'LiquidGlassCollapsibleTrigger',
    wcMemberCollision: null,
  },
  {
    id: 'liquid-glass/collapsible/content.proto.ts',
    family: 'liquid-glass',
    group: 'collapsible',
    part: 'content',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/collapsible/content.proto.ts'
    ),
    publicName: 'LiquidGlassCollapsibleContent',
    wcMemberCollision: 'hidden',
  },
  // Styled Tabs clean zero-regression parts (6)
  {
    id: 'duostrap/tabs/content.proto.ts',
    family: 'duostrap',
    group: 'tabs',
    part: 'content',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/tabs/content.proto.ts'),
    publicName: 'DuostrapTabsContent',
    wcMemberCollision: 'hidden',
  },
  {
    id: 'duostrap/tabs/indicator.proto.ts',
    family: 'duostrap',
    group: 'tabs',
    part: 'indicator',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/tabs/indicator.proto.ts'),
    publicName: 'DuostrapTabsIndicator',
    wcMemberCollision: null,
  },
  {
    id: 'liquid-glass/tabs/content.proto.ts',
    family: 'liquid-glass',
    group: 'tabs',
    part: 'content',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/tabs/content.proto.ts'),
    publicName: 'LiquidGlassTabsContent',
    wcMemberCollision: 'hidden',
  },
  {
    id: 'liquid-glass/tabs/indicator.proto.ts',
    family: 'liquid-glass',
    group: 'tabs',
    part: 'indicator',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/tabs/indicator.proto.ts'
    ),
    publicName: 'LiquidGlassTabsIndicator',
    wcMemberCollision: null,
  },
  {
    id: 'shadcn/tabs/content.proto.ts',
    family: 'shadcn',
    group: 'tabs',
    part: 'content',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/tabs/content.proto.ts'),
    publicName: 'ShadcnTabsContent',
    wcMemberCollision: 'hidden',
  },
  {
    id: 'shadcn/tabs/indicator.proto.ts',
    family: 'shadcn',
    group: 'tabs',
    part: 'indicator',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/tabs/indicator.proto.ts'),
    publicName: 'ShadcnTabsIndicator',
    wcMemberCollision: null,
  },
];

async function loadAdapterAndPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export {
          collapsibleRoot as shadcnCollapsibleRoot,
          collapsibleTrigger as shadcnCollapsibleTrigger,
          collapsibleContent as shadcnCollapsibleContent,
        } from './packages/prototypes/shadcn/src/collapsible/index.ts';
        export {
          collapsibleRoot as brutalistCollapsibleRoot,
          collapsibleTrigger as brutalistCollapsibleTrigger,
          collapsibleContent as brutalistCollapsibleContent,
        } from './packages/prototypes/brutalist/src/collapsible/index.ts';
        export {
          collapsibleRoot as duostrapCollapsibleRoot,
          collapsibleTrigger as duostrapCollapsibleTrigger,
        } from './packages/prototypes/duostrap/src/collapsible/index.ts';
        export {
          collapsibleRoot as liquidGlassCollapsibleRoot,
          collapsibleTrigger as liquidGlassCollapsibleTrigger,
          collapsibleContent as liquidGlassCollapsibleContent,
        } from './packages/prototypes/liquid-glass/src/collapsible/index.ts';
        export { default as baseTabsRoot } from './packages/prototypes/base/src/tabs/root.proto.ts';
        export {
          tabsContent as duostrapTabsContent,
          tabsIndicator as duostrapTabsIndicator,
        } from './packages/prototypes/duostrap/src/tabs/index.ts';
        export {
          tabsContent as liquidGlassTabsContent,
          tabsIndicator as liquidGlassTabsIndicator,
        } from './packages/prototypes/liquid-glass/src/tabs/index.ts';
        export {
          tabsContent as shadcnTabsContent,
          tabsIndicator as shadcnTabsIndicator,
        } from './packages/prototypes/shadcn/src/tabs/index.ts';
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

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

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

function assertNativeFailsClosed(emitFn, targetName, component, label) {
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

function createManualPreferenceSource(initial = {}) {
  const values = { ...initial };
  const listeners = new Set();
  return {
    get(key) {
      return Object.hasOwn(values, key) ? values[key] : 'unknown';
    },
    subscribe(_keys, invalidate, signal) {
      if (signal?.aborted) return () => {};
      listeners.add(invalidate);
      const off = () => {
        listeners.delete(invalidate);
        signal?.removeEventListener('abort', off);
      };
      signal?.addEventListener('abort', off, { once: true });
      return off;
    },
    set(key, value) {
      values[key] = value;
      for (const listener of [...listeners]) listener();
    },
  };
}

function createMockMaterialProvider() {
  const committed = [];
  let released = 0;
  return {
    committed,
    get released() {
      return released;
    },
    facts: {
      supportedBackends: ['web-gpu'],
      capabilities: {
        'liquid-glass': {
          variants: ['regular'],
          tints: ['style-fill'],
          deformations: ['press'],
        },
      },
      profiles: { 'liquid-glass': ['default'] },
    },
    sourceFacts() {
      return { available: true, kind: 'in-app-backdrop', quality: 'live' };
    },
    commit(frame) {
      committed.push(frame);
    },
    release() {
      released += 1;
    },
  };
}

function dispatchClick(el) {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  el.dispatchEvent(
    new Ctor('pointerdown', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
    })
  );
  el.dispatchEvent(
    new Ctor('pointerup', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
    })
  );
  el.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      composed: true,
      button: 0,
      detail: 1,
    })
  );
}

const classTokens = (el) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort();
const adapterTokens = (el) =>
  (el?.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort();

test('Styled Slice 2A: per-file independent program verification across all 17 prototypes (4-Web strict typecheck + honest WC/GPUI/Flutter status)', () => {
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const entry of SLICE2A_ENTRIES) {
    const component = produceSingleFile(entry.fileName, entry.publicName);

    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      if (target === 'web-components' && entry.wcMemberCollision) {
        assert.throws(
          () => emit(component),
          (err) =>
            err instanceof ComponentIRDiagnostic &&
            err.code === 'host-name' &&
            err.category === 'backend-missing' &&
            err.message.includes(entry.wcMemberCollision),
          `${entry.id}: expected WC host-name fail-closed diagnostic for ${entry.wcMemberCollision}`
        );
      } else {
        const code = emit(component);
        assert.ok(code.length > 0, `${entry.id}: ${target} emitted code`);
        modulesByTarget[target].push(code);
      }
    }

    assertNativeFailsClosed(emitGpui, 'gpui', component, entry.id);
    assertNativeFailsClosed(emitFlutter, 'flutter', component, entry.id);
  }

  for (const [target, modules] of Object.entries(modulesByTarget)) {
    const expectedCount =
      target === 'web-components'
        ? SLICE2A_ENTRIES.filter((item) => !item.wcMemberCollision).length
        : SLICE2A_ENTRIES.length;
    assert.equal(modules.length, expectedCount, `${target} lowered count`);
    typecheckNativeModule(modules, target);
  }
});

test('Styled Slice 2A: composed Collapsible executes natively across Shadcn, Brutalist, Liquid Glass & Duostrap on React, Vue 3, Vue 2 & Web Components', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const Vue3 = require('vue');
  const Vue2 = require('vue2');

  const FULL_FAMILIES = [
    {
      family: 'shadcn',
      virtualFile: 'shadcn/src/collapsible/__verify_composed.proto.ts',
      publicName: 'ShadcnCollapsibleShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'shadcn-collapsible-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      rootProps: { defaultOpen: false, styleProfile: 'lyra' },
      expectedTriggerToken: 'rounded-none',
      expectedContentToken: 'rounded-none',
    },
    {
      family: 'brutalist',
      virtualFile: 'brutalist/src/collapsible/__verify_composed.proto.ts',
      publicName: 'BrutalistCollapsibleShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'brutalist-collapsible-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      rootProps: { defaultOpen: false },
      expectedTriggerToken: 'bg-main',
      expectedContentToken: 'bg-secondary-background',
    },
    {
      family: 'liquid-glass',
      virtualFile: 'liquid-glass/src/collapsible/__verify_composed.proto.ts',
      publicName: 'LiquidGlassCollapsibleShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'liquid-glass-collapsible-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      rootProps: { defaultOpen: false },
      expectedTriggerToken: 'rounded-xl',
      expectedContentToken: 'bg-secondary',
    },
  ];

  const resolveParts = (exportsObj) => {
    const entries = Object.entries(exportsObj);
    const find = (re) => entries.find(([k]) => re.test(k))?.[1];
    return {
      Root: exportsObj.Root ?? find(/Root$/i),
      Trigger: exportsObj.Trigger ?? find(/Trigger$/i),
      Content: exportsObj.Content ?? find(/Content$/i),
    };
  };

  for (const spec of FULL_FAMILIES) {
    const ir = produceComposedVirtual(spec.virtualFile, spec.source, spec.publicName);

    // React
    {
      const reactCode = emitReact(ir);
      if (spec.family === 'liquid-glass') {
        assert.match(reactCode, /intent:\s*"liquid-glass"/, 'liquid-glass preserves V2 intent');
        assert.match(reactCode, /tint:\s*"style-fill"/, 'liquid-glass preserves prominent tint');
        assert.match(reactCode, /phase:\s*"pressed"/, 'liquid-glass preserves press deformation');
        assert.match(
          reactCode,
          /kind:\s*"in-app-backdrop"/,
          'liquid-glass preserves backdrop source'
        );
      }
      const { Root, Trigger, Content } = resolveParts(loadGenerated(reactCode));
      assert.ok(Root && Trigger && Content, `${spec.family} react exported parts`);
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const root = createRoot(host);
      const events = [];
      const materialProvider = spec.family === 'liquid-glass' ? createMockMaterialProvider() : null;
      const prefSource =
        spec.family === 'brutalist'
          ? createManualPreferenceSource({ 'preference.colorScheme': 'dark' })
          : spec.family === 'liquid-glass'
            ? createManualPreferenceSource({
                'preference.reducedMotion': 'no-preference',
                'preference.reducedTransparency': 'no-preference',
                'preference.contrast': 'no-preference',
                'preference.forcedColors': 'none',
              })
            : createManualPreferenceSource({ 'preference.reducedMotion': 'reduce' });
      const triggerProps = {
        preferenceSource: prefSource,
        ...(materialProvider ? { materialProvider } : {}),
      };
      const contentProps = { keepMounted: true, preferenceSource: prefSource };
      try {
        await React.act(async () => {
          root.render(
            React.createElement(
              Root,
              { ...spec.rootProps, onOpenChange: (p) => events.push(p.open) },
              React.createElement(Trigger, triggerProps, 'Toggle'),
              React.createElement(Content, contentProps, 'Body')
            )
          );
          await flush();
        });
        const trigger = host.querySelector('[role="button"]');
        const content = trigger?.nextElementSibling;
        assert.ok(trigger, `${spec.family} react trigger`);
        assert.ok(content, `${spec.family} react content`);
        assert.equal(trigger.getAttribute('aria-expanded'), 'false', `${spec.family} react closed`);
        assert.ok(
          new Set(classTokens(trigger)).has(spec.expectedTriggerToken),
          `${spec.family} react trigger token`
        );
        assert.ok(new Set(classTokens(content)).has('hidden'), `${spec.family} react hidden`);
        if (spec.family === 'brutalist') {
          assert.ok(
            new Set(classTokens(trigger)).has('border-foreground'),
            'brutalist react dark colorScheme border-foreground'
          );
        }
        if (spec.family === 'shadcn') {
          assert.ok(
            new Set(classTokens(content)).has('animate-none'),
            'shadcn react reducedMotion=reduce -> animate-none'
          );
        }
        if (spec.family === 'liquid-glass') {
          assert.ok(
            !new Set(classTokens(trigger)).has('backdrop-blur'),
            'liquid-glass react never degrades to CSS backdrop-blur'
          );
          assert.ok(
            new Set(classTokens(trigger)).has('bg-secondary'),
            'liquid-glass react preserves opaque fallback bg-secondary'
          );
        }

        await React.act(async () => {
          dispatchClick(trigger);
          await flush();
        });
        assert.deepEqual(events, [true], `${spec.family} react openChange`);
        assert.equal(
          trigger.getAttribute('aria-expanded'),
          'true',
          `${spec.family} react expanded`
        );
        assert.ok(!new Set(classTokens(content)).has('hidden'), `${spec.family} react shown`);
        assert.ok(
          new Set(classTokens(content)).has(spec.expectedContentToken),
          `${spec.family} react content token`
        );
      } finally {
        await React.act(async () => root.unmount());
        host.remove();
      }
    }

    // Vue 3
    {
      const { Root, Trigger, Content } = resolveParts(loadGenerated(emitVue3(ir), { vue: Vue3 }));
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const app = Vue3.createApp({
        render: () =>
          Vue3.h(Root, spec.rootProps, () => [
            Vue3.h(Trigger, {}, () => 'Toggle'),
            Vue3.h(Content, { keepMounted: true }, () => 'Body'),
          ]),
      });
      app.mount(host);
      await Vue3.nextTick();
      await flush();
      try {
        const trigger = host.querySelector('[role="button"]');
        assert.equal(trigger.getAttribute('aria-expanded'), 'false', `${spec.family} vue3 closed`);
        dispatchClick(trigger);
        await Vue3.nextTick();
        await flush();
        assert.equal(trigger.getAttribute('aria-expanded'), 'true', `${spec.family} vue3 open`);
      } finally {
        app.unmount();
        host.remove();
      }
    }

    // Vue 2
    {
      const { Root, Trigger, Content } = resolveParts(loadGenerated(emitVue2(ir), { vue: Vue2 }));
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const vm = new Vue2({
        render(h) {
          return h(Root, { props: spec.rootProps }, [
            h(Trigger, {}, ['Toggle']),
            h(Content, { props: { keepMounted: true } }, ['Body']),
          ]);
        },
      }).$mount(host.appendChild(window.document.createElement('div')));
      await Vue2.nextTick();
      await flush();
      try {
        const trigger = vm.$el.querySelector('[role="button"]');
        assert.equal(trigger.getAttribute('aria-expanded'), 'false', `${spec.family} vue2 closed`);
        dispatchClick(trigger);
        await Vue2.nextTick();
        await flush();
        assert.equal(trigger.getAttribute('aria-expanded'), 'true', `${spec.family} vue2 open`);
      } finally {
        vm.$destroy();
        host.remove();
      }
    }
  }

  // Web Components: Duostrap CollapsibleRoot + CollapsibleTrigger composed with dark preference
  {
    const duoIr = produceComposedVirtual(
      'duostrap/src/collapsible/__verify_composed.proto.ts',
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        export default definePrototype({
          name: 'duostrap-collapsible-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
            ]);
          },
        });
      `,
      'DuostrapCollapsibleShell'
    );
    const { Root, Trigger } = resolveParts(loadGenerated(emitWebComponents(duoIr)));
    const rootTag = 'pui-slice2a-duo-collapsible-root-wc';
    const trigTag = 'pui-slice2a-duo-collapsible-trig-wc';
    window.customElements.define(rootTag, Root);
    window.customElements.define(trigTag, Trigger);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const prefSource = createManualPreferenceSource({ 'preference.colorScheme': 'dark' });
    const rootEl = window.document.createElement(rootTag);
    const trigEl = window.document.createElement(trigTag);
    rootEl.defaultOpen = false;
    rootEl.preferenceSource = prefSource;
    trigEl.preferenceSource = prefSource;
    trigEl.textContent = 'Expand';
    rootEl.append(trigEl);
    host.append(rootEl);
    await flush();
    try {
      const rootInner = (rootEl.shadowRoot ?? rootEl).firstElementChild;
      const trigInner = (trigEl.shadowRoot ?? trigEl).firstElementChild;
      assert.ok(
        new Set(classTokens(rootInner)).has('border-border'),
        'wc duostrap root dark border'
      );
      assert.ok(new Set(classTokens(trigInner)).has('text-ring'), 'wc duostrap trigger dark ink');
      assert.equal(trigInner.getAttribute('aria-expanded'), 'false', 'wc duostrap initial closed');
      dispatchClick(trigInner);
      await flush();
      assert.equal(trigInner.getAttribute('aria-expanded'), 'true', 'wc duostrap toggled open');
    } finally {
      host.remove();
      await flush();
    }
  }
});

test('Styled Slice 2A: React Adapter vs Compiled React exact token & attribute parity across all 17 migrated prototypes', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const loaded = await loadAdapterAndPrototypes();
  const adapt = loaded.createReactAdapter(React);

  const resolveParts = (exportsObj) => {
    const entries = Object.entries(exportsObj);
    const find = (re) => entries.find(([k]) => re.test(k))?.[1];
    return {
      Root: exportsObj.Root ?? exportsObj.BaseRoot ?? find(/Root$/i),
      Trigger: exportsObj.Trigger ?? find(/Trigger$/i),
      Content: exportsObj.Content ?? find(/Content$/i),
      Indicator: exportsObj.Indicator ?? find(/Indicator$/i),
    };
  };

  const COLLAPSIBLE_CASES = [
    {
      label: 'shadcn',
      virtualFile: 'shadcn/src/collapsible/__verify_parity.proto.ts',
      publicName: 'ShadcnCollapsibleParityShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'shadcn-collapsible-parity-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      adapter: [
        loaded.shadcnCollapsibleRoot,
        loaded.shadcnCollapsibleTrigger,
        loaded.shadcnCollapsibleContent,
      ],
      rootProps: { defaultOpen: false, styleProfile: 'maia' },
      triggerProps: { variant: 'outline', size: 'sm' },
      contentProps: { keepMounted: true, variant: 'default' },
    },
    {
      label: 'brutalist',
      virtualFile: 'brutalist/src/collapsible/__verify_parity.proto.ts',
      publicName: 'BrutalistCollapsibleParityShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'brutalist-collapsible-parity-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      adapter: [
        loaded.brutalistCollapsibleRoot,
        loaded.brutalistCollapsibleTrigger,
        loaded.brutalistCollapsibleContent,
      ],
      rootProps: { defaultOpen: false },
      triggerProps: { variant: 'neutral' },
      contentProps: { keepMounted: true },
    },
    {
      label: 'liquid-glass',
      virtualFile: 'liquid-glass/src/collapsible/__verify_parity.proto.ts',
      publicName: 'LiquidGlassCollapsibleParityShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        import Content from './content.proto';
        export default definePrototype({
          name: 'liquid-glass-collapsible-parity-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      adapter: [
        loaded.liquidGlassCollapsibleRoot,
        loaded.liquidGlassCollapsibleTrigger,
        loaded.liquidGlassCollapsibleContent,
      ],
      rootProps: { defaultOpen: false },
      triggerProps: { variant: 'prominent', material: 'opaque' },
      contentProps: { keepMounted: true },
    },
  ];

  for (const c of COLLAPSIBLE_CASES) {
    const [ARoot, ATrigger, AContent] = c.adapter.map((p) => adapt(p));
    const ir = produceComposedVirtual(c.virtualFile, c.source, c.publicName);
    const {
      Root: CRoot,
      Trigger: CTrigger,
      Content: CContent,
    } = resolveParts(loadGenerated(emitReact(ir)));

    const adapterHost = window.document.body.appendChild(window.document.createElement('div'));
    const compiledHost = window.document.body.appendChild(window.document.createElement('div'));
    const adapterRoot = createRoot(adapterHost);
    const compiledRoot = createRoot(compiledHost);

    try {
      await React.act(async () => {
        adapterRoot.render(
          React.createElement(
            ARoot,
            c.rootProps,
            React.createElement(ATrigger, c.triggerProps, 'Trigger'),
            React.createElement(AContent, c.contentProps, 'Body')
          )
        );
        compiledRoot.render(
          React.createElement(
            CRoot,
            c.rootProps,
            React.createElement(CTrigger, c.triggerProps, 'Trigger'),
            React.createElement(CContent, c.contentProps, 'Body')
          )
        );
        await flush();
      });

      const assertParity = (stage) => {
        const aRootEl = adapterHost.querySelector('[role="group"]');
        const cRootEl = compiledHost.querySelector('[role="group"]');
        assert.ok(aRootEl && cRootEl, `${c.label} ${stage} root present`);
        assert.deepEqual(classTokens(cRootEl), adapterTokens(aRootEl), `${c.label} ${stage} root`);
        const aTrig = adapterHost.querySelector('[role="button"]');
        const cTrig = compiledHost.querySelector('[role="button"]');
        assert.ok(aTrig && cTrig, `${c.label} ${stage} trigger present`);
        assert.deepEqual(classTokens(cTrig), adapterTokens(aTrig), `${c.label} ${stage} trigger`);
        assert.equal(
          cTrig.getAttribute('aria-expanded'),
          aTrig.getAttribute('aria-expanded'),
          `${c.label} ${stage} aria-expanded`
        );
        const aPanel = aTrig.nextElementSibling;
        const cPanel = cTrig.nextElementSibling;
        assert.ok(aPanel && cPanel, `${c.label} ${stage} content present`);
        assert.deepEqual(classTokens(cPanel), adapterTokens(aPanel), `${c.label} ${stage} content`);
      };

      assertParity('closed');

      await React.act(async () => {
        dispatchClick(adapterHost.querySelector('[role="button"]'));
        dispatchClick(compiledHost.querySelector('[role="button"]'));
        await flush();
      });

      assertParity('open');
    } finally {
      await React.act(async () => {
        adapterRoot.unmount();
        compiledRoot.unmount();
      });
      adapterHost.remove();
      compiledHost.remove();
    }
  }

  // Duostrap CollapsibleRoot + CollapsibleTrigger parity
  {
    const ARoot = adapt(loaded.duostrapCollapsibleRoot);
    const ATrigger = adapt(loaded.duostrapCollapsibleTrigger);
    const duoIr = produceComposedVirtual(
      'duostrap/src/collapsible/__verify_parity.proto.ts',
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        import Root from './root.proto';
        import Trigger from './trigger.proto';
        export default definePrototype({
          name: 'duostrap-collapsible-parity-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(Root, { key: 'root', props: {} }),
              r.child(Trigger, { key: 'trigger', props: {} }),
            ]);
          },
        });
      `,
      'DuostrapCollapsibleParityShell'
    );
    const { Root: CRoot, Trigger: CTrigger } = resolveParts(loadGenerated(emitReact(duoIr)));
    const adapterHost = window.document.body.appendChild(window.document.createElement('div'));
    const compiledHost = window.document.body.appendChild(window.document.createElement('div'));
    const adapterRoot = createRoot(adapterHost);
    const compiledRoot = createRoot(compiledHost);
    try {
      await React.act(async () => {
        adapterRoot.render(
          React.createElement(ARoot, { defaultOpen: false }, React.createElement(ATrigger, {}, 'T'))
        );
        compiledRoot.render(
          React.createElement(CRoot, { defaultOpen: false }, React.createElement(CTrigger, {}, 'T'))
        );
        await flush();
      });
      assert.deepEqual(
        classTokens(compiledHost.querySelector('[role="group"]')),
        adapterTokens(adapterHost.querySelector('[role="group"]')),
        'duostrap collapsible root parity'
      );
      assert.deepEqual(
        classTokens(compiledHost.querySelector('[role="button"]')),
        adapterTokens(adapterHost.querySelector('[role="button"]')),
        'duostrap collapsible trigger parity'
      );
    } finally {
      await React.act(async () => {
        adapterRoot.unmount();
        compiledRoot.unmount();
      });
      adapterHost.remove();
      compiledHost.remove();
    }
  }

  // Tabs Content & Indicator parity across Duostrap, Liquid Glass & Shadcn (6 parts)
  const ABaseTabsRoot = adapt(loaded.baseTabsRoot);

  for (const spec of [
    {
      label: 'duostrap-tabs',
      virtualFile: 'duostrap/src/tabs/__verify_parity.proto.ts',
      publicName: 'DuostrapTabsPartsShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import BaseRoot from '../../../base/src/tabs/root.proto';
        import Content from './content.proto';
        import Indicator from './indicator.proto';
        export default definePrototype({
          name: 'duostrap-tabs-parts-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(BaseRoot, { key: 'root', props: {} }),
              r.child(Indicator, { key: 'ind', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      aContent: loaded.duostrapTabsContent,
      aIndicator: loaded.duostrapTabsIndicator,
      contentProps: { value: 'a', keepMounted: true },
    },
    {
      label: 'liquid-glass-tabs',
      virtualFile: 'liquid-glass/src/tabs/__verify_parity.proto.ts',
      publicName: 'LiquidGlassTabsPartsShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import BaseRoot from '../../../base/src/tabs/root.proto';
        import Content from './content.proto';
        import Indicator from './indicator.proto';
        export default definePrototype({
          name: 'liquid-glass-tabs-parts-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(BaseRoot, { key: 'root', props: {} }),
              r.child(Indicator, { key: 'ind', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      aContent: loaded.liquidGlassTabsContent,
      aIndicator: loaded.liquidGlassTabsIndicator,
      contentProps: { value: 'a', keepMounted: true },
    },
    {
      label: 'shadcn-tabs',
      virtualFile: 'shadcn/src/tabs/__verify_parity.proto.ts',
      publicName: 'ShadcnTabsPartsShell',
      source: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import BaseRoot from '../../../base/src/tabs/root.proto';
        import Content from './content.proto';
        import Indicator from './indicator.proto';
        export default definePrototype({
          name: 'shadcn-tabs-parts-shell',
          setup() {
            return (r) => r.el('div', {}, [
              r.child(BaseRoot, { key: 'root', props: {} }),
              r.child(Indicator, { key: 'ind', props: {} }),
              r.child(Content, { key: 'content', props: {} }),
            ]);
          },
        });
      `,
      aContent: loaded.shadcnTabsContent,
      aIndicator: loaded.shadcnTabsIndicator,
      contentProps: { value: 'a', keepMounted: true, styleProfile: 'lyra' },
    },
  ]) {
    const AContent = adapt(spec.aContent);
    const AIndicator = adapt(spec.aIndicator);
    const ir = produceComposedVirtual(spec.virtualFile, spec.source, spec.publicName);
    const {
      Root: CRoot,
      Content: CContent,
      Indicator: CIndicator,
    } = resolveParts(loadGenerated(emitReact(ir)));
    const adapterHost = window.document.body.appendChild(window.document.createElement('div'));
    const compiledHost = window.document.body.appendChild(window.document.createElement('div'));
    const adapterRoot = createRoot(adapterHost);
    const compiledRoot = createRoot(compiledHost);
    try {
      await React.act(async () => {
        adapterRoot.render(
          React.createElement(
            ABaseTabsRoot,
            { defaultValue: 'a' },
            React.createElement(AIndicator, {}),
            React.createElement(AContent, spec.contentProps, 'Panel')
          )
        );
        compiledRoot.render(
          React.createElement(
            CRoot,
            { defaultValue: 'a' },
            React.createElement(CIndicator, {}),
            React.createElement(CContent, spec.contentProps, 'Panel')
          )
        );
        await flush();
      });
      const aPanel = adapterHost.querySelector('[role="tabpanel"]');
      const cPanel = compiledHost.querySelector('[role="tabpanel"]');
      assert.ok(aPanel && cPanel, `${spec.label} tabpanel present`);
      assert.deepEqual(classTokens(cPanel), adapterTokens(aPanel), `${spec.label} content parity`);
      const aInd = aPanel.previousElementSibling;
      const cInd = cPanel.previousElementSibling;
      assert.ok(aInd && cInd, `${spec.label} indicator present`);
      assert.deepEqual(classTokens(cInd), adapterTokens(aInd), `${spec.label} indicator parity`);
    } finally {
      await React.act(async () => {
        adapterRoot.unmount();
        compiledRoot.unmount();
      });
      adapterHost.remove();
      compiledHost.remove();
    }
  }
});
