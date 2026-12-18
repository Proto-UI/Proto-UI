import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { numberBits } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { dynamicSelection } from './fixtures/backend-programs.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'vue-svg-owned.proto.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litNumber = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const pure = (id, type, value, dependencies = []) => ({
  binding: binding(id, type),
  phase: 'pure',
  params: [],
  dependencies,
  body: [ret(value)],
});

function program() {
  const ir = dynamicSelection();
  ir.id = 'vue-svg-owned';
  ir.name = 'SvgOwnedProbe';
  ir.types = [...ir.types, { kind: 'presence', value: 'bool', source }];
  ir.props = [
    ...ir.props,
    {
      id: 'locked',
      name: 'locked',
      type: 'data:1',
      source,
      controlMode: 'fixed-instance',
    },
    {
      id: 'shape',
      name: 'shape',
      type: 'text',
      source,
      default: { kind: 'text', value: 'curve' },
      options: ['curve', 'ring'],
    },
  ];
  ir.signals = ir.signals.map((signal) =>
    signal.id === 'request' ? { ...signal, name: 'selectionChange' } : signal
  );
  ir.behaviors = [
    ...ir.behaviors,
    pure('shapeValue', 'text', { kind: 'prop', id: 'shape' }, ['shape']),
    {
      binding: binding('press', 'unit'),
      phase: 'action',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'emit',
          target: 'request',
          value: litText('pressed'),
          source,
        },
        ret(undefined),
      ],
    },
    pure('svgBox', 'text', litText('0 0 12 12')),
    pure('svgWidth', 'number', litNumber(12)),
    pure('svgStroke', 'text', litText('black')),
    pure('svgStrokeWidth', 'number', litNumber(1)),
    pure('curvePath', 'text', litText('M0 6L12 6')),
    pure('circleCx', 'number', litNumber(6)),
    pure('circleCy', 'number', litNumber(6)),
    pure('circleR', 'number', litNumber(3)),
  ];
  ir.view = {
    kind: 'element',
    tag: 'button',
    activate: 'press',
    source,
    children: [
      { kind: 'text', value: 'label', source },
      {
        kind: 'svg',
        tag: 'svg',
        source,
        attributes: [
          { name: 'viewBox', fn: 'svgBox', source },
          { name: 'width', fn: 'svgWidth', source },
          { name: 'stroke', fn: 'svgStroke', source },
          { name: 'strokeWidth', fn: 'svgStrokeWidth', source },
        ],
        children: [
          {
            kind: 'geometry-choice',
            selector: 'shapeValue',
            source,
            cases: [
              {
                key: 'curve',
                children: [
                  {
                    kind: 'svg',
                    tag: 'path',
                    source,
                    attributes: [{ name: 'd', fn: 'curvePath', source }],
                    children: [],
                  },
                ],
              },
              {
                key: 'ring',
                children: [
                  {
                    kind: 'svg',
                    tag: 'circle',
                    source,
                    attributes: [
                      { name: 'cx', fn: 'circleCx', source },
                      { name: 'cy', fn: 'circleCy', source },
                      { name: 'r', fn: 'circleR', source },
                    ],
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  return ir;
}

function load(sourceText, Vue) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue : require(name)),
    module,
    module.exports
  );
  return module.exports.SvgOwnedProbe;
}

test('Vue owned components lower SVG views and geometry choices natively', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'navigator',
  ];
  const descriptors = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  for (const [target, emitter] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async (t) => {
      for (const method of ['line', 'raw', 'capture', 'toString']) {
        t.mock.method(CodeWriter.prototype, method, () => {
          throw new Error('Legacy Vue text emitter reached for a native SVG component');
        });
      }
      const ir = program();
      assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true, target);
      const generated = emitter(ir);
      typecheckNativeModule(generated, target);

      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      const Component = load(generated, Vue);
      const host = window.document.createElement('main');
      window.document.body.append(host);
      t.after(() => host.remove());
      const errors = [];
      const originalError = console.error;
      console.error = (...args) => errors.push(args.map(String).join(' '));
      t.after(() => {
        console.error = originalError;
      });

      const signals = [];
      const updates = [];
      let dispose;
      let setSelection;
      let setShape;
      let setLocked;
      if (target === 'vue3') {
        const state = Vue.reactive({ shape: 'curve', selection: 'A', locked: true });
        const app = Vue.createApp({
          render: () =>
            Vue.h(Component, {
              selection: state.selection,
              locked: state.locked,
              shape: state.shape,
              onSelectionChange: (value) => signals.push(value),
              'onUpdate:selection': (value) => updates.push(value),
            }),
        });
        app.mount(host);
        dispose = () => app.unmount();
        setSelection = (value) => {
          state.selection = value;
        };
        setShape = (value) => {
          state.shape = value;
        };
        setLocked = (value) => {
          state.locked = value;
        };
      } else {
        const previous = { devtools: Vue.config.devtools, productionTip: Vue.config.productionTip };
        Vue.config.devtools = Vue.config.productionTip = false;
        t.after(() => Object.assign(Vue.config, previous));
        const vm = new Vue({
          data: { shape: 'curve', selection: 'A', locked: true },
          render(h) {
            return h(Component, {
              props: { locked: this.locked, shape: this.shape },
              model: {
                value: this.selection,
                callback: (value) => updates.push(value),
                expression: 'selection',
              },
              on: { 'selection-change': (value) => signals.push(value) },
            });
          },
        }).$mount();
        // Vue 2 replaces a mount target with the root element, so mount detached and append.
        host.append(vm.$el);
        dispose = () => vm.$destroy();
        setSelection = (value) => {
          vm.selection = value;
        };
        setShape = (value) => {
          vm.shape = value;
        };
        setLocked = (value) => {
          vm.locked = value;
        };
      }
      t.after(dispose);

      const button = host.querySelector('button');
      assert.ok(button, target);
      assert.equal(button.textContent, 'A', target);
      let svg = button.querySelector('svg');
      assert.ok(svg, target);
      assert.equal(svg.getAttribute('viewBox'), '0 0 12 12', target);
      assert.equal(svg.getAttribute('width'), '12', target);
      assert.equal(svg.getAttribute('stroke'), 'black', target);
      assert.equal(svg.getAttribute('stroke-width'), '1', target);
      assert.equal(svg.querySelector('path')?.getAttribute('d'), 'M0 6L12 6', target);
      assert.equal(svg.querySelector('circle'), null, target);

      setSelection('B');
      await Vue.nextTick();
      assert.equal(button.textContent, 'B', target);

      setShape('ring');
      await Vue.nextTick();
      svg = button.querySelector('svg');
      assert.ok(svg, target);
      assert.equal(svg.querySelector('path'), null, target);
      const circle = svg.querySelector('circle');
      assert.ok(circle, target);
      assert.equal(circle.getAttribute('cx'), '6', target);
      assert.equal(circle.getAttribute('cy'), '6', target);
      assert.equal(circle.getAttribute('r'), '3', target);

      button.dispatchEvent(new window.Event('click'));
      assert.deepEqual(signals, ['pressed'], target);
      assert.deepEqual(updates, ['pressed'], target);

      setLocked(false);
      await Vue.nextTick();
      assert.deepEqual(errors, [], target);

      setLocked(undefined);
      await Vue.nextTick();
      assert.ok(
        errors.some((message) => message.includes('SvgOwnedProbe.locked')),
        `${target} preserves fixed-instance presence: ${errors.join(' | ')}`
      );
      assert.equal(button.isConnected, true, target);
    });
  }
});
