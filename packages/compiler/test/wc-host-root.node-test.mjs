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
  import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';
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
  });
  export const panel = definePrototype({
    name: 'x-panel',
    setup(def) {
      const closed = def.state.define<boolean>('closed', { initialize: () => true });
      asAccessible().state('hidden', closed);
      def.expose.action('toggle', def.action('toggle', (run) => {
        run.set(closed, !run.get(closed));
      }));
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`;

const parts = {
  ...Object.fromEntries(
    [...Object.keys(roots), 'echo', 'panel'].map((name) => [name, [entry, name]])
  ),
  button: [part('shadcn/src/button/button'), 'default'],
  tokens: [part('shadcn/src/button/button'), 'default'],
  text: [part('shadcn/src/text/root'), 'default'],
  separator: [part('base/src/separator/root'), 'default'],
  thumb: [part('base/src/switch/thumb'), 'default'],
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
    compiled[name] = emitWebComponents(
      component,
      name === 'tokens' ? { styleTokens: 'attribute' } : {}
    );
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
    // Enter confirms within the keydown itself, before the caller's own listener runs.
    assert.deepEqual(enter.heard, ['public keydown', 'public click', 'dom keydown']);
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

test(
  'a caller who rewrites the class attribute keeps the styling of the component',
  limit,
  async () => {
    const seen = await page.evaluate(async () => {
      const el = await window.mount('<compiled-button class="a">Go</compiled-button>');
      const styling = [...el.classList].filter((name) => name !== 'a');
      const out = { styling: styling.length, missing: {} };
      const step = (name, write) => {
        write();
        out.missing[name] = styling.filter((token) => !el.classList.contains(token));
      };
      step('remove one', () => el.classList.remove(styling[0]));
      step('className', () => (el.className = 'b active'));
      step('setAttribute', () => el.setAttribute('class', 'c'));
      step('removeAttribute', () => el.removeAttribute('class'));
      step('same name', () => (el.className = 'd inline-flex'));
      step('add', () => el.classList.add('e'));
      out.held = el.className.split(' ').slice(0, 2);
      el.remove();
      await window.settle();
      out.retired = el.className;

      // The default display is a class as well, and gives way to a display of the caller.
      const text = await window.mount('<compiled-text>Text</compiled-text>');
      text.className = 'mine';
      out.display = [getComputedStyle(text).display];
      text.className = 'mine inline';
      out.display.push(getComputedStyle(text).display);
      // So it does to a display among the tokens of the attribute.
      const rule = document.createElement('style');
      rule.textContent =
        '@layer tokens { [data-pui-style~="inline-flex"] { display: inline-flex } }';
      document.head.append(rule);
      const styled = await window.mount('<compiled-tokens>Text</compiled-tokens>');
      out.display.push(getComputedStyle(styled).display);
      rule.remove();
      return out;
    });
    assert.ok(seen.styling > 3);
    assert.deepEqual(Object.values(seen.missing), Array(6).fill([]), JSON.stringify(seen.missing));
    assert.deepEqual(seen.held, ['d', 'inline-flex']);
    assert.equal(seen.retired, 'd inline-flex e');
    assert.deepEqual(seen.display, ['block', 'inline', 'inline-flex']);
  }
);

test(
  'class commits retain caller overlaps, batch changes and skip unchanged renders',
  limit,
  async () => {
    const seen = await page.evaluate(async () => {
      const el = document.createElement('compiled-text');
      el.className = 'mine text-lg font-medium';
      el.setProps({ size: 'lg', weight: 'medium', tone: 'muted' });
      const records = [];
      const observer = new MutationObserver((batch) => records.push(...batch));
      observer.observe(el, { attributeFilter: ['class'] });
      const writes = async () => {
        await window.settle();
        return records.splice(0).length;
      };
      document.querySelector('main').append(el);
      const initial = await writes();
      const next = { size: 'sm', weight: 'bold', tone: 'default', emphasis: 'italic' };
      el.setProps(next);
      const update = await writes();
      const active = [...el.classList];
      el.setProps(next);
      const unchanged = await writes();
      el.classList.toggle('text-sm', false);
      const restored = el.classList.contains('text-sm');
      el.classList.toggle('outside', true);
      el.remove();
      await window.settle();
      const released = el.className;
      observer.disconnect();
      return { initial, update, active, unchanged, restored, released };
    });
    assert.deepEqual([seen.initial, seen.update, seen.unchanged], [1, 1, 0]);
    assert.deepEqual(seen.active.slice(0, 3), ['mine', 'text-lg', 'font-medium']);
    for (const token of ['text-sm', 'font-bold', 'italic']) assert.ok(seen.active.includes(token));
    assert.ok(!seen.active.includes('text-muted-foreground'));
    assert.equal(seen.restored, true);
    assert.equal(seen.released, 'mine text-lg font-medium outside');
  }
);

test(
  'a live host root keeps its default display when adopted by another document',
  limit,
  async () => {
    const seen = await page.evaluate(async () => {
      const el = await window.mount('<compiled-text class="mine">Text</compiled-text>');
      const child = el.firstChild;
      const frame = document.body.appendChild(document.createElement('iframe'));
      const display = () => el.ownerDocument.defaultView.getComputedStyle(el).display;
      try {
        const before = display();
        frame.contentDocument.body.append(el);
        const adopted = display();
        el.hidden = true;
        const hidden = display();
        el.hidden = false;
        el.classList.add('inline');
        const overridden = display();
        el.classList.remove('inline');
        document.querySelector('main').append(el);
        await window.settle();
        const back = display();
        el.remove();
        await window.settle();
        return {
          before,
          adopted,
          hidden,
          overridden,
          back,
          same: child === el.firstChild,
          caller: el.className,
        };
      } finally {
        frame.remove();
      }
    });
    assert.deepEqual(seen, {
      before: 'block',
      adopted: 'block',
      hidden: 'none',
      overridden: 'inline',
      back: 'block',
      same: true,
      caller: 'mine',
    });
  }
);

test('the caller and the part can both hide the element', limit, async () => {
  const seen = await page.evaluate(async () => {
    const display = (el) => getComputedStyle(el).display;
    const out = { shown: {}, own: [] };
    const sheets = {
      utilities: '.inline-flex { display: inline-flex }',
      reset:
        '@layer base { [hidden] { display: none !important } } .inline-flex { display: inline-flex }',
    };
    const sheet = document.head.appendChild(document.createElement('style'));
    for (const [name, css] of Object.entries(sheets)) {
      sheet.textContent = css;
      out.shown[name] = [];
      for (const [tag, classes] of [
        ['text', ''],
        ['button', 'inline-flex'],
      ])
        for (const value of ['', 'until-found']) {
          const html = (tag) => `<${tag} class="${classes}" hidden="${value}">Text</${tag}>`;
          const plain = display(await window.mount(html('div')));
          const compiled = display(await window.mount(html(`compiled-${tag}`)));
          const runtime = display(await window.mount(html(`runtime-${tag}`)));
          out.shown[name].push({ tag, value, plain, compiled, runtime });
        }
    }
    sheet.remove();

    const step = (el) => out.own.push([el.hidden, el.getAttribute('aria-hidden'), display(el)]);
    const el = await window.mount('<compiled-panel>Text</compiled-panel>');
    const toggle = async () => {
      el.toggle();
      await window.settle();
      step(el);
    };
    step(el);
    await toggle();
    el.hidden = true;
    step(el);
    await toggle();
    await toggle();
    el.hidden = false;
    step(el);
    await toggle();
    // The part is hidden, and the caller hides it as well.
    el.hidden = true;
    await toggle();
    await toggle();
    el.remove();
    await window.settle();
    out.retired = [el.hidden, el.hasAttribute('aria-hidden')];
    return out;
  });
  for (const [sheet, rows] of Object.entries(seen.shown))
    for (const { tag, value, plain, compiled, runtime } of rows)
      assert.deepEqual([compiled, runtime], [plain, plain], `${sheet} ${tag} hidden="${value}"`);
  const hidden = [true, 'true', 'none'];
  const byCaller = [true, 'false', 'none'];
  const shown = [false, 'false', 'block'];
  assert.deepEqual(seen.own, [
    hidden,
    shown,
    byCaller,
    hidden,
    byCaller,
    shown,
    hidden,
    byCaller,
    hidden,
  ]);
  assert.deepEqual(seen.retired, [true, false]);
});

test('the caller gets back what it wrote last, with its priority', limit, async () => {
  const seen = await page.evaluate(async () => {
    const el = await window.mount(
      '<compiled-button role="link" style="margin-top: 9px; color: red !important; width: 90px">Go</compiled-button>'
    );
    el.styleProjection = () => ({ margin: '1px', color: 'blue', width: '120px' });
    await window.settle();
    const style = () => [el.style.margin, el.style.color, el.style.width, el.style.opacity];
    const out = { held: [el.getAttribute('role'), ...style()] };
    el.setAttribute('role', 'menuitem');
    el.style.width = '50px';
    el.style.opacity = '0.5';
    out.written = [el.getAttribute('role'), ...style()];
    // The element observes the view's own writes too. They must not become the caller's.
    el.styleProjection = () => ({ margin: '2px', width: '130px' });
    await window.settle();
    out.drawn = [el.getAttribute('role'), ...style()];
    el.remove();
    await window.settle();
    out.retired = [el.getAttribute('role'), el.style.cssText];
    return out;
  });
  assert.deepEqual(seen.held, ['button', '1px', 'blue', '120px', '']);
  assert.deepEqual(seen.written, ['button', '1px', 'blue', '120px', '0.5']);
  assert.deepEqual(seen.drawn, ['button', '2px', 'red', '130px', '0.5']);
  assert.equal(seen.retired[0], 'menuitem');
  const own = seen.retired[1].split(';').map((entry) => entry.trim());
  assert.deepEqual(own.filter(Boolean).sort(), [
    'color: red !important',
    'margin-top: 9px',
    'opacity: 0.5',
    'width: 50px',
  ]);
});

test('a connection that throws leaves nothing on the element', limit, async () => {
  const errors = [];
  const listen = (error) => errors.push(error.message);
  page.on('pageerror', listen);
  const seen = await page.evaluate(async () => {
    const names = (el) => el.getAttributeNames();
    // Without a provider, and with an input that the first drawing refuses.
    const thumb = await window.mount('<compiled-thumb></compiled-thumb>');
    const out = { thumb: names(thumb) };
    const button = document.createElement('compiled-button');
    button.styleProjection = 5;
    document.querySelector('main').append(button);
    await window.settle();
    out.button = names(button);
    button.styleProjection = undefined;
    await window.settle();
    out.repaired = [button.getAttribute('role'), button.className !== ''];
    button.remove();
    await window.settle();
    out.retired = names(button);
    return out;
  });
  page.off('pageerror', listen);
  assert.equal(errors.length, 2, errors.join('\n'));
  assert.deepEqual(seen, { thumb: [], button: [], repaired: ['button', true], retired: [] });
});
