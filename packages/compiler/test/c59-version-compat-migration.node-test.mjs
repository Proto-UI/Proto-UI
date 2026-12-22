// Compiler Version Compatibility & Real-Project Migration Suite (#2519 Stage 5 · C59).
//
// Validates:
//  1. Real multi-component 0.3 -> 0.4 project migration parity across 6 live execution paths:
//     legacy 0.3 (@proto.ui/core) on React Adapter, migrated 0.4 (@proto.ui/core/authoring) on
//     React Adapter, and compiled React, Vue 3, Vue 2, and Web Components outputs on identical
//     interaction sequences (proving zero silent semantic drift).
//  2. Historical valid-case preservation and version-boundary / fail-closed rejection:
//     IR version envelope rejection (version !== 6, malformed shapes), legacy 0.3 & ambient-global
//     rejection with located diagnostics, React minimum-host floor checks, and compile-cli
//     fail-closed exit codes with atomic output preservation.
//  3. 5-target emitted ABI compatibility contract lock (React, Vue 3, Vue 2, Web Components, GPUI)
//     plus strict 4-Web TypeScript typechecking and no-legacy fail-closed verification.
//  4. Document-to-code consistency between packages/compiler/docs/compatibility-and-migration.md,
//     package manifests, Cargo.toml, COMPILER_STATUS, TARGET_DESCRIPTIONS, and live ProtoAnalysis.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { COMPILER_STATUS } from '../src/index.ts';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { PROTO_TARGETS } from '../src/ir.ts';
import { TARGET_DESCRIPTIONS } from '../src/target-description.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitReact, supportsEarlierReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const cliEntry = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));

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
  'customElements',
  'MutationObserver',
  'getComputedStyle',
]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

const flush = () => new Promise((resolve) => setImmediate(resolve));
const classTokens = (el) => new Set((el?.className ?? '').split(/\s+/).filter(Boolean));
const adapterTokens = (el) =>
  new Set((el?.getAttribute?.('data-pui-style') ?? '').split(/\s+/).filter(Boolean));
// 0.3 rule-expose-state-web lowers exposed state rules into CSS attribute variants
// (`data-[key]:token`, `not-[data-key]:token`, `data-[key=val]:token`) evaluated against
// the root element's live `data-*` attributes, whereas 0.4 authoring emits direct utility tokens.
function resolveAdapterEffectiveTokens(el) {
  const effective = new Set();
  for (const token of adapterTokens(el)) {
    const colon = token.lastIndexOf(':');
    if (colon < 0) {
      effective.add(token);
      continue;
    }
    const prefix = token.slice(0, colon);
    const utility = token.slice(colon + 1);
    const eqMatch = /^data-\[([a-zA-Z0-9-]+)=([a-zA-Z0-9_.-]+)\]$/.exec(prefix);
    if (eqMatch) {
      if (el?.getAttribute?.(`data-${eqMatch[1]}`) === eqMatch[2]) effective.add(utility);
      continue;
    }
    const boolMatch = /^data-\[([a-zA-Z0-9-]+)\]$/.exec(prefix);
    if (boolMatch) {
      if (el?.hasAttribute?.(`data-${boolMatch[1]}`)) effective.add(utility);
      continue;
    }
    const notMatch = /^not-\[data-([a-zA-Z0-9-]+)\]$/.exec(prefix);
    if (notMatch) {
      if (!el?.hasAttribute?.(`data-${notMatch[1]}`)) effective.add(utility);
      continue;
    }
    effective.add(token);
  }
  return effective;
}
const pickTokens = (el, isAdapter, keys) => {
  const set = isAdapter ? resolveAdapterEffectiveTokens(el) : classTokens(el);
  return Object.fromEntries(keys.map((key) => [key, set.has(key)]));
};

function dispatchPointer(el, type, extra = {}) {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      bubbles: type !== 'pointerenter' && type !== 'pointerleave',
      cancelable: true,
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX: 1,
      clientY: 1,
      ...extra,
    })
  );
}

function dispatchPressCommit(el) {
  dispatchPointer(el, 'pointerdown');
  dispatchPointer(el, 'pointerup');
  el.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: 1,
      clientY: 1,
      button: 0,
    })
  );
}

// ---------------------------------------------------------------------------
// Real multi-component 0.4 migrated project fixture (used identically by BOTH
// React Adapter runtime execution AND the 0.4 compiler pipeline).
// ---------------------------------------------------------------------------
const MIGRATED_PROJECT_SOURCE = `import {
  createContextKey,
  definePrototype,
  tw,
} from '@proto.ui/core/authoring';

export const MigrationToggle = definePrototype({
  name: 'migration-toggle',
  setup(def) {
    const props = def.props.define({
      active: { type: 'boolean', optional: true },
      defaultActive: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    });
    const active = def.state.define<boolean>('active', {
      initialize: (read) => {
        const controlled = read.get(props.active);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultActive);
      },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const activeChange = def.expose.event<{ active: boolean }>('activeChange');
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);

    def.observe(
      props.active,
      def.action('syncActive', (run) => {
        const controlled = run.get(props.active);
        if (controlled.kind === 'present') run.set(active, controlled.value);
      })
    );
    def.observe(
      props.disabled,
      def.action('syncDisabled', (run) => {
        run.set(disabled, run.get(props.disabled));
      })
    );

    def.rule({ when: (read) => read.get(active), style: tw('bg-primary') });
    def.rule({ when: (read) => !read.get(active), style: tw('bg-muted') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50') });

    const toggle = def.action('toggle', (run) => {
      if (run.get(disabled)) return;
      const next = !run.get(active);
      if (run.get(props.active).kind === 'omitted') run.set(active, next);
      run.emit(activeChange, { active: next });
    });
    def.event.on('press.commit', toggle);

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const MigrationCounter = definePrototype({
  name: 'migration-counter',
  setup(def) {
    const props = def.props.define({
      step: { type: 'number', default: 1 },
      disabled: { type: 'boolean', default: false },
    });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const countChange = def.expose.event<{ count: number }>('countChange');
    def.expose.state('count', count);
    def.expose.state('disabled', disabled);

    def.observe(
      props.disabled,
      def.action('syncDisabled', (run) => {
        run.set(disabled, run.get(props.disabled));
      })
    );

    def.rule({ when: (read) => read.get(count) >= 1, style: tw('text-primary') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50') });

    const increment = def.action('increment', (run) => {
      if (run.get(disabled)) return;
      const next = run.get(count) + run.get(props.step);
      run.set(count, next);
      run.emit(countChange, { count: next });
    });
    def.event.on('press.commit', increment);

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const THEME_TONE_KEY = createContextKey<string>('migration-theme-tone');

export const MigrationThemeBadge = definePrototype({
  name: 'migration-theme-badge',
  setup(def) {
    const tone = def.context.consume(THEME_TONE_KEY);
    def.expose.state('tone', tone);
    def.rule({ when: (read) => read.get(tone) === 'accent', style: tw('bg-primary') });
    def.rule({ when: (read) => read.get(tone) === 'neutral', style: tw('bg-muted') });
    return (r) => r.el('span', {}, [r.get(tone)]);
  },
});

export const MigrationThemePanel = definePrototype({
  name: 'migration-theme-panel',
  setup(def) {
    const props = def.props.define({
      tone: { type: 'enum', options: ['neutral', 'accent'], default: 'neutral' },
    });
    def.context.provide(THEME_TONE_KEY, (read) => read.get(props.tone));
    return (r) => r.el('div', {}, [r.child(MigrationThemeBadge, { key: 'badge', props: {} })]);
  },
});
`;

