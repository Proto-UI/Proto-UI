/** Records setup calls and captures. See internal/compiler/authoring-surface.md.
 * The VM bounds execution time; it is not a security boundary. Setup reaches only values of its own realm, so the
 * compiler's own `Object`, `Function`, clock and randomness stay out of its reach. */
import { promiseHooks } from 'node:v8';
import vm from 'node:vm';
import path from 'node:path';
import ts from 'typescript';
import {
  AUTHORING_DECLARATIONS,
  CORE_RUNTIME_SOURCE_ROOT,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
  unwrap,
} from './frontend.ts';
import { targetSymbol } from './frontend/ast-utils.ts';
import {
  containsAccessor,
  moduleSites,
  type SetupBindings,
  transpileSetupModule,
} from './producer/setup-modules.ts';

const f = ts.factory;
/** The name JavaScript gives a function where it is written, which the hook around it would hide; null when a computed key gives it. */
const nameOf = (n: ts.Node): string | null | undefined => {
  let c = n,
    p = n.parent;
  while (
    ts.isParenthesizedExpression(p) ||
    ts.isAssertionExpression(p) ||
    ts.isSatisfiesExpression(p) ||
    ts.isNonNullExpression(p)
  )
    [c, p] = [p, p.parent];
  if (ts.isFunctionExpression(n) && n.name) return undefined;
  if (ts.isExportAssignment(p) || (ts.isFunctionDeclaration(n) && !n.name)) return 'default';
  const k = ts.isMethodDeclaration(n)
    ? n.name
    : (ts.isVariableDeclaration(p) ||
          ts.isParameter(p) ||
          ts.isBindingElement(p) ||
          ts.isPropertyAssignment(p) ||
          ts.isPropertyDeclaration(p)) &&
        p.initializer === c
      ? p.name
      : ts.isShorthandPropertyAssignment(p)
        ? p.name
        : ts.isBinaryExpression(p) &&
            p.right === c &&
            /^(&&|\|\||\?\?)?=$/.test(p.operatorToken.getText())
          ? p.left
          : undefined;
  return k && ts.isComputedPropertyName(k)
    ? null
    : k &&
        (ts.isIdentifier(k) ||
          ts.isPrivateIdentifier(k) ||
          ts.isStringLiteral(k) ||
          ts.isNumericLiteral(k))
      ? k.text
      : undefined;
};
const usesSuper = (n: ts.Node): boolean =>
  !!ts.forEachChild(
    n,
    (c) =>
      c.kind === ts.SyntaxKind.SuperKeyword ||
      (!(ts.isFunctionLike(c) && !ts.isArrowFunction(c)) && !ts.isClassLike(c) && usesSuper(c))
  );
// What reads the clock, randomness, the machine's locale or the collector refuses, since the runtime would read its
// own; `console` does nothing, so logging in setup changes nothing the compiler reads. No accessor is made, as none is
// written: the compiler reads data at other times and other counts than the runtime does. An accessor of a trusted
// runtime implementation is the exception, as it is that runtime's own and the runtime reads it when it reads it; an
// accessor of author source is not, so only author source refuses one.
const ACCESSOR = 'The compiler cannot run a getter, setter or Proxy: it would run outside setup.';
const authoredAccessor = (n: ts.Node): boolean =>
  !isTrustedRuntimeImplementationSource(n.getSourceFile());
