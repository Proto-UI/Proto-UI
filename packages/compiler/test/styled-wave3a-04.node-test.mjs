import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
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

// Brutalist Badge & Card parts use element-backed roots (`el('div', {}, [slot()])`) and lower
// natively across all 4 Web targets.
const ELEMENT_ROOT_ENTRIES = [
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/badge/root.proto.ts'),
    publicName: 'BrutalistBadgeRoot',
    exportName: 'BrutalistBadgeRoot',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/card/root.proto.ts'),
    publicName: 'BrutalistCardRoot',
    exportName: 'BrutalistCardRoot',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/card/header.proto.ts'),
    publicName: 'BrutalistCardHeader',
    exportName: 'BrutalistCardHeader',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/card/content.proto.ts'),
    publicName: 'BrutalistCardContent',
    exportName: 'BrutalistCardContent',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/card/footer.proto.ts'),
    publicName: 'BrutalistCardFooter',
    exportName: 'BrutalistCardFooter',
  },
];

// Shadcn Card Header/Content/Footer preserve bare-slot passive DOM (`r.slot()`) required by
// card-style-projection.test.ts (`header.firstChild === heading`, `footer.firstChild === anchor`).
// They analyze & produce IR cleanly; Web/native targets currently fail closed on
// `style-rule on root kind slot` (same compiler gap as SurfaceRoot / AsyncRegionRoot).
const BARE_SLOT_STYLE_RULE_ENTRIES = [
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/card/header.proto.ts'),
    publicName: 'ShadcnCardHeader',
    exportName: 'ShadcnCardHeader',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/card/content.proto.ts'),
    publicName: 'ShadcnCardContent',
    exportName: 'ShadcnCardContent',
  },
  {
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/card/footer.proto.ts'),
    publicName: 'ShadcnCardFooter',
    exportName: 'ShadcnCardFooter',
  },
];

async function loadAdapterAndWave3aPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { BrutalistBadgeRoot } from './packages/prototypes/brutalist/src/badge/index.ts';
        export {
          BrutalistCardRoot,
          BrutalistCardHeader,
          BrutalistCardContent,
          BrutalistCardFooter,
        } from './packages/prototypes/brutalist/src/card/index.ts';
        export {
          ShadcnCardHeader,
          ShadcnCardContent,
          ShadcnCardFooter,
        } from './packages/prototypes/shadcn/src/card/index.ts';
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

function produceFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
  assert.equal(analysis.analysisComplete, true, JSON.stringify(analysis.diagnostics));
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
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

function readTokens(el) {
  const raw = el?.getAttribute?.('data-pui-style') ?? el?.className ?? '';
  return String(raw).split(/\s+/).filter(Boolean).sort();
}

async function mountCompiled(target, code, exportName, initialProps = {}, children = 'Content') {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    let currentProps = { ...initialProps };
    const render = async () => {
      await React.act(async () => {
        root.render(React.createElement(Component, currentProps, children));
        await flush();
      });
    };
    await render();
    return {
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
    const state = Vue.reactive({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ...state }, () => children),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        for (const key of Object.keys(state)) {
          if (!Object.hasOwn(next, key)) delete state[key];
        }
        Object.assign(state, next);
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
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { props: this.p }, [children]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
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

  if (target === 'web-components') {
    const tag = `pui-w3a-${++wcSeed}`;
    if (!window.customElements.get(tag)) {
      window.customElements.define(tag, Component);
    }
    const el = window.document.createElement(tag);
    if (typeof children === 'string') el.textContent = children;
    for (const [k, v] of Object.entries(initialProps)) el[k] = v;
    host.appendChild(el);
    await flush();
    return {
      rootEl: () => (el.shadowRoot ?? el).firstElementChild,
      setProps: async (next) => {
        if (typeof el.setProps === 'function') {
          el.setProps(next);
        } else {
          for (const [k, v] of Object.entries(next)) el[k] = v;
        }
        await flush();
      },
      dispose: async () => {
        el.remove();
        host.remove();
      },
    };
  }

  throw new Error(`Unsupported target: ${target}`);
}

const compiledCache = new Map();
function getCompiled(entry) {
  let record = compiledCache.get(entry.publicName);
  if (!record) {
    const ir = produceFile(entry.fileName, entry.publicName, entry.exportName);
    const web = {};
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      web[target] = emit(ir);
    }
    record = { ir, web };
    compiledCache.set(entry.publicName, record);
  }
  return record;
}

