// Web Components move with their elements. happy-dom connects a moved element before its
// descendants, so this file needs a browser.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createParts, repoRoot, webEmitters } from './fixtures/web-hosts.mjs';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { partGroupSource } from './fixtures/part-group-relations.mjs';

const component = createParts([], {
  'base/moved-relation': `
  import { asAccessible, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
  const FAMILY = createAnatomyFamily('relation-family', {
    roles: { root: {}, panel: {}, watcher: {} },
    cardinality: {
      root: { min: 1, max: 1 },
      panel: { min: 0, max: 1 },
      watcher: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'panel' },
      { kind: 'contains', parent: 'root', child: 'watcher' },
    ],
  });
  const GROUP = createAnatomyFamily('group-family', {
    roles: { root: {}, mark: {} },
    cardinality: { root: { min: 1, max: 1 }, mark: { min: 0, max: 1 } },
    relations: [{ kind: 'contains', parent: 'root', child: 'mark' }],
  });
  ${[
    ['Root', `def.anatomy.claim(FAMILY, { role: 'root' });`],
    ['First', `def.anatomy.claim(GROUP, { role: 'root' });`],
    ['Second', `def.anatomy.claim(GROUP, { role: 'root' });`],
    [
      'Watcher',
      `def.anatomy.claim(FAMILY, { role: 'watcher' });
      asAccessible().relation('describedBy', {
        target: { kind: 'part', family: FAMILY, role: 'panel', key: 'panel' },
      });`,
    ],
    [
      'MarkedPanel',
      `def.anatomy.claim(FAMILY, { role: 'panel' });
      def.anatomy.claim(GROUP, { role: 'mark' });
      asAccessible().part(FAMILY, { key: 'panel' });
      def.lifecycle.onUnmounted(def.action('noop', () => {}));`,
    ],
  ]
    .map(
      ([name, facts]) => `
  export const ${name} = definePrototype({
    name: 'moved-${name}',
    setup(def) {
      ${facts}
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`
    )
    .join('')}
  export default definePrototype({
    name: 'moved-shell',
    setup: () => (r) => r.el('div', {}, [
      r.child(Root, { key: 'root', props: {} }),
      r.child(First, { key: 'first', props: {} }),
      r.child(Second, { key: 'second', props: {} }),
      r.child(Watcher, { key: 'watcher', props: {} }),
      r.child(MarkedPanel, { key: 'panel', props: {} }),
    ]),
  });`,
});

test('a relation survives a move and gives way to a script that keeps changing it', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: webEmitters['web-components'](component('base/moved-relation')),
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'parts',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const seen = await page.evaluate(async () => {
    const { Root, Watcher, MarkedPanel, First, Second } = globalThis.parts;
    const create = (Part, ...children) => {
      const name = `x-${Part.name.toLowerCase()}`;
      customElements.define(name, Part);
      const element = document.createElement(name);
      element.append(...children);
      return element;
    };
    const watcher = create(Watcher, 'Watcher');
    const panel = create(MarkedPanel, 'Panel');
    const second = create(Second);
    document.body.append(create(Root, watcher, create(First, panel), second));
    const read = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      const id = watcher.getAttribute('aria-describedby');
      return Boolean(id) && document.getElementById(id) === panel;
    };
    const before = await read();
    second.append(panel);
    const after = await read();
    let resets = 0;
    new MutationObserver(() => {
      if (watcher.getAttribute('aria-describedby') === 'script' || resets === 1000) return;
      resets++;
      watcher.setAttribute('aria-describedby', 'script');
    }).observe(watcher, { attributes: true });
    watcher.setAttribute('aria-describedby', 'script');
    await read();
    return { before, after, gaveWay: resets < 1000 };
  });
  assert.deepEqual(seen, { before: true, after: true, gaveWay: true });
});

test('a generated ID cannot publish a stale keyed relation after synchronous duplicate or rekey', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents:
        "export { PartDomain, createAccessiblePartRelations } from '@proto.ui/compiler/support/anatomy';",
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'relations',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: outputFiles[0].text });
  const actual = await page.evaluate(async () => {
    const { PartDomain, createAccessiblePartRelations } = window.relations;
    const run = async (mode) => {
      const domain = new PartDomain();
      const root = document.body.appendChild(document.createElement('main'));
      const life = new AbortController();
      const headerLife = new AbortController();
      const duplicateLife = new AbortController();
      const own = { family: 'table', role: 'headerCell' };
      const makeOwner = (element, key, controllerLife) => {
        const controller = createAccessiblePartRelations();
        controller.sync(key, []);
        controller.join('table', domain);
        controller.attach(own, element, controllerLife.signal);
        return controller;
      };
      let originalController, duplicateController, duplicate, source;
      let handled = false;
      const tag = 'test-header-reentry-' + mode;
      class ReentrantHeader extends HTMLElement {
        static observedAttributes = ['id'];
        attributeChangedCallback(_name, _old, value) {
          if (!value?.startsWith('pui-a11y-part-') || handled) return;
          handled = true;
          if (mode === 'duplicate') {
            duplicate = root.appendChild(document.createElement('div'));
            duplicateController = makeOwner(duplicate, 'header', duplicateLife);
          } else if (mode === 'rekey') {
            originalController.sync('other', []);
          } else if (mode === 'connect-duplicate') {
            root.append(duplicate);
          } else {
            this.remove();
          }
        }
      }
      customElements.define(tag, ReentrantHeader);
      const header = root.appendChild(document.createElement(tag));
      originalController = makeOwner(header, 'header', headerLife);
      if (mode === 'connect-duplicate') {
        duplicate = document.createElement('div');
        duplicateController = makeOwner(duplicate, 'header', duplicateLife);
      }
      source = root.appendChild(document.createElement('div'));
      const follower = createAccessiblePartRelations();
      follower.sync(undefined, [
        {
          kind: 'part',
          family: 'table',
          role: 'headerCell',
          attribute: 'aria-labelledby',
          targetKey: 'header',
          mode: 'replace',
        },
      ]);
      follower.join('table', domain);
      follower.attach(undefined, source, life.signal);
      // Capture before MutationObserver or the next view commit can repair it.
      const immediate = source.getAttribute('aria-labelledby');
      await Promise.resolve();
      const afterMicrotask = source.getAttribute('aria-labelledby');
      if (duplicateController) duplicateController.sync('other', []);
      else {
        if (!header.isConnected) root.append(header);
        originalController.sync('other', []);
        originalController.sync('header', []);
      }
      const restored = source.getAttribute('aria-labelledby');
      const restoredMatches = restored !== null && document.getElementById(restored) === header;
      life.abort();
      headerLife.abort();
      duplicateLife.abort();
      const afterRetire = source.getAttribute('aria-labelledby');
      root.remove();
      return { mode, handled, immediate, afterMicrotask, restoredMatches, afterRetire };
    };
    return [
      await run('duplicate'),
      await run('rekey'),
      await run('connect-duplicate'),
      await run('disconnect'),
    ];
  });
  assert.deepEqual(errors, []);
  for (const result of actual) {
    assert.deepEqual(
      result,
      {
        mode: result.mode,
        handled: true,
        immediate: null,
        afterMicrotask: null,
        restoredMatches: true,
        afterRetire: null,
      },
      result.mode
    );
  }
});

