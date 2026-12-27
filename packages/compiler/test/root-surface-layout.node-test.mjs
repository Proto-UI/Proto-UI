import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR, AUTHORING_DECLARATIONS } from '../src/producer.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
const entry = path.join(import.meta.dirname, 'layout-default.proto.ts');
function fixture(kind) {
  const source = `import {definePrototype,tw} from '@proto.ui/core/authoring';export default definePrototype({name:'layout',rootSurface:{resolution:{kind:'host'},layout:${kind === 'neutral' ? "{kind:'neutral'}" : "{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block'}}"}},setup(def){const p=def.props.define({visiblePanel:{type:'boolean',default:true}});${kind === 'neutral' ? '' : "def.rule({when:r=>!r.get(p.visiblePanel),style:tw('hidden')});"}${kind === 'presence' ? "def.view.presence({present:p.visiblePanel,mode:'immediate'});" : ''}return r=>r.el('span',{},['child']);}});`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'Fixture' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
test('generated Root Surface baseline yields to conditional display and presence without losing neutral layout', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const modules = Object.fromEntries(
      ['neutral', 'conditional', 'presence'].map((kind) => {
        const code = emit(fixture(kind));
        typecheckNativeModule(code, target);
        return [kind, code];
      })
    );
    const traces = await inputTraces(
      browser,
      target,
      'Fixture',
      modules,
      async ({ target, name }) => {
        const c = window.consumer,
          Fixture = c[name],
          container = document.body.appendChild(document.createElement('main'));
        let update, dispose, shell;
        const css = document.createElement('style');
        css.textContent = '@layer proto-ui { .hidden { display:none; } }';
        document.head.append(css);
        if (target === 'react') {
          const root = c.createRoot(container);
          update = (p) => c.flushSync(() => root.render(c.createElement(Fixture, p)));
          dispose = () => c.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const props = c.ref({});
          const app = c.createApp({ render: () => c.h(Fixture, props.value) });
          app.mount(container);
          update = async (p) => {
            props.value = p;
            await c.nextTick();
          };
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          let props = {};
          const vm = new c.Vue({ render: (h) => h(Fixture, { props }) }).$mount(
            container.appendChild(document.createElement('div'))
          );
          update = async (p) => {
            props = p;
            vm.$forceUpdate();
            await c.Vue.nextTick();
          };
          dispose = () => vm.$destroy();
        } else {
          customElements.define(`layout-${name}`, Fixture);
          shell = document.createElement(`layout-${name}`);
          container.append(shell);
          update = (p) => Object.assign(shell, p);
          dispose = () => shell.remove();
        }
        const settle = () => new Promise((r) => setTimeout(r, 0));
        await update({ visiblePanel: true });
        await settle();
        const root = container.firstElementChild,
          child = root.querySelector('span');
        const before = getComputedStyle(root).display;
        await update({ visiblePanel: false });
        await settle();
        const hidden = container.firstElementChild
          ? getComputedStyle(container.firstElementChild).display
          : 'absent';
        const retained = name === 'conditional' ? container.contains(child) : true;
        await update({ visiblePanel: true });
        await settle();
        const after = getComputedStyle(container.firstElementChild).display;
        dispose();
        await settle();
        container.remove();
        css.remove();
        return { before, hidden, after, retained };
      }
    );
    assert.deepEqual(
      traces.neutral,
      { before: 'contents', hidden: 'contents', after: 'contents', retained: true },
      target
    );
    assert.deepEqual(
      traces.conditional,
      { before: 'block', hidden: 'none', after: 'block', retained: true },
      target
    );
    assert.ok(
      ['none', 'absent'].includes(traces.presence.hidden),
      JSON.stringify({ target, ...traces.presence })
    );
  }
});
