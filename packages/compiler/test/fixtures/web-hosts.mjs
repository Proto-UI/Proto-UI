// Official parts on the four Web targets and in the React Adapter, behind one interface.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as core from '@proto.ui/core';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';
import { emitReact } from '../../src/targets/react.ts';
import { emitVue2 } from '../../src/targets/vue2.ts';
import { emitVue3 } from '../../src/targets/vue3.ts';
import { emitWebComponents } from '../../src/targets/web-components.ts';
import { loadGenerated } from './load-generated.mjs';

const require = createRequire(import.meta.url);
export const repoRoot = path.resolve(import.meta.dirname, '../../../..');
export const webEmitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
export const partFile = (id) =>
  path.join(repoRoot, 'packages/prototypes', id.replace('/', '/src/') + '.proto.ts');

export const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setImmediate(resolve));
};

/** Installs one happy-dom window as the global DOM. Its media queries answer from `prefer`. */
export function openDom() {
  const window = new Window({ url: 'http://localhost/' });
  const preferences = new Map();
  const queries = new Set();
  window.matchMedia = (media) => {
    const [, feature, value] = /\(([\w-]+):\s*([\w-]+)\)/.exec(media) ?? [];
    const query = new window.EventTarget();
    Object.defineProperty(query, 'matches', { get: () => preferences.get(feature) === value });
    queries.add(query);
    return query;
  };
  // happy-dom 15 keeps the callback of an observer only in a WeakRef, so a garbage collection
  // silently ends the observer. A browser keeps it while the observed node lives.
  window.MutationObserver = class extends window.MutationObserver {
    observe(...args) {
      const { WeakRef } = globalThis;
      globalThis.WeakRef = class {
        constructor(value) {
          this.deref = () => value;
        }
      };
      try {
        super.observe(...args);
      } finally {
        globalThis.WeakRef = WeakRef;
      }
    }
  };
  for (const name of [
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
    'InputEvent',
    'CompositionEvent',
    'Node',
    'navigator',
    'MutationObserver',
    'getComputedStyle',
    'customElements',
  ])
    Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return {
    window,
    /** Sets user preferences by media feature, such as `{ 'prefers-contrast': 'more' }`. */
    prefer(values) {
      for (const [feature, value] of Object.entries(values)) preferences.set(feature, value);
      for (const query of queries) query.dispatchEvent(new window.Event('change'));
    },
    resetPreferences: () => preferences.clear(),
  };
}

/** One program over official parts and virtual sources. The result produces the IR of one. */
export function createParts(ids, virtual = {}) {
  const sourceOverrides = Object.fromEntries(
    Object.entries(virtual).map(([id, source]) => [partFile(id), source])
  );
  const program = createProtoProgram({
    rootNames: [...ids.map(partFile), ...Object.keys(sourceOverrides)],
    project: path.join(repoRoot, 'tsconfig.json'),
    sourceOverrides,
  });
  return function component(id, publicName = 'Part') {
    const produced = produceComponentIR(program, { fileName: partFile(id), publicName });
    assert.equal(produced.status, 'produced', `${id}: ${JSON.stringify(produced.diagnostics)}`);
    return produced.component;
  };
}

/** Bundles source modules of the repository, with `@proto.ui/core` shared with this process. */
export async function loadSources(contents) {
  const shared = {
    '@proto.ui/core': core,
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: { contents, resolveDir: repoRoot, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', ...Object.keys(shared)],
  });
  return loadGenerated(outputFiles[0].text, shared);
}

/** The default export of each part, adapted to React. `rootTag` gives the root element of a part. */
export async function adaptParts(ids, rootTag = () => undefined) {
  const loaded = await loadSources(
    [
      `export { createReactAdapter } from './packages/adapters/react/src/index.ts';`,
      ...ids.map((id, i) => `export { default as part${i} } from ${JSON.stringify(partFile(id))};`),
    ].join('\n')
  );
  const adapt = loaded.createReactAdapter(require('react'));
  return new Map(
    ids.map((id, i) => {
      const options = { rootTag: rootTag(id), schedule: (task) => task() };
      return [id, adapt(loaded[`part${i}`], options)];
    })
  );
}

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const handlerName = (event) => `on${event[0].toUpperCase()}${event.slice(1)}`;
let tags = 0;

/** Compiles `component` for `target` and returns the exports of its module. */
export function loadCompiled(target, component, options) {
  const vue = { vue2: 'vue2', vue3: 'vue' }[target];
  return loadGenerated(webEmitters[target](component, options), vue ? { vue: require(vue) } : {});
}

/**
 * Mounts a tree of `{ name, use, props, events, children }` nodes. `use` is a component, or a tag
 * name for a plain element. `setProps` replaces the whole props object of a named node, the way a
 * parent renders again. Events in a list go to `log` as `[name, event, detail]`. An object gives
 * each event its own listener.
 */