async function traceOrderedPartGroup({ target, name }) {
  const api = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  let state = { headers: ['second', 'first'], twin: 'other', showSecond: true };
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise(requestAnimationFrame);
  };
  let draw, dispose;
  if (target === 'react') {
    const { Root, Header, Cell, createElement: h, createRoot, flushSync } = api;
    const root = createRoot(host);
    draw = () =>
      flushSync(() =>
        root.render(
          h(Root, {}, [
            h(Cell, { key: 'c', headers: state.headers }, 'Cell'),
            h(Header, { key: 'a', name: 'first' }, 'First'),
            ...(state.showSecond ? [h(Header, { key: 'b', name: 'second' }, 'Second')] : []),
            h(Header, { key: 't', name: state.twin }, 'Twin'),
          ])
        )
      );
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const { Root, Header, Cell, createApp, h, ref, nextTick } = api;
    const value = ref(state);
    const app = createApp({
      render: () =>
        h(Root, {}, () => [
          h(Cell, { key: 'c', headers: value.value.headers }, () => 'Cell'),
          h(Header, { key: 'a', name: 'first' }, () => 'First'),
          ...(value.value.showSecond
            ? [h(Header, { key: 'b', name: 'second' }, () => 'Second')]
            : []),
          h(Header, { key: 't', name: value.value.twin }, () => 'Twin'),
        ]),
    });
    app.mount(host);
    draw = async () => {
      value.value = state;
      await nextTick();
    };
    dispose = () => app.unmount();
  } else if (target === 'vue2') {
    const { Root, Header, Cell, Vue } = api;
    const vm = new Vue({
      data: () => ({ value: state }),
      render(h) {
        return h(Root, {}, [
          h(Cell, { key: 'c', props: { headers: this.value.headers } }, ['Cell']),
          h(Header, { key: 'a', props: { name: 'first' } }, ['First']),
          ...(this.value.showSecond
            ? [h(Header, { key: 'b', props: { name: 'second' } }, ['Second'])]
            : []),
          h(Header, { key: 't', props: { name: this.value.twin } }, ['Twin']),
        ]);
      },
    }).$mount(host);
    draw = async () => {
      vm.value = state;
      await vm.$nextTick();
    };
    dispose = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    const adapter = target === 'adapter';
    const components = { Root: api.Root, Header: api.Header, Cell: api.Cell };
    for (const [name, part] of Object.entries(components)) {
      if (adapter)
        components[name] = api.AdaptToWebComponent(part, {
          registerAs: 'group-adapter-' + name.toLowerCase(),
        });
      else customElements.define('group-compiled-' + name.toLowerCase(), part);
    }
    const root = new components.Root(),
      cell = new components.Cell();
    const first = new components.Header(),
      second = new components.Header(),
      twin = new components.Header();
    const props = (node, values) =>
      adapter ? api.setElementProps(node, values) : node.setProps(values);
    cell.textContent = 'Cell';
    first.textContent = 'First';
    second.textContent = 'Second';
    twin.textContent = 'Twin';
    props(first, { name: 'first' });
    props(second, { name: 'second' });
    root.append(cell, first, second, twin);
    host.append(root);
    draw = () => {
      props(cell, { headers: state.headers });
      props(twin, { name: state.twin });
      if (state.showSecond && !root.contains(second)) root.insertBefore(second, twin);
      if (!state.showSecond) second.remove();
    };
    dispose = () => root.remove();
  }
  const change = async (next) => {
    state = { ...state, ...next };
    await draw();
    await settle();
  };
  const cell = () => document.querySelector('[role=cell]');
  const header = (label) =>
    [...document.querySelectorAll('[role=columnheader]')].find((el) => el.textContent === label);
  const actual = () => cell()?.getAttribute('aria-labelledby') ?? null;
  const expected = (...labels) => labels.map((label) => header(label)?.id);
  const checks = {};
  const check = (label, ...labels) => {
    const ids = expected(...labels);
    if (name === 'self' && labels.length) ids.push(cell()?.id);
    const wanted = ids.length ? ids.join(' ') : null;
    checks[label] = ids.every(Boolean) && actual() === wanted;
  };
  await change({});
  const source = cell();
  check('initial', 'Second', 'First');
  await change({ headers: ['first', 'second'] });
  check('reorder', 'First', 'Second');
  await change({ headers: ['first', 'missing'] });
  check('missing');
  await change({ headers: ['first', 'first'] });
  check('duplicateRequest');
  await change({ headers: [] });
  check('empty');
  await change({ headers: ['first', 'second'] });
  check('restore', 'First', 'Second');
  await change({ twin: 'first' });
  check('duplicateTarget');
  await change({ twin: 'other' });
  check('targetRecovery', 'First', 'Second');
  await change({ showSecond: false });
  check('retiredTarget');
  await change({ showSecond: true });
  check('rematerialized', 'First', 'Second');
  checks.identity = source === cell();
  if (name === 'self') {
    source.id = 'author-self';
    await settle();
    check('sourceIdChanged', 'First', 'Second');
  }
  source?.setAttribute('aria-labelledby', 'author-label');
  await settle();
  await change({ headers: [] });
  checks.authorPreserved = actual() === 'author-label';
  await dispose();
  await settle();
  checks.sourceRetired =
    !source.isConnected && source.getAttribute('aria-labelledby') === 'author-label';
  if (name === 'self') checks.authorSourceIdSurvives = source.id === 'author-self';
  host.remove();
  return checks;
}

