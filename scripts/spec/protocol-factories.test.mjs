import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import {
  factoryCalls,
  protocolFactories,
  resolveFactoryDeclarations,
} from './protocol-factories.mjs';

function inspect(file, text) {
  const source = path.resolve(file);
  const ast = ts.createSourceFile(source, text, ts.ScriptTarget.Latest, true);
  const kinds = new Map([
    ['definePrototype', 'prototype'],
    ['defineAsHook', 'asHook'],
  ]);
  return {
    source,
    factories: protocolFactories(ast, (callee) => kinds.get(callee.text)),
    calls: factoryCalls(ast),
    concrete: [],
    topLevelDynamicDeclarations: 0,
  };
}

test('将通过具名导入的固定协议名归给调用文件，保留重复项和动态名称诊断', () => {
  const factory = inspect(
    'factory.ts',
    `
    export function pair(first, second, setup) {
      const hook = defineAsHook({ name: second, setup });
      const proto = definePrototype({ name: first, setup });
      return { hook, proto };
    }
  `
  );
  const part = inspect(
    'part.proto.ts',
    `
    import { pair as make } from './factory';
    const first = make('entry', 'hook', setup);
    const second = make('entry', dynamic, setup);
    function nested() { const ignored = make('nested', 'nested-hook', setup); }
  `
  );
  resolveFactoryDeclarations([part, factory]);
  assert.deepEqual(factory.concrete, []);
  assert.deepEqual(part.concrete, [
    { kind: 'asHook', name: 'hook' },
    { kind: 'prototype', name: 'entry' },
    { kind: 'prototype', name: 'entry' },
  ]);
  assert.equal(part.topLevelDynamicDeclarations, 1);
});

test('不把条件声明、名称改写、同名其他模块或可覆盖的名称当成静态协议', () => {
  const factory = inspect(
    'factory.ts',
    `
    export function choose(name) { if (ready) { const x = definePrototype({ name: name }); } }
    export function rewrite(name) { const x = defineAsHook({ name: name + '-hook' }); }
    export function spread(name) { const x = definePrototype({ name: name, ...options }); }
    export function valid(name) { const x = defineAsHook({ name: name }); }
  `
  );
  const part = inspect(
    'part.proto.ts',
    `
    import { choose, rewrite, spread } from './factory';
    import { valid } from './other';
    const a = choose('a'), b = rewrite('b'), c = spread('c'), d = valid('d');
  `
  );
  resolveFactoryDeclarations([factory, part]);
  assert.deepEqual(part.concrete, []);
});
