/**
 * Direct TypeScript AST -> Structured HIR (version 6) producer.
 * Shares frontend analysis, authoring-symbol resolution, and capability metadata.
 */
import path from 'node:path';
import ts from 'typescript';
import { CAPABILITY_REGISTRY, isSvgTag, materialError, PREFERENCE_KEYS, type CapabilityInputKind } from './capabilities.ts';
import {
  analyzeProtoProgram, AUTHORING_DECLARATIONS, getAuthoringExports,
  getAuthoringName, getObjectPropExpr, isAuthHandle, nodeLoc, PRELUDE_PATH,
  resolveConstExpr, staticPropertyName, unalias, unwrap,
  type ProtoDiagnostic, type ProtoSourceClosure,
} from './frontend.ts';
import { INPUT_EVENTS, inputFields, lookupDataType, numberBits, PROTO_TARGETS } from './ir.ts';
import type * as IR from './ir.ts';

export { AUTHORING_DECLARATIONS };
export interface ComponentEntry { fileName: string; exportName?: string; publicName?: string }
export type ComponentProduction = { sourceClosure: ProtoSourceClosure } & (
  | { status: 'produced'; component: IR.ComponentIR; diagnostics: ProtoDiagnostic[] }
  | { status: 'unavailable'; component?: undefined; diagnostics: ProtoDiagnostic[] }
);

const SK = ts.SyntaxKind;
const TF = ts.TypeFlags;
const FND = 'C-COMPILER-FOUNDATION-0001-';
const TRACKING = 'proto-compiler/slim-90';

class ProducerIssue extends Error {
  readonly code: string;
  readonly category: ProtoDiagnostic['category'];
  readonly capabilityKey: string;
  readonly node: ts.Node;
  constructor(code: string, category: ProtoDiagnostic['category'], capabilityKey: string, node: ts.Node, message: string) {
    super(message);
    this.code = code; this.category = category; this.capabilityKey = capabilityKey; this.node = node;
  }
}

function fail(capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue('PUI_COMPILER_MISSING', 'compiler-missing', capabilityKey, node, message);
}
function rejectSource(code: string, capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue(code, 'source-invalid', capabilityKey, node, message);
}

const asObj = (expr?: ts.Expression): ts.ObjectLiteralExpression | undefined => { const u = expr && unwrap(expr); return u && ts.isObjectLiteralExpression(u) ? u : undefined; };
const asArr = (expr?: ts.Expression): ts.ArrayLiteralExpression | undefined => { const u = expr && unwrap(expr); return u && ts.isArrayLiteralExpression(u) ? u : undefined; };
const readString = (expr?: ts.Expression): string | undefined => { const u = expr && unwrap(expr); return u && ts.isStringLiteralLike(u) ? u.text : undefined; };
const readNumber = (expr?: ts.Expression): number | undefined => {
  const u = expr && unwrap(expr);
  if (!u) return undefined;
  if (ts.isNumericLiteral(u)) return Number(u.text);
  if (ts.isPrefixUnaryExpression(u) && (u.operator === SK.MinusToken || u.operator === SK.PlusToken)) {
    const val = readNumber(u.operand);
    return val === undefined ? undefined : u.operator === SK.MinusToken ? -val : val;
  }
  return undefined;
};
const readBool = (expr?: ts.Expression): boolean | undefined => {
  const u = expr && unwrap(expr);
  if (!u) return undefined;
  if (u.kind === SK.TrueKeyword) return true;
  if (u.kind === SK.FalseKeyword) return false;
  if (ts.isPrefixUnaryExpression(u) && u.operator === SK.ExclamationToken) { const v = readBool(u.operand); return v === undefined ? undefined : !v; }
  return undefined;
};

function objectEntries(obj: ts.ObjectLiteralExpression) {
  const out: { name: string; expr: ts.Expression; node: ts.ObjectLiteralElementLike }[] = [];
  for (const prop of obj.properties) {
    const name = ts.isPropertyAssignment(prop) || ts.isMethodDeclaration(prop) ? staticPropertyName(prop.name) : ts.isShorthandPropertyAssignment(prop) ? prop.name.text : undefined;
    const expr = ts.isPropertyAssignment(prop) ? prop.initializer : ts.isShorthandPropertyAssignment(prop) ? prop.name : undefined;
    if (name && expr) out.push({ name, expr, node: prop });
  }
  return out;
}

