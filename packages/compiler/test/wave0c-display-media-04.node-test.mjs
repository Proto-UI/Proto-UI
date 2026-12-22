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
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const WAVE0C_ENTRIES = [
  {
    id: 'base/separator/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/separator/root.proto.ts'),
    publicName: 'BaseSeparatorRoot',
    exportName: 'default',
    gpuiExpectedPattern: /accessible|treeHidden|orientation|role/i,
    flutterExpectedPattern: /accessible|treeHidden|orientation|role/i,
  },
  {
    id: 'base/image/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/image/root.proto.ts'),
    publicName: 'BaseImageRoot',
    exportName: 'default',
    gpuiExpectedPattern: /image-view|native-control/i,
    flutterExpectedPattern: /image-view|callback/i,
  },
  {
    id: 'brutalist/skeleton/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/skeleton/root.proto.ts'),
    publicName: 'BrutalistSkeletonRoot',
    exportName: 'BrutalistSkeletonRoot',
    gpuiExpectedPattern: /accessible|treeHidden/i,
    flutterExpectedPattern: /accessible|treeHidden/i,
  },
  {
    id: 'brutalist/spinner/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/spinner/root.proto.ts'),
    publicName: 'BrutalistSpinnerRoot',
    exportName: 'BrutalistSpinnerRoot',
    gpuiExpectedPattern: /accessible|treeHidden/i,
    flutterExpectedPattern: /accessible|treeHidden/i,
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

function createSingleFileProgram(fileName, sourceOverrides) {
  return createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    ...(sourceOverrides ? { sourceOverrides } : {}),
  });
}

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const program = createSingleFileProgram(fileName);
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `Source analysis failed for ${fileName}: ${JSON.stringify(analysis.diagnostics)}`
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

