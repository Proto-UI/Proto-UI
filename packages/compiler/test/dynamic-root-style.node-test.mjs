import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { project } from './fixtures/flutter-parts.mjs';

const entry = path.join(import.meta.dirname, '__dynamic_root_style.proto.ts');
const surface = {
  resolution: { kind: 'host' },
  layout: {
    kind: 'explicit',
    targets: {
      react: 'block',
      vue3: 'block',
      vue2: 'block',
      'web-components': 'block',
      gpui: 'box',
      flutter: 'box',
    },
  },
};
function produce(rootSurface = surface, input = 'alias') {
  const source = `import {definePrototype,tw} from '@proto.ui/core/authoring';
  export default definePrototype({name:'dynamic-root-style',rootSurface:${JSON.stringify(rootSurface)},setup(def){
    const props=def.props.define({alternate:{type:'boolean',default:false},enabled:{type:'boolean',default:true},override:{type:'boolean',default:false}});
    const paint=def.derive('paint',read=>read.get(props.alternate)?tw('p-4 bg-red-500'):tw('p-2 bg-blue-500'));
    const alias=def.derive('alias',read=>read.get(paint));
    const text=def.derive('text',()=> 'p-2');
    def.rule({when:()=>true,style:tw('p-1')});
    def.rule({when:read=>read.get(props.enabled),style:${input}});
    def.rule({when:read=>read.get(props.override),style:tw('p-8')});
    def.rule({when:()=>true,style:tw('rounded-none')});
    return()=>null;
  }});`;
  return produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'DynamicRootStyle' }
  );
}
function component() {
  const result = produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('dynamic Root style stays a typed tokens read in the existing Rule IR and all target emitters', () => {
  const ir = component();
  assert.deepEqual(ir.rootSurface.resolution, surface.resolution);
  assert.deepEqual(ir.rootSurface.layout, surface.layout);
  assert.ok(ir.rootSurface.source);
  const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
  assert.equal(rules.length, 4);
  const style = ir.behaviors.find(
    (fn) => fn.binding.id === rules[1].inputs.find((input) => input.name === 'style').fn
  );
  assert.equal(style.binding.type, 'tokens');
  assert.equal(style.body[0].value.kind, 'derived');
  assert.equal(style.dependencies.length, 1);
  for (const [target, emit] of Object.entries(emitters)) typecheckNativeModule(emit(ir), target);
  assert.match(emitGpui(ir), /for t in tokens\.iter\(\)/);
  assert.match(emitFlutter(ir), /p-4/);
  assert.equal(produce(surface, 'text').status, 'unavailable');
  assert.equal(produce(surface, 'text as any').status, 'unavailable');
  assert.equal(produce(surface, "() => tw('p-2')").status, 'unavailable');
  const webOnly = produce({
    ...surface,
    layout: {
      kind: 'explicit',
      targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' },
    },
  });
  assert.equal(webOnly.status, 'produced', JSON.stringify(webOnly.diagnostics));
  assert.throws(() => emitGpui(webOnly.component), /Root Surface|layout/);
  assert.throws(() => emitFlutter(webOnly.component), /Root Surface|layout/);
});

test('all four DOM targets update the same explicit Root without a Template carrier and preserve rule order', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const ir = component();
  for (const [target, emit] of Object.entries(emitters)) {
    const traces = await inputTraces(
      browser,
      target,
      'DynamicRootStyle',
      { dynamic: emit(ir) },
      async ({ target, name }) => {
        const c = window.consumer,
          Component = c[name],
          host = document.body.appendChild(document.createElement('main'));
        const initial = { alternate: false, enabled: true, override: false };
        let update, dispose;
        if (target === 'react') {
          const root = c.createRoot(host);
          update = (p) => c.flushSync(() => root.render(c.createElement(Component, p)));
          dispose = () => c.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const props = c.ref(initial),
            app = c.createApp({ render: () => c.h(Component, props.value) });
          app.mount(host);
          update = async (p) => {
            props.value = p;
            await c.nextTick();
          };
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          let props = initial;
          const vm = new c.Vue({ render: (h) => h(Component, { props }) }).$mount(
            host.appendChild(document.createElement('div'))
          );
          update = async (p) => {
            props = p;
            vm.$forceUpdate();
            await c.Vue.nextTick();
          };
          dispose = () => vm.$destroy();
        } else {
          customElements.define('dynamic-root-' + name, Component);
          const shell = document.createElement('dynamic-root-' + name);
          Object.assign(shell, initial);
          host.append(shell);
          update = async (p) => {
            Object.assign(shell, p);
            await Promise.resolve();
          };
          dispose = () => shell.remove();
        }
        await update(initial);
        const root = host.querySelector('[data-pui-root-layout]');
        const out = [];
        for (const props of [
          initial,
          { ...initial, alternate: true },
          { ...initial, enabled: false },
          { ...initial, override: true },
        ]) {
          await update(props);
          await Promise.resolve();
          out.push({
            tokens: [...root.classList].filter((token) => token !== 'pui-host-root').sort(),
            same: root === host.querySelector('[data-pui-root-layout]'),
            children: root.childElementCount,
          });
        }
        dispose();
        host.remove();
        return out;
      }
    );
    assert.deepEqual(
      traces.dynamic,
      [
        { tokens: ['p-2', 'bg-blue-500', 'rounded-none'].sort(), same: true, children: 0 },
        { tokens: ['p-4', 'bg-red-500', 'rounded-none'].sort(), same: true, children: 0 },
        { tokens: ['p-1', 'rounded-none'].sort(), same: true, children: 0 },
        { tokens: ['p-8', 'bg-blue-500', 'rounded-none'].sort(), same: true, children: 0 },
      ],
      target
    );
  }
});

test('Flutter SDK analyzes and updates the Root-owned token read when available', (t) => {
  project(
    t,
    'dynamic_root_style',
    { 'dynamic.dart': emitFlutter(component()) },
    `
import 'package:ledger_probe/proto_support.dart';
void main() {
  testWidgets('dynamic Rule tokens preserve the root widget and withdraw with their guard', (tester) async {
    final key = GlobalKey<DynamicRootStyleState>();
    Future<void> show(bool alternate, bool enabled, bool override) => tester.pumpWidget(
      Directionality(textDirection: TextDirection.ltr, child: DynamicRootStyle(key:key,alternate:alternate,enabled:enabled,override:override)));
    List<String> tokens() => tester.widget<TokenStyle>(find.byType(TokenStyle).first).tokens;
    await show(false,true,false);
    final state=key.currentState;
    expect(tokens(), containsAll(['p-2','bg-blue-500','rounded-none']));
    await show(true,true,false); expect(key.currentState,same(state));
    expect(tokens(), containsAll(['p-4','bg-red-500','rounded-none']));
    expect(tokens(), isNot(contains('p-2')));
    await show(false,false,false); expect(tokens(), contains('p-1'));
    expect(tokens(), isNot(contains('bg-blue-500')));
    await show(false,true,true); expect(tokens(),contains('p-8'));
    expect(tokens(),isNot(contains('p-2')));
  });
}`
  );
});
