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
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreRuntime from '@proto.ui/core';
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
import { dispatchPressCommit } from './fixtures/dom-gestures.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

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

// ---------------------------------------------------------------------------
// Real multi-component 0.4 migrated project fixture (used identically by BOTH
// React Adapter runtime execution AND the 0.4 compiler pipeline).
// ---------------------------------------------------------------------------
const MIGRATED_PROJECT_SOURCE = `import {
  createContextKey,
  definePrototype,
  tw,
} from '@proto.ui/core/authoring';

export const MigrationToggle = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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

    return (r) => r.slot();
  },
});

export const MigrationCounter = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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

    return (r) => r.slot();
  },
});

export const THEME_TONE_KEY = createContextKey<string>('migration-theme-tone');

export const MigrationThemeBadge = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'span' }, layout: { kind: 'explicit', targets: { react: 'inline', vue3: 'inline', vue2: 'inline', 'web-components': 'inline', gpui: 'box', flutter: 'box' } } },
  name: 'migration-theme-badge',
  setup(def) {
    const tone = def.context.consume(THEME_TONE_KEY);
    def.expose.state('tone', tone);
    def.rule({ when: (read) => read.get(tone) === 'accent', style: tw('bg-primary') });
    def.rule({ when: (read) => read.get(tone) === 'neutral', style: tw('bg-muted') });
    return (r) => r.get(tone);
  },
});

export const MigrationThemePanel = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'migration-theme-panel',
  setup(def) {
    const props = def.props.define({
      tone: { type: 'enum', options: ['neutral', 'accent'], default: 'neutral' },
    });
    def.context.provide(THEME_TONE_KEY, (read) => read.get(props.tone));
    return (r) => r.child(MigrationThemeBadge, { key: 'badge', props: {} });
  },
});
`;

// Real 0.3 prototype project using @proto.ui/core runtime APIs.
const LEGACY_03_PROJECT_SOURCE = `import { createContextKey, definePrototype, tw } from '@proto.ui/core';

export const LegacyToggle = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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

export const LegacyCounter = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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

export const LegacyThemeProvider = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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

export const LegacyThemeBadge = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'span' }, layout: { kind: 'explicit', targets: { react: 'inline', vue3: 'inline', vue2: 'inline', 'web-components': 'inline', gpui: 'box', flutter: 'box' } } },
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
    '@proto.ui/core': coreRuntime,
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
    rootEl: () => el,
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
      trace.push([
        label,
        {
          tone: styled.textContent,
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'version-check',
  setup() {
    return (r) => 'ok';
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'dom-global',
  setup(def) {
    const label = def.state.define<string>('label', { initialize: () => window.document.title });
    def.expose.state('label', label);
    return (r) => r.get(label);
  },
});
`,
    },
    {
      name: 'legacy def.lifecycle.onMounted asserted via any',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'legacy-lifecycle',
  setup(def) {
    const act = def.action('mount', () => {});
    (def.lifecycle as any).onMounted(act);
    return (r) => null;
  },
});
`,
      expectedCapabilityKey: 'lifecycle',
    },
    {
      name: 'dynamic runtime HTML tag',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'bad-prop',
  setup(def) {
    def.props.define({ count: { type: 'integer', default: 1 } } as any);
    return (r) => null;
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
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
  name: 'cli-valid',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const bump = def.action('bump', (run) => { run.set(count, run.get(count) + 1); });
    def.expose.state('count', count);
    def.expose.action('bump', bump);
    return (r) => 'ok';
  },
});
`;
  const invalidSource = `import { definePrototype } from '@proto.ui/core';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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

export const AbiContractWidget = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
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
    return (r) => r.get(summary);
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'wc-collision',
  setup(def) {
    const act = def.action('connectedCallback', () => {});
    def.expose.action('connectedCallback', act);
    return (r) => null;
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
  const startSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'gpui-start-reject',
  setup(def) {
    def.event.on('press.start', def.action('start', () => undefined));
    return (r) => null;
  },
});
`;
  const { dir: startDir, tsconfigPath: startTsconfig } = createTempProject(t, {
    'start.proto.ts': startSource,
  });
  const startIR = produceFromFile(
    path.join(startDir, 'start.proto.ts'),
    startDir,
    startTsconfig,
    'default',
    'GpuiStartReject'
  ).result.component;
  assert.throws(
    () => emitGpui(startIR),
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
  const gpuiDepVersion = /^gpui = \{ version = "=([^"]+)"/m.exec(gpuiCargo)?.[1];
  const gpuiRust = /^rust-version = "([^"]+)"/m.exec(gpuiCargo)?.[1];
  assert.ok(gpuiEdition && gpuiSupportVersion && gpuiDepVersion && gpuiRust);

  const vue2Locked = String(compilerPkg.devDependencies.vue2).replace(/^npm:vue@/, '');
  const { dir, tsconfigPath } = createTempProject(t, {
    'doc-check.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'doc-check', setup: () => (r) => null });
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
    `Rust \`${gpuiRust}\` or later`,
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

// ===========================================================================
// 5. External on-disk 0.3 consumer project migration and ABI content digests
// ===========================================================================
import { cpSync, readdirSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import ts from 'typescript';

const c59ExtFixtureDir = path.join(
  repoRoot,
  'packages/compiler/test/fixtures/c59-external-03-project'
);
const c59ExtAbiLockPath = path.join(c59ExtFixtureDir, 'expected-abi-lock.json');
const c59ExtAbiLockSchema = 'proto.ui/c59-external-abi-lock@1';

const c59ExtComponentSpecs = [
  { exportName: 'ExternalToggle', file: 'src/toggle.proto.ts' },
  { exportName: 'ExternalCounter', file: 'src/counter.proto.ts' },
  { exportName: 'ExternalThemePanel', file: 'src/theme-panel.proto.ts' },
  { exportName: 'ExternalThemeBadge', file: 'src/theme-badge.proto.ts' },
];
const c59ExtTargetNames = ['react', 'vue3', 'vue2', 'web-components'];
const c59ExtWebEmitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

function c59ExtCopyFixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'proto-c59-ext-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(c59ExtFixtureDir, dir, { recursive: true });
  return dir;
}

async function c59ExtBundleRuntime(projectDir, bootstrapName, extraExternal = []) {
  const adapterPath = path.join(repoRoot, 'packages/adapters/react/src/index.ts');
  const bootstrapPath = path.join(projectDir, bootstrapName);
  writeFileSync(
    bootstrapPath,
    [
      `export { createReactAdapter } from ${JSON.stringify(adapterPath)};`,
      `export * from './src/index.ts';`,
      '',
    ].join('\n'),
    'utf8'
  );
  const result = await build({
    entryPoints: [bootstrapPath],
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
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
      ...extraExternal,
    ],
  });
  const mod = { exports: {} };
  const deps = {
    react: require('react'),
    '@proto.ui/core': coreRuntime,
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

// Bounded 0.3 -> 0.4 AST-driven codemod: all semantic literals (prop types/defaults/options,
// state initializers, rule tokens and thresholds, event/expose names, context keys and field names,
// payload fields) are read from the input file AST; only idiomatic 0.4 structure skeletons are fixed.

const C59_EXT_STATE_TYPE_MAP = {
  bool: 'boolean',
  numberDiscrete: 'number',
  string: 'string',
};
const C59_EXT_WHEN_OP_MAP = {
  eq: '===',
  neq: '!==',
  gte: '>=',
  lte: '<=',
  gt: '>',
  lt: '<',
};

function c59ExtPropKeyText(name, sf) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return name.getText(sf);
}

function c59ExtFindObjectPropNode(obj, key) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return undefined;
  return obj.properties.find(
    (p) => ts.isPropertyAssignment(p) && c59ExtPropKeyText(p.name, obj.getSourceFile()) === key
  );
}

function c59ExtWalkNodes(root, fn) {
  const visit = (n) => {
    fn(n);
    ts.forEachChild(n, visit);
  };
  visit(root);
}

function c59ExtIsDefNsCall(node, ns, method) {
  if (!node || !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return false;
  }
  const access = node.expression;
  if (access.name.text !== method) return false;
  const target = access.expression;
  if (!ts.isPropertyAccessExpression(target)) return false;
  return target.name.text === ns && target.expression.getText(node.getSourceFile()) === 'def';
}

function c59ExtFindDefCall(setupNode, ns, method) {
  const sf = setupNode.getSourceFile();
  let found;
  const visit = (n) => {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const ok =
        ns === ''
          ? ts.isPropertyAccessExpression(n.expression) &&
            n.expression.name.text === method &&
            n.expression.expression.getText(sf) === 'def'
          : c59ExtIsDefNsCall(n, ns, method);
      if (ok) {
        found = n;
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(setupNode);
  return found;
}

function c59ExtFindAllDefCalls(setupNode, ns, method) {
  const sf = setupNode.getSourceFile();
  const out = [];
  c59ExtWalkNodes(setupNode, (n) => {
    if (!ts.isCallExpression(n)) return;
    const ok =
      ns === ''
        ? ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === method &&
          n.expression.expression.getText(sf) === 'def'
        : c59ExtIsDefNsCall(n, ns, method);
    if (ok) out.push(n);
  });
  return out;
}

function c59ExtFindTwTokenText(ruleObj) {
  let tokenNode;
  c59ExtWalkNodes(ruleObj, (n) => {
    if (
      tokenNode === undefined &&
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 'tw' &&
      n.arguments[0] &&
      ts.isStringLiteral(n.arguments[0])
    ) {
      tokenNode = n.arguments[0];
    }
  });
  assert.ok(tokenNode, 'def.rule AST contains tw(stringLiteral) token');
  return tokenNode.getText();
}

function c59ExtTranslateWhenExpr(whenExpr) {
  assert.ok(
    ts.isCallExpression(whenExpr) &&
      ts.isPropertyAccessExpression(whenExpr.expression) &&
      ts.isCallExpression(whenExpr.expression.expression),
    'bounded codemod expects w.state(ref).<op>(value) when expression'
  );
  const opAccess = whenExpr.expression;
  const stateCall = opAccess.expression;
  const op = opAccess.name.text;
  const jsOp = C59_EXT_WHEN_OP_MAP[op];
  assert.ok(jsOp, `bounded codemod supports comparison operator ${op}`);
  const stateArg = stateCall.arguments[0];
  assert.ok(stateArg && ts.isIdentifier(stateArg), 'when state reference is a local identifier');
  const stateVar = stateArg.text;
  const cmpArg = whenExpr.arguments[0];
  assert.ok(cmpArg, 'comparison argument present');
  const cmpText = cmpArg.getText();
  if (op === 'eq' && cmpArg.kind === ts.SyntaxKind.TrueKeyword) return `read.get(${stateVar})`;
  if (op === 'eq' && cmpArg.kind === ts.SyntaxKind.FalseKeyword) return `!read.get(${stateVar})`;
  return `read.get(${stateVar}) ${jsOp} ${cmpText}`;
}

function c59ExtIsProvidedPropName(expr) {
  let found;
  c59ExtWalkNodes(expr, (n) => {
    if (
      !found &&
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'isProvided' &&
      n.arguments[0] &&
      ts.isStringLiteral(n.arguments[0])
    ) {
      found = n.arguments[0].text;
    }
  });
  assert.ok(found, 'isProvided prop literal argument found');
  return found;
}

function c59ExtPropsPropNameFromExpr(expr, snapshotVars) {
  const sf = expr.getSourceFile();
  let found;
  c59ExtWalkNodes(expr, (n) => {
    if (found || !ts.isPropertyAccessExpression(n)) return;
    const prop = n.name.text;
    if (prop === 'get' || prop === 'props' || prop === 'isProvided') return;
    const baseNode = n.expression;
    const isPropsGetCall =
      ts.isCallExpression(baseNode) &&
      ts.isPropertyAccessExpression(baseNode.expression) &&
      baseNode.expression.name.text === 'get' &&
      ts.isPropertyAccessExpression(baseNode.expression.expression) &&
      baseNode.expression.expression.name.text === 'props';
    if (snapshotVars.has(baseNode.getText(sf)) || isPropsGetCall) {
      found = prop;
    }
  });
  assert.ok(
    found,
    'props property access found in expression AST: ' +
      expr.getText(sf) +
      ' snapshots=' +
      Array.from(snapshotVars).join(',')
  );
  return found;
}

function c59ExtFindStateSetCalls(expr, stateVarSet) {
  const out = [];
  c59ExtWalkNodes(expr, (n) => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'set' &&
      ts.isIdentifier(n.expression.expression) &&
      stateVarSet.has(n.expression.expression.text)
    ) {
      out.push(n);
    }
  });
  return out;
}

function c59ExtBuildPressExpr(node, stateVarSet, reader) {
  if (ts.isIdentifier(node) || ts.isNumericLiteral(node) || ts.isStringLiteral(node)) {
    return node.getText();
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return node.getText();
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return `!${c59ExtBuildPressExpr(node.operand, stateVarSet, reader)}`;
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.getText();
    return `(${c59ExtBuildPressExpr(node.left, stateVarSet, reader)} ${op} ${c59ExtBuildPressExpr(node.right, stateVarSet, reader)})`;
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'get' &&
    ts.isIdentifier(node.expression.expression) &&
    stateVarSet.has(node.expression.expression.text)
  ) {
    return `${reader}.get(${node.expression.expression.text})`;
  }
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'Number' &&
    node.arguments[0]
  ) {
    const inner = node.arguments[0];
    const target = ts.isBinaryExpression(inner) ? inner.left : inner;
    return `${reader}.get(props.${c59ExtPropsPropNameFromExpr(target, new Set())})`;
  }
  throw new Error('Bounded codemod cannot translate expression AST node');
}

function c59ExtInferPayloadFieldType(expr, localInits, statesByVar, seen = new Set()) {
  if (ts.isStringLiteral(expr)) return 'string';
  if (ts.isNumericLiteral(expr)) return 'number';
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.ExclamationToken)
    return 'boolean';
  if (ts.isBinaryExpression(expr))
    return c59ExtInferPayloadFieldType(expr.left, localInits, statesByVar, seen);
  if (
    ts.isCallExpression(expr) &&
    ts.isPropertyAccessExpression(expr.expression) &&
    expr.expression.name.text === 'get' &&
    ts.isIdentifier(expr.expression.expression)
  ) {
    const st = statesByVar.get(expr.expression.expression.text);
    if (st) return st.tsType;
  }
  if (ts.isIdentifier(expr)) {
    if (seen.has(expr.text)) throw new Error('recursive local payload binding');
    if (statesByVar.has(expr.text)) return statesByVar.get(expr.text).tsType;
    const init = localInits.get(expr.text);
    if (init) {
      const next = new Set(seen);
      next.add(expr.text);
      return c59ExtInferPayloadFieldType(init, localInits, statesByVar, next);
    }
  }
  throw new Error('Cannot infer event payload field type from AST');
}

function c59ExtExtractSetupFn(sourceFile) {
  const metas = c59ExtInspectPrototypeModule(sourceFile.text, sourceFile.fileName);
  assert.equal(metas.length, 1, `${sourceFile.fileName} declares one definePrototype export`);
  let setupNode;
  for (const st of sourceFile.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (d.initializer && ts.isCallExpression(d.initializer)) {
        const obj = d.initializer.arguments[0];
        if (obj && ts.isObjectLiteralExpression(obj)) {
          const p = obj.properties.find(
            (m) =>
              (ts.isPropertyAssignment(m) || ts.isMethodDeclaration(m)) &&
              c59ExtPropKeyText(m.name, sourceFile) === 'setup'
          );
          if (p) setupNode = ts.isMethodDeclaration(p) ? p.body : p.initializer;
        }
      }
    }
  }
  assert.ok(setupNode, 'setup function body found');
  return { setupNode, meta: metas[0] };
}

function c59ExtFindImportSpecifier(sourceFile, localName) {
  for (const st of sourceFile.statements) {
    if (
      ts.isImportDeclaration(st) &&
      st.moduleSpecifier &&
      ts.isStringLiteral(st.moduleSpecifier) &&
      st.importClause &&
      st.importClause.namedBindings &&
      ts.isNamedImports(st.importClause.namedBindings) &&
      st.importClause.namedBindings.elements.some((el) => el.name.text === localName)
    ) {
      return st.moduleSpecifier.text;
    }
  }
  return undefined;
}

function c59ExtUnwrapParens(node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) cur = cur.expression;
  return cur;
}

function c59ExtDefCallInfo(node, sf) {
  if (!node || !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return null;
  }
  const method = node.expression.name.text;
  const target = node.expression.expression;
  if (ts.isIdentifier(target) && target.text === 'def') {
    return { ns: '', method, key: method, call: node };
  }
  if (
    ts.isPropertyAccessExpression(target) &&
    ts.isIdentifier(target.expression) &&
    target.expression.text === 'def'
  ) {
    const ns = target.name.text;
    return { ns, method, key: `${ns}.${method}`, call: node };
  }
  return null;
}

function c59ExtAssertNoDefCallsInside(node, sf, label) {
  c59ExtWalkNodes(node, (n) => {
    const info = ts.isCallExpression(n) ? c59ExtDefCallInfo(n, sf) : null;
    assert.ok(
      !info,
      `bounded codemod explicit rejection: nested def.${info ? info.key : ''} call inside ${label}`
    );
  });
}

function c59ExtIsPropsGetCall(expr, sf) {
  const u = c59ExtUnwrapParens(expr);
  return Boolean(
    u &&
    ts.isCallExpression(u) &&
    u.arguments.length === 0 &&
    ts.isPropertyAccessExpression(u.expression) &&
    u.expression.name.text === 'get' &&
    (u.expression.expression.getText(sf) === 'run.props' ||
      u.expression.expression.getText(sf) === 'props')
  );
}

function c59ExtPurePropsSnapshotAliasName(st, stateVarSet, sf) {
  if (!st || !ts.isVariableStatement(st) || st.declarationList.declarations.length !== 1)
    return null;
  const d = st.declarationList.declarations[0];
  if (
    !ts.isIdentifier(d.name) ||
    stateVarSet.has(d.name.text) ||
    !d.initializer ||
    !c59ExtIsPropsGetCall(d.initializer, sf)
  ) {
    return null;
  }
  return d.name.text;
}

