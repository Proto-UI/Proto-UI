import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { isConstList, isVarList } from '../src/services/ast-utils';
import { constantModuleHasUnmodeledEffects } from '../src/services/constant-module-effects';
import { createHookSourceSummaryContext } from '../src/services/hook-source-summary';
import { scanRuleStateReadInventory } from '../src/services/lowered-hook-coverage';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function parse(text: string, fileName = 'constants.ts') {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
}

async function observeMembershipOverride(override: string) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-wave8-lifetime-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(
      path.join(directory, 'rows.ts'),
      "export const ROWS = ['nova', 'mira'] as const;"
    );
    const entry = `
      import { definePrototype, tw } from '@proto.ui/core';
      import { ROWS } from './rows';
      declare function unknown(): any;
      export default definePrototype({
        name: 'wave8-row-override',
        setup(def) {
          const active = def.state.enum('profile', 'nova', { options: ['nova', 'mira'] });
          def.expose.state('profile', active);
          ${override}
          if (ROWS.includes('nova')) {
            for (const profile of ROWS) {
              def.rule({
                when: (w) => w.state(active).eq(profile),
                intent: (i) => i.feedback.style.use(tw('bg-primary')),
              });
            }
          }
        },
      });
    `;
    const file = path.join(directory, 'entry.proto.ts');
    await writeFile(file, entry);
    const inventory = scanRuleStateReadInventory([file]);
    const evaluated = inventory.evaluated.filter(
      (item) => item.entryFile === file && !item.declarationOnly
    );
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      unresolved: evaluated.flatMap((item) => item.unresolved),
      variants: tokens.filter((t) => t.includes('data-[profile=')),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('cli wave-8 static analysis soundness regressions', () => {
  const replacement = 'function (this: any) { this[0] = unknown(); return false; }';

  it('positive control: closed membership check certifies both finite variants', async () => {
    const result = await observeMembershipOverride('');
    expect(result.unresolved).toEqual([]);
    expect(result.variants).toEqual([
      'data-[profile=mira]:bg-primary',
      'data-[profile=nova]:bg-primary',
    ]);
  });

  it.each([
    [
      'non-computed __proto__ literal property access',
      `const p: any = ({ __proto__: 1 }).__proto__; p.__lookupGetter__('__proto__').call([]).includes = ${replacement};`,
    ],
    [
      'non-computed string __proto__ literal destructuring',
      `const o: any = { '__proto__': 1 }; const { __proto__: p } = o; p.toString = ${replacement};`,
    ],
    [
      'Annex B __lookupGetter__ intrinsic',
      `({} as any).__lookupGetter__('__proto__').call([]).includes = ${replacement};`,
    ],
    ['Annex B __defineGetter__ intrinsic', `({} as any).__defineGetter__('x', () => unknown());`],
    ['window.top alias', `(window.top as any).Array.prototype.includes = ${replacement};`],
    [
      'document.defaultView alias',
      `(document.defaultView as any).Array.prototype.includes = ${replacement};`,
    ],
    ['parent global alias', `(parent as any).Array.prototype.includes = ${replacement};`],
    ['frames global alias', `(frames as any).Array.prototype.includes = ${replacement};`],
  ])('withholds finite-row certification on %s', async (_label, override) => {
    const result = await observeMembershipOverride(override);
    expect(result.unresolved.some((item) => item.reason === 'comparison')).toBe(true);
    expect(result.variants).toEqual([]);
  });

  it('rejects coercive/getter/iterator/external effects in constant modules even without modeled Core calls', async () => {
    const unsafeModules = [
      `export const names = { name: 'owned' };
       const ignored = { [{ toString() { names.name = external(); return 'x'; } } as any]: 'ok' };`,
      `export const names = { name: 'owned' };
       const ignored = { [{ toString() { names.name = external(); return 'x'; } } as any]() {} };`,
      `export const names = { name: 'owned' };
       const trap = { get x() { names.name = external(); return 'ok'; } };
       const ignored = trap.x;`,
      `export const names = { name: 'owned' };
       const ignored = { ...{ get x() { names.name = external(); return 'ok'; } } };`,
      `export const names = { name: 'owned' };
       const ignored = [...{ *[Symbol.iterator]() { names.name = external(); yield 'ok'; } }];`,
      `export const names = { name: 'owned' };
       const ignored = \`\${{ toString() { names.name = external(); return 'x'; } } as any}\`;`,
      `export const names = { name: 'owned' };
       const ignored = unknown.value;`,
      `export const names = { name: 'owned' };
       using resource = { [Symbol.dispose]() {} };`,
      `export const names = { name: 'owned' };
       export const ROWS = ['left', globalTrap ? 'right' : 'center'] as const;`,
      `export const names = { name: 'owned' };
       const trap = { get ok() { names.name = external(); return true; } };
       export const ROWS = ['left', trap.ok ? 'right' : 'center'] as const;`,
      `export const names = { name: 'owned' };
       const FLAG = true;
       export const ROWS = ['left', FLAG ? external() : 'center'] as const;`,
    ];
    for (const code of unsafeModules) {
      expect(constantModuleHasUnmodeledEffects(parse(code)), code).toBe(true);
    }

    // Positive controls: passive constant modules without modeled Core calls remain admitted.
    const safeModules = [
      `export const ROWS = ['a', 'b'] as const;
       export const MORE = [...ROWS, 'c'] as const;`,
      `const BASE = { a: 'p-1' };
       export const EXTENDED = { ...BASE, b: 'p-2' };
       const PREFIX = 'hot';
       export const KEY = \`\${PREFIX}-1\`;`,
      `const FLAG = true;
       export const ROWS = ['left', FLAG ? 'right' : 'center'] as const;`,
      `import { pick } from './flag';
       export const ROWS = ['left', pick ? 'right' : 'center'] as const;`,
    ];
    for (const code of safeModules) {
      expect(constantModuleHasUnmodeledEffects(parse(code)), code).toBe(false);
    }

    // End-to-end verification: token table module with a top-level getter read must not emit lowered selector.
    const directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'pui-wave8-const-effects-'))
    );
    try {
      await writeFile(
        path.join(directory, 'tsconfig.json'),
        JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
      );
      await writeFile(
        path.join(directory, 'names.ts'),
        `declare function external(): string;
         export const names = { name: 'owned' };
         const trap = { get x() { names.name = external(); return 'ok'; } };
         const ignored = trap.x;`
      );
      const entry = path.join(directory, 'entry.proto.ts');
      await writeFile(
        entry,
        `import { definePrototype, tw } from '@proto.ui/core';
         import { names } from './names';
         export default definePrototype({
           name: 'wave8-const-effects',
           setup(def) {
             const s = def.state.enum(names.name, 'hot', { options: ['hot'] });
             def.expose.state(names.name, s);
             def.rule({
               when: (w) => w.state(s).eq('hot'),
               intent: (i) => i.feedback.style.use(tw('opacity-50')),
             });
           },
         });`
      );
      const tokens = await collectProtoStyleTokensFromFiles([entry]);
      expect(tokens).not.toContain('data-[owned=hot]:opacity-50');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('treats using and await using as block-scoped rather than var in isVarList', () => {
    const declLists = (code: string) => {
      const source = parse(code, 'decl-flags.ts');
      const lists: ts.VariableDeclarationList[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclarationList(node)) lists.push(node);
        ts.forEachChild(node, visit);
      };
      visit(source);
      return lists;
    };

    // `using` (NodeFlags.Using === 4) is block-scoped, never function-scoped `var`.
    // `await using` (NodeFlags.AwaitUsing === 6 === Const | Using) is never pure `const`.
    expect(isVarList(declLists('var a = 1;')[0]!)).toBe(true);
    expect(isVarList(declLists('let a = 1;')[0]!)).toBe(false);
    expect(isVarList(declLists('const a = 1;')[0]!)).toBe(false);
    expect(isVarList(declLists('using a = res;')[0]!)).toBe(false);
    expect(isVarList(declLists('await using a = res;')[0]!)).toBe(false);

    expect(isConstList(declLists('var a = 1;')[0]!)).toBe(false);
    expect(isConstList(declLists('let a = 1;')[0]!)).toBe(false);
    expect(isConstList(declLists('const a = 1;')[0]!)).toBe(true);
    expect(isConstList(declLists('using a = res;')[0]!)).toBe(false);
    expect(isConstList(declLists('await using a = res;')[0]!)).toBe(false);
  });

  it('rejects await using as a stable const producer binding in hook-source-summary', () => {
    const findCall = (source: ts.SourceFile, name: string): ts.CallExpression => {
      let found: ts.CallExpression | null = null;
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === name
        )
          found = node;
        ts.forEachChild(node, visit);
      };
      visit(source);
      if (!found) throw new Error(`missing call to ${name}`);
      return found;
    };
    const constProducer = parse(
      `import { defineAsHook } from '@proto.ui/core';
       const asFacts = defineAsHook({ name: 'facts', setup() {} });
       asFacts();`,
      path.resolve('const-producer.ts')
    );
    const awaitUsingProducer = parse(
      `import { defineAsHook } from '@proto.ui/core';
       await using asFacts = defineAsHook({ name: 'facts', setup() {} }) as any;
       asFacts();`,
      path.resolve('await-using-producer.ts')
    );
    const summaryContext = createHookSourceSummaryContext();
    expect(
      summaryContext.isAuthoredProducerCall(findCall(constProducer, 'asFacts'), constProducer)
    ).toBe(true);
    expect(
      summaryContext.isAuthoredProducerCall(
        findCall(awaitUsingProducer, 'asFacts'),
        awaitUsingProducer
      )
    ).toBe(false);
  });

  it('withholds finite-row certification when ROWS is declared with await using', async () => {
    const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-wave15-await-using-')));
    try {
      await writeFile(
        path.join(directory, 'tsconfig.json'),
        JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
      );
      const entry = path.join(directory, 'entry.proto.ts');
      await writeFile(
        entry,
        `import { definePrototype, tw } from '@proto.ui/core';
         await using ROWS = ['nova', 'mira'] as any;
         export default definePrototype({
           name: 'wave15-await-using-rows',
           setup(def) {
             const active = def.state.enum('profile', 'nova', { options: ['nova', 'mira'] });
             def.expose.state('profile', active);
             for (const profile of ROWS) {
               def.rule({
                 when: (w) => w.state(active).eq(profile),
                 intent: (i) => i.feedback.style.use(tw('bg-primary')),
               });
             }
           },
         });`
      );
      const inventory = scanRuleStateReadInventory([entry]);
      const evaluated = inventory.evaluated.filter(
        (item) => item.entryFile === entry && !item.declarationOnly
      );
      const tokens = await collectProtoStyleTokensFromFiles([entry]);
      expect(evaluated.flatMap((item) => item.unresolved).length).toBeGreaterThan(0);
      expect(tokens.filter((t) => t.includes('data-[profile='))).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
