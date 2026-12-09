import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createHookSourceModuleContext } from '../src/services/hook-source-module';
import { createHookSourceSummaryContext } from '../src/services/hook-source-summary';

function parse(text: string, fileName = path.resolve('write-index-fixture.ts')) {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
}
function calls(source: ts.SourceFile, names: string[]) {
  const result: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      names.includes(node.expression.text)
    )
      result.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}
function lastCall(source: ts.SourceFile): ts.CallExpression {
  const statement = source.statements.at(-1);
  if (
    !statement ||
    !ts.isExpressionStatement(statement) ||
    !ts.isCallExpression(statement.expression)
  ) {
    throw new Error('expected final statement to be a call expression');
  }
  return statement.expression;
}
const factory = `import { defineAsHook } from '@proto.ui/core';
const asFacts = defineAsHook({ name: 'facts', setup() {} });`;

describe('operation-owned write syntax index', () => {
  it.each([
    ['assignment', 'asFacts = other;'],
    ['compound assignment', 'asFacts += other;'],
    ['logical assignment', 'asFacts ||= other;'],
    ['array destructuring', '[asFacts] = other;'],
    ['object destructuring', '({ value: asFacts } = other);'],
    ['shorthand destructuring', '({ asFacts } = other);'],
    ['rest destructuring', '[...asFacts] = other;'],
    ['default destructuring', '[asFacts = other] = values;'],
    ['prefix update', '++asFacts;'],
    ['postfix update', 'asFacts--;'],
    ['for of', 'for (asFacts of values) {}'],
    ['for in', 'for (asFacts in values) {}'],
    ['nested captured write', 'function later() { asFacts = other; }'],
    ['uncertain branch', 'if (unknown) asFacts = other;'],
  ])('retains rejection for %s', (_label, write) => {
    const source = parse(`${factory}\n${write}\nasFacts();`);
    const context = createHookSourceSummaryContext();
    expect(context.isAuthoredProducerCall(calls(source, ['asFacts'])[0], source)).toBe(false);
  });

  it.each([
    'function nested(asFacts) { asFacts = other; }',
    '{ let asFacts; asFacts = other; }',
    'for (let asFacts of values) { asFacts++; }',
    'try {} catch (asFacts) { asFacts = other; }',
    'function nested(asFacts) { var asFacts = other; }',
  ])('does not confuse another binding with the producer: %s', (write) => {
    const source = parse(`${factory}\n${write}\nasFacts();`);
    const context = createHookSourceSummaryContext();
    expect(context.isAuthoredProducerCall(calls(source, ['asFacts'])[0], source)).toBe(true);
  });

  it('resolves a stable alias but rejects replacement of that alias', () => {
    for (const changed of [false, true]) {
      const source = parse(
        `${factory}\nconst held = asFacts; ${changed ? 'held = other;' : ''} held();`
      );
      const context = createHookSourceSummaryContext();
      expect(context.isAuthoredProducerCall(calls(source, ['held'])[0], source)).toBe(!changed);
    }
  });

  it('traverses irrelevant syntax once across different binding proofs', () => {
    const names = Array.from({ length: 12 }, (_, index) => `asFacts${index}`);
    const source = parse(`import { defineAsHook } from '@proto.ui/core'; void irrelevant;
      ${names.map((name) => `const ${name} = defineAsHook({setup(){}});`).join('\n')}
      ${names.map((name) => `${name}();`).join('\n')}`);
    const queries = calls(source, names);
    const marker = source.statements[1];
    if (!ts.isExpressionStatement(marker) || !ts.isVoidExpression(marker.expression))
      throw Error('missing traversal marker');
    const node = marker.expression;
    const expression = node.expression;
    let visits = 0;
    Object.defineProperty(node, 'expression', {
      get() {
        visits++;
        return expression;
      },
    });
    const context = createHookSourceSummaryContext();
    expect(context.isAuthoredProducerCall(queries[0], source)).toBe(true);
    const first = visits;
    expect(first).toBeGreaterThan(0);
    for (const query of queries.slice(1))
      expect(context.isAuthoredProducerCall(query, source)).toBe(true);
    expect(visits).toBe(first);
  });

  it('uses replacement SourceFile identity and a fresh operation, not a file path cache', () => {
    const before = parse(`${factory}\nasFacts();`);
    const after = parse(`${factory}\nfunction later() { asFacts = other; }\nasFacts();`);
    const context = createHookSourceSummaryContext();
    expect(context.isAuthoredProducerCall(calls(before, ['asFacts'])[0], before)).toBe(true);
    context.registerSource(after);
    expect(context.isAuthoredProducerCall(calls(after, ['asFacts'])[0], after)).toBe(false);
    const fresh = createHookSourceSummaryContext();
    expect(fresh.isAuthoredProducerCall(calls(after, ['asFacts'])[0], after)).toBe(false);
    expect(fresh.isAuthoredProducerCall(calls(before, ['asFacts'])[0], before)).toBe(true);
  });
});