function c59ExtIsSimpleIsProvidedCall(expr, sf) {
  const u = c59ExtUnwrapParens(expr);
  if (
    u &&
    ts.isCallExpression(u) &&
    u.arguments.length === 1 &&
    ts.isStringLiteral(u.arguments[0]) &&
    ts.isPropertyAccessExpression(u.expression) &&
    u.expression.name.text === 'isProvided' &&
    (u.expression.expression.getText(sf) === 'run.props' ||
      u.expression.expression.getText(sf) === 'props')
  ) {
    return u.arguments[0].text;
  }
  return null;
}

function c59ExtPropPassthroughPropName(expr, snapshotVars, props, sf) {
  const u = expr ? c59ExtUnwrapParens(expr) : null;
  if (!u) return null;
  if (
    ts.isCallExpression(u) &&
    u.arguments.length === 1 &&
    ts.isIdentifier(u.expression) &&
    (u.expression.text === 'Boolean' || u.expression.text === 'Number')
  ) {
    const inner = c59ExtPropPassthroughPropName(u.arguments[0], snapshotVars, props, sf);
    if (!inner) return null;
    const spec = props.find((p) => p.name === inner);
    if (!spec) return null;
    if (u.expression.text === 'Boolean' && spec.typeValue !== 'boolean') return null;
    if (u.expression.text === 'Number' && spec.typeValue !== 'number') return null;
    return inner;
  }
  if (ts.isPropertyAccessExpression(u)) {
    const propName = u.name.text;
    if (!props.some((p) => p.name === propName)) return null;
    const base = c59ExtUnwrapParens(u.expression);
    const isPropsReadBase =
      c59ExtIsPropsGetCall(base, sf) || (ts.isIdentifier(base) && snapshotVars.has(base.text));
    return isPropsReadBase ? propName : null;
  }
  return null;
}

function c59ExtSetCallOfStatementItem(item, stateVarSet) {
  if (!item) return null;
  const call = ts.isExpressionStatement(item)
    ? item.expression
    : ts.isCallExpression(item)
      ? item
      : null;
  if (
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.name.text !== 'set' ||
    !ts.isIdentifier(call.expression.expression) ||
    !stateVarSet.has(call.expression.expression.text)
  ) {
    return null;
  }
  return call;
}

function c59ExtSingleBlockSetCall(stmtNode, stateVarSet) {
  if (ts.isBlock(stmtNode)) {
    if (stmtNode.statements.length !== 1) return null;
    return c59ExtSetCallOfStatementItem(stmtNode.statements[0], stateVarSet);
  }
  return c59ExtSetCallOfStatementItem(stmtNode, stateVarSet);
}

function c59ExtRunContextUpdateCallOfItem(item, sf) {
  const expr = item ? (ts.isExpressionStatement(item) ? item.expression : item) : null;
  const u = expr ? c59ExtUnwrapParens(expr) : null;
  if (
    u &&
    ts.isCallExpression(u) &&
    ts.isPropertyAccessExpression(u.expression) &&
    u.expression.name.text === 'update' &&
    ts.isPropertyAccessExpression(u.expression.expression) &&
    u.expression.expression.name.text === 'context' &&
    u.expression.expression.expression.getText(sf) === 'run'
  ) {
    return u;
  }
  return null;
}

function c59ExtValidateNullishPropExpr(expr, fieldName, props, snapshotVars, sf) {
  const u = c59ExtUnwrapParens(expr);
  if (!u) return false;
  if (
    ts.isCallExpression(u) &&
    u.arguments.length === 1 &&
    ts.isIdentifier(u.expression) &&
    (u.expression.text === 'String' ||
      u.expression.text === 'Boolean' ||
      u.expression.text === 'Number')
  ) {
    return c59ExtValidateNullishPropExpr(u.arguments[0], fieldName, props, snapshotVars, sf);
  }
  if (ts.isBinaryExpression(u) && u.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    const leftOk = c59ExtPropPassthroughPropName(u.left, snapshotVars, props, sf) === fieldName;
    const right = c59ExtUnwrapParens(u.right);
    const spec = props.find((p) => p.name === fieldName);
    const rightText =
      right &&
      (ts.isStringLiteral(right) ||
        ts.isNumericLiteral(right) ||
        right.kind === ts.SyntaxKind.TrueKeyword ||
        right.kind === ts.SyntaxKind.FalseKeyword)
        ? right.getText(sf)
        : null;
    const defaultText = spec ? spec.defaultText : null;
    return Boolean(
      leftOk && rightText !== null && defaultText !== null && rightText === defaultText
    );
  }
  return c59ExtPropPassthroughPropName(u, snapshotVars, props, sf) === fieldName;
}

function c59ExtIsSubsumedProvideUpdateItem(item, provideCall, fieldName, props, snapshotVars, sf) {
  const call = c59ExtRunContextUpdateCallOfItem(item, sf);
  if (!call || call.arguments.length !== 2) return false;
  if (call.arguments[0].getText(sf) !== provideCall.arguments[0].getText(sf)) return false;
  const obj = call.arguments[1];
  if (
    !ts.isObjectLiteralExpression(obj) ||
    obj.properties.length !== 1 ||
    !ts.isPropertyAssignment(obj.properties[0]) ||
    c59ExtPropKeyText(obj.properties[0].name, sf) !== fieldName
  ) {
    return false;
  }
  return c59ExtValidateNullishPropExpr(
    obj.properties[0].initializer,
    fieldName,
    props,
    snapshotVars,
    sf
  );
}

function c59ExtIsContextReadFieldArg(expr, subscribeCall, sf) {
  const u = expr ? c59ExtUnwrapParens(expr) : null;
  if (!u || !ts.isPropertyAccessExpression(u)) return false;
  const readCall = c59ExtUnwrapParens(u.expression);
  if (
    !readCall ||
    !ts.isCallExpression(readCall) ||
    !ts.isPropertyAccessExpression(readCall.expression) ||
    readCall.expression.name.text !== 'read' ||
    readCall.expression.expression.getText(sf) !== 'run.context' ||
    readCall.arguments.length !== 1 ||
    readCall.arguments[0].getText(sf) !== subscribeCall.arguments[0].getText(sf)
  ) {
    return false;
  }
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(u.name.text);
}

function c59ExtProvideFieldNameOf(provideCall, props, sf) {
  const valObj = provideCall.arguments[1];
  if (valObj && ts.isObjectLiteralExpression(valObj) && valObj.properties[0]) {
    return c59ExtPropKeyText(valObj.properties[0].name, sf);
  }
  const enumProp = props.find((p) => p.typeValue === 'enum');
  return enumProp ? enumProp.name : (props[0]?.name ?? null);
}

