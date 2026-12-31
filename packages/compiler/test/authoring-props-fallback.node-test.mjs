import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { lowerReference } from './reference/lower.mjs';
import { dispatchPressCommit } from './fixtures/dom-gestures.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const { HostValueError } = require('@proto.ui/compiler/support/values');

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'customElements',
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
  'getComputedStyle',
]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () => new Promise((resolve) => setImmediate(resolve));

function produce(source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(import.meta.dirname, `__cprops0009_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  if (expectProduced) {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }
  return result;
}

async function loadAdapters() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { AdaptToWebComponent, setElementProps } from './packages/adapters/web-component/src/index.ts';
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

const FALLBACK_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'fallback-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['xs', 'sm', 'base', 'lg', 'xl'],
          default: 'base',
          empty: 'fallback',
        },
        active: {
          type: 'boolean',
          default: false,
          empty: 'fallback',
        },
        label: {
          type: 'string',
          default: 'default-label',
          empty: 'fallback',
        },
        count: {
          type: 'number',
          default: 10,
          empty: 'fallback',
        },
      });
      const sizeChanges = def.state.define<number>('sizeChanges', { initialize: () => 0 });
      const clicks = def.state.define<number>('clicks', { initialize: () => 0 });
      def.observe(
        props.size,
        def.action('onSizeChange', (run) => {
          run.set(sizeChanges, run.get(sizeChanges) + 1);
        })
      );
      def.expose.action(
        'bump',
        def.action('bump', (run) => {
          run.set(clicks, run.get(clicks) + 1);
        })
      );
      const summary = def.derive<string>(
        'summary',
        (read) =>
          read.get(props.size) +
          '|' +
          (read.get(props.active) ? 'true' : 'false') +
          '|' +
          read.get(props.label) +
          '|' +
          (read.get(props.count) === 10 ? '10' : read.get(props.count) === 42 ? '42' : 'other')
      );
      def.expose.state('size', props.size);
      def.expose.state('active', props.active);
      def.expose.state('label', props.label);
      def.expose.state('count', props.count);
      def.expose.state('sizeChanges', sizeChanges);
      def.expose.state('clicks', clicks);
      return (r) => r.el('span', {}, [r.get(summary)]);
    },
  });
`;

const STRICT_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'strict-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['sm', 'base', 'lg'],
          default: 'base',
        },
        count: {
          type: 'number',
          default: 1,
        },
      });
      def.expose.state('size', props.size);
      def.expose.state('count', props.count);
      return (r) => r.el('span', {}, [r.get(props.size)]);
    },
  });
`;

const MIXED_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'mixed-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['sm', 'base', 'lg'],
          default: 'base',
          empty: 'fallback',
        },
        strictFlag: {
          type: 'boolean',
          default: false,
        },
      });
      def.expose.state('size', props.size);
      def.expose.state('strictFlag', props.strictFlag);
      return (r) => r.el('span', {}, [r.get(props.size)]);
    },
  });
`;

const CONSTRAINED_FALLBACK_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'constrained-fallback',
    setup(def) {
      const props = def.props.define({
        level: {
          type: 'number',
          default: 50,
          constraints: { min: 0, max: 100, step: 10 },
          empty: 'fallback',
        },
        range: {
          type: 'number-list',
          default: [20, 80],
          constraints: { min: 0, max: 100, sorted: 'asc', minLength: 2 },
          empty: 'fallback',
        },
      });
      def.expose.state('level', props.level);
      def.expose.state('range', props.range);
      return (r) => r.el('div', {}, ['Range']);
    },
  });
