// A custom element whose root adds nothing to it is that root, as it is with the runtime Adapter.
import assert from 'node:assert/strict';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { analyzeComponent } from '../src/middle.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const project = path.join(repoRoot, 'tsconfig.json');
const entry = path.join(import.meta.dirname, 'wc-host-root.proto.ts');
const part = (file) => path.join(repoRoot, `packages/prototypes/${file}.proto.ts`);

// The name of each view tells what stands for its root.
const roots = {
  divSlot: "r.el('div', {}, [r.slot()])",
  spanSlot: "r.el('span', {}, [r.slot()])",
  emptyDiv: "r.el('div')",
  styled: "r.el('div', { style: tw('flex') }, [r.slot()])",
  tabbable: "r.el('div', { tabIndex: 0 }, [r.slot()])",
  disabled: "r.el('div', { disabled: true }, [r.slot()])",
  section: "r.el('section', {}, [r.slot()])",
  ownNodes: "r.el('div', {}, [r.el('i'), r.slot()])",
};
const source = `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  ${Object.entries(roots)
    .map(
      ([name, view]) => `export const ${name} = definePrototype({
        name: 'x-${name.toLowerCase()}',
        setup() { return (r) => ${view}; },
      });`
    )
    .join('\n')}
  // Every public event has the name of a DOM event that the root listens to.
  export const echo = definePrototype({
    name: 'x-echo',
    setup(def) {
      const log = def.state.define<string>('log', { initialize: () => '' });
      def.expose.state('log', log);
      const click = def.expose.event<void>('click');
      const keydown = def.expose.event<void>('keydown');
      const pointerdown = def.expose.event<void>('pointerdown');
      def.event.on('press.commit', def.action('commit', (run) => {
        run.set(log, run.get(log) + 'C');
        run.emit(click, undefined);
      }));
      def.event.on('key.down', def.action('key', (run) => {
        run.set(log, run.get(log) + 'K');
        run.emit(keydown, undefined);
      }));
      def.event.on('pointer.down', def.action('pointer', (run) => {
        run.set(log, run.get(log) + 'P');
        run.emit(pointerdown, undefined);
      }));
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`;

const parts = {
  ...Object.fromEntries([...Object.keys(roots), 'echo'].map((name) => [name, [entry, name]])),
  button: [part('shadcn/src/button/button'), 'default'],
  text: [part('shadcn/src/text/root'), 'default'],
  separator: [part('base/src/separator/root'), 'default'],
};
const facts = {};
let browser, page;
// A component that hears its own event commits again without end.
const limit = { timeout: 120_000 };