function produceVirtual(entryName, source, publicName) {
  const entry = path.join(repoRoot, 'packages/prototypes/base/src', entryName);
  const program = createSingleFileProgram(entry, { [entry]: source });
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `Source analysis failed for ${entryName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  assert.equal(
    result.status,
    'produced',
    `Producer failed for ${entryName}: ${JSON.stringify(result.diagnostics)}`
  );
  return result.component;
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

async function loadAdapterAndWave0CPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export {
          separatorRoot,
          asSeparatorRoot,
        } from './packages/prototypes/base/src/separator/index.ts';
        export { imageRoot, asImageRoot } from './packages/prototypes/base/src/image/index.ts';
        export { BrutalistSkeletonRoot } from './packages/prototypes/brutalist/src/skeleton/index.ts';
        export { BrutalistSpinnerRoot } from './packages/prototypes/brutalist/src/spinner/index.ts';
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

let wcSeed = 0;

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
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-wave0c-verify-${wcSeed++}`;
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

test('Wave 0C-1: independent per-file compilation, strict 4-Web typecheck, and honest GPUI/Flutter checks', () => {
  for (const entry of WAVE0C_ENTRIES) {
    const { component } = produceSingleFile(entry.file, entry.publicName, entry.exportName);
    for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
      const code = emitFn(component);
      typecheckNativeModule(code, target);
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

test('Wave 0C-1: BaseSeparator live 4-Web accessible.tree({ hidden }), withdrawable aria-orientation/role, and contentless root', async () => {
  const { component } = produceSingleFile(WAVE0C_ENTRIES[0].file, 'BaseSeparatorRoot', 'default');
  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    const code = emitFn(component);
    const mounted = await mountCompiled(target, code, 'BaseSeparatorRoot');
    try {
      const root = mounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[${target}] contentless root`);
      assert.equal(root.getAttribute('aria-hidden'), 'true', `[${target}] default aria-hidden`);
      assert.equal(root.hasAttribute('hidden'), false, `[${target}] never sets HTML hidden`);
      assert.equal(root.hasAttribute('role'), false, `[${target}] decorative omits role`);
      assert.equal(
        root.hasAttribute('aria-orientation'),
        false,
        `[${target}] decorative omits aria-orientation`
      );
      assert.equal(mounted.handle().orientation, 'horizontal', `[${target}] default orientation`);
      assert.equal(mounted.handle().decorative, true, `[${target}] default decorative`);

      await mounted.setProps({ decorative: false, orientation: 'vertical' });
      assert.equal(root.getAttribute('role'), 'separator', `[${target}] semantic role`);
      assert.equal(
        root.getAttribute('aria-orientation'),
        'vertical',
        `[${target}] semantic vertical aria-orientation`
      );
      assert.equal(root.getAttribute('aria-hidden'), 'false', `[${target}] semantic aria-hidden`);
      assert.equal(root.hasAttribute('hidden'), false, `[${target}] still no HTML hidden`);
      assert.equal(mounted.handle().orientation, 'vertical', `[${target}] handle orientation`);
      assert.equal(mounted.handle().decorative, false, `[${target}] handle decorative`);

      await mounted.setProps({ decorative: false, orientation: 'horizontal' });
      assert.equal(
        root.getAttribute('aria-orientation'),
        'horizontal',
        `[${target}] live switch to horizontal`
      );

      await mounted.setProps({ decorative: true, orientation: 'horizontal' });
      assert.equal(root.getAttribute('aria-hidden'), 'true', `[${target}] restored decorative`);
      assert.equal(root.hasAttribute('role'), false, `[${target}] role withdrawn`);
      assert.equal(
        root.hasAttribute('aria-orientation'),
        false,
        `[${target}] aria-orientation withdrawn`
      );
    } finally {
      await mounted.dispose();
    }
  }
});

test('Wave 0C-1: BaseImage live 4-Web native imageView lifecycle, fit, a11yMode, and events', async () => {
  const { component } = produceSingleFile(WAVE0C_ENTRIES[1].file, 'BaseImageRoot', 'default');
  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    const decodes = controlImageDecodes();
    const events = [];
    const code = emitFn(component);
    const mounted = await mountCompiled(
      target,
      code,
      'BaseImageRoot',
      {
        source: 'image:hero',
        a11yMode: 'informative',
        alternativeText: 'Hero',
        fit: 'cover',
      },
      { onLoadingStatusChange: (payload) => events.push(payload) }
    );
    try {
      const img = mounted.rootEl();
      assert.equal(img.tagName.toLowerCase(), 'img', `[${target}] renders img element`);
      assert.equal(img.getAttribute('src'), 'image:hero', `[${target}] src`);
      assert.equal(img.alt, 'Hero', `[${target}] alt`);
      assert.equal(img.style.objectFit, 'cover', `[${target}] objectFit`);
      assert.equal(mounted.handle().source, 'image:hero', `[${target}] handle.source`);
      assert.equal(mounted.handle().fit, 'cover', `[${target}] handle.fit`);
      assert.equal(mounted.handle().loadingStatus, 'loading', `[${target}] initial loading`);
      assert.deepEqual(events, [
        { source: 'image:hero', previousStatus: 'idle', status: 'loading' },
      ]);

      decodes.requests[0].resolve();
      await flush();
      assert.equal(mounted.handle().loadingStatus, 'loaded', `[${target}] loaded`);
      assert.deepEqual(events.at(-1), {
        source: 'image:hero',
        previousStatus: 'loading',
        status: 'loaded',
      });

      await mounted.setProps({
        source: 'image:next',
        a11yMode: 'informative',
        alternativeText: 'Next',
        fit: 'contain',
      });
      assert.equal(img.getAttribute('src'), 'image:next', `[${target}] updated src`);
      assert.equal(img.style.objectFit, 'contain', `[${target}] updated fit`);
      assert.equal(mounted.handle().loadingStatus, 'loading', `[${target}] reloading`);

      decodes.requests[1].reject(new Error('decode failed'));
      await flush();
      assert.equal(mounted.handle().loadingStatus, 'error', `[${target}] error`);
      assert.deepEqual(events.at(-1), {
        source: 'image:next',
        previousStatus: 'loading',
        status: 'error',
      });

      await mounted.setProps({
        source: 'image:bg',
        a11yMode: 'decorative',
        alternativeText: '',
        fit: 'fill',
      });
      assert.equal(img.alt, '', `[${target}] decorative empty alt`);
      assert.equal(img.style.objectFit, 'fill', `[${target}] fill`);
    } finally {
      await mounted.dispose();
      decodes.restore();
    }
  }
});

test('Wave 0C-1: BrutalistSkeleton and BrutalistSpinner live 4-Web contentless aria-hidden and size rules', async () => {
  const { component: skeletonComp } = produceSingleFile(
    WAVE0C_ENTRIES[2].file,
    'BrutalistSkeletonRoot',
    'BrutalistSkeletonRoot'
  );
  const { component: spinnerComp } = produceSingleFile(
    WAVE0C_ENTRIES[3].file,
    'BrutalistSpinnerRoot',
    'BrutalistSpinnerRoot'
  );

  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    const skMounted = await mountCompiled(target, emitFn(skeletonComp), 'BrutalistSkeletonRoot');
    try {
      const root = skMounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[skeleton][${target}] contentless`);
      assert.equal(root.getAttribute('aria-hidden'), 'true', `[skeleton][${target}] aria-hidden`);
      assert.equal(root.hasAttribute('hidden'), false, `[skeleton][${target}] no HTML hidden`);
      assert.equal(root.hasAttribute('role'), false, `[skeleton][${target}] no role`);
      assert.deepEqual(
        classTokens(root),
        ['bg-secondary-background', 'block', 'border-2', 'border-black', 'rounded-base'],
        `[skeleton][${target}] visual tokens`
      );
    } finally {
      await skMounted.dispose();
    }

    const spMounted = await mountCompiled(target, emitFn(spinnerComp), 'BrutalistSpinnerRoot');
    try {
      const root = spMounted.rootEl();
      assert.equal(root.childNodes.length, 0, `[spinner][${target}] contentless`);
      assert.equal(root.getAttribute('aria-hidden'), 'true', `[spinner][${target}] aria-hidden`);
      assert.equal(root.hasAttribute('hidden'), false, `[spinner][${target}] no HTML hidden`);
      assert.equal(root.hasAttribute('role'), false, `[spinner][${target}] no role`);
      assert.ok(classTokens(root).includes('h-6'), `[spinner][${target}] default md h-6`);
      assert.ok(classTokens(root).includes('w-6'), `[spinner][${target}] default md w-6`);
      assert.ok(classTokens(root).includes('animate-spin'), `[spinner][${target}] animate-spin`);

      await spMounted.setProps({ size: 'sm' });
      assert.ok(classTokens(root).includes('h-4'), `[spinner][${target}] sm h-4`);
      assert.ok(classTokens(root).includes('w-4'), `[spinner][${target}] sm w-4`);

      await spMounted.setProps({ size: 'lg' });
      assert.ok(classTokens(root).includes('h-8'), `[spinner][${target}] lg h-8`);
      assert.ok(classTokens(root).includes('w-8'), `[spinner][${target}] lg w-8`);

      if (target === 'web-components') {
        // C-PROPS-0009: setting a Web Component property to undefined is present+empty,
        // so empty: 'fallback' retains the previous valid value ('lg').
        await spMounted.setProps({});
        assert.ok(
          classTokens(root).includes('h-8'),
          `[spinner][${target}] retains lg h-8 on undefined`
        );
        await spMounted.setProps({ size: 'md' });
        assert.ok(classTokens(root).includes('h-6'), `[spinner][${target}] explicit md h-6`);
        assert.ok(classTokens(root).includes('w-6'), `[spinner][${target}] explicit md w-6`);
      } else {
        await spMounted.setProps({});
        assert.ok(classTokens(root).includes('h-6'), `[spinner][${target}] fallback md h-6`);
        assert.ok(classTokens(root).includes('w-6'), `[spinner][${target}] fallback md w-6`);
        assert.ok(!classTokens(root).includes('h-8'), `[spinner][${target}] removed lg h-8`);
      }
    } finally {
      await spMounted.dispose();
    }
  }
});

test('Wave 0C-1: Focusable.blurSelf() and ActionContext.focusSelf() compile strictly, fail closed on GPUI/Flutter, and work live across 4 Web targets', async () => {
  const source = `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'wave0c-focus-blur-probe',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        const focus = asFocusable();
        focus.configure({ disabled: props.disabled });
        const focusViaAction = def.action('focusViaAction', (run) => {
          run.focusSelf({ reason: 'programmatic', preventScroll: true });
        });
        const focusViaActionBare = def.action('focusViaActionBare', (run) => {
          run.focusSelf();
        });
        def.expose.state('focused', focus.focused);
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        def.expose.action('focusViaAction', focusViaAction);
        def.expose.action('focusViaActionBare', focusViaActionBare);
        return (r) => r.el('div', { tabIndex: 0 }, []);
      },
    });
  `;
  const component = produceVirtual('__wave0c-focus-blur-probe.proto.ts', source, 'FocusBlurProbe');

  assertNativeTargetFailsClosed(
    emitGpui,
    component,
    /focus|blurCommand|focusSelf/i,
    'focus-blur-probe/gpui'
  );
  assertNativeTargetFailsClosed(
    emitFlutter,
    component,
    /focus|blurCommand|focusSelf/i,
    'focus-blur-probe/flutter'
  );

  for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
    const code = emitFn(component);
    typecheckNativeModule(code, target);

    const mounted = await mountCompiled(target, code, 'FocusBlurProbe');
    try {
      const root = mounted.rootEl();
      const handle = mounted.handle();
      assert.equal(handle.focused, false, `[${target}] initially unfocused`);

      handle.focusViaAction();
      await flush();
      assert.equal(window.document.activeElement, root, `[${target}] focused via run.focusSelf`);
      assert.equal(handle.focused, true, `[${target}] focused state true`);

      handle.blurSelf();
      await flush();
      assert.notEqual(window.document.activeElement, root, `[${target}] blurred via blurSelf`);
      assert.equal(handle.focused, false, `[${target}] focused state false after blurSelf`);

      handle.focusViaActionBare();
      await flush();
      assert.equal(
        window.document.activeElement,
        root,
        `[${target}] focused via bare run.focusSelf()`
      );
      handle.blurSelf();
      await flush();
      assert.notEqual(window.document.activeElement, root, `[${target}] blurred again`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('Wave 0C-1: React Adapter vs Compiled React parity for BaseSeparator, BaseImage, BrutalistSkeleton, and BrutalistSpinner', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const {
    createReactAdapter,
    separatorRoot,
    imageRoot,
    BrutalistSkeletonRoot,
    BrutalistSpinnerRoot,
  } = await loadAdapterAndWave0CPrototypes();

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
      dispose: async () => {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  };

  // 1. BaseSeparator parity
  {
    const { component } = produceSingleFile(WAVE0C_ENTRIES[0].file, 'BaseSeparatorRoot', 'default');
    const adapter = await mountAdapter(separatorRoot);
    const compiled = await mountCompiled('react', emitReact(component), 'BaseSeparatorRoot');
    try {
      const snapshot = (el) => ({
        children: el.childNodes.length,
        role: el.getAttribute('role'),
        ariaOrientation: el.getAttribute('aria-orientation'),
        ariaHidden: el.getAttribute('aria-hidden'),
        htmlHidden: el.hasAttribute('hidden'),
      });
      assert.deepEqual(snapshot(adapter.rootEl()), snapshot(compiled.rootEl()));
      for (const next of [
        { decorative: false, orientation: 'vertical' },
        { decorative: false, orientation: 'horizontal' },
        { decorative: true, orientation: 'horizontal' },
      ]) {
        await adapter.setProps(next);
        await compiled.setProps(next);
        assert.deepEqual(snapshot(adapter.rootEl()), snapshot(compiled.rootEl()));
      }
    } finally {
      await adapter.dispose();
      await compiled.dispose();
    }
  }

  // 2. BaseImage parity
  {
    const decodes = controlImageDecodes();
    const { component } = produceSingleFile(WAVE0C_ENTRIES[1].file, 'BaseImageRoot', 'default');
    const adapterEvents = [];
    const compiledEvents = [];
    const adapter = await mountAdapter(imageRoot, {
      source: 'image:parity',
      a11yMode: 'informative',
      alternativeText: 'Parity',
      fit: 'cover',
      onLoadingStatusChange: (e) => adapterEvents.push(e),
    });
    const compiled = await mountCompiled(
      'react',
      emitReact(component),
      'BaseImageRoot',
      {
        source: 'image:parity',
        a11yMode: 'informative',
        alternativeText: 'Parity',
        fit: 'cover',
      },
      { onLoadingStatusChange: (e) => compiledEvents.push(e) }
    );
    try {
      const snapImg = (el) => ({
        tag: el.tagName.toLowerCase(),
        src: el.getAttribute('src'),
        alt: el.alt,
        fit: el.style.objectFit,
      });
      assert.deepEqual(snapImg(adapter.rootEl()), snapImg(compiled.rootEl()));
      assert.equal(adapter.exposes().loadingStatus.get(), compiled.handle().loadingStatus);
      assert.equal(adapter.exposes().source.get(), compiled.handle().source);
      assert.equal(adapter.exposes().fit.get(), compiled.handle().fit);
      for (const req of decodes.requests) req.resolve();
      await flush();
      assert.equal(adapter.exposes().loadingStatus.get(), 'loaded');
      assert.equal(compiled.handle().loadingStatus, 'loaded');
      assert.deepEqual(adapterEvents, compiledEvents);
    } finally {
      await adapter.dispose();
      await compiled.dispose();
      decodes.restore();
    }
  }

  // 3. BrutalistSkeleton parity
  {
    const { component } = produceSingleFile(
      WAVE0C_ENTRIES[2].file,
      'BrutalistSkeletonRoot',
      'BrutalistSkeletonRoot'
    );
    const adapter = await mountAdapter(BrutalistSkeletonRoot);
    const compiled = await mountCompiled('react', emitReact(component), 'BrutalistSkeletonRoot');
    try {
      assert.equal(
        adapter.rootEl().getAttribute('aria-hidden'),
        compiled.rootEl().getAttribute('aria-hidden')
      );
      assert.equal(
        adapter.rootEl().hasAttribute('hidden'),
        compiled.rootEl().hasAttribute('hidden')
      );
      assert.equal(adapter.rootEl().childNodes.length, compiled.rootEl().childNodes.length);
      assert.deepEqual(adapterStyleTokens(adapter.rootEl()), classTokens(compiled.rootEl()));
    } finally {
      await adapter.dispose();
      await compiled.dispose();
    }
  }

  // 4. BrutalistSpinner parity
  {
    const { component } = produceSingleFile(
      WAVE0C_ENTRIES[3].file,
      'BrutalistSpinnerRoot',
      'BrutalistSpinnerRoot'
    );
    const adapter = await mountAdapter(BrutalistSpinnerRoot);
    const compiled = await mountCompiled('react', emitReact(component), 'BrutalistSpinnerRoot');
    try {
      for (const next of [{}, { size: 'sm' }, { size: 'lg' }, {}]) {
        await adapter.setProps(next);
        await compiled.setProps(next);
        assert.equal(
          adapter.rootEl().getAttribute('aria-hidden'),
          compiled.rootEl().getAttribute('aria-hidden')
        );
        assert.equal(adapter.rootEl().childNodes.length, compiled.rootEl().childNodes.length);
        assert.deepEqual(adapterStyleTokens(adapter.rootEl()), classTokens(compiled.rootEl()));
      }
    } finally {
      await adapter.dispose();
      await compiled.dispose();
    }
  }
});