const PRELUDE = `{ const no = function () { __pui_x('Setup cannot read the machine: its clock, randomness, locale or collector.'); };
Math.random = Date = WeakRef = FinalizationRegistry = no.now = no.parse = no.UTC = no;
Object.defineProperty(globalThis, 'Intl', { get: no });
for (const p of [Number.prototype, BigInt.prototype, Array.prototype, Object.getPrototypeOf(Int8Array.prototype), String.prototype]) for (const k of ['toLocaleString', 'localeCompare', 'toLocaleUpperCase', 'toLocaleLowerCase']) if (k in p) p[k] = no; }
console = new Proxy({}, { get: () => () => undefined });
{ const get = function () { __pui_x('${ACCESSOR}'); }, code = function () { __pui_x('Setup cannot run code from a string.'); }, one = (d) => (d?.get || d?.set ? (__pui_runtime() ? d : get()) : d), all = (ds) => (ds && Reflect.ownKeys(ds).map((k) => one(ds[k])), ds);
  const { defineProperty: D, defineProperties: P, create: C } = Object, R = Reflect.defineProperty, M = new WeakSet();
  __pui_m = (m = { exports: {} }) => (M.add(m.exports), m);
  Object.defineProperty = (o, k, d) => D(o, k, M.has(o) ? d : one(d)); Reflect.defineProperty = (o, k, d) => R(o, k, one(d)); Object.defineProperties = (o, ds) => P(o, all(ds)); Object.create = (p, ds) => C(p, all(ds));
  Proxy = Object.prototype.__defineGetter__ = Object.prototype.__defineSetter__ = get;
  for (const f of [code, async () => {}, function* () {}, async function* () {}]) D(Object.getPrototypeOf(f), 'constructor', { value: code });
  code.prototype = Object.getPrototypeOf(code); Function = eval = code; }
`;

// Only the module text and its checker-owned tags may cross runs of one Program.
// Never retain a context, a module instance or a captured value here.
interface SetupSources {
  readonly modules: WeakMap<ts.SourceFile, CompiledModule>;
  readonly nodes: ts.Node[];
  readonly free: ts.Symbol[][];
}
const programs = new WeakMap<ts.Program, SetupSources>();
interface CompiledModule {
  readonly js: string;
  readonly specifiers: ReadonlyMap<string, ts.StringLiteral>;
  readonly sites: readonly ts.StringLiteral[];
}

export class SetupRun {
  /** Wall time, so it only ends a setup that never returns: a loaded machine can hold a valid one for seconds. */
  static limitMs = 30_000;
  /** Current author call and callee. */
  site?: ts.CallExpression;
  callee?: unknown;
  /** Compiler errors survive an author's catch. */
  issue?: Error;
  /** First refused operation, retained even when author code catches it. */
  unset?: { error: Error; at?: ts.Node };
  /** Promise jobs run after the setup call returns. */
  ended = false;
  private readonly nodes: ts.Node[];
  private readonly free: ts.Symbol[][];
  private readonly fns = new WeakMap<object, { id: number; reads: (() => unknown)[] }>();
  private readonly objs = new WeakMap<object, ts.ObjectLiteralExpression>();
  private readonly shots = new Map<object, { at?: ts.Node; was: unknown[] }>();
  private moved?: ts.Node | null;
  private readonly mods = new Map<
    ts.SourceFile,
    { exports: Record<string, unknown>; done?: boolean }
  >();
  private readonly modules: WeakMap<ts.SourceFile, CompiledModule>;
  private readonly ctx: vm.Context;
  private readonly globals: Set<string>;
  /** Realm-local errors distinguish author failures from compiler faults. */
  private readonly raise: (
    kind: 'Error' | 'TypeError' | 'ReferenceError',
    message: string
  ) => Error;
  /** Handles each promise of setup's realm with the `then` setup started with, and tells such a promise. */
  private readonly seal: (ps: unknown[]) => object[];
  private readonly ours: (p: object) => boolean;

  /**
   * A compiler function as setup sees it: a function of setup's realm. A compiler error thrown in it reaches setup as
   * an error of that realm and stays the run's issue, so it remains a compiler fault whatever setup does with it; a full
   * stack is setup's own failure, and what author code throws passes through as thrown.
   */
  readonly fn: <F extends (...a: never[]) => unknown>(f: F) => F;
  /** An object of setup's realm with `o`'s entries, frozen unless `open`. */
  readonly obj: (o?: object, open?: boolean) => object;
  /** An array of setup's realm. */
  readonly list: (...a: unknown[]) => unknown[];
  /** A member read in setup's realm, so a primitive's method is that realm's. */
  private readonly member: (o: unknown, k: unknown) => unknown;
  private readonly checker: ts.TypeChecker;
  /** The authoring library setup imports. */
  library: object = {};

