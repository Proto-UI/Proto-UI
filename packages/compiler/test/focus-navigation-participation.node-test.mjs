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

const entry = path.join(import.meta.dirname, 'focus-navigation.proto.ts');
function produce(
  resolution = { kind: 'host' },
  configure = 'focus.configure({disabled: props.disabled, navParticipation: nav});'
) {
  const source = `import {definePrototype,asFocusable} from '@proto.ui/core/authoring';
  export default definePrototype({name:'focus-navigation',rootSurface:{resolution:${JSON.stringify(resolution)},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',flutter:'box',gpui:'box'}}},setup(def){
    const props=def.props.define({tabbable:{type:'boolean',default:false},disabled:{type:'boolean',default:false}});
    const nav=def.derive<'auto'|'none'>('navigation',read=>read.get(props.tabbable)?'auto':'none');
    const focus=asFocusable(); ${configure}
    def.expose.method('focusSelf',focus.focusSelf);def.expose.method('blurSelf',focus.blurSelf);def.expose.state('focused',focus.focused);
    return ()=>'Target';
  }});`;
  return produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'Fixture' }
  );
}
function ir(resolution) {
  const result = produce(resolution);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('navigation participation is an explicit focus input, with typed admission and native fail-closed behavior', () => {
  const component = ir({ kind: 'host' });
  assert.ok(
    component.capabilities
      .find((c) => c.kind === 'focus')
      .inputs.some((i) => i.name === 'navParticipation')
  );
  for (const mode of ['auto', 'none']) {
    for (const expression of [
      JSON.stringify(mode),
      `def.derive<'${mode}'>('mode', () => '${mode}')`,
    ]) {
      for (const roving of ['', 'focus.roving({active:true});']) {
        const result = produce(
          { kind: 'host' },
          `focus.configure({navParticipation:${expression}});${roving}`
        );
        assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
        for (const [target, emit] of Object.entries(emitters))
          typecheckNativeModule(emit(result.component), target);
      }
    }
  }
  assert.match(emitFlutter(component), /skipTraversal:/);
  assert.match(emitGpui(component), /tab_stop\(/);
  for (const configure of [
    "focus.configure({navParticipation:'never'});",
    'focus.configure({});',
    "focus.configure({navParticipation:def.derive<string>('unbounded',()=> 'auto')} as any);",
  ])
    assert.equal(produce({ kind: 'host' }, configure).status, 'unavailable');
  assert.equal(
    produce({ kind: 'host' }, "focus.configure({navParticipation:'none'});").status,
    'produced'
  );
  const roving = produce(
    { kind: 'host' },
    'focus.configure({navParticipation:nav});focus.roving({active:true});'
  );
  assert.equal(roving.status, 'produced', JSON.stringify(roving.diagnostics));
  assert.throws(() => emitGpui(roving.component), /navParticipation.*focus-roving/);
  for (const [target, emit] of Object.entries(emitters))
    typecheckNativeModule(emit(roving.component), target);
});

test('all DOM emitters preserve focus requests and facts while auto/none changes only sequential navigation', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const modules = {
      host: emit(ir({ kind: 'host' })),
      button: emit(ir({ kind: 'declared', tag: 'button' })),
    };
    for (const output of Object.values(modules)) typecheckNativeModule(output, target);
    const traces = await inputTraces(
      browser,
      target,
      'Fixture',
      modules,
      async ({ target, name }) => {
        const c = window.consumer,
          Component = c[name],
          host = document.body.appendChild(document.createElement('main'));
        let update, dispose, handle;
        const initial = { tabbable: false, disabled: false };
        if (target === 'react') {
          const root = c.createRoot(host),
            ref = { current: null };
          update = (p) => c.flushSync(() => root.render(c.createElement(Component, { ...p, ref })));
          handle = () => ref.current;
          dispose = () => c.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const props = c.ref(initial),
            ref = c.ref();
          const app = c.createApp({ render: () => c.h(Component, { ...props.value, ref }) });
          app.mount(host);
          update = async (p) => {
            props.value = p;
            await c.nextTick();
          };
          handle = () => ref.value;
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          let props = initial;
          const vm = new c.Vue({ render: (h) => h(Component, { props, ref: 'child' }) }).$mount(
            host.appendChild(document.createElement('div'))
          );
          update = async (p) => {
            props = p;
            vm.$forceUpdate();
            await c.Vue.nextTick();
          };
          handle = () => vm.$refs.child.handle;
          dispose = () => vm.$destroy();
        } else {
          customElements.define(`navigation-${name}`, Component);
          const shell = document.createElement(`navigation-${name}`);
          Object.assign(shell, initial);
          host.append(shell);
          update = async (p) => {
            Object.assign(shell, p);
            await Promise.resolve();
          };
          handle = () => shell;
          dispose = () => shell.remove();
        }
        const settle = async () => {
          await Promise.resolve();
          if (c.nextTick) await c.nextTick();
          await Promise.resolve();
        };
        await update(initial);
        const surface = host.querySelector('[data-pui-root-layout]');
        const trace = [];
        trace.push(surface.tabIndex);
        handle().focusSelf();
        await settle();
        trace.push(document.activeElement === surface, handle().focused);
        await update({ tabbable: true, disabled: false });
        trace.push(surface.tabIndex);
        await update(initial);
        trace.push(surface.tabIndex, handle().focused);
        handle().blurSelf();
        await settle();
        await update({ tabbable: true, disabled: true });
        handle().focusSelf();
        await settle();
        trace.push(surface.tabIndex, document.activeElement === surface, handle().focused);
        dispose();
        host.remove();
        return trace;
      }
    );
    for (const trace of Object.values(traces))
      assert.deepEqual(trace, [-1, true, true, 0, -1, true, -1, false, false], target);
  }
});

test('Flutter navigation policy preserves explicit focus while changing traversal eligibility', (t) => {
  project(
    t,
    'focus_navigation',
    { 'fixture.dart': emitFlutter(ir({ kind: 'host' })) },
    `
void main() {
  testWidgets('auto and none are independent of disabled', (tester) async {
    final key = GlobalKey<FixtureState>();
    Future<void> show(bool tabbable, bool disabled) => tester.pumpWidget(
      Directionality(textDirection: TextDirection.ltr, child:
        Fixture(key:key, tabbable:tabbable, disabled:disabled)));
    Focus target() => tester.widget<Focus>(find.descendant(
      of:find.byType(Fixture), matching:find.byType(Focus)).first);
    await show(false, false);
    expect(target().skipTraversal, isTrue);
    key.currentState!.handle.focusSelf(); await tester.pump();
    expect(key.currentState!.handle.focused, isTrue);
    await show(true, false); expect(target().skipTraversal, isFalse);
    await show(false, false); expect(target().skipTraversal, isTrue);
    expect(key.currentState!.handle.focused, isTrue);
    key.currentState!.handle.blurSelf(); await tester.pump();
    await show(true, true); key.currentState!.handle.focusSelf(); await tester.pump();
    expect(target().canRequestFocus, isFalse);
    expect(key.currentState!.handle.focused, isFalse);
  });
}`
  );
});