test('Wave 3A element-root Brutalist primitives analyze independently, emit all 4 Web targets, typecheck cleanly, and report honest GPUI/Flutter status', (t) => {
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };
  for (const entry of ELEMENT_ROOT_ENTRIES) {
    const { ir, web } = getCompiled(entry);
    for (const [target, code] of Object.entries(web)) {
      assert.equal(typeof code, 'string');
      assert.ok(code.length > 0, `${entry.publicName}/${target} emitted empty source`);
      modulesByTarget[target].push(code);
    }
    for (const [nativeName, emit] of [
      ['gpui', emitGpui],
      ['flutter', emitFlutter],
    ]) {
      let status = 'emitted';
      try {
        const out = emit(ir);
        assert.equal(typeof out, 'string');
        assert.ok(out.length > 0);
      } catch (err) {
        assert.ok(
          err instanceof ComponentIRDiagnostic,
          `${entry.publicName}/${nativeName} threw non-diagnostic: ${err}`
        );
        status = `rejected:${err.category}:${err.code}`;
      }
      t.diagnostic(`${entry.publicName}/${nativeName}: ${status}`);
    }
  }
  for (const [target, modules] of Object.entries(modulesByTarget)) {
    assert.equal(modules.length, ELEMENT_ROOT_ENTRIES.length);
    typecheckNativeModule(modules, target);
  }
});

test('Wave 3A bare-slot Shadcn Card parts analyze independently, emit natively on Web Components, and fail closed cleanly on other targets', (t) => {
  const wcModules = [];
  for (const entry of BARE_SLOT_STYLE_RULE_ENTRIES) {
    const ir = produceFile(entry.fileName, entry.publicName, entry.exportName);
    assert.equal(ir.view.kind, 'slot');
    for (const [targetName, emit] of [
      ...Object.entries(WEB_EMITTERS),
      ['gpui', emitGpui],
      ['flutter', emitFlutter],
    ]) {
      if (targetName === 'web-components') {
        const out = emit(ir);
        assert.equal(typeof out, 'string');
        assert.ok(out.length > 0, `${entry.publicName}/web-components emitted empty`);
        wcModules.push(out);
        t.diagnostic(`${entry.publicName}/web-components: emitted`);
        continue;
      }
      assert.throws(
        () => emit(ir),
        (err) => {
          assert.ok(
            err instanceof ComponentIRDiagnostic,
            `${entry.publicName}/${targetName} threw non-diagnostic: ${err}`
          );
          assert.equal(err.category, 'backend-missing', `${entry.publicName}/${targetName}`);
          t.diagnostic(`${entry.publicName}/${targetName}: fail-closed(${err.code})`);
          return true;
        }
      );
    }
  }
  assert.equal(wcModules.length, BARE_SLOT_STYLE_RULE_ENTRIES.length);
  typecheckNativeModule(wcModules, 'web-components');
});

