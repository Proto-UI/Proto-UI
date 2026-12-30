// Official parts on the Web Components target, in real Chromium: an adopted element builds its
// DOM and its events in the document it now lives in, a move keeps one view and one listener
// set, the public property and event surface answers on the element, and a disconnect that is
// superseded inside one task retires nothing.
import assert from 'node:assert/strict';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const project = path.join(repoRoot, 'tsconfig.json');
const part = (file) => path.join(repoRoot, `packages/prototypes/${file}.proto.ts`);

// The switch carries state, a controlled input, a public event, a public action and an input
// that shares a platform name. The others widen the member and realm checks.
const parts = {
  switch: part('base/src/switch/root'),
  button: part('base/src/button/button'),
  input: part('base/src/input/root'),
  toggle: part('base/src/toggle/toggle'),
  separator: part('base/src/separator/root'),
  text: part('base/src/text/root'),
  'shadcn-button': part('shadcn/src/button/button'),
  'brutalist-toggle': part('brutalist/src/toggle/toggle'),
  'duostrap-separator': part('duostrap/src/separator/root'),
  'liquid-glass-button': part('liquid-glass/src/button/button'),
};
const limit = { timeout: 120_000 };
let browser, page;

before(async () => {
  const compiled = {};
  for (const [name, fileName] of Object.entries(parts)) {
    // One program per part: a part that does not compile may not hide another one.
    const program = createProtoProgram({ rootNames: [fileName], project });
    const result = produceComponentIR(program, { fileName, publicName: 'Part' });
    assert.equal(result.status, 'produced', `${name}: ${JSON.stringify(result.diagnostics)}`);
    compiled[name] = emitWebComponents(result.component);
  }
  const names = Object.keys(parts);
  const bundle = await build({
    absWorkingDir: repoRoot,
    tsconfig: project,
    stdin: {
      contents: names
        .map(
          (name, i) =>
            `import { Part as Part${i} } from 'compiled:${name}';\n` +
            `customElements.define('pui-${name}', Part${i});`
        )
        .join('\n'),
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'parts',
        setup(builder) {
          builder.onResolve({ filter: /^compiled:/ }, ({ path: id }) => ({
            path: id.slice('compiled:'.length),
            namespace: 'compiled',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'compiled' }, ({ path: name }) => ({
            contents: compiled[name],
            loader: 'ts',
            resolveDir: import.meta.dirname,
          }));
        },
      },
    ],
  });
  browser = await chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'],
  });
  page = await browser.newPage();
  await page.setContent(
    '<style>body { font: 16px/24px sans-serif } main > * { display: inline-block; min-width: 40px; min-height: 20px }</style><main></main>'
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    window.settle = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    window.mount = async (html) => {
      const main = document.querySelector('main');
      main.insertAdjacentHTML('beforeend', html);
      await window.settle();
      return main.lastElementChild;
    };
    window.walk = (root) => {
      const out = [];
      for (const node of root.childNodes) out.push(node, ...window.walk(node));
      return out;
    };
  });
});
after(() => browser?.close());

test('no official part shadows a platform member of the custom element', limit, async () => {
  const seen = await page.evaluate(async (names) => {
    const lifecycle = new Set([
      'constructor',
      'connectedCallback',
      'disconnectedCallback',
      'adoptedCallback',
      'attributeChangedCallback',
      'connectedMoveCallback',
    ]);
    const platform = new Set();
    for (let proto = HTMLElement.prototype; proto; proto = Object.getPrototypeOf(proto))
      for (const key of Object.getOwnPropertyNames(proto)) platform.add(key);
    const out = {};
    for (const name of names) {
      const el = await window.mount(`<pui-${name}></pui-${name}>`);
      const own = Object.getOwnPropertyNames(Object.getPrototypeOf(el));
      out[name] = {
        shadowed: own.filter((key) => platform.has(key) && !lifecycle.has(key)),
        // The platform keeps reflecting its own attributes on every part.
        reflects: {
          title: (el.title = 't', el.getAttribute('title') === 't'),
          id: (el.id = 'i', el.getAttribute('id') === 'i'),
          slot: (el.slot = 's', el.getAttribute('slot') === 's'),
          hidden: (el.hidden = true, el.hidden === true && el.hasAttribute('hidden')),
          draggable: typeof el.draggable === 'boolean',
          classList: el.classList instanceof DOMTokenList,
          style: el.style instanceof CSSStyleDeclaration,
          click: typeof el.click === 'function',
        },
      };
      el.remove();
      await window.settle();
    }
    return out;
  }, Object.keys(parts));
  for (const [name, facts] of Object.entries(seen)) {
    assert.deepEqual(facts.shadowed, [], `${name} shadows a platform member`);
    for (const [key, ok] of Object.entries(facts.reflects)) assert.ok(ok, `${name} ${key}`);
  }
});