  constructor(program: ts.Program) {
    this.checker = program.getTypeChecker();
    let sources = programs.get(program);
    if (!sources) {
      sources = { modules: new WeakMap(), nodes: [], free: [] };
      programs.set(program, sources);
    }
    ({ modules: this.modules, nodes: this.nodes, free: this.free } = sources);
    this.ctx = vm.createContext({}, { microtaskMode: 'afterEvaluate' });
    [this.fn, this.obj, this.list, this.member] = vm.runInContext(
      `((O, E, apply) => (fault) => [
      (f) => ({ fn(...a) { try { return apply(f, this, a); } catch (e) { throw fault(e) ? new E(e.message) : e; } } }).fn,
      (o, open) => (o = O.assign({}, o), open ? o : O.freeze(o)),
      (...a) => a,
      (o, k) => o[k],
    ])(Object, Error, Reflect.apply)`,
      this.ctx
    )((e: unknown) => e instanceof Error && (e instanceof RangeError || (this.issue ??= e), true));
    const freeze = vm.runInContext('Object.freeze', this.ctx);
    Object.assign(this.ctx, {
      __pui_u: this.fn((id: number) =>
        this.refuse(
          this.nodes[id]!,
          `${this.nodes[id]!.getText()} has no value while the compiler runs setup.`
        )
      ),
      __pui_x: this.fn((message: string) => this.refuse(this.site, message)),
      // The code writing a descriptor, not the code calling it: a runtime facade such as `__asHooks` is written by
      // its own module while author code installs a hook.
      __pui_runtime: this.fn(() => this.site !== undefined && !authoredAccessor(this.site)),
      __pui_e: this.fn(() => {
        this.ended = true;
      }),
      __pui_f: this.fn((id: number, fn: object, reads: (() => unknown)[]) => {
        const value = nameOf(this.nodes[id]!);
        if (value != null) Object.defineProperty(fn, 'name', { value });
        return (this.fns.set(fn, { id, reads }), fn);
      }),
      // The compiler reads a literal from its source, so the literal must still hold that when setup ends.
      __pui_o: this.fn(
        (id: number, o: object) => (
          ts.isObjectLiteralExpression(this.nodes[id]!) &&
            this.objs.set(o, this.nodes[id] as ts.ObjectLiteralExpression),
          this.watch(o, this.nodes[id], false),
          o
        )
      ),
      __pui_c: this.fn((id: number, ...ref: unknown[]) => {
        const member = ref.length === 2,
          recv = member ? ref[0] : undefined;
        const fn = member ? this.member(recv, ref[1]) : ref[0];
        // Resolve the reference before arguments, but enter its source site only when the call starts.
        return this.fn((...args: unknown[]) => {
          const outer = [this.site, this.callee] as const;
          if (typeof fn !== 'function')
            throw this.raise(
              'TypeError',
              `${(this.nodes[id] as ts.CallExpression).expression.getText()} is not a function.`
            );
          const site = this.nodes[id] as ts.CallExpression;
          [this.site, this.callee] = [site, fn];
          try {
            // Literal registration runs immediately before Object.freeze({...}). Only the
            // realm intrinsic applied to its fresh, unchanged literal can finish that snapshot.
            if (fn === freeze && args.length === 1 && site.arguments.length === 1) {
              const literal = unwrap(site.arguments[0]!);
              const value = args[0];
              if (ts.isObjectLiteralExpression(literal) && value && typeof value === 'object') {
                const shot = this.shots.get(value);
                if (shot && shot.at === literal && !this.differs(value, shot.was)) {
                  const frozen = Reflect.apply(fn, recv, args);
                  shot.was = this.shape(value);
                  return frozen;
                }
              }
            }
            return Reflect.apply(fn, recv, args);
          } finally {
            [this.site, this.callee] = outer;
          }
        });
      }),
    });
    vm.runInContext(PRELUDE, this.ctx);
    this.globals = new Set(vm.runInContext('Object.getOwnPropertyNames(globalThis)', this.ctx));
    this.raise = vm.runInContext('(kind, message) => new globalThis[kind](message)', this.ctx);
    this.seal = vm.runInContext(
      '((t, a) => (ps) => { const own = []; for (let i = 0; i < ps.length; i++) own[i] = a(t, ps[i], [undefined, () => {}]); return own; })(Promise.prototype.then, Reflect.apply)',
      this.ctx
    );
    this.ours = Object.prototype.isPrototypeOf.bind(vm.runInContext('Promise.prototype', this.ctx));
  }