// Real 0.3 prototype project using @proto.ui/core runtime APIs.
const LEGACY_03_PROJECT_SOURCE = `import { createContextKey, definePrototype, tw } from '@proto.ui/core';

export const LegacyToggle = definePrototype({
  name: 'migration-toggle',
  setup(def) {
    def.props.define({
      active: { type: 'boolean', empty: 'fallback' },
      defaultActive: { type: 'boolean', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultActive: false, disabled: false });

    const active = def.state.bool('active', false);
    const disabled = def.state.bool('disabled', false);
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);
    def.expose.event('activeChange', { payload: 'json' });

    def.lifecycle.onCreated((run) => {
      const p = run.props.get();
      active.set(run.props.isProvided('active') ? Boolean(p.active) : Boolean(p.defaultActive));
      disabled.set(Boolean(p.disabled));
    });
    def.props.watch(['active', 'disabled'], (run) => {
      const p = run.props.get();
      if (run.props.isProvided('active')) active.set(Boolean(p.active));
      disabled.set(Boolean(p.disabled));
    });

    def.rule({
      when: (w) => w.state(active).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(active).eq(false),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const next = !active.get();
      if (!run.props.isProvided('active')) active.set(next);
      run.expose.emit('activeChange', { active: next });
    });

    return (r) => r.slot();
  },
});

export const LegacyCounter = definePrototype({
  name: 'migration-counter',
  setup(def) {
    def.props.define({
      step: { type: 'number', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ step: 1, disabled: false });

    const count = def.state.numberDiscrete('count', 0);
    const disabled = def.state.bool('disabled', false);
    def.expose.state('count', count);
    def.expose.state('disabled', disabled);
    def.expose.event('countChange', { payload: 'json' });

    def.lifecycle.onCreated((run) => {
      disabled.set(Boolean(run.props.get().disabled));
    });
    def.props.watch(['disabled'], (run) => {
      disabled.set(Boolean(run.props.get().disabled));
    });

    def.rule({
      when: (w) => w.state(count).gte(1),
      intent: (i) => i.feedback.style.use(tw('text-primary')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const step = Number(run.props.get().step ?? 1);
      const next = count.get() + step;
      count.set(next);
      run.expose.emit('countChange', { count: next });
    });

    return (r) => r.slot();
  },
});

const LEGACY_THEME_CTX = createContextKey<{ tone: string }>('migration-theme-tone');

export const LegacyThemeProvider = definePrototype({
  name: 'migration-theme-panel',
  setup(def) {
    def.props.define({
      tone: { type: 'enum', options: ['neutral', 'accent'], empty: 'fallback' },
    });
    def.props.setDefaults({ tone: 'neutral' });
    def.context.provide(LEGACY_THEME_CTX, { tone: 'neutral' });
    def.lifecycle.onCreated((run) => {
      run.context.update(LEGACY_THEME_CTX, { tone: String(run.props.get().tone ?? 'neutral') });
    });
    def.props.watch(['tone'], (run) => {
      run.context.update(LEGACY_THEME_CTX, { tone: String(run.props.get().tone ?? 'neutral') });
    });
    return (r) => r.slot();
  },
});

export const LegacyThemeBadge = definePrototype({
  name: 'migration-theme-badge',
  setup(def) {
    const tone = def.state.string('tone', 'neutral');
    def.expose.state('tone', tone);
    def.context.subscribe(LEGACY_THEME_CTX, (_run, next) => {
      tone.set(next.tone);
    });
    def.lifecycle.onCreated((run) => {
      tone.set(run.context.read(LEGACY_THEME_CTX).tone);
    });
    def.rule({
      when: (w) => w.state(tone).eq('accent'),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(tone).eq('neutral'),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
    return (r) => r.slot();
  },
});
`;

async function loadMigrationRuntimeBundle(projectDir) {
  const React = require('react');
  const legacyFile = path.join(projectDir, 'legacy-03.proto.ts');
  const migratedFile = path.join(projectDir, 'migrated-04.proto.ts');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export {
          LegacyToggle,
          LegacyCounter,
          LegacyThemeProvider,
          LegacyThemeBadge,
        } from ${JSON.stringify(legacyFile)};
        export {
          MigrationToggle,
          MigrationCounter,
          MigrationThemePanel,
          MigrationThemeBadge,
        } from ${JSON.stringify(migratedFile)};
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', '@proto.ui/core/authoring', '@proto.ui/core/internal'],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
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

function createTempProject(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'proto-c59-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  const tsconfigPath = path.join(dir, 'tsconfig.json');
  if (!existsSync(tsconfigPath)) {
    writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
          },
        },
        null,
        2
      ),
      'utf8'
    );
  }
  return { dir, tsconfigPath };
}