test('an official switch answers its public props, events and actions on the element', limit, async () => {
  const seen = await page.evaluate(async () => {
    const el = await window.mount('<pui-switch></pui-switch>');
    const events = [];
    el.addEventListener('checkedChange', (event) =>
      events.push({
        detail: event.detail,
        bubbles: event.bubbles,
        cancelable: event.cancelable,
        custom: event instanceof CustomEvent,
      })
    );
    const press = async () => {
      const before = events.length;
      el.click();
      await window.settle();
      return events.slice(before);
    };
    const out = {
      initial: { checked: el.checked, disabled: el.disabled, percentage: el.percentage },
      uncontrolled: await press(),
      afterUncontrolled: el.checked,
    };
    // A property write makes the input controlled: the state follows the prop and a press only
    // requests the next value.
    el.checked = false;
    await window.settle();
    out.controlled = { checked: el.checked, press: await press(), still: el.checked };
    // Withdrawing the input through setProps keeps the state and lets the next press commit.
    el.setProps({});
    await window.settle();
    out.withdrawn = { checked: el.checked, press: await press(), after: el.checked };
    // A disabled input refuses the press, and setProps restores it.
    el.disabled = true;
    await window.settle();
    out.disabled = { press: await press(), checked: el.checked };
    el.setProps({ disabled: false });
    await window.settle();
    out.enabled = { press: await press(), checked: el.checked };
    // The input that shares a platform name travels through setProps alone.
    out.platform = { before: el.draggable };
    el.setProps({ draggable: true });
    await window.settle();
    out.platform.afterSetProps = el.draggable;
    el.setAttribute('draggable', 'true');
    out.platform.afterAttribute = el.draggable;
    // A public action runs on the element: toggle the uncontrolled switch on first, so reset
    // must restore the default instead of passing on an already-default value.
    el.click();
    await window.settle();
    out.beforeReset = { checked: el.checked, percentage: el.percentage };
    el.reset();
    await window.settle();
    out.reset = { checked: el.checked, percentage: el.percentage };
    el.remove();
    await window.settle();
    return out;
  });
  const event = (checked) => [
    { detail: { checked }, bubbles: true, cancelable: true, custom: true },
  ];
  assert.deepEqual(seen.initial, { checked: false, disabled: false, percentage: 0 });
  assert.deepEqual(seen.uncontrolled, event(true));
  assert.equal(seen.afterUncontrolled, true);
  assert.deepEqual(seen.controlled, { checked: false, press: event(true), still: false });
  assert.deepEqual(seen.withdrawn, { checked: false, press: event(true), after: true });
  assert.deepEqual(seen.disabled, { press: [], checked: true });
  assert.deepEqual(seen.enabled, { press: event(false), checked: false });
  assert.deepEqual(seen.platform, {
    before: false,
    afterSetProps: false,
    afterAttribute: true,
  });
  assert.deepEqual(seen.beforeReset, { checked: true, percentage: 100 });
  assert.deepEqual(seen.reset, { checked: false, percentage: 0 });
});