function c59ExtExtractLegacyModel(sourceText, fileName) {
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS
  );
  const { setupNode, meta } = c59ExtExtractSetupFn(sf);

  const defineCall = c59ExtFindDefCall(setupNode, 'props', 'define');
  const defaultsCall = c59ExtFindDefCall(setupNode, 'props', 'setDefaults');
  const defaultsMap = new Map();
  if (defaultsCall) {
    assert.ok(
      defaultsCall.arguments[0] && ts.isObjectLiteralExpression(defaultsCall.arguments[0]),
      'bounded codemod explicit rejection: props.setDefaults requires an object literal argument in ' +
        fileName
    );
    for (const p of defaultsCall.arguments[0].properties) {
      assert.ok(
        ts.isPropertyAssignment(p),
        'bounded codemod explicit rejection: props.setDefaults entry must be a plain property in ' +
          fileName
      );
      defaultsMap.set(c59ExtPropKeyText(p.name, sf), p.initializer.getText(sf));
    }
  }
  const props = [];
  if (
    defineCall &&
    defineCall.arguments[0] &&
    ts.isObjectLiteralExpression(defineCall.arguments[0])
  ) {
    for (const p of defineCall.arguments[0].properties) {
      assert.ok(
        ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(p.initializer),
        'bounded codemod explicit rejection: prop spec must be a plain object property in ' +
          fileName
      );
      const name = c59ExtPropKeyText(p.name, sf);
      const spec = p.initializer;
      const typeProp = c59ExtFindObjectPropNode(spec, 'type');
      assert.ok(typeProp && ts.isStringLiteral(typeProp.initializer), `prop ${name} string type`);
      const typeNode = typeProp.initializer;
      const optionsProp = c59ExtFindObjectPropNode(spec, 'options');
      const defaultInSpec = c59ExtFindObjectPropNode(spec, 'default');
      const defaultExprText = defaultInSpec
        ? defaultInSpec.initializer.getText(sf)
        : defaultsMap.has(name)
          ? defaultsMap.get(name)
          : undefined;
      props.push({
        name,
        typeLit: typeNode.getText(sf),
        typeValue: typeNode.text,
        optionsText: optionsProp ? optionsProp.initializer.getText(sf) : null,
        defaultText: defaultExprText ?? null,
        hasDefault: defaultExprText !== undefined,
      });
    }
  }

  for (const defaultKey of defaultsMap.keys()) {
    assert.ok(
      props.some((p) => p.name === defaultKey),
      `bounded codemod explicit rejection: props.setDefaults key ${defaultKey} is not declared in props.define (${fileName})`
    );
  }

  const states = [];
  for (const st of setupNode.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer || !ts.isCallExpression(d.initializer))
        continue;
      const call = d.initializer;
      if (!ts.isPropertyAccessExpression(call.expression)) continue;
      const access = call.expression;
      if (!ts.isPropertyAccessExpression(access.expression)) continue;
      if (
        access.expression.expression.getText(sf) !== 'def' ||
        access.expression.name.text !== 'state'
      )
        continue;
      const method = access.name.text;
      const tsType = C59_EXT_STATE_TYPE_MAP[method];
      assert.ok(tsType, `bounded codemod supports def.state.${method}`);
      assert.ok(ts.isStringLiteral(call.arguments[0]), 'state name literal');
      states.push({
        varName: d.name.text,
        method,
        tsType,
        stateName: call.arguments[0].text,
        initText: call.arguments[1] ? call.arguments[1].getText(sf) : 'undefined',
      });
    }
  }
  const stateVarSet = new Set(states.map((s) => s.varName));
  const statesByVar = new Map(states.map((s) => [s.varName, s]));

  const stateTypeMethodKeys = Object.keys(C59_EXT_STATE_TYPE_MAP).map((m) => `state.${m}`);
  const supportedDefKeys = new Set([
    'props.define',
    'props.setDefaults',
    ...stateTypeMethodKeys,
    'expose.state',
    'expose.event',
    'lifecycle.onCreated',
    'props.watch',
    'rule',
    'event.on',
    'context.subscribe',
    'context.provide',
  ]);
  const allDefNsCalls = [];
  c59ExtWalkNodes(setupNode, (n) => {
    const info = ts.isCallExpression(n) ? c59ExtDefCallInfo(n, sf) : null;
    if (info) allDefNsCalls.push(info);
  });
  for (const info of allDefNsCalls) {
    assert.ok(
      supportedDefKeys.has(info.key),
      `bounded codemod explicit rejection: unsupported def.${info.key} in ${fileName}: ${info.call.getText(sf).slice(0, 100)}`
    );
  }
  const defKeyCount = (k) => allDefNsCalls.filter((x) => x.key === k).length;
  for (const singletonKey of [
    'props.define',
    'props.setDefaults',
    'lifecycle.onCreated',
    'context.subscribe',
    'context.provide',
  ]) {
    assert.ok(
      defKeyCount(singletonKey) <= 1,
      `bounded codemod explicit rejection: multiple def.${singletonKey} calls in ${fileName}`
    );
  }
  assert.ok(
    defKeyCount('context.subscribe') + defKeyCount('context.provide') <= 1,
    'bounded codemod explicit rejection: context.subscribe combined with context.provide in ' +
      fileName
  );
  const totalStateDefCalls = stateTypeMethodKeys.reduce((n, k) => n + defKeyCount(k), 0);
  assert.ok(
    totalStateDefCalls === states.length,
    `bounded codemod explicit rejection: every def.state call must be a top-level local state binding in ${fileName} (${totalStateDefCalls} vs ${states.length})`
  );

  for (const st of setupNode.statements) {
    if (ts.isReturnStatement(st)) continue;
    if (c59ExtPurePropsSnapshotAliasName(st, stateVarSet, sf)) continue;
    if (ts.isExpressionStatement(st) && c59ExtDefCallInfo(st.expression, sf)) {
      const info = c59ExtDefCallInfo(st.expression, sf);
      assert.ok(
        info.ns !== 'state',
        'bounded codemod explicit rejection: state declaration must bind an identifier in ' +
          fileName
      );
      continue;
    }
    if (ts.isVariableStatement(st)) {
      const okVars = st.declarationList.declarations.every((d) => {
        if (!ts.isIdentifier(d.name) || !d.initializer) return false;
        const info = c59ExtDefCallInfo(d.initializer, sf);
        return Boolean(info && info.ns === 'state' && C59_EXT_STATE_TYPE_MAP[info.method]);
      });
      assert.ok(
        okVars,
        `bounded codemod explicit rejection: unsupported top-level variable statement in ${fileName}: ${st.getText(sf).slice(0, 100)}`
      );
      continue;
    }
    assert.fail(
      `bounded codemod explicit rejection: unsupported top-level setup statement in ${fileName}: ${st.getText(sf).slice(0, 100)}`
    );
  }

  const exposeStates = c59ExtFindAllDefCalls(setupNode, 'expose', 'state').map((c) => {
    assert.ok(
      c.arguments.length >= 2 && c.arguments[1] && ts.isIdentifier(c.arguments[1]),
      'bounded codemod explicit rejection: expose.state handle must be a local state identifier in ' +
        fileName
    );
    assert.ok(
      stateVarSet.has(c.arguments[1].text),
      'bounded codemod explicit rejection: expose.state handle references undeclared local state in ' +
        fileName
    );
    return {
      nameLit: c.arguments[0].getText(sf),
      handleText: c.arguments[1].getText(sf),
    };
  });
  const exposeEvents = c59ExtFindAllDefCalls(setupNode, 'expose', 'event').map((c) => {
    assert.ok(
      c.arguments[0] && ts.isStringLiteral(c.arguments[0]),
      'bounded codemod explicit rejection: expose.event name must be a string literal in ' +
        fileName
    );
    return {
      eventName: c.arguments[0].text,
      nameLit: c.arguments[0].getText(sf),
    };
  });

  const rules = c59ExtFindAllDefCalls(setupNode, '', 'rule').map((c) => {
    const obj = c.arguments[0];
    assert.ok(obj && ts.isObjectLiteralExpression(obj), 'rule object literal');
    const whenProp = c59ExtFindObjectPropNode(obj, 'when');
    assert.ok(whenProp && ts.isArrowFunction(whenProp.initializer), 'rule when arrow');
    const whenText = c59ExtTranslateWhenExpr(whenProp.initializer.body);
    const ruleStateMatch = whenText.match(/^!?read\.get\(([A-Za-z_$][A-Za-z0-9_$]*)\)/);
    assert.ok(
      ruleStateMatch && stateVarSet.has(ruleStateMatch[1]),
      'bounded codemod explicit rejection: rule when must reference a declared local state in ' +
        fileName
    );
    return {
      whenText,
      styleText: c59ExtFindTwTokenText(obj),
    };
  });

  const snapshotVars = new Set();
  c59ExtWalkNodes(setupNode, (n) => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer &&
      ts.isCallExpression(n.initializer) &&
      ts.isPropertyAccessExpression(n.initializer.expression) &&
      n.initializer.expression.name.text === 'get' &&
      ts.isPropertyAccessExpression(n.initializer.expression.expression) &&
      n.initializer.expression.expression.name.text === 'props'
    ) {
      snapshotVars.add(n.name.text);
    }
  });

  const onCreatedCall = c59ExtFindDefCall(setupNode, 'lifecycle', 'onCreated');
  const onCreatedByState = new Map();
  const branchProvideCall = c59ExtFindDefCall(setupNode, 'context', 'provide');
  const branchSubscribeCall = c59ExtFindDefCall(setupNode, 'context', 'subscribe');
  const branchMode = branchProvideCall ? 'provide' : branchSubscribeCall ? 'subscribe' : 'default';
  const branchProvideField = branchProvideCall
    ? c59ExtProvideFieldNameOf(branchProvideCall, props, sf)
    : null;

  let branchSubscribeStateVar = null;
  if (branchMode === 'subscribe') {
    const subArgs = branchSubscribeCall.arguments;
    assert.ok(
      subArgs.length === 2 &&
        subArgs[1] &&
        (ts.isArrowFunction(subArgs[1]) || ts.isFunctionExpression(subArgs[1])) &&
        subArgs[1].parameters.length >= 2,
      'bounded codemod explicit rejection: context.subscribe callback signature in ' + fileName
    );
    const subCb = subArgs[1];
    const subItems = ts.isBlock(subCb.body) ? Array.from(subCb.body.statements) : [subCb.body];
    assert.equal(
      subItems.length,
      1,
      'bounded codemod explicit rejection: context.subscribe callback must be a single unconditional state set in ' +
        fileName
    );
    const subSetCall = c59ExtSetCallOfStatementItem(subItems[0], stateVarSet);
    assert.ok(
      subSetCall && subSetCall.arguments.length === 1,
      'bounded codemod explicit rejection: context.subscribe callback must set one local state directly in ' +
        fileName
    );
    c59ExtAssertNoDefCallsInside(subSetCall, sf, 'context.subscribe callback');
    const subArg = c59ExtUnwrapParens(subSetCall.arguments[0]);
    const paramName = subCb.parameters[1].name.getText(sf);
    assert.ok(
      subArg &&
        ts.isPropertyAccessExpression(subArg) &&
        ts.isIdentifier(subArg.expression) &&
        subArg.expression.text === paramName,
      'bounded codemod explicit rejection: context.subscribe state set must read a direct field of the subscribed payload in ' +
        fileName
    );
    branchSubscribeStateVar = subSetCall.expression.expression.text;
  }

  if (onCreatedCall && onCreatedCall.arguments[0]) {
    const ocCb = onCreatedCall.arguments[0];
    assert.ok(
      ts.isArrowFunction(ocCb) || ts.isFunctionExpression(ocCb),
      'bounded codemod explicit rejection: lifecycle.onCreated callback must be a function in ' +
        fileName
    );
    const ocItems = ts.isBlock(ocCb.body) ? Array.from(ocCb.body.statements) : [ocCb.body];
    for (const st of ocItems) {
      c59ExtAssertNoDefCallsInside(st, sf, 'lifecycle.onCreated callback');
      if (c59ExtPurePropsSnapshotAliasName(st, stateVarSet, sf)) continue;
      if (branchMode === 'provide') {
        assert.ok(
          c59ExtIsSubsumedProvideUpdateItem(
            st,
            branchProvideCall,
            branchProvideField,
            props,
            snapshotVars,
            sf
          ),
          'bounded codemod explicit rejection: unsupported onCreated statement in context.provide component ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        continue;
      }
      if (branchMode === 'subscribe') {
        const setCall = c59ExtSetCallOfStatementItem(st, stateVarSet);
        assert.ok(
          setCall &&
            setCall.expression.expression.text === branchSubscribeStateVar &&
            setCall.arguments.length === 1 &&
            c59ExtIsContextReadFieldArg(setCall.arguments[0], branchSubscribeCall, sf),
          'bounded codemod explicit rejection: unsupported onCreated statement in context.subscribe component ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        continue;
      }
      const setCall = c59ExtSetCallOfStatementItem(st, stateVarSet);
      assert.ok(
        setCall && setCall.arguments.length === 1,
        'bounded codemod explicit rejection: onCreated must only assign declared states at top level in ' +
          fileName +
          ': ' +
          st.getText(sf)
      );
      const sv = setCall.expression.expression.text;
      assert.ok(
        !onCreatedByState.has(sv),
        `bounded codemod explicit rejection: duplicate onCreated assignment to state ${sv} in ${fileName}`
      );
      const arg = c59ExtUnwrapParens(setCall.arguments[0]);
      if (arg && ts.isConditionalExpression(arg)) {
        const pWhen = c59ExtIsSimpleIsProvidedCall(arg.condition, sf);
        const pTrue = c59ExtPropPassthroughPropName(arg.whenTrue, snapshotVars, props, sf);
        const pElse = c59ExtPropPassthroughPropName(arg.whenFalse, snapshotVars, props, sf);
        assert.ok(
          pWhen && pTrue === pWhen && pElse,
          'bounded codemod explicit rejection: onCreated ternary must read matching props in ' +
            fileName +
            ': ' +
            arg.getText(sf)
        );
      } else {
        const pDirect = c59ExtPropPassthroughPropName(arg, snapshotVars, props, sf);
        assert.ok(
          pDirect,
          'bounded codemod explicit rejection: onCreated state initializer must be a direct prop passthrough in ' +
            fileName +
            ': ' +
            (arg ? arg.getText(sf) : 'missing')
        );
      }
      onCreatedByState.set(sv, setCall);
    }
  }

  const watchCalls = c59ExtFindAllDefCalls(setupNode, 'props', 'watch');
  const observeActions = [];
  for (const wc of watchCalls) {
    assert.ok(
      wc.arguments[0] && ts.isArrayLiteralExpression(wc.arguments[0]) && wc.arguments.length >= 2,
      'bounded codemod explicit rejection: props.watch requires literal prop list and callback in ' +
        fileName
    );
    const watchListProps = wc.arguments[0].elements.map((el) => {
      assert.ok(
        ts.isStringLiteral(el),
        'bounded codemod explicit rejection: props.watch list entries must be string literals in ' +
          fileName
      );
      return el.text;
    });
    if (branchMode === 'subscribe') {
      assert.fail(
        'bounded codemod explicit rejection: props.watch combined with context.subscribe is outside bounded scope in ' +
          fileName
      );
    }
    const cb = wc.arguments[1];
    assert.ok(
      cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)),
      'bounded codemod explicit rejection: props.watch callback must be an arrow or block function in ' +
        fileName
    );
    const items = ts.isBlock(cb.body) ? Array.from(cb.body.statements) : [cb.body];
    for (const st of items) {
      c59ExtAssertNoDefCallsInside(st, sf, 'props.watch callback');
      if (c59ExtPurePropsSnapshotAliasName(st, stateVarSet, sf)) continue;
      if (branchMode === 'provide') {
        assert.ok(
          c59ExtIsSubsumedProvideUpdateItem(
            st,
            branchProvideCall,
            branchProvideField,
            props,
            snapshotVars,
            sf
          ),
          'bounded codemod explicit rejection: unsupported props.watch statement in context.provide component ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        continue;
      }
      if (ts.isIfStatement(st)) {
        const guardProp = c59ExtIsSimpleIsProvidedCall(st.expression, sf);
        const setCall = c59ExtSingleBlockSetCall(st.thenStatement, stateVarSet);
        assert.ok(
          guardProp && !st.elseStatement && setCall && setCall.arguments.length === 1,
          'bounded codemod explicit rejection: props.watch if statement must be a single set without else in ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        const setArgProp = c59ExtPropPassthroughPropName(
          setCall.arguments[0],
          snapshotVars,
          props,
          sf
        );
        assert.ok(
          setArgProp && setArgProp === guardProp,
          'bounded codemod explicit rejection: props.watch guard and state set must read the same prop in ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        const stateVar = setCall.expression.expression.text;
        const propName = guardProp;
        const actionName = `sync${stateVar.charAt(0).toUpperCase()}${stateVar.slice(1)}`;
        assert.ok(
          watchListProps.includes(propName),
          'bounded codemod explicit rejection: observed prop missing from props.watch list in ' +
            fileName
        );
        observeActions.push(
          [
            `    def.observe(props.${propName},`,
            `      def.action(${JSON.stringify(actionName)}, (run) => {`,
            `        const controlled = run.get(props.${propName});`,
            `        if (controlled.kind === 'present') run.set(${stateVar}, controlled.value);`,
            '      })',
            '    );',
          ].join('\n')
        );
      } else {
        const setCall = c59ExtSetCallOfStatementItem(st, stateVarSet);
        assert.ok(
          setCall && setCall.arguments.length === 1,
          'bounded codemod explicit rejection: unsupported props.watch statement in ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        const propName = c59ExtPropPassthroughPropName(
          setCall.arguments[0],
          snapshotVars,
          props,
          sf
        );
        assert.ok(
          propName && props.some((p) => p.name === propName),
          'bounded codemod explicit rejection: props.watch state assignment must passthrough one prop in ' +
            fileName +
            ': ' +
            st.getText(sf)
        );
        assert.ok(
          watchListProps.includes(propName),
          'bounded codemod explicit rejection: observed prop missing from props.watch list in ' +
            fileName
        );
        const stateVar = setCall.expression.expression.text;
        const actionName = `sync${stateVar.charAt(0).toUpperCase()}${stateVar.slice(1)}`;
        observeActions.push(
          [
            `    def.observe(props.${propName},`,
            `      def.action(${JSON.stringify(actionName)}, (run) => {`,
            `        run.set(${stateVar}, run.get(props.${propName}));`,
            '      })',
            '    );',
          ].join('\n')
        );
      }
    }
  }

  const isContextConsumerSetup = Boolean(c59ExtFindDefCall(setupNode, 'context', 'subscribe'));
  const stateInitLines = (isContextConsumerSetup ? [] : states).map((s) => {
    const setCall = onCreatedByState.get(s.varName);
    let initExpr;
    if (setCall) {
      const arg = setCall.arguments[0];
      if (ts.isConditionalExpression(arg)) {
        const pWhen = c59ExtIsProvidedPropName(arg.condition);
        const pElse = c59ExtPropsPropNameFromExpr(arg.whenFalse, snapshotVars);
        initExpr = [
          '(read) => {',
          `        const controlled = read.get(props.${pWhen});`,
          `        return controlled.kind === 'present' ? controlled.value : read.get(props.${pElse});`,
          '      }',
        ].join('\n');
      } else {
        const propName = c59ExtPropsPropNameFromExpr(arg, snapshotVars);
        initExpr = `(read) => read.get(props.${propName})`;
      }
    } else {
      initExpr = `() => ${s.initText}`;
    }
    return `    const ${s.varName} = def.state.define<${s.tsType}>(${JSON.stringify(s.stateName)}, {\n      initialize: ${initExpr},\n    });`;
  });

  const eventCall = c59ExtFindAllDefCalls(setupNode, 'event', 'on').find(
    (c) =>
      c.arguments[0] && ts.isStringLiteral(c.arguments[0]) && c.arguments[0].text === 'press.commit'
  );
  const handlerBody =
    eventCall && eventCall.arguments[1] && ts.isArrowFunction(eventCall.arguments[1])
      ? eventCall.arguments[1].body
      : ts.factory.createBlock([]);
  const localInits = new Map();
  if (ts.isBlock(handlerBody)) {
    for (const st of handlerBody.statements) {
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer) localInits.set(d.name.text, d.initializer);
        }
      }
    }
  }

  const usedIdents = new Set([...stateVarSet, 'props', 'run', 'read', ...localInits.keys()]);
  const eventHandles = exposeEvents.map((e) => {
    let candidate = e.eventName.replace(/[^A-Za-z0-9_$]/g, '_');
    if (!/^[A-Za-z_$]/.test(candidate)) candidate = 'ev_' + candidate;
    while (usedIdents.has(candidate)) candidate += 'Handle';
    usedIdents.add(candidate);
    return { ...e, handleVar: candidate };
  });
  const handleByEventName = new Map(eventHandles.map((h) => [h.eventName, h.handleVar]));

  const translateStatement = (st) => {
    if (ts.isReturnStatement(st)) {
      return '      return;';
    }
    if (ts.isIfStatement(st)) {
      assert.ok(
        !st.elseStatement,
        'bounded codemod explicit rejection: press.commit handler if statement must not have an else branch'
      );
      const cond = st.expression;
      let condText;
      if (ts.isPrefixUnaryExpression(cond) && cond.operator === ts.SyntaxKind.ExclamationToken) {
        const pName = c59ExtIsSimpleIsProvidedCall(cond.operand, sf);
        assert.ok(
          pName,
          'bounded codemod explicit rejection: press handler negated condition must be isProvided in ' +
            fileName
        );
        condText = `run.get(props.${pName}).kind === 'omitted'`;
      } else if (
        ts.isCallExpression(cond) &&
        ts.isPropertyAccessExpression(cond.expression) &&
        cond.expression.name.text === 'get' &&
        ts.isIdentifier(cond.expression.expression) &&
        stateVarSet.has(cond.expression.expression.text) &&
        cond.arguments.length === 0
      ) {
        condText = `run.get(${cond.expression.expression.text})`;
      } else {
        throw new Error('Unsupported handler if condition in bounded codemod');
      }
      const thenNode = st.thenStatement;
      const innerList = ts.isBlock(thenNode)
        ? thenNode.statements.map(translateStatement)
        : [translateStatement(thenNode).trim()];
      assert.ok(
        innerList.length >= 1,
        'bounded codemod explicit rejection: press.commit if block must not be empty'
      );
      if (innerList.length > 1) {
        return `      if (${condText}) { ${innerList.map((s) => s.trim()).join(' ')} }`;
      }
      const inner = ts.isBlock(thenNode) ? innerList.join(' ') : innerList[0].trim();
      return `      if (${condText}) ${inner}`;
    }
    if (ts.isVariableStatement(st)) {
      return st.declarationList.declarations
        .map((d) => {
          assert.ok(ts.isIdentifier(d.name) && d.initializer);
          return `      const ${d.name.text} = ${c59ExtBuildPressExpr(d.initializer, stateVarSet, 'run')};`;
        })
        .join('\n');
    }
    if (ts.isExpressionStatement(st) && ts.isCallExpression(st.expression)) {
      const call = st.expression;
      if (ts.isPropertyAccessExpression(call.expression)) {
        const access = call.expression;
        if (
          access.name.text === 'set' &&
          ts.isIdentifier(access.expression) &&
          stateVarSet.has(access.expression.text)
        ) {
          return `      run.set(${access.expression.text}, ${c59ExtBuildPressExpr(call.arguments[0], stateVarSet, 'run')});`;
        }
        if (
          access.name.text === 'emit' &&
          ts.isPropertyAccessExpression(access.expression) &&
          access.expression.name.text === 'expose' &&
          access.expression.expression.getText(sf) === 'run'
        ) {
          const evName = call.arguments[0].text;
          const handleVar = handleByEventName.get(evName);
          assert.ok(handleVar, `press handler emits declared expose event ${evName}`);
          const payloadText = call.arguments[1] ? call.arguments[1].getText(sf) : '{}';
          return `      run.emit(${handleVar}, ${payloadText});`;
        }
      }
    }
    throw new Error('Unsupported press.commit statement in bounded codemod');
  };

  const pressStatements = eventCall
    ? ts.isBlock(handlerBody)
      ? handlerBody.statements.map(translateStatement)
      : [translateStatement(handlerBody)]
    : [];
  const primaryEvent = exposeEvents[0];

  const subscribeCall = c59ExtFindDefCall(setupNode, 'context', 'subscribe');
  const provideCall = c59ExtFindDefCall(setupNode, 'context', 'provide');

  let consumeStateVar = null;
  if (subscribeCall && subscribeCall.arguments[1]) {
    c59ExtWalkNodes(subscribeCall.arguments[1], (n) => {
      if (
        !consumeStateVar &&
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'set' &&
        ts.isIdentifier(n.expression.expression)
      ) {
        consumeStateVar = n.expression.expression.text;
      }
    });
    assert.ok(consumeStateVar, 'context consumer subscribe assigns a state variable');
  }

  const eventOnCalls = c59ExtFindAllDefCalls(setupNode, 'event', 'on');
  if (eventOnCalls[0]) {
    assert.ok(
      eventOnCalls[0].arguments[0] && ts.isStringLiteral(eventOnCalls[0].arguments[0]),
      'bounded codemod explicit rejection: def.event.on event type must be a string literal in ' +
        fileName
    );
  }
  if (provideCall) {
    const pvVal = provideCall.arguments[1];
    const pvField = c59ExtProvideFieldNameOf(provideCall, props, sf);
    const pvSpec = props.find((p) => p.name === pvField);
    assert.ok(
      pvSpec,
      'bounded codemod explicit rejection: context.provide field is not a declared prop in ' +
        fileName
    );
    assert.ok(
      pvVal &&
        ts.isObjectLiteralExpression(pvVal) &&
        pvVal.properties.length === 1 &&
        ts.isPropertyAssignment(pvVal.properties[0]) &&
        c59ExtPropKeyText(pvVal.properties[0].name, sf) === pvField &&
        pvSpec.defaultText !== null &&
        pvVal.properties[0].initializer.getText(sf) === pvSpec.defaultText,
      'bounded codemod explicit rejection: context.provide initial value must be the single matching prop default in ' +
        fileName
    );
    assert.equal(
      states.length,
      0,
      'bounded codemod explicit rejection: context.provide component declares local state in ' +
        fileName
    );
    assert.equal(
      exposeStates.length,
      0,
      'bounded codemod explicit rejection: context.provide component declares expose.state in ' +
        fileName
    );
    assert.equal(
      exposeEvents.length,
      0,
      'bounded codemod explicit rejection: context.provide component declares expose.event in ' +
        fileName
    );
    assert.equal(
      eventOnCalls.length,
      0,
      'bounded codemod explicit rejection: context.provide component declares event.on in ' +
        fileName
    );
    assert.equal(
      rules.length,
      0,
      'bounded codemod explicit rejection: context.provide component declares def.rule in ' +
        fileName
    );
    assert.equal(
      observeActions.length,
      0,
      'bounded codemod explicit rejection: context.provide component produced extra observe actions in ' +
        fileName
    );
  } else if (subscribeCall) {
    assert.equal(
      states.length,
      1,
      'bounded codemod explicit rejection: context.subscribe component must have exactly one local state in ' +
        fileName
    );
    assert.equal(
      states[0].varName,
      consumeStateVar,
      'bounded codemod explicit rejection: context.subscribe state mismatch in ' + fileName
    );
    assert.equal(
      exposeStates.length,
      1,
      'bounded codemod explicit rejection: context.subscribe component must expose only the consumed state in ' +
        fileName
    );
    assert.equal(
      exposeStates[0].handleText,
      consumeStateVar,
      'bounded codemod explicit rejection: context.subscribe exposed handle mismatch in ' + fileName
    );
    assert.equal(
      exposeEvents.length,
      0,
      'bounded codemod explicit rejection: context.subscribe component declares expose.event in ' +
        fileName
    );
    assert.equal(
      eventOnCalls.length,
      0,
      'bounded codemod explicit rejection: context.subscribe component declares event.on in ' +
        fileName
    );
    assert.equal(
      watchCalls.length,
      0,
      'bounded codemod explicit rejection: context.subscribe component declares props.watch in ' +
        fileName
    );
  } else {
    assert.equal(
      eventOnCalls.length,
      1,
      'bounded codemod explicit rejection: default migration branch requires exactly one def.event.on handler in ' +
        fileName
    );
    assert.ok(
      eventCall && eventCall.arguments[0] && eventCall.arguments[0].text === 'press.commit',
      'bounded codemod explicit rejection: default migration branch only supports press.commit event.on in ' +
        fileName
    );
    assert.ok(
      eventCall.arguments.length >= 2 &&
        eventCall.arguments[1] &&
        (ts.isArrowFunction(eventCall.arguments[1]) ||
          ts.isFunctionExpression(eventCall.arguments[1])),
      'bounded codemod explicit rejection: press.commit handler must be a function in ' + fileName
    );
    assert.ok(
      exposeEvents.length >= 1,
      'bounded codemod explicit rejection: press.commit component requires a declared expose.event handle in ' +
        fileName
    );
  }

  return {
    exportName: meta.exportName,
    protoName: meta.protoName,
    rootSurfaceText: meta.rootSurfaceText,
    propNames: meta.propNames,
    props,
    states,
    exposeStates,
    eventHandles,
    rules,
    stateInitLines,
    exposeStateLines: exposeStates.map(
      (e) => `    def.expose.state(${e.nameLit}, ${e.handleText});`
    ),
    observeActions,
    press: {
      evTypeLit: eventCall && eventCall.arguments[0].getText(sf),
      statements: pressStatements,
      actionVar: primaryEvent ? `${handleByEventName.get(primaryEvent.eventName)}Action` : null,
      actionName: primaryEvent
        ? `handle${primaryEvent.eventName.charAt(0).toUpperCase()}${primaryEvent.eventName.slice(1)}`
        : null,
    },
    subscribe: subscribeCall
      ? {
          keyText: subscribeCall.arguments[0].getText(sf),
          keyLocalName: subscribeCall.arguments[0].getText(sf),
          importSpec: c59ExtFindImportSpecifier(sf, subscribeCall.arguments[0].getText(sf)),
        }
      : null,
    provide: provideCall
      ? {
          keyText: provideCall.arguments[0].getText(sf),
          importSpec: c59ExtFindImportSpecifier(sf, provideCall.arguments[0].getText(sf)),
          fieldName: (() => {
            const valObj = provideCall.arguments[1];
            if (valObj && ts.isObjectLiteralExpression(valObj) && valObj.properties[0]) {
              return c59ExtPropKeyText(valObj.properties[0].name, sf);
            }
            const enumProp = props.find((p) => p.typeValue === 'enum');
            return enumProp ? enumProp.name : props[0].name;
          })(),
        }
      : null,
    consumeStateVar,
    payloadTypeByEvent: (() => {
      const map = new Map();
      if (!handlerBody) return map;
      c59ExtWalkNodes(handlerBody, (n) => {
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === 'emit' &&
          ts.isPropertyAccessExpression(n.expression.expression) &&
          n.expression.expression.name.text === 'expose' &&
          ts.isStringLiteral(n.arguments[0]) &&
          n.arguments[1] &&
          ts.isObjectLiteralExpression(n.arguments[1])
        ) {
          const evName = n.arguments[0].text;
          const fields = n.arguments[1].properties
            .filter((p) => ts.isPropertyAssignment(p))
            .map((p) => {
              const fname = c59ExtPropKeyText(p.name, sf);
              const ftype = c59ExtInferPayloadFieldType(p.initializer, localInits, statesByVar);
              return `${fname}: ${ftype}`;
            });
          map.set(evName, `{ ${fields.join('; ')} }`);
        }
      });
      return map;
    })(),
  };
}

