/**
 * Runs author modules and prototype setups in a sandbox, so the compiler reads what setup registers from the run
 * itself rather than from a walk over its source. The source is rewritten before it runs: each call carries its
 * site, each function its declaration and lazy reads of the names it closes over, and each object literal its node.
 * The sandbox keeps the run deterministic and bounded in time; it is not a security boundary.
 */
import vm from 'node:vm';
import ts from 'typescript';

export interface FnInfo { decl: ts.FunctionLikeDeclaration; captures: Map<ts.Symbol, () => unknown> }
const f = ts.factory;
const LIMIT_MS = 2000;
// Clock and randomness refuse; `console` does nothing, so logging in setup changes nothing the compiler reads.
const PRELUDE = `Math.random = Date = function () { __pui_x('Clock and randomness are not available while the compiler runs setup.'); };
console = new Proxy({}, { get: () => () => undefined });`;

export class SetupRun {
  /** The call running now, as written, and the function it called; undefined outside author code. */
  site?: ts.CallExpression;
  callee?: unknown;
  /** The first error the compiler raised inside author code, which a `catch` there may have swallowed. */
  issue?: Error;
  /**
   * The first thing the run refused: a value it does not have, such as a `declare const`, a global it lacks or an export
   * of a module still running; the clock; or a getter. It fails the run even if author code caught it.
   */
  unset?: { error: Error; at?: ts.Node };
  /** Whether the code of the current call has returned: the promise jobs it queued run now, after setup in the runtime. */
  ended = false;
  private readonly nodes: ts.Node[] = [];
  private readonly free: ts.Symbol[][] = [];
  private readonly fns = new WeakMap<object, { id: number; reads: (() => unknown)[] }>();
  private readonly objs = new WeakMap<object, ts.ObjectLiteralExpression>();
  private readonly mods = new Map<ts.SourceFile, { exports: Record<string, unknown>; done?: boolean }>();
  private readonly ctx: vm.Context;
  private readonly globals: Set<string>;
  /** An error made in the sandbox, so that a host-made error always means the compiler failed. */
  private readonly raise: (kind: 'Error' | 'TypeError' | 'ReferenceError', message: string) => Error;

  private readonly checker: ts.TypeChecker;
  private readonly symOf: (n: ts.Node) => ts.Symbol | undefined;
  private readonly library: (file: ts.SourceFile) => unknown;

  constructor(checker: ts.TypeChecker, symOf: (n: ts.Node) => ts.Symbol | undefined, library: (file: ts.SourceFile) => unknown) {
    this.checker = checker;
    this.symOf = symOf;
    this.library = library;
    this.ctx = vm.createContext({
      __pui_u: (id: number) => this.refuse(this.nodes[id]!, `${this.nodes[id]!.getText()} has no value while the compiler runs setup.`),
      __pui_x: (message: string) => this.refuse(this.site, message),
      __pui_e: () => { this.ended = true; },
      __pui_f: (id: number, fn: object, reads: (() => unknown)[]) => (this.fns.set(fn, { id, reads }), fn),
      // Composite values are immutable, so what the compiler reads from a literal's source is what the run holds.
      __pui_o: (id: number, o: object) => (ts.isObjectLiteralExpression(this.nodes[id]!) && this.objs.set(o, this.nodes[id] as ts.ObjectLiteralExpression), Object.freeze(o)),
      __pui_c: (id: number, recv: unknown, m: unknown, ...args: unknown[]) => {
        const fn = typeof m === 'function' ? m : recv == null ? undefined : (recv as Record<PropertyKey, unknown>)[m as PropertyKey], outer = [this.site, this.callee] as const;
        if (typeof fn !== 'function') throw this.raise('TypeError', `${(this.nodes[id] as ts.CallExpression).expression.getText()} is not a function.`);
        [this.site, this.callee] = [this.nodes[id] as ts.CallExpression, fn];
        try { return Reflect.apply(fn, typeof m === 'function' ? undefined : recv, args); } finally { [this.site, this.callee] = outer; }
      },
    }, { microtaskMode: 'afterEvaluate' });
    vm.runInContext(PRELUDE, this.ctx);
    this.globals = new Set(vm.runInContext('Object.getOwnPropertyNames(globalThis)', this.ctx));
    this.raise = vm.runInContext('(kind, message) => new globalThis[kind](message)', this.ctx);
  }