test('BrutalistBadgeRoot honors tone fallback and passive boundary across all 4 Web targets', async () => {
  const entry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === 'BrutalistBadgeRoot');
  const { web } = getCompiled(entry);

  for (const target of Object.keys(WEB_EMITTERS)) {
    const mounted = await mountCompiled(target, web[target], 'BrutalistBadgeRoot', {}, 'New');
    try {
      const el = mounted.rootEl();
      assert.equal(el.getAttribute('role'), null, `${target}: roleless`);
      assert.ok(readTokens(el).includes('bg-canary'), `${target}: default accent bg`);
      assert.ok(readTokens(el).includes('text-canary-foreground'), `${target}: default accent fg`);
      assert.ok(readTokens(el).includes('border-2'), `${target}: base border`);

      await mounted.setProps({ tone: 'info' });
      assert.ok(readTokens(el).includes('bg-sky'), `${target}: info bg`);
      assert.ok(readTokens(el).includes('text-sky-foreground'), `${target}: info fg`);
      assert.ok(!readTokens(el).includes('bg-canary'), `${target}: accent cleared`);

      await mounted.setProps({ tone: 'danger' });
      assert.ok(readTokens(el).includes('bg-coral'), `${target}: danger bg`);
      assert.ok(readTokens(el).includes('text-coral-foreground'), `${target}: danger fg`);

      // Empty/omitted withdrawal restores default 'accent' via C-PROPS-0009
      await mounted.setProps({});
      assert.ok(readTokens(el).includes('bg-canary'), `${target}: restored accent bg`);
      assert.ok(!readTokens(el).includes('bg-coral'), `${target}: danger cleared`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('BrutalistCard parts honor size, divider, and context density propagation across Web targets', async () => {
  const rootEntry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === 'BrutalistCardRoot');
  const headerEntry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === 'BrutalistCardHeader');
  const contentEntry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === 'BrutalistCardContent');
  const footerEntry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === 'BrutalistCardFooter');

  for (const target of Object.keys(WEB_EMITTERS)) {
    const mRoot = await mountCompiled(
      target,
      getCompiled(rootEntry).web[target],
      'BrutalistCardRoot',
      {},
      'Card'
    );
    try {
      const el = mRoot.rootEl();
      assert.ok(readTokens(el).includes('gap-6'), `${target}: default gap-6`);
      assert.ok(readTokens(el).includes('py-6'), `${target}: default py-6`);
      await mRoot.setProps({ size: 'sm' });
      assert.ok(readTokens(el).includes('gap-4'), `${target}: sm gap-4`);
      assert.ok(readTokens(el).includes('py-4'), `${target}: sm py-4`);
      await mRoot.setProps({});
      assert.ok(readTokens(el).includes('gap-6'), `${target}: restored gap-6`);
    } finally {
      await mRoot.dispose();
    }

    const mHeader = await mountCompiled(
      target,
      getCompiled(headerEntry).web[target],
      'BrutalistCardHeader',
      {},
      'Title'
    );
    try {
      const el = mHeader.rootEl();
      assert.ok(readTokens(el).includes('px-6'), `${target}: standalone header px-6`);
      assert.ok(!readTokens(el).includes('border-b-2'), `${target}: header no divider initially`);
      await mHeader.setProps({ divider: true });
      assert.ok(readTokens(el).includes('border-b-2'), `${target}: header divider border`);
      assert.ok(readTokens(el).includes('pb-6'), `${target}: header divider pb-6`);
      await mHeader.setProps({ divider: false });
      assert.ok(!readTokens(el).includes('border-b-2'), `${target}: header divider cleared`);
    } finally {
      await mHeader.dispose();
    }

    const mContent = await mountCompiled(
      target,
      getCompiled(contentEntry).web[target],
      'BrutalistCardContent',
      {},
      'Body'
    );
    try {
      assert.ok(readTokens(mContent.rootEl()).includes('px-6'), `${target}: content px-6`);
    } finally {
      await mContent.dispose();
    }

    const mFooter = await mountCompiled(
      target,
      getCompiled(footerEntry).web[target],
      'BrutalistCardFooter',
      {},
      'Footer'
    );
    try {
      const el = mFooter.rootEl();
      assert.ok(readTokens(el).includes('px-6'), `${target}: standalone footer px-6`);
      assert.ok(!readTokens(el).includes('border-t-2'), `${target}: footer no divider initially`);
      await mFooter.setProps({ divider: true });
      assert.ok(readTokens(el).includes('border-t-2'), `${target}: footer divider border`);
      assert.ok(readTokens(el).includes('pt-6'), `${target}: footer divider pt-6`);
    } finally {
      await mFooter.dispose();
    }
  }

  // Live React Adapter context density propagation from 0.4 BrutalistCardRoot -> Header/Content/Footer
  const React = require('react');
  const loaded = await loadAdapterAndWave3aPrototypes();
  const AdaptToReact = loaded.createReactAdapter(React);
  const RootC = AdaptToReact(loaded.BrutalistCardRoot);
  const HeaderC = AdaptToReact(loaded.BrutalistCardHeader);
  const ContentC = AdaptToReact(loaded.BrutalistCardContent);
  const FooterC = AdaptToReact(loaded.BrutalistCardFooter);
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const reactRoot = require('react-dom/client').createRoot(host);
  try {
    await React.act(async () => {
      reactRoot.render(
        React.createElement(
          RootC,
          { size: 'sm' },
          React.createElement(HeaderC, { divider: true }, 'H'),
          React.createElement(ContentC, {}, 'C'),
          React.createElement(FooterC, { divider: true }, 'F')
        )
      );
      await flush();
    });
    const cardEl = host.firstElementChild;
    const [hEl, cEl, fEl] = [...cardEl.firstElementChild.children];
    assert.ok(readTokens(cardEl).includes('py-4'));
    assert.ok(readTokens(hEl).includes('px-4'));
    assert.ok(readTokens(hEl).includes('pb-4'));
    assert.ok(readTokens(cEl).includes('px-4'));
    assert.ok(readTokens(fEl).includes('px-4'));
    assert.ok(readTokens(fEl).includes('pt-4'));
  } finally {
    await React.act(async () => reactRoot.unmount());
    host.remove();
  }
});

