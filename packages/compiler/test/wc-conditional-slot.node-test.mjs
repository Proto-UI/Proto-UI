import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { loadGenerated } from './fixtures/load-generated.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const source = { file: 'wc-conditional-slot.proto.ts', start: 0, end: 1 };
const bind = (id, type, extra = {}) => ({ id, name: id, type, source, ...extra });
const behavior = (id, phase, type, dependencies, value) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  params: [],
  body: [{ kind: 'return', value, source }],
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 10));
function component(mode, absent) {
  const owned = mode === 'owner';
  return {
    version: 6,
    id: `${mode}-${absent}`,
    name: `Conditional${mode}${absent ? 'Hidden' : 'Both'}`,
    source,
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' }, source },
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
    tasks: [],
    created: [],
    actions: [],
    signals: [],
    props: [
      bind('shown', 'bool', {
        default: { kind: 'bool', value: true },
        ...(mode === 'fallback' ? { empty: 'fallback' } : {}),
      }),
    ],
    fields: owned
      ? [{ kind: 'state', binding: bind('retained', 'bool'), init: 'initRetained' }]
      : [],
    projections: owned ? [{ name: 'retained', fn: 'readRetained' }] : [],
    behaviors: [
      behavior('readShown', 'pure', 'bool', ['shown'], { kind: 'prop', id: 'shown' }),
      ...(owned
        ? [
            behavior('initRetained', 'init', 'bool', [], {
              kind: 'lit',
              value: { kind: 'bool', value: false },
            }),
            behavior('readRetained', 'pure', 'bool', ['retained'], {
              kind: 'state',
              id: 'retained',
            }),
          ]
        : []),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [
        {
          kind: 'view-choice',
          selector: 'readShown',
          source,
          whenTrue: [{ kind: 'slot', source }],
          whenFalse: absent ? [] : [{ kind: 'slot', source }],
        },
      ],
    },
  };
}

for (const mode of ['readonly', 'fallback', 'owner'])
  for (const absent of [false, true]) {
    test(`Web Components ${mode} conditional slot ${absent ? 'parks absent content' : 'switches branches'} without losing caller ownership`, async (t) => {
      const ir = component(mode, absent),
        code = emitWebComponents(ir);
      typecheckNativeModule([code], 'web-components');
      if (mode !== 'owner')
        assert.doesNotMatch(
          code,
          /#view\b/,
          'readonly projection must not acquire a synthetic LiveInputs owner'
        );
      const window = new Window();
      t.after(() => window.happyDOM.close());
      const exports = loadGenerated(
        code,
        {},
        {
          HTMLElement: window.HTMLElement,
          document: window.document,
          CustomEvent: window.CustomEvent,
        }
      );
      const tag = `conditional-${mode}-${absent ? 'hidden' : 'both'}`;
      window.customElements.define(tag, exports[ir.name]);
      const host = window.document.createElement(tag),
        child = window.document.createElement('button');
      child.setAttribute('data-projected', 'first');
      let clicks = 0;
      child.addEventListener('click', () => clicks++);
      host.append(child);
      window.document.body.append(host);
      await flush();
      assert.equal(host.querySelector('[data-projected]'), child);
      child.click();
      assert.equal(clicks, 1);
      host.shown = false;
      await flush();
      assert.equal(child.isConnected, !absent);
      assert.equal(host.childElementCount, 1, 'caller nodes must never leak beside the template');
      const second = window.document.createElement('span');
      second.setAttribute('data-projected', 'second');
      host.append(second);
      await flush();
      assert.equal(second.isConnected, !absent);
      host.shown = true;
      await flush();
      assert.deepEqual([...host.querySelectorAll('[data-projected]')], [child, second]);
      child.click();
      assert.equal(clicks, 2);
      host.remove();
      await flush();
      assert.deepEqual(
        [...host.children],
        [child, second],
        'retirement returns the original caller nodes'
      );
      window.document.body.append(host);
      await flush();
      assert.deepEqual([...host.querySelectorAll('[data-projected]')], [child, second]);
      child.click();
      assert.equal(clicks, 3);
    });
  }

test('Chromium preserves conditional caller content, visibility, listeners and retirement in both owner modes', async (t) => {
  const { build } = await import('esbuild');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const mode of ['readonly', 'fallback', 'owner'])
    for (const absent of [false, true]) {
      const ir = component(mode, absent),
        name = `slot_${mode}_${absent}`;
      const result = await build({
        stdin: { contents: emitWebComponents(ir), loader: 'ts', resolveDir: import.meta.dirname },
        bundle: true,
        write: false,
        format: 'iife',
        globalName: name,
        platform: 'browser',
        target: 'es2022',
        logLevel: 'silent',
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: result.outputFiles[0].text });
        const observations = await page.evaluate(
          async ({ name, exported, absent }) => {
            const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
            customElements.define('conditional-probe', window[name][exported]);
            const host = document.createElement('conditional-probe'),
              child = document.createElement('button');
            child.dataset.projected = 'first';
            let clicks = 0;
            child.addEventListener('click', () => clicks++);
            host.append(child);
            document.body.append(host);
            await settle();
            child.click();
            const initial = host.querySelector('[data-projected]') === child;
            host.shown = false;
            await settle();
            const hidden = child.isConnected === !absent && host.childElementCount === 1;
            const second = document.createElement('span');
            second.dataset.projected = 'second';
            host.append(second);
            await settle();
            const secondHidden = second.isConnected === !absent;
            host.shown = true;
            await settle();
            child.click();
            const restored = [...host.querySelectorAll('[data-projected]')];
            const identity =
              restored.length === 2 && restored[0] === child && restored[1] === second;
            host.remove();
            await settle();
            const retired =
              host.children.length === 2 &&
              host.children[0] === child &&
              host.children[1] === second;
            document.body.append(host);
            await settle();
            child.click();
            return {
              initial,
              hidden,
              secondHidden,
              identity,
              retired,
              reconnected: host.querySelector('[data-projected]') === child,
              clicks,
            };
          },
          { name, exported: ir.name, absent }
        );
        assert.deepEqual(
          observations,
          {
            initial: true,
            hidden: true,
            secondHidden: true,
            identity: true,
            retired: true,
            reconnected: true,
            clicks: 3,
          },
          `${mode}/${absent}`
        );
        assert.deepEqual(errors, [], `${mode}/${absent}`);
      } finally {
        await page.close();
      }
    }
});