describe('holder member write and wrapped-call soundness', () => {
  const holderPrefix = `import { defineAsHook } from '@proto.ui/core';
declare const externalMutate: () => void;
declare const other: typeof defineAsHook;
declare const values: unknown[];
const holder = {
  defineAsHook,
  mutate: externalMutate,
};`;

  it.each([
    ['parenthesized method call', '(holder.mutate)();'],
    ['non-null asserted method call', 'holder.mutate!();'],
    ['as-cast method call', '(holder.mutate as () => void)();'],
    ['satisfies-wrapped method call', '(holder.mutate satisfies () => void)();'],
    ['parenthesized element-access method call', "(holder['mutate'])();"],
    ['optional-chained parenthesized method call', '(holder.mutate)?.();'],
    ['satisfies-wrapped direct assignment', '(holder.defineAsHook satisfies any) = other;'],
    ['satisfies-wrapped delete', 'delete (holder.defineAsHook satisfies any);'],
    ['satisfies-wrapped array destructuring', '[(holder.defineAsHook satisfies any)] = values;'],
    [
      'satisfies-wrapped object destructuring',
      '({ value: (holder.defineAsHook satisfies any) } = values as any);',
    ],
  ])('rejects same-module holder conflict through %s', (_label, mutation) => {
    const source = parse(
      `${holderPrefix}\n${mutation}\nholder.defineAsHook({ name: 'facts', setup() {} });`
    );
    const context = createHookSourceModuleContext();
    const mod = context.moduleForSource(source);
    expect(context.isDefineAsHookReference(lastCall(source).expression, mod)).toBe(false);
  });

  it.each([
    [
      'satisfies-wrapped holder method writing this member',
      `mutate: (function (this: any) { this.defineAsHook = other; }) satisfies (this: any) => void,`,
    ],
    [
      'satisfies-wrapped holder method invoking wrapped this sibling method',
      `mutate: externalMutate,
  run: (function (this: any) { (this.mutate)(); }) satisfies (this: any) => void,`,
    ],
  ])('rejects holder conflict inside %s', (_label, memberSnippet) => {
    const source = parse(`import { defineAsHook } from '@proto.ui/core';
declare const externalMutate: () => void;
declare const other: typeof defineAsHook;
const holder = {
  defineAsHook,
  ${memberSnippet}
};
holder.defineAsHook({ name: 'facts', setup() {} });`);
    const context = createHookSourceModuleContext();
    const mod = context.moduleForSource(source);
    expect(context.isDefineAsHookReference(lastCall(source).expression, mod)).toBe(false);
  });

  it.each([
    ['plain member call', "holder.defineAsHook({ name: 'facts', setup() {} });"],
    ['parenthesized member call', "(holder.defineAsHook)({ name: 'facts', setup() {} });"],
    ['non-null member call', "holder.defineAsHook!({ name: 'facts', setup() {} });"],
    [
      'satisfies-wrapped member call',
      "(holder.defineAsHook satisfies typeof defineAsHook)({ name: 'facts', setup() {} });",
    ],
  ])('retains acceptance for non-conflicting %s', (_label, invocation) => {
    const source = parse(`${holderPrefix}\n${invocation}`);
    const context = createHookSourceModuleContext();
    const mod = context.moduleForSource(source);
    expect(context.isDefineAsHookReference(lastCall(source).expression, mod)).toBe(true);
  });

  it.each([
    ['parenthesized method call', '(holder.mutate)();'],
    ['non-null asserted method call', 'holder.mutate!();'],
    ['as-cast method call', '(holder.mutate as () => void)();'],
    ['satisfies-wrapped method call', '(holder.mutate satisfies () => void)();'],
    ['parenthesized element-access method call', "(holder['mutate'])();"],
    ['satisfies-wrapped direct assignment', '(holder.defineAsHook satisfies any) = other;'],
    ['satisfies-wrapped delete', 'delete (holder.defineAsHook satisfies any);'],
    ['satisfies-wrapped array destructuring', '[(holder.defineAsHook satisfies any)] = values;'],
  ])('rejects cross-module holder conflict through %s', (_label, mutation) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pui-hook-source-write-'));
    try {
      const providerFile = path.join(dir, 'provider.ts');
      const consumerFile = path.join(dir, 'consumer.ts');
      writeFileSync(
        providerFile,
        `import { defineAsHook } from '@proto.ui/core';
declare const externalMutate: () => void;
export const holder = {
  defineAsHook,
  mutate: externalMutate,
};
`,
        'utf8'
      );
      const consumerText = `import { holder } from './provider';
declare const other: any;
declare const values: unknown[];
${mutation}
holder.defineAsHook({ name: 'facts', setup() {} });
`;
      writeFileSync(consumerFile, consumerText, 'utf8');
      const consumerSource = parse(consumerText, consumerFile);
      const context = createHookSourceModuleContext();
      const mod = context.moduleForSource(consumerSource);
      expect(context.isDefineAsHookReference(lastCall(consumerSource).expression, mod)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retains acceptance for non-conflicting cross-module wrapped factory calls', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pui-hook-source-write-'));
    try {
      const providerFile = path.join(dir, 'provider.ts');
      const consumerFile = path.join(dir, 'consumer.ts');
      writeFileSync(
        providerFile,
        `import { defineAsHook } from '@proto.ui/core';
declare const externalMutate: () => void;
export const holder = {
  defineAsHook,
  mutate: externalMutate,
};
`,
        'utf8'
      );
      const consumerText = `import { holder } from './provider';
(holder.defineAsHook)({ name: 'facts', setup() {} });
`;
      writeFileSync(consumerFile, consumerText, 'utf8');
      const consumerSource = parse(consumerText, consumerFile);
      const context = createHookSourceModuleContext();
      const mod = context.moduleForSource(consumerSource);
      expect(context.isDefineAsHookReference(lastCall(consumerSource).expression, mod)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