`;

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps = {}) {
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
        root.render(React.createElement(Component, { ref, ...currentProps }));
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      text: () => host.textContent,
      replaceProps: async (next) => {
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
    const state = Vue.shallowRef({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state.value }),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      text: () => host.textContent,
      replaceProps: async (next) => {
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
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p });
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      text: () => vm.$el.textContent,
      watchSync: (read, accept) =>
        vm.$watch(() => read(vm.$refs.comp.handle), accept, { sync: true }),
      replaceProps: async (next) => {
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

  const tag = `pui-fallback-verify-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  for (const [k, v] of Object.entries(initialProps)) el[k] = v;
  host.append(el);
  await flush();
  return {
    handle: () => el,
    text: () => (el.shadowRoot ?? el).textContent,
    setProp: async (key, value) => {
      el[key] = value;
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

async function evaluatePrototype(source) {
  const module = { exports: {} };
  const { transformSync } = await import('esbuild');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  new Function('require', 'module', 'exports', code)(() => coreAuthoring, module, module.exports);
  return module.exports.default;
}

async function mountAdapter(target, prototype, initial) {
  const React = require('react');
  const { createReactAdapter, AdaptToWebComponent, setElementProps } = await loadAdapters();
  const host = window.document.body.appendChild(window.document.createElement('main'));
  if (target === 'react') {
    const Component = createReactAdapter(React)(prototype);
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    const replaceProps = (props) =>
      React.act(async () => {
        root.render(React.createElement(Component, { ref, ...props }));
        await flush();
      });
    await replaceProps(initial);
    return {
      text: () => host.textContent,
      handle: () => ref.current.getExposes(),
      replaceProps,
      dispose: () => host.remove(),
    };
  }
  const element = new (AdaptToWebComponent(prototype))();
  setElementProps(element, initial);
  host.append(element);
  await flush();
  return {
    text: () => element.textContent,
    handle: () => element.getExposes(),
    replaceProps: async (props) => {
      setElementProps(element, props);
      element.update();
      await flush();
    },
    dispose: () => host.remove(),
  };
}

test('Producer accepts empty:fallback with valid default and rejects missing default or invalid combinations with PUI_PROP_SCHEMA', () => {
  const ir = produce(FALLBACK_SOURCE, 'FallbackSubject');
  const sizeProp = ir.props.find((p) => p.name === 'size');
  assert.equal(sizeProp.empty, 'fallback');
  assert.deepEqual(sizeProp.default, { kind: 'text', value: 'base' });

  const constrainedIr = produce(CONSTRAINED_FALLBACK_SOURCE, 'ConstrainedFallback');
  assert.equal(constrainedIr.props.find((p) => p.name === 'level').empty, 'fallback');
  assert.equal(constrainedIr.props.find((p) => p.name === 'range').empty, 'fallback');

  const negativeCases = [
    [
      'missing default on enum fallback',
      `def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], empty: 'fallback' } as any });`,
      /requires a default/,
    ],
    [
      'missing default on boolean fallback',
      `def.props.define({ active: { type: 'boolean', empty: 'fallback' } as any });`,
      /requires a default/,
    ],
    [
      'missing default on string fallback',
      `def.props.define({ label: { type: 'string', empty: 'fallback' } as any });`,
      /requires a default/,
    ],
    [
      'missing default on number fallback',
      `def.props.define({ count: { type: 'number', empty: 'fallback' } as any });`,
      /requires a default/,
    ],
    [
      'unknown empty mode',
      `def.props.define({ active: { type: 'boolean', default: false, empty: 'accept' } as any });`,
      /empty must be one of: fallback/,
    ],
    [
      'empty fallback on fixed-instance prop',
      `def.props.define({ active: { type: 'boolean', optional: true, controlMode: 'fixed-instance', empty: 'fallback' } as any });`,
      /Fixed-instance prop active cannot declare empty.*declare a default instead of optional/,
    ],
    [
      'empty fallback on a controlled prop without local state',
      `const props = def.props.define({ active: { type: 'boolean', optional: true, empty: 'fallback' } });
       def.expose.controlled(props.active, def.expose.event<boolean>('activeChange'));`,
      /Fixed-instance prop active cannot declare empty/,
    ],
    [
      'default on optional prop',
      `def.props.define({ size: { type: 'enum', options: ['sm'], optional: true, default: 'sm' } as any });`,
      /Optional prop size cannot declare a default/,
    ],
    [
      'missing default on string-list fallback',
      `def.props.define({ items: { type: 'string-list', empty: 'fallback' } as any });`,
      /requires a default/,
    ],
    [
      'non-finite default on number fallback',
      `def.props.define({ count: { type: 'number', default: Number.NaN, empty: 'fallback' } });`,
      /requires a finite numeric default/,
    ],
    [
      'enum default not in options',
      `def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], default: 'xl', empty: 'fallback' } });`,
      /declared enum options/,
    ],
  ];

  for (const [label, body, pattern] of negativeCases) {
    const result = produce(
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'fallback-negative',
        setup(def) {
          ${body}
          return (r) => r.el('div');
        },
      });
    `,
      `Neg_${label.replace(/\W+/g, '_')}`,
      { expectProduced: false }
    );
    assert.equal(result.status, 'unavailable', `expected rejection for: ${label}`);
    assert.ok(result.diagnostics.length > 0, `expected diagnostics for: ${label}`);
    assert.equal(
      result.diagnostics[0].code,
      'PUI_PROP_SCHEMA',
      `expected PUI_PROP_SCHEMA for: ${label}`
    );
    assert.match(result.diagnostics[0].message, pattern, `unexpected message for: ${label}`);
  }

  // Direct-IR negative validation
  const badIr = structuredClone(ir);
  delete badIr.props[0].default;
  assert.throws(
    () => validateComponent(badIr),
    (err) => err.code === 'ir-shape' && /requires a default/.test(err.message)
  );

  const fixedIr = structuredClone(ir);
  fixedIr.props[0].controlMode = 'fixed-instance';
  assert.throws(
    () => validateComponent(fixedIr),
    (err) => err.code === 'ir-shape' && /Fixed-instance prop size cannot declare/.test(err.message)
  );

  for (const [label, defaultValue] of [
    ['malformed number bits', { kind: 'number', bits: 'zz' }],
    ['malformed number-list bits', { kind: 'numbers', values: ['zz'] }],
    ['malformed default value', null],
  ]) {
    const malformedIr = structuredClone(ir);
    malformedIr.props[0].default = defaultValue;
    assert.throws(
      () => validateComponent(malformedIr),
      (err) => err.code === 'ir-shape' && /Invalid default literal/.test(err.message),
      `expected structured diagnostic for ${label}`
    );
  }
});

test('typed object props reject unknown fields and invalid list members on Web', () => {
  const component = produce(
    `import {definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({name:'typed-object',setup(def){
      const props = def.props.define({choice:{type:'object',optional:true,fields:{
        items:{type:'string-list'}, count:{type:'number',optional:true}
      }}});
      def.expose.state('choice',props.choice);
      return r => r.el('span',{},[]);
    }});`,
    'TypedObject'
  );
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { TypedObject } = loadGenerated(emitReact(component));
  const render = (choice) => renderToStaticMarkup(React.createElement(TypedObject, { choice }));
  assert.doesNotThrow(() => render({ items: ['a'] }));
  for (const choice of [{}, { items: [1] }, { items: [], count: '1' }, { items: [], extra: true }])
    assert.throws(() => render(choice), HostValueError);
});

test('Strict 0.4 props keep InputRejection / HostValueError on invalid, null, and own-property undefined', async () => {
  const strictIr = produce(STRICT_SOURCE, 'StrictSubject');
  const mixedIr = produce(MIXED_SOURCE, 'MixedSubject');

  // Compiled React strict rejection (SSR & live)
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { StrictSubject } = loadGenerated(emitReact(strictIr));
  const { MixedSubject } = loadGenerated(emitReact(mixedIr));

  for (const badProps of [
    { size: 'not-a-size' },
    { size: null },
    { size: undefined },
    { count: 'bad' },
    { count: null },
    { count: undefined },
  ]) {
    assert.throws(
      () => renderToStaticMarkup(React.createElement(StrictSubject, badProps)),
      (err) => err instanceof HostValueError && err.code === 'invalid-host-value'
    );
  }

  // Mixed component: fallback prop recovers, strict prop still throws HostValueError
  assert.equal(
    renderToStaticMarkup(React.createElement(MixedSubject, { size: 'invalid', strictFlag: true })),
    '<span>base</span>'
  );
  for (const badStrict of ['nope', null, undefined]) {
    assert.throws(
      () =>
        renderToStaticMarkup(
          React.createElement(MixedSubject, { size: 'lg', strictFlag: badStrict })
        ),
      (err) => err instanceof HostValueError && err.code === 'invalid-host-value'
    );
  }

  // Adapter runtime rejects invalid definition of empty: 'fallback' without default
  const { createReactAdapter } = await loadAdapters();
  const { createRoot } = require('react-dom/client');
  const badProto = coreAuthoring.definePrototype({
    name: 'bad-runtime-fallback',
    setup(def) {
      def.props.define({
        size: { type: 'enum', options: ['sm', 'lg'], empty: 'fallback' },
      });
      return (r) => r.el('span');
    },
  });
  const BadComp = createReactAdapter(React)(badProto);
  const errHost = window.document.body.appendChild(window.document.createElement('main'));
  const errRoot = createRoot(errHost);
  try {
    await assert.rejects(async () => {
      await React.act(async () => {
        errRoot.render(React.createElement(BadComp));
        await flush();
      });
    }, /requires a default/);
  } finally {
    await React.act(async () => errRoot.unmount());
    errHost.remove();
  }

  // Adapter runtime still rejects invalid / null / own-property undefined on strict 0.4 props
  const strictProto = coreAuthoring.definePrototype({
    name: 'adapter-strict-subject',
    setup(def) {
      const props = def.props.define({
        size: { type: 'enum', options: ['sm', 'base', 'lg'], default: 'base' },
      });
      return (r) => r.el('span', {}, [r.get(props.size)]);
    },
  });
  const StrictAdapterComp = createReactAdapter(React)(strictProto);
  for (const badProps of [{ size: 'bogus' }, { size: null }, { size: undefined }]) {
    const sHost = window.document.body.appendChild(window.document.createElement('main'));
    const sRoot = createRoot(sHost);
    try {
      await assert.rejects(
        async () => {
          await React.act(async () => {
            sRoot.render(React.createElement(StrictAdapterComp, badProps));
            await flush();
          });
        },
        (err) => err instanceof coreAuthoring.InputRejection && err.code === 'invalid-host-value'
      );
    } finally {
      await React.act(async () => sRoot.unmount());
      sHost.remove();
    }
  }
});

test('An optional prop reads host undefined as omitted and still rejects null and invalid values', async () => {
  const sourceFor = (sizeField, sizeRead) => `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'optional-subject',
      setup(def) {
        const props = def.props.define({
          open: { type: 'boolean', optional: true },
          pinned: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
          tags: { type: 'string-list', optional: true },
          ${sizeField}
        });
        const tags = def.derive<string>('tags', (read) =>
          (read.get(props.tags).kind === 'omitted' ? 'omitted' : 'present')${sizeRead}
        );
        const summary = def.derive<string>('summary', (read) => {
          const open = read.get(props.open);
          if (open.kind === 'omitted') return 'omitted';
          return open.value ? 'true' : 'false';
        });
        return (r) => r.el('span', {}, [r.get(summary), ' ', r.get(tags)]);
      },
    });
  `;
  const ir = produce(sourceFor('', ''), 'OptionalSubject');
  const prototype = await evaluatePrototype(
    sourceFor(
      "size: { type: 'enum', options: ['sm', 'lg'], optional: true },",
      " + ' ' + read.get(props.size).kind"
    )
  );
  const React = require('react');
  const { createReactAdapter } = await loadAdapters();
  const { createRoot } = require('react-dom/client');

  const emitters = {
    react: emitReact,
    vue3: emitVue3,
    vue2: emitVue2,
    'web-components': emitWebComponents,
  };
  const hosts = [
    ...['react', 'web-components'].map((target) => [
      `${target} Adapter`,
      (props) => mountAdapter(target, prototype, props),
    ]),
    ...Object.entries(emitters).map(([target, emit]) => {
      const code = emit(ir);
      return [target, (props) => mountCompiled(target, code, 'OptionalSubject', props)];
    }),
  ];
  const omitted = { open: undefined, pinned: undefined, tags: undefined };
  for (const [label, mount] of hosts) {
    const withSize = label.endsWith('Adapter');
    const mounted = await mount({ ...omitted, ...(withSize ? { size: undefined } : {}) });
    try {
      const sizeText = (kind) => (withSize ? ` ${kind}` : '');
      assert.equal(
        mounted.text(),
        `omitted omitted${sizeText('omitted')}`,
        `${label}: undefined at mount`
      );
      for (const [props, expected] of [
        [{ ...omitted, open: true, tags: ['a'] }, 'true present'],
        [omitted, 'omitted omitted'],
        [{ ...omitted, open: false, tags: [] }, 'false present'],
        [{ pinned: undefined }, 'omitted omitted'],
      ]) {
        const kind = props.open === undefined ? 'omitted' : 'present';
        const size = withSize ? { size: kind === 'present' ? 'lg' : undefined } : {};
        if (mounted.replaceProps) await mounted.replaceProps({ ...props, ...size });
        else
          for (const [name, value] of Object.entries({ ...omitted, ...props }))
            await mounted.setProp(name, value);
        assert.equal(
          mounted.text(),
          expected + sizeText(kind),
          `${label}: ${JSON.stringify(props)}`
        );
      }
    } finally {
      await mounted.dispose();
    }
  }

  const { renderToStaticMarkup } = require('react-dom/server');
  const { OptionalSubject } = loadGenerated(emitReact(ir));
  const Adapted = createReactAdapter(React)(prototype);
  for (const [field, value] of [
    ['open', null],
    ['open', 'yes'],
    ['tags', null],
    ['tags', [1]],
    ['size', null],
    ['size', 'xl'],
  ]) {
    if (field !== 'size')
      assert.throws(
        () => renderToStaticMarkup(React.createElement(OptionalSubject, { [field]: value })),
        (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
      );
    const root = createRoot(window.document.createElement('main'));
    await assert.rejects(
      async () => {
        await React.act(async () => root.render(React.createElement(Adapted, { [field]: value })));
      },
      (error) => error instanceof coreAuthoring.InputRejection && error.field === field
    );
  }
});

test('An optional prop with empty:fallback keeps its last accepted value until the host leaves it out', async () => {
  const text = (prop, valid) => `
    const ${prop}Text = def.derive<string>('${prop}Text', (read) => {
      const input = read.get(props.${prop});
      return input.kind === 'omitted' ? '-' : ${valid} ? 'ok' : 'wrong';
    });`;
  const source = `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'recovering-subject',
      setup(def) {
        const props = def.props.define({
          open: { type: 'boolean', optional: true, controlMode: 'dynamic', empty: 'fallback' },
          size: { type: 'enum', options: ['sm', 'lg'], optional: true, empty: 'fallback' },
          label: { type: 'string', optional: true, empty: 'fallback' },
          count: { type: 'number', optional: true, constraints: { min: 0 }, empty: 'fallback' },
          range: { type: 'number-list', optional: true, constraints: { sorted: 'asc' }, empty: 'fallback' },
          tags: { type: 'string-list', optional: true, empty: 'fallback' },
        });
        const own = def.state.define<boolean>('own', { initialize: () => false });
        const request = def.expose.event<boolean>('openChange');
        def.expose.controlled(props.open, request, own);
        def.expose.action('toggle', def.action('toggle', (run) => {
          const next = !run.get(own);
          if (run.get(props.open).kind === 'omitted') run.set(own, next);
          run.emit(request, next);
        }));
        const changes = def.state.define<number>('changes', { initialize: () => 0 });
        def.observe(props.size, def.action('sizeChange', (run) => {
          run.set(changes, run.get(changes) + 1);
        }));
        def.expose.state('changes', changes);
        def.expose.state('rangeInput', props.range);
        def.expose.state('tagsInput', props.tags);
        const stateText = def.derive<string>('stateText', (read) => {
          const input = read.get(props.open);
          return (input.kind === 'present' ? input.value : read.get(own)) ? 'open' : 'closed';
        });
        ${text('open', 'input.value')}
        ${text('size', "input.value === 'lg'")}
        ${text('label', "input.value === 'hello'")}
        ${text('count', 'input.value === 42')}
        ${text('range', 'true')}
        ${text('tags', 'true')}
        return (r) => r.el('span', {}, [
          r.get(stateText), ' ', r.get(openText), r.get(sizeText), r.get(labelText),
          r.get(countText), r.get(rangeText), r.get(tagsText),
        ]);
      },
    });
  `;
  const ir = produce(source, 'RecoveringSubject');
  const names = ['open', 'size', 'label', 'count', 'range', 'tags'];
  const all = (value) => Object.fromEntries(names.map((name) => [name, value]));
  const valid = { open: true, size: 'lg', label: 'hello', count: 42, range: [1, 2], tags: ['a'] };
  const invalid = { open: 'yes', size: 'xl', label: 7, count: -1, range: [2, 1], tags: [1] };
  // What the host supplies, the text and the number of size changes. A string toggles instead.
  const steps = [
    [all(null), 'closed ------', 0],
    [invalid, 'closed ------', 0],
    ['toggle', 'open ------', 0],
    ['toggle', 'closed ------', 0],
    [valid, 'open okokokokokok', 1],
    [all(null), 'open okokokokokok', 1],
    [all(undefined), 'open okokokokokok', 1],
    [invalid, 'open okokokokokok', 1],
    ['toggle', 'open okokokokokok', 1],
    [{}, 'open ------', 2],
    [invalid, 'open ------', 2],
    ['toggle', 'closed ------', 2],
    [valid, 'open okokokokokok', 3],
  ];
  const prototype = await evaluatePrototype(source);
  const factory = lowerReference(ir);
  const keyed = (props) =>
    Object.fromEntries(Object.entries(props).map(([name, value]) => [`prop:${name}`, value]));
  const hosts = [
    ...['react', 'web-components'].map((target) => [
      `${target} Adapter`,
      (props) => mountAdapter(target, prototype, props),
    ]),
    ...Object.entries({
      react: emitReact,
      vue3: emitVue3,
      vue2: emitVue2,
      'web-components': emitWebComponents,
    }).map(([target, emit]) => {
      const code = emit(ir);
      typecheckNativeModule(code, target);
      return [target, (props) => mountCompiled(target, code, 'RecoveringSubject', props)];
    }),
    [
      'reference',
      async (props) => {
        const subject = factory({ props: keyed(props) });
        return {
          text: () => subject.text,
          handle: () => subject.handle,
          replaceProps: async (next) => subject.replaceProps(keyed(next)),
          dispose: () => subject.dispose(),
        };
      },
    ],
  ];
  const { act } = require('react');
  // An Adapter exposes a state object, a compiled handle its value.
  const exposed = (mounted, name) => {
    const state = mounted.handle()[name];
    return typeof state?.get === 'function' ? state.get() : state;
  };
  for (const [label, mount] of hosts) {
    const mounted = await mount(all(undefined));
    try {
      assert.equal(mounted.text(), 'closed ------', `${label}: undefined at mount`);
      for (const [index, [props, text, changes]] of steps.entries()) {
        const at = `${label}, step ${index}`;
        if (props === 'toggle')
          await act(async () => {
            mounted.handle().toggle();
            await flush();
          });
        else if (mounted.replaceProps) await mounted.replaceProps(props);
        else {
          mounted.handle().setProps(props);
          await flush();
        }
        assert.equal(mounted.text(), text, at);
        assert.equal(exposed(mounted, 'changes'), changes, `${at}: changes`);
        for (const [name, value] of [
          ['rangeInput', valid.range],
          ['tagsInput', valid.tags],
        ])
          assert.deepEqual(
            exposed(mounted, name),
            text.includes('ok') ? { kind: 'present', value } : { kind: 'omitted' },
            `${at}: ${name}`
          );
      }
    } finally {
      await mounted.dispose();
    }
  }

  const flutter = emitFlutter(ir);
  assert.match(flutter, /late bool\? _prop_open;/);
  assert.match(flutter, /late List<double>\? _prop_range;/);
  const gpui = emitGpui(ir);
  assert.match(gpui, /pub open: Option<Option<bool>>/);
  assert.match(gpui, /Some\(Some\(v\)\) => Some\(v\)/);

  const declare = (extra) =>
    coreAuthoring.definePrototype({
      name: 'fixed-recovering',
      setup(def) {
        const props = def.props.define({
          open: { type: 'boolean', optional: true, empty: 'fallback', ...extra },
        });
        if (!extra.controlMode) def.expose.controlled(props.open, def.expose.event('openChange'));
        return (r) => r.el('span');
      },
    });
  for (const extra of [{ controlMode: 'fixed-instance' }, {}])
    await assert.rejects(mountAdapter('react', declare(extra), {}), /fixed-instance/);
});

test('bindAuthoring delegates mount-time InputRejection to onInputRejection without crashing React root', async () => {
  const { createReactAdapter } = await loadAdapters();
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  const strictProto = coreAuthoring.definePrototype({
    name: 'adapter-mount-rejection-subject',
    setup(def) {
      const props = def.props.define({
        disabled: { type: 'boolean', default: false },
        label: { type: 'string', default: 'default-label' },
      });
      const summary = def.derive(
        'summary',
        (read) => `${String(read.get(props.disabled))}|${String(read.get(props.label))}`
      );
      return (r) => r.el('span', {}, [r.get(summary)]);
    },
  });

  // bindAuthoring without onInputRejection keeps strict mount rejection.
  const StrictBound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(strictProto, { target: 'react' })
  );
  const strictHost = window.document.body.appendChild(window.document.createElement('main'));
  const strictRoot = createRoot(strictHost);
  try {
    await assert.rejects(
      async () => {
        await React.act(async () => {
          strictRoot.render(
            React.createElement(StrictBound, { disabled: undefined, label: 'Files' })
          );
          await flush();
        });
      },
      (err) => err instanceof coreAuthoring.InputRejection && err.code === 'invalid-host-value'
    );
  } finally {
    await React.act(async () => strictRoot.unmount());
    strictHost.remove();
  }

  // Host-provided onInputRejection receives the mount rejection once, initial fallback mounts,
  // and later valid host props update the live instance.
  const rejections = [];
  const Bound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(strictProto, {
      target: 'react',
      onInputRejection: (error) => rejections.push(error),
    })
  );
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const root = createRoot(host);
  const renderProps = async (props) => {
    await React.act(async () => {
      root.render(React.createElement(Bound, props));
      await flush();
    });
  };
  try {
    await renderProps({ disabled: undefined, label: 'Files' });
    assert.equal(rejections.length, 1);
    assert.ok(rejections[0] instanceof coreAuthoring.InputRejection);
    assert.equal(rejections[0].code, 'invalid-host-value');
    assert.equal(rejections[0].field, 'disabled');
    assert.equal(host.textContent, 'false|Files');

    await renderProps({ disabled: true, label: 'Shenko' });
    assert.equal(host.textContent, 'true|Shenko');
    assert.equal(rejections.length, 1);

    await renderProps({ disabled: 'bad', label: 'Ignored' });
    assert.equal(rejections.length, 2);
    assert.equal(host.textContent, 'true|Shenko');
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
});

test('bindAuthoring mount fallback selects defaults and omitted Presence through React snapshot paths', async () => {
  const { createReactAdapter } = await loadAdapters();
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  let view;
  const observedCounts = [];
  const createdReads = [];
  const proto = coreAuthoring.definePrototype({
    name: 'adapter-mount-fallback-defaults-presence',
    setup(def) {
      const props = def.props.define({
        count: { type: 'number', default: 5, constraints: { min: 0, max: 10 } },
        text: { type: 'string', default: 'ok' },
        n: { type: 'number', optional: true, constraints: { min: 0 } },
        nums: { type: 'number-list', optional: true, constraints: { min: 0 } },
        label: { type: 'string', default: 'default-label' },
      });
      const initialSummary = def.state.define('initialSummary', {
        initialize: (read) =>
          `${String(read.get(props.count))}|${String(read.get(props.text))}|${read.get(props.n).kind}|${read.get(props.nums).kind}`,
      });
      def.expose.state('initialSummary', initialSummary);
      def.observe(
        props.count,
        def.action('count-observer', (run) => {
          observedCounts.push(run.get(props.count));
        })
      );
      def.lifecycle.onCreated(
        def.action('read-created', (run) => {
          createdReads.push([run.get(props.count), run.get(initialSummary)]);
        })
      );
      return (r) => {
        view = {
          count: r.get(props.count),
          text: r.get(props.text),
          n: r.get(props.n),
          nums: r.get(props.nums),
          label: r.get(props.label),
        };
        return r.el('span', {}, [
          `${String(r.get(props.count))}|${String(r.get(props.text))}|${r.get(props.n).kind}|${r.get(props.nums).kind}|${String(r.get(props.label))}`,
        ]);
      };
    },
  });

  const rejections = [];
  const uncaughtErrors = [];
  const Bound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(proto, {
      target: 'react',
      onInputRejection: (error) => rejections.push(error),
    })
  );
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const root = createRoot(host, {
    onUncaughtError: (error) => uncaughtErrors.push(error),
  });
  const renderProps = async (props) => {
    await React.act(async () => {
      root.render(React.createElement(Bound, props));
      await flush();
    });
  };
  try {
    await renderProps({
      count: 999,
      text: '\ud800',
      n: -5,
      nums: [-1],
      label: 'Files',
    });
    assert.equal(rejections.length, 1);
    assert.ok(rejections[0] instanceof coreAuthoring.InputRejection);
    assert.equal(rejections[0].code, 'invalid-host-value');
    assert.equal(rejections[0].field, 'count');
    assert.equal(rejections[0].message, '[Authoring] count: must be <= 10');
    assert.deepEqual(uncaughtErrors, []);
    assert.equal(host.textContent, '5|ok|omitted|omitted|Files');
    assert.deepEqual(view, {
      count: 5,
      text: 'ok',
      n: { kind: 'omitted' },
      nums: { kind: 'omitted' },
      label: 'Files',
    });
    assert.deepEqual(createdReads, [[5, '5|ok|omitted|omitted']]);

    await renderProps({
      count: 7,
      text: 'next',
      n: 3,
      nums: [4],
      label: 'Shenko',
    });
    assert.equal(rejections.length, 1);
    assert.equal(host.textContent, '7|next|present|present|Shenko');
    assert.deepEqual(view, {
      count: 7,
      text: 'next',
      n: { kind: 'present', value: 3 },
      nums: { kind: 'present', value: [4] },
      label: 'Shenko',
    });
    assert.ok(observedCounts.includes(7));
    assert.deepEqual(uncaughtErrors, []);

    await renderProps({
      count: 999,
      text: 'ignored',
      n: -1,
      nums: [-1],
      label: 'Ignored',
    });
    assert.equal(rejections.length, 2);
    assert.equal(host.textContent, '7|next|present|present|Shenko');
    assert.deepEqual(view, {
      count: 7,
      text: 'next',
      n: { kind: 'present', value: 3 },
      nums: { kind: 'present', value: [4] },
      label: 'Shenko',
    });
    assert.deepEqual(uncaughtErrors, []);
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
});

test('bindAuthoring unrecoverable no-default mount fails strictly without false recovery callback or null cells', async () => {
  const { createReactAdapter } = await loadAdapters();
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  const stateInitReads = [];
  const createdReads = [];
  const proto = coreAuthoring.definePrototype({
    name: 'adapter-unrecoverable-no-default-boolean',
    setup(def) {
      const props = def.props.define({
        flag: { type: 'boolean' },
      });
      def.state.define('mirror', {
        initialize: (read) => {
          const value = read.get(props.flag);
          stateInitReads.push(value);
          return value;
        },
      });
      def.observe(
        props.flag,
        def.action('flag-observer', () => undefined)
      );
      def.lifecycle.onCreated(
        def.action('read-created', (run) => {
          createdReads.push(run.get(props.flag));
        })
      );
      return (r) => r.el('span', {}, [String(r.get(props.flag))]);
    },
  });

  const rejections = [];
  const Bound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(proto, {
      target: 'react',
      onInputRejection: (error) => rejections.push(error),
    })
  );
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const root = createRoot(host);
  try {
    await assert.rejects(
      async () => {
        await React.act(async () => {
          root.render(React.createElement(Bound, { flag: 'not-boolean' }));
          await flush();
        });
      },
      (err) =>
        err instanceof coreAuthoring.InputRejection &&
        err.code === 'invalid-host-value' &&
        err.field === 'flag' &&
        err.message === '[Authoring] flag: expected boolean'
    );
    assert.equal(rejections.length, 0);
    assert.equal(stateInitReads.length, 0);
    assert.equal(createdReads.length, 0);
    assert.equal(host.textContent, '');
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }

  const numProto = coreAuthoring.definePrototype({
    name: 'adapter-unrecoverable-no-default-constrained-number',
    setup(def) {
      const props = def.props.define({
        strictNum: { type: 'number', constraints: { min: 0, max: 10 } },
      });
      def.state.define('numMirror', {
        initialize: (read) => read.get(props.strictNum),
      });
      return (r) => r.el('span', {}, [String(r.get(props.strictNum))]);
    },
  });
  const numRejections = [];
  const NumBound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(numProto, {
      target: 'react',
      onInputRejection: (error) => numRejections.push(error),
    })
  );
  const numHost = window.document.body.appendChild(window.document.createElement('main'));
  const numRoot = createRoot(numHost);
  try {
    await assert.rejects(
      async () => {
        await React.act(async () => {
          numRoot.render(React.createElement(NumBound, { strictNum: -3 }));
          await flush();
        });
      },
      (err) =>
        err instanceof coreAuthoring.InputRejection &&
        err.code === 'invalid-host-value' &&
        err.field === 'strictNum' &&
        err.message === '[Authoring] strictNum: must be >= 0'
    );
    assert.equal(numRejections.length, 0);
    assert.equal(numHost.textContent, '');
  } finally {
    await React.act(async () => numRoot.unmount());
    numHost.remove();
  }
});

test('bindAuthoring fixed-instance optional invalid mount never locks omitted mode against creation presence', async () => {
  const { createReactAdapter } = await loadAdapters();
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  const proto = coreAuthoring.definePrototype({
    name: 'adapter-fixed-instance-optional-mount',
    setup(def) {
      const props = def.props.define({
        val: { type: 'string', optional: true, controlMode: 'fixed-instance' },
      });
      def.state.define('initialKind', {
        initialize: (read) => read.get(props.val).kind,
      });
      return (r) =>
        r.el('span', {}, [
          r.get(props.val).kind === 'present' ? String(r.get(props.val).value) : 'omitted',
        ]);
    },
  });

  // Present-but-invalid mount value must not initialize into omitted mode.
  const invalidRejections = [];
  const InvalidBound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(proto, {
      target: 'react',
      onInputRejection: (error) => invalidRejections.push(error),
    })
  );
  const invalidHost = window.document.body.appendChild(window.document.createElement('main'));
  const invalidRoot = createRoot(invalidHost);
  try {
    await assert.rejects(
      async () => {
        await React.act(async () => {
          invalidRoot.render(React.createElement(InvalidBound, { val: 123 }));
          await flush();
        });
      },
      (err) =>
        err instanceof coreAuthoring.InputRejection &&
        err.field === 'val' &&
        err.message === '[Authoring] val: expected string'
    );
    assert.equal(invalidRejections.length, 0);
    assert.equal(invalidHost.textContent, '');
  } finally {
    await React.act(async () => invalidRoot.unmount());
    invalidHost.remove();
  }

  // A new instance created with valid present value selects present mode and accepts later present values.
  const validRejections = [];
  const ValidBound = createReactAdapter(React)(
    coreAuthoring.bindAuthoring(proto, {
      target: 'react',
      onInputRejection: (error) => validRejections.push(error),
    })
  );
  const validHost = window.document.body.appendChild(window.document.createElement('main'));
  const validRoot = createRoot(validHost);
  try {
    await React.act(async () => {
      validRoot.render(React.createElement(ValidBound, { val: 'now-present' }));
      await flush();
    });
    assert.equal(validHost.textContent, 'now-present');
    assert.equal(validRejections.length, 0);

    await React.act(async () => {
      validRoot.render(React.createElement(ValidBound, { val: 'next-present' }));
      await flush();
    });
    assert.equal(validHost.textContent, 'next-present');
    assert.equal(validRejections.length, 0);

    await React.act(async () => {
      validRoot.render(React.createElement(ValidBound, {}));
      await flush();
    });
    assert.equal(validRejections.length, 1);
    assert.equal(
      validRejections[0].message,
      '[Authoring] val: changing control mode requires a new instance'
    );
    assert.equal(validHost.textContent, 'next-present');
  } finally {
    await React.act(async () => validRoot.unmount());
    validHost.remove();
  }
});

test('numeric fallback retains only reached constraints and freezes the values it validates', async () => {
  const constrained = produce(CONSTRAINED_FALLBACK_SOURCE, 'ConstrainedFallback');
  const plain = structuredClone(constrained);
  for (const prop of plain.props) delete prop.constraints;
  for (const [target, emit] of Object.entries({
    react: emitReact,
    vue3: emitVue3,
    vue2: emitVue2,
    'web-components': emitWebComponents,
  })) {
    const code = emit(plain);
    typecheckNativeModule(code, target);
    const result = await build({
      stdin: { contents: code, loader: 'ts', resolveDir: import.meta.dirname },
      bundle: true,
      minify: true,
      format: 'esm',
      write: false,
      metafile: true,
      external: ['react', 'react-dom', 'vue'],
    });
    const [{ inputs }] = Object.values(result.metafile.outputs);
    const bytes = Object.entries(inputs).find(([file]) => file.endsWith('support/values.ts'))?.[1]
      .bytesInOutput;
    // Vue 2 also uses the propsData watcher. None of the hosts needs step, range or order checks here.
    const limit = target === 'vue2' ? 1250 : 900;
    assert.ok(
      bytes > 0 && bytes <= limit,
      `${target}: ${bytes} B of value support, limit ${limit}`
    );
    for (const variant of [plain, constrained]) {
      const initial = { level: 21, range: [2, -1] };
      const mounted = await mountCompiled(
        target,
        variant === plain ? code : emit(variant),
        'ConstrainedFallback',
        initial
      );
      try {
        const expected = variant === plain ? initial : { level: 50, range: [20, 80] };
        const check = () => {
          assert.equal(mounted.handle().level, expected.level, target);
          assert.deepEqual(mounted.handle().range, expected.range, target);
          assert.ok(Object.isFrozen(mounted.handle().range));
        };
        check();
        for (const invalid of [NaN, Infinity, -Infinity, '2', null]) {
          if (mounted.replaceProps)
            await mounted.replaceProps({ level: invalid, range: [0, invalid] });
          else {
            await mounted.setProp('level', invalid);
            await mounted.setProp('range', [0, invalid]);
          }
          check();
        }
      } finally {
        await mounted.dispose();
      }
    }
  }
});

test('constrained list admission reads each own item once and never trusts the iterator', () => {
  const {
    checkConstrainedNumberList,
    readConstrainedNumberList,
    readFallbackNumberList,
  } = require('@proto.ui/compiler/support/values');
  const spec = { min: 0, sorted: 'asc' };
  for (const read of [
    (v) => checkConstrainedNumberList(v, spec, 'state'),
    (v) => readConstrainedNumberList(v, spec, 'input'),
    (v) => readFallbackNumberList(true, v, undefined, [], spec),
  ]) {
    let reads = 0;
    const input = [1, 2];
    Object.defineProperty(input, 0, { get: () => (++reads === 1 ? 1 : -1) });
    const result = read(input);
    assert.equal(reads, 1);
    assert.deepEqual(result, [1, 2]);
    assert.ok(Object.isFrozen(result));
    input[Symbol.iterator] = () => [-1][Symbol.iterator]();
    reads = 0;
    assert.deepEqual(read(input), [1, 2]);
  }
});

test('All 4 Web targets emit and strict-typecheck fallback and mixed components cleanly', () => {
  const irs = [
    produce(FALLBACK_SOURCE, 'FallbackSubject'),
    produce(MIXED_SOURCE, 'MixedSubject'),
    produce(CONSTRAINED_FALLBACK_SOURCE, 'ConstrainedFallback'),
  ];
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ]) {
    const modules = irs.map((ir) => emit(ir));
    typecheckNativeModule(modules, target);
  }
});

test('@proto.ui/core/authoring Adapter bridge (React Adapter + Web Component Adapter) honors full C-PROPS-0009 trajectories', async () => {
  const { createReactAdapter, AdaptToWebComponent, setElementProps } = await loadAdapters();
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  const proto = coreAuthoring.definePrototype({
    name: 'adapter-fallback-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['xs', 'sm', 'base', 'lg', 'xl'],
          default: 'base',
          empty: 'fallback',
        },
        active: { type: 'boolean', default: false, empty: 'fallback' },
        label: { type: 'string', default: 'default-label', empty: 'fallback' },
        count: { type: 'number', default: 10, empty: 'fallback' },
      });
      const sizeChanges = def.state.define('sizeChanges', { initialize: () => 0 });
      def.observe(
        props.size,
        def.action('onSize', (run) => {
          run.set(sizeChanges, run.get(sizeChanges) + 1);
        })
      );
      const summary = def.derive(
        'summary',
        (read) =>
          `${read.get(props.size)}|${read.get(props.active)}|${read.get(props.label)}|${read.get(props.count)}|${read.get(sizeChanges)}`
      );
      return (r) => r.el('span', {}, [r.get(summary)]);
    },
  });

  // 1. React Adapter
  const ReactComp = createReactAdapter(React)(proto, { rootTag: 'div' });
  const reactHost = window.document.body.appendChild(window.document.createElement('main'));
  const root = createRoot(reactHost);
  const renderReact = async (props) => {
    await React.act(async () => {
      root.render(React.createElement(ReactComp, props));
      await flush();
    });
  };
  try {
    // Initial invalid/null/own-property-undefined -> default
    await renderReact({ size: 'not-a-size', active: 'yes', label: 123, count: Number.NaN });
    assert.equal(reactHost.textContent, 'base|false|default-label|10|0');

    // Valid values update state and fire size observer once
    await renderReact({ size: 'lg', active: true, label: 'hello', count: 42 });
    assert.equal(reactHost.textContent, 'lg|true|hello|42|1');

    // Subsequent invalid retains prevValid without firing observer
    await renderReact({ size: 'bogus', active: 99, label: false, count: Number.POSITIVE_INFINITY });
    assert.equal(reactHost.textContent, 'lg|true|hello|42|1');

    // Subsequent null retains prevValid
    await renderReact({ size: null, active: null, label: null, count: null });
    assert.equal(reactHost.textContent, 'lg|true|hello|42|1');

    // Subsequent own-property undefined retains prevValid
    await renderReact({ size: undefined, active: undefined, label: undefined, count: undefined });
    assert.equal(reactHost.textContent, 'lg|true|hello|42|1');

    // Missing keys release prevValid back to default and fire observer
    await renderReact({});
    assert.equal(reactHost.textContent, 'base|false|default-label|10|2');

    // Invalid after missing stays on default (prevValid was cleared)
    await renderReact({ size: 'bogus', active: 'bad', label: null, count: Number.NaN });
    assert.equal(reactHost.textContent, 'base|false|default-label|10|2');
  } finally {
    await React.act(async () => root.unmount());
    reactHost.remove();
  }

  // 2. Web Component Adapter (AdaptToWebComponent + setElementProps)
  const WcClass = AdaptToWebComponent(proto);
  const wcHost = window.document.body.appendChild(window.document.createElement('main'));
  const el = new WcClass();
  setElementProps(el, { size: 'not-a-size', active: null, label: undefined, count: Number.NaN });
  wcHost.append(el);
  await flush();
  const updateWc = async (next) => {
    setElementProps(el, next);
    el.update();
    await flush();
  };
  try {
    assert.equal(el.textContent, 'base|false|default-label|10|0');

    await updateWc({ size: 'lg', active: true, label: 'hello', count: 42 });
    assert.equal(el.textContent, 'lg|true|hello|42|1');

    await updateWc({ size: 'bogus', active: 'bad', label: 0, count: Number.POSITIVE_INFINITY });
    assert.equal(el.textContent, 'lg|true|hello|42|1');

    await updateWc({ size: null, active: null, label: null, count: null });
    assert.equal(el.textContent, 'lg|true|hello|42|1');

    await updateWc({ size: undefined, active: undefined, label: undefined, count: undefined });
    assert.equal(el.textContent, 'lg|true|hello|42|1');

    // Missing keys release prevValid back to default
    await updateWc({});
    assert.equal(el.textContent, 'base|false|default-label|10|2');

    // Subsequent invalid after missing stays on default
    await updateWc({ size: 'bogus', active: 'bad', label: null, count: Number.NaN });
    assert.equal(el.textContent, 'base|false|default-label|10|2');
  } finally {
    el.remove();
    wcHost.remove();
  }
});

test('Vue 2 releases an omitted prop before parent updated and KeepAlive activation', async () => {
  const source = `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fallback-button',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false, empty: 'fallback' },
        });
        const disabled = def.state.define<boolean>('disabled', {
          initialize: (read) => read.get(props.disabled),
        });
        def.observe(props.disabled, def.action('syncDisabled', (run) => {
          run.set(disabled, run.get(props.disabled));
        }));
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('disabled', disabled);
        def.expose.state('disabled', disabled);
        const clicks = def.state.define<number>('clicks', { initialize: () => 0 });
        def.event.on('press.commit', def.action('activate', (run) => {
          if (!run.get(disabled)) run.set(clicks, run.get(clicks) + 1);
        }));
        def.expose.state('clicks', clicks);
        return (r) => r.el('div', {}, ['Save']);
      },
    });
  `;
  const ir = produce(source, 'FallbackButton');
  const Vue = require('vue2');
  const { FallbackButton } = loadGenerated(emitVue2(ir), { vue: Vue });
  const updates = [];
  const activations = [];
  const read = (child) => [child.$el.getAttribute('aria-disabled'), child.handle.disabled];
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const vm = new Vue({
    data: () => ({ shown: true, inputs: { disabled: true } }),
    render(h) {
      const child = this.shown ? h(FallbackButton, { ref: 'button', props: this.inputs }) : null;
      return h('div', [h('keep-alive', [child])]);
    },
    updated() {
      if (this.shown) updates.push(read(this.$refs.button));
    },
  }).$mount(host.appendChild(window.document.createElement('div')));
  try {
    const button = vm.$refs.button;
    button.$on('hook:activated', () => activations.push(read(button)));
    assert.deepEqual(read(button), ['true', true]);
    vm.inputs = { disabled: undefined };
    await Vue.nextTick();
    assert.deepEqual(updates.splice(0), [['true', true]]);
    dispatchPressCommit(button.$el);
    await flush();
    assert.equal(button.handle.clicks, 0);
    vm.inputs = {};
    await Vue.nextTick();
    assert.deepEqual(updates.splice(0), [['false', false]]);
    dispatchPressCommit(button.$el);
    await flush();
    assert.equal(button.handle.clicks, 1);

    vm.inputs = { disabled: true };
    await Vue.nextTick();
    vm.inputs = { disabled: undefined };
    await Vue.nextTick();
    assert.deepEqual(updates.splice(0), [
      ['true', true],
      ['true', true],
    ]);
    vm.shown = false;
    await Vue.nextTick();
    vm.inputs = {};
    vm.shown = true;
    await Vue.nextTick();
    assert.equal(vm.$refs.button, button);
    assert.deepEqual(activations, [['false', false]]);
    assert.deepEqual(updates, [['false', false]]);
    dispatchPressCommit(button.$el);
    await flush();
    assert.equal(button.handle.clicks, 2);
  } finally {
    vm.$destroy();
    host.remove();
  }
});

test('render-only fallback distinguishes explicit undefined from omission without an owner', async () => {
  const ir = produce(
    `
    import { definePrototype } from "@proto.ui/core/authoring";
    export default definePrototype({ name: "fallback-leaf", setup(def) {
      const props = def.props.define({
        textSize: { type: "enum", options: ["sm", "lg"], default: "sm", empty: "fallback" },
      });
      return view => view.el("span", {}, [view.get(props.textSize)]);
    }});`,
    'FallbackLeaf'
  );
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const code = emit(ir);
    assert.doesNotMatch(code, /\$propTick|\$owner\b/);
    const mounted = await mountCompiled(target, code, 'FallbackLeaf', { textSize: 'lg' });
    try {
      assert.equal(mounted.text(), 'lg', target);
      await mounted.replaceProps({ textSize: undefined });
      assert.equal(mounted.text(), 'lg', target);
      await mounted.replaceProps({});
      assert.equal(mounted.text(), 'sm', target);
      if (target === 'vue3' || target === 'vue2') {
        await mounted.replaceProps({ 'text-size': 'lg' });
        assert.equal(mounted.text(), 'lg', target);
        await mounted.replaceProps({ 'text-size': null });
        assert.equal(mounted.text(), 'lg', target);
      }
    } finally {
      await mounted.dispose();
    }
  }
});

test('Compiled native React, Vue 3, Vue 2, and Web Components honor full C-PROPS-0009 trajectories', async () => {
  const ir = produce(FALLBACK_SOURCE, 'FallbackSubject');

  // 1. React, Vue 3, Vue 2: full own-property missing vs provided-empty vs invalid
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const code = emit(ir);
    const mounted = await mountCompiled(target, code, 'FallbackSubject', {
      size: 'not-a-size',
      active: 'bad',
      label: 123,
      count: Number.NaN,
    });
    try {
      assert.equal(mounted.handle().size, 'base', `${target}: initial invalid enum -> default`);
      assert.equal(mounted.handle().active, false, `${target}: initial invalid bool -> default`);
      assert.equal(
        mounted.handle().label,
        'default-label',
        `${target}: initial invalid string -> default`
      );
      assert.equal(mounted.handle().count, 10, `${target}: initial NaN -> default`);
      assert.equal(mounted.handle().sizeChanges, 0, `${target}: initial baseline sizeChanges=0`);
      assert.equal(mounted.text(), 'base|false|default-label|10');

      // Valid values update and trigger observer
      await mounted.replaceProps({ size: 'lg', active: true, label: 'hello', count: 42 });
      assert.equal(mounted.handle().size, 'lg', `${target}: valid enum`);
      assert.equal(mounted.handle().active, true, `${target}: valid bool`);
      assert.equal(mounted.handle().label, 'hello', `${target}: valid string`);
      assert.equal(mounted.handle().count, 42, `${target}: valid number`);
      assert.equal(mounted.handle().sizeChanges, 1, `${target}: observer fired once`);
      assert.equal(mounted.text(), 'lg|true|hello|42');

      // Subsequent invalid retains prevValid without firing observer
      await mounted.replaceProps({
        size: 'bogus',
        active: 'nope',
        label: false,
        count: Number.POSITIVE_INFINITY,
      });
      assert.equal(mounted.handle().size, 'lg', `${target}: invalid enum retains prevValid`);
      assert.equal(mounted.handle().active, true, `${target}: invalid bool retains prevValid`);
      assert.equal(mounted.handle().label, 'hello', `${target}: invalid string retains prevValid`);
      assert.equal(mounted.handle().count, 42, `${target}: Infinity retains prevValid`);
      assert.equal(mounted.handle().sizeChanges, 1, `${target}: observer silent on invalid`);
      assert.equal(mounted.text(), 'lg|true|hello|42');

      // Subsequent null retains prevValid
      await mounted.replaceProps({ size: null, active: null, label: null, count: null });
      assert.equal(mounted.handle().size, 'lg', `${target}: null enum retains prevValid`);
      assert.equal(mounted.handle().active, true, `${target}: null bool retains prevValid`);
      assert.equal(mounted.handle().label, 'hello', `${target}: null string retains prevValid`);
      assert.equal(mounted.handle().count, 42, `${target}: null number retains prevValid`);
      assert.equal(mounted.handle().sizeChanges, 1, `${target}: observer silent on null`);

      // Subsequent own-property undefined retains prevValid
      await mounted.replaceProps({
        size: undefined,
        active: undefined,
        label: undefined,
        count: undefined,
      });
      assert.equal(
        mounted.handle().size,
        'lg',
        `${target}: own-prop undefined enum retains prevValid`
      );
      assert.equal(
        mounted.handle().active,
        true,
        `${target}: own-prop undefined bool retains prevValid`
      );
      assert.equal(
        mounted.handle().label,
        'hello',
        `${target}: own-prop undefined string retains prevValid`
      );
      assert.equal(
        mounted.handle().count,
        42,
        `${target}: own-prop undefined number retains prevValid`
      );
      assert.equal(
        mounted.handle().sizeChanges,
        1,
        `${target}: observer silent on own-prop undefined`
      );

      // Drop the keys directly. Vue 2 sees no change in the normalized prop values.
      await mounted.replaceProps({});
      assert.equal(mounted.handle().size, 'base', `${target}: missing releases enum to default`);
      assert.equal(mounted.handle().active, false, `${target}: missing releases bool to default`);
      assert.equal(
        mounted.handle().label,
        'default-label',
        `${target}: missing releases string to default`
      );
      assert.equal(mounted.handle().count, 10, `${target}: missing releases number to default`);
      assert.equal(mounted.handle().sizeChanges, 2, `${target}: missing triggers observer`);
      assert.equal(mounted.text(), 'base|false|default-label|10');

      // Invalid after missing stays on default
      await mounted.replaceProps({
        size: 'bogus',
        active: null,
        label: undefined,
        count: Number.NaN,
      });
      assert.equal(mounted.handle().size, 'base', `${target}: invalid after missing -> default`);
      assert.equal(mounted.handle().active, false, `${target}: null after missing -> default`);
      assert.equal(
        mounted.handle().label,
        'default-label',
        `${target}: undefined after missing -> default`
      );
      assert.equal(mounted.handle().count, 10, `${target}: NaN after missing -> default`);
      assert.equal(mounted.handle().sizeChanges, 2, `${target}: observer stays at 2`);

      if (target === 'vue2') {
        await mounted.replaceProps({ active: true, count: 42 });
        await mounted.replaceProps({ active: undefined, count: 42 });
        const frames = [];
        const stop = mounted.watchSync(
          (handle) => [handle.active, handle.count],
          (frame) => frames.push(frame)
        );
        try {
          // The count change already publishes the full record, including the missing key.
          await mounted.replaceProps({ count: 10 });
          assert.deepEqual(frames.splice(0), [[false, 10]]);
          await mounted.replaceProps({ count: 10 });
          assert.deepEqual(frames, []);
        } finally {
          stop();
        }
      }

      // Internal state update on a fallback component settles cleanly without recursive invalidation
      if (target === 'vue3') {
        assert.match(code, /\$nextVnodeProps !== \$lastVnodeProps/);
        mounted.handle().bump();
        await flush();
        await flush();
        assert.equal(mounted.handle().clicks, 1, 'vue3: internal state update settled cleanly');
        assert.equal(mounted.handle().size, 'base');
        assert.equal(mounted.handle().sizeChanges, 2);
      }
    } finally {
      await mounted.dispose();
    }
  }

  // 2. Compiled Web Components (explicit presence bit distinguishes omission from explicit undefined)
  const wcCode = emitWebComponents(ir);
  assert.match(wcCode, /#has_size = false;/);
  assert.match(wcCode, /this\.#has_size = true;/);
  assert.match(wcCode, /setProps\(/);

  // Never-set fallback props resolve cleanly to declared defaults
  const wcOmitted = await mountCompiled('web-components', wcCode, 'FallbackSubject', {});
  try {
    assert.equal(wcOmitted.handle().size, 'base');
    assert.equal(wcOmitted.handle().active, false);
    assert.equal(wcOmitted.handle().label, 'default-label');
    assert.equal(wcOmitted.handle().count, 10);
    assert.equal(wcOmitted.handle().sizeChanges, 0);
  } finally {
    await wcOmitted.dispose();
  }

  const wc = await mountCompiled('web-components', wcCode, 'FallbackSubject', {
    size: 'not-a-size',
    active: 'bad',
    label: 123,
    count: Number.NaN,
  });
  try {
    assert.equal(wc.handle().size, 'base');
    assert.equal(wc.handle().active, false);
    assert.equal(wc.handle().label, 'default-label');
    assert.equal(wc.handle().count, 10);
    assert.equal(wc.handle().sizeChanges, 0);

    await wc.setProp('size', 'lg');
    await wc.setProp('active', true);
    await wc.setProp('label', 'hello');
    await wc.setProp('count', 42);
    assert.equal(wc.handle().size, 'lg');
    assert.equal(wc.handle().active, true);
    assert.equal(wc.handle().label, 'hello');
    assert.equal(wc.handle().count, 42);
    assert.equal(wc.handle().sizeChanges, 1);

    // Invalid, null, and explicit undefined all retain prevValid without firing observer
    await wc.setProp('size', 'bogus');
    await wc.setProp('active', 'nope');
    await wc.setProp('label', false);
    await wc.setProp('count', Number.POSITIVE_INFINITY);
    assert.equal(wc.handle().size, 'lg');
    assert.equal(wc.handle().active, true);
    assert.equal(wc.handle().label, 'hello');
    assert.equal(wc.handle().count, 42);
    assert.equal(wc.handle().sizeChanges, 1);

    await wc.setProp('size', null);
    await wc.setProp('active', null);
    await wc.setProp('label', null);
    await wc.setProp('count', null);
    assert.equal(wc.handle().size, 'lg');
    assert.equal(wc.handle().active, true);
    assert.equal(wc.handle().label, 'hello');
    assert.equal(wc.handle().count, 42);
    assert.equal(wc.handle().sizeChanges, 1);

    await wc.setProp('size', undefined);
    await wc.setProp('active', undefined);
    await wc.setProp('label', undefined);
    await wc.setProp('count', undefined);
    assert.equal(wc.handle().size, 'lg');
    assert.equal(wc.handle().active, true);
    assert.equal(wc.handle().label, 'hello');
    assert.equal(wc.handle().count, 42);
    assert.equal(wc.handle().sizeChanges, 1);

    // A whole-record replacement withdraws omitted properties and recovers defaults.
    wc.handle().setProps({});
    await flush();
    assert.equal(wc.handle().size, 'base');
    assert.equal(wc.handle().active, false);
    assert.equal(wc.handle().label, 'default-label');
    assert.equal(wc.handle().count, 10);
    assert.equal(wc.handle().sizeChanges, 2);
  } finally {
    await wc.dispose();
  }
});

test('Reference interpreter matches full C-PROPS-0009 fallback trajectory and strict rejection', () => {
  const ir = produce(FALLBACK_SOURCE, 'FallbackSubject');
  const factory = lowerReference(ir);

  // Initial invalid / null / own-property undefined -> default
  const inst = factory({
    props: {
      'prop:size': 'not-a-size',
      'prop:active': null,
      'prop:label': undefined,
      'prop:count': Number.NaN,
    },
  });
  try {
    assert.equal(inst.handle.size, 'base');
    assert.equal(inst.handle.active, false);
    assert.equal(inst.handle.label, 'default-label');
    assert.equal(inst.handle.count, 10);
    assert.equal(inst.handle.sizeChanges, 0);

    // Valid updates
    inst.replaceProps({
      'prop:size': 'lg',
      'prop:active': true,
      'prop:label': 'hello',
      'prop:count': 42,
    });
    assert.equal(inst.handle.size, 'lg');
    assert.equal(inst.handle.active, true);
    assert.equal(inst.handle.label, 'hello');
    assert.equal(inst.handle.count, 42);
    assert.equal(inst.handle.sizeChanges, 1);

    // Invalid, null, own-property undefined retain prevValid
    inst.replaceProps({
      'prop:size': 'bogus',
      'prop:active': 'nope',
      'prop:label': 999,
      'prop:count': Number.POSITIVE_INFINITY,
    });
    assert.equal(inst.handle.size, 'lg');
    assert.equal(inst.handle.active, true);
    assert.equal(inst.handle.label, 'hello');
    assert.equal(inst.handle.count, 42);
    assert.equal(inst.handle.sizeChanges, 1);

    inst.replaceProps({
      'prop:size': null,
      'prop:active': null,
      'prop:label': null,
      'prop:count': null,
    });
    assert.equal(inst.handle.size, 'lg');
    assert.equal(inst.handle.active, true);
    assert.equal(inst.handle.label, 'hello');
    assert.equal(inst.handle.count, 42);
    assert.equal(inst.handle.sizeChanges, 1);

    inst.replaceProps({
      'prop:size': undefined,
      'prop:active': undefined,
      'prop:label': undefined,
      'prop:count': undefined,
    });
    assert.equal(inst.handle.size, 'lg');
    assert.equal(inst.handle.active, true);
    assert.equal(inst.handle.label, 'hello');
    assert.equal(inst.handle.count, 42);
    assert.equal(inst.handle.sizeChanges, 1);

    // Missing keys release prevValid back to default and fire observer
    inst.replaceProps({});
    assert.equal(inst.handle.size, 'base');
    assert.equal(inst.handle.active, false);
    assert.equal(inst.handle.label, 'default-label');
    assert.equal(inst.handle.count, 10);
    assert.equal(inst.handle.sizeChanges, 2);

    // Invalid after missing stays on default
    inst.replaceProps({ 'prop:size': 'bogus' });
    assert.equal(inst.handle.size, 'base');
    assert.equal(inst.handle.sizeChanges, 2);
  } finally {
    inst.dispose();
  }

  // Strict reference props still reject null/undefined
  const strictIr = produce(STRICT_SOURCE, 'StrictSubject');
  const strictFactory = lowerReference(strictIr);
  assert.throws(() => strictFactory({ props: { 'prop:size': undefined } }), TypeError);
});

test('GPUI Rust and Flutter Dart emit Option/nullable fallback props with prevValid and default recovery', () => {
  const fallbackIr = produce(FALLBACK_SOURCE, 'FallbackSubject');
  const constrainedIr = produce(CONSTRAINED_FALLBACK_SOURCE, 'ConstrainedFallback');

  const gpuiCode = emitGpui(fallbackIr);
  assert.match(gpuiCode, /pub struct FallbackSubjectProps/);
  assert.match(gpuiCode, /pub size: Option<Option<String>>/);
  assert.match(gpuiCode, /pub active: Option<Option<bool>>/);
  assert.match(gpuiCode, /pub label: Option<Option<String>>/);
  assert.match(gpuiCode, /pub count: Option<Option<f64>>/);
  assert.match(gpuiCode, /struct FallbackSubjectResolvedProps/);
  assert.match(gpuiCode, /fn __pui_resolve_props/);
  assert.match(gpuiCode, /None => String::from\("base"\)/);
  assert.match(gpuiCode, /Some\(Some\(v\)\)/);
  assert.match(gpuiCode, /Some\(None\)/);
  assert.match(gpuiCode, /Some\(_\)/);
  assert.match(gpuiCode, /pub fn new\(\s*raw_props: FallbackSubjectProps,?\s*\)/);
  assert.match(gpuiCode, /let props = Self::__pui_resolve_props\(raw_props, None\);/);
  assert.match(gpuiCode, /pub fn set_props\(\s*&mut self,\s*raw_props: FallbackSubjectProps,/);
  assert.match(
    gpuiCode,
    /let props = Self::__pui_resolve_props\(raw_props, Some\(&self\.props\)\);/
  );
  assert.match(gpuiCode, /self\.props = props;/);
  assert.doesNotMatch(gpuiCode, /self\.props = raw_props;/);
  assert.match(gpuiCode, /is_finite/);
  assert.match(gpuiCode, /\["xs", "sm", "base", "lg", "xl"\]\.contains/);

  const gpuiConstrained = emitGpui(constrainedIr);
  assert.match(gpuiConstrained, /pub type ConstrainedFallbackData0 = Vec<f64>;/);
  assert.match(gpuiConstrained, /pub level: Option<Option<f64>>/);
  assert.match(gpuiConstrained, /pub range: Option<Option<ConstrainedFallbackData0>>/);
  assert.match(gpuiConstrained, /fn __pui_resolve_props/);
  const setPropsMatch = gpuiConstrained.match(
    /pub fn set_props\(\s*&mut self,\s*raw_props: ConstrainedFallbackProps,[\s\S]*?\n    \}/
  );
  assert.ok(setPropsMatch, 'ConstrainedFallback emits direct set_props with raw_props');
  assert.match(
    setPropsMatch[0],
    /let props = Self::__pui_resolve_props\(raw_props, Some\(&self\.props\)\);/
  );
  assert.match(setPropsMatch[0], /self\.props = props;/);
  assert.equal(
    (setPropsMatch[0].match(/\braw_props\b/g) ?? []).length,
    2,
    'raw_props is moved once into __pui_resolve_props with no use-after-move in set_props'
  );

  const flutterCode = emitFlutter(fallbackIr);
  assert.match(flutterCode, /final class PuiOmitted \{/);
  assert.match(flutterCode, /const PuiOmitted _puiOmitted = PuiOmitted\._\(\);/);
  assert.match(flutterCode, /this\.size = _puiOmitted/);
  assert.match(flutterCode, /this\.active = _puiOmitted/);
  assert.match(flutterCode, /this\.label = _puiOmitted/);
  assert.match(flutterCode, /this\.count = _puiOmitted/);
  assert.match(flutterCode, /final Object\? size;/);
  assert.match(flutterCode, /final Object\? active;/);
  assert.match(flutterCode, /final Object\? label;/);
  assert.match(flutterCode, /final Object\? count;/);
  assert.match(flutterCode, /late String _prop_size;/);
  assert.match(flutterCode, /_resolve_size\(/);
  assert.match(flutterCode, /identical\(widget\.size, _puiOmitted\)/);
  assert.match(flutterCode, /isFinite/);
  assert.match(flutterCode, /didUpdateWidget/);

  const flutterConstrained = emitFlutter(constrainedIr);
  assert.match(flutterConstrained, /final class PuiOmitted \{/);
  assert.match(flutterConstrained, /const PuiOmitted _puiOmitted = PuiOmitted\._\(\);/);
  assert.match(flutterConstrained, /this\.level = _puiOmitted/);
  assert.match(flutterConstrained, /Object\? range = _puiOmitted/);
  assert.match(flutterConstrained, /final Object\? level;/);
  assert.match(flutterConstrained, /final Object\? range;/);
  assert.match(flutterConstrained, /identical\(widget\.level, _puiOmitted\)/);
  assert.match(flutterConstrained, /identical\(widget\.range, _puiOmitted\)/);
  assert.match(flutterConstrained, /_resolve_level\(/);
  assert.match(flutterConstrained, /_resolve_range\(/);
  assert.match(
    flutterConstrained,
    /final List<double> list = List<double>\.unmodifiable\([\s\S]*?\.toDouble\(\)/
  );
});

test('authoring-input reuses stable frozen number-list identity across repeated omitted reads', async () => {
  const { inputValue } = await import('../../core/src/authoring-input.ts');
  const spec = {
    type: 'number-list',
    default: [20, 80],
    constraints: { minLength: 2, sorted: 'asc' },
    empty: 'fallback',
  };
  const first = inputValue('range', spec, {});
  const second = inputValue('range', spec, {}, first);
  assert.deepEqual(first, [20, 80]);
  assert.ok(Object.isFrozen(first));
  assert.equal(second, first, 'repeated omitted number-list read preserves reference identity');

  const updated = inputValue('range', spec, { range: [10, 50] }, second);
  assert.deepEqual(updated, [10, 50]);
  assert.notEqual(updated, first);
  const sameUpdated = inputValue('range', spec, { range: [10, 50] }, updated);
  assert.equal(sameUpdated, updated, 'value-equal update preserves reference identity');

  const reset = inputValue('range', spec, {}, updated);
  assert.equal(reset, first, 'omission reset reuses cached frozen default reference');

  const backToDefaultExplicit = inputValue('range', spec, { range: [20, 80] }, updated);
  const omittedAfterEqualExplicit = inputValue('range', spec, {}, backToDefaultExplicit);
  assert.equal(
    omittedAfterEqualExplicit,
    backToDefaultExplicit,
    'omission matching previous default-equal list preserves reference identity'
  );
});