function c59ExtRenderPropsDefineLines(model, indent = '      ') {
  return model.props.map((p) => {
    const parts = [`type: ${p.typeLit}`];
    if (p.optionsText) parts.push(`options: ${p.optionsText}`);
    parts.push(p.hasDefault ? `default: ${p.defaultText}` : 'optional: true');
    return `${indent}${p.name}: { ${parts.join(', ')} },`;
  });
}

function c59ExtBuildMigratedComponentText(model, extraImports, childIdent) {
  const lines = [...extraImports, ''];
  lines.push(
    `export const ${model.exportName} = definePrototype({ rootSurface: ${model.rootSurfaceText},`
  );
  lines.push(`  name: ${JSON.stringify(model.protoName)},`);
  lines.push('  setup(def) {');

  if (model.provide) {
    lines.push('    const props = def.props.define({');
    lines.push(...c59ExtRenderPropsDefineLines(model, '      '));
    lines.push('    });');
    lines.push(
      `    def.context.provide(${model.provide.keyText}, (read) => read.get(props.${model.provide.fieldName}));`
    );
    lines.push(`    return (r) => r.child(${childIdent}, { key: 'badge', props: {} });`);
  } else if (model.subscribe) {
    const consumedStateVar = model.consumeStateVar;
    lines.push(`    const ${consumedStateVar} = def.context.consume(${model.subscribe.keyText});`);
    lines.push(`    def.expose.state(${model.exposeStates[0].nameLit}, ${consumedStateVar});`);
    for (const r of model.rules) {
      lines.push(`    def.rule({ when: (read) => ${r.whenText}, style: tw(${r.styleText}) });`);
    }
    lines.push(`    return (r) => r.get(${consumedStateVar});`);
  } else {
    lines.push('    const props = def.props.define({');
    lines.push(...c59ExtRenderPropsDefineLines(model, '      '));
    lines.push('    });');
    lines.push(...model.stateInitLines);
    for (const h of model.eventHandles) {
      const payloadType = model.payloadTypeByEvent.get(h.eventName) ?? 'unit';
      lines.push(`    const ${h.handleVar} = def.expose.event<${payloadType}>(${h.nameLit});`);
    }
    lines.push(...model.exposeStateLines);
    lines.push(...model.observeActions);
    for (const r of model.rules) {
      lines.push(`    def.rule({ when: (read) => ${r.whenText}, style: tw(${r.styleText}) });`);
    }
    lines.push(
      `    const ${model.press.actionVar} = def.action(${JSON.stringify(model.press.actionName)}, (run) => {`
    );
    lines.push(...model.press.statements);
    lines.push('    });');
    lines.push(`    def.event.on(${model.press.evTypeLit}, ${model.press.actionVar});`);
    lines.push('    return (r) => r.slot();');
  }

  lines.push('  },');
  lines.push('});');
  lines.push('');
  return lines.join('\n');
}

function c59ExtInspectPrototypeModule(sourceText, fileName) {
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS
  );
  const out = [];
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer || !ts.isCallExpression(d.initializer))
        continue;
      const call = d.initializer;
      if (!ts.isIdentifier(call.expression) || call.expression.text !== 'definePrototype') continue;
      const obj = call.arguments[0];
      if (!obj || !ts.isObjectLiteralExpression(obj)) continue;
      const protoProp = obj.properties.find(
        (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'name'
      );
      const rootSurfaceProp = obj.properties.find(
        (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'rootSurface'
      );
      assert.ok(
        rootSurfaceProp && ts.isObjectLiteralExpression(rootSurfaceProp.initializer),
        `${fileName} must declare a literal Root Surface for bounded migration`
      );
      const setupProp = obj.properties.find(
        (p) =>
          (ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) &&
          p.name.getText(sf) === 'setup'
      );
      assert.ok(protoProp && setupProp, `${fileName} must declare name and setup`);
      const fn = ts.isMethodDeclaration(setupProp) ? setupProp.body : setupProp.initializer;
      const propNames = [];
      const visit = (n) => {
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.expression.getText(sf) === 'def.props' &&
          n.expression.name.text === 'define' &&
          n.arguments[0] &&
          ts.isObjectLiteralExpression(n.arguments[0])
        ) {
          for (const p of n.arguments[0].properties) {
            if (ts.isPropertyAssignment(p))
              propNames.push(p.name.getText(sf).replace(/^['"]|['"]$/g, ''));
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(fn);
      out.push({
        exportName: d.name.text,
        protoName: protoProp.initializer.text,
        rootSurfaceText: rootSurfaceProp.initializer.getText(sf),
        propNames: propNames.sort(),
      });
    }
  }
  return out;
}

function c59ExtMigrateProjectOnDisk(projectDir) {
  const srcDir = path.join(projectDir, 'src');
  const sourceFilesOnDisk = readdirSync(srcDir)
    .filter((f) => f.endsWith('.proto.ts'))
    .sort();
  const parsedModules = new Map();
  for (const f of sourceFilesOnDisk) {
    const full = path.join(srcDir, f);
    const text = readFileSync(full, 'utf8');
    parsedModules.set(f, { text, model: c59ExtExtractLegacyModel(text, f) });
  }

  // Plan and render every output file in memory first so any rejection happens before any write.
  const targetNames = readdirSync(srcDir)
    .filter((f) => f.endsWith('.ts') && (f.endsWith('.proto.ts') || f === 'theme-context.ts'))
    .sort();
  const plannedWrites = [];
  for (const fileName of targetNames) {
    const filePath = path.join(srcDir, fileName);
    const before = parsedModules.get(fileName)?.text ?? readFileSync(filePath, 'utf8');
    assert.ok(
      before.includes("'@proto.ui/core'"),
      `${fileName} must import legacy 0.3 @proto.ui/core before migration`
    );
    if (fileName === 'theme-context.ts') {
      const sf = ts.createSourceFile(
        filePath,
        before,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TS
      );
      let found;
      for (const st of sf.statements) {
        if (!ts.isVariableStatement(st)) continue;
        for (const d of st.declarationList.declarations) {
          if (
            ts.isIdentifier(d.name) &&
            d.initializer &&
            ts.isCallExpression(d.initializer) &&
            d.initializer.expression.getText(sf) === 'createContextKey'
          ) {
            assert.ok(
              !found,
              'bounded codemod explicit rejection: context module declares more than one createContextKey export'
            );
            const arg = d.initializer.arguments[0];
            assert.ok(arg && ts.isStringLiteral(arg), 'context key name must be a string literal');
            const typeArgs = d.initializer.typeArguments;
            let valueTypeText = 'string';
            if (typeArgs && typeArgs.length === 1) {
              const tArg = typeArgs[0];
              if (
                ts.isTypeLiteralNode(tArg) &&
                tArg.members.length === 1 &&
                ts.isPropertySignature(tArg.members[0]) &&
                tArg.members[0].type
              ) {
                valueTypeText = tArg.members[0].type.getText(sf);
              } else {
                valueTypeText = tArg.getText(sf);
              }
            }
            found = { exportName: d.name.text, keyLit: arg.getText(sf), valueTypeText };
          }
        }
      }
      assert.ok(found, 'theme-context.ts declares a createContextKey export');
      const next = [
        "import { createContextKey } from '@proto.ui/core/authoring';",
        '',
        `export const ${found.exportName} = createContextKey<${found.valueTypeText}>(${found.keyLit});`,
        '',
      ].join('\n');
      plannedWrites.push({ fileName, filePath, next, isContext: true });
      continue;
    }

    const model = parsedModules.get(fileName).model;
    const extraImports = model.provide
      ? ["import { definePrototype } from '@proto.ui/core/authoring';"]
      : ["import { definePrototype, tw } from '@proto.ui/core/authoring';"];
    let childIdent = null;
    if (model.subscribe && model.subscribe.importSpec) {
      extraImports.push(
        `import { ${model.subscribe.keyLocalName} } from ${JSON.stringify(model.subscribe.importSpec)};`
      );
    }
    if (model.provide && model.provide.importSpec) {
      extraImports.push(
        `import { ${model.provide.keyText} } from ${JSON.stringify(model.provide.importSpec)};`
      );
    }
    if (model.provide) {
      let siblingMatch;
      for (const [sibFile, sibEntry] of parsedModules.entries()) {
        if (sibFile === fileName) continue;
        if (
          sibEntry.model.subscribe &&
          sibEntry.model.subscribe.keyLocalName === model.provide.keyText
        ) {
          siblingMatch = { fileName: sibFile, exportName: sibEntry.model.exportName };
          break;
        }
      }
      assert.ok(siblingMatch, 'context provider finds context consumer sibling module on disk');
      extraImports.push(
        `import { ${siblingMatch.exportName} } from ${JSON.stringify('./' + siblingMatch.fileName)};`
      );
      childIdent = siblingMatch.exportName;
    }

    const next = c59ExtBuildMigratedComponentText(model, extraImports, childIdent);
    plannedWrites.push({ fileName, filePath, next, isContext: false, model });
  }

  const filesMigrated = [];
  const components = [];
  for (const plan of plannedWrites) {
    writeFileSync(plan.filePath, plan.next, 'utf8');
    if (plan.isContext) {
      filesMigrated.push(plan.fileName);
      continue;
    }
    const model = plan.model;
    const readBack = readFileSync(plan.filePath, 'utf8');
    const afterMetas = c59ExtInspectPrototypeModule(readBack, plan.fileName);
    assert.equal(afterMetas.length, 1);
    assert.equal(afterMetas[0].exportName, model.exportName);
    assert.equal(afterMetas[0].protoName, model.protoName);
    assert.deepEqual(afterMetas[0].propNames, model.propNames);
    filesMigrated.push(plan.fileName);
    components.push({
      fileName: plan.fileName,
      exportName: model.exportName,
      protoName: model.protoName,
      propNames: model.propNames,
    });
  }

  for (const spec of c59ExtComponentSpecs) {
    const text = readFileSync(path.join(projectDir, spec.file), 'utf8');
    assert.ok(text.includes('@proto.ui/core/authoring'), `${spec.file} imports 0.4 authoring`);
    assert.doesNotMatch(
      text,
      /from\s+['"]@proto\.ui\/core['"]/,
      `${spec.file} retains legacy @proto.ui/core import`
    );
    assert.ok(!text.includes('setDefaults(') && !text.includes('def.state.bool('));
  }
  const contextText = readFileSync(path.join(projectDir, 'src/theme-context.ts'), 'utf8');
  assert.ok(contextText.includes('@proto.ui/core/authoring'));
  assert.doesNotMatch(contextText, /from\s+['"]@proto\.ui\/core['"]/);
  const indexText = readFileSync(path.join(projectDir, 'src/index.ts'), 'utf8');
  assert.doesNotMatch(indexText, /@proto\.ui\/core/);
  return { filesMigrated, components };
}

function c59ExtCompileFromDisk(projectDir, spec) {
  const entryFile = path.join(projectDir, spec.file);
  const program = createProtoProgram({
    rootNames: [entryFile],
    currentDirectory: projectDir,
    project: path.join(projectDir, 'tsconfig.json'),
  });
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
  assert.deepEqual(analysis.diagnostics, []);
  const produced = produceComponentIR(program, {
    fileName: entryFile,
    exportName: spec.exportName,
    publicName: spec.exportName,
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  assert.deepEqual(produced.diagnostics, []);
  return { program, ir: produced.component, analysis };
}

function c59ExtMakeAdapterMounts(runtime, legacyPanelSlot) {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const adapt = runtime.createReactAdapter(React);
  const TOGGLE_TOKENS = ['bg-primary', 'bg-muted', 'opacity-50'];
  const COUNTER_TOKENS = ['text-primary', 'opacity-50'];
  const THEME_TOKENS = ['bg-primary', 'bg-muted'];

  return {
    async mountToggle(initialProps) {
      const Comp = adapt(runtime.ExternalToggle, { rootTag: 'div', schedule: (task) => task() });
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
      await render();
      return {
        emitted,
        press: async () => {
          await React.act(async () => {
            dispatchPressCommit(host.firstElementChild);
            await flush();
          });
        },
        setProps: async (next) => {
          currentProps = { ...currentProps, ...next };
          await render();
        },
        snap: () => {
          const ex = ref.current.getExposes();
          return {
            active: ex.active.get(),
            disabled: ex.disabled.get(),
            emitted: [...emitted],
            tokens: pickTokens(host.firstElementChild, true, TOGGLE_TOKENS),
          };
        },
        dispose: async () => {
          await React.act(async () => root.unmount());
          host.remove();
        },
      };
    },
    async mountCounter(initialProps) {
      const Comp = adapt(runtime.ExternalCounter, { rootTag: 'div', schedule: (task) => task() });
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
              { ref, ...currentProps, onCountChange: (p) => emitted.push(p) },
              'Count'
            )
          );
          await flush();
        });
      };
      await render();
      return {
        emitted,
        press: async () => {
          await React.act(async () => {
            dispatchPressCommit(host.firstElementChild);
            await flush();
          });
        },
        setProps: async (next) => {
          currentProps = { ...currentProps, ...next };
          await render();
        },
        snap: () => {
          const ex = ref.current.getExposes();
          return {
            count: ex.count.get(),
            disabled: ex.disabled.get(),
            emitted: [...emitted],
            tokens: pickTokens(host.firstElementChild, true, COUNTER_TOKENS),
          };
        },
        dispose: async () => {
          await React.act(async () => root.unmount());
          host.remove();
        },
      };
    },
    async mountPanel(initialProps) {
      const Panel = adapt(runtime.ExternalThemePanel, {
        rootTag: 'div',
        schedule: (task) => task(),
      });
      const Badge = adapt(runtime.ExternalThemeBadge, {
        rootTag: 'span',
        schedule: (task) => task(),
      });
      const host = window.document.body.appendChild(window.document.createElement('section'));
      const root = createRoot(host);
      const badgeRef = React.createRef();
      let currentProps = { ...initialProps };
      const render = async () => {
        await React.act(async () => {
          root.render(
            legacyPanelSlot
              ? React.createElement(
                  Panel,
                  { ...currentProps },
                  React.createElement(Badge, { ref: badgeRef })
                )
              : React.createElement(Panel, { ...currentProps })
          );
          await flush();
        });
      };
      await render();
      return {
        setProps: async (next) => {
          currentProps = { ...currentProps, ...next };
          await render();
        },
        snap: () => {
          if (legacyPanelSlot) {
            const badgeEl = host.firstElementChild.firstElementChild;
            return {
              tone: badgeRef.current.getExposes().tone.get(),
              tokens: pickTokens(badgeEl, true, THEME_TOKENS),
            };
          }
          const styled = host.querySelector('[data-pui-style*="bg-"]');
          return {
            tone: styled?.textContent ?? '',
            tokens: pickTokens(styled, true, THEME_TOKENS),
          };
        },
        dispose: async () => {
          await React.act(async () => root.unmount());
          host.remove();
        },
      };
    },
  };
}

function c59ExtMakeCompiledMounts(target, codes) {
  const TOGGLE_TOKENS = ['bg-primary', 'bg-muted', 'opacity-50'];
  const COUNTER_TOKENS = ['text-primary', 'opacity-50'];
  const THEME_TOKENS = ['bg-primary', 'bg-muted'];
  return {
    async mountToggle(initialProps) {
      const emitted = [];
      const m = await mountCompiled(target, codes.ExternalToggle, 'ExternalToggle', {
        ...initialProps,
        onActiveChange: (p) => emitted.push(p),
      });
      return {
        emitted,
        press: () => m.run(() => dispatchPressCommit(m.rootEl())),
        setProps: (next) => m.setProps(next),
        snap: () => ({
          active: m.handle().active,
          disabled: m.handle().disabled,
          emitted: [...emitted],
          tokens: pickTokens(m.rootEl(), false, TOGGLE_TOKENS),
        }),
        dispose: m.dispose,
      };
    },
    async mountCounter(initialProps) {
      const emitted = [];
      const m = await mountCompiled(target, codes.ExternalCounter, 'ExternalCounter', {
        ...initialProps,
        onCountChange: (p) => emitted.push(p),
      });
      return {
        emitted,
        press: () => m.run(() => dispatchPressCommit(m.rootEl())),
        setProps: (next) => m.setProps(next),
        snap: () => ({
          count: m.handle().count,
          disabled: m.handle().disabled,
          emitted: [...emitted],
          tokens: pickTokens(m.rootEl(), false, COUNTER_TOKENS),
        }),
        dispose: m.dispose,
      };
    },
    async mountPanel(initialProps) {
      const m = await mountCompiled(
        target,
        codes.ExternalThemePanel,
        'ExternalThemePanel',
        initialProps,
        { children: null, extraCustomElements: ['ExternalThemeBadge'] }
      );
      return {
        setProps: (next) => m.setProps(next),
        snap: () => {
          const span = findNestedSpan(m.rootEl());
          return {
            tone: span?.textContent ?? '',
            tokens: pickTokens(span, false, THEME_TOKENS),
          };
        },
        dispose: m.dispose,
      };
    },
  };
}

async function c59ExtRunConsumerTrace(mounts) {
  const trace = [];
  const toggle = await mounts.mountToggle({ defaultActive: false, disabled: false });
  const counter = await mounts.mountCounter({ step: 2, disabled: true, label: 'sum' });
  const panel = await mounts.mountPanel({});
  const snap = (label) =>
    trace.push([label, { toggle: toggle.snap(), counter: counter.snap(), panel: panel.snap() }]);
  try {
    snap('boot');
    await counter.press();
    snap('counter-press-while-disabled');
    await toggle.press();
    const lastToggle = toggle.emitted[toggle.emitted.length - 1];
    await counter.setProps({ disabled: !lastToggle.active });
    snap('toggle-enable-wires-counter');
    await counter.press();
    const lastCount = counter.emitted[counter.emitted.length - 1];
    await panel.setProps({ tone: lastCount && lastCount.count >= 2 ? 'accent' : 'neutral' });
    snap('counter-payload-wires-panel-context');
    await counter.setProps({ step: 5 });
    await counter.press();
    snap('counter-step5');
    await toggle.setProps({ active: true });
    await toggle.press();
    const lastControlled = toggle.emitted[toggle.emitted.length - 1];
    await counter.setProps({ disabled: !lastControlled.active });
    snap('controlled-toggle-wires-counter');
    await counter.press();
    snap('counter-blocked-again');
    await panel.setProps({ tone: 'neutral' });
    snap('panel-tone-reset');
    return trace;
  } finally {
    await toggle.dispose();
    await counter.dispose();
    await panel.dispose();
  }
}

// --- Canonical ABI extraction and content digests (no version strings) ---

function c59ExtCanonicalJson(value) {
  if (typeof value === 'number' && Object.is(value, -0)) return '-0';
  if (Array.isArray(value)) return '[' + value.map(c59ExtCanonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined && typeof v !== 'function')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => JSON.stringify(k) + ':' + c59ExtCanonicalJson(v));
    return '{' + entries.join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}

const c59ExtHashCanonical = (value) =>
  createHash('sha256').update(c59ExtCanonicalJson(value), 'utf8').digest('hex');

const c59ExtByName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const c59ExtByKey = (k) => (a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0);

const C59_EXT_SCALAR_TYPES = {
  bool: 'boolean',
  number: 'number',
  text: 'string',
  unit: 'unit',
  tokens: 'tokens',
};

function c59ExtDecodeNumberBits(bits) {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setBigUint64(0, BigInt('0x' + bits), false);
  return view.getFloat64(0, false);
}

function c59ExtLiteralValue(lit) {
  if (!lit) return null;
  switch (lit.kind) {
    case 'bool':
      return lit.value;
    case 'number':
      return c59ExtDecodeNumberBits(lit.bits);
    case 'text':
      return lit.value;
    case 'unit':
      return null;
    case 'tokens':
    case 'texts':
      return [...lit.values];
    case 'numbers':
      return lit.values.map(c59ExtDecodeNumberBits);
    default:
      return null;
  }
}

function c59ExtIrTypeToString(type, types, seen = new Set()) {
  if (Object.hasOwn(C59_EXT_SCALAR_TYPES, type)) return C59_EXT_SCALAR_TYPES[type];
  if (typeof type === 'string' && /^data:\d+$/.test(type)) {
    if (seen.has(type)) return type;
    const dt = types[Number(type.slice(5))];
    if (!dt) return 'unknown';
    const next = new Set(seen);
    next.add(type);
    const rec = (t) => c59ExtIrTypeToString(t, types, next);
    switch (dt.kind) {
      case 'presence':
        return `Presence<${rec(dt.value)}>`;
      case 'record':
        return `{ ${[...dt.fields]
          .sort(c59ExtByName)
          .map((f) => `${f.name}: ${rec(f.type)}`)
          .join('; ')} }`;
      case 'text-list':
        return 'string[]';
      case 'number-list':
        return 'number[]';
      case 'text-literal':
        return JSON.stringify(dt.value);
      case 'tagged':
        return [...dt.cases]
          .sort(c59ExtByKey('tag'))
          .map((c) => `{ tag: ${JSON.stringify(c.tag)}; payload: ${rec(c.payload)} }`)
          .join(' | ');
      case 'part':
        return `part(${dt.family}.${dt.role})`;
      case 'parts':
        return `parts(${dt.family}.${dt.role})`;
      default:
        return String(dt.kind);
    }
  }
  return String(type);
}

function c59ExtIsPresenceType(type, types) {
  return (
    typeof type === 'string' &&
    /^data:\d+$/.test(type) &&
    types[Number(type.slice(5))]?.kind === 'presence'
  );
}

function c59ExtCollectSlotPaths(node, at = 'root', out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.kind === 'slot') out.push(at);
  if (Array.isArray(node.children)) {
    node.children.forEach((child, i) => {
      const seg = node.kind === 'element' ? node.tag : String(node.kind);
      c59ExtCollectSlotPaths(child, `${at}.${seg}[${i}]`, out);
    });
  }
  return out;
}

function c59ExtExtractIrComponentAbi(ir) {
  const types = ir.types;
  const props = [...ir.props].sort(c59ExtByName).map((p) => {
    const presence = c59ExtIsPresenceType(p.type, types);
    const innerType = presence ? types[Number(p.type.slice(5))].value : p.type;
    return {
      name: p.name,
      type: c59ExtIrTypeToString(innerType, types),
      optional: presence,
      hasDefault: p.default !== undefined,
      default: c59ExtLiteralValue(p.default),
      options: p.options ? [...p.options] : null,
      constraints: p.constraints ?? null,
    };
  });
  const events = [...ir.signals].sort(c59ExtByName).map((s) => ({
    name: s.name,
    payloadType: c59ExtIrTypeToString(s.type, types),
  }));
  const stateExpose = [...ir.projections].sort(c59ExtByName).map((p) => {
    const b = ir.behaviors.find((beh) => beh.binding.id === p.fn);
    return { name: p.name, type: b ? c59ExtIrTypeToString(b.binding.type, types) : 'unknown' };
  });
  const actionExpose = [...ir.actions].sort(c59ExtByName).map((a) => {
    const b = ir.behaviors.find((beh) => beh.binding.id === a.fn);
    return {
      name: a.name,
      params: b ? b.params.map((param) => c59ExtIrTypeToString(param.type, types)) : [],
      returnType: b ? c59ExtIrTypeToString(b.binding.type, types) : 'unknown',
    };
  });
  const keyNames = new Map(ir.keys.map((k) => [k.binding.id, k.debugName]));
  const context = {
    keys: ir.keys
      .map((k) => ({
        name: k.binding.name,
        debugName: k.debugName,
        type: c59ExtIrTypeToString(k.binding.type, types),
      }))
      .sort(c59ExtByKey('debugName')),
    provides: ir.provides.map((p) => keyNames.get(p.key) ?? p.key).sort(),
    consumes: ir.consumes
      .map((c) => ({
        key: keyNames.get(c.key) ?? c.key,
        optional: c.optional === true,
        type: c59ExtIrTypeToString(c.binding.type, types),
      }))
      .sort(c59ExtByKey('key')),
  };
  const anatomy = [...(ir.families ?? [])].sort(c59ExtByKey('id')).map((f) => ({
    id: f.id,
    debugName: f.debugName,
    roles: [...f.roles].sort(c59ExtByName).map((r) => ({
      name: r.name,
      focusSelf: r.focusSelf,
      cardinality: r.cardinality ? { min: r.cardinality.min, max: r.cardinality.max } : null,
      states: [...r.states]
        .sort(c59ExtByName)
        .map((s) => ({ name: s.name, type: c59ExtIrTypeToString(s.type, types) })),
      actions: [...r.actions].sort(c59ExtByName).map((a) => ({
        name: a.name,
        params: a.params.map((t) => c59ExtIrTypeToString(t, types)),
      })),
    })),
    relations: [...(f.relations ?? [])]
      .map((rel) => ({ kind: rel.kind, parent: rel.parent, child: rel.child }))
      .sort(c59ExtByKey('child')),
  }));
  const anatomyCapabilities = ir.capabilities
    .filter((c) => c.kind === 'anatomy')
    .map((c) => ({ family: c.meta?.family ?? null, role: c.meta?.role ?? null }))
    .sort(c59ExtByKey('role'));
  const propNamesById = new Map(ir.props.map((p) => [p.id, p.name]));
  const signalNamesById = new Map(ir.signals.map((s) => [s.id, s.name]));
  const controlledPairs = (ir.controlled ?? [])
    .map((c) => ({
      prop: propNamesById.get(c.prop) ?? c.prop,
      signal: signalNamesById.get(c.signal) ?? c.signal,
    }))
    .sort(c59ExtByKey('prop'));
  const slotPaths = c59ExtCollectSlotPaths(ir.view);
  return {
    name: ir.name,
    props,
    events,
    expose: { state: stateExpose, actions: actionExpose },
    context,
    controlledPairs,
    view: {
      rootKind: ir.view.kind,
      rootTag: ir.view.kind === 'element' ? ir.view.tag : null,
      slotCount: slotPaths.length,
      slotPaths,
    },
    anatomy,
    anatomyCapabilities,
  };
}

const c59ExtTransformContext = (() => {
  let captured;
  const res = ts.transform(ts.factory.createSourceFile([], [], ts.NodeFlags.None), [
    (ctx) => {
      captured = ctx;
      return (root) => root;
    },
  ]);
  res.dispose();
  return captured;
})();

const c59ExtHasExport = (node) =>
  Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));