test('ordered typed part groups: real four compiled Web hosts and actual Adapter', async (t) => {
  const component = createParts([], { 'base/part-group-browser': partGroupSource })(
    'base/part-group-browser'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const names = ['Root', 'Header', 'Cell'];
  for (const target of [...Object.keys(webEmitters), 'adapter']) {
    await t.test(target, async () => {
      const code =
        target === 'adapter'
          ? partGroupSource +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const result = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { group: code },
        traceOrderedPartGroup
      );
      assert.deepEqual(result.group, {
        initial: true,
        reorder: true,
        missing: true,
        duplicateRequest: true,
        empty: true,
        restore: true,
        duplicateTarget: true,
        targetRecovery: true,
        retiredTarget: true,
        rematerialized: true,
        identity: true,
        authorPreserved: true,
        sourceRetired: true,
      });
    });
  }
});

async function traceGroupReentry({ target, name }) {
  const api = window.consumer;
  const adapter = target === 'adapter';
  const createClasses = (mode) => {
    const component = (name) =>
      adapter ? api.AdaptToWebComponent(api[name], { register: false }) : api[name];
    const Root = component('Root'),
      BaseCell = component('Cell'),
      Header = component('Header');
    let first,
      cell,
      fired = false;
    const set = (node, values) =>
      adapter ? api.setElementProps(node, values) : node.setProps(values);
    class First extends Header {}
    class Third extends Header {}
    const observeId = (Base) =>
      class extends Base {
        static get observedAttributes() {
          return [...new Set([...(super.observedAttributes ?? []), 'id'])];
        }
        attributeChangedCallback(name, old, value) {
          // id is a test-only observation, not an Adapter input attribute.
          if ((Base.observedAttributes ?? []).includes(name))
            super.attributeChangedCallback?.(name, old, value);
          if (name !== 'id' || !value || fired) return;
          fired = true;
          if (mode === 'retire') first.remove();
          else set(cell, { headers: ['third', 'first'] });
        }
      };
    const Later = name === 'self' ? Header : observeId(Header);
    const Cell = name === 'self' ? observeId(BaseCell) : BaseCell;
    for (const [name, Ctor] of Object.entries({ Root, Cell, First, Later, Third })) {
      // Use a distinct constructor for each registration, including repeat modes.
      const tag = 'group-reentry-' + mode + '-' + name.toLowerCase();
      customElements.define(tag, class extends Ctor {});
    }
    const make = (name) =>
      document.createElement('group-reentry-' + mode + '-' + name.toLowerCase());
    const root = make('Root'),
      host = document.body.appendChild(root);
    cell = make('Cell');
    first = make('First');
    const second = make('Later'),
      third = make('Third');
    set(cell, { headers: [] });
    set(first, { name: 'first' });
    set(second, { name: 'second' });
    set(third, { name: 'third' });
    cell.textContent = 'Cell';
    first.textContent = 'First';
    second.textContent = 'Second';
    third.textContent = 'Third';
    root.append(cell, first, second, third);
    return { root, host, cell, first, second, third, set, fired: () => fired };
  };
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise(requestAnimationFrame);
  };
  const checks = {};
  for (const mode of ['retire', 'switch']) {
    const f = createClasses(mode);
    await settle();
    f.cell.setAttribute('aria-labelledby', 'author-label');
    await settle();
    f.set(f.cell, { headers: ['first', 'second'] });
    const immediate = f.cell.getAttribute('aria-labelledby');
    await settle();
    checks[mode + 'Fired'] = f.fired();
    if (mode === 'retire') {
      checks.retireImmediate = immediate === 'author-label';
      checks.retireSettled = f.cell.getAttribute('aria-labelledby') === 'author-label';
      f.root.append(f.first);
      await settle();
      checks.retireRestored =
        !!f.first.id &&
        !!f.second.id &&
        f.cell.getAttribute('aria-labelledby') ===
          'author-label ' +
            f.first.id +
            ' ' +
            f.second.id +
            (name === 'self' ? ' ' + f.cell.id : '');
    } else {
      const current =
        'author-label ' + f.third.id + ' ' + f.first.id + (name === 'self' ? ' ' + f.cell.id : '');
      checks.switchCurrent =
        !!f.third.id && !!f.first.id && f.cell.getAttribute('aria-labelledby') === current;
      f.set(f.second, { name: 'obsolete' });
      await settle();
      checks.switchObsolete = f.cell.getAttribute('aria-labelledby') === current;
    }
    f.root.remove();
    await settle();
    checks[mode + 'Terminal'] = f.cell.getAttribute('aria-labelledby') === 'author-label';
  }
  return checks;
}