function defaultComponentName(fileName: string): string {
  const stem = path.basename(fileName).replace(/(?:\.proto)?(?:\.[cm]?[jt]sx?)?(?:\.txt)?$/, '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).map((w) => (w[0] ? w[0].toUpperCase() + w.slice(1) : '')).join('');
  return /^[A-Za-z_]/.test(stem) ? stem : `Proto${stem || 'Component'}`;
}

const BIN_OPS: Partial<Record<ts.SyntaxKind, IR.BinOp>> = {
  [SK.PlusToken]: 'add', [SK.MinusToken]: 'sub', [SK.AsteriskToken]: 'mul', [SK.SlashToken]: 'div', [SK.PercentToken]: 'mod',
  [SK.EqualsEqualsToken]: 'eq', [SK.EqualsEqualsEqualsToken]: 'eq', [SK.ExclamationEqualsToken]: 'neq', [SK.ExclamationEqualsEqualsToken]: 'neq',
  [SK.LessThanToken]: 'lt', [SK.LessThanEqualsToken]: 'lte', [SK.GreaterThanToken]: 'gt', [SK.GreaterThanEqualsToken]: 'gte',
  [SK.AmpersandAmpersandToken]: 'and', [SK.BarBarToken]: 'or',
};

const TRAIT_CAPS: Record<string, { kind: IR.CapabilityKind; takesConfig?: boolean }> = {
  asFocusable: { kind: 'focus' },
  asAccessible: { kind: 'accessible' },
  asTrigger: { kind: 'trigger' },
  asControlLabel: { kind: 'control-label' },
  asFocusScope: { kind: 'focusScope', takesConfig: true },
};
const NATIVE_CAPS: Record<string, IR.CapabilityKind> = { textControl: 'text-control', imageView: 'image-view', filePicker: 'file-picker' };
const isContextParam = (type: ts.Type) => /^(ReadContext|ActionContext|TaskContext|InputReadContext|Renderer)$/.test(type.symbol?.name ?? '');

type StaticEnv = Map<ts.Symbol, StaticVal>;
/** `at` is the object entry a value was written in; `partial` is the entry that hides keys the compiler cannot read. */
type StaticVal = (
  | { kind: 'expr'; node: ts.Expression; env?: StaticEnv; allocKey?: string }
  | { kind: 'proto'; call: ts.CallExpression; env: StaticEnv; key: string }
  | { kind: 'hook'; call: ts.CallExpression; env: StaticEnv }
  | { kind: 'obj'; props: Map<string, StaticVal>; node: ts.Expression; partial?: ts.Node }
  | { kind: 'arr'; items: StaticVal[]; node: ts.Expression }
  | { kind: 'fn'; decl: ts.FunctionLikeDeclaration; env: StaticEnv }
  | { kind: 'mod'; sym: ts.Symbol }
) & { at?: ts.Node; atEnv?: StaticEnv };
type StaticObj = Extract<StaticVal, { kind: 'obj' }>;
/** Where a static value was written: what a diagnostic points at, and what a read lowered at the call lowers. */
const nodeOf = (v: StaticVal): ts.Node => (v.kind === 'fn' ? v.at ?? v.decl : v.kind === 'mod' ? v.at ?? v.sym.declarations![0]! : 'call' in v ? v.call : (v.kind === 'obj' && v.partial) || v.node);
const leaf = (v?: StaticVal) => (v?.kind === 'expr' ? unwrap(v.node) : undefined);
/** Absent at runtime: no value, `undefined` or `void`. */
const undef = (v?: StaticVal, n = leaf(v)) => !v || (!!n && (ts.isVoidExpression(n) || (ts.isIdentifier(n) && n.text === 'undefined')));

const unionOf = (t: ts.Type): ts.Type[] => (t.isUnion() ? t.types : [t]);

function mergeStaticEnv(a?: StaticEnv, b?: StaticEnv): StaticEnv {
  const out = new Map<ts.Symbol, StaticVal>();
  a?.forEach((v, k) => out.set(k, v));
  b?.forEach((v, k) => out.set(k, v));
  return out;
}

type HandleValue =
  | { kind: 'def' }
  | { kind: 'prop' | 'state' | 'capture' | 'context' | 'derived' | 'event'; id: string; type: IR.ValueType }
  | { kind: 'props'; map: Map<string, { id: string; type: IR.ValueType }> }
  | { kind: 'action' | 'task'; id: string }
  | { kind: 'focus' | 'focus-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'accessible'; cap: IR.CapabilityUse<'accessible'> }
  | { kind: 'control-label'; cap: IR.CapabilityUse<'control-label'> }
  | { kind: 'file-picker' | 'picker-reset'; cap: IR.CapabilityUse<'file-picker'> }
  | { kind: 'sub-cancel'; subs: { role: string; fn: string }[]; entry: { role: string; fn: string } }
  | { kind: 'pref'; key: string }
  | { kind: 'const'; node: ts.Expression; type: IR.ValueType }
  | { kind: 'bag'; map: Map<string, HandleValue>; partial?: ts.Node };

interface CompBuilder {
  compId: string; seq: number; nextId: (prefix: string) => string;
  props: IR.InputBinding[]; consumes: IR.ContextRead[]; provides: IR.ContextProvide[];
  fields: IR.InitialField[]; signals: IR.Binding[]; controlled: IR.ControlledPair[];
  capabilities: IR.CapabilityUse[]; behaviors: IR.Behavior[]; tasks: IR.TaskIR[];
  created: string[]; unmounted: string[]; observers: IR.ChangeObserver[];
  connections: IR.EventConnection[]; projections: IR.NamedBehavior[]; actions: IR.NamedBehavior[];
  exposed: Set<string>;
  /** What each named hook's first install returned, as the runtime hands it to every later call of that name. */
  hookResults?: Map<string, HandleValue | undefined>; hooksInstalling?: Set<string>;
  /** Why the compiler may have passed over setup code the runtime runs, which could return early or install a hook first. */
  unread?: string;
  env: Map<ts.Symbol, HandleValue>; typesById: Map<string, IR.ValueType>; helperCache: Map<ts.Node, string>;
  /** Setup helpers being evaluated, and whether the next call's return value is the prototype's renderer. */
  helpersActive?: Set<ts.Node>; rendersNext?: boolean;
  capNodes?: Map<IR.CapabilityUse, ts.Node>;
  /** Handles that calls in a bound object made, so a read of the object does not run them again. */
  boundCalls?: Map<ts.Node, HandleValue>;
  renderFn?: ts.FunctionLikeDeclaration; currentHook?: string;
  focusFields?: { focused: string; focusVisible: string };
  prefFields?: Map<string, string>; prefPub?: IR.Behavior;
}

class ModuleProducer {
  readonly checker: ts.TypeChecker;
  readonly rootDir: string;
  readonly entryFile: ts.SourceFile;
  readonly authExports: Map<ts.Symbol, string>;
  readonly types: IR.DataType[] = [];
  readonly typeKeys = new Map<string, IR.DataRef>();
  readonly keys: IR.ContextKeyIR[] = [];
  readonly keyCache = new Map<ts.Node, IR.ContextKeyIR>();
  readonly externs: IR.ExternIR[] = [];
  readonly externCache = new Map<unknown, IR.ExternIR>();
  readonly families: IR.AnatomyFamilyIR[] = [];
  readonly familyCache = new Map<string, IR.AnatomyFamilyIR>();
  readonly components: IR.ComponentBody[] = [];
  readonly componentCache = new Map<string, string>();
  readonly usedCompIds = new Set<string>();
  readonly entryExports = new Map<ts.Symbol, string>();
  staticEnv: StaticEnv = new Map();
  globalSeq = 0;

  constructor(program: ts.Program, entryFile: ts.SourceFile, rootDir: string) {
    this.checker = program.getTypeChecker();
    this.entryFile = entryFile;
    this.rootDir = rootDir;
    this.authExports = getAuthoringExports(program);
    const modSym = this.checker.getSymbolAtLocation(entryFile);
    if (modSym) {
      for (const exp of this.checker.getExportsOfModule(modSym)) {
        if (exp.name === 'default') continue;
        const target = unalias(this.checker, exp);
        if (target && !this.entryExports.has(target)) this.entryExports.set(target, exp.name);
      }
    }
  }

  ownerDecl(call: ts.CallExpression): ts.VariableDeclaration | undefined {
    let cur: ts.Node | undefined = call.parent;
    while (
      cur &&
      (ts.isParenthesizedExpression(cur) ||
        ts.isAsExpression(cur) ||
        ts.isTypeAssertionExpression(cur) ||
        ts.isSatisfiesExpression(cur) ||
        ts.isNonNullExpression(cur))
    ) {
      cur = cur.parent;
    }
    return cur && ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name) ? cur : undefined;
  }

  localBindingName(call: ts.CallExpression): string | undefined {
    const decl = this.ownerDecl(call);
    return decl && ts.isIdentifier(decl.name) ? decl.name.text : undefined;
  }

  exportNameOf(call: ts.CallExpression): string | undefined {
    const decl = this.ownerDecl(call);
    const sym = decl && this.symOf(decl.name);
    return sym ? this.entryExports.get(sym) : undefined;
  }

  spanOf(node: ts.Node): IR.SourceSpan {
    const file = node.getSourceFile().fileName, rel = path.relative(this.rootDir, file);
    return { file: rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : path.basename(file), start: node.getStart(), end: node.getEnd() };
  }
  symOf(node: ts.Node) {
    return unalias(this.checker, ts.isIdentifier(node) && node.parent && ts.isShorthandPropertyAssignment(node.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.checker.getSymbolAtLocation(node));
  }
  typeOf(node: ts.Node) { return this.checker.getTypeAtLocation(node); }
  authName(expr: ts.Expression) { return getAuthoringName(this.checker, this.authExports, expr); }
  resolveExpr(expr: ts.Expression) {
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr' ? val.node : val?.kind === 'proto' || val?.kind === 'hook' ? val.call : resolveConstExpr(this.checker, expr);
  }

  staticFp(val: StaticVal, seen = new Set<StaticVal>()): string {
    if (seen.has(val)) return '*';
    seen.add(val);
    if (val.kind === 'expr') return val.node.getText();
    if (val.kind === 'fn') return `fn@${val.decl.pos}:${val.decl.end}`;
    if (val.kind === 'proto' || val.kind === 'hook') return `${val.kind}@${val.call.pos}`;
    if (val.kind === 'mod') return `mod@${val.sym.name}`;
    if (val.kind === 'arr') return `[${val.items.map((x) => this.staticFp(x, seen)).join(',')}]`;
    return `{${[...val.props].map(([k, v]) => `${k}:${this.staticFp(v, seen)}`).join(',')}}`;
  }

  envFp(env: StaticEnv): string {
    return [...env].map(([s, v]) => `${s.name}=${this.staticFp(v)}`).join(';');
  }

  /** The plain data `expr` folds to, else compiler-missing. */
  known(expr: ts.Expression, what: string): unknown {
    return this.data(this.evalStatic(expr, this.staticEnv) ?? { kind: 'expr', node: expr }, what);
  }

  /** The plain data a static value holds, undefined when absent; compiler-missing at the first part not known at compile time. */
  data(v: StaticVal | undefined, what: string): unknown {
    if (v?.kind === 'obj' && !v.partial) return Object.fromEntries([...v.props].map(([k, x]) => [k, this.data(x, what)]));
    if (v?.kind === 'arr') return v.items.map((x) => this.data(x, what));
    const n = leaf(v);
    return undef(v) ? undefined : readString(n) ?? readNumber(n) ?? readBool(n) ?? (n?.kind === SK.NullKeyword ? null : fail('producer/static', nodeOf(v!), `${what} is not known at compile time.`));
  }

  /**
   * Authoring options as the runtime builds them at the call, read through evalStatic: const bindings, factory results and
   * spreads read as written and later entries win. Options the compiler cannot fold, or a key that an entry it cannot read
   * may set, are compiler-missing rather than read as fewer keys.
   */
  opts(arg: ts.Expression | undefined, env = this.staticEnv): StaticObj | undefined {
    return arg && this.obj(this.evalStatic(arg, env) ?? { kind: 'expr', node: arg }, arg);
  }
  obj(v: StaticVal | undefined, at?: ts.Node): StaticObj | undefined {
    return v?.kind === 'obj' ? v : undef(v) ? undefined : fail('producer/options', at ?? nodeOf(v!), 'The compiler cannot read these options.');
  }
  /** What one option holds; undefined when it is absent. */
  opt(o: StaticObj | undefined, key: string): StaticVal | undefined {
    return o?.props.get(key) ?? (o?.partial && fail('producer/options', o.partial, `The compiler cannot tell whether this entry sets ${key}.`));
  }
  /** Every option, for an open set of keys. */
  entries(o: StaticObj | undefined): [string, StaticVal][] {
    return o?.partial ? fail('producer/options', o.partial, 'The compiler cannot read this entry.') : [...(o?.props ?? [])];
  }
  /** The function `v` holds if it closes over no binding this setup lacks, such as a factory's arguments. */
  ownFn(v?: StaticVal) { return v?.kind === 'fn' && [...v.env].every(([s, x]) => this.staticEnv.get(s) === x) ? v.decl : undefined; }
  /** The function an option holds: a method, a function expression or one a name holds. */
  fn(v: StaticVal | undefined, what: string): ts.FunctionLikeDeclaration | undefined {
    return !v ? undefined : this.ownFn(v) ?? fail('producer/options', nodeOf(v), `${what} is not a function the compiler can read.`);
  }
  /** A declaration's setup, entering the scope it closes over, as at runtime. */
  setupOf(o: StaticObj | undefined, at: ts.Node): ts.FunctionLikeDeclaration {
    const v = this.opt(o, 'setup');
    if (v?.kind !== 'fn') fail('producer/setup', v ? nodeOf(v) : at, 'Setup is not a function the compiler can read.');
    this.staticEnv = mergeStaticEnv(this.staticEnv, v.env);
    return v.decl;
  }
  /**
   * The expression an option is written as in its entry, for a read lowered at the call: a handle is named there, while
   * evalStatic folds a handle const to the call that made it. Only an entry written in the scope being lowered names its
   * handles: one a folded call wrote names that call's bindings, which comp.env may hold for another call.
   */
  written(v: StaticVal, env = this.staticEnv): ts.Expression {
    const p = v.atEnv === env ? v.at : undefined;
    return p && ts.isPropertyAssignment(p) ? p.initializer : p && ts.isShorthandPropertyAssignment(p) ? p.name : fail('producer/options', nodeOf(v), 'The compiler cannot read this option.');
  }

  staticString(expr?: ts.Expression): string | undefined {
    const direct = readString(expr);
    if (direct !== undefined) return direct;
    if (!expr) return undefined;
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr' ? readString(val.node) : undefined;
  }

  /**
   * Exposed keys follow the runtime expose contract: a key the runtime rejects (missing, empty, or exposed twice) is
   * source-invalid, and a key the compiler cannot fold is compiler-missing. Whether a target can spell a key is the
   * target's question. A key the runtime would reject is compiler-missing instead when setup code the compiler
   * passed over may come first.
   */
  exposeKey(comp: CompBuilder, call: ts.CallExpression): string {
    const arg = call.arguments[0], key = arg ? this.staticString(arg) : '';
    if (key === undefined) fail('producer/expose', arg!, 'Exposed name is not known at compile time.');
    if (!key || comp.exposed.has(key)) {
      if (comp.unread) fail('producer/setup', arg ?? call, comp.unread);
      rejectSource('PUI_EXPOSE_KEY', 'expose', arg ?? call, key ? `${key} is already exposed.` : 'Exposed name must be a non-empty string.');
    }
    comp.exposed.add(key);
    return key;
  }

  /** A property name as the runtime spells it, a computed key that folds included. */
  keyOf(name: ts.PropertyName, env = this.staticEnv, depth = 0): string | undefined {
    if (!ts.isComputedPropertyName(name)) return staticPropertyName(name);
    const v = this.evalStatic(name.expression, env, depth + 1), n = v?.kind === 'expr' ? unwrap(v.node) : undefined, e = unwrap(name.expression);
    const m = ts.isPropertyAccessExpression(e) ? this.symOf(e.name)?.valueDeclaration : undefined;
    const k = (n && (readString(n) ?? readNumber(n))) ?? (m && ts.isEnumMember(m) ? this.checker.getConstantValue(m) : undefined);
    return k === undefined ? undefined : String(k);
  }

  /** What a name holds, read through its declaration, never its type; undefined when it can change or is not readable. */
  symVal(sym: ts.Symbol, env: StaticEnv, ev: (x: ts.Expression) => StaticVal | undefined): StaticVal | undefined {
    const d = sym.declarations?.find((x) => ts.isFunctionLike(x) && 'body' in x && x.body) ?? sym.valueDeclaration;
    const bound = (b: ts.Node): StaticVal | undefined => {
      if (ts.isVariableDeclaration(b)) return b.initializer && b.parent.flags & ts.NodeFlags.Const ? ev(b.initializer) : undefined;
      const key = ts.isBindingElement(b) && ts.isObjectBindingPattern(b.parent) && !b.initializer && !b.dotDotDotToken ? (b.propertyName ? this.keyOf(b.propertyName, env) : ts.isIdentifier(b.name) ? b.name.text : undefined) : undefined;
      return key === undefined ? undefined : this.member(bound(b.parent.parent), key, env, ev);
    };
    if (d && ts.isExportAssignment(d)) return d.isExportEquals ? undefined : ev(d.expression);
    if (d && ts.isFunctionLike(d) && 'body' in d && d.body) return { kind: 'fn', decl: d, env };
    if (d && (ts.isSourceFile(d) || ts.isModuleDeclaration(d))) return { kind: 'mod', sym };
    return d && bound(d);
  }

  /** What `key` holds in a known object or module. */
  member(base: StaticVal | undefined, key: string, env: StaticEnv, ev: (x: ts.Expression) => StaticVal | undefined): StaticVal | undefined {
    if (base?.kind === 'obj') return base.props.get(key);
    const x = base?.kind === 'mod' ? this.checker.getExportsOfModule(base.sym).find((s) => s.name === key) : undefined;
    return x && this.symVal(unalias(this.checker, x)!, env, ev);
  }

  evalStatic(expr: ts.Expression, env: StaticEnv, depth = 0, stack = '', active = new Set<ts.FunctionLikeDeclaration>()): StaticVal | undefined {
    if (depth > 24) return undefined;
    const inner = unwrap(expr);
    const ev = (x: ts.Expression) => this.evalStatic(x, env, depth + 1, stack, active);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      return sym && (env.get(sym) ?? this.symVal(sym, env, ev));
    }
    if (ts.isFunctionExpression(inner) || ts.isArrowFunction(inner)) return inner.body ? { kind: 'fn', decl: inner, env } : undefined;
    if (ts.isObjectLiteralExpression(inner)) {
      // Later entries win; an entry the compiler cannot read hides the ones before it and leaves the object `partial`.
      const props = new Map<string, StaticVal>();
      let partial: ts.Node | undefined;
      for (const p of inner.properties) {
        const k = p.name && this.keyOf(p.name, env, depth), v = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : undefined;
        const spread = ts.isSpreadAssignment(p) ? ev(p.expression) : undefined;
        // `__proto__:` sets the prototype, which the compiler does not follow.
        if (k !== undefined && k !== '__proto__' && v) props.set(k, { ...(ev(v) ?? { kind: 'expr', node: v, env }), at: p, atEnv: env });
        else if (k !== undefined && ts.isMethodDeclaration(p) && p.body) props.set(k, { kind: 'fn', decl: p, env, at: p });
        else if (spread?.kind === 'obj' && !spread.partial) spread.props.forEach((x, key) => props.set(key, x));
        else { if (k === undefined) props.clear(); else props.delete(k); partial = p; }
      }
      return { kind: 'obj', props, partial, node: inner };
    }
    if (ts.isArrayLiteralExpression(inner)) {
      const items: StaticVal[] = [];
      for (const el of inner.elements) {
        const spread = ts.isSpreadElement(el) ? ev(el.expression) : undefined;
        if (spread?.kind === 'arr') items.push(...spread.items);
        // A spread of unknown length leaves every later index unknown.
        else if (ts.isSpreadElement(el)) return { kind: 'expr', node: inner, env };
        else items.push(ev(el) ?? { kind: 'expr', node: el, env });
      }
      return { kind: 'arr', items, node: inner };
    }
    if (ts.isPropertyAccessExpression(inner)) return this.member(ev(inner.expression), inner.name.text, env, ev);
    if (ts.isElementAccessExpression(inner)) {
      const base = ev(inner.expression), idxV = ev(inner.argumentExpression);
      const idxExpr = idxV?.kind === 'expr' ? idxV.node : inner.argumentExpression, key = readString(idxExpr);
      if (base?.kind === 'arr') { const n = readNumber(idxExpr); return n !== undefined ? base.items[n] : undefined; }
      return key === undefined ? undefined : this.member(base, key, env, ev);
    }
    if (ts.isCallExpression(inner)) {
      const an = this.authName(inner.expression);
      if (an === 'definePrototype') return { kind: 'proto', call: inner, env, key: `${inner.pos}:${this.envFp(env)}` };
      if (an === 'defineAsHook') return { kind: 'hook', call: inner, env };
      if (an && /^(createContextKey|createAnatomyFamily|declareExtern|tw|equals|asFocusable|asAccessible|asTrigger|asControlLabel|asFocusScope)$/.test(an)) {
        return { kind: 'expr', node: inner, env, ...(an === 'createAnatomyFamily' ? { allocKey: `${inner.pos}:${stack}` } : {}) };
      }
      // Fold the body the callee holds, not the checker's type-picked signature.
      const callee = ev(inner.expression), body = callee?.kind === 'fn' ? callee.decl.body : undefined;
      if (callee?.kind === 'fn' && body) {
        const sig = callee.decl, baseEnv = callee.env;
        // Arguments bind as at runtime; under a default, an argument whose type admits undefined
        // leaves the parameter unknown. The svg factories are a made-up node with no type.
        const args: StaticVal[] = [];
        const mayUnset = (v?: StaticVal) => !!leaf(v) && leaf(v)!.pos >= 0 && unionOf(this.typeOf(leaf(v)!)).some((t) => t.flags & (TF.Undefined | TF.Void | TF.Any | TF.Unknown | TF.TypeVariable));
        for (const a of inner.arguments) {
          const v = ev(ts.isSpreadElement(a) ? a.expression : a) ?? { kind: 'expr', node: a, env };
          if (!ts.isSpreadElement(a)) args.push(v);
          else if (v.kind === 'arr') args.push(...v.items);
          else return { kind: 'expr', node: inner, env };
        }
        const params = sig.parameters.filter((p) => p.name.getText() !== 'this');
        if (active.has(sig)) rejectSource('PUI_RENDER_CYCLE', 'view', inner, 'Recursive helper call is unsupported.');
        active.add(sig);
        try {
          const nextStack = `${stack}/${inner.pos}`;
          const sub = new Map(baseEnv), names = (n: ts.BindingName): ts.Identifier[] => (ts.isIdentifier(n) ? [n] : n.elements.flatMap((e) => (ts.isBindingElement(e) ? names(e.name) : [])));
          params.forEach((p, i) => {
            // Parameters bind afresh: an unknown one hides another call's binding in the env.
            for (const id of names(p.name)) sub.set(this.symOf(id)!, { kind: 'expr', node: id, env: new Map() });
            const ps = ts.isIdentifier(p.name) ? this.symOf(p.name) : undefined;
            const v = p.dotDotDotToken ? { kind: 'arr' as const, items: args.slice(i), node: p.name as ts.Identifier } : args[i];
            if (ps && p.initializer && undef(v)) sub.set(ps, this.evalStatic(p.initializer, sub, depth + 1, nextStack, active) ?? { kind: 'expr', node: p.initializer, env: sub });
            else if (ps && v && !(p.initializer && mayUnset(v))) sub.set(ps, v);
          });
          if (ts.isBlock(body)) {
            for (const st of body.statements) {
              if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const)) {
                for (const d of st.declarationList.declarations) {
                  if (ts.isIdentifier(d.name) && d.initializer) {
                    const ds = this.symOf(d.name);
                    if (ds) sub.set(ds, this.evalStatic(d.initializer, sub, depth + 1, nextStack, active) ?? { kind: 'expr', node: d.initializer, env: sub });
                  }
                }
              } else if (ts.isReturnStatement(st) && st.expression) {
                return this.evalStatic(st.expression, sub, depth + 1, nextStack, active) ?? { kind: 'expr', node: st.expression, env: sub };
              } else return undefined;
            }
            return undefined;
          }
          return this.evalStatic(body, sub, depth + 1, nextStack, active) ?? { kind: 'expr', node: body, env: sub };
        } finally {
          active.delete(sig);
        }
      }
    }
    return { kind: 'expr', node: inner, env };
  }

  handleKindOf(type: ts.Type): string | undefined {
    const prop = this.checker.getPropertiesOfType(type).find((item) => String(item.escapedName).startsWith('__@kind@'));
    const propType = prop && this.checker.getTypeOfSymbolAtLocation(prop, prop.valueDeclaration ?? this.entryFile);
    return propType?.isStringLiteral() ? propType.value : undefined;
  }

  internType(key: string, create: () => IR.DataType): IR.DataRef {
    const existing = this.typeKeys.get(key);
    if (existing) return existing;
    const ref: IR.DataRef = `data:${this.types.length}`;
    this.types.push(create());
    this.typeKeys.set(key, ref);
    return ref;
  }
  internRecord(fields: readonly IR.DataField[], source: IR.SourceSpan): IR.DataRef {
    return this.internType(`rec:${fields.map((f) => `${f.name}:${f.type}`).join(',')}`, () => ({ kind: 'record', fields, source }));
  }
  internTextList(source: IR.SourceSpan): IR.DataRef { return this.internType('text-list', () => ({ kind: 'text-list', source })); }

  lowerObjectFields(type: ts.Type, node: ts.Node, skipName?: string, active?: Set<ts.Type>): IR.DataField[] {
    return this.checker.getPropertiesOfType(type)
      .filter((prop) => prop.name !== skipName)
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((prop) => ({ name: prop.name, type: this.lowerType(this.checker.getTypeOfSymbolAtLocation(prop, node), node, false, active), source: this.spanOf(node) }));
  }

  lowerType(type: ts.Type, node: ts.Node, widen = false, active = new Set<ts.Type>()): IR.ValueType {
    const ch = this.checker;
    const guardCycle = <T>(fn: () => T): T => {
      if (active.has(type)) fail('producer/recursive-data', node, `Recursive data type ${ch.typeToString(type)}.`);
      active.add(type);
      try { return fn(); } finally { active.delete(type); }
    };
    if (type.flags & (TF.Void | TF.Undefined)) return 'unit';
    if ((type.flags & TF.Boolean) || (type.isUnion() && type.types.length === 2 && type.types.every((p) => Boolean(p.flags & TF.BooleanLiteral)))) return 'bool';
    if (type.flags & TF.BooleanLiteral) return widen ? 'bool' : fail('producer/value-type', node, `Restricted boolean ${ch.typeToString(type)}.`);
    if (type.flags & TF.Number) return 'number';
    if (type.flags & TF.NumberLiteral) return widen ? 'number' : fail('producer/value-type', node, `Restricted number ${ch.typeToString(type)}.`);
    if (type.flags & TF.String) return 'text';
    if (type.flags & TF.StringLiteral) { const v = (type as ts.StringLiteralType).value; return widen ? 'text' : this.internType(`lit:${v}`, () => ({ kind: 'text-literal', value: v, source: this.spanOf(node) })); }
    if (this.handleKindOf(type) === 'style-tokens') return 'tokens';
    if (ch.isArrayType(type)) {
      const elem = ch.getTypeArguments(type as ts.TypeReference)[0];
      if (elem && (elem.flags & TF.String)) return this.internTextList(this.spanOf(node));
      fail('producer/value-type', node, `Unsupported array ${ch.typeToString(type)}.`);
    }
    if (type.isUnion()) {
      if (type.types.every((p) => Boolean(p.flags & TF.NumberLiteral))) return widen ? 'number' : fail('producer/value-type', node, `Restricted numeric union ${ch.typeToString(type)}.`);
      if (type.types.every((p) => Boolean(p.flags & TF.StringLike))) return 'text';
      if (type.types.length === 2 && type.types.every((p) => Boolean(p.flags & TF.Object))) {
        const omitted = type.types.find((p) => { const k = p.getProperty('kind'), kt = k && ch.getTypeOfSymbolAtLocation(k, node); return p.getProperties().length === 1 && kt?.isStringLiteral() && kt.value === 'omitted'; });
        const present = type.types.find((p) => p !== omitted), pk = present?.getProperty('kind'), pv = present?.getProperty('value');
        if (omitted && present && pk && pv && present.getProperties().length === 2 && (ch.getTypeOfSymbolAtLocation(pk, node) as ts.StringLiteralType).value === 'present') {
          return guardCycle(() => {
            const inner = this.lowerType(ch.getTypeOfSymbolAtLocation(pv, node), node, false, active);
            return this.internType(`pres:${inner}`, () => ({ kind: 'presence', value: inner, source: this.spanOf(node) }));
          });
        }
      }
      if (type.types.every((p) => Boolean(p.flags & (TF.Object | TF.Intersection)) && !isAuthHandle(p, ch))) {
        const disc = ch.getPropertiesOfType(type.types[0]!).map((p) => p.name).find((nm) => {
          const tags = new Set<string>();
          return type.types.every((arm) => { const p = arm.getProperty(nm), pt = p && ch.getTypeOfSymbolAtLocation(p, node); if (!pt?.isStringLiteral() || tags.has(pt.value)) return false; tags.add(pt.value); return true; });
        });
        if (disc) {
          return guardCycle(() => {
            const cases = type.types.map((arm) => {
              const tag = (ch.getTypeOfSymbolAtLocation(arm.getProperty(disc)!, node) as ts.StringLiteralType).value;
              return { tag, payload: this.internRecord(this.lowerObjectFields(arm, node, disc, active), this.spanOf(node)), source: this.spanOf(node) };
            }).sort((a, b) => (a.tag < b.tag ? -1 : 1));
            return this.internType(`tag:${disc}:${cases.map((c) => `${c.tag}=${c.payload}`).join('|')}`, () => ({ kind: 'tagged', discriminant: disc, cases, source: this.spanOf(node) }));
          });
        }
      }
      fail('producer/value-type', node, `Unsupported union ${ch.typeToString(type)}.`);
    }
    if ((type.flags & (TF.Object | TF.Intersection)) && !isAuthHandle(type, ch) && type.getCallSignatures().length === 0) {
      return guardCycle(() => this.internRecord(this.lowerObjectFields(type, node, undefined, active), this.spanOf(node)));
    }
    fail('producer/value-type', node, `Unsupported type ${ch.typeToString(type)}.`);
  }

  lowerTypeArg(call: ts.CallExpression, index: number, fallback: () => IR.ValueType): IR.ValueType {
    const arg = call.typeArguments?.[index];
    return arg ? this.lowerType(this.checker.getTypeFromTypeNode(arg), call) : fallback();
  }
  exprType(expr: ts.Expression, expected?: IR.ValueType): IR.ValueType {
    const type = this.typeOf(expr);
    return expected && (type.flags & (TF.NumberLiteral | TF.BooleanLiteral | TF.StringLiteral)) ? expected : this.lowerType(type, expr, true);
  }

  resolveContextKey(expr: ts.Expression): IR.ContextKeyIR {
    const call = this.resolveExpr(expr);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'createContextKey') fail('producer/context-key', expr, 'Expected createContextKey.');
    let key = this.keyCache.get(call);
    if (!key) {
      const vt = this.lowerTypeArg(call, 0, () => 'text'), debugName = readString(call.arguments[0]) ?? `ctx_${++this.globalSeq}`;
      const localName = this.localBindingName(call) ?? debugName;
      const exportName = this.exportNameOf(call);
      key = {
        binding: { id: `ctxk:${this.keys.length}`, name: localName, type: vt, source: this.spanOf(call) },
        debugName,
        ...(exportName ? { exportName } : {}),
      };
      this.keys.push(key); this.keyCache.set(call, key);
    }
    return key;
  }

  resolveExtern(expr: ts.Expression): IR.ExternIR {
    const inner = unwrap(expr);
    if (this.authName(inner) === 'delay') {
      const key = this.symOf(inner)!;
      if (this.externCache.has(key)) return this.externCache.get(key)!;
      const source = this.spanOf(inner);
      const okPayload = this.internRecord([{ name: 'value', type: 'number', source }], source);
      const errLit = this.internType('lit:invalid-duration', () => ({ kind: 'text-literal', value: 'invalid-duration', source }));
      const errPayload = this.internRecord([{ name: 'error', type: errLit, source }], source);
      const resType = this.internType(`tag:kind:err=${errPayload}|ok=${okPayload}`, () => ({ kind: 'tagged', discriminant: 'kind', cases: [{ tag: 'err', payload: errPayload, source }, { tag: 'ok', payload: okPayload, source }], source }));
      const ext: IR.ExternIR = { intrinsic: 'delay', binding: { id: `ext:${this.externs.length}`, name: 'delay', type: resType, source }, name: 'delay', params: [{ id: 'ms', name: 'milliseconds', type: 'number', source }], effect: 'after-state-commit', lifetime: 'task', async: true, targets: [...PROTO_TARGETS] };
      this.externs.push(ext); this.externCache.set(key, ext);
      return ext;
    }
    // Read where the declaration runs: each factory call declares its own extern.
    const st = this.evalStatic(inner, this.staticEnv), call = st?.kind === 'expr' ? unwrap(st.node) : this.resolveExpr(inner);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'declareExtern') fail('producer/extern', expr, 'Expected declareExtern or delay.');
    const cfg = this.opts(call.arguments[0], st?.kind === 'expr' ? st.env : undefined), name = this.data(this.opt(cfg, 'name'), 'The extern name');
    if (typeof name !== 'string') fail('producer/extern', call, 'declareExtern requires name.');
    const cacheKey = `${name}@${call.pos}`, targets = [this.data(this.opt(cfg, 'targets'), 'The extern targets') ?? []].flat().filter((t) => PROTO_TARGETS.includes(t as IR.ProtoTarget)) as IR.ProtoTarget[];
    if (this.externCache.has(cacheKey)) return this.externCache.get(cacheKey)!;
    const params: IR.Binding[] = call.typeArguments?.[0] && ts.isTupleTypeNode(call.typeArguments[0])
      ? call.typeArguments[0].elements.map((el, i) => ({ id: `p${i}`, name: ts.isNamedTupleMember(el) ? el.name.text : `arg${i}`, type: this.lowerType(this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el), el), source: this.spanOf(el) })) : [];
    const id0 = ts.isIdentifier(inner) ? inner.text : `ext_${this.externs.length}`, id = this.externs.some((e) => e.binding.id === id0) ? `${id0}_${this.externs.length}` : id0;
    const ext: IR.ExternIR = { binding: { id, name: id, type: this.lowerTypeArg(call, 1, () => 'unit'), source: this.spanOf(call) }, name, params, effect: 'after-state-commit', lifetime: 'task', async: true, targets };
    this.externs.push(ext); this.externCache.set(cacheKey, ext);
    return ext;
  }

  resolveAnatomyFamily(expr: ts.Expression, st = this.evalStatic(expr, this.staticEnv)): IR.AnatomyFamilyIR {
    const call = st?.kind === 'expr' ? unwrap(st.node) : this.resolveExpr(expr);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'createAnatomyFamily') fail('producer/anatomy', expr, 'Expected createAnatomyFamily.');
    const cacheKey = st?.kind === 'expr' && st.allocKey ? st.allocKey : `${call.pos}`;
    let fam = this.familyCache.get(cacheKey);
    if (!fam) {
      const debugName = readString(call.arguments[0]) ?? `fam_${this.families.length}`, scalar = new Map<unknown, IR.ValueType>([['boolean', 'bool'], ['number', 'number'], ['string', 'text']]);
      const roles: IR.AnatomyRole[] = this.entries(this.obj(this.opt(this.opts(call.arguments[1], st?.kind === 'expr' ? st.env : undefined), 'roles'))).map(([name, rv]) => {
        const ro = this.obj(rv), part = <T>(k: string, f: (d: unknown, s: (x: unknown) => IR.ValueType) => T) => this.entries(this.obj(this.opt(ro, k))).map(([n, v]) => ({
          name: n, ...f(this.data(v, `The ${k} of role ${name}`), (x) => scalar.get(x) ?? fail('producer/anatomy', v.at!, `Role ${name} needs part scalars.`)), source: this.spanOf(v.at!),
        }));
        return { name, states: part('states', (d, s) => ({ type: s(d) })), actions: part('actions', (d, s) => ({ params: [d].flat().map(s) })), focusSelf: !!this.data(this.opt(ro, 'focusSelf'), 'focusSelf'), source: this.spanOf(rv.at!) };
      });
      fam = { id: `fam:${this.families.length}`, debugName, roles, source: this.spanOf(call) };
      this.families.push(fam); this.familyCache.set(cacheKey, fam);
    }
    return fam;
  }

  lookupHandle(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) { const sym = this.symOf(inner); return sym ? (bound?.get(sym) ?? comp.env.get(sym)) : undefined; }
    if (ts.isCallExpression(inner)) return comp.boundCalls?.get(inner);
    if (ts.isPropertyAccessExpression(inner)) {
      const base = this.lookupHandle(comp, inner.expression, bound);
      if (base?.kind === 'props') { const item = base.map.get(inner.name.text); return item ? { kind: 'prop', id: item.id, type: item.type } : undefined; }
      if (base?.kind === 'bag') return base.map.get(inner.name.text) ?? (base.partial ? fail('producer/options', inner, `The compiler cannot read an entry that may set ${inner.name.text}.`) : undefined);
      if (base?.kind === 'focus' && (inner.name.text === 'focused' || inner.name.text === 'focusVisible')) {
        const fid = this.ensureFocusFields(comp, inner)[inner.name.text];
        return { kind: 'state', id: fid, type: 'bool' };
      }
      if (base?.kind === 'focus' && inner.name.text === 'focusSelf') return { kind: 'focus-cmd', cap: base.cap };
      if (base?.kind === 'file-picker' && inner.name.text === 'reset') return { kind: 'picker-reset', cap: base.cap };
    }
    return undefined;
  }

  lowerBehavior(
    comp: CompBuilder, id: string, name: string, phase: IR.Behavior['phase'], fn: ts.FunctionLikeDeclaration, retType: IR.ValueType,
    opts: { ctxSym?: ts.Symbol; bound?: Map<ts.Symbol, HandleValue>; hookOrigin?: string; argTypes?: IR.ValueType[] } = {},
  ): IR.Behavior {
    const deps = new Set<string>(), params: IR.Binding[] = [];
    const locals = new Map<ts.Symbol, { id: string; type: IR.ValueType; discAlias?: { srcId: string; srcType: IR.ValueType; disc: string } }>();
    const ctxSyms = new Set<ts.Symbol>(opts.ctxSym ? [opts.ctxSym] : []), bound = new Map<ts.Symbol, HandleValue>(opts.bound);

    for (const param of fn.parameters) {
      if (!ts.isIdentifier(param.name)) fail('producer/param', param, 'Destructured parameter unsupported.');
      const sym = this.symOf(param.name);
      if (!sym) continue;
      const pt = this.typeOf(param);
      if (opts.ctxSym === sym || isContextParam(pt)) { ctxSyms.add(sym); continue; }
      if (bound.has(sym)) continue;
      const vt = opts.argTypes?.[params.length] ?? this.lowerType(pt, param);
      const binding: IR.Binding = { id: `p_${params.length}_${param.name.text}`, name: param.name.text, type: vt, source: this.spanOf(param) };
      params.push(binding); locals.set(sym, { id: binding.id, type: vt });
    }

    const lowerExpr = (raw: ts.Expression, expected?: IR.ValueType): { expr: IR.Expr; type: IR.ValueType } => {
      const expr = unwrap(raw);
      if (expr.kind === SK.TrueKeyword || expr.kind === SK.FalseKeyword) return { expr: { kind: 'lit', value: { kind: 'bool', value: expr.kind === SK.TrueKeyword } }, type: 'bool' };
      if (ts.isNumericLiteral(expr)) return { expr: { kind: 'lit', value: { kind: 'number', bits: numberBits(Number(expr.text)) } }, type: 'number' };
      if (ts.isStringLiteralLike(expr)) return { expr: { kind: 'lit', value: { kind: 'text', value: expr.text } }, type: expected && lookupDataType(this.types, expected)?.kind === 'text-literal' ? expected : 'text' };
      if (ts.isPrefixUnaryExpression(expr)) {
        if (expr.operator === SK.ExclamationToken) return { expr: { kind: 'unary', op: 'not', value: lowerExpr(expr.operand, 'bool').expr }, type: 'bool' };
        if (expr.operator === SK.MinusToken) { const num = readNumber(expr); return { expr: num !== undefined ? { kind: 'lit', value: { kind: 'number', bits: numberBits(num) } } : { kind: 'unary', op: 'neg', value: lowerExpr(expr.operand, 'number').expr }, type: 'number' }; }
        if (expr.operator === SK.PlusToken) return lowerExpr(expr.operand, 'number');
      }
      if (ts.isIdentifier(expr)) {
        const sym = this.symOf(expr);
        if (sym) {
          const local = locals.get(sym); if (local) return { expr: { kind: 'ref', id: local.id }, type: local.type };
          const handle = bound.get(sym) ?? comp.env.get(sym);
          if (handle?.kind === 'capture') { deps.add(handle.id); return { expr: { kind: 'capture', id: handle.id }, type: handle.type }; }
          if (handle?.kind === 'const') return lowerExpr(handle.node, expected ?? handle.type);
          const sv = this.staticEnv.get(sym);
          if (sv?.kind === 'expr') {
            const savedEnv = this.staticEnv;
            if (sv.env) this.staticEnv = sv.env;
            try { return lowerExpr(sv.node, expected); } finally { this.staticEnv = savedEnv; }
          }
          const decl = sym.valueDeclaration;
          if (decl && ts.isVariableDeclaration(decl) && decl.initializer && ts.isVariableDeclarationList(decl.parent) && (decl.parent.flags & ts.NodeFlags.Const)) return lowerExpr(decl.initializer, expected);
        }
        if (expr.text === 'NaN' || expr.text === 'Infinity') return { expr: { kind: 'lit', value: { kind: 'number', bits: numberBits(expr.text === 'NaN' ? NaN : Infinity) } }, type: 'number' };
        fail('producer/identifier', expr, `Unresolved ${expr.text}.`);
      }
      if (ts.isBinaryExpression(expr)) {
        const op = BIN_OPS[expr.operatorToken.kind] ?? fail('producer/expr', expr, 'Unsupported binary operator.');
        const left = lowerExpr(expr.left), right = lowerExpr(expr.right);
        const fop: IR.BinOp = op === 'add' && (left.type === 'text' || right.type === 'text') ? 'concat' : op;
        return { expr: { kind: 'bin', op: fop, left: left.expr, right: right.expr, ...(op === 'eq' || op === 'neq' ? { operandType: left.type } : {}) }, type: /^(eq|neq|lt|lte|gt|gte|and|or)$/.test(fop) ? 'bool' : fop === 'concat' ? 'text' : 'number' };
      }
      if (ts.isConditionalExpression(expr)) {
        const test = lowerExpr(expr.condition, 'bool'), tVal = lowerExpr(expr.whenTrue, expected), fVal = lowerExpr(expr.whenFalse, expected ?? tVal.type);
        return { expr: { kind: 'cond', test: test.expr, then: tVal.expr, else: fVal.expr }, type: expected ?? tVal.type };
      }
      if (ts.isElementAccessExpression(expr)) {
        const stv = this.evalStatic(expr, this.staticEnv);
        if (stv?.kind === 'expr' && stv.node !== expr) {
          const savedEnv = this.staticEnv;
          if (stv.env) this.staticEnv = stv.env;
          try { return lowerExpr(stv.node, expected); } finally { this.staticEnv = savedEnv; }
        }
        fail('producer/element-access', expr, 'Only statically indexed arrays are supported.');
      }
      if (ts.isPropertyAccessExpression(expr)) {
        const stv = this.evalStatic(expr, this.staticEnv);
        if (stv?.kind === 'expr' && stv.node !== expr) {
          const savedEnv = this.staticEnv;
          if (stv.env) this.staticEnv = stv.env;
          try { return lowerExpr(stv.node, expected); } finally { this.staticEnv = savedEnv; }
        }
        const base = lowerExpr(expr.expression), dt = lookupDataType(this.types, base.type);
        if (dt?.kind === 'parts' && expr.name.text === 'length') return { expr: { kind: 'capOp', cap: 'anatomy', op: 'length', args: [base.expr], source: this.spanOf(expr) }, type: 'number' };
        if ((dt?.kind === 'tagged' && dt.discriminant === expr.name.text) || (dt?.kind === 'presence' && expr.name.text === 'kind')) return { expr: { kind: 'tag', value: base.expr, discriminant: expr.name.text }, type: 'text' };
        return { expr: { kind: 'field', value: base.expr, field: expr.name.text }, type: (dt?.kind === 'record' ? dt.fields.find((f) => f.name === expr.name.text)?.type : undefined) ?? this.exprType(expr, expected) };
      }
      if (ts.isObjectLiteralExpression(expr)) {
        const vt = expected ?? this.lowerType(this.typeOf(expr), expr), dt = lookupDataType(this.types, vt), lit = expr;
        // The last entry with the key wins; an entry the compiler cannot read could set any key.
        const field = (name: string) => lit.properties.reduce<ts.Expression | undefined>((v, p) => {
          const k = ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) ? this.keyOf(p.name) : undefined;
          if (k === undefined) fail('producer/object', p, 'The compiler cannot read this entry of a data literal.');
          return k !== name ? v : ts.isPropertyAssignment(p) ? p.initializer : (p as ts.ShorthandPropertyAssignment).name;
        }, undefined) ?? fail('producer/object', lit, `The data literal has no ${name}.`);
        if (dt?.kind === 'presence') return this.staticString(field('kind')) === 'omitted' ? { expr: { kind: 'tagged', type: vt as IR.DataRef, tag: 'omitted', payload: { kind: 'lit', value: { kind: 'bool', value: false } } }, type: vt } : { expr: { kind: 'tagged', type: vt as IR.DataRef, tag: 'present', payload: lowerExpr(field('value'), dt.value).expr }, type: vt };
        if (dt?.kind === 'tagged') {
          const tag = this.staticString(field(dt.discriminant)) ?? fail('producer/object', expr, 'The data literal tag is not known at compile time.'), arm = dt.cases.find((c) => c.tag === tag)!, rec = lookupDataType(this.types, arm.payload) as Extract<IR.DataType, { kind: 'record' }>;
          return { expr: { kind: 'tagged', type: vt as IR.DataRef, tag, payload: { kind: 'record', type: arm.payload, fields: rec.fields.map((f) => ({ name: f.name, value: lowerExpr(field(f.name), f.type).expr })) } }, type: vt };
        }
        if (dt?.kind === 'record') return { expr: { kind: 'record', type: vt as IR.DataRef, fields: dt.fields.map((f) => ({ name: f.name, value: lowerExpr(field(f.name), f.type).expr })) }, type: vt };
        fail('producer/object', expr, 'Unsupported object literal.');
      }
      if (ts.isArrayLiteralExpression(expr)) return { expr: { kind: 'list', items: expr.elements.map((x) => lowerExpr(x as ts.Expression, 'text').expr), type: 'text' }, type: this.internTextList(this.spanOf(expr)) };
      if (ts.isCallExpression(expr)) {
        const builtIn = this.authName(expr.expression);
        if (builtIn === 'tw') { const rawTxt = (this.staticString(expr.arguments[0]) ?? fail('producer/static', expr, 'Style tokens are not known at compile time.')).trim(); return { expr: { kind: 'lit', value: { kind: 'tokens', values: rawTxt ? rawTxt.split(/\s+/) : [] } }, type: 'tokens' }; }
        if (builtIn === 'equals') { const left = lowerExpr(expr.arguments[0]!), right = lowerExpr(expr.arguments[1]!, left.type); return { expr: { kind: 'bin', op: 'eq', left: left.expr, right: right.expr, operandType: left.type }, type: 'bool' }; }
        if (ts.isPropertyAccessExpression(expr.expression)) {
          const recv = unwrap(expr.expression.expression), method = expr.expression.name.text;
          if (this.authName(recv) === 'text' && (method === 'fold' || method === 'contains')) return { expr: { kind: 'capOp', cap: 'text', op: method, args: expr.arguments.map((a) => lowerExpr(a, 'text').expr), source: this.spanOf(expr) }, type: method === 'contains' ? 'bool' : 'text' };
          const anat = ts.isPropertyAccessExpression(recv) && recv.name.text === 'order' ? unwrap(recv.expression) : undefined;
          const anatRoot = anat && ts.isPropertyAccessExpression(anat) && anat.name.text === 'anatomy' ? unwrap(anat.expression) : undefined;
          if (anatRoot && ts.isIdentifier(anatRoot) && ctxSyms.has(this.symOf(anatRoot)!)) {
            const fam = this.resolveAnatomyFamily(expr.arguments[0]!);
            if (!comp.capabilities.some((c) => c.kind === 'anatomy' && c.meta?.family === fam.id && typeof c.meta?.role === 'string')) {
              rejectSource('PUI_ANATOMY_SCOPE', 'anatomy', expr, `Component must claim ${fam.debugName} before accessing anatomy order.`);
            }
            if (method === 'partsOf') {
              const role = this.staticString(expr.arguments[1]) ?? '';
              return { expr: { kind: 'capOp', cap: 'anatomy', op: 'partsOf', args: [{ kind: 'lit', value: { kind: 'text', value: fam.id } }, { kind: 'lit', value: { kind: 'text', value: role } }], source: this.spanOf(expr) }, type: this.internType(`parts:${fam.id}:${role}`, () => ({ kind: 'parts', family: fam.id, role, source: this.spanOf(expr) })) };
            }
            if (method === 'indexOfSelf') {
              return { expr: { kind: 'capOp', cap: 'anatomy', op: 'indexOfSelf', args: [{ kind: 'lit', value: { kind: 'text', value: fam.id } }], source: this.spanOf(expr) }, type: 'number' };
            }
          }
          if (ts.isIdentifier(recv) && ctxSyms.has(this.symOf(recv)!)) {
            if (method === 'get') {
              const handle = this.lookupHandle(comp, expr.arguments[0]!, bound);
              if (handle) {
                if (handle.kind === 'prop' || handle.kind === 'state' || handle.kind === 'capture' || handle.kind === 'context' || handle.kind === 'derived') { deps.add(handle.id); return { expr: { kind: handle.kind, id: handle.id }, type: handle.type }; }
                if (handle.kind === 'pref') { const f = handle.key.startsWith('focus.'); return { expr: { kind: 'capOp', cap: f ? 'focus' : 'preferences', op: f ? handle.key.slice(6) : handle.key, args: [], source: this.spanOf(expr) }, type: f ? 'bool' : 'text' }; }
                if (handle.kind === 'const') return lowerExpr(handle.node, handle.type);
              }
            }
            if (method === 'now') {
              if (phase === 'pure' || phase === 'init') fail('producer/effectful-result', expr, 'Effectful helper cannot return a value.');
              return { expr: { kind: 'capOp', cap: 'clock', op: 'now', args: [], source: this.spanOf(expr) }, type: 'number' };
            }
          }
          if (!ts.isIdentifier(recv) || !ctxSyms.has(this.symOf(recv)!)) {
            const base = lowerExpr(recv), dt = lookupDataType(this.types, base.type);
            if (dt?.kind === 'parts') {
              const fam = this.families.find((f) => f.id === dt.family);
              const rSpec = fam?.roles.find((r) => r.name === dt.role);
              if (method === 'where' || method === 'indexOfState') {
                const stName = this.staticString(expr.arguments[0]) ?? '';
                const stType = rSpec?.states.find((s) => s.name === stName)?.type;
                const val = lowerExpr(expr.arguments[1]!, stType);
                return { expr: { kind: 'capOp', cap: 'anatomy', op: method, args: [base.expr, { kind: 'lit', value: { kind: 'text', value: stName } }, val.expr], source: this.spanOf(expr) }, type: method === 'where' ? base.type : 'number' };
              }
              if (method === 'at') {
                const idx = lowerExpr(expr.arguments[0]!, 'number');
                return { expr: { kind: 'capOp', cap: 'anatomy', op: 'at', args: [base.expr, idx.expr], source: this.spanOf(expr) }, type: this.internType(`part:${dt.family}:${dt.role}`, () => ({ kind: 'part', family: dt.family, role: dt.role, source: this.spanOf(expr) })) };
              }
            }
            if (dt?.kind === 'part' && method === 'get') {
              const fam = this.families.find((f) => f.id === dt.family);
              const stName = this.staticString(expr.arguments[0]) ?? '';
              const stType = fam?.roles.find((r) => r.name === dt.role)?.states.find((s) => s.name === stName)?.type ?? 'text';
              return { expr: { kind: 'capOp', cap: 'anatomy', op: 'get', args: [base.expr, { kind: 'lit', value: { kind: 'text', value: stName } }], source: this.spanOf(expr) }, type: stType };
            }
          }
        }
        if (this.lookupHandle(comp, expr.expression, bound)?.kind === 'sub-cancel') {
          rejectSource('PUI_ANATOMY_CANCEL', 'anatomy', expr, 'Cannot cancel anatomy subscription outside setup.');
        }
        const sigDecl = this.checker.getResolvedSignature(expr)?.declaration;
        const rt = expected ?? this.lowerType(this.typeOf(expr), expr, true);
        const helper = sigDecl ? lowerHelperCall(expr, sigDecl, rt, 'pure') : undefined;
        if (helper) return { expr: { kind: 'call', fn: helper.fn, args: helper.args }, type: rt };
        fail('producer/call', expr, `Unsupported call ${expr.getText()}.`);
      }
      fail('producer/expr', expr, `Unsupported expression ${SK[expr.kind]}.`);
    };

    const lowerHelperCall = (callExpr: ts.CallExpression, sigDecl: ts.SignatureDeclaration | ts.JSDocSignature, rt: IR.ValueType, helperPhase: IR.Behavior['phase']): { fn: string; args: IR.Expr[] } | undefined => {
      if (!ts.isFunctionLike(sigDecl) || !('body' in sigDecl) || !sigDecl.body || sigDecl.getSourceFile().isDeclarationFile) return undefined;
      if (sigDecl.modifiers?.some((m) => m.kind === SK.AsyncKeyword)) return undefined;
      const fnLabel = sigDecl.name?.getText() ?? (ts.isVariableDeclaration(sigDecl.parent) && ts.isIdentifier(sigDecl.parent.name) ? sigDecl.parent.name.text : 'helper');
      const needsSpec = sigDecl.parameters.some((p, i) => isContextParam(this.typeOf(p)) || isAuthHandle(this.typeOf(p), this.checker) || (callExpr.arguments[i] && this.lookupHandle(comp, callExpr.arguments[i]!, bound) !== undefined));
      if (needsSpec) {
        const subBound = new Map(bound), valArgs: IR.Expr[] = [], valTypes: IR.ValueType[] = [];
        let subCtx: ts.Symbol | undefined;
        sigDecl.parameters.forEach((p, i) => {
          if (!ts.isIdentifier(p.name) || i >= callExpr.arguments.length) return;
          const ps = this.symOf(p.name)!, arg = callExpr.arguments[i]!;
          if (isContextParam(this.typeOf(p))) { subCtx = ps; return; }
          const h = this.lookupHandle(comp, arg, bound);
          if (h && isAuthHandle(this.typeOf(p), this.checker)) { subBound.set(ps, h); return; }
          const la = lowerExpr(arg); valArgs.push(la.expr); valTypes.push(la.type);
        });
        const specId = comp.nextId(`hlp_${fnLabel}`);
        const helper = this.lowerBehavior(comp, specId, fnLabel, helperPhase, sigDecl, rt, { ctxSym: subCtx, bound: subBound, argTypes: valTypes });
        comp.behaviors.push(helper); helper.dependencies.forEach((d) => deps.add(d));
        return { fn: specId, args: valArgs };
      }
      let helperId = helperPhase === 'pure' ? comp.helperCache.get(sigDecl) : undefined;
      if (!helperId) {
        helperId = comp.nextId(`fn_${fnLabel}`);
        if (helperPhase === 'pure') comp.helperCache.set(sigDecl, helperId);
        const helper = this.lowerBehavior(comp, helperId, fnLabel, helperPhase, sigDecl, rt);
        comp.behaviors.push(helper); helper.dependencies.forEach((d) => deps.add(d));
      }
      return { fn: helperId, args: callExpr.arguments.map((a) => lowerExpr(a).expr) };
    };

    const lowerAwait = (aw: ts.AwaitExpression, target?: ts.Identifier) => {
      const inner = unwrap(aw.expression);
      if (!ts.isCallExpression(inner) || !ts.isPropertyAccessExpression(inner.expression) || inner.expression.name.text !== 'await') fail('producer/await', aw, 'Expected task.await.');
      const ext = this.resolveExtern(inner.arguments[0]!), args = inner.arguments.slice(1).map((a, i) => lowerExpr(a, ext.params[i]?.type).expr);
      const bid = target ? comp.nextId(`aw_${target.text}`) : '', binding = target ? { id: bid, name: target.text, type: ext.binding.type, source: this.spanOf(target) } : undefined;
      return { stmt: { kind: 'await', ...(binding ? { binding } : {}), extern: ext.binding.id, args, source: this.spanOf(aw) } as IR.Stmt, id: bid, type: ext.binding.type };
    };
    const lowerCallStmt = (callExpr: ts.CallExpression, stmtNode: ts.Node): IR.Stmt | undefined => {
      if (ts.isPropertyAccessExpression(callExpr.expression)) {
        const recv = unwrap(callExpr.expression.expression), m = callExpr.expression.name.text;
        if (ts.isIdentifier(recv) && ctxSyms.has(this.symOf(recv)!)) {
          const h = callExpr.arguments[0] && this.lookupHandle(comp, callExpr.arguments[0], bound);
          if (m === 'set' && h?.kind === 'state') return { kind: 'set', target: h.id, value: lowerExpr(callExpr.arguments[1]!, h.type).expr, source: this.spanOf(stmtNode) };
          if (m === 'emit' && h?.kind === 'event') return { kind: 'emit', target: h.id, value: lowerExpr(callExpr.arguments[1]!, h.type).expr, source: this.spanOf(stmtNode) };
          if (m === 'start' && h?.kind === 'task') return { kind: 'call', fn: h.id, effect: 'start', args: callExpr.arguments.slice(1).map((a) => lowerExpr(a).expr), source: this.spanOf(stmtNode) };
          if (m === 'cancel' && h?.kind === 'task') return { kind: 'call', fn: h.id, effect: 'cancel', args: [], source: this.spanOf(stmtNode) };
        } else if (m === 'call' || m === 'focusSelf') {
          const base = lowerExpr(recv), dt = lookupDataType(this.types, base.type);
          if (dt?.kind === 'part') {
            if (m === 'focusSelf') {
              const o = callExpr.arguments[0] && (this.known(callExpr.arguments[0], 'The focus request') as { reason?: string; preventScroll?: boolean }), cfg = o ? JSON.stringify({ reason: o.reason, preventScroll: o.preventScroll }) : '';
              return { kind: 'call', fn: 'anatomy.focusSelf', effect: 'cap', cap: 'anatomy', op: 'focusSelf', args: [base.expr, ...(cfg ? [{ kind: 'lit', value: { kind: 'text', value: cfg } } as const] : [])], source: this.spanOf(stmtNode) };
            }
            const fam = this.families.find((f) => f.id === dt.family);
            const actName = this.staticString(callExpr.arguments[0]) ?? '';
            const aSpec = fam?.roles.find((r) => r.name === dt.role)?.actions.find((a) => a.name === actName);
            if (!aSpec) rejectSource('PUI_ANATOMY_CALL', 'anatomy', stmtNode, `Unknown action ${actName} on role ${dt.role}.`);
            if (callExpr.arguments.length - 1 !== aSpec.params.length) {
              rejectSource('PUI_ANATOMY_CALL', 'anatomy', stmtNode, `Action ${actName} expects ${aSpec.params.length} args.`);
            }
            const args = callExpr.arguments.slice(1).map((a, i) => lowerExpr(a, aSpec.params[i]).expr);
            return { kind: 'call', fn: 'anatomy.call', effect: 'cap', cap: 'anatomy', op: 'call', args: [base.expr, { kind: 'lit', value: { kind: 'text', value: actName } }, ...args], source: this.spanOf(stmtNode) };
          }
        }
      }
      const act = this.lookupHandle(comp, callExpr.expression, bound);
      if (act?.kind === 'sub-cancel') rejectSource('PUI_ANATOMY_CANCEL', 'anatomy', stmtNode, 'Cannot cancel anatomy subscription outside setup.');
      if (act?.kind === 'action') return { kind: 'call', fn: act.id, effect: 'invoke', args: callExpr.arguments.map((a) => lowerExpr(a).expr), source: this.spanOf(stmtNode) };
      if (phase === 'action' || phase === 'task') {
        const sigDecl = this.checker.getResolvedSignature(callExpr)?.declaration;
        const helper = sigDecl ? lowerHelperCall(callExpr, sigDecl, 'unit', 'action') : undefined;
        if (helper) return { kind: 'call', fn: helper.fn, effect: 'invoke', args: helper.args, source: this.spanOf(stmtNode) };
      }
      return undefined;
    };
    const discOf = (expr: ts.Expression) => {
      const inner = unwrap(expr);
      if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(unwrap(inner.expression))) {
        const local = locals.get(this.symOf(unwrap(inner.expression))!), dt = local && lookupDataType(this.types, local.type);
        if (local && ((dt?.kind === 'tagged' && dt.discriminant === inner.name.text) || (dt?.kind === 'presence' && inner.name.text === 'kind'))) return { srcId: local.id, srcType: local.type, disc: inner.name.text };
      }
      return ts.isIdentifier(inner) ? locals.get(this.symOf(inner)!)?.discAlias : undefined;
    };
    const lowerStmts = (stmts: readonly ts.Statement[]): IR.Stmt[] => {
      const out: IR.Stmt[] = [];
      for (const stmt of stmts) {
        if (ts.isVariableStatement(stmt)) {
          if (!(stmt.declarationList.flags & ts.NodeFlags.Const)) fail('producer/mutable-local', stmt, 'Mutable local unsupported.');
          for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer) fail('producer/decl', decl, 'Expected const initializer.');
            const init = unwrap(decl.initializer);
            if (ts.isAwaitExpression(init)) { const aw = lowerAwait(init, decl.name); out.push(aw.stmt); locals.set(this.symOf(decl.name)!, { id: aw.id, type: aw.type }); continue; }
            const dt = decl.type ? this.lowerType(this.checker.getTypeFromTypeNode(decl.type), decl) : undefined, val = lowerExpr(init, dt), bid = comp.nextId(`v_${decl.name.text}`);
            locals.set(this.symOf(decl.name)!, { id: bid, type: dt ?? val.type, discAlias: discOf(init) });
            out.push({ kind: 'let', binding: { id: bid, name: decl.name.text, type: dt ?? val.type, source: this.spanOf(decl) }, value: val.expr, source: this.spanOf(stmt) });
          }
        } else if (ts.isReturnStatement(stmt)) out.push({ kind: 'return', ...(stmt.expression ? { value: lowerExpr(stmt.expression, retType).expr } : {}), source: this.spanOf(stmt) });
        else if (ts.isIfStatement(stmt)) {
          const cond = unwrap(stmt.expression), thenS = ts.isBlock(stmt.thenStatement) ? [...stmt.thenStatement.statements] : [stmt.thenStatement], elseS = stmt.elseStatement ? (ts.isBlock(stmt.elseStatement) ? [...stmt.elseStatement.statements] : [stmt.elseStatement]) : [];
          let matchInfo: { srcId: string; srcType: IR.ValueType; disc: string; tag: string; neg: boolean } | undefined;
          if (ts.isBinaryExpression(cond) && [SK.EqualsEqualsEqualsToken, SK.EqualsEqualsToken, SK.ExclamationEqualsEqualsToken, SK.ExclamationEqualsToken].includes(cond.operatorToken.kind)) {
            const neg = cond.operatorToken.kind === SK.ExclamationEqualsEqualsToken || cond.operatorToken.kind === SK.ExclamationEqualsToken;
            const ld = discOf(cond.left), rd = discOf(cond.right);
            if (ld && readString(cond.right) !== undefined) matchInfo = { ...ld, tag: readString(cond.right)!, neg };
            else if (rd && readString(cond.left) !== undefined) matchInfo = { ...rd, tag: readString(cond.left)!, neg };
          }
          if (matchInfo) {
            const dt = lookupDataType(this.types, matchInfo.srcType)!, tags = dt.kind === 'presence' ? ['present', 'omitted'] : dt.kind === 'tagged' ? dt.cases.map((c) => c.tag) : [];
            out.push({ kind: 'match', mode: dt.kind === 'presence' ? 'presence' : 'tagged', discriminant: matchInfo.disc, value: { kind: 'ref', id: matchInfo.srcId }, cases: tags.map((tag) => ({ tag, body: lowerStmts((matchInfo!.neg ? tag !== matchInfo!.tag : tag === matchInfo!.tag) ? thenS : elseS) })), source: this.spanOf(stmt) });
          } else out.push({ kind: 'if', test: lowerExpr(stmt.expression, 'bool').expr, then: lowerStmts(thenS), else: lowerStmts(elseS), source: this.spanOf(stmt) });
        } else if (ts.isSwitchStatement(stmt)) {
          const disc = discOf(stmt.expression);
          if (disc) {
            out.push({ kind: 'match', mode: lookupDataType(this.types, disc.srcType)?.kind === 'presence' ? 'presence' : 'tagged', discriminant: disc.disc, value: { kind: 'ref', id: disc.srcId }, cases: stmt.caseBlock.clauses.filter(ts.isCaseClause).map((c) => ({ tag: readString(c.expression) ?? fail('producer/switch', c, 'Case needs string literal.'), body: lowerStmts(c.statements.filter((x) => !ts.isBreakStatement(x))) })), source: this.spanOf(stmt) });
          } else {
            const staticDisc = this.evalStatic(stmt.expression, this.staticEnv);
            const staticNode = staticDisc?.kind === 'expr' ? staticDisc.node : stmt.expression;
            if (readString(resolveConstExpr(this.checker, staticNode)) === undefined) fail('producer/switch', stmt, 'Switch requires tagged discriminant.');
            type StaticCase = { tag: string; statements: ts.Statement[] };
            const cases: StaticCase[] = [];
            let fallthrough: ts.Statement[] = [], defaultBody: ts.Statement[] | undefined;
            for (const clause of [...stmt.caseBlock.clauses].reverse()) {
              if (!ts.isCaseClause(clause) && !ts.isDefaultClause(clause)) fail('producer/switch', clause, 'Switch clauses must be cases or default.');
              const tag = ts.isCaseClause(clause) ? readString(resolveConstExpr(this.checker, clause.expression)) : undefined;
              if (ts.isCaseClause(clause) && tag === undefined) fail('producer/switch', clause, 'Static switch cases need string literals.');
              const statements = clause.statements.filter((x) => !ts.isBreakStatement(x));
              const body = [...statements, ...fallthrough];
              if (tag === undefined) defaultBody = body;
              else cases.unshift({ tag, statements: body });
              fallthrough = body;
            }
            let lowered: IR.Stmt[] = defaultBody ? lowerStmts(defaultBody) : [];
            for (const item of cases.reverse()) lowered = [{
              kind: 'if',
              test: { kind: 'bin', op: 'eq', operandType: 'text', left: lowerExpr(stmt.expression, 'text').expr, right: { kind: 'lit', value: { kind: 'text', value: item.tag } } },
              then: lowerStmts(item.statements), else: lowered, source: this.spanOf(stmt),
            }];
            out.push(...lowered);
          }
        } else if (ts.isBlock(stmt)) out.push(...lowerStmts(stmt.statements));
        else if (ts.isExpressionStatement(stmt)) {
          const inner = unwrap(stmt.expression);
          if (ts.isAwaitExpression(inner)) out.push(lowerAwait(inner).stmt);
          else {
            const cs = ts.isCallExpression(inner) ? lowerCallStmt(inner, stmt) : undefined;
            if (cs) {
              if (phase === 'pure' || phase === 'init') fail('producer/effectful-result', stmt, 'Effectful helper cannot return a value.');
              out.push(cs);
            }
            else {
              if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression)) lowerExpr(inner);
              fail('producer/stmt', stmt, `Unsupported statement ${stmt.getText()}.`);
            }
          }
        } else if (!ts.isEmptyStatement(stmt)) fail('producer/stmt', stmt, `Unsupported statement ${SK[stmt.kind]}.`);
      }
      return out;
    };

    const body = ts.isBlock(fn.body!) ? lowerStmts(fn.body.statements)
      : (() => { const call = retType === 'unit' && ts.isCallExpression(unwrap(fn.body!)) ? lowerCallStmt(unwrap(fn.body!) as ts.CallExpression, fn.body!) : undefined; return call ? [call] : [{ kind: 'return' as const, value: lowerExpr(fn.body!, retType).expr, source: this.spanOf(fn.body!) }]; })();
    return { binding: { id, name, type: retType, source: this.spanOf(fn) }, phase, params, body, dependencies: [...deps], ...(opts.hookOrigin ? { hookOrigin: opts.hookOrigin } : {}) };
  }

  makeRead(comp: CompBuilder, name: string, expr: ts.Expression, expected: IR.ValueType, ctxSym?: ts.Symbol): string {
    const id = comp.nextId(name), h = !ctxSym ? this.lookupHandle(comp, expr) : undefined;
    if (h && (h.kind === 'prop' || h.kind === 'state' || h.kind === 'capture' || h.kind === 'context' || h.kind === 'derived')) {
      comp.behaviors.push({ binding: { id, name, type: h.type, source: this.spanOf(expr) }, phase: 'pure', params: [], dependencies: [h.id], body: [{ kind: 'return', value: { kind: h.kind, id: h.id }, source: this.spanOf(expr) }] });
      return id;
    }
    if (h?.kind === 'pref') {
      const f = h.key.startsWith('focus.');
      comp.behaviors.push({ binding: { id, name, type: f ? 'bool' : 'text', source: this.spanOf(expr) }, phase: 'pure', params: [], dependencies: [], body: [{ kind: 'return', value: { kind: 'capOp', cap: f ? 'focus' : 'preferences', op: f ? h.key.slice(6) : h.key, args: [], source: this.spanOf(expr) }, source: this.spanOf(expr) }] });
      return id;
    }
    const fakeFn = { kind: SK.ArrowFunction, body: expr, parameters: ctxSym ? comp.renderFn!.parameters : [], getSourceFile: () => expr.getSourceFile(), getStart: () => expr.getStart(), getEnd: () => expr.getEnd() } as unknown as ts.FunctionLikeDeclaration;
    comp.behaviors.push(this.lowerBehavior(comp, id, name, 'pure', fakeFn, expected, { ctxSym }));
    return id;
  }

  capInputType(kind: CapabilityInputKind, at: ts.Node): IR.ValueType {
    return kind === 'bool' ? 'bool' : kind === 'number' ? 'number' : kind === 'tokens' ? 'tokens' : kind === 'text-list' ? this.internTextList(this.spanOf(at)) : 'text';
  }

  lowerCap<K extends IR.CapabilityKind>(comp: CompBuilder, kind: K, callNode: ts.CallExpression, o?: StaticObj, meta?: IR.CapabilityUse<K>['meta']): IR.CapabilityUse<K> {
    const spec = CAPABILITY_REGISTRY[kind], inputs: IR.CapabilityProp[] = [], policies: Record<string, string> = {};
    let callback: string | undefined, mode: string | undefined;
    for (const [name, v] of this.entries(o)) {
      if (spec.modes && name === (kind === 'text-control' ? 'lineMode' : 'mode')) mode = this.data(v, `The ${name}`) as string;
      else if (spec.policies && Object.hasOwn(spec.policies, name)) { const p = this.data(v, `Policy ${name}`) as string; if (p) policies[name] = p; }
      else if (name === spec.callbackKey) { const e = this.written(v), h = this.lookupHandle(comp, e) ?? this.resolveHandle(comp, e); if (h?.kind === 'action') callback = h.id; }
      else if (Object.hasOwn(spec.inputs, name)) inputs.push({ name, fn: this.makeRead(comp, `${kind}_${name}`, this.written(v), this.capInputType(spec.inputs[name]!, callNode)), source: this.spanOf(v.at!) });
    }
    // The casts only restate `kind`: TypeScript cannot relate the per-kind union to a generic key.
    const use = { kind, source: this.spanOf(callNode), inputs, ...(callback ? { callback } : {}), ...(mode ? { mode } : {}), ...(Object.keys(policies).length ? { policies } : {}), ...(meta ? { meta } : {}) } as IR.CapabilityUse;
    comp.capabilities.push(use);
    return use as IR.CapabilityUse<K>;
  }

  resolveHandle(comp: CompBuilder, expr: ts.Expression): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isCallExpression(inner)) return this.evalSetupCall(comp, inner);
    // A bag of handles: later entries win, a spread merges a bag, a method holds none and any other entry hides those before it.
    if (ts.isObjectLiteralExpression(inner)) {
      const map = new Map<string, HandleValue>();
      let partial: ts.Node | undefined;
      for (const p of inner.properties) {
        const k = p.name && this.keyOf(p.name), e = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) && p.name, s = ts.isSpreadAssignment(p) && this.resolveHandle(comp, p.expression);
        if (e && k !== undefined) {
          const h = this.resolveHandle(comp, e);
          if (h && ts.isCallExpression(unwrap(e))) (comp.boundCalls ??= new Map()).set(unwrap(e), h);
          map.set(k, h ?? { kind: 'const', node: e, type: this.exprType(e) });
        } else if (ts.isMethodDeclaration(p) && k !== undefined) map.delete(k);
        else {
          const bag = s && s.kind === 'bag' ? s : undefined;
          if (!bag || bag.partial) { map.clear(); partial = bag?.partial ?? p; }
          bag?.map.forEach((h, key) => map.set(key, h));
        }
      }
      return { kind: 'bag', map, partial };
    }
    return this.lookupHandle(comp, inner);
  }

  evalSetupCall(comp: CompBuilder, callExpr: ts.CallExpression): HandleValue | undefined {
    const renders = comp.rendersNext ?? false;
    comp.rendersNext = false;
    const builtIn = this.authName(callExpr.expression);
    if (builtIn && Object.hasOwn(TRAIT_CAPS, builtIn)) {
      const trait = TRAIT_CAPS[builtIn]!;
      const existing = trait.kind !== 'focusScope' ? comp.capabilities.find((c) => c.kind === trait.kind) : undefined;
      const cap = existing ?? this.lowerCap(comp, trait.kind, callExpr, trait.takesConfig ? this.opts(callExpr.arguments[0]) : undefined);
      switch (cap.kind) {
        case 'focus': this.ensureFocusFields(comp, callExpr, cap); return { kind: 'focus', cap };
        case 'accessible': return { kind: 'accessible', cap };
        case 'control-label': return { kind: 'control-label', cap };
        default: return undefined;
      }
    }
    const calleeVal = this.evalStatic(callExpr.expression, this.staticEnv);
    const callee = calleeVal?.kind === 'hook' ? calleeVal.call : this.resolveExpr(callExpr.expression);
    if (ts.isCallExpression(callee) && this.authName(callee.expression) === 'defineAsHook') {
      const hEnv = calleeVal?.kind === 'hook' ? calleeVal.env : this.staticEnv;
      const savedEnv = this.staticEnv;
      this.staticEnv = mergeStaticEnv(savedEnv, hEnv);
      try {
        const hc = this.opts(callee.arguments[0]), hName = this.declName(this.opt(hc, 'name'), callee, 'Hook');
        // As at runtime, a named hook installs once: every later call of that name gets the first install's result.
        const results = (comp.hookResults ??= new Map()), installing = (comp.hooksInstalling ??= new Set());
        if (results.has(hName)) return results.get(hName);
        if (installing.has(hName)) fail('producer/hook', callExpr, `Hook ${hName} is called again before its first install completes.`);
        const hfn = this.setupOf(hc, callee);
        installing.add(hName);
        let res: HandleValue | undefined;
        try { res = this.evalSetupBody(comp, hfn, hfn.parameters[0] && ts.isIdentifier(hfn.parameters[0].name) ? this.symOf(hfn.parameters[0].name) : undefined, hName); } finally { installing.delete(hName); }
        results.set(hName, res);
        return res;
      } finally { this.staticEnv = savedEnv; }
    }
    if (unionOf(this.typeOf(callExpr.expression)).some((t) => this.handleKindOf(t) === 'as-hook')) fail('producer/hook', callExpr, 'The compiler cannot tell which hook this call installs.');
    const callH = this.lookupHandle(comp, callExpr.expression);
    if (callH?.kind === 'sub-cancel') {
      const idx = callH.subs.indexOf(callH.entry);
      if (idx >= 0) callH.subs.splice(idx, 1);
      return undefined;
    }
    // Run the body the callee holds, not the checker's type-picked signature, if it closes over no binding this setup lacks,
    // such as a factory's arguments.
    const local = (d?: ts.Node): d is ts.FunctionLikeDeclaration => !!d && ts.isFunctionLike(d) && 'body' in d && !!d.body && !d.getSourceFile().isDeclarationFile;
    const fn = this.ownFn(this.evalStatic(callExpr.expression, this.staticEnv));
    if (local(fn) || local(this.checker.getResolvedSignature(callExpr)?.declaration) || callExpr.arguments.some((a) => this.lookupHandle(comp, a)?.kind === 'def')) {
      if (!local(fn)) fail('producer/helper', callExpr, 'The compiler cannot tell which setup helper this call runs.');
      const active = (comp.helpersActive ??= new Set());
      if (active.has(fn)) {
        // A recursive call computes a value unless it reaches setup through a handle passed in, closed over or read through a call.
        const live = (h?: HandleValue): boolean => !!h && h.kind !== 'const' && (h.kind !== 'bag' || [...h.map.values()].some(live)), seen = new Set<ts.Node>();
        // Parameters and locals bind afresh per call, so their earlier bindings are not reached.
        const reaches = (n: ts.Node, scopes: readonly ts.Node[]): boolean => {
          const sym = ts.isIdentifier(n) ? this.symOf(n) : undefined, d = sym?.valueDeclaration, within = (s: ts.Node) => !!d && !!ts.findAncestor(d, (x) => x === s);
          if (local(d) && !within(fn) && !seen.has(d) && seen.add(d) && reaches(d.body!, [...scopes, d])) return true;
          return (live(sym && comp.env.get(sym)) && !scopes.some(within)) || !!ts.forEachChild(n, (c) => reaches(c, scopes));
        };
        if (callExpr.arguments.some((a) => reaches(a, [])) || reaches(fn.body!, [fn])) fail('producer/helper', callExpr, 'Recursive setup helpers are not supported.');
        return undefined;
      }
      let helperDef: ts.Symbol | undefined;
      fn.parameters.forEach((p, i) => {
        if (!ts.isIdentifier(p.name)) return;
        const ps = this.symOf(p.name)!, arg = callExpr.arguments[i], h = arg && this.lookupHandle(comp, arg);
        // A parameter holds only what this call passes; a binding left by an earlier call would read the wrong handle.
        if (h?.kind === 'def') helperDef = ps; else if (h) comp.env.set(ps, h); else comp.env.delete(ps);
      });
      active.add(fn);
      try { return this.evalSetupBody(comp, fn, helperDef, comp.currentHook, renders); } finally { active.delete(fn); }
    }
    if (!ts.isPropertyAccessExpression(callExpr.expression)) return this.passOver(comp, callExpr);
    const method = callExpr.expression.name.text, recv = unwrap(callExpr.expression.expression), recvH = this.resolveHandle(comp, recv);
    if (recvH?.kind === 'focus' && method === 'configure') {
      const dv = this.opt(this.opts(callExpr.arguments[0]), 'disabled'), dis = dv && this.written(dv);
      if (dis) (recvH.cap.inputs as IR.CapabilityProp[]).push({ name: 'disabled', fn: this.makeRead(comp, 'focus_disabled', dis, 'bool'), source: this.spanOf(dis) });
      return undefined;
    }
    if (recvH?.kind === 'accessible') {
      const cap = recvH.cap;
      const capInputs = cap.inputs as IR.CapabilityProp[];
      if (method === 'role' && callExpr.arguments[0]) (cap.meta ??= {}).role = readString(callExpr.arguments[0]);
      else if (method === 'nameFromContent') (cap.meta ??= {}).nameFromContent = true;
      else if (method === 'name' && callExpr.arguments[0]) capInputs.push({ name: 'name', fn: this.makeRead(comp, 'acc_name', callExpr.arguments[0], 'text'), source: this.spanOf(callExpr) });
      else if (method === 'state' && callExpr.arguments[1]) { const k = readString(callExpr.arguments[0]); if (k) capInputs.push({ name: k, fn: this.makeRead(comp, `acc_${k}`, callExpr.arguments[1], 'bool'), source: this.spanOf(callExpr) }); }
      else if (method === 'action' && callExpr.arguments[1]) { const a = this.resolveHandle(comp, callExpr.arguments[1]); if (a?.kind === 'action') cap.callback = a.id; }
      return undefined;
    }
    if (recvH?.kind === 'control-label') {
      const meta = recvH.cap.meta ??= {};
      if (method === 'target' && callExpr.arguments[0]) { const a = this.resolveHandle(comp, callExpr.arguments[0]); if (a?.kind === 'action') recvH.cap.callback = a.id; }
      else if (method === 'label') {
        const cfg = callExpr.arguments[0] && (this.known(callExpr.arguments[0], 'The label options') as { naming?: boolean; activation?: boolean });
        meta.kind = 'label';
        meta.naming = !!cfg?.naming;
        meta.activation = !!cfg?.activation;
      }
      return undefined;
    }

    const isDef = (e: ts.Expression) => this.lookupHandle(comp, e)?.kind === 'def';
    const ns = ts.isPropertyAccessExpression(recv) && isDef(recv.expression) ? recv.name.text : undefined;
    if (isDef(recv)) return this.evalDefMethod(comp, method, callExpr);
    if (ns === 'props' && method === 'define') return this.lowerPropsDefine(comp, callExpr);
    if (ns === 'state' && method === 'define') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'state', initFn = this.fn(this.opt(this.opts(callExpr.arguments[1]), 'initialize'), 'initialize') ?? fail('producer/state', callExpr, 'Missing initialize.');
      const vt = this.lowerTypeArg(callExpr, 0, () => this.lowerType(this.typeOf(initFn).getCallSignatures()[0]!.getReturnType(), initFn, true));
      const id = comp.nextId(`st_${name}`), initId = comp.nextId(`init_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, initId, `init_${name}`, 'init', initFn, vt, { hookOrigin: comp.currentHook }));
      comp.fields.push({ kind: 'state', binding: { id, name, type: vt, source: this.spanOf(callExpr) }, init: initId });
      comp.typesById.set(id, vt);
      return { kind: 'state', id, type: vt };
    }
    if (ns === 'expose') {
      if (method === 'controlled') {
        const pr = this.lookupHandle(comp, callExpr.arguments[0]!), sg = this.lookupHandle(comp, callExpr.arguments[1]!), lc = callExpr.arguments[2] ? this.lookupHandle(comp, callExpr.arguments[2]) : undefined;
        if (pr?.kind !== 'prop' || sg?.kind !== 'event' || (callExpr.arguments[2] && lc?.kind !== 'state')) fail('producer/controlled', callExpr, 'Invalid controlled binding.');
        const prop = comp.props.find((x) => x.id === pr.id), pt = lookupDataType(this.types, pr.type)?.kind === 'presence' ? (lookupDataType(this.types, pr.type) as Extract<IR.DataType, { kind: 'presence' }>).value : pr.type;
        if (lc?.kind === 'state' && comp.typesById.get(lc.id) !== pt) fail('producer/controlled', callExpr, 'Controlled local state type mismatch.');
        if (prop) {
          if (!prop.controlMode) prop.controlMode = lc ? 'dynamic' : 'fixed-instance';
          else if ((prop.controlMode === 'fixed-instance') !== !lc) fail('producer/controlled', callExpr, 'Controlled prop controlMode conflicts with local state.');
        }
        comp.controlled.push({ prop: pr.id, signal: sg.id, ...(lc?.kind === 'state' ? { local: lc.id } : {}), source: this.spanOf(callExpr) });
        return undefined;
      }
      const name = this.exposeKey(comp, callExpr);
      if (method === 'state') { const h = this.resolveHandle(comp, callExpr.arguments[1]!); if (h && ('id' in h || h.kind === 'pref')) comp.projections.push({ name, fn: h.kind === 'derived' ? h.id : this.makeRead(comp, `proj_${name}`, callExpr.arguments[1]!, (h.kind === 'pref' ? (h.key.startsWith('focus.') ? 'bool' : 'text') : comp.typesById.get(h.id)) ?? 'text') }); }
      else if (method === 'action') { const h = this.resolveHandle(comp, callExpr.arguments[1]!); if (h?.kind === 'action') comp.actions.push({ name, fn: h.id }); }
      else if (method === 'method') {
        const h = this.lookupHandle(comp, callExpr.arguments[1]!);
        const twice = () => fail('producer/expose', callExpr, 'One command exposed under two names.');
        if (h?.kind === 'focus-cmd') { const m = (h.cap.meta ??= {}); if (m.command !== undefined) twice(); m.command = name; }
        else if (h?.kind === 'picker-reset') { const m = (h.cap.meta ??= {}); if (m.reset !== undefined) twice(); m.reset = name; }
      }
      else if (method === 'event') { const vt = this.lowerTypeArg(callExpr, 0, () => 'unit'), id = comp.nextId(`ev_${name}`); comp.signals.push({ id, name, type: vt, source: this.spanOf(callExpr) }); return { kind: 'event', id, type: vt }; }
      return undefined;
    }
    if (ns === 'event' && (method === 'on' || method === 'onGlobal')) return this.lowerEventConnection(comp, method, callExpr);
    if (ns === 'lifecycle') { const a = this.resolveHandle(comp, callExpr.arguments[0]!); if (a?.kind === 'action') (method === 'onCreated' ? comp.created : comp.unmounted).push(a.id); return undefined; }
    if (ns === 'context') {
      const key = this.resolveContextKey(callExpr.arguments[0]!);
      if (method === 'consume') { const id = comp.nextId(`ctx_${key.debugName}`); comp.consumes.push({ key: key.binding.id, binding: { id, name: key.debugName, type: key.binding.type, source: this.spanOf(callExpr) } }); comp.typesById.set(id, key.binding.type); return { kind: 'context', id, type: key.binding.type }; }
      if (method === 'provide') { const pf = this.resolveExpr(callExpr.arguments[1]!); if (ts.isFunctionLike(pf)) { const id = comp.nextId(`prov_${key.debugName}`); comp.behaviors.push(this.lowerBehavior(comp, id, `provide_${key.debugName}`, 'pure', pf, key.binding.type)); comp.provides.push({ key: key.binding.id, fn: id, source: this.spanOf(callExpr) }); } }
      return undefined;
    }
    if (ns === 'meta' && method === 'preference') {
      const pkExpr = callExpr.arguments[0], pk = pkExpr && (this.known(pkExpr, 'Preference key') as string);
      if (!pk || !PREFERENCE_KEYS.includes(pk as (typeof PREFERENCE_KEYS)[number])) rejectSource('PUI_PREFERENCE_KEY', 'preference-key', callExpr, `Unsupported preference key ${pk ?? ''}.`);
      const fid = this.ensurePrefField(comp, pk, callExpr);
      return { kind: 'state', id: fid, type: 'text' };
    }
    if (ns === 'view' && Object.hasOwn(CAPABILITY_REGISTRY, method)) {
      const opts = this.opts(callExpr.arguments[0]), val = (k: string) => this.data(this.opt(opts, k), `The ${k}`) as never;
      if (method === 'overlay') {
        const fv = this.opt(opts, 'family'), fam = fv && this.resolveAnatomyFamily(nodeOf(fv) as ts.Expression, fv), trigger = fam && val('trigger'), anchor = fam && val('anchor');
        this.lowerCap(comp, 'overlay', callExpr, opts, fam ? { regions: { family: fam.id, ...(trigger ? { trigger } : {}), ...(anchor ? { anchor } : {}) } } : undefined);
      } else if (method === 'material') {
        const source = val('source'), paintReservation = val('paintReservation');
        const material = { ...(source !== undefined ? { source } : {}), ...(paintReservation !== undefined ? { paintReservation } : {}) } as IR.MaterialSlot;
        const why = materialError('slot', material), sv = this.opt(opts, 'source') ?? this.opt(opts, 'paintReservation');
        if (why) rejectSource('PUI_MATERIAL_SLOT', 'material-slot', sv ? nodeOf(sv) : callExpr, `${why}.`);
        this.lowerCap(comp, 'material', callExpr, opts, { material });
      } else this.lowerCap(comp, method as IR.CapabilityKind, callExpr, opts);
      return undefined;
    }
    if (ns === 'native' && Object.hasOwn(NATIVE_CAPS, method)) {
      const cap = this.lowerCap(comp, NATIVE_CAPS[method]!, callExpr, this.opts(callExpr.arguments[0]));
      return cap.kind === 'file-picker' ? { kind: 'file-picker', cap } : undefined;
    }
    if (ns === 'anatomy') {
      const fam = this.resolveAnatomyFamily(callExpr.arguments[0]!);
      const cap = comp.capabilities.find((c): c is IR.CapabilityUse<'anatomy'> => c.kind === 'anatomy' && c.meta?.family === fam.id)
        ?? this.lowerCap(comp, 'anatomy', callExpr, undefined, { family: fam.id });
      const meta = cap.meta!;
      if (method === 'claim') {
        if (meta.role !== undefined) rejectSource('PUI_ANATOMY_CLAIM', 'anatomy', callExpr, `Duplicate claim for family ${fam.debugName}.`);
        const optsArg = callExpr.arguments[1], folded = optsArg && (this.known(optsArg, 'Anatomy claim') as { role?: unknown } | null)?.role;
        const role = typeof folded === 'string' ? folded : undefined;
        if (!role || !fam.roles.some((r) => r.name === role)) {
          rejectSource('PUI_ANATOMY_ROLE', 'anatomy', callExpr, `Unknown role ${role ?? ''}.`);
        }
        meta.role = role;
        (comp.capNodes ??= new Map()).set(cap, callExpr);
      } else if (method === 'subscribeParts') {
        const role = this.staticString(callExpr.arguments[1]) ?? '';
        const arg2 = callExpr.arguments[2]!;
        const fnExpr = this.resolveExpr(arg2);
        let fnId: string | undefined;
        if (ts.isFunctionLike(fnExpr)) {
          fnId = comp.nextId(`sub_${role}`);
          const partsT = this.internType(`parts:${fam.id}:${role}`, () => ({ kind: 'parts', family: fam.id, role, source: this.spanOf(callExpr) }));
          comp.behaviors.push(this.lowerBehavior(comp, fnId, `sub_${role}`, 'action', fnExpr, 'unit', { argTypes: [partsT] }));
        } else {
          const ah = this.resolveHandle(comp, arg2);
          if (ah?.kind === 'action') fnId = ah.id;
        }
        if (fnId) {
          const subs = (meta.subscriptions ??= []);
          const entry = { role, fn: fnId, source: this.spanOf(callExpr) };
          subs.push(entry);
          return { kind: 'sub-cancel', subs, entry };
        }
      }
    }
    return this.passOver(comp, callExpr);
  }

  /** A call the compiler does not read may still run calls in its arguments, such as a hook install. */
  passOver(comp: CompBuilder, callExpr: ts.CallExpression): undefined {
    const runsCall = (n: ts.Node): boolean => !ts.isFunctionLike(n) && (ts.isCallExpression(n) || ts.isNewExpression(n) || !!ts.forEachChild(n, runsCall));
    if (callExpr.arguments.some(runsCall)) comp.unread ??= 'The compiler does not read calls inside the arguments of a call it does not know.';
    return undefined;
  }

  evalDefMethod(comp: CompBuilder, method: string, callExpr: ts.CallExpression): HandleValue | undefined {
    if (method === 'derive') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'derived', fnExpr = this.resolveExpr(callExpr.arguments[1]!);
      if (!ts.isFunctionLike(fnExpr)) fail('producer/derive', callExpr, 'derive needs function.');
      const rt = this.lowerTypeArg(callExpr, 0, () => this.lowerType(this.typeOf(fnExpr).getCallSignatures()[0]!.getReturnType(), fnExpr, true)), id = comp.nextId(`drv_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'pure', fnExpr, rt, { hookOrigin: comp.currentHook }));
      comp.typesById.set(id, rt); return { kind: 'derived', id, type: rt };
    }
    if (method === 'action') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'action', fnExpr = this.resolveExpr(callExpr.arguments[1]!);
      if (!ts.isFunctionLike(fnExpr)) fail('producer/action', callExpr, 'action needs function.');
      const argTypes = callExpr.typeArguments?.[0] && ts.isTupleTypeNode(callExpr.typeArguments[0]) ? callExpr.typeArguments[0].elements.map((el) => this.lowerType(this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el), el)) : undefined;
      const id = comp.nextId(`act_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'action', fnExpr, this.lowerTypeArg(callExpr, 1, () => 'unit'), { hookOrigin: comp.currentHook, argTypes }));
      return { kind: 'action', id };
    }
    if (method === 'task') {
      const name = readString(callExpr.arguments[0]) ?? 'task', policy = this.data(this.opt(this.opts(callExpr.arguments[1]), 'policy'), 'The task policy') ?? 'latest', fnExpr = this.resolveExpr(callExpr.arguments[2]!);
      if (!ts.isFunctionLike(fnExpr)) fail('producer/task', callExpr, 'task needs a function.');
      const id = comp.nextId(`tsk_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'task', fnExpr, 'unit', { hookOrigin: comp.currentHook }));
      comp.tasks.push({ fn: id, policy: policy as IR.TaskIR['policy'], source: this.spanOf(callExpr) });
      return { kind: 'task', id };
    }
    if (method === 'observe') {
      const watched = unwrap(callExpr.arguments[0]!), act = this.resolveHandle(comp, callExpr.arguments[1]!);
      if (act?.kind !== 'action') fail('producer/observe', callExpr, 'observe needs action.');
      const actFn = comp.behaviors.find((b) => b.binding.id === act.id);
      if (actFn && actFn.params.length > 0) fail('producer/observe', callExpr, 'observe action takes no arguments.');
      const items = ts.isArrayLiteralExpression(watched) ? [...watched.elements] : [watched];
      if (!items.length) fail('producer/observe', callExpr, 'observe needs at least one target.');
      comp.observers.push({ watched: items.map((x, i) => this.makeRead(comp, `obs_${i}`, x as ts.Expression, 'text')), fn: act.id, source: this.spanOf(callExpr) });
    } else if (method === 'rule') {
      const ruleObj = this.opts(callExpr.arguments[0]);
      if (ruleObj) {
        const whenFn = this.fn(this.opt(ruleObj, 'when'), 'when'), sv = this.opt(ruleObj, 'style'), styleExpr = sv && this.written(sv), mv = this.opt(ruleObj, 'material'), wid = comp.nextId('rule_when');
        let candidate: IR.MaterialCandidate | undefined;
        if (mv) {
          if (!comp.capabilities.some((c) => c.kind === 'material')) rejectSource('PUI_MATERIAL_SLOT', 'material-slot', callExpr, 'Material rules require def.view.material().');
          candidate = this.data(mv, 'Material candidate') as IR.MaterialCandidate;
          const why = materialError('candidate', candidate);
          if (why) rejectSource('PUI_MATERIAL_CANDIDATE', 'material-candidate', nodeOf(mv), `${why}.`);
        } else if (!styleExpr) rejectSource('PUI_MATERIAL_CANDIDATE', 'material-candidate', ruleObj.node, 'A rule needs a style or a material candidate.');
        if (whenFn) comp.behaviors.push(this.lowerBehavior(comp, wid, 'when', 'pure', whenFn, 'bool'));
        const when: IR.CapabilityProp = { name: 'when', fn: wid, source: this.spanOf(ruleObj.node) };
        comp.capabilities.push(styleExpr
          ? { kind: 'style-rule', source: this.spanOf(callExpr), inputs: [when, { name: 'style', fn: this.makeRead(comp, 'rule_style', styleExpr, 'tokens'), source: this.spanOf(styleExpr) }] }
          : { kind: 'material-rule', source: this.spanOf(callExpr), inputs: [when], meta: { candidate: candidate! } });
      }
    }
    return undefined;
  }

  addSynthField(comp: CompBuilder, name: string, type: IR.ValueType, lit: IR.LiteralValue, node: ts.Node): string {
    const id = comp.nextId(`st_${name}`), initId = comp.nextId(`init_${name}`), source = this.spanOf(node);
    comp.behaviors.push({ binding: { id: initId, name: `init_${name}`, type, source }, phase: 'init', params: [], dependencies: [], body: [{ kind: 'return', value: { kind: 'lit', value: lit }, source }] });
    comp.fields.push({ kind: 'state', binding: { id, name, type, source }, init: initId });
    comp.typesById.set(id, type);
    return id;
  }

  ensureFocusFields(comp: CompBuilder, node: ts.Node, existingCap?: IR.CapabilityUse<'focus'>): { focused: string; focusVisible: string } {
    if (comp.focusFields) return comp.focusFields;
    const source = this.spanOf(node);
    const focused = this.addSynthField(comp, 'focused', 'bool', { kind: 'bool', value: false }, node);
    const focusVisible = this.addSynthField(comp, 'focusVisible', 'bool', { kind: 'bool', value: false }, node);
    const pubId = comp.nextId('act_focus_publish');
    const pf: IR.Binding = { id: `${pubId}_f`, name: 'focused', type: 'bool', source };
    const pv: IR.Binding = { id: `${pubId}_v`, name: 'focusVisible', type: 'bool', source };
    comp.behaviors.push({
      binding: { id: pubId, name: 'publishFocus', type: 'unit', source }, phase: 'action', params: [pf, pv], dependencies: [],
      body: [{ kind: 'set', target: focused, value: { kind: 'ref', id: pf.id }, source }, { kind: 'set', target: focusVisible, value: { kind: 'ref', id: pv.id }, source }],
    });
    const cap = existingCap ?? comp.capabilities.find((c) => c.kind === 'focus');
    if (cap) (cap.meta ??= {}).publish = pubId;
    return (comp.focusFields = { focused, focusVisible });
  }

  ensurePrefField(comp: CompBuilder, pk: string, node: ts.Node): string {
    const map = (comp.prefFields ??= new Map());
    const cur = map.get(pk);
    if (cur) return cur;
    const source = this.spanOf(node);
    const fid = this.addSynthField(comp, pk.replace(/[^A-Za-z0-9_]/g, '_'), 'text', { kind: 'text', value: 'unknown' }, node);
    map.set(pk, fid);
    const cap = comp.capabilities.find((c) => c.kind === 'preferences') ?? this.lowerCap(comp, 'preferences', node as ts.CallExpression);
    if (!comp.prefPub) {
      const pubId = comp.nextId('act_pref_publish');
      comp.prefPub = { binding: { id: pubId, name: 'publishPreferences', type: 'unit', source }, phase: 'action', params: [], dependencies: [], body: [] };
      comp.behaviors.push(comp.prefPub);
    }
    const pIdx = comp.prefPub.params.length;
    const pb: IR.Binding = { id: `${comp.prefPub.binding.id}_${pIdx}`, name: `v${pIdx}`, type: 'text', source };
    (comp.prefPub.params as IR.Binding[]).push(pb);
    (comp.prefPub.body as IR.Stmt[]).push({ kind: 'set', target: fid, value: { kind: 'ref', id: pb.id }, source });
    const meta = cap.meta ??= {};
    meta.publish = comp.prefPub.binding.id;
    meta.items = [...map.keys()].map((key) => ({ key }));
    return fid;
  }

  lowerPropsDefine(comp: CompBuilder, callExpr: ts.CallExpression): HandleValue {
    const map = new Map<string, { id: string; type: IR.ValueType }>();
    for (const [name, pv] of this.entries(this.opts(callExpr.arguments[0]))) {
      const { type: pt, optional, controlMode: cm, default: d, options: o } = (this.data(pv, `Prop ${name}`) ?? fail('producer/props', nodeOf(pv), `Prop ${name} needs a spec.`)) as { type?: string; optional?: boolean; controlMode?: IR.InputBinding['controlMode']; default?: unknown; options?: string[] }, source = this.spanOf(pv.at!);
      let vt: IR.ValueType = pt === 'boolean' ? 'bool' : pt === 'number' ? 'number' : pt === 'string-list' ? this.internTextList(source) : 'text';
      const options = pt === 'enum' ? o : undefined;
      if (optional) vt = this.internType(`pres:${vt}`, () => ({ kind: 'presence', value: vt, source }));
      const defVal: IR.LiteralValue | undefined = typeof d === 'boolean' ? { kind: 'bool', value: d } : typeof d === 'number' ? { kind: 'number', bits: numberBits(d) } : typeof d === 'string' ? { kind: 'text', value: d } : d === undefined ? undefined : fail('producer/props', pv.at!, `The compiler cannot carry the default of prop ${name}.`);
      const id = `prop:${name}`;
      comp.props.push({ id, name, type: vt, source, ...(defVal ? { default: defVal } : {}), ...(options ? { options } : {}), ...(cm ? { controlMode: cm } : {}) });
      map.set(name, { id, type: vt }); comp.typesById.set(id, vt);
    }
    return { kind: 'props', map };
  }

  lowerEventConnection(comp: CompBuilder, method: string, callExpr: ts.CallExpression): undefined {
    const ev = readString(callExpr.arguments[0]) as IR.InputEventType, act = this.resolveHandle(comp, callExpr.arguments[1]!);
    if (!INPUT_EVENTS.includes(ev) || act?.kind !== 'action') fail('producer/event', callExpr, `Unsupported event ${ev}.`);
    const source = this.spanOf(callExpr), exp = inputFields(ev), actionBeh = comp.behaviors.find((b) => b.binding.id === act.id)!;
    let payload: IR.DataRef | undefined;
    const resp = this.opts(callExpr.arguments[2]);
    if (exp && (actionBeh.params.length > 0 || resp)) {
      payload = this.internRecord(Object.entries(exp).sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, t]) => ({ name: n, type: t, source })), source);
    }
    let response: IR.EventConnection['response'];
    const pfn = this.fn(this.opt(resp, 'preventDefault'), 'preventDefault');
    if (pfn) { const wid = comp.nextId('resp_pd'); comp.behaviors.push(this.lowerBehavior(comp, wid, 'preventDefault', 'pure', pfn, 'bool', { argTypes: payload ? [payload] : [] })); response = { kind: 'prevent-default', when: wid }; }
    comp.connections.push({ event: ev, ...(method === 'onGlobal' ? { scope: 'global' } : {}), ...(payload ? { payload } : {}), fn: act.id, ...(response ? { response } : {}), source });
    return undefined;
  }

  /** `renders` marks a body whose return value is the prototype's renderer: the setup itself, or a helper it returns. */
  evalSetupBody(comp: CompBuilder, fn: ts.FunctionLikeDeclaration, defSym?: ts.Symbol, hookName?: string, renders = false): HandleValue | undefined {
    const prev = comp.currentHook;
    comp.currentHook = hookName;
    try {
      if (defSym) comp.env.set(defSym, { kind: 'def' });
      // What a setup body returns: the render function of a prototype, or the handle a hook or helper hands back.
      const returned = (expr: ts.Expression) => {
        if (renders) {
          const ret = this.resolveExpr(expr);
          if (ts.isFunctionLike(ret)) { comp.renderFn = ret; return undefined; }
          comp.rendersNext = ts.isCallExpression(unwrap(expr));
        }
        try { return this.resolveHandle(comp, expr); } finally { comp.rendersNext = false; }
      };
      // An expression body is its own return statement; walking only block statements dropped every def call in it.
      if (!ts.isBlock(fn.body!)) return returned(fn.body as ts.Expression);
      for (const stmt of fn.body.statements) {
        if (ts.isVariableStatement(stmt)) {
          if (!(stmt.declarationList.flags & ts.NodeFlags.Const)) fail('producer/mutable-local', stmt, 'Mutable setup binding unsupported.');
          for (const decl of stmt.declarationList.declarations) {
            if (!decl.initializer) fail('producer/setup-decl', decl, 'Expected const initializer.');
            const init = unwrap(decl.initializer);
            if (ts.isObjectBindingPattern(decl.name)) {
              const val = this.resolveHandle(comp, init);
              for (const el of decl.name.elements) {
                if (!ts.isIdentifier(el.name) || el.dotDotDotToken) fail('producer/setup-decl', el, 'Unsupported destructured binding.');
                const key = el.propertyName ? staticPropertyName(el.propertyName) : el.name.text;
                const resolved = key && val?.kind === 'bag' ? val.map.get(key) : key && val?.kind === 'props' ? (() => { const item = val.map.get(key); return item ? { kind: 'prop' as const, id: item.id, type: item.type } : undefined; })() : undefined;
                if (!resolved) fail('producer/setup-decl', el, `Unresolved destructured binding ${el.name.text}.`);
                comp.env.set(this.symOf(el.name)!, resolved);
              }
              continue;
            }
            if (!ts.isIdentifier(decl.name)) fail('producer/setup-decl', decl, 'Expected const initializer.');
            comp.env.set(this.symOf(decl.name)!, this.resolveHandle(comp, init) ?? { kind: 'const', node: init, type: decl.type ? this.lowerType(this.checker.getTypeFromTypeNode(decl.type), decl) : this.exprType(init) });
          }
        } else if (ts.isExpressionStatement(stmt) && ts.isCallExpression(unwrap(stmt.expression))) this.evalSetupCall(comp, unwrap(stmt.expression) as ts.CallExpression);
        else if (ts.isReturnStatement(stmt)) {
          // A bare return ends setup like any other; what follows it never runs.
          return stmt.expression ? returned(stmt.expression) : undefined;
        } else if (!(ts.isFunctionDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isEmptyStatement(stmt))) {
          comp.unread ??= 'The compiler skips a setup statement, which may return early or install a hook first.';
        }
      }
      return undefined;
    } finally { comp.currentHook = prev; }
  }

  /** A prototype's or hook's name: the runtime rejects a missing or empty one. */
  declName(v: StaticVal | undefined, at: ts.Node, what: string): string {
    const s = readString(leaf(v));
    return s || (undef(v) || s === '' ? rejectSource('PUI_STATIC_NAME', 'name', v ? nodeOf(v) : at, `${what} name must be a non-empty string.`) : fail('producer/name', nodeOf(v!), `${what} name is not known at compile time.`));
  }

  compilePrototype(call: ts.CallExpression, publicName?: string, protoEnv?: StaticEnv): IR.ComponentBody {
    const savedStatic = this.staticEnv;
    this.staticEnv = mergeStaticEnv(savedStatic, protoEnv);
    try {
    const cfg = this.opts(call.arguments[0]), protoName = this.declName(this.opt(cfg, 'name'), call, 'Prototype');
    const setupFn = this.setupOf(cfg, call);
    const name = publicName ?? this.exportNameOf(call) ?? this.localBindingName(call) ?? defaultComponentName(call.getSourceFile().fileName);
    const compId = this.usedCompIds.has(name) ? `${name}_${++this.globalSeq}` : name;
    this.usedCompIds.add(compId);
    const comp: CompBuilder = {
      compId, seq: 0, nextId: (p) => `${p}:${++comp.seq}`,
      props: [], consumes: [], provides: [], fields: [], signals: [], controlled: [], capabilities: [], behaviors: [],
      tasks: [], created: [], unmounted: [], observers: [], connections: [], projections: [], actions: [], exposed: new Set(),
      env: new Map(), typesById: new Map(), helperCache: new Map(),
    };
    this.evalSetupBody(comp, setupFn, setupFn.parameters[0] && ts.isIdentifier(setupFn.parameters[0].name) ? this.symOf(setupFn.parameters[0].name) : undefined, undefined, true);
    for (const cap of comp.capabilities) {
      if (cap.kind !== 'anatomy') continue;
      const capNode = comp.capNodes?.get(cap) ?? call;
      const famId = cap.meta?.family, roleName = cap.meta?.role;
      const fam = this.families.find((f) => f.id === famId);
      const roleSpec = fam?.roles.find((r) => r.name === roleName);
      if (!fam || !roleSpec) rejectSource('PUI_ANATOMY_ROLE', 'anatomy', capNode, 'Anatomy usage requires a valid role claim.');
      for (const st of roleSpec.states) {
        const proj = comp.projections.find((p) => p.name === st.name);
        const beh = proj && comp.behaviors.find((b) => b.binding.id === proj.fn);
        if (!beh || beh.binding.type !== st.type) {
          rejectSource('PUI_ANATOMY_CONTRACT', 'anatomy', capNode, `Role ${roleSpec.name} requires exposed state ${st.name}: ${st.type}.`);
        }
      }
      for (const act of roleSpec.actions) {
        const expAct = comp.actions.find((a) => a.name === act.name);
        const beh = expAct && comp.behaviors.find((b) => b.binding.id === expAct.fn);
        if (!beh || beh.params.length !== act.params.length || beh.params.some((p, i) => p.type !== act.params[i])) {
          rejectSource('PUI_ANATOMY_CONTRACT', 'anatomy', capNode, `Role ${roleSpec.name} requires exposed action ${act.name}.`);
        }
      }
      if (roleSpec.focusSelf) {
        const foc = comp.capabilities.find((c) => c.kind === 'focus');
        if (foc?.meta?.command !== 'focusSelf') {
          rejectSource('PUI_ANATOMY_CONTRACT', 'anatomy', capNode, `Role ${roleSpec.name} requires exposed method focusSelf.`);
        }
      }
    }
    if (!comp.renderFn?.body) fail('producer/view', call, 'setup must return renderer.');
    const renderSym = comp.renderFn.parameters[0] && ts.isIdentifier(comp.renderFn.parameters[0].name) ? this.symOf(comp.renderFn.parameters[0].name) : undefined;
    const vRead = (n: string, e: ts.Expression, t: IR.ValueType, rEnv?: StaticEnv) => {
      const saved = this.staticEnv;
      if (rEnv) this.staticEnv = mergeStaticEnv(saved, rEnv);
      try { return this.makeRead(comp, n, e, t, renderSym); } finally { this.staticEnv = saved; }
    };

    type RChoice = { kind: 'choice'; selector: ts.Expression; selEnv: StaticEnv; cases: readonly [string, ts.FunctionLikeDeclaration, StaticEnv][] };
    const evalRenderArg = (arg: ts.Expression, callerEnv: StaticEnv): StaticVal => {
      const st = this.evalStatic(arg, callerEnv);
      return st?.kind !== 'expr' ? st ?? { kind: 'expr', node: unwrap(arg), env: callerEnv } : { ...st, env: st.env ?? callerEnv };
    };
    let slotCount = 0;
    const childExprs = new Map<IR.ChildView, ts.Expression>();
    const svgVal = (env: StaticEnv): StaticVal => ({ kind: 'expr', node: ts.factory.createIdentifier('__svg__'), env });
    const inlineShape = (expr: ts.Expression, rEnv: StaticEnv, nestedSvg = false): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } => {
      const u = unwrap(expr);
      if (ts.isIdentifier(u)) {
        const s = this.symOf(u);
        const v = s ? (rEnv.get(s) ?? this.evalStatic(u, rEnv)) : undefined;
        if (v?.kind === 'expr') return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
      }
      if (ts.isCallExpression(u)) {
        if (ts.isPropertyAccessExpression(u.expression)) {
          const recv = unwrap(u.expression.expression);
          if (ts.isPropertyAccessExpression(recv) && recv.name.text === 'svg') return { svgNodes: [lowerSvg(u, rEnv, nestedSvg)] };
          const recvSt = ts.isIdentifier(recv) ? rEnv.get(this.symOf(recv)!) : undefined;
          if (recvSt?.kind === 'expr' && ts.isIdentifier(recvSt.node) && recvSt.node.text === '__svg__') return { svgNodes: [lowerSvgTag(u.expression.name.text, u, rEnv, nestedSvg)] };
        }
        const cal = ts.isIdentifier(u.expression) ? (rEnv.get(this.symOf(u.expression)!) ?? this.evalStatic(u.expression, rEnv)) : this.evalStatic(u.expression, rEnv);
        if (cal && (cal as unknown as RChoice).kind === 'choice') {
          const ch = cal as unknown as RChoice;
          const gc: IR.GeometryChoice = {
            kind: 'geometry-choice',
            selector: vRead('geo_sel', ch.selector, 'text', ch.selEnv),
            cases: ch.cases.map(([key, fn, fEnv]) => {
              const bEnv = new Map(fEnv);
              if (fn.parameters[0] && ts.isIdentifier(fn.parameters[0].name)) {
                const ps = this.symOf(fn.parameters[0].name);
                if (ps) bEnv.set(ps, svgVal(rEnv));
              }
              const ret = ts.isBlock(fn.body!) ? fn.body!.statements.find(ts.isReturnStatement)?.expression : (fn.body as ts.Expression);
              return { key, children: ret ? (inlineShape(ret, bEnv).svgNodes ?? []) : [] };
            }),
            source: this.spanOf(u),
          };
          return { svgNodes: [gc] };
        }
        const sig = cal?.kind === 'fn' ? cal.decl : this.checker.getResolvedSignature(u)?.declaration;
        if (sig && ts.isFunctionLike(sig) && 'body' in sig && sig.body && !sig.getSourceFile().isDeclarationFile) {
          const sub = new Map(cal?.kind === 'fn' ? cal.env : rEnv);
          const choices = new Map<ts.Symbol, RChoice>();
          sig.parameters.forEach((p, i) => {
            if (!ts.isIdentifier(p.name) || i >= u.arguments.length) return;
            const ps = this.symOf(p.name);
            if (!ps) return;
            const a = unwrap(u.arguments[i]!);
            if (ts.isPropertyAccessExpression(a) && a.name.text === 'svg') { sub.set(ps, svgVal(rEnv)); return; }
            sub.set(ps, evalRenderArg(a, rEnv));
          });
          const bodyStmts = ts.isBlock(sig.body) ? sig.body.statements : [];
          for (const st of bodyStmts) {
            if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const)) {
              for (const d of st.declarationList.declarations) {
                if (!ts.isIdentifier(d.name) || !d.initializer) continue;
                const ds = this.symOf(d.name);
                if (!ds) continue;
                const init = unwrap(d.initializer);
                if (ts.isElementAccessExpression(init)) {
                  const base = this.evalStatic(init.expression, sub);
                  if (base?.kind === 'obj' && !base.partial) {
                    const cases: [string, ts.FunctionLikeDeclaration, StaticEnv][] = [];
                    for (const [k, v] of base.props) if (v.kind === 'fn') cases.push([k, v.decl, v.env]);
                    if (cases.length > 0 && readString(init.argumentExpression) === undefined) {
                      const selV = this.evalStatic(init.argumentExpression, sub);
                      const selNode = selV?.kind === 'expr' ? selV.node : init.argumentExpression;
                      const selEnv = selV?.kind === 'expr' && selV.env ? selV.env : sub;
                      choices.set(ds, { kind: 'choice', selector: selNode, selEnv, cases });
                      continue;
                    }
                  }
                }
                sub.set(ds, evalRenderArg(init, sub));
              }
            } else if (ts.isReturnStatement(st) && st.expression) {
              if (choices.size) for (const [k, v] of choices) sub.set(k, v as unknown as StaticVal);
              const retU = unwrap(st.expression);
              if (ts.isCallExpression(retU) && ts.isPropertyAccessExpression(retU.expression) && /^(el|slot|child|nativeControl)$/.test(retU.expression.name.text)) {
                return { viewNode: lowerView(retU, sub) };
              }
              return inlineShape(retU, sub);
            }
          }
          if (!ts.isBlock(sig.body)) return inlineShape(sig.body, sub);
        }
      }
      return {};
    };
    const lowerSvgTag = (rawTag: string, expr: ts.CallExpression, rEnv: StaticEnv, nested = false): IR.Geometry => {
      const tag = (rawTag === 'root' ? 'svg' : rawTag) as IR.SvgTag;
      if (nested && tag === 'svg') rejectSource('PUI_SVG_NESTED', 'svg', expr, 'Nested svg.root is not allowed inside SVG.');
      if (!isSvgTag(tag)) fail('producer/svg', expr, `Unknown svg ${tag}.`);
      const pObj = asObj(expr.arguments[0]), childArg = expr.arguments[1] && unwrap(expr.arguments[1]);
      const kids = childArg ? (ts.isArrayLiteralExpression(childArg) ? [...childArg.elements] : [childArg]) : [];
      const saved = this.staticEnv;
      this.staticEnv = mergeStaticEnv(saved, rEnv);
      let attrs: IR.ChildProp[] = [];
      try {
        attrs = pObj ? objectEntries(pObj).map((e) => ({ name: e.name, fn: vRead(`svg_${e.name}`, e.expr, this.exprType(e.expr), rEnv), source: this.spanOf(e.node) })) : [];
      } finally { this.staticEnv = saved; }
      return {
        kind: 'svg', tag, source: this.spanOf(expr), attributes: attrs,
        children: kids.flatMap((c) => {
          const ex = inlineShape(c as ts.Expression, rEnv, true);
          return ex.svgNodes ?? [lowerSvg(c as ts.Expression, rEnv, true)];
        }),
      };
    };
    const lowerSvg = (raw: ts.Expression, rEnv: StaticEnv = this.staticEnv, nested = false): IR.Geometry => {
      const expr = unwrap(raw);
      if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
        return lowerSvgTag(expr.expression.name.text, expr, rEnv, nested);
      }
      const ex = inlineShape(expr, rEnv, nested);
      if (ex.svgNodes?.[0]) return ex.svgNodes[0];
      fail('producer/svg', expr, 'Expected view.svg.*.');
    };
    const lowerView = (raw: ts.Expression, rEnv: StaticEnv = this.staticEnv): IR.ViewNode => {
      const expr = unwrap(raw);
      if (ts.isIdentifier(expr)) {
        const s = this.symOf(expr);
        const v = s ? (rEnv.get(s) ?? this.evalStatic(expr, rEnv)) : undefined;
        if (v?.kind === 'expr') return lowerView(v.node, v.env ?? rEnv);
      }
      if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
        const method = expr.expression.name.text, recv = unwrap(expr.expression.expression);
        if (ts.isPropertyAccessExpression(recv) && recv.name.text === 'svg') return lowerSvg(expr, rEnv);
        const recvSt = ts.isIdentifier(recv) ? rEnv.get(this.symOf(recv)!) : undefined;
        if (recvSt?.kind === 'expr' && ts.isIdentifier(recvSt.node) && recvSt.node.text === '__svg__') return lowerSvgTag(method, expr, rEnv);
        if (method === 'slot') {
          if (++slotCount > 1) rejectSource('PUI_SLOT_DUPLICATE', 'slot-duplicate', expr, 'Component allows at most one view.slot().');
          return { kind: 'slot', source: this.spanOf(expr) };
        }
        if (method === 'nativeControl') return { kind: 'element', tag: 'native-control', children: [], source: this.spanOf(expr) };
        if (method === 'child') {
          const argNode = unwrap(expr.arguments[0]!);
          const sv = this.evalStatic(argNode, mergeStaticEnv(this.staticEnv, rEnv));
          const pc = sv?.kind === 'proto' ? sv.call : this.resolveExpr(argNode);
          if (!ts.isCallExpression(pc) || this.authName(pc.expression) !== 'definePrototype') fail('producer/child', expr, 'Expected Prototype.');
          const cEnv = sv?.kind === 'proto' ? sv.env : undefined;
          const cacheKey = sv?.kind === 'proto' ? sv.key : `${pc.pos}`;
          let cid = this.componentCache.get(cacheKey);
          if (!cid) {
            const argSym = ts.isIdentifier(argNode) ? this.symOf(argNode) : undefined;
            const hint = (argSym ? this.entryExports.get(argSym) : undefined)
              ?? (ts.isIdentifier(argNode) ? argNode.text : undefined)
              ?? this.exportNameOf(pc)
              ?? this.localBindingName(pc);
            const cb = this.compilePrototype(pc, hint, cEnv);
            cid = cb.id; this.componentCache.set(cacheKey, cid); this.components.push(cb);
          }
          const opts = asObj(expr.arguments[1])!, pObj = asObj(getObjectPropExpr(opts, 'props'));
          const node: IR.ChildView = { kind: 'child', component: cid, key: vRead('child_key', getObjectPropExpr(opts, 'key')!, 'text', rEnv), props: pObj ? objectEntries(pObj).map((e) => ({ name: e.name, fn: vRead(`cp_${e.name}`, e.expr, this.exprType(e.expr), rEnv), source: this.spanOf(e.node) })) : [], source: this.spanOf(expr) };
          childExprs.set(node, expr);
          return node;
        }
        if (method === 'el') {
          const tag = (readString(expr.arguments[0]) ?? 'div') as 'span' | 'i' | 'section' | 'div' | 'button', opts = asObj(expr.arguments[1]), kidsArr = asArr(expr.arguments[2]);
          const styleE = opts && getObjectPropExpr(opts, 'style'), disE = opts && getObjectPropExpr(opts, 'disabled'), tabE = opts && getObjectPropExpr(opts, 'tabIndex');
          const children: IR.ViewNode[] = kidsArr ? kidsArr.elements.map((k) => {
            const ke = unwrap(k as ts.Expression);
            if (ts.isCallExpression(ke) && ts.isPropertyAccessExpression(ke.expression) && /^(el|slot|child|nativeControl)$/.test(ke.expression.name.text)) return lowerView(ke, rEnv);
            if (ts.isCallExpression(ke) && ts.isPropertyAccessExpression(ke.expression) && ts.isPropertyAccessExpression(ke.expression.expression) && ke.expression.expression.name.text === 'svg') return lowerSvg(ke, rEnv);
            if (ts.isCallExpression(ke)) {
              const ex = inlineShape(ke, rEnv);
              if (ex.svgNodes?.[0]) return ex.svgNodes[0];
              if (ex.viewNode) return ex.viewNode;
            }
            return { kind: 'text', value: vRead('text', ke, 'text', rEnv), source: this.spanOf(ke) };
          }) : [];
          return { kind: 'element', tag, children, source: this.spanOf(expr), ...(styleE ? { style: vRead('style', styleE, 'tokens', rEnv) } : {}), ...(disE ? { disabled: vRead('disabled', disE, 'bool', rEnv) } : {}), ...(tabE ? { tabIndex: vRead('tabIndex', tabE, 'number', rEnv) } : {}) };
        }
      } else if (ts.isCallExpression(expr)) {
        const ex = inlineShape(expr, rEnv);
        if (ex.svgNodes?.[0]) return ex.svgNodes[0];
        if (ex.viewNode) return ex.viewNode;
      }
      fail('producer/view', expr, `Unsupported view ${expr.getText()}.`);
    };
    const topRenderEnv: StaticEnv = new Map(this.staticEnv);
    let rootExpr: ts.Expression | undefined;
    if (ts.isBlock(comp.renderFn.body)) {
      for (const st of comp.renderFn.body.statements) {
        if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const)) {
          for (const d of st.declarationList.declarations) {
            if (!ts.isIdentifier(d.name) || !d.initializer) continue;
            const ds = this.symOf(d.name), init = unwrap(d.initializer);
            if (!ds) continue;
            if (renderSym && ts.isPropertyAccessExpression(init) && init.name.text === 'svg' && this.symOf(unwrap(init.expression)) === renderSym) {
              topRenderEnv.set(ds, svgVal(topRenderEnv));
            } else {
              topRenderEnv.set(ds, evalRenderArg(init, topRenderEnv));
            }
          }
        } else if (ts.isReturnStatement(st) && st.expression) {
          rootExpr = st.expression;
          break;
        }
      }
      if (!rootExpr) fail('producer/view', comp.renderFn, 'Renderer missing return.');
    } else {
      rootExpr = comp.renderFn.body;
    }
    const rootView = lowerView(rootExpr, topRenderEnv) as IR.RootView;
    const hasNativeCap = comp.capabilities.some((c) => CAPABILITY_REGISTRY[c.kind]?.category === 'native');
    const isNativeRoot = rootView.kind === 'element' && rootView.tag === 'native-control' && !rootView.children.length;
    const hasNativeNode = (n: IR.ViewNode): boolean => n.kind === 'element' && (n.tag === 'native-control' || n.children.some(hasNativeNode));
    if (hasNativeCap && !isNativeRoot) rejectSource('PUI_NATIVE_ROOT', 'native-control', rootExpr, 'Native control requires renderer.nativeControl() root.');
    if (!hasNativeCap && hasNativeNode(rootView)) rejectSource('PUI_NATIVE_ROOT', 'native-control', rootExpr, 'renderer.nativeControl() requires a native control capability.');
    if (comp.capabilities.some((c) => c.kind === 'trigger')) {
      let directTriggers = 0;
      const walkView = (n: IR.ViewNode) => {
        if (n.kind === 'child') {
          const target = this.components.find((c) => c.id === n.component);
          if (target?.capabilities.some((c) => c.kind === 'trigger') && ++directTriggers > 1) {
            rejectSource('trigger-branch', 'trigger-branch', childExprs.get(n) ?? rootExpr!, 'Trigger cannot directly contain multiple trigger children.');
          }
        } else if (n.kind === 'element') {
          n.children.forEach(walkView);
        }
      };
      walkView(rootView);
    }
    return {
      id: comp.compId, name: publicName ?? this.exportNameOf(call) ?? this.localBindingName(call) ?? defaultComponentName(call.getSourceFile().fileName), prototypeName: protoName, source: this.spanOf(call),
      props: comp.props, consumes: comp.consumes, provides: comp.provides, fields: comp.fields, signals: comp.signals,
      ...(comp.controlled.length ? { controlled: comp.controlled } : {}), capabilities: comp.capabilities, behaviors: comp.behaviors,
      tasks: comp.tasks, created: comp.created, ...(comp.unmounted.length ? { unmounted: comp.unmounted } : {}),
      ...(comp.observers.length ? { observers: comp.observers } : {}), ...(comp.connections.length ? { connections: comp.connections } : {}),
      projections: comp.projections, actions: comp.actions, view: rootView,
    };
    } finally { this.staticEnv = savedStatic; }
  }

  checkModuleInit(): void {
    const state = new Map<ts.SourceFile, 1 | 2>(), modEx = new Map<ts.SourceFile, Set<ts.Symbol>>();
    const ownExports = (sf: ts.SourceFile): Set<ts.Symbol> => modEx.get(sf) ?? (() => {
      const set = new Set<ts.Symbol>(), modSym = this.checker.getSymbolAtLocation(sf);
      if (modSym) for (const exp of this.checker.getExportsOfModule(modSym)) { const target = unalias(this.checker, exp); if (target) set.add(target); }
      modEx.set(sf, set); return set;
    })();
    const visit = (sf: ts.SourceFile) => {
      if (sf.isDeclarationFile || sf.fileName === PRELUDE_PATH || state.has(sf)) return;
      state.set(sf, 1);
      for (const stmt of sf.statements) if ((ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const ms = this.checker.getSymbolAtLocation(stmt.moduleSpecifier), dep = ms?.valueDeclaration && ts.isSourceFile(ms.valueDeclaration) ? ms.valueDeclaration : ms?.declarations?.find(ts.isSourceFile);
        if (dep && !dep.isDeclarationFile) visit(dep);
      }
      const scan = (node: ts.Node) => {
        if (ts.isFunctionLike(node) || ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;
        if (ts.isIdentifier(node)) {
          const sym = this.symOf(node), decl = sym?.valueDeclaration, dsf = decl?.getSourceFile();
          if (sym && decl && dsf && dsf !== sf && !dsf.isDeclarationFile && state.get(dsf) === 1 && ownExports(dsf).has(sym) && ts.isVariableDeclaration(decl)) {
            fail('producer/module-initialization-order', node, `Cyclic eager read of ${node.text}.`);
          }
        }
        ts.forEachChild(node, scan);
      };
      for (const stmt of sf.statements) if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) scan(stmt);
      state.set(sf, 2);
    };
    visit(this.entryFile);
  }
}