test('an adopted official part builds its nodes and its events in the document it now lives in', limit, async () => {
  const seen = await page.evaluate(async (names) => {
    const el = await window.mount('<pui-switch></pui-switch>');
    const events = [];
    el.addEventListener('checkedChange', (event) => events.push(event));
    el.click();
    await window.settle();
    const out = { before: el.checked };
    const frame = document.createElement('iframe');
    document.body.append(frame);
    await new Promise((done) =>
      frame.contentDocument?.readyState === 'complete' ? done() : (frame.onload = done)
    );
    const doc2 = frame.contentDocument;
    const win2 = frame.contentWindow;
    doc2.adoptNode(el);
    doc2.body.append(el);
    await window.settle();
    out.adopted = {
      owner: el.ownerDocument === doc2,
      connected: el.isConnected,
      checked: el.checked,
      nodes: window.walk(el).every((node) => node.ownerDocument === doc2),
    };
    // A press in the new realm commits and publishes an event of that realm.
    el.click();
    await window.settle();
    const adopted = events.at(-1);
    out.adoptedEvent = {
      detail: adopted.detail,
      newRealm: adopted instanceof win2.CustomEvent,
      oldRealm: adopted instanceof window.CustomEvent,
    };
    out.afterAdoptedPress = el.checked;
    // Retiring the view and connecting again inside the new realm rebuilds it there.
    el.remove();
    await window.settle();
    doc2.body.append(el);
    await window.settle();
    out.rebuilt = { checked: el.checked };
    el.click();
    await window.settle();
    const rebuilt = events.at(-1);
    out.rebuiltEvent = {
      detail: rebuilt.detail,
      newRealm: rebuilt instanceof win2.CustomEvent,
      oldRealm: rebuilt instanceof window.CustomEvent,
    };
    out.afterRebuiltPress = el.checked;
    el.remove();
    await window.settle();
    // Every part that owns nodes rebuilds them in the realm it now lives in.
    out.parts = {};
    for (const name of names) {
      const node = await window.mount(`<pui-${name}></pui-${name}>`);
      doc2.adoptNode(node);
      doc2.body.append(node);
      await window.settle();
      const adoptedNodes = window.walk(node);
      node.remove();
      await window.settle();
      doc2.body.append(node);
      await window.settle();
      const nodes = window.walk(node);
      out.parts[name] = {
        adopted: adoptedNodes.every((inner) => inner.ownerDocument === doc2),
        count: nodes.length,
        allNewRealm: nodes.every((inner) => inner instanceof win2.Node),
        noneOldRealm: nodes.every((inner) => !(inner instanceof window.Node)),
        owner: nodes.every((inner) => inner.ownerDocument === doc2),
      };
      node.remove();
      await window.settle();
    }
    frame.remove();
    return out;
  }, Object.keys(parts));
  assert.equal(seen.before, true);
  assert.deepEqual(seen.adopted, { owner: true, connected: true, checked: true, nodes: true });
  assert.deepEqual(seen.adoptedEvent, {
    detail: { checked: false },
    newRealm: true,
    oldRealm: false,
  });
  assert.equal(seen.afterAdoptedPress, false);
  assert.deepEqual(seen.rebuilt, { checked: false });
  assert.deepEqual(seen.rebuiltEvent, {
    detail: { checked: true },
    newRealm: true,
    oldRealm: false,
  });
  assert.equal(seen.afterRebuiltPress, true);
  const owning = Object.entries(seen.parts).filter(([, facts]) => facts.count > 0);
  assert.ok(owning.length > 0, 'at least one part owns nodes in the new realm');
  for (const [name, facts] of Object.entries(seen.parts)) {
    assert.equal(facts.adopted, true, `${name} keeps its adopted nodes in the new document`);
    if (facts.count === 0) continue;
    assert.deepEqual(
      { allNewRealm: facts.allNewRealm, noneOldRealm: facts.noneOldRealm, owner: facts.owner },
      { allNewRealm: true, noneOldRealm: true, owner: true },
      `${name} rebuilds its nodes in the new realm`
    );
  }
});