test('ordered groups cannot publish a superseded relation from a later generated ID reaction', async (t) => {
  const component = createParts([], { 'base/part-group-reentry-browser': partGroupSource })(
    'base/part-group-reentry-browser'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of ['web-components', 'adapter']) {
    const names = ['Root', 'Header', 'Cell'];
    const code =
      target === 'adapter'
        ? partGroupSource +
          "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
        : webEmitters[target](component);
    await t.test(target, async () => {
      const result = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { group: code },
        traceGroupReentry
      );
      assert.deepEqual(result.group, {
        retireFired: true,
        retireImmediate: true,
        retireSettled: true,
        retireRestored: true,
        retireTerminal: true,
        switchFired: true,
        switchCurrent: true,
        switchObsolete: true,
        switchTerminal: true,
      });
    });
  }
});

test('an ordered group rejects a duplicate logical owner even before connection, without changing single-key behavior', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents:
        "export {PartDomain, createAccessiblePartRelations} from '@proto.ui/compiler/support/anatomy';",
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'relations',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(() => {
    const { PartDomain, createAccessiblePartRelations } = window.relations;
    const domain = new PartDomain();
    const make = (key, connected = true) => {
      const element = document.createElement('span'),
        life = new AbortController(),
        owner = createAccessiblePartRelations();
      if (connected) document.body.append(element);
      owner.sync(key, []);
      owner.join('table', domain);
      owner.attach({ family: 'table', role: 'headerCell' }, element, life.signal);
      return { element, life };
    };
    const source = document.body.appendChild(document.createElement('div'));
    const first = make('a'),
      second = make('b');
    const sourceLife = new AbortController(),
      follower = createAccessiblePartRelations();
    follower.sync(undefined, [
      {
        kind: 'partGroup',
        family: 'table',
        role: 'headerCell',
        attribute: 'aria-labelledby',
        targetKeys: ['a', 'b'],
        mode: 'append',
      },
      {
        kind: 'part',
        family: 'table',
        role: 'headerCell',
        attribute: 'aria-describedby',
        targetKey: 'a',
        mode: 'append',
      },
    ]);
    follower.join('table', domain);
    follower.attach(undefined, source, sourceLife.signal);
    const ids = first.element.id + ' ' + second.element.id;
    const valid = source.getAttribute('aria-labelledby') === ids;
    const duplicate = make('a', false);
    const withdrew = source.getAttribute('aria-labelledby') === null;
    const single = source.getAttribute('aria-describedby') === first.element.id;
    duplicate.life.abort();
    const restored = source.getAttribute('aria-labelledby') === ids;
    sourceLife.abort();
    first.life.abort();
    second.life.abort();
    return {
      valid,
      withdrew,
      single,
      restored,
      terminal: !source.hasAttribute('aria-labelledby') && !source.hasAttribute('aria-describedby'),
    };
  });
  assert.deepEqual(result, {
    valid: true,
    withdrew: true,
    single: true,
    restored: true,
    terminal: true,
  });
});