function c59ExtBuildTypeContext(sourceFile) {
  const aliases = new Map();
  const interfaces = new Map();
  for (const st of sourceFile.statements) {
    if (ts.isTypeAliasDeclaration(st)) aliases.set(st.name.text, st.type);
    if (ts.isInterfaceDeclaration(st)) interfaces.set(st.name.text, st);
  }
  return {
    sourceFile,
    aliases,
    interfaces,
    printer: ts.createPrinter({ removeComments: true }),
  };
}

function c59ExtMemberNameText(name, sourceFile) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return name.getText(sourceFile);
}

function c59ExtLookupInterfaceMemberType(interfaceName, memberName, ctx, depth = 0) {
  if (depth > 12) return undefined;
  const iface = ctx.interfaces.get(interfaceName);
  if (!iface) return undefined;
  for (const m of iface.members) {
    if (
      ts.isPropertySignature(m) &&
      m.name &&
      c59ExtMemberNameText(m.name, ctx.sourceFile) === memberName
    )
      return m.type;
    if (
      ts.isMethodSignature(m) &&
      m.name &&
      c59ExtMemberNameText(m.name, ctx.sourceFile) === memberName
    ) {
      return ts.factory.createFunctionTypeNode(
        m.typeParameters,
        m.parameters,
        m.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      );
    }
  }
  for (const h of iface.heritageClauses ?? []) {
    for (const t of h.types) {
      if (ts.isIdentifier(t.expression)) {
        const found = c59ExtLookupInterfaceMemberType(
          t.expression.text,
          memberName,
          ctx,
          depth + 1
        );
        if (found) return found;
      }
    }
  }
  return undefined;
}

function c59ExtNormalizeTypeNode(node, ctx, seen = new Set()) {
  const visit = (n) => {
    if (!n) return n;
    if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName)) {
      const name = n.typeName.text;
      if (name === 'PropType' && n.typeArguments?.length === 1) return visit(n.typeArguments[0]);
      if (ctx.aliases.has(name) && !seen.has(name)) {
        const next = new Set(seen);
        next.add(name);
        return c59ExtNormalizeTypeNode(ctx.aliases.get(name), ctx, next);
      }
    }
    if (
      ts.isIndexedAccessTypeNode(n) &&
      ts.isTypeReferenceNode(n.objectType) &&
      ts.isIdentifier(n.objectType.typeName) &&
      ts.isLiteralTypeNode(n.indexType) &&
      ts.isStringLiteral(n.indexType.literal)
    ) {
      const found = c59ExtLookupInterfaceMemberType(
        n.objectType.typeName.text,
        n.indexType.literal.text,
        ctx
      );
      if (found) return c59ExtNormalizeTypeNode(found, ctx, seen);
    }
    return ts.visitEachChild(n, visit, c59ExtTransformContext);
  };
  return ts.visitNode(node, visit);
}

