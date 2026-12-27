import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { buttonCommit } from '../src/middle/body-facts.ts';
import { nativeButtonLocalBinding } from '../src/hosts/web-components.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { assertLocalOnlySupport } from './fixtures/assert-local-only-support.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(
  new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(new URL('./fixtures/authoring-input/tsconfig.json', import.meta.url));
const emitters = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};
function program({
  resolution = { kind: 'declared', tag: 'button' },
  extra = '',
  children = '[r.get(label)]',
} = {}) {
  const source = `import {asAccessible,asFocusable,definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({
      name:'local-surface-proof',
      rootSurface:{resolution:${JSON.stringify(resolution)},layout:{kind:'explicit',targets:{react:'flex',vue2:'flex',vue3:'flex','web-components':'flex',gpui:'box',flutter:'box'}}},
      setup(def){
        const count=def.state.define<number>('count',{initialize:()=>0});
        const disabled=def.derive('disabled',read=>read.get(count)>=1);
        const label=def.derive('label',read=>read.get(count)===0?'count:0':read.get(count)===1?'count:1':'overflow');
        asAccessible().state('disabled',disabled);
        ${extra}
        const advance=def.action('advance',run=>{run.set(count,run.get(count)+1);});
        def.event.on('press.commit',advance);
        return r=>${children};
      }
    });`;
  const parsed = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(parsed, { fileName: entry, publicName: 'LocalSurface' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('declared button with fragment text and disabled-only accessibility stays local on all DOM targets', () => {
  const ir = program();
  assert.equal(ir.view.kind, 'fragment');
  assert.equal(ir.view.children[0].kind, 'text');
  assert.ok(buttonCommit(ir));
  for (const [target, emit] of Object.entries(emitters)) {
    const unit = analyzeComponent(ir, target);
    assert.equal(unit.bodies.get(ir.id).localOnly, true, target);
    const code = emit(ir);
    assertLocalOnlySupport(code);
    typecheckNativeModule(code, target);
  }
  assert.ok(nativeButtonLocalBinding(analyzeComponent(ir, 'web-components')));
});

test('additional accessibility and focus semantics never enter the disabled-only optimization', () => {
  for (const extra of [
    "asAccessible().role('button');",
    "asAccessible().name('Action');",
    "asAccessible().state('checked',disabled);",
    'asFocusable();',
  ]) {
    const ir = program({ extra });
    for (const target of Object.keys(emitters))
      assert.equal(
        analyzeComponent(ir, target).bodies.get(ir.id).localOnly,
        false,
        extra + ':' + target
      );
    assert.equal(nativeButtonLocalBinding(analyzeComponent(ir, 'web-components')), undefined);
  }
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'div' },
  ]) {
    const ir = program({ resolution, children: "r.el('button',{},[r.get(label)])" });
    assert.equal(buttonCommit(ir), undefined, 'template button cannot select the Root carrier');
    assert.equal(analyzeComponent(ir, 'react').bodies.get(ir.id).localOnly, false);
    assert.equal(nativeButtonLocalBinding(analyzeComponent(ir, 'web-components')), undefined);
  }
});

test('WC single-text fast binding declines nested elements and multiple children without dropping them', () => {
  for (const children of ["[r.el('span',{},[r.get(label)])]", "[r.get(label),'tail']", '[]']) {
    const ir = program({ children });
    assert.equal(
      nativeButtonLocalBinding(analyzeComponent(ir, 'web-components')),
      undefined,
      children
    );
  }
});

test('WC local carrier retains disabled guard, attributes and layout ref across shadow moves and retirement', async (t) => {
  const code = emitWebComponents(program());
  const bundle = await build({
    stdin: {
      contents: code,
      loader: 'ts',
      resolveDir: compiler,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'LocalSurfaceProof',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const trace = await page.evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const LocalSurface = window.LocalSurfaceProof.LocalSurface;
    customElements.define('local-surface-proof', LocalSurface);
    const host = new LocalSurface();
    document.body.append(host);
    const button = host.querySelector('button');
    const sample = () => ({
      text: host.textContent,
      disabled: host.querySelector('button').disabled,
      aria: host.querySelector('button').getAttribute('aria-disabled'),
      layout: host.querySelector('button').getAttribute('data-pui-root-layout'),
      display: getComputedStyle(host.querySelector('button')).display,
    });
    const initial = sample();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Physical disabled has not rendered yet: the second synthetic event must use live eligibility.
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    const disabled = sample();
    const shell = document.createElement('section');
    document.body.append(shell);
    const shadow = shell.attachShadow({ mode: 'open' });
    shadow.append(host);
    await tick();
    const moved = {
      same: host.querySelector('button') === button,
      sheet: !!shadow.querySelector('style[data-pui-root-layout-rule]'),
      ...sample(),
    };
    host.remove();
    await tick();
    shadow.append(host);
    await tick();
    const retired = { fresh: host.querySelector('button') !== button, ...sample() };
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    const stale = sample();
    shell.remove();
    await tick();
    return { initial, disabled, moved, retired, stale };
  });
  const enabled = {
    text: 'count:0',
    disabled: false,
    aria: 'false',
    layout: 'flex',
    display: 'flex',
  };
  const disabled = { ...enabled, text: 'count:1', disabled: true, aria: 'true' };
  assert.deepEqual(trace, {
    initial: enabled,
    disabled,
    moved: { same: true, sheet: true, ...disabled },
    retired: { fresh: true, ...enabled },
    stale: enabled,
  });
  assert.deepEqual(errors, []);
});