export async function mount(target, tree, log = []) {
  const document = globalThis.document;
  const host = document.body.appendChild(document.createElement('main'));
  const props = {};
  const record = (node, event) => (detail) => log.push([node.name, event, detail]);
  const walk = (node) => {
    if (typeof node === 'string') return;
    if (node.name) props[node.name] = node.props ?? {};
    node.children?.forEach(walk);
  };
  walk(tree);
  const listeners = (node) =>
    Array.isArray(node.events)
      ? node.events.map((event) => [event, record(node, event)])
      : Object.entries(node.events ?? {});
  const handlers = (node) =>
    Object.fromEntries(listeners(node).map(([event, listen]) => [handlerName(event), listen]));

  if (target === 'react' || target === 'adapter') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const refs = {};
    const element = (node) => {
      if (typeof node === 'string') return node;
      const children = (node.children ?? []).map(element);
      if (typeof node.use === 'string') return React.createElement(node.use, {}, ...children);
      const own = { ...props[node.name], ...handlers(node) };
      // A part without an exposed member is a plain function component without a ref.
      if (typeof node.use === 'object') own.ref = refs[node.name] ??= React.createRef();
      return React.createElement(node.use, own, ...children);
    };
    const run = async (fn) => {
      await React.act(async () => {
        await fn();
        await flush();
      });
      // React commits when act ends, and happy-dom reports mutations from a timer.
      await React.act(flush);
    };
    const render = () => run(() => root.render(element(tree)));
    await render();
    return {
      host,
      run,
      handle: (name) => refs[name]?.current,
      async setProps(next, name = tree.name) {
        props[name] = next;
        await render();
      },
      async dispose() {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }

  if (target === 'vue3') {
    const Vue = require('vue');
    const refs = {};
    const state = Vue.shallowReactive(props);
    const element = (node) => {
      if (typeof node === 'string') return node;
      const children = () => (node.children ?? []).map(element);
      if (typeof node.use === 'string') return Vue.h(node.use, {}, children());
      const own = { ...state[node.name], ...handlers(node) };
      return Vue.h(node.use, { ref: (r) => (refs[node.name] = r), ...own }, children);
    };
    const run = async (fn) => {
      await fn();
      await Vue.nextTick();
      await flush();
    };
    const app = Vue.createApp({ render: () => element(tree) });
    await run(() => app.mount(host));
    return {
      host,
      run,
      handle: (name) => refs[name],
      setProps: (next, name = tree.name) => run(() => (state[name] = next)),
      async dispose() {
        app.unmount();
        host.remove();
      },
    };
  }

  if (target === 'vue2') {
    const Vue = require('vue2');
    const run = async (fn) => {
      await fn();
      await Vue.nextTick();
      await flush();
    };
    let vm;
    await run(() => {
      vm = new Vue({
        data: () => ({ state: { ...props } }),
        render(h) {
          const element = (node) => {
            if (typeof node === 'string') return node;
            const children = (node.children ?? []).map(element);
            if (typeof node.use === 'string') return h(node.use, {}, children);
            const on = Object.fromEntries(
              listeners(node).map(([event, listen]) => [kebab(event), listen])
            );
            return h(node.use, { ref: node.name, props: this.state[node.name], on }, children);
          };
          return element(tree);
        },
      }).$mount(host.appendChild(document.createElement('div')));
    });
    return {
      host,
      run,
      handle: (name) => vm.$refs[name]?.handle,
      setProps: (next, name = tree.name) => run(() => (vm.state[name] = next)),
      async dispose() {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const elements = {};
  const tagsByElement = new Map();
  const element = (node) => {
    if (typeof node === 'string') return document.createTextNode(node);
    let tag = node.use;
    if (typeof tag !== 'string') {
      if (!tagsByElement.has(node.use)) {
        tag = `pui-host-${tags++}`;
        globalThis.customElements.define(tag, node.use);
        tagsByElement.set(node.use, tag);
      } else tag = tagsByElement.get(node.use);
    }
    const el = document.createElement(tag);
    if (node.name) elements[node.name] = el;
    for (const [event, listen] of listeners(node))
      el.addEventListener(event, (e) => {
        // A CustomEvent without a detail has null.
        if (e instanceof globalThis.CustomEvent) listen(e.detail ?? undefined);
      });
    // Initial and subsequent component props use the same channel. Assigning an
    // IDL name directly targets the host element, including before connection.
    if (node.props && typeof el.setProps === 'function') el.setProps(node.props);
    else Object.assign(el, node.props);
    el.append(...(node.children ?? []).map(element));
    return el;
  };
  const run = async (fn) => {
    await fn();
    await flush();
  };
  await run(() => host.append(element(tree)));
  return {
    host,
    run,
    handle: (name) => elements[name],
    setProps: (next, name = tree.name) => run(() => elements[name].setProps(next)),
    async dispose() {
      host.remove();
      await flush();
    },
  };
}