function c59ExtNormalizeTypeText(typeNode, ctx) {
  if (!typeNode) return 'unknown';
  const normalized = c59ExtNormalizeTypeNode(typeNode, ctx);
  return ctx.printer
    .printNode(ts.EmitHint.Unspecified, normalized, ctx.sourceFile)
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function c59ExtNormalizeExprText(expr, ctx) {
  return ctx.printer
    .printNode(ts.EmitHint.Unspecified, expr, ctx.sourceFile)
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function c59ExtExtractOwnInterfaceMembers(iface, ctx) {
  const out = [];
  for (const m of iface?.members ?? []) {
    if (!m.name) continue;
    const name = c59ExtMemberNameText(m.name, ctx.sourceFile);
    if (ts.isPropertySignature(m))
      out.push({
        name,
        type: c59ExtNormalizeTypeText(m.type, ctx),
        optional: Boolean(m.questionToken),
      });
    else if (ts.isMethodSignature(m)) {
      const fnType = ts.factory.createFunctionTypeNode(
        m.typeParameters,
        m.parameters,
        m.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      );
      out.push({
        name,
        type: c59ExtNormalizeTypeText(fnType, ctx),
        optional: Boolean(m.questionToken),
      });
    }
  }
  return out.sort(c59ExtByName);
}

function c59ExtExtractAllInterfaceMembers(interfaceName, ctx, depth = 0) {
  if (depth > 12) return [];
  const iface = ctx.interfaces.get(interfaceName);
  if (!iface) return [];
  const merged = new Map();
  for (const h of iface.heritageClauses ?? []) {
    for (const t of h.types) {
      if (ts.isIdentifier(t.expression)) {
        for (const item of c59ExtExtractAllInterfaceMembers(t.expression.text, ctx, depth + 1))
          merged.set(item.name, item);
      }
    }
  }
  for (const item of c59ExtExtractOwnInterfaceMembers(iface, ctx)) merged.set(item.name, item);
  return [...merged.values()].sort(c59ExtByName);
}

function c59ExtExtractModuleExports(sourceFile, checker) {
  const modSym = checker.getSymbolAtLocation(sourceFile);
  const syms = modSym ? checker.getExportsOfModule(modSym) : [];
  return syms
    .map((sym) => {
      const resolved = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
      const decl = resolved.valueDeclaration ?? resolved.declarations?.[0];
      let category = 'other';
      if (decl && ts.isClassDeclaration(decl)) category = 'class';
      else if (decl && ts.isFunctionDeclaration(decl)) category = 'function';
      else if (decl && ts.isVariableDeclaration(decl) && decl.initializer) {
        const init = decl.initializer;
        if (ts.isCallExpression(init)) {
          const callee = init.expression.getText(sourceFile);
          if (callee === 'forwardRef') category = 'react-forward-ref';
          else if (callee === 'defineComponent') category = 'vue3-define-component';
          else if (callee === 'Vue.extend') category = 'vue2-extend';
          else if (callee.includes('Context')) category = 'context-key';
          else category = 'call-value';
        } else category = 'const';
      } else if (resolved.flags & ts.SymbolFlags.Interface) category = 'interface';
      else if (resolved.flags & ts.SymbolFlags.TypeAlias) category = 'type-alias';
      return { name: sym.name, category };
    })
    .sort(c59ExtByName);
}

function c59ExtCreateEmittedProgram(target, modules) {
  const toTsPath = (f) => f.replaceAll('\\', '/');
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && {
      paths: { vue: [toTsPath(require.resolve('vue2/types/index.d.ts'))] },
    }),
  };
  const files = new Map(modules.map((m) => [toTsPath(m.fileName), m.code]));
  const host = ts.createCompilerHost(options, true);
  const baseGetSourceFile = host.getSourceFile.bind(host);
  const baseFileExists = host.fileExists.bind(host);
  host.fileExists = (f) => files.has(toTsPath(f)) || baseFileExists(f);
  host.getSourceFile = (f, lang, onError, shouldCreate) => {
    const key = toTsPath(f);
    if (files.has(key)) return ts.createSourceFile(key, files.get(key), lang, true);
    return baseGetSourceFile(f, lang, onError, shouldCreate);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  return { program, checker: program.getTypeChecker(), toTsPath };
}

function c59ExtFindObjectProp(obj, propName) {
  return obj?.properties.find(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === propName
  );
}

function c59ExtFindPropTypeArg(node, sourceFile) {
  let found;
  const visit = (n) => {
    if (found) return;
    if (
      ts.isTypeReferenceNode(n) &&
      n.typeName.getText(sourceFile) === 'PropType' &&
      n.typeArguments?.length === 1
    ) {
      found = n.typeArguments[0];
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function c59ExtWalkAst(root, fn) {
  const visit = (n) => {
    fn(n);
    ts.forEachChild(n, visit);
  };
  visit(root);
}

function c59ExtExtractReactTargetAbi(sourceFile, checker, ctx) {
  const exportsList = c59ExtExtractModuleExports(sourceFile, checker);
  const defaultByProp = new Map();
  c59ExtWalkAst(sourceFile, (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isConditionalExpression(n.initializer)) {
      const condText = n.initializer.condition.getText(sourceFile).replace(/,\s*/g, ', ');
      const m = /^Object\.hasOwn\(props,\s*"([^"]+)"\)$/.exec(condText);
      if (m) defaultByProp.set(m[1], c59ExtNormalizeExprText(n.initializer.whenFalse, ctx));
    }
  });
  const propBases = [...ctx.interfaces.keys()]
    .filter((n) => n.endsWith('Props') && c59ExtHasExport(ctx.interfaces.get(n)))
    .map((n) => n.slice(0, -5))
    .sort();
  const components = propBases.map((base) => {
    const props = c59ExtExtractOwnInterfaceMembers(ctx.interfaces.get(base + 'Props'), ctx).map(
      (p) =>
        defaultByProp.has(p.name) ? { ...p, defaultExpression: defaultByProp.get(p.name) } : p
    );
    const events = props
      .filter((p) => /^on[A-Z]/.test(p.name))
      .map((p) => ({ listenerProp: p.name, signature: p.type }))
      .sort(c59ExtByKey('listenerProp'));
    return {
      name: base,
      kind: exportsList.find((e) => e.name === base)?.category ?? 'unknown',
      props,
      events,
      projection: c59ExtExtractOwnInterfaceMembers(ctx.interfaces.get(base + 'Projection'), ctx),
      expose: c59ExtExtractAllInterfaceMembers(base + 'Handle', ctx),
    };
  });
  return { exports: exportsList, components };
}

function c59ExtExtractVuePropsFromOptions(opts, sourceFile, ctx) {
  const propsObj = c59ExtFindObjectProp(opts, 'props')?.initializer;
  const props = [];
  if (propsObj && ts.isObjectLiteralExpression(propsObj)) {
    for (const p of propsObj.properties) {
      if (!ts.isPropertyAssignment(p) || !ts.isObjectLiteralExpression(p.initializer)) continue;
      const pname = c59ExtMemberNameText(p.name, sourceFile);
      const typeArg = c59ExtFindPropTypeArg(p.initializer, sourceFile);
      const defaultProp = c59ExtFindObjectProp(p.initializer, 'default');
      const requiredProp = c59ExtFindObjectProp(p.initializer, 'required');
      const required = requiredProp
        ? requiredProp.initializer.kind === ts.SyntaxKind.TrueKeyword
        : false;
      props.push({
        name: pname,
        type: typeArg ? c59ExtNormalizeTypeText(typeArg, ctx) : 'unknown',
        optional: !required,
        defaultExpression: defaultProp
          ? c59ExtNormalizeExprText(defaultProp.initializer, ctx)
          : null,
      });
    }
  }
  return props.sort(c59ExtByName);
}

function c59ExtExtractFunctionLikeText(m, sourceFile) {
  const fnType = ts.factory.createFunctionTypeNode(
    m.typeParameters,
    m.parameters,
    m.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
  );
  return fnType;
}

function c59ExtExtractExposeObjectProperties(objExpr, sourceFile, ctx) {
  const out = [];
  for (const m of objExpr.properties) {
    if (ts.isGetAccessorDeclaration(m) && m.name) {
      out.push({
        name: c59ExtMemberNameText(m.name, sourceFile),
        type: m.type ? c59ExtNormalizeTypeText(m.type, ctx) : 'unknown',
      });
    } else if (ts.isMethodDeclaration(m) && m.name) {
      out.push({
        name: c59ExtMemberNameText(m.name, sourceFile),
        type: c59ExtNormalizeTypeText(c59ExtExtractFunctionLikeText(m, sourceFile), ctx),
      });
    }
  }
  return out;
}

function c59ExtExtractVue3TargetAbi(sourceFile, checker, ctx) {
  const exportsList = c59ExtExtractModuleExports(sourceFile, checker);
  const components = [];
  for (const st of sourceFile.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const decl of st.declarationList.declarations) {
      if (
        !ts.isIdentifier(decl.name) ||
        !decl.initializer ||
        !ts.isCallExpression(decl.initializer)
      )
        continue;
      if (decl.initializer.expression.getText(sourceFile) !== 'defineComponent') continue;
      const opts = decl.initializer.arguments[0];
      if (!opts || !ts.isObjectLiteralExpression(opts)) continue;
      const name = decl.name.text;
      const props = c59ExtExtractVuePropsFromOptions(opts, sourceFile, ctx);
      const emitsObj = c59ExtFindObjectProp(opts, 'emits')?.initializer;
      const events = [];
      if (emitsObj && ts.isObjectLiteralExpression(emitsObj)) {
        for (const e of emitsObj.properties) {
          if (!ts.isPropertyAssignment(e) || !ts.isArrowFunction(e.initializer)) continue;
          const param = e.initializer.parameters[0];
          events.push({
            name: c59ExtMemberNameText(e.name, sourceFile),
            payloadType: param?.type ? c59ExtNormalizeTypeText(param.type, ctx) : 'unit',
          });
        }
      }
      events.sort(c59ExtByName);
      let expose = [];
      c59ExtWalkAst(opts, (n) => {
        if (
          ts.isCallExpression(n) &&
          n.expression.getText(sourceFile) === '$expose' &&
          n.arguments[0] &&
          ts.isObjectLiteralExpression(n.arguments[0])
        ) {
          expose = c59ExtExtractExposeObjectProperties(n.arguments[0], sourceFile, ctx);
        }
      });
      expose = expose.sort(c59ExtByName);
      components.push({ name, kind: 'vue3-define-component', props, events, expose });
    }
  }
  components.sort(c59ExtByName);
  return { exports: exportsList, components };
}

function c59ExtExtractVue2TargetAbi(sourceFile, checker, ctx) {
  const exportsList = c59ExtExtractModuleExports(sourceFile, checker);
  const components = [];
  for (const st of sourceFile.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const decl of st.declarationList.declarations) {
      if (
        !ts.isIdentifier(decl.name) ||
        !decl.initializer ||
        !ts.isCallExpression(decl.initializer)
      )
        continue;
      if (decl.initializer.expression.getText(sourceFile) !== 'Vue.extend') continue;
      const opts = decl.initializer.arguments[0];
      if (!opts || !ts.isObjectLiteralExpression(opts)) continue;
      const name = decl.name.text;
      const props = c59ExtExtractVuePropsFromOptions(opts, sourceFile, ctx);
      const eventMap = new Map();
      c59ExtWalkAst(opts, (n) => {
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === '$emit'
        ) {
          const evArg = n.arguments[0];
          if (evArg && ts.isStringLiteral(evArg)) {
            const evName = evArg.text;
            let payloadType = 'unit';
            const payloadArg = n.arguments[1];
            if (payloadArg) {
              const t = checker.getTypeAtLocation(payloadArg);
              const aliasSym = t.aliasSymbol ?? t.symbol;
              const aliasDecl = aliasSym?.declarations?.find(ts.isTypeAliasDeclaration);
              payloadType = aliasDecl
                ? c59ExtNormalizeTypeText(aliasDecl.type, ctx)
                : checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation);
            }
            eventMap.set(evName + ':' + payloadType, { name: evName, payloadType });
          }
        }
      });
      const events = [...eventMap.values()].sort(c59ExtByName);
      let expose = [];
      c59ExtWalkAst(opts, (n) => {
        if (
          ts.isPropertyAssignment(n) &&
          c59ExtMemberNameText(n.name, sourceFile) === 'handle' &&
          ts.isCallExpression(n.initializer) &&
          n.initializer.expression.getText(sourceFile) === 'Object.freeze' &&
          ts.isObjectLiteralExpression(n.initializer.arguments[0])
        ) {
          expose = c59ExtExtractExposeObjectProperties(n.initializer.arguments[0], sourceFile, ctx);
        }
      });
      expose = expose.sort(c59ExtByName);
      components.push({ name, kind: 'vue2-extend', props, events, expose });
    }
  }
  components.sort(c59ExtByName);
  return { exports: exportsList, components };
}

function c59ExtExtractWcTargetAbi(sourceFile, checker, ctx) {
  const exportsList = c59ExtExtractModuleExports(sourceFile, checker);
  const components = [];
  for (const st of sourceFile.statements) {
    if (!ts.isClassDeclaration(st) || !st.name) continue;
    const extendsHtml = (st.heritageClauses ?? []).some((h) =>
      h.types.some((t) => t.expression.getText(sourceFile) === 'HTMLElement')
    );
    if (!extendsHtml) continue;
    const cls = st;
    const name = cls.name.text;
    const memberMap = new Map();
    const lifecycleNames = new Set([
      'constructor',
      'connectedCallback',
      'disconnectedCallback',
      'attributeChangedCallback',
      'adoptedCallback',
      'connectedMoveCallback',
    ]);
    for (const m of cls.members) {
      if (!m.name || ts.isPrivateIdentifier(m.name)) continue;
      const mname = c59ExtMemberNameText(m.name, sourceFile);
      if (mname.startsWith('#') || lifecycleNames.has(mname)) continue;
      const entry = memberMap.get(mname) ?? { name: mname };
      if (ts.isGetAccessorDeclaration(m))
        entry.getType = m.type ? c59ExtNormalizeTypeText(m.type, ctx) : 'unknown';
      else if (ts.isSetAccessorDeclaration(m)) {
        const p = m.parameters[0];
        const ptype = p?.type;
        if (ptype && ts.isUnionTypeNode(ptype)) {
          const nonUndefined = ptype.types.filter((t) => t.kind !== ts.SyntaxKind.UndefinedKeyword);
          entry.setType =
            nonUndefined.length === 1
              ? c59ExtNormalizeTypeText(nonUndefined[0], ctx)
              : nonUndefined.map((t) => c59ExtNormalizeTypeText(t, ctx)).join(' | ');
          entry.setOptional = nonUndefined.length !== ptype.types.length;
        } else entry.setType = ptype ? c59ExtNormalizeTypeText(ptype, ctx) : 'unknown';
      } else if (ts.isMethodDeclaration(m)) {
        entry.methodType = c59ExtNormalizeTypeText(
          c59ExtExtractFunctionLikeText(m, sourceFile),
          ctx
        );
      }
      memberMap.set(mname, entry);
    }
    let propNames = [];
    c59ExtWalkAst(cls, (n) => {
      if (
        ts.isCallExpression(n) &&
        n.expression.getText(sourceFile).endsWith('upgradeProperties') &&
        n.arguments[1] &&
        ts.isArrayLiteralExpression(n.arguments[1])
      ) {
        propNames = n.arguments[1].elements.filter(ts.isStringLiteral).map((s) => s.text);
      }
    });
    propNames = [...new Set(propNames)].sort();
    const props = propNames.map((pname) => {
      const m = memberMap.get(pname) ?? {};
      const type = m.setType ?? m.getType ?? 'unknown';
      return { name: pname, type, optional: m.setOptional ?? type.includes('undefined') };
    });
    const eventsIface = ctx.interfaces.get(name + 'Events');
    const events = c59ExtExtractOwnInterfaceMembers(eventsIface, ctx)
      .map((m) => {
        const rawMember = eventsIface.members.find(
          (x) => x.name && c59ExtMemberNameText(x.name, sourceFile) === m.name
        );
        let payloadType = m.type;
        if (
          rawMember &&
          ts.isPropertySignature(rawMember) &&
          rawMember.type &&
          ts.isTypeReferenceNode(rawMember.type) &&
          rawMember.type.typeArguments?.length === 1
        ) {
          payloadType = c59ExtNormalizeTypeText(rawMember.type.typeArguments[0], ctx);
        }
        return { name: m.name, payloadType };
      })
      .sort(c59ExtByName);
    const expose = c59ExtExtractAllInterfaceMembers(name + 'Handle', ctx);
    components.push({ name, kind: 'custom-element', props, events, expose });
  }
  components.sort(c59ExtByName);
  return { exports: exportsList, components };
}

const c59ExtTargetAbiExtractors = {
  react: c59ExtExtractReactTargetAbi,
  vue3: c59ExtExtractVue3TargetAbi,
  vue2: c59ExtExtractVue2TargetAbi,
  'web-components': c59ExtExtractWcTargetAbi,
};

function c59ExtExtractConsumerContract(projectDir) {
  const pkg = JSON.parse(readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
  const indexFile = path.join(projectDir, 'src/index.ts');
  const text = readFileSync(indexFile, 'utf8');
  const sf = ts.createSourceFile(indexFile, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const entryExports = new Set();
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const el of st.exportClause.elements) entryExports.add(el.name.text);
    } else if (ts.isExportAssignment(st)) {
      entryExports.add('default');
    }
  }
  return {
    packageName: pkg.name,
    private: pkg.private === true,
    dependencyNames: Object.keys(pkg.dependencies ?? {}).sort(),
    entryExports: [...entryExports].sort(),
  };
}

function c59ExtComputeAbiAndDigests(projectDir, { typecheck = false } = {}) {
  const consumer = c59ExtExtractConsumerContract(projectDir);
  const irByComponent = {};
  const targetModulesByTarget = { react: {}, vue3: {}, vue2: {}, 'web-components': {} };
  const perTargetIrSource = {};
  const generatedDir = path.join(projectDir, 'dist-abi');
  mkdirSync(generatedDir, { recursive: true });

  for (const [target, emit] of Object.entries(c59ExtWebEmitters)) {
    const rootNames = c59ExtComponentSpecs.map((s) => path.join(projectDir, s.file));
    const program = createProtoProgram({
      rootNames,
      currentDirectory: projectDir,
      project: path.join(projectDir, 'tsconfig.json'),
    });
    const emittedModules = [];
    const targetIrView = {};
    for (const spec of c59ExtComponentSpecs) {
      const entryFile = path.join(projectDir, spec.file);
      const produced = produceComponentIR(program, {
        fileName: entryFile,
        exportName: spec.exportName,
        publicName: spec.exportName,
      });
      assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
      assert.deepEqual(produced.diagnostics, []);
      targetIrView[spec.exportName] = c59ExtExtractIrComponentAbi(produced.component);
      if (target === 'react') irByComponent[spec.exportName] = targetIrView[spec.exportName];

      const outFile = path.join(generatedDir, target, spec.exportName + '.generated.ts');
      mkdirSync(path.dirname(outFile), { recursive: true });
      writeFileSync(outFile, emit(produced.component), 'utf8');
      emittedModules.push({ fileName: outFile, code: readFileSync(outFile, 'utf8') });
    }
    assert.deepEqual(
      targetIrView,
      irByComponent,
      `${target} pipeline must produce identical IR ABI content`
    );
    perTargetIrSource[target] = c59ExtHashCanonical({ consumer, components: targetIrView });
    if (typecheck)
      typecheckNativeModule(
        emittedModules.map((m) => m.code),
        target
      );

    const {
      program: emittedProgram,
      checker,
      toTsPath,
    } = c59ExtCreateEmittedProgram(target, emittedModules);
    const extract = c59ExtTargetAbiExtractors[target];
    for (const m of emittedModules) {
      const sf = emittedProgram.getSourceFile(toTsPath(m.fileName));
      assert.ok(sf, `emitted source loaded from disk for ${m.fileName}`);
      assert.deepEqual(
        emittedProgram.getSyntacticDiagnostics(sf).map((d) => d.messageText),
        []
      );
      const ctx = c59ExtBuildTypeContext(sf);
      targetModulesByTarget[target][m.fileName.split(path.sep).pop().replace('.generated.ts', '')] =
        extract(sf, checker, ctx);
    }
  }

  const componentNames = c59ExtComponentSpecs.map((s) => s.exportName).sort();
  const perComponent = {};
  for (const name of componentNames) {
    perComponent[name] = {
      ir: c59ExtHashCanonical(irByComponent[name]),
      ...Object.fromEntries(
        c59ExtTargetNames.map((t) => [t, c59ExtHashCanonical(targetModulesByTarget[t][name])])
      ),
    };
  }
  const irDigest = c59ExtHashCanonical({ consumer, components: irByComponent });
  const perTarget = Object.fromEntries(
    c59ExtTargetNames.map((t) => [
      t,
      c59ExtHashCanonical({
        consumer,
        target: t,
        modules: targetModulesByTarget[t],
      }),
    ])
  );
  const overall = c59ExtHashCanonical({ ir: irDigest, perTarget });
  const abi = {
    consumer,
    ir: { components: irByComponent },
    targets: Object.fromEntries(
      c59ExtTargetNames.map((t) => [t, { modules: targetModulesByTarget[t] }])
    ),
  };
  const digests = {
    algorithm: 'sha256',
    ir: irDigest,
    perTargetIrSource,
    perTarget,
    components: perComponent,
    overall,
  };
  return { abi, digests };
}

function c59ExtLockMismatches(current, lock) {
  const diffs = [];
  if (c59ExtCanonicalJson(current.abi) !== c59ExtCanonicalJson(lock.abi)) diffs.push('abi');
  if (current.digests.ir !== lock.digests.ir) diffs.push('digests.ir');
  if (current.digests.overall !== lock.digests.overall) diffs.push('digests.overall');
  for (const t of c59ExtTargetNames) {
    if (current.digests.perTarget[t] !== lock.digests.perTarget[t])
      diffs.push(`digests.perTarget.${t}`);
    if (current.digests.perTargetIrSource[t] !== lock.digests.perTargetIrSource[t])
      diffs.push(`digests.perTargetIrSource.${t}`);
  }
  for (const name of Object.keys(lock.digests.components)) {
    for (const key of Object.keys(lock.digests.components[name])) {
      if (current.digests.components[name]?.[key] !== lock.digests.components[name][key])
        diffs.push(`digests.components.${name}.${key}`);
    }
  }
  return diffs.sort();
}

