import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';

const require = createRequire(import.meta.url);
const Vue = require('vue2');

const source = { file: 'vue2-text-key-property.node-test.mjs', start: 0, end: 0 };
const hostileKeys = Object.freeze([
  '',
  '__proto__',
  ':__proto__',
  'constructor',
  'toString',
  'a',
  ':a',
  'Unicode',
  '雪',
  '\0',
]);

const textBinding = (id) => ({ id, name: id, type: 'text', source });
const readTextProp = (id, prop) => ({
  binding: textBinding(id),
  phase: 'pure',
  dependencies: [prop],
  params: [],
  body: [{ kind: 'return', value: { kind: 'prop', id: prop }, source }],
});

function keyedComponent(name, size) {
  const child = {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    id: 'keyed-child',
    name: 'KeyedChild',
    source,
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
  const props = Array.from({ length: size }, (_, index) => textBinding(`key${index}`));
  const behaviors = props.map((prop, index) => readTextProp(`readKey${index}`, prop.id));
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: name,
    name,
    source,
    types: [],
    keys: [],
    externs: [],
    components: [child],
    props,
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors,
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: behaviors.map((behavior) => ({
        kind: 'child',
        component: child.id,
        key: behavior.binding.id,
        props: [],
        source,
      })),
    },
  };
}

function loadComponent(ir) {
  const { outputText } = ts.transpileModule(emitVue2(ir), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  const load = (name) => (name === 'vue' ? Vue : require(name));
  new Function('require', 'module', 'exports', outputText)(load, module, module.exports);
  return module.exports[ir.name];
}

function* orderedSelections(keys, size, prefix = []) {
  if (prefix.length === size) {
    yield prefix;
    return;
  }
  for (const key of keys) {
    if (prefix.includes(key)) continue;
    yield* orderedSelections(keys, size, [...prefix, key]);
  }
}

function renderChildren(Component, authoredKeys) {
  const propsData = Object.fromEntries(authoredKeys.map((key, index) => [`key${index}`, key]));
  const vm = new Component({ propsData });
  try {
    const vnode = vm.$options.render.call(vm, vm.$createElement);
    assert.equal(vnode.tag, 'div');
    assert.equal(vnode.data.attrs['data-pui-root-layout'], 'block');
    assert.equal(vnode.children.length, 1);
    const template = vnode.children[0];
    assert.equal(template.tag, 'div');
    assert.ok(Array.isArray(template.children));
    assert.equal(template.children.length, authoredKeys.length);
    return template.children;
  } finally {
    vm.$destroy();
  }
}

function nativeLookup(children) {
  const lookup = {};
  children.forEach((child, index) => {
    lookup[child.key] = index;
  });
  return lookup;
}

function assertKeyContract(authoredKeys, children) {
  const emittedKeys = children.map((child) => child.key);
  assert.deepEqual(
    emittedKeys,
    authoredKeys.map((key) => `:${key}`),
    `Vue 2 must prefix every authored child key: ${JSON.stringify(authoredKeys)}`
  );
  assert.equal(
    new Set(emittedKeys).size,
    emittedKeys.length,
    `Vue 2 child keys must remain unique: ${JSON.stringify(authoredKeys)}`
  );

  const lookup = nativeLookup(children);
  assert.equal(Object.keys(lookup).length, emittedKeys.length);
  assert.deepEqual(
    emittedKeys.map((key) => lookup[key]),
    emittedKeys.map((_, index) => index)
  );
  return lookup;
}

test('Vue 2 prefixes hostile child keys and native lookup follows swaps', () => {
  const components = new Map([
    [2, loadComponent(keyedComponent('KeyedPair', 2))],
    [3, loadComponent(keyedComponent('KeyedTriple', 3))],
  ]);
  const rendered = new Map();

  // Every ordered pair/triple without replacement is rendered, so each swap
  // below is backed by a separate real Vue 2 render rather than array replay.
  for (const size of [2, 3]) {
    const Component = components.get(size);
    for (const authoredKeys of orderedSelections(hostileKeys, size)) {
      const children = renderChildren(Component, authoredKeys);
      const lookup = assertKeyContract(authoredKeys, children);
      rendered.set(JSON.stringify(authoredKeys), { authoredKeys, lookup });
    }
  }

  for (const { authoredKeys, lookup } of rendered.values()) {
    const swapped = [...authoredKeys];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    const after = rendered.get(JSON.stringify(swapped));
    assert.ok(after, `missing swapped render for ${JSON.stringify(authoredKeys)}`);
    for (const key of authoredKeys) {
      assert.equal(
        lookup[`:${key}`],
        authoredKeys.indexOf(key),
        `native lookup must resolve ${JSON.stringify(key)} before the swap`
      );
      assert.equal(
        after.lookup[`:${key}`],
        swapped.indexOf(key),
        `native lookup must follow ${JSON.stringify(key)} across the swap`
      );
    }
  }
});

// Negative control: remove `":" + ` from the Vue 2 renderChild branch in
// packages/compiler/src/emit/vue.ts; assertKeyContract must then fail.