  fnInfo(v: unknown) {
    const m = this.fns.get(v as object);
    return (
      m && {
        decl: this.nodes[m.id] as ts.FunctionLikeDeclaration,
        captures: new Map(this.free[m.id]!.map((s, i) => [s, m.reads[i]!])),
      }
    );
  }
  objNode(v: unknown) {
    return this.objs.get(v as object);
  }

  call(fn: unknown, ...args: unknown[]): unknown {
    Object.assign(this.ctx, { __pui_t: fn, __pui_a: this.list(...args) });
    const ended = this.ended,
      outerSite = this.site,
      outerCallee = this.callee,
      pending = new Set<object>();
    const stop = promiseHooks.onInit((p) => {
      if (this.ours(p)) pending.add(p);
    });
    let returned = false;
    this.ended = false;
    try {
      const result = vm.runInContext(
        '(() => { try { return __pui_t(...__pui_a); } finally { __pui_e(); } })()',
        this.ctx,
        { timeout: SetupRun.limitMs }
      );
      returned = true;
      return result;
    } finally {
      // A VM timeout can skip the in-realm finally. No queued job may register more definitions.
      this.ended = true;
      // A rejection setup leaves unhandled is its own, as at runtime; handled here, it cannot end the compiler's process.
      try {
        while (pending.size) {
          const batch = this.list(...pending);
          pending.clear();
          const own = vm.runInContext(
            '__pui_t(__pui_a)',
            Object.assign(this.ctx, { __pui_t: this.seal, __pui_a: batch }),
            { timeout: SetupRun.limitMs }
          ) as object[];
          for (let i = 0; i < own.length; i++) pending.delete(own[i]!);
        }
      } catch (error) {
        // Promise species construction may fail. Preserve the original throw, including undefined.
        if (returned) throw error;
      } finally {
        this.ended = ended;
        this.site = outerSite;
        this.callee = outerCallee;
        stop();
      }
    }
  }

  /**
   * Records author data as it is now, deeply, the first time the compiler reads it; a later read finding it changed is
   * kept, since restoring it before setup ends would hide the change. Nothing is frozen, so setup sees what the runtime
   * gives it, and `changed` compares descriptors by identity, so no getter runs. Literal registration skips known data.
   */
  watch(
    v: unknown,
    at?: ts.Node,
    check = true,
    seen = check ? new Set<object>() : undefined
  ): void {
    if (!v || typeof v !== 'object' || seen?.has(v)) return;
    const shot = this.shots.get(v);
    if (shot && !check) return;
    seen?.add(v);
    if (!shot) this.shots.set(v, { at, was: this.shape(v) });
    else if (this.differs(v, shot.was)) this.moved ??= at ?? shot.at ?? null;
    for (const d of Object.values(Object.getOwnPropertyDescriptors(v) as PropertyDescriptorMap))
      this.watch(d.value, at, check, seen);
    if (check) this.watch(Object.getPrototypeOf(v), at, true, seen);
  }
  changed(): ts.Node | null | undefined {
    if (this.moved !== undefined) return this.moved;
    for (const [v, s] of this.shots) if (this.differs(v, s.was)) return s.at ?? null;
  }
  private differs(v: object, was: unknown[]): boolean {
    const now = this.shape(v);
    return now.length !== was.length || now.some((x, i) => !Object.is(x, was[i]));
  }
  private shape(v: object): unknown[] {
    return [
      Object.getPrototypeOf(v),
      Object.isExtensible(v),
      ...Reflect.ownKeys(v).flatMap((k) => {
        const d = Object.getOwnPropertyDescriptor(v, k)!;
        return [k, d.value, d.get, d.set, d.writable, d.enumerable, d.configurable];
      }),
    ];
  }