before(async () => {
  const program = createProtoProgram({
    rootNames: [...new Set(Object.values(parts).map(([file]) => file))],
    project,
    sourceOverrides: { [entry]: source },
  });
  const compiled = {};
  for (const [name, [fileName, exportName]] of Object.entries(parts)) {
    const result = produceComponentIR(program, { fileName, exportName, publicName: 'Part' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const { component } = result;
    facts[name] = analyzeComponent(component, 'web-components').bodies.get(component.id).hostRoot;
    compiled[name] = emitWebComponents(component);
  }
  const names = Object.keys(parts);
  const bundle = await build({
    absWorkingDir: repoRoot,
    tsconfig: project,
    stdin: {
      contents: `
        import { AdaptToWebComponent } from './packages/adapters/web-component/src/index.ts';
        ${names
          .map((name, i) => {
            const [file, exportName] = parts[name];
            return `import { ${exportName} as proto${i} } from ${JSON.stringify(file)};
              import { Part as Part${i} } from 'compiled:${name}';
              AdaptToWebComponent({ ...proto${i}, name: 'runtime-${name.toLowerCase()}' });
              customElements.define('compiled-${name.toLowerCase()}', Part${i});`;
          })
          .join('\n')}`,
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
          builder.onResolve({ filter: /wc-host-root\.proto\.ts$/ }, () => ({ path: entry }));
          builder.onLoad({ filter: /wc-host-root\.proto\.ts$/ }, () => ({
            contents: source,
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
  await page.setContent('<style>body { font: 16px/24px sans-serif }</style><main></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    window.settle = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    window.mount = async (html) => {
      document.querySelector('main').innerHTML = html;
      await window.settle();
      return document.querySelector('main').firstElementChild;
    };
  });
});
after(() => browser?.close());

test('the Adapter and the compiler agree on which root is the custom element', limit, async () => {
  const drawn = (kind) =>
    page.evaluate(
      async ([kind, names]) => {
        const out = {};
        for (const name of names) {
          const el = await window.mount(
            `<${kind}-${name.toLowerCase()}></${kind}-${name.toLowerCase()}>`
          );
          out[name] = el.firstElementChild?.localName ?? null;
        }
        return out;
      },
      [kind, Object.keys(roots)]
    );
  const expected = {
    divSlot: null,
    spanSlot: null,
    styled: 'div',
    tabbable: 'div',
    disabled: 'div',
    section: 'section',
  };
  assert.deepEqual(await drawn('runtime'), { ...expected, emptyDiv: null, ownNodes: 'i' });
  // The compiled element still draws a root around nodes of its own, and an empty one on which
  // nothing could be set. The separator below is empty and has a role.
  assert.deepEqual(await drawn('compiled'), { ...expected, emptyDiv: 'div', ownNodes: 'div' });
  assert.deepEqual(
    Object.entries(expected).map(([name]) => [name, facts[name]]),
    Object.entries(expected).map(([name, tag]) => [name, tag === null])
  );
  assert.deepEqual([facts.emptyDiv, facts.ownNodes, facts.separator], [false, false, true]);

  // An element is inline until something says otherwise. The Adapter makes a root a block.
  const box = (kind) =>
    page.evaluate(async (kind) => {
      const out = {};
      for (const name of ['text', 'separator', 'button']) {
        const el = await window.mount(`<${kind}-${name}>Text</${kind}-${name}>`);
        if (name === 'separator') el.replaceChildren();
        const { width, height } = el.getBoundingClientRect();
        out[name] = [getComputedStyle(el).display, width, height];
      }
      return out;
    }, kind);
  const runtime = await box('runtime');
  assert.equal(runtime.text[0], 'block');
  assert.deepEqual(await box('compiled'), runtime);
});

test(
  'a retired view returns the element to its caller, and a new one takes it again',
  limit,
  async () => {
    const seen = await page.evaluate(async () => {
      const el = await window.mount(
        '<compiled-button class="mine relative" id="b" role="link" tabindex="5" aria-disabled="mixed" title="t" style="color: red; width: 90px">Go</compiled-button>'
      );
      el.styleProjection = () => ({ width: '120px', opacity: '0.5' });
      await window.settle();
      const main = el.parentNode;
      const read = () => ({
        class: el.className,
        facts: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])),
      });
      let clicks = 0;
      el.addEventListener('click', (e) => (clicks += e instanceof CustomEvent ? 1 : 0));
      const press = () => {
        clicks = 0;
        el.click();
        return clicks;
      };
      const held = read();
      const out = { held, committed: press() };
      // Moved within one task: the same view, so nothing may be withdrawn or doubled.
      const other = main.appendChild(document.createElement('section'));
      other.append(el);
      out.moved = read();
      await window.settle();
      out.movedLater = read();
      out.movedCommits = press();
      el.remove();
      await window.settle();
      out.retired = read();
      out.retiredCommits = press();
      main.append(el);
      await window.settle();
      out.again = read();
      out.againCommits = press();
      el.focus();
      out.focused = document.activeElement === el;
      return out;
    });
    const own = {
      class: 'mine relative',
      id: 'b',
      role: 'link',
      tabindex: '5',
      'aria-disabled': 'mixed',
      title: 't',
      style: 'color: red; width: 90px;',
    };
    assert.deepEqual(seen.retired.facts, own);
    assert.equal(seen.retiredCommits, 0);
    const { held } = seen;
    assert.equal(held.facts.role, 'button');
    assert.equal(held.facts.tabindex, '0');
    assert.equal(held.facts['aria-disabled'], 'false');
    assert.equal(held.facts.title, 't');
    assert.equal(held.facts.style, 'color: red; width: 120px; opacity: 0.5;');
    assert.ok(held.class.startsWith('mine relative ') && held.class.includes('inline-flex'));
    for (const later of ['moved', 'movedLater', 'again'])
      assert.deepEqual(seen[later], held, later);
    assert.deepEqual([seen.committed, seen.movedCommits, seen.againCommits], [1, 1, 1]);
    assert.equal(seen.focused, true);
  }
);

test(
  'a component does not take its own events, or those of its content, as input',
  limit,
  async () => {
    await page.evaluate(async () => {
      window.outer = await window.mount(
        '<compiled-echo tabindex="0">outer <compiled-echo tabindex="0">inner</compiled-echo></compiled-echo>'
      );
      window.inner = window.outer.querySelector('compiled-echo');
      window.heard = [];
      for (const type of ['click', 'keydown', 'pointerdown'])
        window.outer.addEventListener(type, (e) =>
          window.heard.push(`${e instanceof CustomEvent ? 'public' : 'dom'} ${type}`)
        );
    });
    const after = async (act) => {
      const before = await page.evaluate(() => {
        window.heard.length = 0;
        return [window.outer.log, window.inner.log];
      });
      await act();
      return page.evaluate(
        (before) => ({
          outer: window.outer.log.slice(before[0].length),
          inner: window.inner.log.slice(before[1].length),
          heard: window.heard,
        }),
        before
      );
    };
    const one = (type) => [`public ${type}`, `dom ${type}`];

    assert.deepEqual(await after(() => page.evaluate(() => window.outer.click())), {
      outer: 'C',
      inner: '',
      heard: one('click'),
    });
    await page.evaluate(() => window.outer.focus());
    const enter = await after(() => page.keyboard.press('Enter'));
    assert.equal(enter.outer, 'KC');
    assert.deepEqual(enter.heard, [...one('keydown'), 'public click']);
    const pointer = await after(() => page.mouse.click(12, 20));
    assert.equal(pointer.outer, 'PC');
    assert.deepEqual(pointer.heard, [...one('pointerdown'), 'public click', 'dom click']);

    // Only the public event of the inner component reaches the outer one here.
    const nested = await after(() =>
      page.evaluate(() =>
        window.inner.dispatchEvent(new CustomEvent('click', { detail: null, bubbles: true }))
      )
    );
    assert.deepEqual(nested, { outer: '', inner: '', heard: ['public click'] });
  }
);
