import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
const entry = path.join(import.meta.dirname, 'explicit-children.proto.ts');
function produce(template, kind = 'host', neutral = false) {
  const source = `import {definePrototype} from '@proto.ui/core/authoring';
 export default definePrototype({name:'children',rootSurface:{resolution:{kind:'${kind}'},layout:${neutral ? "{kind:'neutral'}" : "{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}"}},
 setup(def){const p=def.props.define({visibleIcon:{type:'boolean',default:true},amount:{type:'number',default:7}});return r=>${template};}});`;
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
const template = `[r.slot(), 'start', [r.get(p.amount), r.get(p.visibleIcon) ? [r.el('span',{},['shown']), [r.svg.root({viewBox:'0 0 1 1'},[r.svg.path({d:'M0 0L1 1'})])]] : []], null, 'end']`;
test('explicit children flatten without a fake root wrapper and numeric text uses the portable conversion', () => {
  for (const kind of ['host', 'materialized']) {
    const ir = produce(template, kind);
    assert.equal(ir.view.kind, 'fragment');
    assert.equal(ir.view.children.length, 5);
    for (const [target, emit] of Object.entries(emitters)) typecheckNativeModule(emit(ir), target);
  }
  for (const template of ["'text'", 'r.get(p.amount)', '[]', '[null,[null]]']) {
    const ir = produce(template, 'materialized', true);
    for (const emit of Object.values(emitters)) assert.ok(emit(ir).length);
    assert.ok(emitGpui(ir).length);
    assert.ok(emitFlutter(ir).length);
  }
  const multi = produce("['one',[2]]", 'materialized');
  assert.ok(emitGpui(multi).length);
  assert.ok(emitFlutter(multi).length);
});
test('generated host and materialized roots update nested conditional text/SVG children on all DOM hosts', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const modules = Object.fromEntries(
      ['host', 'materialized'].map((kind) => [kind, emit(produce(template, kind))])
    );
    const result = await inputTraces(
      browser,
      target,
      'Fixture',
      modules,
      async ({ target, name }) => {
        const c = window.consumer,
          Fixture = c[name];
        const host = document.body.appendChild(document.createElement('main'));
        let update, dispose, shell;
        if (target === 'react') {
          const root = c.createRoot(host);
          update = (p) =>
            c.flushSync(() =>
              root.render(c.createElement(Fixture, p, c.createElement('b', null, 'caller')))
            );
          dispose = () => c.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const props = c.ref({});
          const app = c.createApp({
            render: () => c.h(Fixture, props.value, () => c.h('b', 'caller')),
          });
          app.mount(host);
          update = async (p) => {
            props.value = p;
            await c.nextTick();
          };
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          let props = {};
          const vm = new c.Vue({
            render: (h) => h(Fixture, { props }, [h('b', ['caller'])]),
          }).$mount(host.appendChild(document.createElement('div')));
          update = async (p) => {
            props = p;
            vm.$forceUpdate();
            await c.Vue.nextTick();
          };
          dispose = () => vm.$destroy();
        } else {
          customElements.define(`children-${name}`, Fixture);
          shell = document.createElement(`children-${name}`);
          shell.innerHTML = '<b>caller</b>';
          host.append(shell);
          update = (p) => Object.assign(shell, p);
          dispose = () => shell.remove();
        }
        const settle = () => new Promise((r) => setTimeout(r, 0));
        await update({ visibleIcon: true, amount: 7 });
        await settle();
        const first = host.firstElementChild,
          caller = host.querySelector('b');
        const read = () => ({
          text: host.textContent,
          spans: host.querySelectorAll('span').length,
          svgs: host.querySelectorAll('svg').length,
        });
        const before = read();
        await update({ visibleIcon: false, amount: 9 });
        await settle();
        const hidden = read();
        await update({ visibleIcon: true, amount: 11 });
        await settle();
        const restored = read();
        const same = host.firstElementChild === first;
        const callerStable = host.querySelector('b') === caller;
        let retired = null;
        if (target === 'web-components') {
          shell.remove();
          await settle();
          retired = shell.textContent;
          host.append(shell);
          await settle();
          if (shell.querySelector('b') !== caller) throw Error('caller replaced after reconnect');
        }

        dispose();
        await settle();
        host.remove();
        return { before, hidden, restored, same, callerStable, retired };
      }
    );
    for (const value of Object.values(result))
      assert.deepEqual(
        value,
        {
          before: { text: 'callerstart7shownend', spans: 1, svgs: 1 },
          hidden: { text: 'callerstart9end', spans: 0, svgs: 0 },
          restored: { text: 'callerstart11shownend', spans: 1, svgs: 1 },
          same: true,
          callerStable: true,
          retired: target === 'web-components' ? 'caller' : null,
        },
        target
      );
  }
});