  private refuse(at: ts.Node | undefined, message: string): never {
    const error = this.raise('ReferenceError', message);
    this.unset ??= { error, at };
    throw error;
  }

  // Transform value imports before starting the execution clock. Otherwise a
  // large barrel charges the first caller for transpiling every dependency.
  // Only loadModule executes the JS, in the original require order. Even
  // elided imports must still refuse authored accessors at their source site.
  private prepareModules(root: ts.SourceFile): void {
    const seen = new Map<ts.SourceFile, boolean>();
    const visit = (sf: ts.SourceFile, runtime: boolean): void => {
      // A type-only edge may visit a module before its first value import.
      if (seen.get(sf) || (!runtime && seen.has(sf))) return;
      seen.set(sf, runtime);
      let entry = this.modules.get(sf);
      if (!entry && !isTrustedRuntimeImplementationSource(sf) && (runtime || containsAccessor(sf)))
        entry = this.compileModule(sf);
      const values = runtime && entry ? new Set(entry.specifiers.values()) : undefined;
      for (const ms of entry?.sites ?? moduleSites(sf)) {
        const dep = this.checker.getSymbolAtLocation(ms)?.declarations?.find(ts.isSourceFile);
        if (
          dep &&
          !dep.isDeclarationFile &&
          !isCanonicalTsPath(dep.fileName, AUTHORING_DECLARATIONS)
        )
          visit(dep, values?.has(ms) ?? false);
      }
    };
    visit(root, true);
  }

  private compileModule(sf: ts.SourceFile): CompiledModule {
    const existing = this.modules.get(sf);
    if (existing) return existing;
    // Tags address immutable source metadata in this Program. Compiling the
    // same file through another entry cannot shift any of its capture sites.
    const bindings: SetupBindings = { specifiers: new Map() };
    const sites = moduleSites(sf, bindings);
    const first = this.nodes.length;
    try {
      const js = transpileSetupModule(sf, this.tagger(bindings.aliases));
      const entry = { js, specifiers: bindings.specifiers, sites };
      this.modules.set(sf, entry);
      return entry;
    } catch (error) {
      // A refused transform must leave no partial tags behind on retry.
      this.nodes.length = this.free.length = first;
      throw error;
    }
  }

  exportValue(exports: Record<string, unknown>, name: string): unknown {
    const property = Object.getOwnPropertyDescriptor(exports, name);
    // TypeScript implements forwarding exports with getters. Evaluate any such read under
    // the same deadline and call cleanup as the module itself.
    return property?.get ? this.call(this.member, exports, name) : property?.value;
  }

  exportsOf(sf: ts.SourceFile): Record<string, unknown> {
    this.prepareModules(sf);
    return this.loadModule(sf);
  }

  private loadModule(sf: ts.SourceFile): Record<string, unknown> {
    const done = this.mods.get(sf);
    if (done) return done.exports;
    const { js, specifiers } = this.compileModule(sf);
    const fn = vm.compileFunction(js, ['exports', 'require', 'module'], {
      filename: sf.fileName,
      parsingContext: this.ctx,
    });
    const mod: { exports: Record<string, unknown>; done?: boolean } = vm.runInContext(
      '__pui_m()',
      this.ctx
    );
    this.mods.set(sf, mod);
    const require = this.fn((spec: string) => {
      const ms = specifiers.get(spec);
      const request = ms?.text ?? spec;
      const dep = ms && this.checker.getSymbolAtLocation(ms)?.declarations?.find(ts.isSourceFile);
      if (
        dep?.fileName !== undefined &&
        (isCanonicalTsPath(dep.fileName, AUTHORING_DECLARATIONS) ||
          isCanonicalTsPath(dep.fileName, path.join(CORE_RUNTIME_SOURCE_ROOT, 'index.ts')))
      )
        return this.library;
      if (!dep || dep.isDeclarationFile)
        throw this.raise('Error', `The compiler cannot run module ${request}.`);
      const out = this.loadModule(dep),
        m = this.mods.get(dep)!;
      // An import cycle: until that module finishes, an export it has not set yet throws, as an ES binding would.
      return m.done
        ? out
        : new Proxy(out, {
            get: (o, k) => {
              if (m.done || o[k as string] !== undefined || typeof k === 'symbol')
                return o[k as string];
              return this.refuse(
                ms,
                `${k} is read before ${request} finishes initializing, in an import cycle.`
              );
            },
          });
    });
    this.call(fn, mod.exports, require, mod);
    mod.done = true;
    return mod.exports;
  }

