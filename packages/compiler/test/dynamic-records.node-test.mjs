import assert from 'node:assert/strict';
import test from 'node:test';
import { validateComponent } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

test('四个 Web 目标生成带约束的记录输入和独立的同步返回副本', () => {
  const component = produced(compile(transport));
  for (const [target, emit] of Object.entries(emitters)) {
    const code = emit(component);
    assert.match(code, /captureRecord/);
    assert.match(code, /readDynamic/);
    assert.match(code, /publicRecord/);
    typecheckNativeModule([code], target);
  }
});

const entry = new URL('./fixtures/authoring-bidi-text/text.proto.ts.txt', import.meta.url);
const compile = (body, domain = 'string | number | boolean | string[] | number[] | null') =>
  authoredSource(entry, 'Choices', 'default', () => `
    import { createAnatomyFamily, data, definePrototype } from '@proto.ui/core/authoring';
    type Choice = ${domain};
    type Values = Record<string, Choice>;
    export default definePrototype({ name: 'choices', setup(def) {
      ${body}
      return (r) => r.el('div', {}, []);
    }});`);

const transport = `
  const values = def.state.define<Values>('values', { initialize: () => data.emptyRecord<Choice>() });
  const changed = def.expose.event<Values>('changed');
  const put = def.action<[string, Choice], void>('put', (run, key, value) => {
    const next = data.withKey(run.get(values), key, value);
    run.set(values, next);
    run.emit(changed, next);
  });
  const read = def.action<[], Values>('read', (run) => run.get(values));
  const clear = def.action<[], Values>('clear', () => data.emptyRecord());
  def.expose.action('put', put);
  def.expose.method('read', read);
  def.expose.method('clear', clear);
`;

function produced(result) {
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  validateComponent(result.component);
  return result.component;
}

test('开放记录在状态、事件和同步方法中共用同一个规范化动态值域', () => {
  const component = produced(compile(transport));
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

test('无上下文的空记录与非法开放记录成员有源位置诊断', () => {
  for (const result of [
    compile(`def.action('bad', () => { const empty = data.emptyRecord(); });`),
    ...['unknown', '() => void', '{ label: string }', '(string | number)[]'].map((domain) =>
      compile(transport, domain)
    ),
  ]) {
    assert.equal(result.status, 'unavailable');
    assert.ok(result.diagnostics.some((d) => d.location && /record/i.test(d.message)),
      JSON.stringify(result.diagnostics));
  }
});