test('a moved official part keeps one view, one listener set and one pending patch', limit, async () => {
  const seen = await page.evaluate(async () => {
    const main = document.querySelector('main');
    const el = await window.mount('<pui-switch></pui-switch>');
    // The switch root is the custom element itself, so it owns no nodes; the input owns the
    // native input child that proves the rendered subtree survives a move.
    const owned = await window.mount('<pui-input></pui-input>');
    const sibling = await window.mount('<pui-button></pui-button>');
    const events = [];
    el.addEventListener('checkedChange', (event) => events.push(event.detail));
    el.click();
    await window.settle();
    const nodes = window.walk(owned);
    const sameNodes = (root, before) => {
      const now = window.walk(root);
      return now.length === before.length && now.every((node, at) => node === before[at]);
    };
    let mutations = 0;
    const observer = new MutationObserver((records) => (mutations += records.length));
    observer.observe(el, { childList: true, subtree: true, attributes: true });
    observer.observe(owned, { childList: true, subtree: true, attributes: true });
    const out = {
      committed: events.length,
      checked: el.checked,
      initialNodes: nodes.length,
      initialElements: nodes.filter((node) => node.nodeType === Node.ELEMENT_NODE).length,
    };
    // One task: the elements move behind their sibling.
    main.append(el, owned);
    out.movedSameTurn = { mutations: mutations + observer.takeRecords().length };
    await window.settle();
    out.moved = {
      mutations: mutations + observer.takeRecords().length,
      nodes: window.walk(owned).length,
      identity: sameNodes(owned, nodes),
      checked: el.checked,
    };
    el.click();
    await window.settle();
    out.movedPress = { events: events.length, detail: events.at(-1), checked: el.checked };
    // A press, then a disconnect and a reconnect inside the same task.
    const beforeReentry = events.length;
    el.click();
    main.append(sibling);
    el.remove();
    owned.remove();
    main.append(el, owned);
    await window.settle();
    out.reentry = { events: events.length - beforeReentry, checked: el.checked };
    const beforeReentryPress = events.length;
    el.click();
    await window.settle();
    out.reentryPress = {
      events: events.length - beforeReentryPress,
      detail: events.at(-1),
      nodes: window.walk(owned).length,
      identity: sameNodes(owned, nodes),
    };
    // A disconnect that a later disconnect in the same task supersedes retires nothing.
    el.remove();
    owned.remove();
    main.append(el, owned);
    el.remove();
    owned.remove();
    main.append(el, owned);
    await window.settle();
    const beforeSuperseded = events.length;
    el.click();
    await window.settle();
    out.superseded = {
      events: events.length - beforeSuperseded,
      detail: events.at(-1),
      nodes: window.walk(owned).length,
      identity: sameNodes(owned, nodes),
    };
    observer.disconnect();
    // A retired element serves no press, and connecting it again opens a new view.
    el.remove();
    owned.remove();
    await window.settle();
    const beforeRetired = events.length;
    el.click();
    await window.settle();
    out.retired = { events: events.length - beforeRetired };
    main.append(el, owned);
    await window.settle();
    const beforeAgain = events.length;
    el.click();
    await window.settle();
    out.again = { events: events.length - beforeAgain, detail: events.at(-1), checked: el.checked };
    el.remove();
    owned.remove();
    sibling.remove();
    await window.settle();
    return out;
  });
  assert.ok(seen.initialNodes > 0, 'the moved part owns DOM nodes');
  assert.ok(seen.initialElements > 0, 'the moved part owns rendered element nodes');
  assert.deepEqual(seen.committed, 1);
  assert.equal(seen.checked, true);
  assert.deepEqual(seen.movedSameTurn, { mutations: 0 });
  assert.deepEqual(seen.moved, {
    mutations: 0,
    nodes: seen.initialNodes,
    identity: true,
    checked: true,
  });
  assert.deepEqual(seen.movedPress, { events: 2, detail: { checked: false }, checked: false });
  assert.deepEqual(seen.reentry, { events: 1, checked: true });
  assert.deepEqual(seen.reentryPress, {
    events: 1,
    detail: { checked: false },
    nodes: seen.initialNodes,
    identity: true,
  });
  assert.deepEqual(seen.superseded, {
    events: 1,
    detail: { checked: true },
    nodes: seen.initialNodes,
    identity: true,
  });
  assert.deepEqual(seen.retired, { events: 0 });
  // Retirement dropped the state, so the new view starts from the default again.
  assert.deepEqual(seen.again, { events: 1, detail: { checked: true }, checked: true });
});
