import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { isConditionallyReached } from '../src/services/ast-utils';
import { createHookSourceModuleContext } from '../src/services/hook-source-module';
import { createHookSourceMetadataCreationGuard } from '../src/services/hook-source-metadata-creation';
import {
  createHookSourceSummaryContext,
  hookSourceCallMutation,
} from '../src/services/hook-source-summary';
import { scanRuleStateReads } from '../src/services/lowered-hook-coverage';

function parse(text: string, file = path.resolve('wave6-fixture.ts'), scriptKind?: ts.ScriptKind) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
}

function collectNodes<T extends ts.Node>(root: ts.Node, guard: (node: ts.Node) => node is T): T[] {
  const out: T[] = [];
  const visit = (node: ts.Node): void => {
    if (guard(node)) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
}

describe('cli wave-6 static analysis regressions', () => {
  describe('Object.assign call mutation & live versions', () => {
    it('rejects optional-chain calls and spread arguments in hookSourceCallMutation', () => {
      const src = parse(`
        Object.assign(target, a);
        Object.assign?.(target, a);
        Object?.assign(target, a);
        Object.assign(target, ...rest);
        Object.assign(...args);
      `);
      const calls = collectNodes(src, ts.isCallExpression);
      expect(calls.map((call) => hookSourceCallMutation(call))).toEqual([
        { kind: 'copy', target: 0, sources: [1] },
        { kind: 'unknown' },
        { kind: 'unknown' },
        { kind: 'unknown' },
        { kind: 'unknown' },
      ]);
    });

    it('invalidates all live target versions and rejects multi-version sources in Object.assign', async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'pui-wave6-assign-'));
      try {
        await writeFile(
          path.join(dir, 'producer.ts'),
          `import { defineAsHook } from '@proto.ui/core';
           export const asAlpha = defineAsHook({
             name: 'as-alpha',
             setup(d) {
               d.state.bool('alpha', false);
               d.state.bool('beta', false);
             },
             projectHandle(r) {
               return { a: r.stateHandles.alpha, b: r.stateHandles.beta };
             },
           });
           export const asBeta = defineAsHook({
             name: 'as-beta',
             setup(d) {
               d.state.bool('gamma', false);
             },
             projectHandle(r) {
               return { a: r.stateHandles.gamma };
             },
           });`
        );

        const scan = (code: string) => {
          const summary = createHookSourceSummaryContext();
          return scanRuleStateReads(code, path.join(dir, 'consumer.proto.ts'), summary);
        };

        // Positive control: single-version proven copy still certifies the copied state.
        const provenCopy = scan(`
          import { asAlpha, asBeta } from './producer';
          const src = asBeta();
          const dst = asAlpha();
          Object.assign(dst, src);
          def.rule({
            when: (w) => w.state(dst.a).eq(true),
            intent: (i) => i.feedback.style.use(tw('bg-primary')),
          });
        `);
        expect(provenCopy.usages).toEqual([{ hook: 'asBeta', state: 'gamma' }]);
        expect(provenCopy.unresolved).toEqual([]);

        // 1. Target has two live versions (after conditional mutation), then Object.assign(target, unknown).
        // Previously only the latest version was invalidated while the earlier live version stayed falsely proven.
        const multiTarget = scan(`
          import { asAlpha } from './producer';
          declare const cond: boolean;
          declare const extra: Record<string, unknown>;
          const box = asAlpha();
          if (cond) {
            box.a = box.b;
          }
          Object.assign(box, extra);
          def.rule({
            when: (w) => w.state(box.a).eq(true),
            intent: (i) => i.feedback.style.use(tw('bg-primary')),
          });
        `);
        expect(multiTarget.usages).toEqual([]);
        expect(multiTarget.unresolved).toHaveLength(1);

        // 2. Source has two live versions because of a conditional mutation; Object.assign must not copy one branch.
        const multiSource = scan(`
          import { asAlpha, asBeta } from './producer';
          declare const cond: boolean;
          declare const opaque: unknown;
          const src = asBeta();
          const dst = asAlpha();
          if (cond) {
            (src as any).a = opaque;
          }
          Object.assign(dst, src);
          def.rule({
            when: (w) => w.state(dst.a).eq(true),
            intent: (i) => i.feedback.style.use(tw('bg-primary')),
          });
        `);
        expect(multiSource.usages).toEqual([]);
        expect(multiSource.unresolved).toHaveLength(1);

        // 3. Object.assign with spread argument must invalidate target members rather than keeping stale proof.
        const spreadAssign = scan(`
          import { asAlpha } from './producer';
          declare const patches: Record<string, unknown>[];
          const box = asAlpha();
          Object.assign(box, ...patches);
          def.rule({
            when: (w) => w.state(box.a).eq(true),
            intent: (i) => i.feedback.style.use(tw('bg-primary')),
          });
        `);
        expect(spreadAssign.usages).toEqual([]);
        expect(spreadAssign.unresolved).toHaveLength(1);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });

  describe('isConditionallyReached', () => {
    it('marks ForStatement incrementor and optional chains as conditionally reached', () => {
      const forSrc = parse('for (let i = 0; i < n; x = 1) { y = 2; }');
      const [initDecl] = collectNodes(forSrc, ts.isVariableDeclaration);
      const [forStmt] = collectNodes(forSrc, ts.isForStatement);
      const assignments = collectNodes(
        forSrc,
        (n): n is ts.BinaryExpression =>
          ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken
      );
      expect(isConditionallyReached(initDecl)).toBe(false);
      expect(isConditionallyReached(forStmt.condition!)).toBe(false);
      expect(isConditionallyReached(assignments[0])).toBe(true); // incrementor: x = 1
      expect(isConditionallyReached(assignments[1])).toBe(true); // body: y = 2

      const optSrc = parse(`
        fn?.(a = 1);
        obj?.method(b = 2);
        obj?.[c = 3];
        delete obj?.prop;
        (d = obj)?.prop;
      `);
      const optAssignments = collectNodes(
        optSrc,
        (n): n is ts.BinaryExpression =>
          ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken
      );
      expect(optAssignments.map((n) => isConditionallyReached(n))).toEqual([
        true, // a = 1 inside fn?.(...)
        true, // b = 2 inside obj?.method(...)
        true, // c = 3 inside obj?.[c = 3]
        false, // d = obj before ?.
      ]);

      const optCalls = collectNodes(optSrc, ts.isCallExpression);
      expect(optCalls.map((c) => isConditionallyReached(c))).toEqual([true, true]);

      const [delExpr] = collectNodes(optSrc, ts.isDeleteExpression);
      expect(isConditionallyReached(delExpr)).toBe(true);
    });
  });

  describe('VariableDeclarationList flags bitmask in metadata creation guard', () => {
    it('accepts .js const/let declarations while still rejecting using / await using', () => {
      const modules = createHookSourceModuleContext();
      const isClosed = createHookSourceMetadataCreationGuard(modules, {
        resolveFunction: () => null,
        isStaticModules: () => false,
      });

      const jsSource = parse(
        `const items = ['a', 'b'];
         const copy = [...items];
         let count = 0;`,
        path.resolve('wave6-plain.js'),
        ts.ScriptKind.JS
      );
      expect(isClosed(jsSource)).toBe(true);

      const awaitUsingSource = parse(
        `await using handle = { [Symbol.asyncDispose]() {} };`,
        path.resolve('wave6-await-using.ts')
      );
      expect(isClosed(awaitUsingSource)).toBe(false);

      const usingSource = parse(
        `using handle = { [Symbol.dispose]() {} };`,
        path.resolve('wave6-using.ts')
      );
      expect(isClosed(usingSource)).toBe(false);
    });
  });

  describe('hook-source-module resolution, var hoisting, and aliased define factories', () => {
    it('enforces package.json exports encapsulation without falling through to unexported subpaths', async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'pui-wave6-exports-'));
      try {
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
        await writeFile(
          path.join(dir, 'tsconfig.json'),
          JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler' } })
        );
        const pkgDir = path.join(dir, 'node_modules', 'encap-pkg');
        await mkdir(pkgDir, { recursive: true });
        await writeFile(
          path.join(pkgDir, 'package.json'),
          JSON.stringify({
            name: 'encap-pkg',
            exports: { '.': './index.js' },
          })
        );
        await writeFile(path.join(pkgDir, 'index.js'), 'export const ok = 1;');
        await writeFile(path.join(pkgDir, 'secret.js'), 'export const hidden = 2;');

        const entry = path.join(dir, 'entry.ts');
        await writeFile(entry, '');
        const modules = createHookSourceModuleContext();

        expect(modules.resolveModule(entry, 'encap-pkg')?.file).toMatch(/index\.js$/);
        expect(modules.resolveModule(entry, 'encap-pkg/secret')).toBeNull();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    it('hoists top-level block var and for(var ...) bindings while keeping using block-scoped', () => {
      const file = parse(`
        if (true) { var topBlock = 1; }
        for (var topLoop = 0; topLoop < 1; topLoop++) {}
        read(topBlock);
        read(topLoop);

        const outerUsing = 'outer';
        function fn() {
          for (var fnLoop = 0; fnLoop < 1; fnLoop++) {}
          read(fnLoop);
          {
            using outerUsing = make();
          }
          read(outerUsing);
        }
      `);
      const modules = createHookSourceModuleContext();
      const mod = modules.moduleForSource(file);
      const decls = collectNodes(file, ts.isVariableDeclaration);
      const reads = collectNodes(file, ts.isCallExpression)
        .filter((call) => ts.isIdentifier(call.expression) && call.expression.text === 'read')
        .map((call) => modules.resolveReference(call.arguments[0], mod)?.declaration);

      const byName = (name: string) =>
        decls.find((d) => ts.isIdentifier(d.name) && d.name.text === name);

      expect(reads).toEqual([
        byName('topBlock'),
        byName('topLoop'),
        byName('fnLoop'),
        byName('outerUsing'),
      ]);
    });

    it('recognizes aliased object-member defineAsHook factories', () => {
      const file = parse(`
        import { defineAsHook } from '@proto.ui/core';
        const api = { create: defineAsHook };
        api.create({ name: 'a', setup() {} });
        api['create']({ name: 'b', setup() {} });
      `);
      const modules = createHookSourceModuleContext();
      const mod = modules.moduleForSource(file);
      const calls = collectNodes(file, ts.isCallExpression);

      expect(calls).toHaveLength(2);
      expect(modules.isDefineAsHookReference(calls[0].expression, mod)).toBe(true);
      expect(modules.isDefineAsHookReference(calls[1].expression, mod)).toBe(true);
    });

    it('preserves implicit NodeNext moduleResolution when tsconfig sets only module: NodeNext', async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'pui-wave6-nodenext-'));
      try {
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
        // Intentionally omit `moduleResolution`: TypeScript implies NodeNext when `module` is NodeNext.
        await writeFile(
          path.join(dir, 'tsconfig.json'),
          JSON.stringify({ compilerOptions: { module: 'NodeNext' } })
        );
        const pkgDir = path.join(dir, 'node_modules', 'dual-implicit-pkg');
        await mkdir(pkgDir, { recursive: true });
        await writeFile(
          path.join(pkgDir, 'package.json'),
          JSON.stringify({
            name: 'dual-implicit-pkg',
            exports: {
              '.': {
                import: './esm.js',
                require: './cjs.cjs',
              },
            },
          })
        );
        await writeFile(path.join(pkgDir, 'esm.js'), 'export const mode = "esm";');
        await writeFile(path.join(pkgDir, 'cjs.cjs'), 'exports.mode = "cjs";');

        const mtsEntry = path.join(dir, 'entry.mts');
        const ctsEntry = path.join(dir, 'entry.cts');
        await writeFile(mtsEntry, '');
        await writeFile(ctsEntry, '');

        const modules = createHookSourceModuleContext();
        expect(modules.resolveModule(mtsEntry, 'dual-implicit-pkg')?.file).toMatch(/esm\.js$/);
        expect(modules.resolveModule(ctsEntry, 'dual-implicit-pkg')?.file).toMatch(/cjs\.cjs$/);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    it.each(['Node18', 'Node20'])(
      'uses implicit %s resolution for .mts import conditions',
      async (moduleKind) => {
        const dir = await mkdtemp(
          path.join(tmpdir(), `pui-wave6-${moduleKind.toLowerCase()}-mts-`)
        );
        try {
          await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
          await writeFile(
            path.join(dir, 'tsconfig.json'),
            JSON.stringify({ compilerOptions: { module: moduleKind } })
          );
          const pkgDir = path.join(dir, 'node_modules', 'dual-implicit-pkg');
          await mkdir(pkgDir, { recursive: true });
          await writeFile(
            path.join(pkgDir, 'package.json'),
            JSON.stringify({
              name: 'dual-implicit-pkg',
              exports: { '.': { import: './esm.js', require: './cjs.cjs' } },
            })
          );
          await writeFile(
            path.join(pkgDir, 'esm.js'),
            "import { defineAsHook } from '@proto.ui/core'; export const asMode = defineAsHook({ name: 'esm', setup() {} });"
          );
          await writeFile(
            path.join(pkgDir, 'cjs.cjs'),
            'exports.asMode = () => ({ unrelated: true });'
          );

          const entry = path.join(dir, 'entry.mts');
          const source = "import { asMode } from 'dual-implicit-pkg'; asMode();";
          await writeFile(entry, source);
          const modules = createHookSourceModuleContext();
          expect(modules.resolveModule(entry, 'dual-implicit-pkg')?.file).toMatch(/esm\.js$/);
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
    );

    it.each(['Node18', 'Node20'])(
      'uses implicit %s resolution for .cts require conditions and rejects the ESM factory',
      async (moduleKind) => {
        const dir = await mkdtemp(
          path.join(tmpdir(), `pui-wave6-${moduleKind.toLowerCase()}-cts-`)
        );
        try {
          await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
          await writeFile(
            path.join(dir, 'tsconfig.json'),
            JSON.stringify({ compilerOptions: { module: moduleKind } })
          );
          const pkgDir = path.join(dir, 'node_modules', 'dual-implicit-pkg');
          await mkdir(pkgDir, { recursive: true });
          await writeFile(
            path.join(pkgDir, 'package.json'),
            JSON.stringify({
              name: 'dual-implicit-pkg',
              exports: { '.': { import: './esm.js', require: './cjs.cjs' } },
            })
          );
          await writeFile(
            path.join(pkgDir, 'esm.js'),
            "import { defineAsHook } from '@proto.ui/core'; export const asMode = defineAsHook({ name: 'esm', setup() {} });"
          );
          await writeFile(
            path.join(pkgDir, 'cjs.cjs'),
            'exports.asMode = () => ({ unrelated: true });'
          );

          const entry = path.join(dir, 'entry.cts');
          const source = "import { asMode } from 'dual-implicit-pkg'; asMode();";
          await writeFile(entry, source);
          const modules = createHookSourceModuleContext();
          expect(modules.resolveModule(entry, 'dual-implicit-pkg')?.file).toMatch(/cjs\.cjs$/);
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
    );
  });
});
