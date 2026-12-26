// Execute emitted modules: carrier ownership must survive rendering, updates and retirement.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { emitters } from './fixtures/input-consumer.mjs';
import { capableSource } from './fixtures/root-surface-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const compiler = path.resolve(import.meta.dirname, '..');
const entry = path.join(compiler, 'test/root-surface.proto.ts');
function produce(source) {
  const program = createProtoProgram({
    rootNames: [entry],
    sourceOverrides: { [entry]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'Fixture' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function bundle(modules) {
  const result = await build({
    absWorkingDir: compiler,
    stdin: {
      contents: `
        import * as React from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import * as Vue from 'vue';
        import Vue2 from 'vue2';
        ${Object.keys(modules)
          .map((key, i) => `import { Fixture as F${i} } from 'compiled:${key}';`)
          .join('\n')}
        Object.assign(window, { React, createRoot, flushSync, Vue, Vue2,
          fixtures: { ${Object.keys(modules)
            .map((key, i) => `${JSON.stringify(key)}: F${i}`)
            .join(', ')} }
        });`,
      loader: 'ts',
      resolveDir: compiler,
    },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"development"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [
      {
        name: 'generated',
        setup(builder) {
          builder.onResolve({ filter: /^compiled:/ }, ({ path: name }) => ({
            path: name.slice(9),
            namespace: 'compiled',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'compiled' }, ({ path: name }) => ({
            contents: name.startsWith('vue2-')
              ? modules[name].replaceAll('from "vue"', 'from "vue2"')
              : modules[name],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

test('DOM roots alone own capabilities; WC host templates survive moves and retirement', async (t) => {
  const modules = {};
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'article' },
  ]) {
    const ir = produce(
      capableSource(
        resolution,
        resolution.kind === 'declared'
          ? {
              template:
                "r.el('section', { disabled: true, style: tw('template-only') }, ['real child'])",
            }
          : {}
      )
    );
    for (const [target, emit] of Object.entries(emitters))
      modules[`${target}-${resolution.kind}`] = emit(ir);
  }
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: await bundle(modules) });
  const traces = await page.evaluate(async () => {
    const { React, createRoot, flushSync, Vue, Vue2, fixtures } = window;
    const settle = async () => {
      await Vue.nextTick();
      await Vue2.nextTick();
      await new Promise((r) => setTimeout(r, 0));
    };
    const out = {};
    for (const [key, Fixture] of Object.entries(fixtures)) {
      const host = document.body.appendChild(document.createElement('main'));
      const isWc = key.startsWith('web-components');
      const appearance = () => ({ color: 'rgb(255, 0, 0)' });
      let handle, dispose, shell;
      if (key.startsWith('react')) {
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            React.createElement(Fixture, {
              ref: (value) => {
                handle = value;
              },
              styleProjection: appearance,
            })
          )
        );
        dispose = () => flushSync(() => root.unmount());
      } else if (key.startsWith('vue3')) {
        const app = Vue.createApp(Fixture, { styleProjection: appearance });
        handle = app.mount(host);
        dispose = () => app.unmount();
      } else if (key.startsWith('vue2')) {
        const vm = new Vue2({
          render: (h) => h(Fixture, { ref: 'fixture', props: { styleProjection: appearance } }),
        }).$mount(host.appendChild(document.createElement('div')));
        handle = vm.$refs.fixture.handle;
        dispose = () => vm.$destroy();
      } else {
        customElements.define(`x-${key}`, Fixture);
        shell = document.createElement(`x-${key}`);
        shell.styleProjection = appearance;
        // Reading a public handle may open the view, but must not mount template content.
        void shell.count;
        const unopenedChildren = shell.children.length;
        host.append(shell);
        handle = shell;
        dispose = () => shell.remove();
        if (unopenedChildren !== 0) throw new Error('Reading the handle mounted template children');
      }
      await settle();
      const surface = isWc
        ? key.endsWith('-host')
          ? shell
          : shell.firstElementChild
        : host.firstElementChild;
      const child = surface.querySelector('section');
      handle.focusSelf();
      await settle();
      const first = {
        tag: surface.localName,
        role: surface.getAttribute('role'),
        label: surface.getAttribute('aria-label'),
        tab: surface.tabIndex,
        focused: document.activeElement === surface,
        rootRule: surface.classList.contains('root-rule'),
        rootTemplate: surface.classList.contains('template-only'),
        color: surface.style.color,
        variable: surface.style.getPropertyValue('--pui-count'),
        child: child.textContent,
        childClass: child.className,
        childRole: child.getAttribute('role'),
        childTab: child.getAttribute('tabindex'),
        childStyle: child.getAttribute('style'),
        parts: host.querySelectorAll('[part="surface"]').length,
        shellRole: isWc && shell !== surface ? shell.getAttribute('role') : null,
        shellStyle: isWc && shell !== surface ? shell.getAttribute('style') : null,
      };
      child.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: false }));
      await settle();
      first.childCount = handle.count;
      if (key.startsWith('react'))
        flushSync(() => surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
      else surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      await settle();
      first.rootCount = handle.count;
      first.withdrawn = !surface.classList.contains('root-rule');
      if (key.startsWith('react')) flushSync(() => surface.click());
      else surface.click();
      await settle();
      first.clicked = handle.count;
      if (isWc && shell !== surface) {
        shell.click();
        await settle();
      }
      first.shellClicked = handle.count;
      if (isWc) {
        const other = document.body.appendChild(document.createElement('aside'));
        other.append(shell);
        await settle();
        first.moved = shell.querySelector('section') === child;
        shell.remove();
        await settle();
        first.retiredChildren = shell.children.length;
        first.retiredRole = shell.getAttribute('role');
        first.retiredPart = shell.querySelector('[part="surface"]') !== null;
        host.append(shell);
        await settle();
        first.reconnectedChildren = shell.querySelectorAll('section').length;
        first.reconnectedText = shell.textContent;
        first.resetCount = shell.count;
        other.remove();
      }
      dispose();
      await settle();
      host.remove();
      out[key] = first;
    }
    return out;
  });
  assert.deepEqual(errors, []);
  for (const [key, trace] of Object.entries(traces)) {
    const wc = key.startsWith('web-components');
    assert.equal(trace.role, 'region', key);
    assert.equal(trace.label, 'Owned surface', key);
    assert.equal(trace.tab, 0, key);
    assert.equal(trace.focused, true, key);
    assert.equal(trace.rootRule, true, key);
    assert.equal(trace.rootTemplate, false, key);
    assert.equal(trace.color, 'rgb(255, 0, 0)', key);
    assert.equal(trace.variable, '0', key);
    assert.equal(trace.child, 'real child', key);
    assert.equal(trace.childClass, 'template-only', key);
    assert.equal(trace.childRole, null, key);
    assert.equal(trace.childTab, null, key);
    assert.equal(trace.childStyle, null, key);
    assert.equal(trace.parts, wc && !key.endsWith('-host') ? 1 : 0, key);
    assert.equal(trace.shellRole, null, key);
    assert.equal(trace.shellStyle, null, key);
    assert.equal(trace.childCount, 0, key);
    assert.equal(trace.rootCount, 1, key);
    assert.equal(trace.withdrawn, true, key);
    assert.equal(trace.clicked, 11, key);
    assert.equal(trace.shellClicked, 11, key);
    if (wc) {
      assert.equal(trace.moved, true, key);
      assert.equal(trace.retiredChildren, 0, key);
      assert.equal(trace.retiredRole, null, key);
      assert.equal(trace.retiredPart, false, key);
      assert.equal(trace.reconnectedChildren, 1, key);
      assert.equal(trace.reconnectedText, 'real child', key);
      assert.equal(trace.resetCount, 0, key);
    }
  }
});

test('WC pass-through, host-with-children and split carriers keep distinct presence lifetimes', async (t) => {
  const modules = {};
  const presence = `
    const shown = def.state.define<boolean>('shown', { initialize: () => true });
    def.view.presence({ mode: 'immediate', present: shown });
    def.expose.action('close', def.action('close', run => run.set(shown, false)));
    def.expose.action('reopen', def.action('reopen', run => run.set(shown, true)));`;
  for (const [name, resolution, template] of [
    ['slot', { kind: 'host' }, 'r.slot()'],
    ['host', { kind: 'host' }, "r.el('section', {}, ['real child'])"],
    ['split', { kind: 'materialized' }, "r.el('section', {}, ['real child'])"],
  ])
    modules[name] = emitters['web-components'](
      produce(capableSource(resolution, { setup: presence, template }))
    );
  modules.neutral = emitters['web-components'](
    produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'neutral-host',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup: () => r => r.el('section', {}, ['neutral child'])
    });`)
  );
  typecheckNativeModule(Object.values(modules), 'web-components');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: await bundle(modules) });
  const traces = await page.evaluate(async () => {
    const out = {};
    const settle = () => new Promise((r) => setTimeout(r, 0));
    for (const [key, Fixture] of Object.entries(window.fixtures)) {
      customElements.define(`presence-${key}`, Fixture);
      const shell = document.createElement(`presence-${key}`);
      const caller = document.createElement('b');
      caller.textContent = 'caller';
      if (key === 'slot') shell.append(caller);
      document.body.append(shell);
      await settle();
      const carrier = key === 'split' ? shell.firstElementChild : shell;
      const child = carrier.firstChild;
      const trace = { before: carrier.textContent, part: carrier.getAttribute('part') };
      if (key !== 'neutral') {
        shell.close();
        await settle();
        trace.closed = carrier.childNodes.length;
        trace.closedCarrier = carrier.isConnected;
        trace.closedRole = carrier.getAttribute('role');
        shell.reopen();
        await settle();
        trace.sameChild = carrier.firstChild === child;
        trace.reopened = carrier.textContent;
        shell.close();
        await settle();
      }
      shell.remove();
      await settle();
      trace.retired = shell.textContent;
      trace.retiredCaller = caller.parentNode === shell;
      document.body.append(shell);
      await settle();
      trace.again = shell.textContent;
      trace.count = shell.querySelectorAll('section').length;
      shell.remove();
      await settle();
      out[key] = trace;
    }
    return out;
  });
  assert.deepEqual(errors, []);
  for (const [key, trace] of Object.entries(traces)) {
    const text = key === 'slot' ? 'caller' : key === 'neutral' ? 'neutral child' : 'real child';
    assert.equal(trace.before, text, key);
    assert.equal(trace.part, key === 'split' ? 'surface' : null, key);
    if (key !== 'neutral') {
      assert.equal(trace.closed, 0, key);
      assert.equal(trace.closedCarrier, true, key);
      assert.equal(trace.closedRole, 'region', key);
      assert.equal(trace.sameChild, true, key);
      assert.equal(trace.reopened, text, key);
    }
    assert.equal(trace.retired, key === 'slot' ? 'caller' : '', key);
    assert.equal(trace.retiredCaller, key === 'slot', key);
    assert.equal(trace.again, text, key);
    assert.equal(trace.count, key === 'slot' ? 0 : 1, key);
  }
});