function c59ExtBuildLockEnvelope(projectDir, computed) {
  return {
    schema: c59ExtAbiLockSchema,
    canonicalization:
      'Recursive lexicographic object-key sort, undefined/function values omitted, compact JSON, UTF-8 bytes, sha256 hex. Source spans and version strings are excluded.',
    manifestExpectation: (() => {
      const pkg = JSON.parse(readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
      return {
        packageName: pkg.name,
        version: pkg.version,
        coreDependency: pkg.dependencies['@proto.ui/core'],
      };
    })(),
    abi: computed.abi,
    digests: computed.digests,
  };
}

test('C59 external on-disk 0.3 project migrates on disk and preserves parity across Adapter and 4 Web targets', async (t) => {
  const dir = c59ExtCopyFixture(t);

  // Fixture hygiene and genuine on-disk 0.3 provenance checks.
  const fixturePkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(fixturePkg.private, true);
  assert.equal(fixturePkg.dependencies['@proto.ui/core'], '0.3.0');
  assert.ok(existsSync(path.join(dir, 'tsconfig.json')));
  assert.ok(existsSync(path.join(dir, 'README.md')));
  const fixtureMjsFiles = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((rel) => rel.endsWith('.mjs'));
  assert.deepEqual(fixtureMjsFiles, [], 'external fixture must not contain .mjs files');

  // Unmigrated 0.3 source runs on legacy Adapter but fails closed in the closed-world compiler.
  const legacyTogglePath = path.join(dir, 'src/toggle.proto.ts');
  const legacyProgram = createProtoProgram({
    rootNames: [legacyTogglePath],
    currentDirectory: dir,
    project: path.join(dir, 'tsconfig.json'),
  });
  const legacyProduce = produceComponentIR(legacyProgram, {
    fileName: legacyTogglePath,
    exportName: 'ExternalToggle',
    publicName: 'ExternalToggle',
  });
  assert.equal(legacyProduce.status, 'unavailable');

  const legacyRuntime = await c59ExtBundleRuntime(dir, 'host-bootstrap.legacy.ts');
  const legacyTraceA = await c59ExtRunConsumerTrace(c59ExtMakeAdapterMounts(legacyRuntime, true));
  const legacyTraceB = await c59ExtRunConsumerTrace(c59ExtMakeAdapterMounts(legacyRuntime, true));
  assert.deepEqual(legacyTraceB, legacyTraceA, 'legacy 0.3 baseline trace must be repeatable');
  assert.equal(legacyTraceA.length, 8);

  const snapByLabel = Object.fromEntries(legacyTraceA);
  assert.deepEqual(
    {
      active: snapByLabel['boot'].toggle.active,
      count: snapByLabel['boot'].counter.count,
      counterDisabled: snapByLabel['boot'].counter.disabled,
      tone: snapByLabel['boot'].panel.tone,
    },
    { active: false, count: 0, counterDisabled: true, tone: 'neutral' }
  );
  assert.equal(snapByLabel['counter-press-while-disabled'].counter.count, 0);
  assert.deepEqual(snapByLabel['counter-press-while-disabled'].counter.emitted, []);
  assert.equal(snapByLabel['toggle-enable-wires-counter'].toggle.active, true);
  assert.deepEqual(snapByLabel['toggle-enable-wires-counter'].toggle.emitted, [{ active: true }]);
  assert.equal(snapByLabel['toggle-enable-wires-counter'].counter.disabled, false);
  assert.equal(snapByLabel['counter-payload-wires-panel-context'].counter.count, 2);
  assert.equal(snapByLabel['counter-payload-wires-panel-context'].panel.tone, 'accent');
  assert.equal(snapByLabel['counter-payload-wires-panel-context'].panel.tokens['bg-primary'], true);
  assert.equal(snapByLabel['counter-step5'].counter.count, 7);
  assert.deepEqual(snapByLabel['counter-step5'].counter.emitted, [{ count: 2 }, { count: 7 }]);
  assert.equal(snapByLabel['controlled-toggle-wires-counter'].toggle.active, true);
  assert.equal(snapByLabel['controlled-toggle-wires-counter'].counter.disabled, true);
  assert.equal(snapByLabel['counter-blocked-again'].counter.count, 7);
  assert.equal(snapByLabel['counter-blocked-again'].counter.emitted.length, 2);
  assert.equal(snapByLabel['panel-tone-reset'].panel.tone, 'neutral');
  assert.equal(snapByLabel['panel-tone-reset'].panel.tokens['bg-muted'], true);

  // File-level migration writes back to the same on-disk project paths.
  const indexBefore = readFileSync(path.join(dir, 'src/index.ts'), 'utf8');
  const report = c59ExtMigrateProjectOnDisk(dir);
  assert.deepEqual(report.filesMigrated, [
    'counter.proto.ts',
    'theme-badge.proto.ts',
    'theme-context.ts',
    'theme-panel.proto.ts',
    'toggle.proto.ts',
  ]);
  assert.equal(report.components.length, 4);
  assert.equal(readFileSync(path.join(dir, 'src/index.ts'), 'utf8'), indexBefore);

  // Compile migrated files from disk via createProtoProgram + analyzeProtoProgram + produceComponentIR.
  const irs = {};
  for (const spec of c59ExtComponentSpecs) {
    irs[spec.exportName] = c59ExtCompileFromDisk(dir, spec).ir;
  }

  // Consumer barrel on disk resolves and produces every exported component.
  const indexPath = path.join(dir, 'src/index.ts');
  const barrelProgram = createProtoProgram({
    rootNames: [indexPath],
    currentDirectory: dir,
    project: path.join(dir, 'tsconfig.json'),
  });
  for (const spec of c59ExtComponentSpecs) {
    const viaBarrel = produceComponentIR(barrelProgram, {
      fileName: indexPath,
      exportName: spec.exportName,
      publicName: spec.exportName,
    });
    assert.equal(viaBarrel.status, 'produced', JSON.stringify(viaBarrel.diagnostics));
    assert.deepEqual(viaBarrel.diagnostics, []);
  }

  // Migrated 0.4 on React Adapter.
  const migratedRuntime = await c59ExtBundleRuntime(dir, 'host-bootstrap.migrated.ts', [
    '@proto.ui/core/authoring',
    '@proto.ui/core/internal',
  ]);
  const migratedAdapterTrace = await c59ExtRunConsumerTrace(
    c59ExtMakeAdapterMounts(migratedRuntime, false)
  );
  assert.deepEqual(
    migratedAdapterTrace,
    legacyTraceA,
    'migrated 0.4 Adapter drifted from legacy 0.3'
  );

  // Emitted 4 Web targets: written to disk, typechecked, loaded, and executed.
  for (const [target, emit] of Object.entries(c59ExtWebEmitters)) {
    const codes = {};
    const outDir = path.join(dir, 'generated-trace', target);
    mkdirSync(outDir, { recursive: true });
    for (const [name, ir] of Object.entries(irs)) {
      const outFile = path.join(outDir, `${name}.${target}.ts`);
      writeFileSync(outFile, emit(ir), 'utf8');
      codes[name] = readFileSync(outFile, 'utf8');
    }
    typecheckNativeModule(Object.values(codes), target);
    const compiledTrace = await c59ExtRunConsumerTrace(c59ExtMakeCompiledMounts(target, codes));
    assert.deepEqual(
      compiledTrace,
      legacyTraceA,
      `compiled ${target} drifted from legacy 0.3 baseline`
    );
  }
});

test('C59 external ABI content digests and abi manifest match expected-abi-lock.json', (t) => {
  const dir = c59ExtCopyFixture(t);
  c59ExtMigrateProjectOnDisk(dir);
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(c59ExtAbiLockPath, 'utf8'));

  assert.equal(lock.schema, c59ExtAbiLockSchema);
  assert.equal(lock.digests.algorithm, 'sha256');

  // Manifest version consistency is checked separately from content digests.
  assert.equal(pkg.name, lock.manifestExpectation.packageName);
  assert.equal(pkg.version, lock.manifestExpectation.version);
  assert.equal(pkg.dependencies['@proto.ui/core'], lock.manifestExpectation.coreDependency);

  const computed = c59ExtComputeAbiAndDigests(dir, { typecheck: true });
  assert.deepEqual(computed.abi, lock.abi, 'human-readable canonical abi manifest drifted');
  assert.deepEqual(computed.digests, lock.digests, 'ABI content digests drifted');
  assert.deepEqual(c59ExtLockMismatches(computed, lock), []);

  // All four target pipelines feed identical IR ABI content digest.
  for (const t of c59ExtTargetNames) {
    assert.equal(computed.digests.perTargetIrSource[t], computed.digests.ir);
  }
  assert.equal(new Set(Object.values(computed.digests.perTarget)).size, 4);

  // No version key or version string appears anywhere inside hashed abi input.
  const versionRefs = [];
  const visit = (value, trail) => {
    if (Array.isArray(value)) value.forEach((v, i) => visit(v, `${trail}[${i}]`));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k === 'version') versionRefs.push(`${trail}.${k}`);
        visit(v, `${trail}.${k}`);
      }
    } else if (value === pkg.version || value === pkg.dependencies['@proto.ui/core']) {
      versionRefs.push(`${trail}=${value}`);
    }
  };
  visit(computed.abi, 'abi');
  assert.deepEqual(versionRefs, [], 'ABI digest input must not contain version strings');

  // Non-trivial semantic spot checks on the extracted canonical ABI.
  assert.deepEqual(computed.abi.consumer.dependencyNames, ['@proto.ui/core']);
  assert.equal(computed.abi.consumer.entryExports.length, 5);
  const counterProps = Object.fromEntries(
    computed.abi.ir.components.ExternalCounter.props.map((p) => [p.name, p])
  );
  assert.equal(counterProps.step.type, 'number');
  assert.equal(counterProps.step.default, 1);
  assert.equal(counterProps.step.hasDefault, true);
  assert.equal(counterProps.label.type, 'string');
  assert.equal(counterProps.label.optional, true);
  assert.equal(counterProps.label.hasDefault, false);
  assert.deepEqual(computed.abi.ir.components.ExternalCounter.events, [
    { name: 'countChange', payloadType: '{ count: number }' },
  ]);
  const toggleProps = Object.fromEntries(
    computed.abi.ir.components.ExternalToggle.props.map((p) => [p.name, p])
  );
  assert.equal(toggleProps.active.optional, true);
  assert.equal(toggleProps.active.type, 'boolean');
  assert.deepEqual(computed.abi.ir.components.ExternalThemePanel.context.provides, [
    'external-theme-tone',
  ]);
  assert.equal(
    computed.abi.ir.components.ExternalThemeBadge.context.consumes[0].key,
    'external-theme-tone'
  );
  assert.equal(computed.abi.ir.components.ExternalToggle.view.slotCount, 1);
  assert.deepEqual(
    computed.abi.targets.react.modules.ExternalThemePanel.components.map((c) => c.name),
    ['ExternalThemeBadge', 'ExternalThemePanel']
  );
});

test('C59 external ABI content digests reject semantic prop type and default edits on disk', (t) => {
  const lock = JSON.parse(readFileSync(c59ExtAbiLockPath, 'utf8'));

  // 1. Prop value type edit on disk: label string -> number.
  const dir = c59ExtCopyFixture(t);
  c59ExtMigrateProjectOnDisk(dir);
  const baseline = c59ExtComputeAbiAndDigests(dir);
  assert.deepEqual(baseline.digests, lock.digests);

  const counterPath = path.join(dir, 'src/counter.proto.ts');
  const counterBefore = readFileSync(counterPath, 'utf8');
  const counterAfter = counterBefore.replace(
    "label: { type: 'string', optional: true }",
    "label: { type: 'number', optional: true }"
  );
  assert.notEqual(counterAfter, counterBefore, 'tamper must modify on-disk counter source');
  writeFileSync(counterPath, counterAfter, 'utf8');

  const afterTypeEdit = c59ExtComputeAbiAndDigests(dir);
  const editedLabel = afterTypeEdit.abi.ir.components.ExternalCounter.props.find(
    (p) => p.name === 'label'
  );
  assert.equal(editedLabel.type, 'number');
  assert.equal(editedLabel.optional, true);
  assert.notEqual(afterTypeEdit.digests.ir, lock.digests.ir);
  assert.notEqual(afterTypeEdit.digests.overall, lock.digests.overall);
  for (const t of c59ExtTargetNames) {
    assert.notEqual(
      afterTypeEdit.digests.perTarget[t],
      lock.digests.perTarget[t],
      `${t} host ABI digest must change when label type changes`
    );
    assert.notEqual(
      afterTypeEdit.digests.components.ExternalCounter[t],
      lock.digests.components.ExternalCounter[t]
    );
  }
  assert.notEqual(
    afterTypeEdit.digests.components.ExternalCounter.ir,
    lock.digests.components.ExternalCounter.ir
  );
  // Unrelated component ABI digest stays stable (content-addressed isolation).
  assert.deepEqual(
    afterTypeEdit.digests.components.ExternalToggle,
    lock.digests.components.ExternalToggle
  );
  const typeMismatches = c59ExtLockMismatches(afterTypeEdit, lock);
  for (const expectedKey of [
    'abi',
    'digests.ir',
    'digests.overall',
    'digests.perTarget.react',
    'digests.perTarget.vue3',
    'digests.perTarget.vue2',
    'digests.perTarget.web-components',
  ]) {
    assert.ok(typeMismatches.includes(expectedKey), `lock check must report ${expectedKey}`);
  }

  // 2. Default value edit on disk: defaultActive default false -> true.
  const dir2 = c59ExtCopyFixture(t);
  c59ExtMigrateProjectOnDisk(dir2);
  const togglePath = path.join(dir2, 'src/toggle.proto.ts');
  const toggleBefore = readFileSync(togglePath, 'utf8');
  const toggleAfter = toggleBefore.replace(
    "defaultActive: { type: 'boolean', default: false }",
    "defaultActive: { type: 'boolean', default: true }"
  );
  assert.notEqual(toggleAfter, toggleBefore);
  writeFileSync(togglePath, toggleAfter, 'utf8');

  const afterDefaultEdit = c59ExtComputeAbiAndDigests(dir2);
  const editedDefault = afterDefaultEdit.abi.ir.components.ExternalToggle.props.find(
    (p) => p.name === 'defaultActive'
  );
  assert.equal(editedDefault.default, true);
  assert.notEqual(afterDefaultEdit.digests.ir, lock.digests.ir);
  assert.notEqual(afterDefaultEdit.digests.perTarget.react, lock.digests.perTarget.react);
  assert.notEqual(afterDefaultEdit.digests.perTarget.vue3, lock.digests.perTarget.vue3);
  assert.ok(c59ExtLockMismatches(afterDefaultEdit, lock).length > 0);
});