export function produceComponentIR(program: ts.Program, entry: ComponentEntry): ComponentProduction {
  const analysis = analyzeProtoProgram(program), { sourceClosure } = analysis;
  const sourceErrors = analysis.diagnostics.filter((diag) => diag.category === 'source-invalid');
  if (sourceErrors.length > 0) return { status: 'unavailable', diagnostics: sourceErrors, sourceClosure };
  if (!sourceClosure.complete) return { status: 'unavailable', diagnostics: analysis.diagnostics.filter((diag) => diag.category !== 'source-invalid'), sourceClosure };

  const cwd = (sourceClosure.configuration.currentDirectory as string) ?? process.cwd();
  const filePath = path.resolve(cwd, entry.fileName), entryFile = program.getSourceFile(filePath);
  if (!entryFile) {
    return { status: 'unavailable', sourceClosure, diagnostics: [{ code: 'PUI_MISSING_ENTRY', ruleId: 'proto/entry', criterion: [`${FND}LANGUAGE`], category: 'compiler-missing', severity: 'info', message: `Missing entry ${entry.fileName}.`, capabilityKey: 'producer/entry', trackingRef: TRACKING }] };
  }

  try {
    const prod = new ModuleProducer(program, entryFile, cwd);
    prod.checkModuleInit();
    const modSym = prod.checker.getSymbolAtLocation(entryFile), exportName = entry.exportName ?? 'default';
    const exportDecl = unalias(prod.checker, modSym && prod.checker.getExportsOfModule(modSym).find((s) => s.name === exportName))?.valueDeclaration;
    const targetExpr = exportDecl && ts.isExportAssignment(exportDecl) && !exportDecl.isExportEquals ? exportDecl.expression : exportDecl && ts.isVariableDeclaration(exportDecl) ? exportDecl.initializer : undefined;
    const pv = targetExpr ? prod.evalStatic(targetExpr, prod.staticEnv) : undefined;
    const protoCall = pv?.kind === 'proto' ? pv.call : targetExpr && prod.resolveExpr(targetExpr);
    if (!protoCall || !ts.isCallExpression(protoCall) || prod.authName(protoCall.expression) !== 'definePrototype') {
      const sym = protoCall && ts.isCallExpression(protoCall) ? prod.symOf(protoCall.expression) : undefined;
      const declFile = sym?.declarations?.[0]?.getSourceFile().fileName;
      const isAltAuth = sym?.name === 'definePrototype' && declFile && declFile !== AUTHORING_DECLARATIONS;
      fail(isAltAuth ? 'producer/authoring-origin' : 'producer/entry', exportDecl ?? entryFile, isAltAuth ? 'definePrototype must resolve to @proto.ui/core/authoring.' : `Export ${exportName} is not a Prototype.`);
    }
    const rootName = entry.publicName ?? (exportName === 'default' ? defaultComponentName(filePath) : exportName);
    const root = prod.compilePrototype(protoCall, rootName, pv?.kind === 'proto' ? pv.env : undefined);
    return { status: 'produced', sourceClosure, component: { version: 6, ...root, ...(prod.families.length ? { families: prod.families } : {}), types: prod.types, keys: prod.keys, externs: prod.externs, components: prod.components }, diagnostics: [] };
  } catch (error) {
    if (error instanceof ProducerIssue) {
      return { status: 'unavailable', sourceClosure, diagnostics: [{ code: error.code, ruleId: error.capabilityKey ? `proto/${error.capabilityKey}` : 'proto/producer', criterion: [`${FND}LANGUAGE`, `${FND}VALUES`], category: error.category, severity: error.category === 'source-invalid' ? 'error' : 'info', message: error.message, location: nodeLoc(error.node), ...(error.capabilityKey ? { capabilityKey: error.capabilityKey, trackingRef: TRACKING } : {}) }] };
    }
    throw error;
  }
}