const selfSource = partGroupSource.replace(
  'keys:props.headers',
  'keys:props.headers,includeSelf:true'
);
test('ordered label group includes current source last in every actual Web host', async (t) => {
  const component = createParts([], { 'base/part-group-self-browser': selfSource })(
    'base/part-group-self-browser'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const names = ['Root', 'Header', 'Cell'];
  for (const target of [...Object.keys(webEmitters), 'adapter'])
    await t.test(target, async () => {
      const code =
        target === 'adapter'
          ? selfSource +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const result = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { self: code },
        traceOrderedPartGroup
      );
      assert.deepEqual(result.self, {
        initial: true,
        reorder: true,
        missing: true,
        duplicateRequest: true,
        empty: true,
        restore: true,
        duplicateTarget: true,
        targetRecovery: true,
        retiredTarget: true,
        rematerialized: true,
        identity: true,
        sourceIdChanged: true,
        authorPreserved: true,
        sourceRetired: true,
        authorSourceIdSurvives: true,
      });
    });
});
test('self generated ID reactions cannot publish stale header groups', async (t) => {
  const component = createParts([], { 'base/part-group-self-reentry': selfSource })(
    'base/part-group-self-reentry'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of ['web-components', 'adapter'])
    await t.test(target, async () => {
      const names = ['Root', 'Header', 'Cell'];
      const code =
        target === 'adapter'
          ? selfSource +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const result = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { self: code },
        traceGroupReentry
      );
      assert.deepEqual(result.self, {
        retireFired: true,
        retireImmediate: true,
        retireSettled: true,
        retireRestored: true,
        retireTerminal: true,
        switchFired: true,
        switchCurrent: true,
        switchObsolete: true,
        switchTerminal: true,
      });
    });
});