function produceFromFile(entryFile, projectDir, tsconfigPath, exportName, publicName) {
  const program = createProtoProgram({
    rootNames: [entryFile],
    currentDirectory: projectDir,
    project: tsconfigPath,
  });
  const result = produceComponentIR(program, { fileName: entryFile, exportName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return { program, result };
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

let wcSeed = 0;

function kebabEvent(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

async function mountCompiled(
  target,
  code,
  exportName,
  initialProps = {},
  { children = 'Action', extraCustomElements = [] } = {}
) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const render = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(
            Component,
            { ...(Component.$$typeof ? { ref } : {}), ...currentProps },
            children
          )
        );
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      run: async (fn) => {
        await React.act(async () => {
          await fn();
          await flush();
        });
      },
      dispose: async () => {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }

  if (target === 'vue3') {
    const ref = Vue.ref();
    const state = Vue.reactive({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state }, () => children),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        Object.assign(state, next);
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        app.unmount();
        host.remove();
      },
    };
  }

  if (target === 'vue2') {
    const listeners = {};
    const rest = {};
    for (const [key, val] of Object.entries(initialProps)) {
      if (/^on[A-Z]/.test(key) && typeof val === 'function') {
        listeners[kebabEvent(key.slice(2))] = val;
      } else {
        rest[key] = val;
      }
    }
    const vm = new Vue({
      data() {
        return { p: { ...rest } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p, on: listeners }, [children]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp?.handle,
      rootEl: () => vm.$el,
      setProps: async (next) => {
        const nextProps = {};
        for (const [key, val] of Object.entries(next)) {
          if (!(/^on[A-Z]/.test(key) && typeof val === 'function')) nextProps[key] = val;
        }
        vm.p = { ...vm.p, ...nextProps };
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  for (const extraName of extraCustomElements) {
    const ExtraCtor = exportsObj[extraName];
    if (ExtraCtor) {
      const extraTag = `pui-c59-child-${wcSeed++}`;
      window.customElements.define(extraTag, ExtraCtor);
    }
  }
  const tag = `pui-c59-host-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  if (children !== null) el.textContent = children;
  for (const [key, val] of Object.entries(initialProps)) {
    if (/^on[A-Z]/.test(key) && typeof val === 'function') {
      const eventName = key[2].toLowerCase() + key.slice(3);
      el.addEventListener(eventName, (ev) => {
        if (ev instanceof window.CustomEvent) val(ev.detail);
      });
    } else {
      el[key] = val;
    }
  }
  host.append(el);
  await flush();
  return {
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    setProps: async (next) => {
      for (const [key, val] of Object.entries(next)) {
        if (!(/^on[A-Z]/.test(key) && typeof val === 'function')) el[key] = val;
      }
      await flush();
    },
    run: async (fn) => {
      await fn();
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

function findNestedSpan(node) {
  if (!node) return null;
  if (node.tagName === 'SPAN') return node;
  if (node.shadowRoot) {
    const inside = findNestedSpan(node.shadowRoot);
    if (inside) return inside;
  }
  for (const child of node.children ?? []) {
    const found = findNestedSpan(child);
    if (found) return found;
  }
  return null;
}

// ===========================================================================
// 1. Real 0.3 -> 0.4 multi-component project migration parity (6 execution paths)
// ===========================================================================
test('C59: real multi-component 0.3 -> 0.4 migration preserves exact observable parity across Adapter and 4 compiled Web targets', async (t) => {
  const { dir, tsconfigPath } = createTempProject(t, {
    'legacy-03.proto.ts': LEGACY_03_PROJECT_SOURCE,
    'migrated-04.proto.ts': MIGRATED_PROJECT_SOURCE,
  });
  const migratedEntry = path.join(dir, 'migrated-04.proto.ts');

  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const runtime = await loadMigrationRuntimeBundle(dir);
  const adapt = runtime.createReactAdapter(React);

  const toggleIR = produceFromFile(
    migratedEntry,
    dir,
    tsconfigPath,
    'MigrationToggle',
    'MigrationToggle'
  ).result.component;
  const counterIR = produceFromFile(
    migratedEntry,
    dir,
    tsconfigPath,
    'MigrationCounter',
    'MigrationCounter'
  ).result.component;
  const panelIR = produceFromFile(
    migratedEntry,
    dir,
    tsconfigPath,
    'MigrationThemePanel',
    'MigrationThemePanel'
  ).result.component;

  // Strict TypeScript check on all migrated compiled outputs across all 4 Web targets.
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    typecheckNativeModule([emit(toggleIR), emit(counterIR), emit(panelIR)], target);
  }

  // --- Component 1: Toggle (uncontrolled + controlled + disabled + style rules + event) ---
  const TOGGLE_TOKENS = ['bg-primary', 'bg-muted', 'opacity-50'];

  async function runToggleAdapter(proto) {
    const Comp = adapt(proto, { rootTag: 'div', schedule: (task) => task() });
    const trace = [];

    const runCase = async (label, initialProps, steps) => {
      const host = window.document.body.appendChild(window.document.createElement('section'));
      const root = createRoot(host);
      const ref = React.createRef();
      const emitted = [];
      let currentProps = { ...initialProps };
      const render = async () => {
        await React.act(async () => {
          root.render(
            React.createElement(
              Comp,
              { ref, ...currentProps, onActiveChange: (p) => emitted.push(p) },
              'Toggle'
            )
          );
          await flush();
        });
      };
      const snap = (step) => {
        const ex = ref.current.getExposes();
        trace.push([
          `${label}:${step}`,
          {
            active: ex.active.get(),
            disabled: ex.disabled.get(),
            emitted: [...emitted],
            tokens: pickTokens(host.firstElementChild, true, TOGGLE_TOKENS),
          },
        ]);
      };
      try {
        await render();
        snap('init');
        for (const [stepName, op] of steps) {
          if (op.type === 'press') {
            await React.act(async () => {
              dispatchPressCommit(host.firstElementChild);
              await flush();
            });
          } else if (op.type === 'props') {
            currentProps = { ...currentProps, ...op.next };
            await render();
          }
          snap(stepName);
        }
      } finally {
        await React.act(async () => root.unmount());
        host.remove();
      }
    };

    await runCase('uncontrolled', { defaultActive: false, disabled: false }, [
      ['press1', { type: 'press' }],
      ['press2', { type: 'press' }],
      ['disable', { type: 'props', next: { disabled: true } }],
      ['disabledPress', { type: 'press' }],
    ]);
    await runCase('controlled', { active: true, disabled: false }, [
      ['pressControlled', { type: 'press' }],
      ['parentFalse', { type: 'props', next: { active: false } }],
    ]);
    return trace;
  }

  async function runToggleCompiled(target, code) {
    const trace = [];
    const runCase = async (label, initialProps, steps) => {
      const emitted = [];
      const mounted = await mountCompiled(target, code, 'MigrationToggle', {
        ...initialProps,
        onActiveChange: (p) => emitted.push(p),
      });
      const snap = (step) => {
        trace.push([
          `${label}:${step}`,
          {
            active: mounted.handle().active,
            disabled: mounted.handle().disabled,
            emitted: [...emitted],
            tokens: pickTokens(mounted.rootEl(), false, TOGGLE_TOKENS),
          },
        ]);
      };
      try {
        snap('init');
        for (const [stepName, op] of steps) {
          if (op.type === 'press') {
            await mounted.run(() => dispatchPressCommit(mounted.rootEl()));
          } else if (op.type === 'props') {
            await mounted.setProps(op.next);
          }
          snap(stepName);
        }
      } finally {
        await mounted.dispose();
      }
    };

    await runCase('uncontrolled', { defaultActive: false, disabled: false }, [
      ['press1', { type: 'press' }],
      ['press2', { type: 'press' }],
      ['disable', { type: 'props', next: { disabled: true } }],
      ['disabledPress', { type: 'press' }],
    ]);
    await runCase('controlled', { active: true, disabled: false }, [
      ['pressControlled', { type: 'press' }],
      ['parentFalse', { type: 'props', next: { active: false } }],
    ]);
    return trace;
  }

  const legacy03ToggleTrace = await runToggleAdapter(runtime.LegacyToggle);
  const migrated04AdapterToggleTrace = await runToggleAdapter(runtime.MigrationToggle);
  assert.deepEqual(
    migrated04AdapterToggleTrace,
    legacy03ToggleTrace,
    'MigrationToggle: 0.4 Adapter drifted from legacy 0.3 Adapter'
  );
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const compiledTrace = await runToggleCompiled(target, emit(toggleIR));
    assert.deepEqual(
      compiledTrace,
      legacy03ToggleTrace,
      `MigrationToggle: compiled ${target} drifted from legacy 0.3 Adapter`
    );
  }

  // --- Component 2: Counter (numeric state + prop step + disabled + gte rule + event) ---
  const COUNTER_TOKENS = ['text-primary', 'opacity-50'];

  async function runCounterAdapter(proto) {
    const Comp = adapt(proto, { rootTag: 'div', schedule: (task) => task() });
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const emitted = [];
    let currentProps = { step: 2, disabled: false };
    const render = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(
            Comp,
            { ref, ...currentProps, onCountChange: (p) => emitted.push(p) },
            'Count'
          )
        );
        await flush();
      });
    };
    const trace = [];
    const snap = (step) => {
      const ex = ref.current.getExposes();
      trace.push([
        step,
        {
          count: ex.count.get(),
          disabled: ex.disabled.get(),
          emitted: [...emitted],
          tokens: pickTokens(host.firstElementChild, true, COUNTER_TOKENS),
        },
      ]);
    };
    try {
      await render();
      snap('init');
      await React.act(async () => {
        dispatchPressCommit(host.firstElementChild);
        await flush();
      });
      snap('step2');
      currentProps = { step: 5, disabled: false };
      await render();
      await React.act(async () => {
        dispatchPressCommit(host.firstElementChild);
        await flush();
      });
      snap('step5');
      currentProps = { step: 5, disabled: true };
      await render();
      await React.act(async () => {
        dispatchPressCommit(host.firstElementChild);
        await flush();
      });
      snap('disabled');
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  async function runCounterCompiled(target, code) {
    const emitted = [];
    const mounted = await mountCompiled(target, code, 'MigrationCounter', {
      step: 2,
      disabled: false,
      onCountChange: (p) => emitted.push(p),
    });
    const trace = [];
    const snap = (step) => {
      trace.push([
        step,
        {
          count: mounted.handle().count,
          disabled: mounted.handle().disabled,
          emitted: [...emitted],
          tokens: pickTokens(mounted.rootEl(), false, COUNTER_TOKENS),
        },
      ]);
    };
    try {
      snap('init');
      await mounted.run(() => dispatchPressCommit(mounted.rootEl()));
      snap('step2');
      await mounted.setProps({ step: 5 });
      await mounted.run(() => dispatchPressCommit(mounted.rootEl()));
      snap('step5');
      await mounted.setProps({ disabled: true });
      await mounted.run(() => dispatchPressCommit(mounted.rootEl()));
      snap('disabled');
      return trace;
    } finally {
      await mounted.dispose();
    }
  }

  const legacy03CounterTrace = await runCounterAdapter(runtime.LegacyCounter);
  const migrated04AdapterCounterTrace = await runCounterAdapter(runtime.MigrationCounter);
  assert.deepEqual(
    migrated04AdapterCounterTrace,
    legacy03CounterTrace,
    'MigrationCounter: 0.4 Adapter drifted from legacy 0.3 Adapter'
  );
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const compiledTrace = await runCounterCompiled(target, emit(counterIR));
    assert.deepEqual(
      compiledTrace,
      legacy03CounterTrace,
      `MigrationCounter: compiled ${target} drifted from legacy 0.3 Adapter`
    );
  }

  // --- Component 3: Context propagation (ThemeProvider + ThemeBadge) ---
  const THEME_TOKENS = ['bg-primary', 'bg-muted'];

  async function runLegacy03ContextTrace() {
    const Provider = adapt(runtime.LegacyThemeProvider, {
      rootTag: 'div',
      schedule: (task) => task(),
    });
    const Badge = adapt(runtime.LegacyThemeBadge, {
      rootTag: 'span',
      schedule: (task) => task(),
    });
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const badgeRef = React.createRef();
    const render = async (tone) => {
      await React.act(async () => {
        root.render(
          React.createElement(Provider, { tone }, React.createElement(Badge, { ref: badgeRef }))
        );
        await flush();
      });
    };
    const trace = [];
    const snap = (label) => {
      const badgeEl = host.firstElementChild.firstElementChild;
      trace.push([
        label,
        {
          tone: badgeRef.current.getExposes().tone.get(),
          tokens: pickTokens(badgeEl, true, THEME_TOKENS),
        },
      ]);
    };
    try {
      await render('neutral');
      snap('neutral');
      await render('accent');
      snap('accent');
      await render('neutral');
      snap('back-neutral');
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  async function runMigrated04AdapterContextTrace() {
    const Panel = adapt(runtime.MigrationThemePanel, {
      rootTag: 'div',
      schedule: (task) => task(),
    });
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const render = async (tone) => {
      await React.act(async () => {
        root.render(React.createElement(Panel, { tone }));
        await flush();
      });
    };
    const trace = [];
    const snap = (label) => {
      const styled = host.querySelector('[data-pui-style*="bg-"]');
      const span = findNestedSpan(host);
      trace.push([
        label,
        {
          tone: span?.textContent ?? '',
          tokens: pickTokens(styled, true, THEME_TOKENS),
        },
      ]);
    };
    try {
      await render('neutral');
      snap('neutral');
      await render('accent');
      snap('accent');
      await render('neutral');
      snap('back-neutral');
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  async function runCompiledContextTrace(target, code) {
    const mounted = await mountCompiled(
      target,
      code,
      'MigrationThemePanel',
      { tone: 'neutral' },
      { children: null, extraCustomElements: ['MigrationThemeBadge'] }
    );
    const trace = [];
    const snap = (label) => {
      const span = findNestedSpan(mounted.rootEl());
      trace.push([
        label,
        {
          tone: span?.textContent ?? '',
          tokens: pickTokens(span, false, THEME_TOKENS),
        },
      ]);
    };
    try {
      snap('neutral');
      await mounted.setProps({ tone: 'accent' });
      snap('accent');
      await mounted.setProps({ tone: 'neutral' });
      snap('back-neutral');
      return trace;
    } finally {
      await mounted.dispose();
    }
  }

  const legacy03ContextTrace = await runLegacy03ContextTrace();
  const migrated04ContextTrace = await runMigrated04AdapterContextTrace();
  assert.deepEqual(
    migrated04ContextTrace,
    legacy03ContextTrace,
    'MigrationThemePanel: 0.4 Adapter drifted from legacy 0.3 Adapter'
  );
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const compiledContextTrace = await runCompiledContextTrace(target, emit(panelIR));
    assert.deepEqual(
      compiledContextTrace,
      legacy03ContextTrace,
      `MigrationThemePanel: compiled ${target} drifted from legacy 0.3 Adapter`
    );
  }
});

// ===========================================================================
// 2. Historical valid-case preservation & version-boundary / fail-closed tests
// ===========================================================================
test('C59: IR validator rejects unknown/unsupported version envelopes and malformed shapes fail-closed', (t) => {
  const { dir, tsconfigPath } = createTempProject(t, {
    'valid.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'version-check',
  setup() {
    return (r) => r.el('span', {}, ['ok']);
  },
});
`,
  });
  const entry = path.join(dir, 'valid.proto.ts');
  const { program, result } = produceFromFile(entry, dir, tsconfigPath, 'default', 'VersionCheck');
  const validIR = result.component;

  assert.equal(validIR.version, 6);
  assert.doesNotThrow(() => validateComponent(validIR));

  // Analysis envelope and static compiler status version invariants.
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  assert.equal(analysis.schemaVersion, 1);
  assert.equal(analysis.languageVersion, '0.4');
  assert.equal(analysis.ruleSetVersion, '0.4.0');
  assert.equal(analysis.compilerVersion, '0.4.0');
  assert.equal(COMPILER_STATUS.frontend.languageVersion, '0.4');
  assert.equal(COMPILER_STATUS.legacyImplementation, 'retired');

  // Historical / future / non-integer IR versions must fail closed with ComponentIRDiagnostic.
  for (const badVersion of [0, 1, 5, 7, '6', null, undefined, Number.NaN]) {
    assert.throws(
      () => validateComponent({ ...validIR, version: badVersion }),
      (err) => {
        assert.ok(
          err instanceof ComponentIRDiagnostic,
          `expected ComponentIRDiagnostic for ${String(badVersion)}`
        );
        assert.equal(err.code, 'ir-shape');
        assert.equal(err.category, 'invalid-ir');
        assert.match(err.message, /Unsupported IR version/);
        return true;
      }
    );
  }

  // Malformed root envelopes must fail closed instead of coercing defaults.
  for (const malformed of [
    null,
    [],
    { ...validIR, types: null },
    { ...validIR, keys: 'bad' },
    { ...validIR, externs: {} },
    { ...validIR, components: null },
    { ...validIR, view: null },
  ]) {
    assert.throws(
      () => validateComponent(malformed),
      (err) => {
        assert.ok(err instanceof ComponentIRDiagnostic);
        assert.equal(err.code, 'ir-shape');
        assert.equal(err.category, 'invalid-ir');
        return true;
      }
    );
  }
});

test('C59: legacy 0.3 authoring patterns, ambient globals, and non-authoring hooks fail closed with located diagnostics', (t) => {
  const cases = [
    {
      name: 'importing @proto.ui/core 0.3 runtime APIs directly in closed-world .proto.ts',
      source: `import { definePrototype } from '@proto.ui/core';
export default definePrototype({
  name: 'legacy-import',
  setup(def) {
    const on = def.state.bool('on', false);
    def.expose.state('on', on);
    return (r) => r.slot();
  },
});
`,
    },
    {
      name: 'ambient DOM global access (window/document)',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'dom-global',
  setup(def) {
    const label = def.state.define<string>('label', { initialize: () => window.document.title });
    def.expose.state('label', label);
    return (r) => r.el('span', {}, [r.get(label)]);
  },
});
`,
    },
    {
      name: 'legacy def.lifecycle.onMounted asserted via any',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'legacy-lifecycle',
  setup(def) {
    const act = def.action('mount', () => {});
    (def.lifecycle as any).onMounted(act);
    return (r) => r.el('div');
  },
});
`,
      expectedCapabilityKey: 'lifecycle',
    },
    {
      name: 'dynamic runtime HTML tag',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'dynamic-tag',
  setup(def) {
    const flag = def.state.define<boolean>('flag', { initialize: () => true });
    return (r) => r.el(r.get(flag) ? 'button' : 'span');
  },
});
`,
      expectedCapabilityKey: 'producer/view-tag',
    },
    {
      name: 'unknown prop schema type asserted via any',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'bad-prop',
  setup(def) {
    def.props.define({ count: { type: 'integer', default: 1 } } as any);
    return (r) => r.el('div');
  },
});
`,
      expectedCapabilityKey: 'props',
    },
  ];

  for (const [idx, item] of cases.entries()) {
    const { dir, tsconfigPath } = createTempProject(t, {
      [`case-${idx}.proto.ts`]: item.source,
    });
    const entry = path.join(dir, `case-${idx}.proto.ts`);
    const program = createProtoProgram({
      rootNames: [entry],
      currentDirectory: dir,
      project: tsconfigPath,
    });
    const produced = produceComponentIR(program, {
      fileName: entry,
      publicName: `RejectCase${idx}`,
    });
    assert.equal(produced.status, 'unavailable', `${item.name} must not produce IR`);
    assert.equal(produced.component, undefined, `${item.name} must not emit component`);
    assert.ok(produced.diagnostics.length > 0, `${item.name} must report diagnostics`);
    assert.ok(
      produced.diagnostics.some((d) => d.location && d.location.line > 0),
      `${item.name} must report located source span: ${JSON.stringify(produced.diagnostics)}`
    );
    if (item.expectedCapabilityKey) {
      assert.ok(
        produced.diagnostics.some((d) => d.capabilityKey === item.expectedCapabilityKey),
        `${item.name} expected capabilityKey=${item.expectedCapabilityKey}, got ${JSON.stringify(produced.diagnostics)}`
      );
    }
  }
});