  private id(n: ts.Node, free: ts.Symbol[] = []) {
    this.free.push(free);
    return this.nodes.push(n) - 1;
  }

  private unsetRead(n: ts.Node): boolean {
    if (!ts.isIdentifier(n)) return false;
    const p = n.parent as ts.Node & {
      name?: ts.Node;
      propertyName?: ts.Node;
      label?: ts.Node;
    };
    if (!p) return false;
    const shorthand = ts.isShorthandPropertyAssignment(p) && p.name === n;
    const label = (p as { label?: ts.Node }).label;
    if ((!shorthand && (p.name === n || p.propertyName === n)) || label === n) return false;
    if (ts.findAncestor(n, ts.isTypeNode)) return false;
    const s = shorthand
      ? this.checker.getShorthandAssignmentValueSymbol(p as ts.ShorthandPropertyAssignment)
      : this.checker.getSymbolAtLocation(n);
    if (!s) return !this.globals.has(n.getText());
    const d = s.valueDeclaration;
    // A name only `declare` gives a value, a declaration the sandbox lacks, or the global object
    // itself, whose missing members read as absent. An unresolved name would throw in setup; keep
    // that refusal even when author code catches the sandbox ReferenceError.
    if (!d) return s.escapedName === 'globalThis' ? !this.globals.has(n.getText()) : false;
    const file = d.getSourceFile();
    if (file.hasNoDefaultLib || file.isDeclarationFile) return !this.globals.has(n.getText());
    return !!(ts.getCombinedModifierFlags(d as ts.Declaration) & ts.ModifierFlags.Ambient);
  }

  private freeOf(fn: ts.Node): [string, ts.Symbol][] {
    const out = new Map<string, ts.Symbol>();
    const visit = (n: ts.Node): void => {
      if (ts.isTypeNode(n)) return;
      const p = n.parent;
      if (
        ts.isIdentifier(n) &&
        !this.unsetRead(n) &&
        !(
          (ts.isPropertyAccessExpression(p) ||
            ts.isPropertyAssignment(p) ||
            ts.isMethodDeclaration(p) ||
            ts.isBindingElement(p)) &&
          p.name === n
        ) &&
        !(ts.isBindingElement(p) && p.propertyName === n)
      ) {
        const raw = ts.isShorthandPropertyAssignment(p)
          ? this.checker.getShorthandAssignmentValueSymbol(p)
          : this.checker.getSymbolAtLocation(n);
        const d = raw?.valueDeclaration ?? raw?.declarations?.[0],
          sym = targetSymbol(this.checker, n);
        if (
          d &&
          sym &&
          d.getSourceFile() === fn.getSourceFile() &&
          !(d.pos >= fn.pos && d.end <= fn.end)
        )
          out.set(n.text, sym);
      }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn, visit);
    return [...out];
  }