test('a keyed header cannot name itself as both a header target and the group source', async (t) => {
  const source = partGroupSource
    .replace(
      "const props=def.props.define({name:{type:'string',default:'first'}});",
      "const props=def.props.define({name:{type:'string',default:'first'},headers:{type:'string-list',default:[]}});"
    )
    .replace(
      'asAccessible().part(FAMILY,{key:props.name});',
      "asAccessible().part(FAMILY,{key:props.name});asAccessible().relation('labelledBy',{target:{kind:'partGroup',family:FAMILY,role:'headerCell',keys:props.headers,includeSelf:true}});"
    );
  const component = createParts([], { 'base/self-duplicate-source': source })(
    'base/self-duplicate-source'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  async function trace({ target }) {
    const api = window.consumer,
      adapter = target === 'adapter';
    const parts = { Root: api.Root, Header: api.Header };
    for (const [name, p] of Object.entries(parts))
      if (adapter)
        parts[name] = api.AdaptToWebComponent(p, {
          registerAs: 'self-duplicate-' + name.toLowerCase(),
        });
      else customElements.define('self-duplicate-' + name.toLowerCase(), p);
    const root = new parts.Root(),
      a = new parts.Header(),
      b = new parts.Header();
    const set = (el, prop) => (adapter ? api.setElementProps(el, prop) : el.setProps(prop));
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise(requestAnimationFrame);
    };
    set(a, { name: 'a', headers: ['b'] });
    set(b, { name: 'b', headers: [] });
    a.textContent = 'Source';
    b.textContent = 'Other';
    root.append(a, b);
    document.body.append(root);
    await settle();
    const rel = () => a.getAttribute('aria-labelledby'),
      expected = () => b.id + ' ' + a.id;
    const before = !!a.id && !!b.id && rel() === expected();
    set(a, { name: 'a', headers: ['b', 'a'] });
    await settle();
    const repeatedSelf = rel() === null;
    set(a, { name: 'a', headers: ['b'] });
    await settle();
    const after = rel() === expected();
    set(a, { name: 'a', headers: [] });
    await settle();
    const empty = rel() === null;
    root.remove();
    await settle();
    return { before, repeatedSelf, after, empty };
  }
  for (const target of ['web-components', 'adapter'])
    await t.test(target, async () => {
      const code =
        target === 'adapter'
          ? source +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const names = ['Root', 'Header'];
      const r = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { duplicate: code },
        trace
      );
      assert.deepEqual(r.duplicate, { before: true, repeatedSelf: true, after: true, empty: true });
    });
});

