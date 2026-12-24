/**
 * On-demand module compilation for setup sandbox runs.
 *
 * A producer runs one module graph inside a fresh SetupRun realm. Executing the root module runs
 * only the CommonJS `require` calls that survive TypeScript's module transform; type-only imports,
 * elided imports, and the runtime's own library barrel never execute. Compiling every static
 * specifier up front instead transformed, printed, re-parsed and emitted every re-exported runtime
 * module through the type checker on each produce.
 *
 * Here a module is compiled with the exact SetupRun tagger, printer, transpile and VM wrapper only
 * when `exportsOf` loads it. Unloaded non-runtime modules are still checked cheaply for authored
 * accessors so a module that the eager walk would have refused for an accessor refuses identically.
 */
import vm from 'node:vm';
import ts from 'typescript';
import {
  AUTHORING_DECLARATIONS,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
} from '../frontend.ts';
import type { ProducerHost } from './context.ts';

const isSourceFileNode = (value: unknown): value is ts.SourceFile =>
  value !== null && typeof value === 'object' && ts.isSourceFile(value as ts.Node);

interface CompiledModule {
  fn: unknown;
  specifiers: Map<string, ts.StringLiteral>;
}

function containsAccessor(sf: ts.SourceFile): boolean {
  let found = false;
  const walk = (n: ts.Node): void => {
    if (found) return;
    if (ts.isGetAccessor(n) || ts.isSetAccessor(n) || ts.isAutoAccessorPropertyDeclaration(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(sf, walk);
  return found;
}

function collectSpecifiers(sf: ts.SourceFile): Map<string, ts.StringLiteral> {
  const specifiers = new Map<string, ts.StringLiteral>();
  for (const statement of sf.statements) {
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !specifiers.has(statement.moduleSpecifier.text)
    )
      specifiers.set(statement.moduleSpecifier.text, statement.moduleSpecifier);
  }
  return specifiers;
}

/**
 * Installs on-demand `compileModule` / `exportsOf` behavior on one producer-owned SetupRun instance.
 * Does not alter SetupRun.prototype, so direct SetupRun consumers keep eager module semantics.
 */
export function installLazySetupModules(host: ProducerHost): void {
  const run = host.run;
  const taggerSlot: unknown = Reflect.get(run, 'tagger');
  const ctxSlot: unknown = Reflect.get(run, 'ctx');
  if (
    typeof taggerSlot !== 'function' ||
    typeof ctxSlot !== 'object' ||
    ctxSlot === null ||
    !vm.isContext(ctxSlot)
  )
    return;
  const ctx: vm.Context = ctxSlot;

  const runTagger: ts.TransformerFactory<ts.SourceFile> = (context) => {
    const visitor: unknown = Reflect.apply(taggerSlot, run, [context]);
    if (typeof visitor !== 'function') return (sf) => sf;
    return (sf) => {
      const out: unknown = Reflect.apply(visitor, run, [sf]);
      return isSourceFileNode(out) ? out : sf;
    };
  };

  const compiled = new Map<ts.SourceFile, CompiledModule>();
  const compileOne = (sf: ts.SourceFile): CompiledModule => {
    const existing = compiled.get(sf);
    if (existing) return existing;
    const specifiers = collectSpecifiers(sf);
    const transformed = ts.transform(sf, [runTagger]).transformed[0];
    if (!transformed) throw new Error('Setup module transform produced no source file.');
    const js = ts.transpileModule(ts.createPrinter().printFile(transformed), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const fn: unknown = vm.runInContext(`(function (exports, require, module) {${js}\n})`, ctx, {
      filename: sf.fileName,
    });
    const entry: CompiledModule = { fn, specifiers };
    compiled.set(sf, entry);
    return entry;
  };

  const depOf = (ms: ts.StringLiteral): ts.SourceFile | undefined =>
    host.checker.getSymbolAtLocation(ms)?.declarations?.find(ts.isSourceFile);

  const isSandboxModule = (dep: ts.SourceFile | undefined): dep is ts.SourceFile =>
    !!dep && !dep.isDeclarationFile && !isCanonicalTsPath(dep.fileName, AUTHORING_DECLARATIONS);

  // Mirrors the eager compileModule walk over static specifiers so the same untrusted module
  // with an accessor refuses first; modules already loaded by `require` already ran the tagger.
  const checkUnloaded = (rootSf: ts.SourceFile): void => {
    const seen = new Set<ts.SourceFile>([rootSf]);
    const specCache = new Map<ts.SourceFile, Map<string, ts.StringLiteral>>();
    const specsOf = (sf: ts.SourceFile): Map<string, ts.StringLiteral> => {
      const hit = specCache.get(sf);
      if (hit) return hit;
      const next = collectSpecifiers(sf);
      specCache.set(sf, next);
      return next;
    };
    const visit = (sf: ts.SourceFile): void => {
      if (
        !compiled.has(sf) &&
        !isTrustedRuntimeImplementationSource(sf.fileName) &&
        containsAccessor(sf)
      )
        compileOne(sf);
      for (const ms of specsOf(sf).values()) {
        const dep = depOf(ms);
        if (isSandboxModule(dep) && !seen.has(dep)) {
          seen.add(dep);
          visit(dep);
        }
      }
    };
    visit(rootSf);
  };

  Object.defineProperty(run, 'compileModule', {
    configurable: true,
    writable: true,
    value: (sf: ts.SourceFile): CompiledModule => compileOne(sf),
  });

  const exportsOf = run.exportsOf.bind(run);
  let loadDepth = 0;
  run.exportsOf = (sf: ts.SourceFile): Record<string, unknown> => {
    loadDepth++;
    try {
      return exportsOf(sf);
    } finally {
      loadDepth--;
      // Runs even on a failed load so an accessor refusal keeps precedence over later runtime
      // faults through execSetup's `run.unset` handling, matching the eager compile pass.
      if (loadDepth === 0) checkUnloaded(sf);
    }
  };
}
