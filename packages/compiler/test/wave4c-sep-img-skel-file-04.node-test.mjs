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

/**
 * Wave 4C — 6 Styled prototypes harvested from Wave 0C-1 (#2961):
 * - Styled Separator (3/4): brutalist, duostrap, liquid-glass
 *   (shadcn/separator omitted because shadcn/test/separator.test.ts:104-120 pins 0.3
 *    rule-expose-state-web static data-[orientation=horizontal]:h-px lowering)
 * - Styled Image (3/4): brutalist, shadcn, liquid-glass
 *   (duostrap/image omitted because authored `appearance` prop awaits Wave 0D)
 */
const WAVE4C_ENTRIES = [
  {
    id: 'brutalist/separator/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/separator/root.proto.ts'),
    publicName: 'BrutalistSeparatorRoot',
    exportName: 'BrutalistSeparatorRoot',
    gpuiExpectedPattern: /accessible|treeHidden|orientation|role/i,
    flutterExpectedPattern: /accessible|treeHidden|orientation|role/i,
  },
  {
    id: 'duostrap/separator/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/separator/root.proto.ts'),
    publicName: 'DuostrapSeparatorRoot',
    exportName: 'default',
    gpuiExpectedPattern: /accessible|treeHidden|orientation|role/i,
    flutterExpectedPattern: /accessible|treeHidden|orientation|role/i,
  },
  {
    id: 'liquid-glass/separator/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/separator/root.proto.ts'),
    publicName: 'LiquidGlassSeparatorRoot',
    exportName: 'default',
    gpuiExpectedPattern: /accessible|preferences|treeHidden|orientation|role/i,
    flutterExpectedPattern: /accessible|treeHidden|orientation|role/i,
  },
  {
    id: 'brutalist/image/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/image/root.proto.ts'),
    publicName: 'BrutalistImageRoot',
    exportName: 'default',
    webExpected: 'fail-closed',
    webExpectedPattern: /capabilities|image-view|preferences/i,
    gpuiExpectedPattern: /image-view|native-control|preferences/i,
    flutterExpectedPattern: /image-view|callback|style-rule|native-control/i,
  },
  {
    id: 'shadcn/image/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/image/root.proto.ts'),
    publicName: 'ShadcnImageRoot',
    exportName: 'default',
    gpuiExpectedPattern: /image-view|native-control/i,
    flutterExpectedPattern: /image-view|callback|style-rule|native-control/i,
  },
  {
    id: 'liquid-glass/image/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/image/root.proto.ts'),
    publicName: 'LiquidGlassImageRoot',
    exportName: 'default',
    gpuiExpectedPattern: /image-view|native-control/i,
    flutterExpectedPattern: /image-view|callback|style-rule|native-control/i,
  },
];

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'HTMLImageElement',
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
  'getComputedStyle',
  'customElements',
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

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  assert.equal(
    analysis.sourceValid,
    true,
    `Source analysis invalid for ${fileName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  assert.equal(
    analysis.analysisComplete,
    true,
    `Source analysis incomplete for ${fileName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `Source analysis diagnostics for ${fileName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  const result = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    result.status,
    'produced',
    `Producer failed for ${fileName} (${exportName}): ${JSON.stringify(result.diagnostics)}`
  );
  assert.deepEqual(result.diagnostics, [], `Producer diagnostics for ${fileName}`);
  return { analysis, component: result.component };
}

function assertNativeTargetFailsClosed(emitFn, component, expectedPattern, label) {
  assert.throws(
    () => emitFn(component),
    (err) => {
      assert.ok(
        err instanceof ComponentIRDiagnostic,
        `[${label}] Expected ComponentIRDiagnostic, got ${err}`
      );
      assert.equal(err.code, 'host-lowering', `[${label}] code`);
      assert.equal(err.category, 'backend-missing', `[${label}] category`);
      assert.match(err.message, expectedPattern, `[${label}] message`);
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

async function loadAdapterAndWave4CPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { BrutalistSeparatorRoot } from './packages/prototypes/brutalist/src/separator/index.ts';
        export { separatorRoot as DuostrapSeparatorRoot } from './packages/prototypes/duostrap/src/separator/index.ts';
        export { separatorRoot as LiquidGlassSeparatorRoot } from './packages/prototypes/liquid-glass/src/separator/index.ts';
        export { BrutalistImageRoot } from './packages/prototypes/brutalist/src/image/index.ts';
        export { imageRoot as ShadcnImageRoot } from './packages/prototypes/shadcn/src/image/index.ts';
        export { imageRoot as LiquidGlassImageRoot } from './packages/prototypes/liquid-glass/src/image/index.ts';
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

function controlImageDecodes() {
  const requests = [];
  const original = window.HTMLImageElement.prototype.decode;
  window.HTMLImageElement.prototype.decode = function decode() {
    return new Promise((resolve, reject) => {
      requests.push({ resolve, reject });
    });
  };
  return {
    requests,
    restore() {
      window.HTMLImageElement.prototype.decode = original;
    },
  };
}

function toCamelEventName(reactProp) {
  const stripped = reactProp.slice(2);
  return stripped[0].toLowerCase() + stripped.slice(1);
}

function toKebabEventName(reactProp) {
  return toCamelEventName(reactProp).replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps = {}, listeners = {}) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const supportsRef = typeof Component === 'object' && Component !== null;
    const render = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(
            Component,
            supportsRef ? { ref, ...currentProps, ...listeners } : { ...currentProps, ...listeners }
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
        currentProps = { ...next };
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
    const state = Vue.ref({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state.value, ...listeners }),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        state.value = { ...next };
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
    const vue2Listeners = Object.fromEntries(
      Object.entries(listeners).map(([k, fn]) => [toKebabEventName(k), fn])
    );
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p, on: vue2Listeners });
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      rootEl: () => vm.$el,
      setProps: async (next) => {
        vm.p = { ...next };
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

  const tag = `pui-wave4c-verify-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  for (const [k, fn] of Object.entries(listeners)) {
    el.addEventListener(toCamelEventName(k), (ev) => fn(ev.detail));
  }
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  let previousKeys = Object.keys(initialProps);
  return {
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    setProps: async (next) => {
      for (const key of previousKeys) {
        if (!Object.hasOwn(next, key)) el[key] = undefined;
      }
      Object.assign(el, next);
      previousKeys = Object.keys(next);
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

function classTokens(el) {
  return (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort();
}

function adapterStyleTokens(el) {
  return (el?.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort();
}

test('Wave 4C: independent per-file compilation, strict 4-Web typecheck, and honest GPUI/Flutter checks across all 6 prototypes', () => {
  for (const entry of WAVE4C_ENTRIES) {
    const { component } = produceSingleFile(entry.file, entry.publicName, entry.exportName);
    for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
      if (entry.webExpected === 'fail-closed') {
        assertNativeTargetFailsClosed(
          emitFn,
          component,
          entry.webExpectedPattern,
          `${entry.id}/${target}`
        );
      } else {
        const code = emitFn(component);
        typecheckNativeModule(code, target);
      }
    }
    assertNativeTargetFailsClosed(
      emitGpui,
      component,
      entry.gpuiExpectedPattern,
      `${entry.id}/gpui`
    );
    assertNativeTargetFailsClosed(
      emitFlutter,
      component,
      entry.flutterExpectedPattern,
      `${entry.id}/flutter`
    );
  }
});

test('Wave 4C: Styled Separators live 4-Web execution (Brutalist, Duostrap, and Liquid Glass preference hairline/contrast)', async () => {
  const brutalistComp = produceSingleFile(
    WAVE4C_ENTRIES[0].file,
    'BrutalistSeparatorRoot',
    'BrutalistSeparatorRoot'
  ).component;
  const duostrapComp = produceSingleFile(
    WAVE4C_ENTRIES[1].file,
    'DuostrapSeparatorRoot',
    'default'
  ).component;
  const lgComp = produceSingleFile(
    WAVE4C_ENTRIES[2].file,
    'LiquidGlassSeparatorRoot',
    'default'
  ).component;

  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    // Brutalist Separator
    const bMounted = await mountCompiled(target, emitFn(brutalistComp), 'BrutalistSeparatorRoot');
    try {
      const root = bMounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[brutalist-sep][${target}] contentless`);
      assert.equal(root.getAttribute('aria-hidden'), 'true', `[brutalist-sep][${target}] hidden`);
      assert.equal(root.hasAttribute('role'), false, `[brutalist-sep][${target}] no role`);
      assert.ok(classTokens(root).includes('h-[2px]'), `[brutalist-sep][${target}] horizontal`);

      await bMounted.setProps({ decorative: false, orientation: 'vertical' });
      assert.equal(root.getAttribute('role'), 'separator', `[brutalist-sep][${target}] role`);
      assert.equal(
        root.getAttribute('aria-orientation'),
        'vertical',
        `[brutalist-sep][${target}] aria-orientation`
      );
      assert.ok(classTokens(root).includes('w-[2px]'), `[brutalist-sep][${target}] vertical`);
      assert.ok(!classTokens(root).includes('h-[2px]'), `[brutalist-sep][${target}] withdrew h`);
    } finally {
      await bMounted.dispose();
    }

    // Duostrap Separator
    const dMounted = await mountCompiled(target, emitFn(duostrapComp), 'DuostrapSeparatorRoot');
    try {
      const root = dMounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[duostrap-sep][${target}] contentless`);
      assert.ok(classTokens(root).includes('h-[1px]'), `[duostrap-sep][${target}] horizontal`);
      await dMounted.setProps({ decorative: false, orientation: 'vertical' });
      assert.equal(root.getAttribute('role'), 'separator', `[duostrap-sep][${target}] role`);
      assert.ok(classTokens(root).includes('w-[1px]'), `[duostrap-sep][${target}] vertical`);
    } finally {
      await dMounted.dispose();
    }

    // Liquid Glass Separator with live preference switching
    const prefs = createManualPreferenceSource({});
    const lgMounted = await mountCompiled(target, emitFn(lgComp), 'LiquidGlassSeparatorRoot', {
      preferenceSource: prefs,
    });
    try {
      const root = lgMounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[lg-sep][${target}] contentless`);
      assert.ok(classTokens(root).includes('bg-border'), `[lg-sep][${target}] opaque fallback`);
      assert.ok(
        !classTokens(root).includes('bg-foreground/20'),
        `[lg-sep][${target}] no translucent when prefs unknown`
      );

      await lgMounted.run(() => {
        prefs.set('preference.reducedTransparency', 'no-preference');
        prefs.set('preference.contrast', 'no-preference');
        prefs.set('preference.forcedColors', 'none');
      });
      assert.ok(
        classTokens(root).includes('bg-foreground/20'),
        `[lg-sep][${target}] translucent hairline when no-preference`
      );

      await lgMounted.setProps({ material: 'opaque', preferenceSource: prefs });
      assert.ok(
        classTokens(root).includes('bg-border'),
        `[lg-sep][${target}] explicit opaque restores bg-border`
      );
      assert.ok(
        !classTokens(root).includes('bg-foreground/20'),
        `[lg-sep][${target}] explicit opaque withdraws bg-foreground/20`
      );

      await lgMounted.run(() => {
        prefs.set('preference.contrast', 'more');
      });
      assert.ok(
        classTokens(root).includes('bg-muted-foreground'),
        `[lg-sep][${target}] high contrast elevates to bg-muted-foreground`
      );
    } finally {
      await lgMounted.dispose();
    }
  }
});

test('Wave 4C: Styled Images live 4-Web execution (Shadcn styleProfile/radius and Liquid Glass radius + decode lifecycle)', async () => {
  const shadcnImg = produceSingleFile(
    WAVE4C_ENTRIES[4].file,
    'ShadcnImageRoot',
    'default'
  ).component;
  const lgImg = produceSingleFile(
    WAVE4C_ENTRIES[5].file,
    'LiquidGlassImageRoot',
    'default'
  ).component;

  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    // Shadcn Image + profile default radii & explicit radius override
    {
      const decodes = controlImageDecodes();
      const mounted = await mountCompiled(target, emitFn(shadcnImg), 'ShadcnImageRoot', {
        source: 'image:shadcn',
        a11yMode: 'informative',
        alternativeText: 'Shadcn photo',
        fit: 'contain',
      });
      try {
        const img = mounted.rootEl();
        assert.equal(img.tagName.toLowerCase(), 'img', `[shadcn-img][${target}] img tag`);
        assert.ok(
          classTokens(img).includes('rounded-md'),
          `[shadcn-img][${target}] default new-york-v4 rounded-md`
        );
        await mounted.setProps({
          source: 'image:shadcn',
          a11yMode: 'informative',
          alternativeText: 'Shadcn photo',
          fit: 'contain',
          styleProfile: 'nova',
        });
        assert.ok(
          classTokens(img).includes('rounded-lg'),
          `[shadcn-img][${target}] nova profile rounded-lg`
        );
        await mounted.setProps({
          source: 'image:shadcn',
          a11yMode: 'informative',
          alternativeText: 'Shadcn photo',
          fit: 'contain',
          styleProfile: 'nova',
          radius: 'full',
        });
        assert.ok(
          classTokens(img).includes('rounded-full'),
          `[shadcn-img][${target}] explicit radius full`
        );
      } finally {
        await mounted.dispose();
        decodes.restore();
      }
    }

    // Liquid Glass Image + radius + event emission
    {
      const decodes = controlImageDecodes();
      const events = [];
      const mounted = await mountCompiled(
        target,
        emitFn(lgImg),
        'LiquidGlassImageRoot',
        {
          source: 'image:lg',
          a11yMode: 'informative',
          alternativeText: 'LG photo',
          fit: 'fill',
          radius: '2xl',
        },
        { onLoadingStatusChange: (e) => events.push(e) }
      );
      try {
        const img = mounted.rootEl();
        assert.equal(img.tagName.toLowerCase(), 'img', `[lg-img][${target}] img tag`);
        assert.equal(img.style.objectFit, 'fill', `[lg-img][${target}] objectFit fill`);
        assert.ok(classTokens(img).includes('rounded-2xl'), `[lg-img][${target}] rounded-2xl`);
        decodes.requests[0].resolve();
        await flush();
        assert.equal(mounted.handle().loadingStatus, 'loaded', `[lg-img][${target}] loaded`);
        assert.deepEqual(events.at(-1), {
          source: 'image:lg',
          previousStatus: 'loading',
          status: 'loaded',
        });
      } finally {
        await mounted.dispose();
        decodes.restore();
      }
    }
  }
});

test('Wave 4C: React Adapter vs Compiled React parity for Styled Separators and Styled Images', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const {
    createReactAdapter,
    BrutalistSeparatorRoot,
    DuostrapSeparatorRoot,
    LiquidGlassSeparatorRoot,
    BrutalistImageRoot,
    ShadcnImageRoot,
    LiquidGlassImageRoot,
  } = await loadAdapterAndWave4CPrototypes();

  const AdaptToReact = createReactAdapter(React);
  const mountAdapter = async (proto, initialProps = {}) => {
    const AdapterComp = AdaptToReact(proto);
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const render = async () => {
      await React.act(async () => {
        root.render(React.createElement(AdapterComp, { ref, ...currentProps }));
        await flush();
      });
    };
    await render();
    return {
      rootEl: () => host.firstElementChild,
      exposes: () => ref.current.getExposes(),
      setProps: async (next) => {
        currentProps = { ...next };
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
  };

  // Separator parity (Brutalist, Duostrap, Liquid Glass)
  const sepCases = [
    [WAVE4C_ENTRIES[0], BrutalistSeparatorRoot],
    [WAVE4C_ENTRIES[1], DuostrapSeparatorRoot],
    [WAVE4C_ENTRIES[2], LiquidGlassSeparatorRoot],
  ];
  for (const [entry, proto] of sepCases) {
    const { component } = produceSingleFile(entry.file, entry.publicName, entry.exportName);
    const adapter = await mountAdapter(proto);
    const compiled = await mountCompiled('react', emitReact(component), entry.publicName);
    try {
      for (const next of [
        {},
        { decorative: false, orientation: 'vertical' },
        { decorative: false, orientation: 'horizontal' },
        { decorative: true, orientation: 'horizontal' },
      ]) {
        await adapter.setProps(next);
        await compiled.setProps(next);
        assert.equal(adapter.rootEl().getAttribute('role'), compiled.rootEl().getAttribute('role'));
        assert.equal(
          adapter.rootEl().getAttribute('aria-orientation'),
          compiled.rootEl().getAttribute('aria-orientation')
        );
        assert.equal(
          adapter.rootEl().getAttribute('aria-hidden'),
          compiled.rootEl().getAttribute('aria-hidden')
        );
        assert.deepEqual(adapterStyleTokens(adapter.rootEl()), classTokens(compiled.rootEl()));
      }
    } finally {
      await adapter.dispose();
      await compiled.dispose();
    }
  }

  // Image parity (Shadcn, Liquid Glass; Brutalist Image verified via React Adapter + 0-diagnostic IR)
  const imgCases = [
    [
      WAVE4C_ENTRIES[4],
      ShadcnImageRoot,
      { source: 'image:p2', alternativeText: 'P2', fit: 'contain', styleProfile: 'nova' },
    ],
    [
      WAVE4C_ENTRIES[5],
      LiquidGlassImageRoot,
      { source: 'image:p3', alternativeText: 'P3', fit: 'fill', radius: 'xl' },
    ],
  ];
  // Verify Brutalist Image preserves static declareImageView module propagation & Adapter rendering
  {
    assert.equal(BrutalistImageRoot.modules?.length, 1);
    const decodes = controlImageDecodes();
    const adapter = await mountAdapter(BrutalistImageRoot, {
      source: 'image:p1',
      alternativeText: 'P1',
      fit: 'cover',
    });
    try {
      assert.equal(adapter.rootEl().tagName.toLowerCase(), 'img');
      assert.equal(adapter.rootEl().getAttribute('src'), 'image:p1');
      assert.ok(adapterStyleTokens(adapter.rootEl()).includes('border-black'));
      for (const req of decodes.requests) req.resolve();
      await flush();
      assert.equal(adapter.exposes().loadingStatus.get(), 'loaded');
    } finally {
      await adapter.dispose();
      decodes.restore();
    }
  }
  for (const [entry, proto, props] of imgCases) {
    const decodes = controlImageDecodes();
    const { component } = produceSingleFile(entry.file, entry.publicName, entry.exportName);
    const adapter = await mountAdapter(proto, props);
    const compiled = await mountCompiled('react', emitReact(component), entry.publicName, props);
    try {
      assert.equal(adapter.rootEl().tagName, compiled.rootEl().tagName);
      assert.equal(adapter.rootEl().getAttribute('src'), compiled.rootEl().getAttribute('src'));
      assert.equal(adapter.rootEl().alt, compiled.rootEl().alt);
      assert.equal(adapter.rootEl().style.objectFit, compiled.rootEl().style.objectFit);
      assert.deepEqual(adapterStyleTokens(adapter.rootEl()), classTokens(compiled.rootEl()));
      for (const req of decodes.requests) req.resolve();
      await flush();
      assert.equal(adapter.exposes().loadingStatus.get(), 'loaded');
      assert.equal(compiled.handle().loadingStatus, 'loaded');
    } finally {
      await adapter.dispose();
      await compiled.dispose();
      decodes.restore();
    }
  }
});