test('the ordered label includes actual Cell content in the Chromium accessibility tree', async (t) => {
  const source = selfSource
    .replace('root:{},headerCell:{},cell:{}', 'root:{},row:{},headerCell:{},cell:{}')
    .replace('root:{min:1,max:1},headerCell', 'root:{min:1,max:1},row:{min:1,max:1},headerCell')
    .replace(
      "{kind:'contains',parent:'root',child:'headerCell'},",
      "{kind:'contains',parent:'root',child:'row'}, {kind:'contains',parent:'row',child:'headerCell'},"
    )
    .replace(
      "{kind:'contains',parent:'root',child:'cell'},",
      "{kind:'contains',parent:'row',child:'cell'},"
    )
    .replace(
      'export const Header=definePrototype',
      "export const Row=definePrototype({name:'part-group-name-row',setup(def){def.anatomy.claim(FAMILY,{role:'row'});asAccessible().role('row');return r=>r.el('div',{},[r.slot()]);}}); export const Header=definePrototype"
    )
    .replace(
      "r.child(Header,{key:'h',props:{}}),",
      "r.child(Row,{key:'row',props:{}}), r.child(Header,{key:'h',props:{}}),"
    );
  const component = createParts([], { 'base/part-group-self-name': source })(
    'base/part-group-self-name'
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  async function trace({ target }) {
    const api = window.consumer,
      adapter = target === 'adapter',
      parts = { Root: api.Root, Row: api.Row, Header: api.Header, Cell: api.Cell };
    for (const [name, p] of Object.entries(parts)) {
      const tag = 'group-self-name-' + name.toLowerCase();
      if (adapter) parts[name] = api.AdaptToWebComponent(p, { registerAs: tag });
      else customElements.define(tag, p);
    }
    const root = new parts.Root(),
      row = new parts.Row(),
      a = new parts.Header(),
      b = new parts.Header(),
      cell = new parts.Cell();
    const set = (el, props) => (adapter ? api.setElementProps(el, props) : el.setProps(props));
    set(a, { name: 'first' });
    set(b, { name: 'second' });
    set(cell, { headers: ['second', 'first'] });
    a.textContent = 'Alpha';
    b.textContent = 'Beta';
    cell.textContent = 'Value 42';
    row.append(a, b, cell);
    root.append(row);
    document.body.append(root);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise(requestAnimationFrame);
    const el = document.querySelector('[role=cell]');
    return {
      ordered:
        el.getAttribute('aria-labelledby') ===
        [...document.querySelectorAll('[role=columnheader]')]
          .reverse()
          .map((x) => x.id)
          .concat(el.id)
          .join(' '),
      content: el.textContent,
    };
  }
  for (const target of ['web-components', 'adapter'])
    await t.test(target, async () => {
      const names = ['Root', 'Row', 'Header', 'Cell'];
      const code =
        target === 'adapter'
          ? source +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const result = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { name: code },
        trace,
        {
          exercise: async (page) => {
            const cdp = await page.context().newCDPSession(page);
            await cdp.send('Accessibility.enable');
            const { nodes } = await cdp.send('Accessibility.getFullAXTree');
            assert.deepEqual(
              nodes.filter((n) => n.role?.value === 'cell' && !n.ignored).map((n) => n.name?.value),
              ['Beta Alpha Value 42']
            );
          },
        }
      );
      assert.deepEqual(result.name, { ordered: true, content: 'Value 42' });
    });
});