test('C59 external ABI content digests stay unchanged when only package.json version changes', (t) => {
  const dir = c59ExtCopyFixture(t);
  c59ExtMigrateProjectOnDisk(dir);
  const lock = JSON.parse(readFileSync(c59ExtAbiLockPath, 'utf8'));

  const pkgPath = path.join(dir, 'package.json');
  const before = JSON.parse(readFileSync(pkgPath, 'utf8'));
  assert.equal(before.version, lock.manifestExpectation.version);
  assert.equal(before.dependencies['@proto.ui/core'], lock.manifestExpectation.coreDependency);

  const next = { ...before, version: '9.9.9-version-only-probe' };
  writeFileSync(pkgPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  const readBack = JSON.parse(readFileSync(pkgPath, 'utf8'));
  assert.equal(readBack.version, '9.9.9-version-only-probe');
  assert.notEqual(readBack.version, lock.manifestExpectation.version);
  assert.equal(readBack.dependencies['@proto.ui/core'], lock.manifestExpectation.coreDependency);

  const recomputed = c59ExtComputeAbiAndDigests(dir);
  assert.deepEqual(c59ExtLockMismatches(recomputed, lock), []);
  assert.deepEqual(recomputed.abi, lock.abi);
  assert.deepEqual(recomputed.digests, lock.digests);
});

test('C59 external invalid disk modules report located diagnostics on real external files', (t) => {
  const dir = c59ExtCopyFixture(t);
  c59ExtMigrateProjectOnDisk(dir);

  const ambientFile = path.join(dir, 'src/bad-ambient.proto.ts');
  const timerFile = path.join(dir, 'src/bad-timeout.proto.ts');
  const hookFile = path.join(dir, 'src/bad-hook.proto.ts');
  const ambientSource = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },",
    "  name: 'bad-ambient',",
    '  setup(def) {',
    "    const label = def.state.define<string>('label', { initialize: () => window.document.title });",
    "    def.expose.state('label', label);",
    "    return (r) => r.el('span', {}, [r.get(label)]);",
    '  },',
    '});',
    '',
  ].join('\n');
  const timerSource = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },",
    "  name: 'bad-timeout',",
    '  setup(def) {',
    "    const label = def.state.define<string>('label', { initialize: () => { setTimeout(() => {}, 10); return 'x'; } });",
    "    def.expose.state('label', label);",
    "    return (r) => r.el('span', {}, [r.get(label)]);",
    '  },',
    '});',
    '',
  ].join('\n');
  const hookSource = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },",
    "  name: 'bad-hook',",
    '  setup(def) {',
    "    const act = def.action('mount', () => {});",
    '    (def.lifecycle as any).onMounted(act);',
    "    return (r) => r.el('div');",
    '  },',
    '});',
    '',
  ].join('\n');
  writeFileSync(ambientFile, ambientSource, 'utf8');
  writeFileSync(timerFile, timerSource, 'utf8');
  writeFileSync(hookFile, hookSource, 'utf8');

  const rootNames = [
    ...c59ExtComponentSpecs.map((s) => path.join(dir, s.file)),
    ambientFile,
    timerFile,
    hookFile,
  ];
  const program = createProtoProgram({
    rootNames,
    currentDirectory: dir,
    project: path.join(dir, 'tsconfig.json'),
  });
  const analysis = analyzeProtoProgram(program, { target: 'react' });

  // Ambient globals diagnosed directly by analyzeProtoProgram on the disk project.
  for (const [filePath, token] of [
    [ambientFile, 'window'],
    [timerFile, 'setTimeout'],
  ]) {
    const expectedLine =
      readFileSync(filePath, 'utf8')
        .split('\n')
        .findIndex((l) => l.includes(token)) + 1;
    const located = analysis.diagnostics.filter(
      (d) => d.location && realpathSync(d.location.file) === realpathSync(filePath)
    );
    assert.ok(
      located.length > 0,
      `expected analyzeProtoProgram diagnostic on real disk file ${filePath}: ${JSON.stringify(analysis.diagnostics)}`
    );
    for (const d of located) {
      assert.ok(existsSync(d.location.file), 'diagnostic location.file exists on disk');
      const text = readFileSync(d.location.file, 'utf8');
      assert.equal(d.location.line, expectedLine);
      assert.ok(d.location.column >= 1);
      assert.ok(d.location.length > 0);
      const lineText = text.split('\n')[d.location.line - 1];
      assert.equal(
        lineText.slice(d.location.column - 1, d.location.column - 1 + d.location.length),
        token,
        'diagnostic span slices exact offending identifier from disk file'
      );
    }

    const produced = produceComponentIR(program, { fileName: filePath, publicName: 'BadCase' });
    assert.equal(produced.status, 'unavailable');
    assert.ok(
      produced.diagnostics.some(
        (d) => d.location?.file && realpathSync(d.location.file) === realpathSync(filePath)
      )
    );
  }

  // Unauthorized lifecycle hook fails closed with a realpath-located producer diagnostic.
  const hookProduced = produceComponentIR(program, {
    fileName: hookFile,
    publicName: 'BadHookCase',
  });
  assert.equal(hookProduced.status, 'unavailable');
  const hookDiag = hookProduced.diagnostics.find(
    (d) =>
      d.capabilityKey === 'lifecycle' &&
      d.location &&
      realpathSync(d.location.file) === realpathSync(hookFile)
  );
  assert.ok(hookDiag, JSON.stringify(hookProduced.diagnostics));
  assert.equal(hookDiag.category, 'source-invalid');
  assert.equal(hookDiag.location.line, 6);
  const hookLine = readFileSync(hookFile, 'utf8').split('\n')[hookDiag.location.line - 1];
  assert.ok(
    hookLine
      .slice(hookDiag.location.column - 1, hookDiag.location.column - 1 + hookDiag.location.length)
      .includes('onMounted')
  );
});
test('C59 external migration derives defaults, tokens and thresholds from on-disk legacy source rather than fixed templates', async (t) => {
  const dir = c59ExtCopyFixture(t);
  const lock = JSON.parse(readFileSync(c59ExtAbiLockPath, 'utf8'));

  const replaceOnce = (text, needle, replacement) => {
    assert.ok(text.includes(needle), `legacy source contains ${needle}`);
    return text.replace(needle, replacement);
  };

  // Perturb original 0.3 input files on disk BEFORE migration runs.
  const counterPath = path.join(dir, 'src/counter.proto.ts');
  let counterLegacy = readFileSync(counterPath, 'utf8');
  counterLegacy = replaceOnce(
    counterLegacy,
    'def.props.setDefaults({ step: 1, disabled: false });',
    'def.props.setDefaults({ step: 3, disabled: false });'
  );
  counterLegacy = replaceOnce(
    counterLegacy,
    'when: (w) => w.state(count).gte(1),',
    'when: (w) => w.state(count).gte(5),'
  );
  counterLegacy = replaceOnce(counterLegacy, "tw('text-primary')", "tw('text-emerald-600')");
  writeFileSync(counterPath, counterLegacy, 'utf8');

  const togglePath = path.join(dir, 'src/toggle.proto.ts');
  const toggleLegacy = replaceOnce(
    readFileSync(togglePath, 'utf8'),
    'def.props.setDefaults({ defaultActive: false, disabled: false });',
    'def.props.setDefaults({ defaultActive: true, disabled: false });'
  );
  writeFileSync(togglePath, toggleLegacy, 'utf8');

  c59ExtMigrateProjectOnDisk(dir);

  // 1. Written migrated source text carries perturbed values and drops template values.
  const migratedPropDefaultText = (fileText, propName) => {
    const sf = ts.createSourceFile(
      'migrated.proto.ts',
      fileText,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS
    );
    let found;
    c59ExtWalkNodes(sf, (n) => {
      if (found || !ts.isPropertyAssignment(n)) return;
      if (c59ExtPropKeyText(n.name, sf) !== propName) return;
      if (ts.isObjectLiteralExpression(n.initializer)) {
        const d = c59ExtFindObjectPropNode(n.initializer, 'default');
        if (d) found = d.initializer.getText(sf);
      }
    });
    return found;
  };

  const counterMigratedText = readFileSync(counterPath, 'utf8');
  assert.ok(
    counterMigratedText.includes('text-emerald-600'),
    'new style token present in migrated text'
  );
  assert.ok(!counterMigratedText.includes('text-primary'), 'template text-primary token absent');
  assert.match(counterMigratedText, /read\.get\(count\)\s*>=\s*5/, 'perturbed threshold 5 present');
  assert.ok(
    !/read\.get\(count\)\s*>=\s*1\b/.test(counterMigratedText),
    'template threshold >= 1 absent'
  );
  assert.equal(migratedPropDefaultText(counterMigratedText, 'step'), '3');
  assert.ok(!/step:\s*\{\s*type:\s*'number',\s*default:\s*1\b/.test(counterMigratedText));

  const toggleMigratedText = readFileSync(togglePath, 'utf8');
  assert.equal(migratedPropDefaultText(toggleMigratedText, 'defaultActive'), 'true');

  // 2. All perturbed migrated components compile from disk cleanly.
  const irs = {};
  for (const spec of c59ExtComponentSpecs) {
    irs[spec.exportName] = c59ExtCompileFromDisk(dir, spec).ir;
  }

  // 3. IR ABI defaults and content digests differ from original lock.
  const computed = c59ExtComputeAbiAndDigests(dir);
  assert.notEqual(computed.digests.ir, lock.digests.ir);
  assert.notEqual(computed.digests.overall, lock.digests.overall);
  const mismatches = c59ExtLockMismatches(computed, lock);
  assert.ok(mismatches.includes('digests.ir') && mismatches.includes('digests.overall'));
  const counterIrStep = computed.abi.ir.components.ExternalCounter.props.find(
    (p) => p.name === 'step'
  );
  assert.equal(counterIrStep.default, 3);
  assert.equal(counterIrStep.hasDefault, true);
  const toggleIrDefaultActive = computed.abi.ir.components.ExternalToggle.props.find(
    (p) => p.name === 'defaultActive'
  );
  assert.equal(toggleIrDefaultActive.default, true);

  // 4. Behavior on compiled React output confirms step=3, threshold=5, new token, and defaultActive=true.
  const counterCode = emitReact(irs.ExternalCounter);
  typecheckNativeModule([counterCode], 'react');
  const counterMounted = await mountCompiled('react', counterCode, 'ExternalCounter', {});
  try {
    const tokensNow = () => classTokens(counterMounted.rootEl());
    assert.equal(counterMounted.handle().count, 0);
    assert.equal(tokensNow().has('text-emerald-600'), false);
    await counterMounted.run(() => dispatchPressCommit(counterMounted.rootEl()));
    assert.equal(counterMounted.handle().count, 3, 'first press adds perturbed default step 3');
    assert.equal(
      tokensNow().has('text-emerald-600'),
      false,
      'count 3 below threshold 5 keeps token off'
    );
    await counterMounted.run(() => dispatchPressCommit(counterMounted.rootEl()));
    assert.equal(counterMounted.handle().count, 6, 'second press reaches 6');
    assert.equal(
      tokensNow().has('text-emerald-600'),
      true,
      'count 6 meets threshold 5 so new token turns on'
    );
    assert.equal(tokensNow().has('text-primary'), false, 'old token never emitted');
  } finally {
    await counterMounted.dispose();
  }

  const toggleCode = emitReact(irs.ExternalToggle);
  typecheckNativeModule([toggleCode], 'react');
  const toggleMounted = await mountCompiled('react', toggleCode, 'ExternalToggle', {});
  try {
    assert.equal(
      toggleMounted.handle().active,
      true,
      'omitted defaultActive uses perturbed default true'
    );
  } finally {
    await toggleMounted.dispose();
  }
});
test('C59 concise props.watch bodies migrate with identical ABI lock and runtime trace parity', async (t) => {
  const blockDir = c59ExtCopyFixture(t);
  const conciseDir = c59ExtCopyFixture(t);

  const legacyRuntime = await c59ExtBundleRuntime(blockDir, 'host-bootstrap.legacy.ts');
  const legacyTrace = await c59ExtRunConsumerTrace(c59ExtMakeAdapterMounts(legacyRuntime, true));
  assert.equal(legacyTrace.length, 8);

  const counterPath = path.join(conciseDir, 'src/counter.proto.ts');
  const counterText = readFileSync(counterPath, 'utf8');
  const blockWatch =
    "def.props.watch(['disabled'], (run) => {\n      disabled.set(Boolean(run.props.get().disabled));\n    });";
  const conciseWatch =
    "def.props.watch(['disabled'], (run) => disabled.set(Boolean(run.props.get().disabled)));";
  assert.ok(counterText.includes(blockWatch), 'counter block watch literal located');
  writeFileSync(counterPath, counterText.replace(blockWatch, conciseWatch), 'utf8');

  c59ExtMigrateProjectOnDisk(blockDir);
  c59ExtMigrateProjectOnDisk(conciseDir);
  const lock = JSON.parse(readFileSync(c59ExtAbiLockPath, 'utf8'));
  const blockComputed = c59ExtComputeAbiAndDigests(blockDir, { typecheck: true });
  const conciseComputed = c59ExtComputeAbiAndDigests(conciseDir, { typecheck: true });
  assert.deepEqual(blockComputed.digests, lock.digests);
  assert.deepEqual(conciseComputed.digests, lock.digests);
  assert.deepEqual(conciseComputed.abi, blockComputed.abi);
  assert.deepEqual(c59ExtLockMismatches(conciseComputed, lock), []);

  const conciseRuntime = await c59ExtBundleRuntime(conciseDir, 'host-bootstrap.migrated.ts', [
    '@proto.ui/core/authoring',
    '@proto.ui/core/internal',
  ]);
  const conciseTrace = await c59ExtRunConsumerTrace(c59ExtMakeAdapterMounts(conciseRuntime, false));
  assert.deepEqual(
    conciseTrace,
    legacyTrace,
    'concise watch migration drifted from 0.3 legacy trace'
  );

  const numericSource = [
    "import { definePrototype } from '@proto.ui/core';",
    "export const NumericWatch = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },",
    "  name: 'numeric-watch',",
    '  setup(def) {',
    "    def.props.define({ level: { type: 'number', empty: 'fallback' } });",
    '    def.props.setDefaults({ level: 2 });',
    "    const level = def.state.numberDiscrete('level', 0);",
    "    def.expose.state('level', level);",
    '    __WATCH__',
    "    def.expose.event('levelChanged', { payload: 'json' });",
    "    def.event.on('press.commit', (run) => { level.set(level.get() + 1); run.expose.emit('levelChanged', { level: 1 }); });",
    '    return (r) => r.slot();',
    '  },',
    '});',
    '',
  ].join('\n');
  const conciseNumSrc = numericSource.replace(
    '__WATCH__',
    "def.props.watch(['level'], (run) => level.set(Number(run.props.get().level)));"
  );
  const blockNumSrc = numericSource.replace(
    '__WATCH__',
    "def.props.watch(['level'], (run) => { level.set(Number(run.props.get().level)); });"
  );
  const conciseNumModel = c59ExtExtractLegacyModel(conciseNumSrc, 'numeric-watch.proto.ts');
  const blockNumModel = c59ExtExtractLegacyModel(blockNumSrc, 'numeric-watch.proto.ts');
  assert.equal(conciseNumModel.observeActions.length, 1);
  assert.deepEqual(conciseNumModel.observeActions, blockNumModel.observeActions);
});

test('C59 bounded migration explicitly rejects unsupported constructs before writing any disk file', (t) => {
  const injectBeforeSlotReturn = (relFile, insertion) => (dir) => {
    const p = path.join(dir, 'src', relFile);
    const text = readFileSync(p, 'utf8');
    const anchor = '    return (r) => r.slot();\n';
    assert.ok(text.includes(anchor), `slot return anchor present in ${relFile}`);
    writeFileSync(p, text.replace(anchor, `${insertion}\n${anchor}`), 'utf8');
  };
  const replaceOnceInFile = (relFile, from, to) => (dir) => {
    const p = path.join(dir, 'src', relFile);
    const text = readFileSync(p, 'utf8');
    assert.ok(text.includes(from), `expected legacy snippet present in ${relFile}: ${from}`);
    writeFileSync(p, text.replace(from, to), 'utf8');
  };

  const diskCases = [
    {
      name: 'second event.on listener alongside press.commit',
      mutate: injectBeforeSlotReturn(
        'counter.proto.ts',
        "    def.event.on('focus.commit', (run) => { disabled.set(true); });"
      ),
    },
    {
      name: 'subscribe component with extra state, expose.event and press.commit',
      mutate: injectBeforeSlotReturn(
        'theme-badge.proto.ts',
        [
          "    const extra = def.state.bool('extra', false);",
          "    def.expose.state('extra', extra);",
          "    def.expose.event('extraPing', { payload: 'json' });",
          "    def.event.on('press.commit', (run) => { extra.set(true); });",
        ].join('\n')
      ),
    },
    {
      name: 'provide component with extra local state, expose.state and press.commit',
      mutate: injectBeforeSlotReturn(
        'theme-panel.proto.ts',
        [
          "    const extra = def.state.bool('extra', false);",
          "    def.expose.state('extra', extra);",
          "    def.event.on('press.commit', (run) => { extra.set(true); });",
        ].join('\n')
      ),
    },
    {
      name: 'props.watch if statement with else branch',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        '      disabled.set(Boolean(run.props.get().disabled));',
        "      if (run.props.isProvided('disabled')) disabled.set(Boolean(run.props.get().disabled)); else disabled.set(false);"
      ),
    },
    {
      name: 'props.watch non-passthrough arithmetic on prop',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        '      disabled.set(Boolean(run.props.get().disabled));',
        '      count.set(run.props.get().step * 2);'
      ),
    },
    {
      name: 'concise props.watch body that is not a state set',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        "def.props.watch(['disabled'], (run) => {\n      disabled.set(Boolean(run.props.get().disabled));\n    });",
        "def.props.watch(['disabled'], (run) => Number(run.props.get().disabled));"
      ),
    },
    {
      name: 'press.commit if statement with else branch',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        '      if (disabled.get()) return;',
        '      if (disabled.get()) return; else count.set(0);'
      ),
    },
    {
      name: 'onCreated duplicate assignment to the same state',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        'def.lifecycle.onCreated((run) => {\n      disabled.set(Boolean(run.props.get().disabled));\n    });',
        'def.lifecycle.onCreated((run) => {\n      disabled.set(Boolean(run.props.get().disabled));\n      disabled.set(false);\n    });'
      ),
    },
    {
      name: 'unsupported def.lifecycle hook not modeled by bounded codemod',
      mutate: injectBeforeSlotReturn(
        'counter.proto.ts',
        '    def.lifecycle.onMounted((run) => {});'
      ),
    },
    {
      name: 'setDefaults entry for undeclared prop',
      mutate: replaceOnceInFile(
        'counter.proto.ts',
        'def.props.setDefaults({ step: 1, disabled: false });',
        'def.props.setDefaults({ step: 1, disabled: false, ghostDefault: 5 });'
      ),
    },
    {
      name: 'multiple createContextKey exports in context module',
      mutate: (dir) => {
        const p = path.join(dir, 'src/theme-context.ts');
        writeFileSync(
          p,
          readFileSync(p, 'utf8') +
            "\nexport const EXTRA_EXTERNAL_KEY = createContextKey<{ extra: string }>('extra-external');\n",
          'utf8'
        );
      },
    },
    {
      name: 'props.watch combined with context.subscribe',
      mutate: injectBeforeSlotReturn(
        'theme-badge.proto.ts',
        "    def.props.watch(['tone'], (run) => {});"
      ),
    },
  ];

  for (const c of diskCases) {
    const dir = c59ExtCopyFixture(t);
    c.mutate(dir);
    const srcDir = path.join(dir, 'src');
    const beforeMap = {};
    for (const f of readdirSync(srcDir).sort()) {
      beforeMap[f] = readFileSync(path.join(srcDir, f), 'utf8');
    }
    assert.throws(
      () => c59ExtMigrateProjectOnDisk(dir),
      (err) => {
        assert.ok(err instanceof Error, `${c.name}: throws Error`);
        assert.match(
          String(err.message),
          /bounded codemod explicit rejection/,
          `${c.name}: message must name explicit bounded rejection, got: ${String(err.message)}`
        );
        return true;
      },
      c.name
    );
    const afterMap = {};
    for (const f of readdirSync(srcDir).sort()) {
      afterMap[f] = readFileSync(path.join(srcDir, f), 'utf8');
    }
    assert.deepEqual(
      afterMap,
      beforeMap,
      `${c.name}: no project source file may change on rejection`
    );
  }

  const pureWatchEmitSrc = [
    "import { definePrototype } from '@proto.ui/core';",
    "export const PureWatchEmit = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },",
    "  name: 'pure-watch-emit',",
    '  setup(def) {',
    "    def.props.define({ level: { type: 'number', empty: 'fallback' } });",
    '    def.props.setDefaults({ level: 2 });',
    "    const level = def.state.numberDiscrete('level', 0);",
    "    def.expose.state('level', level);",
    "    def.expose.event('levelSynced', { payload: 'json' });",
    "    def.props.watch(['level'], (run) => { level.set(Number(run.props.get().level)); run.expose.emit('levelSynced', { value: 1 }); });",
    "    def.event.on('press.commit', (run) => { level.set(level.get() + 1); run.expose.emit('levelSynced', { value: 1 }); });",
    '    return (r) => r.slot();',
    '  },',
    '});',
    '',
  ].join('\n');
  assert.throws(
    () => c59ExtExtractLegacyModel(pureWatchEmitSrc, 'pure-watch-emit.proto.ts'),
    /bounded codemod explicit rejection/
  );

  const purePressNoExposeSrc = [
    "import { definePrototype } from '@proto.ui/core';",
    "export const PureNoExpose = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },",
    "  name: 'pure-no-expose',",
    '  setup(def) {',
    "    def.props.define({ level: { type: 'number', empty: 'fallback' } });",
    '    def.props.setDefaults({ level: 2 });',
    "    const level = def.state.numberDiscrete('level', 0);",
    "    def.expose.state('level', level);",
    "    def.event.on('press.commit', (run) => { level.set(level.get() + 1); });",
    '    return (r) => r.slot();',
    '  },',
    '});',
    '',
  ].join('\n');
  assert.throws(
    () => c59ExtExtractLegacyModel(purePressNoExposeSrc, 'pure-no-expose.proto.ts'),
    /bounded codemod explicit rejection/
  );
});