test('React Adapter vs Compiled React token and behavioral parity across all 5 Brutalist Wave 3A primitives plus React Adapter checks for Shadcn Card parts', async () => {
  const React = require('react');
  const loaded = await loadAdapterAndWave3aPrototypes();
  const AdaptToReact = loaded.createReactAdapter(React);

  const compiledCases = [
    {
      name: 'BrutalistBadgeRoot',
      proto: loaded.BrutalistBadgeRoot,
      steps: [{}, { tone: 'info' }, { tone: 'danger' }, {}],
    },
    {
      name: 'BrutalistCardRoot',
      proto: loaded.BrutalistCardRoot,
      steps: [{}, { size: 'sm' }, { size: 'default' }],
    },
    {
      name: 'BrutalistCardHeader',
      proto: loaded.BrutalistCardHeader,
      steps: [{}, { divider: true }, { divider: false }],
    },
    {
      name: 'BrutalistCardContent',
      proto: loaded.BrutalistCardContent,
      steps: [{}],
    },
    {
      name: 'BrutalistCardFooter',
      proto: loaded.BrutalistCardFooter,
      steps: [{}, { divider: true }, { divider: false }],
    },
  ];

  for (const item of compiledCases) {
    const entry = ELEMENT_ROOT_ENTRIES.find((e) => e.publicName === item.name);
    const Compiled = loadGenerated(getCompiled(entry).web.react)[item.name];
    const Adapted = AdaptToReact(item.proto);

    const aHost = window.document.body.appendChild(window.document.createElement('section'));
    const cHost = window.document.body.appendChild(window.document.createElement('section'));
    const aRoot = require('react-dom/client').createRoot(aHost);
    const cRoot = require('react-dom/client').createRoot(cHost);

    try {
      for (const [idx, props] of item.steps.entries()) {
        await React.act(async () => {
          aRoot.render(React.createElement(Adapted, props, 'Label'));
          cRoot.render(React.createElement(Compiled, props, 'Label'));
          await flush();
        });
        const aTokens = readTokens(aHost.firstElementChild);
        const cTokens = readTokens(cHost.firstElementChild);
        assert.deepEqual(
          cTokens,
          aTokens,
          `${item.name} step ${idx} (${JSON.stringify(props)}) token mismatch`
        );
      }
    } finally {
      await React.act(async () => {
        aRoot.unmount();
        cRoot.unmount();
      });
      aHost.remove();
      cHost.remove();
    }
  }

  // Verify 0.4 Shadcn Card parts in React Adapter across new-york-v4, rhea, luma, and divider toggle
  const AdaptedHeader = AdaptToReact(loaded.ShadcnCardHeader);
  const AdaptedContent = AdaptToReact(loaded.ShadcnCardContent);
  const AdaptedFooter = AdaptToReact(loaded.ShadcnCardFooter);
  const sHost = window.document.body.appendChild(window.document.createElement('section'));
  const sRoot = require('react-dom/client').createRoot(sHost);
  try {
    await React.act(async () => {
      sRoot.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(AdaptedHeader, { styleProfile: 'rhea', divider: true }, 'H'),
          React.createElement(AdaptedContent, { styleProfile: 'rhea' }, 'C'),
          React.createElement(AdaptedFooter, { styleProfile: 'luma', divider: true }, 'F')
        )
      );
      await flush();
    });
    const [hEl, cEl, fEl] = [...sHost.children];
    assert.ok(readTokens(hEl).includes('px-5'));
    assert.ok(readTokens(hEl).includes('pb-5'));
    assert.deepEqual(readTokens(cEl), ['px-5']);
    assert.ok(readTokens(fEl).includes('px-6'));
    assert.ok(readTokens(fEl).includes('pt-6'));
    assert.ok(readTokens(fEl).includes('rounded-b-[var(--pui-radius-4xl)]'));
  } finally {
    await React.act(async () => sRoot.unmount());
    sHost.remove();
  }
});