  private tagger(
    aliases?: ReadonlyMap<ts.StringLiteral, string>
  ): ts.TransformerFactory<ts.SourceFile> {
    return (ctx) => (sf) => {
      const hook = (name: string, id: number, ...a: ts.Expression[]) =>
        f.createCallExpression(f.createIdentifier(name), undefined, [
          f.createNumericLiteral(id),
          ...a,
        ]);
      const reg = (n: ts.Node, fn: ts.Expression) => {
        const free = this.freeOf(n);
        return hook(
          '__pui_f',
          this.id(
            n,
            free.map((e) => e[1])
          ),
          fn,
          f.createArrayLiteralExpression(
            free.map(([name]) =>
              f.createArrowFunction(
                undefined,
                undefined,
                [],
                undefined,
                undefined,
                f.createIdentifier(name)
              )
            )
          )
        );
      };
      // A function declaration is hoisted, so its registration runs first in its block.
      const nodes = ((list: ts.NodeArray<ts.Node> | undefined, ...rest: [ts.Visitor]) => {
        // `export default function () {}` gets a binding to register by; its name stays `default`.
        const named = list?.map((d) =>
          ts.isFunctionDeclaration(d) && !d.name && d.body
            ? f.updateFunctionDeclaration(
                d,
                d.modifiers,
                d.asteriskToken,
                f.createUniqueName('default'),
                d.typeParameters,
                d.parameters,
                d.type,
                d.body
              )
            : d
        );
        const regs =
            named?.flatMap((d, i) =>
              ts.isFunctionDeclaration(d) && d.body
                ? [f.createExpressionStatement(reg(list![i]!, d.name!))]
                : []
            ) ?? [],
          out = ts.visitNodes(named && f.createNodeArray(named), ...rest);
        return regs.length ? f.createNodeArray([...regs, ...out!]) : out;
      }) as typeof ts.visitNodes;
      const each = <T extends ts.Node>(x: T) => ts.visitEachChild(x, visit, ctx, nodes)!,
        sub = (x: ts.Node) => ts.visitNode(x, visit) as ts.Expression;
      const visit = (n: ts.Node): ts.Node => {
        if (aliases && ts.isStringLiteral(n)) {
          const alias = aliases.get(n);
          if (alias !== undefined) return f.createStringLiteral(alias);
        }
        if (
          (ts.isGetAccessor(n) || ts.isSetAccessor(n) || ts.isAutoAccessorPropertyDeclaration(n)) &&
          authoredAccessor(n)
        )
          this.refuse(n, ACCESSOR);
        if (this.unsetRead(n)) return hook('__pui_u', this.id(n));
        if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && nameOf(n) !== null)
          return reg(n, each(n));
        // A method that reads `super` or a function named by a computed key stays as written, so it keeps its home object
        // and name; the compiler cannot lower it.
        if (
          ts.isMethodDeclaration(n) &&
          ts.isObjectLiteralExpression(n.parent) &&
          n.body &&
          !usesSuper(n) &&
          nameOf(n) !== null
        ) {
          const v = each(n);
          return f.createPropertyAssignment(
            nameOf(n) === '__proto__'
              ? f.createComputedPropertyName(f.createStringLiteral('__proto__'))
              : v.name,
            reg(
              n,
              f.createFunctionExpression(
                v.modifiers?.filter(ts.isModifier),
                v.asteriskToken,
                undefined,
                undefined,
                v.parameters,
                undefined,
                v.body!
              )
            )
          );
        }
        if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n))
          return hook('__pui_o', this.id(n), each(n));
        if (
          ts.isCallExpression(n) &&
          !n.questionDotToken &&
          n.expression.kind !== ts.SyntaxKind.SuperKeyword &&
          n.expression.kind !== ts.SyntaxKind.ImportKeyword &&
          !ts.isOptionalChain(n)
        ) {
          const c = unwrap(n.expression);
          if (
            ts.isOptionalChain(c) ||
            ((ts.isPropertyAccessExpression(c) || ts.isElementAccessExpression(c)) &&
              c.expression.kind === ts.SyntaxKind.SuperKeyword) ||
            (ts.isPropertyAccessExpression(c) && ts.isPrivateIdentifier(c.name))
          )
            return each(n);
          const args = n.arguments.map(sub),
            id = this.id(n);
          const ref =
            ts.isPropertyAccessExpression(c) || ts.isElementAccessExpression(c)
              ? [
                  sub(c.expression),
                  ts.isPropertyAccessExpression(c)
                    ? f.createStringLiteral(c.name.text)
                    : sub(c.argumentExpression),
                ]
              : [sub(c)];
          return f.createCallExpression(hook('__pui_c', id, ...ref), undefined, args);
        }
        return each(n);
      };
      return f.updateSourceFile(sf, nodes(sf.statements, visit) as ts.NodeArray<ts.Statement>);
    };
  }
}
