import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';
import { validateComponent } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { chromium } from 'playwright-core';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

test('四个 Web 目标生成带约束的记录输入和独立的同步返回副本', () => {
  const component = produced(transport());
  for (const [target, emit] of Object.entries(emitters)) {
    const code = emit(component);
    assert.match(code, /captureRecord/);
    assert.match(code, /readDynamic/);
    assert.match(code, /publicRecord/);
    typecheckNativeModule([code], target);
  }
});

test('Flutter 与 GPUI 的方法直接返回结果，参数按声明的分支校验', () => {
  const component = produced(transport());
  const dart = emitFlutter(component);
  const rust = emitGpui(component);
  assert.match(dart, /ProtoOpenRecord\? read\(/);
  assert.match(dart, /protoSyncValue\(/);
  assert.match(dart, /\.checkDomain\(/);
  assert.match(dart, /\.withKey\(/);
  assert.match(rust, /fn read\([\s\S]*?-> p::ValueCompletion</);
  assert.match(rust, /\.admitted\(/);
  assert.match(rust, /\.with_key\(/);
});

test('Flutter 真实组件保留记录顺序、同步返回和事件隔离', (t) => {
  const env = sdk(t);
  if (!env) return;
  writeFileSync(path.join(env.dir, 'lib/choices.dart'), emitFlutter(produced(transport())));
  writeFileSync(
    path.join(env.dir, 'test/choices_test.dart'),
    `
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/choices.dart';
import 'package:ledger_probe/proto_support.dart';
void main() {
  testWidgets('有序记录', (tester) async {
    final key = GlobalKey<ChoicesState>();
    final events = <ProtoOpenRecord>[];
    await tester.pumpWidget(Directionality(textDirection: TextDirection.ltr,
      child: Choices(key: key, onChanged: events.add)));
    final handle = key.currentState!.handle;
    final original = ['first'];
    handle.put('20', ProtoDynamicValue(original));
    original.add('outside');
    handle.put('3', ProtoDynamicValue(null));
    handle.put('20', ProtoDynamicValue(-0.0));
    handle.put('__proto__', ProtoDynamicValue(true));
    expect(handle.read()!.values.keys, ['20', '3', '__proto__']);
    expect(handle.read()!.values['20'], ProtoDynamicValue(0.0));
    expect(events.first.values['20'], ProtoDynamicValue(['first']));
    expect(() => events.first.values.clear(), throwsUnsupportedError);
    expect(() => handle.put('bad', ProtoDynamicValue(['x', 1])), throwsArgumentError);
    expect(() => ProtoDynamicValue(double.infinity), throwsArgumentError);
    expect(() => ProtoDynamicValue(String.fromCharCode(0xd800)), throwsArgumentError);
    expect(handle.clear()!.values, isEmpty);
    expect(events.length, 4);
    await tester.pumpWidget(const SizedBox());
    expect(handle.read(), isNull);
  });
}`
  );
  env.ok(flutter, ['--suppress-analytics', 'test', '--no-pub', 'test/choices_test.dart']);
});

test('四个 Web 目标的事件快照和独立可写方法结果在往返后仍然隔离', async (t) => {
  const component = produced(transport());
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const trace = await inputTraces(
      browser,
      target,
      'Choices',
      { compiled: emit(component) },
      ({ target, name }) => {
        const { createElement, createRoot, flushSync, createApp, h, ref, Vue } = window.consumer;
        const Part = window.consumer[name];
        const host = document.body.appendChild(document.createElement('main'));
        const events = [];
        const onChanged = (value) => events.push(value);
        let api;
        if (target === 'react') {
          const root = createRoot(host);
          flushSync(() =>
            root.render(
              createElement(Part, {
                ref: (v) => {
                  api = v;
                },
                onChanged,
              })
            )
          );
        } else if (target === 'vue2') {
          const vm = new Vue({
            render: (create) => create(Part, { ref: 'part', on: { changed: onChanged } }),
          }).$mount(host.appendChild(document.createElement('div')));
          api = vm.$refs.part.handle;
        } else if (target === 'vue3') {
          const held = ref();
          createApp({ render: () => h(Part, { ref: held, onChanged }) }).mount(host);
          api = held.value;
        } else {
          customElements.define('test-choices', Part);
          api = document.createElement('test-choices');
          api.addEventListener('changed', (event) => onChanged(event.detail));
          host.append(api);
        }
        const external = ['original'];
        api.put('__proto__', external);
        external.push('outside');
        api.put('constructor', null);
        api.put('20', 1);
        api.put('3', true);
        api.put('20', [2]);
        const copy = api.read();
        copy.__proto__.push('edited');
        copy.constructor = 'edited';
        const again = api.read();
        const invalid = [Infinity, NaN, ['a', 3], ['\ud800'], [null], new Array(2), () => 0, {}];
        const cycle = [];
        cycle.push(cycle);
        invalid.push(cycle);
        const rejected = invalid.map((value) => {
          try {
            api.put('bad', value);
            return false;
          } catch {
            return true;
          }
        });
        return [
          Object.getPrototypeOf(copy) === null,
          copy.__proto__,
          copy.constructor,
          again.__proto__,
          again.constructor,
          again['20'],
          again['3'],
          events.length,
          Object.isFrozen(events[0]),
          Object.isFrozen(events[0].__proto__),
          events[0].__proto__,
          rejected,
          Object.keys(api.clear()),
          Object.hasOwn(api.read(), 'bad'),
        ];
      }
    );
    assert.deepEqual(
      trace.compiled,
      [
        true,
        ['original', 'edited'],
        'edited',
        ['original'],
        null,
        [2],
        true,
        5,
        true,
        true,
        ['original'],
        Array(9).fill(true),
        [],
        false,
      ],
      target
    );
  }
});

const entry = new URL('./fixtures/authoring-dynamic-records/choices.proto.ts.txt', import.meta.url);
const compile = (body, domain = 'string | number | boolean | string[] | number[] | null') =>
  authoredSource(
    entry,
    'Choices',
    'default',
    () => `
    import { createAnatomyFamily, data, definePrototype } from '@proto.ui/core/authoring';
    type Choice = ${domain};
    type Values = Record<string, Choice>;
    export default definePrototype({ name: 'choices', setup(def) {
      ${body}
      return (r) => r.el('div', {}, []);
    }});`
  );

const transport = (domain) =>
  authoredSource(
    entry,
    'Choices',
    'default',
    domain
      ? (source) => source.replace(/type Choice = [^;]+;/, `type Choice = ${domain};`)
      : undefined
  );

function produced(result) {
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  validateComponent(result.component);
  return result.component;
}

test('开放记录在状态、事件和同步方法中共用同一个规范化动态值域', () => {
  const component = produced(transport());
  const records = component.types.filter((type) => type.kind === 'open-record');
  assert.equal(records.length, 1);
  const choice = component.types[Number(records[0].value.slice(5))];
  assert.equal(choice.kind, 'dynamic');
  assert.deepEqual(choice.shape, {
    oneOf: ['boolean', 'null', 'number', 'string', { list: 'number' }, { list: 'string' }],
  });
  for (const invalid of [{ oneOf: [] }, { list: 'unknown' }, { enum: ['a'] }]) {
    const forged = structuredClone(component);
    forged.types.find((type) => type.kind === 'dynamic').shape = invalid;
    assert.throws(() => validateComponent(forged), /dynamic/i);
  }
  const forged = structuredClone(component);
  forged.types.find((type) => type.kind === 'open-record').value = 'text';
  assert.throws(() => validateComponent(forged), /dynamic/i);
});

test('开放记录上下文字面量按声明域校验键值并保留键位置', () => {
  const component = produced(
    compile(`
    const values = def.state.define<Values>('values', { initialize: () => ({ b: 'x', a: 1 }) });
    def.expose.state('values', values);
  `)
  );
  assert.ok(component.types.some((type) => type.kind === 'open-record'));
  const bad = compile(`
    const values = def.state.define<Values>('values', { initialize: () => ({ bad: () => 1 }) });
    def.expose.state('values', values);
  `);
  assert.equal(bad.status, 'unavailable');
});

test('动态角色声明只能读取结构相同的暴露状态', () => {
  const role = (shape, exposed) =>
    authoredSource(
      entry,
      'Choices',
      'default',
      () => `
    import { createAnatomyFamily, data, definePrototype } from '@proto.ui/core/authoring';
    type Choice = string | number | boolean | string[] | number[] | null;
    const family = createAnatomyFamily('Choices', { roles: {
      root: { states: { value: { dynamic: ${shape} } } },
    } });
    export default definePrototype({ name: 'choices', setup(def) {
      def.anatomy.claim(family, { role: 'root' });
      ${exposed}
      return (r) => r.el('div', {}, []);
    }});`
    );
  const domain = `{ oneOf: ['string', 'boolean', {list:'number'}, 'number', {list:'string'}, 'null'] }`;
  const expose = `const value = def.state.define<Choice>('value', { initialize: () => null });
    def.expose.state('value', value);`;
  const ir = produced(role(domain, expose));
  const field = ir.families[0].roles[0].states[0];
  assert.equal(ir.types[Number(field.type.slice(5))].kind, 'dynamic');
  field.type = 'data:999';
  assert.throws(() => validateComponent(ir), /role state value/i);
  for (const [result, expected] of [
    [role(domain, ''), /exposed state value/],
    [role(`{oneOf:['string','number']}`, expose), /dynamic shape/],
    [
      role(
        domain,
        `const value = def.state.define<string>('value', {initialize: () => ''}); def.expose.state('value', value);`
      ),
      /dynamic shape/,
    ],
    [role(`{oneOf:['string',{enum:['x']}]}`, expose), /dynamic\.oneOf\[1\]|'enum' does not exist/],
  ]) {
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some((d) => d.location && expected.test(d.message)),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('无上下文的空记录与非法开放记录成员有源位置诊断', () => {
  for (const result of [
    compile(`def.action('bad', () => { const empty = data.emptyRecord(); });`),
    compile(`def.action('bad', () => { const empty = data.emptyRecord<{ label: string }>(); });`),
    compile(
      `def.action('bad', () => { const mixed: { [key: string]: Choice; n: Choice } = data.emptyRecord(); });`
    ),
    compile(
      `def.state.define<Record<string, { label: string }>>('bad', { initialize: () => ({}) });`
    ),
    ...['unknown', '() => void', '{ label: string }', '(string | number)[]'].map((domain) =>
      transport(domain)
    ),
  ]) {
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some((d) => d.location && /record/i.test(d.message)),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('带索引签名与具名字段的普通类型仍按封闭记录编译', () => {
  const component = produced(
    compile(`
    def.state.define<{ [key: string]: string; n: string }>('tokens', { initialize: () => ({ n: 'a' }) });
  `)
  );
  assert.ok(
    component.types.some((t) => t.kind === 'record' && t.fields.some((f) => f.name === 'n'))
  );
});