test('C59: React minimumReact floor checks and compile-cli fail-closed rules preserve existing outputs', (t) => {
  // React minimum-host boundary rules.
  assert.equal(supportsEarlierReact(undefined), true);
  assert.equal(supportsEarlierReact('18.3'), true);
  assert.equal(supportsEarlierReact('19.0'), true);
  assert.equal(supportsEarlierReact('19.1'), true);
  assert.equal(supportsEarlierReact('19.2'), false);
  assert.throws(() => supportsEarlierReact('18.2'), RangeError);
  assert.throws(() => supportsEarlierReact('17.0'), RangeError);
  assert.throws(() => supportsEarlierReact('19'), TypeError);
  assert.throws(() => supportsEarlierReact('latest'), TypeError);

  const sentinel = '// EXISTING ARTIFACT SENTINEL — MUST NOT BE OVERWRITTEN\n';
  const validSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'cli-valid',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const bump = def.action('bump', (run) => { run.set(count, run.get(count) + 1); });
    def.expose.state('count', count);
    def.expose.action('bump', bump);
    return (r) => r.el('button', {}, ['ok']);
  },
});
`;
  const invalidSource = `import { definePrototype } from '@proto.ui/core';
export default definePrototype({
  name: 'cli-legacy',
  setup(def) {
    def.state.bool('on', false);
    return (r) => r.slot();
  },
});
`;

  const { dir } = createTempProject(t, {
    'valid.proto.ts': validSource,
    'legacy.proto.ts': invalidSource,
    'existing-out.ts': sentinel,
  });
  const outFile = path.join(dir, 'existing-out.ts');

  const runCli = (args) =>
    spawnSync(process.execPath, [cliEntry, ...args], { cwd: dir, encoding: 'utf8' });

  // Unknown target -> exit 64, existing output untouched.
  const badTarget = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'qt',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badTarget.status, 64, badTarget.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Target-mismatched ABI flags -> exit 64, existing output untouched.
  const badMinReact = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'vue3',
    '--minimum-react',
    '19.2',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badMinReact.status, 64, badMinReact.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  const badTrustedGpui = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'gpui',
    '--trusted-host-types',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badTrustedGpui.status, 64, badTrustedGpui.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  const badSourcemapFlutter = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'flutter',
    '--sourcemap',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badSourcemapFlutter.status, 64, badSourcemapFlutter.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Unsupported React version floor (< 18.3) -> non-zero exit, existing output untouched.
  const badReactFloor = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'react',
    '--minimum-react',
    '18.2',
    '--out',
    'existing-out.ts',
  ]);
  assert.notEqual(badReactFloor.status, 0);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Invalid legacy 0.3 source -> non-zero exit (1 or 2), existing output untouched.
  const legacyFail = runCli([
    'compile',
    'legacy.proto.ts',
    '--target',
    'react',
    '--out',
    'existing-out.ts',
  ]);
  assert.ok(legacyFail.status === 1 || legacyFail.status === 2, legacyFail.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Refusing to overwrite input source file.
  const overwriteInput = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'react',
    '--out',
    'valid.proto.ts',
  ]);
  assert.notEqual(overwriteInput.status, 0);
  assert.equal(readFileSync(path.join(dir, 'valid.proto.ts'), 'utf8'), validSource);
});

// ===========================================================================
// 3. 5-Target Emitted ABI Compatibility Contract Tests
// ===========================================================================
test('C59: 5 official targets preserve public host ABI signatures and fail closed without legacy fallbacks', (t) => {
  const abiSource = `import { definePrototype } from '@proto.ui/core/authoring';