  /** The declaration a function value was made from and reads of what it closes over; undefined for any other value. */
  fnInfo(v: unknown): FnInfo | undefined {
    const m = typeof v === 'function' ? this.fns.get(v) : undefined;
    return m && { decl: this.nodes[m.id] as ts.FunctionLikeDeclaration, captures: new Map(this.free[m.id]!.map((s, i) => [s, m.reads[i]!])) };
  }
  objNode(v: unknown): ts.ObjectLiteralExpression | undefined { return v && typeof v === 'object' ? this.objs.get(v) : undefined; }

  /** Calls `fn(...args)` inside the sandbox under its time limit. */
  call(fn: unknown, ...args: unknown[]): unknown {
    Object.assign(this.ctx, { __pui_t: fn, __pui_a: args });
    const ended = this.ended;
    this.ended = false;
    try { return vm.runInContext('(() => { try { return __pui_t(...__pui_a); } finally { __pui_e(); } })()', this.ctx, { timeout: LIMIT_MS }); } finally { this.ended = ended; }
  }

  private refuse(at: ts.Node | undefined, message: string): never {
    const error = this.raise('ReferenceError', message);
    this.unset ??= { error, at };
    throw error;
  }

  exportsOf(sf: ts.SourceFile): Record<string, unknown> {
    const done = this.mods.get(sf);
    if (done) return done.exports;
    const mod: { exports: Record<string, unknown>; done?: boolean } = { exports: {} };
    this.mods.set(sf, mod);
    const js = ts.transpileModule(ts.createPrinter().printFile(ts.transform(sf, [this.tagger]).transformed[0]!), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const require = (spec: string) => {
      const ms = sf.statements.flatMap((s) => (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === spec ? [s.moduleSpecifier] : [])[0];
      const dep = ms && this.checker.getSymbolAtLocation(ms)?.declarations?.find(ts.isSourceFile);
      const lib = dep && this.library(dep);
      if (lib) return lib;
      if (!dep || dep.isDeclarationFile) throw this.raise('Error', `The compiler cannot run module ${spec}.`);
      const out = this.exportsOf(dep), m = this.mods.get(dep)!;
      // An import cycle: until that module finishes, an export it has not set yet throws, as an ES binding would.
      return m.done ? out : new Proxy(out, { get: (o, k) => {
        if (m.done || o[k as string] !== undefined || typeof k === 'symbol') return o[k as string];
        return this.refuse(ms, `${k} is read before ${spec} finishes initializing, in an import cycle.`);
      } });
    };
    this.call(vm.runInContext(`(function (exports, require, module) {${js}\n})`, this.ctx, { filename: sf.fileName }), mod.exports, require, mod);
    mod.done = true;
    return mod.exports;
  }

  private id(n: ts.Node, free: ts.Symbol[] = []) { this.free.push(free); return this.nodes.push(n) - 1; }

  /** A name read as a value that the run has nothing for. */
  private unsetRead(n: ts.Node): boolean {
    const p = n.parent as ts.Node & { name?: ts.Node; propertyName?: ts.Node };
    const s = ts.isIdentifier(n) ? this.checker.getSymbolAtLocation(n) : undefined, d = s?.valueDeclaration, lib = d ? d.getSourceFile().hasNoDefaultLib : s?.escapedName === 'globalThis';
    // A name only `declare` gives a value, a global the sandbox lacks, or the global object itself, whose missing members read as absent.
    return !!s && (lib ? !d || !this.globals.has(n.getText()) : !!d && !d.getSourceFile().isDeclarationFile && !!(ts.getCombinedModifierFlags(d as ts.Declaration) & ts.ModifierFlags.Ambient)) && p.name !== n && p.propertyName !== n && !ts.findAncestor(n, ts.isTypeNode);
  }


  /** The names a function reads from scopes around it, with the symbol each one names. */
  private freeOf(fn: ts.Node): [string, ts.Symbol][] {
    const out = new Map<string, ts.Symbol>();
    const visit = (n: ts.Node): void => {
      if (ts.isTypeNode(n)) return;
      const p = n.parent;
      if (ts.isIdentifier(n) && !this.unsetRead(n) && !((ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isBindingElement(p)) && p.name === n) && !(ts.isBindingElement(p) && p.propertyName === n)) {
        const raw = ts.isShorthandPropertyAssignment(p) ? this.checker.getShorthandAssignmentValueSymbol(p) : this.checker.getSymbolAtLocation(n);
        const d = raw?.valueDeclaration ?? raw?.declarations?.[0], sym = this.symOf(n);
        if (d && sym && d.getSourceFile() === fn.getSourceFile() && !(d.pos >= fn.pos && d.end <= fn.end)) out.set(n.text, sym);
      }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn, visit);
    return [...out];
  }

  private readonly tagger = (ctx: ts.TransformationContext) => (sf: ts.SourceFile): ts.SourceFile => {
    const reg = (n: ts.Node, fn: ts.Expression) => {
      const free = this.freeOf(n);
      const reads = f.createArrayLiteralExpression(free.map(([name]) => f.createArrowFunction(undefined, undefined, [], undefined, undefined, f.createIdentifier(name))));
      return f.createCallExpression(f.createIdentifier('__pui_f'), undefined, [f.createNumericLiteral(this.id(n, free.map((e) => e[1]))), fn, reads]);
    };
    // A function declaration is hoisted, so its registration runs first in its block.
    const stmts = (list: ts.NodeArray<ts.Statement>) => {
      const decls = list.filter((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && !!s.name && !!s.body);
      return [...decls.map((d) => f.createExpressionStatement(reg(d, d.name!))), ...list.flatMap((s) => [ts.visitNode(s, visit) as ts.Statement])];
    };
    const visit = (n: ts.Node): ts.Node => {
      if (ts.isGetAccessor(n) || ts.isSetAccessor(n)) this.refuse(n, 'The compiler cannot run a getter or setter: it would run outside setup.');
      if (this.unsetRead(n)) return f.createCallExpression(f.createIdentifier('__pui_u'), undefined, [f.createNumericLiteral(this.id(n))]);
      if (ts.isBlock(n)) return f.updateBlock(n, stmts(n.statements));
      if (ts.isModuleBlock(n)) return f.updateModuleBlock(n, stmts(n.statements));
      if (ts.isCaseClause(n)) return f.updateCaseClause(n, ts.visitNode(n.expression, visit) as ts.Expression, stmts(n.statements));
      if (ts.isDefaultClause(n)) return f.updateDefaultClause(n, stmts(n.statements));
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return reg(n, ts.visitEachChild(n, visit, ctx));
      if (ts.isMethodDeclaration(n) && ts.isObjectLiteralExpression(n.parent) && n.body) {
        const v = ts.visitEachChild(n, visit, ctx);
        return f.createPropertyAssignment(v.name, reg(n, f.createFunctionExpression(v.modifiers?.filter(ts.isModifier), v.asteriskToken, undefined, undefined, v.parameters, undefined, v.body!)));
      }
      if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n)) return f.createCallExpression(f.createIdentifier('__pui_o'), undefined, [f.createNumericLiteral(this.id(n)), ts.visitEachChild(n, visit, ctx)]);
      if (ts.isCallExpression(n) && !n.questionDotToken && n.expression.kind !== ts.SyntaxKind.SuperKeyword && n.expression.kind !== ts.SyntaxKind.ImportKeyword && !ts.isOptionalChain(n)) {
        const c = n.expression, args = n.arguments.map((a) => ts.visitNode(a, visit) as ts.Expression), id = f.createNumericLiteral(this.id(n));
        const [recv, m] = ts.isPropertyAccessExpression(c) && !c.questionDotToken && c.expression.kind !== ts.SyntaxKind.SuperKeyword ? [ts.visitNode(c.expression, visit) as ts.Expression, f.createStringLiteral(c.name.text)]
          : ts.isElementAccessExpression(c) && !c.questionDotToken && c.expression.kind !== ts.SyntaxKind.SuperKeyword ? [ts.visitNode(c.expression, visit) as ts.Expression, ts.visitNode(c.argumentExpression, visit) as ts.Expression]
          : [f.createVoidZero(), ts.visitNode(c, visit) as ts.Expression];
        return f.createCallExpression(f.createIdentifier('__pui_c'), undefined, [id, recv, m, ...args]);
      }
      return ts.visitEachChild(n, visit, ctx);
    };
    return f.updateSourceFile(sf, stmts(sf.statements));
  };
}