export const AbiContractWidget = definePrototype({
  name: 'abi-contract-widget',
  setup(def) {
    const props = def.props.define({
      label: { type: 'string', default: 'item' },
      step: { type: 'number', default: 1 },
      optionalTag: { type: 'string', optional: true },
    });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const summary = def.derive('summary', (read) => {
      const tag = read.get(props.optionalTag);
      const suffix = tag.kind === 'present' ? ':' + tag.value : '';
      return read.get(props.label) + suffix;
    });
    const changed = def.expose.event<number>('changed');
    const bump = def.action('bump', (run): number => {
      const next = run.get(count) + run.get(props.step);
      run.set(count, next);
      run.emit(changed, next);
      return next;
    });
    const pressBump = def.action('pressBump', (run) => {
      const next = run.get(count) + run.get(props.step);
      run.set(count, next);
      run.emit(changed, next);
    });
    def.expose.state('count', count);
    def.expose.state('summary', summary);
    def.expose.action('bump', bump);
    def.event.on('press.commit', pressBump);
    return (r) => r.el('button', {}, [r.get(summary)]);
  },
});
`;
  const { dir, tsconfigPath } = createTempProject(t, { 'abi-widget.proto.ts': abiSource });
  const entry = path.join(dir, 'abi-widget.proto.ts');
  const { result } = produceFromFile(
    entry,
    dir,
    tsconfigPath,
    'AbiContractWidget',
    'AbiContractWidget'
  );
  const ir = result.component;

  // --- React ABI ---
  const reactEarlier = emitReact(ir, { minimumReact: '18.3' });
  const reactModern = emitReact(ir, { minimumReact: '19.2' });
  typecheckNativeModule([reactEarlier], 'react');
  typecheckNativeModule([reactModern], 'react');
  assert.match(reactEarlier, /@proto\.ui\/compiler\/support\/react\/earlier/);
  assert.match(reactModern, /@proto\.ui\/compiler\/support\/react\/retained/);
  for (const reactCode of [reactEarlier, reactModern]) {
    assert.match(reactCode, /export interface AbiContractWidgetProps\b/);
    assert.match(reactCode, /readonly label\?:/);
    assert.match(reactCode, /readonly step\?:/);
    assert.match(reactCode, /readonly optionalTag\?:/);
    assert.match(reactCode, /readonly onChanged\?:/);
    assert.match(reactCode, /readonly ref\?:/);
    assert.match(reactCode, /export interface AbiContractWidgetProjection\b/);
    assert.match(reactCode, /readonly count: number/);
    assert.match(reactCode, /readonly summary: string/);
    assert.match(reactCode, /export interface AbiContractWidgetHandle\b/);
    assert.match(reactCode, /bump\(\): ActionDispatch<number>/);
    assert.match(reactCode, /forwardRef<AbiContractWidgetHandle, AbiContractWidgetProps>/);
    assert.match(reactCode, /export \{ AbiContractWidget \}/);
  }

  // --- Vue 3 ABI ---
  const vue3Code = emitVue3(ir);
  typecheckNativeModule([vue3Code], 'vue3');
  assert.match(vue3Code, /defineComponent\(/);
  assert.match(vue3Code, /name:\s*["']AbiContractWidget["']/);
  assert.match(vue3Code, /props:\s*\{/);
  assert.match(vue3Code, /emits:\s*\{[\s\S]*?\bchanged:\s*\(_v:\s*number\)\s*=>\s*true/);
  assert.match(vue3Code, /expose\(/);
  assert.match(vue3Code, /export interface AbiContractWidgetHandle\b/);
  assert.match(vue3Code, /export \{ AbiContractWidget \}/);

  // --- Vue 2 ABI ---
  const vue2Code = emitVue2(ir);
  typecheckNativeModule([vue2Code], 'vue2');
  assert.match(vue2Code, /Vue\.extend\(/);
  assert.match(vue2Code, /name:\s*["']AbiContractWidget["']/);
  assert.match(vue2Code, /props:\s*\{/);
  assert.match(vue2Code, /Symbol\(\)/, 'Vue 2 must isolate private state on a hidden Symbol');
  assert.match(
    vue2Code,
    /return \{\s*\};/,
    'Vue 2 data() must return empty object to keep closure private'
  );
  assert.match(vue2Code, /computed:\s*\{[\s\S]*handle\(\): AbiContractWidgetHandle/);
  assert.match(vue2Code, /\$emit\(["']changed["']/);
  assert.match(vue2Code, /export \{ AbiContractWidget \}/);

  // --- Web Components ABI ---
  const wcCode = emitWebComponents(ir);
  typecheckNativeModule([wcCode], 'web-components');
  assert.match(wcCode, /class AbiContractWidget extends HTMLElement/);
  assert.match(wcCode, /connectedCallback\(\)/);
  assert.match(wcCode, /disconnectedCallback\(\)/);
  assert.match(wcCode, /get label\(\)/);
  assert.match(wcCode, /set label\(/);
  assert.match(wcCode, /get count\(\)/);
  assert.match(wcCode, /bump\(\)/);
  assert.match(wcCode, /dispatchEvent\(new \([^)]*CustomEvent\)\(["']changed["']/);
  assert.match(wcCode, /export \{ AbiContractWidget \}/);

  // Web Components must reject HTMLElement member collisions fail-closed.
  const collisionSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'wc-collision',
  setup(def) {
    const act = def.action('connectedCallback', () => {});
    def.expose.action('connectedCallback', act);
    return (r) => r.el('div');
  },
});
`;
  const { dir: colDir, tsconfigPath: colTsconfig } = createTempProject(t, {
    'collision.proto.ts': collisionSource,
  });
  const colIR = produceFromFile(
    path.join(colDir, 'collision.proto.ts'),
    colDir,
    colTsconfig,
    'default',
    'WcCollision'
  ).result.component;
  assert.throws(
    () => emitWebComponents(colIR),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic);
      assert.equal(err.code, 'host-name');
      assert.equal(err.category, 'backend-missing');
      return true;
    }
  );

  // --- GPUI Rust ABI ---
  const gpuiCode = emitGpui(ir);
  assert.match(gpuiCode, /pub struct AbiContractWidgetProps\b/);
  assert.match(gpuiCode, /impl AbiContractWidgetProps[\s\S]*pub fn new\(/);
  assert.match(gpuiCode, /impl Default for AbiContractWidgetProps/);
  assert.match(gpuiCode, /pub struct AbiContractWidgetProjection\b/);
  assert.match(gpuiCode, /pub enum AbiContractWidgetSignal\b/);
  assert.match(gpuiCode, /impl g::EventEmitter<AbiContractWidgetSignal> for AbiContractWidget/);
  assert.match(gpuiCode, /pub struct AbiContractWidgetActions<'a, 'app>/);
  assert.match(gpuiCode, /pub fn bump\(&mut self\)/);
  assert.match(gpuiCode, /pub fn new\(/);
  assert.match(
    gpuiCode,
    /pub fn set_props\(\s*&mut self,\s*props:\s*AbiContractWidgetProps,\s*cx:\s*&mut Cx<Self>,?\s*\)/
  );
  assert.match(gpuiCode, /pub fn actions<'a, 'app>\(/);

  // GPUI must fail closed (never silently fall back) on an event it never reports.
  const cancelSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'gpui-cancel-reject',
  setup(def) {
    def.event.on('pointer.cancel', def.action('cancel', () => undefined));
    return (r) => r.el('div');
  },
});
`;
  const { dir: cancelDir, tsconfigPath: cancelTsconfig } = createTempProject(t, {
    'cancel.proto.ts': cancelSource,
  });
  const cancelIR = produceFromFile(
    path.join(cancelDir, 'cancel.proto.ts'),
    cancelDir,
    cancelTsconfig,
    'default',
    'GpuiCancelReject'
  ).result.component;
  assert.throws(
    () => emitGpui(cancelIR),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic);
      assert.equal(err.code, 'host-lowering');
      assert.equal(err.category, 'backend-missing');
      return true;
    }
  );
});

// ===========================================================================
// 4. Document-to-Code Consistency Check
// ===========================================================================
test('C59: compatibility-and-migration.md stays aligned with package manifests, Cargo.toml, COMPILER_STATUS, and TARGET_DESCRIPTIONS', (t) => {
  const docPath = path.join(repoRoot, 'packages/compiler/docs/compatibility-and-migration.md');
  const pkgReadmePath = path.join(repoRoot, 'packages/compiler/README.md');
  const internalReadmePath = path.join(repoRoot, 'internal/compiler/README.md');
  const compilerPkgPath = path.join(repoRoot, 'packages/compiler/package.json');
  const gpuiCargoPath = path.join(repoRoot, 'packages/compiler/support/gpui/Cargo.toml');

  assert.ok(existsSync(docPath), 'Missing packages/compiler/docs/compatibility-and-migration.md');
  const doc = readFileSync(docPath, 'utf8');
  const pkgReadme = readFileSync(pkgReadmePath, 'utf8');
  const internalReadme = readFileSync(internalReadmePath, 'utf8');
  const compilerPkg = JSON.parse(readFileSync(compilerPkgPath, 'utf8'));
  const gpuiCargo = readFileSync(gpuiCargoPath, 'utf8');

  // Linked from both compiler READMEs.
  assert.ok(
    pkgReadme.includes('docs/compatibility-and-migration.md'),
    'packages/compiler/README.md must link to docs/compatibility-and-migration.md'
  );
  assert.ok(
    internalReadme.includes('../../packages/compiler/docs/compatibility-and-migration.md'),
    'internal/compiler/README.md must link to ../../packages/compiler/docs/compatibility-and-migration.md'
  );

  // Version & manifest consistency.
  const gpuiEdition = /edition\s*=\s*"([^"]+)"/.exec(gpuiCargo)?.[1];
  const gpuiSupportVersion = /version\s*=\s*"([^"]+)"/.exec(gpuiCargo)?.[1];
  const gpuiDepVersion = /gpui\s*=\s*\{\s*version\s*=\s*"([^"]+)"/.exec(gpuiCargo)?.[1];
  const gpuiRev = /rev\s*=\s*"([0-9a-f]+)"/.exec(gpuiCargo)?.[1];
  assert.ok(gpuiEdition && gpuiSupportVersion && gpuiDepVersion && gpuiRev);

  const vue2Locked = String(compilerPkg.devDependencies.vue2).replace(/^npm:vue@/, '');
  const { dir, tsconfigPath } = createTempProject(t, {
    'doc-check.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'doc-check', setup: () => (r) => r.el('div') });
`,
  });
  const analysis = analyzeProtoProgram(
    createProtoProgram({
      rootNames: [path.join(dir, 'doc-check.proto.ts')],
      currentDirectory: dir,
      project: tsconfigPath,
    }),
    { target: 'react' }
  );

  const expectedSnippets = [
    compilerPkg.engines.node,
    compilerPkg.dependencies.typescript,
    compilerPkg.devDependencies.vue,
    vue2Locked,
    gpuiEdition,
    gpuiSupportVersion,
    gpuiDepVersion,
    gpuiRev.slice(0, 12),
    COMPILER_STATUS.frontend.languageVersion,
    COMPILER_STATUS.legacyImplementation,
    analysis.ruleSetVersion,
    analysis.compilerVersion,
    `\`${analysis.schemaVersion}\``,
    '`6`',
  ];
  for (const snippet of expectedSnippets) {
    assert.ok(
      doc.includes(snippet),
      `compatibility-and-migration.md missing version/fact: ${snippet}`
    );
  }
  assert.ok(
    doc.includes('^18.3.0') && doc.includes('^19.0.0'),
    'compatibility-and-migration.md must match compiler peerDependencies React range'
  );

  // Every target in PROTO_TARGETS / TARGET_DESCRIPTIONS must be accurately documented.
  for (const target of PROTO_TARGETS) {
    const desc = TARGET_DESCRIPTIONS[target];
    const status = COMPILER_STATUS.targets[target];
    const rowPattern = new RegExp(
      `\\|\\s*\`${target}\`\\s*\\|[^\\n]*\`${status}\`[^\\n]*\\|\\s*\`${desc.language}\`\\s*\\(\`${desc.fileExtension.replace('.', '\\.')}\`\\)\\s*\\|\\s*\`${desc.publication}\`\\s*\\|\\s*\`${desc.events}\`\\s*\\|\\s*\`${desc.ownership}\`\\s*\\|`
    );
    assert.match(
      doc,
      rowPattern,
      `compatibility-and-migration.md target table drifted from TARGET_DESCRIPTIONS / COMPILER_STATUS for ${target}`
    );
  }

  // Every portable value export from the shared authoring contract must be listed.
  for (const symbol of coreInternal.AUTHORING_PORTABLE_VALUE_EXPORTS) {
    assert.ok(
      doc.includes(`\`${symbol}\``),
      `compatibility-and-migration.md missing portable authoring export: ${symbol}`
    );
  }
  for (const symbol of coreInternal.AUTHORING_HOST_ONLY_VALUE_EXPORTS) {
    assert.ok(
      doc.includes(`\`${symbol}\``),
      `compatibility-and-migration.md missing host-only authoring export: ${symbol}`
    );
  }

  // Guard against obsolete 0.2 or 0.3-rc framing.
  assert.ok(
    doc.includes('`v0.3`'),
    'compatibility-and-migration.md must frame v0.3 as official release'
  );
  assert.doesNotMatch(
    doc,
    /\b0\.3-rc\b/i,
    'compatibility-and-migration.md must not reintroduce 0.3-rc framing'
  );
});
