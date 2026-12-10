/**
 * Direct TypeScript AST -> Structured HIR (version 6) producer.
 * Shares frontend analysis, authoring-symbol resolution, and capability metadata.
 */
import path from 'node:path';
import ts from 'typescript';
import { CAPABILITY_REGISTRY, isSvgTag, materialError, PREFERENCE_KEYS, type CapabilityInputKind } from './capabilities.ts';
import {
  analyzeProtoProgram, AUTHORING_DECLARATIONS, getAuthoringExports,
  getAuthoringName, isAuthHandle, nodeLoc, PRELUDE_PATH,
  resolveConstExpr, staticPropertyName, unalias, unwrap,
  type ProtoDiagnostic, type ProtoSourceClosure,
} from './frontend.ts';
import { INPUT_EVENTS, inputFields, lookupDataType, numberBits, PROTO_TARGETS } from './ir.ts';
import type * as IR from './ir.ts';
import { SetupRun } from './setup-run.ts';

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
  | { kind: 'expr'; node: ts.Expression; env?: StaticEnv }
  | { kind: 'obj'; props: Map<string, StaticVal>; node: ts.Expression; partial?: ts.Node }
  | { kind: 'arr'; items: StaticVal[]; node: ts.Expression }
  | { kind: 'fn'; decl: ts.FunctionLikeDeclaration; env: StaticEnv }
  | { kind: 'mod'; sym: ts.Symbol }
) & { at?: ts.Node; atEnv?: StaticEnv };
type StaticObj = Extract<StaticVal, { kind: 'obj' }>;
/** Where a static value was written: what a diagnostic points at, and what a read lowered at the call lowers. */
const nodeOf = (v: StaticVal): ts.Node => (v.kind === 'fn' ? v.at ?? v.decl : v.kind === 'mod' ? v.at ?? v.sym.declarations![0]! : (v.kind === 'obj' && v.partial) || v.node);
const leaf = (v?: StaticVal) => (v?.kind === 'expr' ? unwrap(v.node) : undefined);
const agreesNot = Symbol('not a literal');
/** Any statement but these, a const or the return could change what a fold reads. */
const plain = (st: ts.Statement) => [SK.FunctionDeclaration, SK.InterfaceDeclaration, SK.TypeAliasDeclaration, SK.EmptyStatement].includes(st.kind);
/** The parameters a call's arguments bind to; `this` takes none. */
const paramsOf = (fn: ts.SignatureDeclarationBase) => fn.parameters.filter((p) => p.name.getText() !== 'this');
/** A function with a body in the program. */
const local = (d?: ts.Node): d is ts.FunctionLikeDeclaration => !!d && ts.isFunctionLike(d) && 'body' in d && !!d.body && !d.getSourceFile().isDeclarationFile;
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
  | { kind: 'prop' | 'state' | 'context' | 'derived' | 'event'; id: string; type: IR.ValueType }
  | { kind: 'action' | 'task'; id: string }
  | { kind: 'focus-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'picker-reset'; cap: IR.CapabilityUse<'file-picker'> }
  | { kind: 'sub-cancel'; subs: { role: string; fn: string }[]; entry: { role: string; fn: string } }
  /** Any other value setup made or a function closes over. */
  | { kind: 'value'; value: unknown };
/** What an authoring call made, with the call it is written at. */
type Made =
  | { kind: 'proto'; site: ts.CallExpression; decl: unknown }
  | { kind: 'key'; site: ts.CallExpression; name: unknown }
  | { kind: 'family'; site: ts.CallExpression; name: unknown; spec: unknown }
  | { kind: 'extern'; site: ts.CallExpression; decl: unknown }
  | { kind: 'delay' };
class Tokens { readonly values: string[]; constructor(values: string[]) { this.values = values; } }
const READS = /^(prop|state|context|derived)$/;
const DEF_NS = ['view', 'native', 'anatomy', 'props', 'state', 'expose', 'event', 'lifecycle', 'context', 'meta'], DEF_FNS = ['rule', 'observe', 'derive', 'action', 'task'];
const pick = (o: unknown, k: string): unknown => (o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined);
/** The value an entry writes, for spans of what it reads. */
const init = (n: ts.Node): ts.Node => (ts.isPropertyAssignment(n) ? n.initializer : n);

interface CompBuilder {
  compId: string; seq: number; nextId: (prefix: string) => string;
  props: IR.InputBinding[]; consumes: IR.ContextRead[]; provides: IR.ContextProvide[];
  fields: IR.InitialField[]; signals: IR.Binding[]; controlled: IR.ControlledPair[];
  capabilities: IR.CapabilityUse[]; behaviors: IR.Behavior[]; tasks: IR.TaskIR[];
  created: string[]; unmounted: string[]; observers: IR.ChangeObserver[];
  connections: IR.EventConnection[]; projections: IR.NamedBehavior[]; actions: IR.NamedBehavior[];
  exposed: Set<string>;
  /** The `def` setup runs with, and what each named hook's first install returned, as the runtime hands it to every later call. */
  def?: object; hookResults?: Map<string, unknown>; hooksInstalling?: Set<string>;
  /** What the renderer closes over. */
  env: Map<ts.Symbol, HandleValue>; typesById: Map<string, IR.ValueType>; helperCache: Map<ts.Node, string>;
  capNodes?: Map<IR.CapabilityUse, ts.Node>;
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
  readonly keyCache = new Map<Made, IR.ContextKeyIR>();
  readonly externs: IR.ExternIR[] = [];
  readonly externCache = new Map<unknown, IR.ExternIR>();
  readonly families: IR.AnatomyFamilyIR[] = [];
  readonly familyCache = new Map<Made, IR.AnatomyFamilyIR>();
  readonly components: IR.ComponentBody[] = [];
  readonly componentCache = new Map<Made, string>();
  readonly usedCompIds = new Set<string>();
  readonly entryExports = new Map<ts.Symbol, string>();
  staticEnv: StaticEnv = new Map();
  /** Names the functions lowered for the current prototype read, with what they held when read. */
  watched?: { sym: ts.Symbol; read: () => unknown; snap: unknown; env: StaticEnv; at: ts.Node }[];
  readonly handles = new WeakMap<object, HandleValue>();
  readonly made = new WeakMap<object, Made>();
  readonly run: SetupRun;
  /** The component whose setup is running. */
  cur?: CompBuilder;
  lib?: object;
  globalSeq = 0;

  constructor(program: ts.Program, entryFile: ts.SourceFile, rootDir: string) {
    this.checker = program.getTypeChecker();
    this.entryFile = entryFile;
    this.rootDir = rootDir;
    this.authExports = getAuthoringExports(program);
    this.run = new SetupRun(this.checker, (n) => this.symOf(n), (sf) => (sf.fileName === AUTHORING_DECLARATIONS ? this.library() : undefined));
    const modSym = this.checker.getSymbolAtLocation(entryFile);
    if (modSym) {
      for (const exp of this.checker.getExportsOfModule(modSym)) {
        if (exp.name === 'default') continue;
        const target = unalias(this.checker, exp);
        if (target && !this.entryExports.has(target)) this.entryExports.set(target, exp.name);
      }
    }
  }

  /** The name a call's result is bound to, through parentheses and type assertions. */
  ownerName(call: ts.CallExpression): ts.Identifier | undefined {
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
    return cur && ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name) ? cur.name : undefined;
  }

  localBindingName(call: ts.CallExpression): string | undefined {
    return this.ownerName(call)?.text;
  }

  exportNameOf(call: ts.CallExpression): string | undefined {
    const id = this.ownerName(call), sym = id && this.symOf(id);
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

  /** Options as the runtime builds them at the call; what the compiler cannot fold is compiler-missing, not fewer keys. */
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
  /** The body a call runs, read through its callee, never the checker's type-picked signature: that picks one member of a table or a conditional. */
  calleeOf(call: ts.CallExpression): ts.FunctionLikeDeclaration | undefined {
    const fn = this.ownFn(this.evalStatic(call.expression, this.staticEnv));
    return fn ?? (local(this.checker.getResolvedSignature(call)?.declaration) ? fail('producer/helper', call, 'The compiler cannot tell which helper this call runs.') : undefined);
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
  /** Spreads as nothing: `null`, the global `undefined` or `void` of a literal. */
  nil(n?: ts.Node): boolean {
    return !!n && (n.kind === SK.NullKeyword || (ts.isVoidExpression(n) ? ts.isLiteralExpression(unwrap(n.expression)) : ts.isIdentifier(n) && n.text === 'undefined' && !this.symOf(n)?.declarations?.length));
  }

  staticString(expr?: ts.Expression): string | undefined {
    return readString(leaf(expr && this.evalStatic(expr, this.staticEnv)));
  }

  /** An exposed key: one the runtime rejects (not a non-empty string, or exposed twice) is source-invalid. */
  exposeKey(comp: CompBuilder, key: unknown, site: ts.CallExpression): string {
    if (typeof key !== 'string' || !key || comp.exposed.has(key)) rejectSource('PUI_EXPOSE_KEY', 'expose', site.arguments[0] ?? site, typeof key === 'string' && key ? `${key} is already exposed.` : 'Exposed name must be a non-empty string.');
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
    const d = sym.declarations?.find(local) ?? sym.valueDeclaration;
    const bound = (b: ts.Node): StaticVal | undefined => {
      if (ts.isVariableDeclaration(b)) return b.initializer && b.parent.flags & ts.NodeFlags.Const ? ev(b.initializer) : undefined;
      const key = ts.isBindingElement(b) && ts.isObjectBindingPattern(b.parent) && !b.initializer && !b.dotDotDotToken ? (b.propertyName ? this.keyOf(b.propertyName, env) : ts.isIdentifier(b.name) ? b.name.text : undefined) : undefined;
      return key === undefined ? undefined : this.member(bound(b.parent.parent), key, env, ev);
    };
    if (d && ts.isExportAssignment(d)) return d.isExportEquals ? undefined : ev(d.expression);
    if (local(d)) return { kind: 'fn', decl: d, env };
    if (d && (ts.isSourceFile(d) || ts.isModuleDeclaration(d))) return { kind: 'mod', sym };
    return d && bound(d);
  }

  /** What `key` holds in a known object or module. */
  member(base: StaticVal | undefined, key: string, env: StaticEnv, ev: (x: ts.Expression) => StaticVal | undefined): StaticVal | undefined {
    if (base?.kind === 'obj') return base.props.get(key);
    const x = base?.kind === 'mod' ? this.checker.getExportsOfModule(base.sym).find((s) => s.name === key) : undefined;
    return x && this.symVal(unalias(this.checker, x)!, env, ev);
  }

  evalStatic(expr: ts.Expression, env: StaticEnv, depth = 0, active = new Set<ts.FunctionLikeDeclaration>()): StaticVal | undefined {
    if (depth > 24) return undefined;
    const inner = unwrap(expr);
    const ev = (x: ts.Expression) => this.evalStatic(x, env, depth + 1, active);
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
        const spread = ts.isSpreadAssignment(p) ? ev(p.expression) ?? { kind: 'expr' as const, node: p.expression } : undefined;
        // `__proto__:` sets the prototype, which the compiler does not follow.
        if (k !== undefined && k !== '__proto__' && v) props.set(k, { ...(ev(v) ?? { kind: 'expr', node: v, env }), at: p, atEnv: env });
        else if (k !== undefined && ts.isMethodDeclaration(p) && p.body) props.set(k, { kind: 'fn', decl: p, env, at: p });
        else if (spread?.kind === 'obj' && !spread.partial) spread.props.forEach((x, key) => props.set(key, x));
        else if (!spread || !this.nil(leaf(spread))) { if (k === undefined) props.clear(); else props.delete(k); partial = p; }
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
      if (an && /^(definePrototype|defineAsHook|createContextKey|createAnatomyFamily|declareExtern|tw|equals|asFocusable|asAccessible|asTrigger|asControlLabel|asFocusScope)$/.test(an)) return { kind: 'expr', node: inner, env };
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
        if (active.has(sig)) rejectSource('PUI_RENDER_CYCLE', 'view', inner, 'Recursive helper call is unsupported.');
        active.add(sig);
        try {
          const sub = new Map(baseEnv), names = (n: ts.BindingName): ts.Identifier[] => (ts.isIdentifier(n) ? [n] : n.elements.flatMap((e) => (ts.isBindingElement(e) ? names(e.name) : [])));
          paramsOf(sig).forEach((p, i) => {
            // Parameters bind afresh: an unknown one hides another call's binding in the env.
            for (const id of names(p.name)) sub.set(this.symOf(id)!, { kind: 'expr', node: id, env: new Map() });
            const ps = ts.isIdentifier(p.name) ? this.symOf(p.name) : undefined;
            // A missing argument is `undefined`.
            const v = p.dotDotDotToken ? { kind: 'arr' as const, items: args.slice(i), node: p.name as ts.Identifier } : args[i] ?? { kind: 'expr' as const, node: ts.factory.createIdentifier('undefined') };
            if (ps && p.initializer && undef(v)) sub.set(ps, this.evalStatic(p.initializer, sub, depth + 1, active) ?? { kind: 'expr', node: p.initializer, env: sub });
            else if (ps && v && !(p.initializer && mayUnset(v))) sub.set(ps, v);
          });
          if (ts.isBlock(body)) {
            for (const st of body.statements) {
              if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const)) {
                for (const d of st.declarationList.declarations) {
                  if (ts.isIdentifier(d.name) && d.initializer) {
                    const ds = this.symOf(d.name);
                    if (ds) sub.set(ds, this.evalStatic(d.initializer, sub, depth + 1, active) ?? { kind: 'expr', node: d.initializer, env: sub });
                  }
                }
              } else if (ts.isReturnStatement(st) && st.expression) {
                return this.evalStatic(st.expression, sub, depth + 1, active) ?? { kind: 'expr', node: st.expression, env: sub };
              } else if (!plain(st)) return undefined;
            }
            return undefined;
          }
          return this.evalStatic(body, sub, depth + 1, active) ?? { kind: 'expr', node: body, env: sub };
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

  /** What an authoring call made `v`, if of one of `kinds`; else `code` at `at`. */
  madeOf<K extends Made['kind']>(v: unknown, kinds: readonly K[], at: ts.Node, code: string, what: string): Extract<Made, { kind: K }> {
    const m = v !== null && (typeof v === 'object' || typeof v === 'function') ? this.made.get(v) : undefined;
    return m && (kinds as readonly string[]).includes(m.kind) ? (m as Extract<Made, { kind: K }>) : fail(code, at, `Expected ${what}.`);
  }

  ctxKeyOf(v: unknown, at: ts.Node): IR.ContextKeyIR {
    const m = this.madeOf(v, ['key'], at, 'producer/context-key', 'createContextKey');
    let key = this.keyCache.get(m);
    if (!key) {
      const call = m.site, vt = this.lowerTypeArg(call, 0, () => 'text'), debugName = typeof m.name === 'string' ? m.name : `ctx_${++this.globalSeq}`, exportName = this.exportNameOf(call);
      key = { binding: { id: `ctxk:${this.keys.length}`, name: this.localBindingName(call) ?? debugName, type: vt, source: this.spanOf(call) }, debugName, ...(exportName ? { exportName } : {}) };
      this.keys.push(key); this.keyCache.set(m, key);
    }
    return key;
  }

  /** The extern a value is; each `declareExtern` call declares its own. */
  externOf(v: unknown, at: ts.Node): IR.ExternIR {
    const m = this.madeOf(v, ['extern', 'delay'], at, 'producer/extern', 'declareExtern or delay'), done = this.externCache.get(m);
    if (done) return done;
    let ext: IR.ExternIR;
    if (m.kind === 'delay') {
      const source = this.spanOf(at);
      const okPayload = this.internRecord([{ name: 'value', type: 'number', source }], source);
      const errLit = this.internType('lit:invalid-duration', () => ({ kind: 'text-literal', value: 'invalid-duration', source }));
      const errPayload = this.internRecord([{ name: 'error', type: errLit, source }], source);
      const resType = this.internType(`tag:kind:err=${errPayload}|ok=${okPayload}`, () => ({ kind: 'tagged', discriminant: 'kind', cases: [{ tag: 'err', payload: errPayload, source }, { tag: 'ok', payload: okPayload, source }], source }));
      ext = { intrinsic: 'delay', binding: { id: `ext:${this.externs.length}`, name: 'delay', type: resType, source }, name: 'delay', params: [{ id: 'ms', name: 'milliseconds', type: 'number', source }], effect: 'after-state-commit', lifetime: 'task', async: true, targets: [...PROTO_TARGETS] };
    } else {
      const call = m.site, name = pick(m.decl, 'name'), targets = [this.dataOf(pick(m.decl, 'targets'), 'The extern targets', call) ?? []].flat().filter((t) => PROTO_TARGETS.includes(t as IR.ProtoTarget)) as IR.ProtoTarget[];
      if (typeof name !== 'string') fail('producer/extern', call, 'declareExtern requires name.');
      const params: IR.Binding[] = call.typeArguments?.[0] && ts.isTupleTypeNode(call.typeArguments[0])
        ? call.typeArguments[0].elements.map((el, i) => ({ id: `p${i}`, name: ts.isNamedTupleMember(el) ? el.name.text : `arg${i}`, type: this.lowerType(this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el), el), source: this.spanOf(el) })) : [];
      const id0 = ts.isIdentifier(at) ? at.text : `ext_${this.externs.length}`, id = this.externs.some((e) => e.binding.id === id0) ? `${id0}_${this.externs.length}` : id0;
      ext = { binding: { id, name: id, type: this.lowerTypeArg(call, 1, () => 'unit'), source: this.spanOf(call) }, name, params, effect: 'after-state-commit', lifetime: 'task', async: true, targets };
    }
    this.externs.push(ext); this.externCache.set(m, ext);
    return ext;
  }

  familyOf(v: unknown, at: ts.Node): IR.AnatomyFamilyIR {
    const m = this.madeOf(v, ['family'], at, 'producer/anatomy', 'createAnatomyFamily');
    let fam = this.familyCache.get(m);
    if (!fam) {
      const call = m.site, debugName = typeof m.name === 'string' ? m.name : `fam_${this.families.length}`, scalar = new Map<unknown, IR.ValueType>([['boolean', 'bool'], ['number', 'number'], ['string', 'text']]), rolesV = pick(m.spec, 'roles');
      this.dataOf(rolesV, 'The roles', call);
      const roles: IR.AnatomyRole[] = Object.entries(rolesV ?? {}).map(([name, ro]) => {
        const part = <T>(k: string, f: (d: unknown, s: (x: unknown) => IR.ValueType) => T) => Object.entries(pick(ro, k) ?? {}).map(([n, d]) => {
          const pAt = this.at(pick(ro, k), n, call);
          return { name: n, ...f(d, (x) => scalar.get(x) ?? fail('producer/anatomy', pAt, `Role ${name} needs part scalars.`)), source: this.spanOf(pAt) };
        });
        return { name, states: part('states', (d, s) => ({ type: s(d) })), actions: part('actions', (d, s) => ({ params: [d].flat().map(s) })), focusSelf: !!pick(ro, 'focusSelf'), source: this.spanOf(this.at(rolesV, name, call)) };
      });
      fam = { id: `fam:${this.families.length}`, debugName, roles, source: this.spanOf(call) };
      this.families.push(fam); this.familyCache.set(m, fam);
    }
    return fam;
  }

  /** What an expression names among setup's values: a handle, or any other value reached through names and constant keys. */
  refOf(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) { const sym = this.symOf(inner); return sym && (bound?.get(sym) ?? comp.env.get(sym)); }
    const key = ts.isPropertyAccessExpression(inner) ? inner.name.text : ts.isElementAccessExpression(inner) ? readString(inner.argumentExpression) ?? readNumber(inner.argumentExpression)?.toString() : undefined;
    const base = key === undefined ? undefined : this.refOf(comp, (inner as ts.PropertyAccessExpression).expression, bound);
    return base?.kind === 'value' && base.value !== null && (typeof base.value === 'object' || typeof base.value === 'function') ? this.asHandle((base.value as Record<string, unknown>)[key!]) : undefined;
  }
  lookupHandle(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): HandleValue | undefined {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? undefined : h;
  }
  valueAt(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): unknown {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? h.value : undefined;
  }
  /** A literal for a primitive setup value or style tokens. */
  litOf(v: unknown, expected?: IR.ValueType): { expr: IR.Expr; type: IR.ValueType } | undefined {
    if (typeof v === 'boolean') return { expr: { kind: 'lit', value: { kind: 'bool', value: v } }, type: 'bool' };
    if (typeof v === 'number') return { expr: { kind: 'lit', value: { kind: 'number', bits: numberBits(v) } }, type: 'number' };
    if (typeof v === 'string') return { expr: { kind: 'lit', value: { kind: 'text', value: v } }, type: expected && lookupDataType(this.types, expected)?.kind === 'text-literal' ? expected : 'text' };
    return v instanceof Tokens ? { expr: { kind: 'lit', value: { kind: 'tokens', values: v.values } }, type: 'tokens' } : undefined;
  }

  lowerBehavior(
    comp: CompBuilder, id: string, name: string, phase: IR.Behavior['phase'], fn: ts.FunctionLikeDeclaration, retType: IR.ValueType,
    opts: { ctxSym?: ts.Symbol; bound?: Map<ts.Symbol, HandleValue>; env?: StaticEnv; hookOrigin?: string; argTypes?: IR.ValueType[] } = {},
  ): IR.Behavior {
    // A function setup made reads its own captures first: two closures of one helper differ in them.
    if (opts.env) {
      const saved = this.staticEnv;
      this.staticEnv = mergeStaticEnv(saved, opts.env);
      try { return this.lowerBehavior(comp, id, name, phase, fn, retType, { ...opts, env: undefined }); } finally { this.staticEnv = saved; }
    }
    const deps = new Set<string>(), params: IR.Binding[] = [];
    const locals = new Map<ts.Symbol, { id: string; type: IR.ValueType; discAlias?: { srcId: string; srcType: IR.ValueType; disc: string } }>();
    const ctxSyms = new Set<ts.Symbol>(opts.ctxSym ? [opts.ctxSym] : []), bound = new Map<ts.Symbol, HandleValue>(opts.bound);

    for (const param of paramsOf(fn)) {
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
          const handle = bound.get(sym) ?? comp.env.get(sym), lit = handle?.kind === 'value' ? this.litOf(handle.value, expected) : undefined;
          if (lit) return lit;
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
      if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) {
        const v = this.refOf(comp, expr, bound), lit = v?.kind === 'value' ? this.litOf(v.value, expected) : undefined;
        if (lit) return lit;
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
            const fam = this.familyOf(this.valueAt(comp, expr.arguments[0]!, bound), expr.arguments[0]!);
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
                if (handle.kind === 'prop' || handle.kind === 'state' || handle.kind === 'context' || handle.kind === 'derived') { deps.add(handle.id); return { expr: { kind: handle.kind, id: handle.id }, type: handle.type }; }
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
        const fn = this.calleeOf(expr), rt = expected ?? this.lowerType(this.typeOf(expr), expr, true);
        const helper = fn && lowerHelperCall(expr, fn, rt, 'pure');
        if (helper) return { expr: { kind: 'call', fn: helper.fn, args: helper.args }, type: rt };
        fail('producer/call', expr, `Unsupported call ${expr.getText()}.`);
      }
      fail('producer/expr', expr, `Unsupported expression ${SK[expr.kind]}.`);
    };

    const lowerHelperCall = (callExpr: ts.CallExpression, sigDecl: ts.FunctionLikeDeclaration, rt: IR.ValueType, helperPhase: IR.Behavior['phase']): { fn: string; args: IR.Expr[] } | undefined => {
      if (sigDecl.modifiers?.some((m) => m.kind === SK.AsyncKeyword)) return undefined;
      const fnLabel = sigDecl.name?.getText() ?? (ts.isVariableDeclaration(sigDecl.parent) && ts.isIdentifier(sigDecl.parent.name) ? sigDecl.parent.name.text : 'helper');
      const needsSpec = paramsOf(sigDecl).some((p, i) => isContextParam(this.typeOf(p)) || isAuthHandle(this.typeOf(p), this.checker) || (callExpr.arguments[i] && this.lookupHandle(comp, callExpr.arguments[i]!, bound) !== undefined));
      if (needsSpec) {
        const subBound = new Map(bound), valArgs: IR.Expr[] = [], valTypes: IR.ValueType[] = [];
        let subCtx: ts.Symbol | undefined;
        paramsOf(sigDecl).forEach((p, i) => {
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
      // One lowering serves every call only when the helper reads nothing a call of an enclosing function binds.
      const shared = helperPhase === 'pure' && !this.readsLocals(sigDecl);
      let helperId = shared ? comp.helperCache.get(sigDecl) : undefined;
      if (!helperId) {
        helperId = comp.nextId(`fn_${fnLabel}`);
        if (shared) comp.helperCache.set(sigDecl, helperId);
        const helper = this.lowerBehavior(comp, helperId, fnLabel, helperPhase, sigDecl, rt);
        comp.behaviors.push(helper); helper.dependencies.forEach((d) => deps.add(d));
      }
      return { fn: helperId, args: callExpr.arguments.map((a) => lowerExpr(a).expr) };
    };

    const lowerAwait = (aw: ts.AwaitExpression, target?: ts.Identifier) => {
      const inner = unwrap(aw.expression);
      if (!ts.isCallExpression(inner) || !ts.isPropertyAccessExpression(inner.expression) || inner.expression.name.text !== 'await') fail('producer/await', aw, 'Expected task.await.');
      const ext = this.externOf(this.valueAt(comp, inner.arguments[0]!, bound), unwrap(inner.arguments[0]!)), args = inner.arguments.slice(1).map((a, i) => lowerExpr(a, ext.params[i]?.type).expr);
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
        const fn = this.calleeOf(callExpr), helper = fn && lowerHelperCall(callExpr, fn, 'unit', 'action');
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
    const h = !ctxSym ? this.lookupHandle(comp, expr) : undefined;
    if (h && READS.test(h.kind)) return this.readOf(comp, name, h, expected, expr);
    const id = comp.nextId(name), fakeFn = { kind: SK.ArrowFunction, body: expr, parameters: ctxSym ? comp.renderFn!.parameters : [], getSourceFile: () => expr.getSourceFile(), getStart: () => expr.getStart(), getEnd: () => expr.getEnd() } as unknown as ts.FunctionLikeDeclaration;
    comp.behaviors.push(this.lowerBehavior(comp, id, name, 'pure', fakeFn, expected, { ctxSym }));
    return id;
  }

  /** A pure behaviour returning what a setup value holds: a handle's value, or the value itself. */
  readOf(comp: CompBuilder, name: string, h: HandleValue, expected: IR.ValueType, at: ts.Node): string {
    const id = comp.nextId(name), source = this.spanOf(at), r = READS.test(h.kind) ? (h as { kind: 'prop'; id: string; type: IR.ValueType }) : undefined;
    const lit = r ? undefined : (h.kind === 'value' && this.litOf(h.value, expected)) || fail('producer/value', at, `The compiler cannot read ${name} as a value.`);
    const body: IR.Stmt[] = [{ kind: 'return', value: r ? { kind: r.kind, id: r.id } : lit!.expr, source }];
    comp.behaviors.push(r ? { binding: { id, name, type: r.type, source }, phase: 'pure', params: [], dependencies: [r.id], body } : { binding: { id, name, type: expected, source }, phase: 'pure', params: [], body, dependencies: [] });
    return id;
  }

  capInputType(kind: CapabilityInputKind, at: ts.Node): IR.ValueType {
    return kind === 'bool' ? 'bool' : kind === 'number' ? 'number' : kind === 'tokens' ? 'tokens' : kind === 'text-list' ? this.internTextList(this.spanOf(at)) : 'text';
  }

  lowerCap<K extends IR.CapabilityKind>(comp: CompBuilder, kind: K, callNode: ts.Node, o?: unknown, meta?: IR.CapabilityUse<K>['meta']): IR.CapabilityUse<K> {
    const spec = CAPABILITY_REGISTRY[kind], inputs: IR.CapabilityProp[] = [], policies: Record<string, string> = {};
    let callback: string | undefined, mode: string | undefined;
    for (const [name, v] of Object.entries(o !== null && typeof o === 'object' ? o : {})) {
      const entry = this.at(o, name, callNode), at = init(entry);
      if (v === undefined) continue;
      if (spec.modes && name === (kind === 'text-control' ? 'lineMode' : 'mode')) mode = this.dataOf(v, `The ${name}`, at) as string;
      else if (spec.policies && Object.hasOwn(spec.policies, name)) { const p = this.dataOf(v, `Policy ${name}`, at) as string; if (p) policies[name] = p; }
      else if (name === spec.callbackKey) { const h = this.asHandle(v); if (h.kind === 'action') callback = h.id; }
      else if (Object.hasOwn(spec.inputs, name)) inputs.push({ name, fn: this.readOf(comp, `${kind}_${name}`, this.asHandle(v), this.capInputType(spec.inputs[name]!, callNode), at), source: this.spanOf(entry) });
    }
    // The casts only restate `kind`: TypeScript cannot relate the per-kind union to a generic key.
    const use = { kind, source: this.spanOf(callNode), inputs, ...(callback ? { callback } : {}), ...(mode ? { mode } : {}), ...(Object.keys(policies).length ? { policies } : {}), ...(meta ? { meta } : {}) } as IR.CapabilityUse;
    comp.capabilities.push(use);
    return use as IR.CapabilityUse<K>;
  }

  /** The handle a setup value is, else the value itself. */
  asHandle(v: unknown): HandleValue {
    return (v !== null && (typeof v === 'object' || typeof v === 'function') && this.handles.get(v)) || { kind: 'value', value: v };
  }
  handle<T extends object>(h: HandleValue, obj: T = Object.freeze({}) as T): T { this.handles.set(obj, h); return obj; }
  make(m: Made): object { const o = Object.freeze({}); this.made.set(o, m); return o; }
  /** Where an object entry is written: the last entry with that key in its literal, else `fallback`. */
  at(o: unknown, key: string, fallback: ts.Node): ts.Node {
    return this.run.objNode(o)?.properties.findLast((p) => p.name && this.keyOf(p.name) === key) ?? fallback;
  }
  /** Plain data a setup value holds, copied out of the sandbox; compiler-missing at any other value. */
  dataOf(v: unknown, what: string, at: ts.Node): unknown {
    if (v === null || /^(string|number|boolean|undefined)$/.test(typeof v)) return v;
    if (Array.isArray(v)) return v.map((x) => this.dataOf(x, what, at));
    const proto = typeof v === 'object' ? Object.getPrototypeOf(v) : undefined;
    if (proto !== undefined && (proto === null || Object.getPrototypeOf(proto) === null) && !this.handles.has(v as object) && !this.made.has(v as object)) return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, this.dataOf(x, what, at)]));
    return fail('producer/static', at, `${what} is not plain data.`);
  }
  returnType(decl: ts.FunctionLikeDeclaration): IR.ValueType { return this.lowerType(this.typeOf(decl).getCallSignatures()[0]!.getReturnType(), decl, true); }
  /** The body a function value runs and what it closes over; undefined when absent, `code` for any other value. */
  fnOf(v: unknown, at: ts.Node, code: string, msg: string): { decl: ts.FunctionLikeDeclaration; bound: Map<ts.Symbol, HandleValue>; env: StaticEnv } | undefined {
    if (v === undefined) return undefined;
    const info = this.run.fnInfo(v) ?? fail(code, at, msg);
    return { decl: info.decl, bound: this.boundOf(v, at), env: this.protoEnv(v, at, true) };
  }
  /** Whether a function reads a name declared in a function around it, which two closures of one declaration may hold differently. */
  readsLocals(fn: ts.FunctionLikeDeclaration): boolean {
    const visit = (n: ts.Node): boolean => {
      const d = ts.isIdentifier(n) ? this.checker.getSymbolAtLocation(n)?.valueDeclaration : undefined;
      if (d && !(d.pos >= fn.pos && d.end <= fn.end) && ts.findAncestor(d.parent, ts.isFunctionLike)) return true;
      return !!ts.forEachChild(n, visit);
    };
    return !!ts.forEachChild(fn, visit);
  }
  /** What a function closes over, read now; a name not yet initialised is left out, and a mutable binding is compiler-missing. */
  captured(fn: unknown, at: ts.Node): Map<ts.Symbol, unknown> {
    const out = new Map<ts.Symbol, unknown>();
    for (const [sym, read] of this.run.fnInfo(fn)?.captures ?? []) {
      const d = sym.valueDeclaration;
      if (d && ts.isVariableDeclaration(d) && ts.isVariableDeclarationList(d.parent) && !(d.parent.flags & ts.NodeFlags.Const)) fail('producer/mutable-capture', at, `${sym.name} can change after setup, and a function here reads it.`);
      try { out.set(sym, read()); } catch { /* not yet initialised */ }
    }
    return out;
  }
  boundOf(fn: unknown, at: ts.Node): Map<ts.Symbol, HandleValue> {
    return new Map([...this.captured(fn, at)].map(([s, v]) => [s, this.asHandle(v)]));
  }
  /**
   * Parameters as the static evaluator holds them, read from the run, such as a factory's arguments: a function keeps
   * the ones it closes over, and the flat map holds every one that has a single value. For a function the compiler
   * lowers, `watch` records each other name it reads, for `checkReads` once setup has run.
   */
  protoEnv(setup: unknown, at: ts.Node, watch = false): StaticEnv {
    const memo = new Map<unknown, StaticVal | undefined>(), flat: StaticEnv = new Map(), raw = new Map<ts.Symbol, unknown>(), clash = new Set<ts.Symbol>();
    const conv = (v: unknown, anchor: ts.Node): StaticVal | undefined => {
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
        if (memo.has(v)) return memo.get(v);
        const info = this.run.fnInfo(v);
        if (info) { const sv: StaticVal = { kind: 'fn', decl: info.decl, env: new Map() }; memo.set(v, sv); envOf(v, sv.env); return sv; }
        memo.set(v, undefined);
        if (this.handles.has(v) || this.made.has(v) || (!Array.isArray(v) && Object.getPrototypeOf(Object.getPrototypeOf(v) ?? Object.prototype) !== null)) return undefined;
        const sv: StaticVal = Array.isArray(v) ? { kind: 'arr', items: v.map((x) => conv(x, anchor) ?? { kind: 'expr', node: anchor as ts.Expression }), node: anchor as ts.Expression }
          : { kind: 'obj', props: new Map(Object.entries(v).flatMap(([k, x]) => { const c = conv(x, anchor); return c ? [[k, c]] : []; })), node: anchor as ts.Expression };
        memo.set(v, sv);
        return sv;
      }
      const lit = typeof v === 'string' ? ts.factory.createStringLiteral(v) : typeof v === 'number' && v >= 0 ? ts.factory.createNumericLiteral(v) : typeof v === 'boolean' ? (v ? ts.factory.createTrue() : ts.factory.createFalse()) : undefined;
      if (!lit) return undefined;
      ts.setTextRange(lit, anchor);
      (lit as { parent?: ts.Node }).parent = anchor.parent;
      return { kind: 'expr', node: lit };
    };
    const envOf = (fn: unknown, env: StaticEnv) => {
      for (const [sym, v] of this.captured(fn, at)) {
        // Only a parameter needs the run: the evaluator reads any other name through its declaration, though a function
        // read that way may still close over parameters.
        const d = sym.valueDeclaration ?? at, param = !!ts.findAncestor(d, ts.isParameter), sv = (param || this.run.fnInfo(v)) && conv(v, d);
        const read = this.run.fnInfo(fn)!.captures.get(sym)!;
        if (watch && !param) this.watched?.push({ sym, read, snap: this.snap(v), env, at: d });
        if (!sv || !param) continue;
        env.set(sym, sv);
        if (clash.has(sym) || (raw.has(sym) && !Object.is(raw.get(sym), v))) { clash.add(sym); flat.delete(sym); } else if (!raw.has(sym)) { raw.set(sym, v); flat.set(sym, sv); }
      }
    };
    envOf(setup, new Map());
    return flat;
  }

  /** A copy of the data author code made, to see later whether setup changed it; what the compiler made is kept by identity. */
  snap(v: unknown, seen = new Map<object, unknown>()): unknown {
    if (v === null || typeof v !== 'object' || v instanceof Object) return v;
    if (seen.has(v)) return seen.get(v);
    const out: Record<string, unknown> = Array.isArray(v) ? ([] as never) : {};
    seen.set(v, out);
    for (const [k, x] of Object.entries(v)) out[k] = this.snap(x, seen);
    return out;
  }
  same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b) || b instanceof Object) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && this.same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  /** Whether what the static evaluator reads from a declaration is what setup left there; unreadable parts are left to lowering. */
  agrees(sv: StaticVal | undefined, v: unknown, seen = new Set<object>()): boolean {
    if (!sv || (v !== null && typeof v === 'object' && (v instanceof Object || seen.has(v)))) return true;
    const info = this.run.fnInfo(v);
    if (info) return sv.kind !== 'fn' || sv.decl === info.decl;
    if (v === null || typeof v !== 'object') {
      const n = sv.kind === 'expr' ? leaf(sv) : undefined;
      if (!n) return sv.kind === 'expr';
      const neg = ts.isPrefixUnaryExpression(n) && n.operator === SK.MinusToken && ts.isNumericLiteral(n.operand);
      const lit = ts.isStringLiteralLike(n) ? n.text : ts.isNumericLiteral(n) ? Number(n.text) : neg ? -Number((n.operand as ts.NumericLiteral).text)
        : n.kind === SK.TrueKeyword ? true : n.kind === SK.FalseKeyword ? false : n.kind === SK.NullKeyword ? null : agreesNot;
      return lit === agreesNot || Object.is(lit, v);
    }
    seen.add(v);
    const o = v as Record<string, unknown>;
    if (sv.kind === 'obj') return !!sv.partial || [...sv.props].every(([k, x]) => Object.hasOwn(o, k) && this.agrees(x, o[k], seen));
    if (sv.kind === 'arr') return Array.isArray(v) && sv.items.length === v.length && sv.items.every((x, i) => this.agrees(x, v[i], seen));
    return sv.kind === 'expr';
  }
  /** A name a lowered function reads holds, once setup has run, what the compiler read: else it declines. */
  checkReads(): void {
    for (const w of this.watched ?? []) {
      let v: unknown;
      try { v = w.read(); } catch { continue; }
      if (!this.same(w.snap, v) || !this.agrees(this.symVal(w.sym, w.env, (x) => this.evalStatic(x, w.env)), v))
        fail('producer/value', w.at, `${w.sym.name} changes while setup runs; the compiler reads it as it is declared.`);
    }
  }

  /**
   * Runs author code; a compiler error inside it wins even if author code caught it. What author code throws is
   * compiler-missing; an error the host made, other than the time limit or a full stack, is a compiler fault and stays one.
   */
  exec<T>(at: ts.Node, f: () => T): T {
    let out: T;
    try { out = f(); } catch (e) {
      if (this.run.issue) throw this.run.issue;
      const err = e as { code?: string; message?: unknown } | undefined;
      if (e instanceof ProducerIssue || (e instanceof Error && err?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT' && !(e instanceof RangeError))) throw e;
      const u = this.run.unset;
      fail('producer/setup', u && u.error === e ? u.at : at, err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? 'Setup did not finish within the time limit.' : `Setup threw: ${String(err?.message ?? e)}`);
    }
    if (this.run.issue) throw this.run.issue;
    return out;
  }
  /**
   * An authoring function. It runs at the call written for it: one author code makes directly, so that call's type
   * arguments and span are its own. The first compiler error it raises is kept, since author code may catch it.
   */
  authFn(label: string, impl: (site: ts.CallExpression, ...a: unknown[]) => unknown): (...a: unknown[]) => unknown {
    const fn = (...a: unknown[]): unknown => {
      try {
        return impl(this.run.callee === fn ? this.run.site! : fail('producer/setup', this.run.site ?? this.entryFile, `The compiler cannot tell where ${label} is called.`), ...a);
      } catch (e) {
        if (e instanceof ProducerIssue) this.run.issue ??= e;
        throw e;
      }
    };
    return fn;
  }

  /** The authoring module as setup runs it: each call lowers what it makes when it runs. */
  library(): object {
    return (this.lib ??= Object.freeze({
      definePrototype: this.authFn('definePrototype', (site, decl) => this.make({ kind: 'proto', site, decl })),
      defineAsHook: this.authFn('defineAsHook', (hsite, decl) => this.authFn('a hook', (site) => this.installHook(decl, hsite, site))),
      createContextKey: this.authFn('createContextKey', (site, name) => this.make({ kind: 'key', site, name })),
      createAnatomyFamily: this.authFn('createAnatomyFamily', (site, name, spec) => this.make({ kind: 'family', site, name, spec })),
      declareExtern: this.authFn('declareExtern', (site, decl) => this.make({ kind: 'extern', site, decl })),
      delay: this.make({ kind: 'delay' }),
      tw: (t: unknown) => new Tokens(String(t).trim() ? String(t).trim().split(/\s+/) : []),
      equals: (x: unknown, y: unknown) => Object.is(x, y),
      ...Object.fromEntries(Object.keys(TRAIT_CAPS).map((n) => [n, this.authFn(n, (site, ...a) => this.trait(n, a, site))])),
    }));
  }

  /** A named hook installs once per component: every later call of that name gets the first install's result. */
  installHook(decl: unknown, hsite: ts.CallExpression, site: ts.CallExpression): unknown {
    const comp = this.cur ?? fail('producer/hook', site, 'A hook runs outside setup.'), hName = this.declName(pick(decl, 'name'), this.at(decl, 'name', hsite), 'Hook');
    const results = (comp.hookResults ??= new Map()), installing = (comp.hooksInstalling ??= new Set()), setup = pick(decl, 'setup'), prev = comp.currentHook;
    if (results.has(hName)) return results.get(hName);
    if (installing.has(hName)) fail('producer/hook', site, `Hook ${hName} is called again before its first install completes.`);
    if (typeof setup !== 'function') fail('producer/setup', this.at(decl, 'setup', hsite), 'Setup is not a function the compiler can read.');
    installing.add(hName);
    comp.currentHook = hName;
    try { const r = Reflect.apply(setup, undefined, [comp.def]); results.set(hName, r); return r; } finally { installing.delete(hName); comp.currentHook = prev; }
  }

  trait(name: string, a: unknown[], site: ts.CallExpression): unknown {
    const comp = this.cur ?? fail('producer/setup', site, `${name} runs outside setup.`), trait = TRAIT_CAPS[name]!;
    const cap = (trait.kind !== 'focusScope' && comp.capabilities.find((c) => c.kind === trait.kind)) || this.lowerCap(comp, trait.kind, site, trait.takesConfig ? a[0] : undefined);
    const m = (n: string, f: (s: ts.CallExpression, ...x: unknown[]) => void) => this.authFn(n, f);
    const action = (v: unknown) => { const h = this.asHandle(v); return h.kind === 'action' ? h.id : undefined; };
    if (cap.kind === 'focus') {
      const f = this.ensureFocusFields(comp, site, cap), st = (id: string) => this.handle({ kind: 'state', id, type: 'bool' });
      return Object.freeze({
        get focused() { return st(f.focused); }, get focusVisible() { return st(f.focusVisible); },
        focusSelf: this.handle({ kind: 'focus-cmd', cap }),
        configure: m('configure', (s, o) => { const d = pick(o, 'disabled'), at = init(this.at(o, 'disabled', s)); if (d !== undefined) (cap.inputs as IR.CapabilityProp[]).push({ name: 'disabled', fn: this.readOf(comp, 'focus_disabled', this.asHandle(d), 'bool', at), source: this.spanOf(at) }); }),
      });
    }
    if (cap.kind === 'accessible') {
      const ins = cap.inputs as IR.CapabilityProp[];
      return Object.freeze({
        role: m('role', (_, r) => { if (r !== undefined) (cap.meta ??= {}).role = typeof r === 'string' ? r : undefined; }),
        nameFromContent: m('nameFromContent', () => { (cap.meta ??= {}).nameFromContent = true; }),
        name: m('name', (s, x) => { if (x !== undefined) ins.push({ name: 'name', fn: this.readOf(comp, 'acc_name', this.asHandle(x), 'text', s.arguments[0] ?? s), source: this.spanOf(s) }); }),
        state: m('state', (s, k, x) => { if (x !== undefined && typeof k === 'string' && k) ins.push({ name: k, fn: this.readOf(comp, `acc_${k}`, this.asHandle(x), 'bool', s.arguments[1] ?? s), source: this.spanOf(s) }); }),
        action: m('action', (_, __, x) => { const id = action(x); if (id) cap.callback = id; }),
      });
    }
    if (cap.kind === 'control-label') {
      return Object.freeze({
        target: m('target', (_, x) => { cap.meta ??= {}; const id = action(x); if (id) cap.callback = id; }),
        label: m('label', (_, cfg) => { const meta = (cap.meta ??= {}); meta.kind = 'label'; meta.naming = !!pick(cfg, 'naming'); meta.activation = !!pick(cfg, 'activation'); }),
      });
    }
    return undefined;
  }

  /** The `def` a setup receives: each call lowers what it registers as it runs, in the order the runtime registers it. */
  defOf(comp: CompBuilder): object {
    const fns = new Map<string, (...a: unknown[]) => unknown>();
    const call = (path: string) => fns.get(path) ?? fns.set(path, this.authFn(`def.${path}`, (site, ...a) => this.defCall(comp, path, a, site))).get(path)!;
    const ns = (n: string) => new Proxy({}, { get: (_, m) => (typeof m === 'string' ? call(`${n}.${m}`) : undefined) });
    return Object.freeze(Object.fromEntries([...DEF_NS.map((n) => [n, ns(n)]), ...DEF_FNS.map((n) => [n, call(n)])]));
  }

  defCall(comp: CompBuilder, path: string, a: unknown[], site: ts.CallExpression): unknown {
    const [ns, method] = path.includes('.') ? (path.split('.') as [string, string]) : ['', path];
    const h = (i: number) => this.asHandle(a[i]), str = (i: number, d: string) => (typeof a[i] === 'string' ? (a[i] as string) : d);
    const need = (v: unknown, code: string, msg: string) => this.fnOf(v, site, code, msg) ?? fail(code, site, msg);
    const hookOrigin = comp.currentHook;
    if (path === 'derive') {
      const name = str(0, 'derived'), fn = need(a[1], 'producer/derive', 'derive needs function.');
      const rt = this.lowerTypeArg(site, 0, () => this.returnType(fn.decl)), id = comp.nextId(`drv_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'pure', fn.decl, rt, { hookOrigin, bound: fn.bound, env: fn.env }));
      comp.typesById.set(id, rt);
      return this.handle({ kind: 'derived', id, type: rt });
    }
    if (path === 'action') {
      const name = str(0, 'action'), fn = need(a[1], 'producer/action', 'action needs function.'), t0 = site.typeArguments?.[0];
      const argTypes = t0 && ts.isTupleTypeNode(t0) ? t0.elements.map((el) => this.lowerType(this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el), el)) : undefined;
      const id = comp.nextId(`act_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'action', fn.decl, this.lowerTypeArg(site, 1, () => 'unit'), { hookOrigin, argTypes, bound: fn.bound, env: fn.env }));
      return this.handle({ kind: 'action', id });
    }
    if (path === 'task') {
      const name = str(0, 'task'), policy = this.dataOf(pick(a[1], 'policy'), 'The task policy', this.at(a[1], 'policy', site)) ?? 'latest', fn = need(a[2], 'producer/task', 'task needs a function.');
      const id = comp.nextId(`tsk_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, id, name, 'task', fn.decl, 'unit', { hookOrigin, bound: fn.bound, env: fn.env }));
      comp.tasks.push({ fn: id, policy: policy as IR.TaskIR['policy'], source: this.spanOf(site) });
      return this.handle({ kind: 'task', id });
    }
    if (path === 'observe') {
      const act = h(1);
      if (act.kind !== 'action') fail('producer/observe', site, 'observe needs action.');
      const actFn = comp.behaviors.find((b) => b.binding.id === act.id), items = Array.isArray(a[0]) ? a[0] : [a[0]];
      if (actFn && actFn.params.length > 0) fail('producer/observe', site, 'observe action takes no arguments.');
      if (!items.length) fail('producer/observe', site, 'observe needs at least one target.');
      const arg = ts.isCallExpression(site) ? site.arguments[0] : undefined, argAt = (i: number) => (arg && ts.isArrayLiteralExpression(arg) ? arg.elements[i] : arg) ?? site;
      comp.observers.push({ watched: items.map((x, i) => this.readOf(comp, `obs_${i}`, this.asHandle(x), 'text', argAt(i))), fn: act.id, source: this.spanOf(site) });
      return undefined;
    }
    if (path === 'rule') {
      const r = a[0], rAt = this.run.objNode(r) ?? site, style = pick(r, 'style'), mv = pick(r, 'material'), sAt = init(this.at(r, 'style', site)), mAt = init(this.at(r, 'material', site));
      if (r === undefined) return undefined;
      const whenFn = this.fnOf(pick(r, 'when'), this.at(r, 'when', site), 'producer/options', 'when is not a function the compiler can read.'), wid = comp.nextId('rule_when');
      let candidate: IR.MaterialCandidate | undefined;
      if (mv !== undefined) {
        if (!comp.capabilities.some((c) => c.kind === 'material')) rejectSource('PUI_MATERIAL_SLOT', 'material-slot', site, 'Material rules require def.view.material().');
        candidate = this.dataOf(mv, 'Material candidate', mAt) as IR.MaterialCandidate;
        const why = materialError('candidate', candidate);
        if (why) rejectSource('PUI_MATERIAL_CANDIDATE', 'material-candidate', mAt, `${why}.`);
      } else if (style === undefined) rejectSource('PUI_MATERIAL_CANDIDATE', 'material-candidate', rAt, 'A rule needs a style or a material candidate.');
      if (whenFn) comp.behaviors.push(this.lowerBehavior(comp, wid, 'when', 'pure', whenFn.decl, 'bool', { bound: whenFn.bound, env: whenFn.env }));
      const when: IR.CapabilityProp = { name: 'when', fn: wid, source: this.spanOf(rAt) };
      comp.capabilities.push(style !== undefined
        ? { kind: 'style-rule', source: this.spanOf(site), inputs: [when, { name: 'style', fn: this.readOf(comp, 'rule_style', this.asHandle(style), 'tokens', sAt), source: this.spanOf(sAt) }] }
        : { kind: 'material-rule', source: this.spanOf(site), inputs: [when], meta: { candidate: candidate! } });
      return undefined;
    }
    if (path === 'state.define') {
      const name = str(0, 'state'), init = this.fnOf(pick(a[1], 'initialize'), this.at(a[1], 'initialize', site), 'producer/options', 'initialize is not a function the compiler can read.') ?? fail('producer/state', site, 'Missing initialize.');
      const vt = this.lowerTypeArg(site, 0, () => this.returnType(init.decl)), id = comp.nextId(`st_${name}`), initId = comp.nextId(`init_${name}`);
      comp.behaviors.push(this.lowerBehavior(comp, initId, `init_${name}`, 'init', init.decl, vt, { hookOrigin, bound: init.bound, env: init.env }));
      comp.fields.push({ kind: 'state', binding: { id, name, type: vt, source: this.spanOf(site) }, init: initId });
      comp.typesById.set(id, vt);
      return this.handle({ kind: 'state', id, type: vt });
    }
    if (path === 'props.define') return this.lowerProps(comp, a[0], site);
    if (ns === 'expose') {
      if (method === 'controlled') {
        const pr = h(0), sg = h(1), lc = a[2] === undefined ? undefined : h(2);
        if (pr.kind !== 'prop' || sg.kind !== 'event' || (lc && lc.kind !== 'state')) fail('producer/controlled', site, 'Invalid controlled binding.');
        const prop = comp.props.find((x) => x.id === pr.id), pd = lookupDataType(this.types, pr.type), pt = pd?.kind === 'presence' ? pd.value : pr.type;
        if (lc?.kind === 'state' && comp.typesById.get(lc.id) !== pt) fail('producer/controlled', site, 'Controlled local state type mismatch.');
        if (prop) {
          if (!prop.controlMode) prop.controlMode = lc ? 'dynamic' : 'fixed-instance';
          else if ((prop.controlMode === 'fixed-instance') !== !lc) fail('producer/controlled', site, 'Controlled prop controlMode conflicts with local state.');
        }
        comp.controlled.push({ prop: pr.id, signal: sg.id, ...(lc?.kind === 'state' ? { local: lc.id } : {}), source: this.spanOf(site) });
        return undefined;
      }
      const name = this.exposeKey(comp, a[0], site), x = h(1);
      if (method === 'event') {
        const vt = this.lowerTypeArg(site, 0, () => 'unit'), id = comp.nextId(`ev_${name}`);
        comp.signals.push({ id, name, type: vt, source: this.spanOf(site) });
        return this.handle({ kind: 'event', id, type: vt });
      }
      if (method === 'state' && 'id' in x) comp.projections.push({ name, fn: x.kind === 'derived' ? x.id : this.readOf(comp, `proj_${name}`, x, comp.typesById.get(x.id) ?? 'text', site.arguments[1] ?? site) });
      else if (method === 'action' && x.kind === 'action') comp.actions.push({ name, fn: x.id });
      else if (method === 'method' && (x.kind === 'focus-cmd' || x.kind === 'picker-reset')) {
        const m = (x.cap.meta ??= {}) as { command?: string; reset?: string }, k = x.kind === 'focus-cmd' ? 'command' : 'reset';
        if (m[k] !== undefined) fail('producer/expose', site, 'One command exposed under two names.');
        m[k] = name;
      }
      return undefined;
    }
    if (ns === 'event' && (method === 'on' || method === 'onGlobal')) return this.lowerEventConnection(comp, method, a, site);
    if (ns === 'lifecycle') { const x = h(0); if (x.kind === 'action') (method === 'onCreated' ? comp.created : comp.unmounted).push(x.id); return undefined; }
    if (ns === 'context') {
      const key = this.ctxKeyOf(a[0], site.arguments[0] ?? site);
      if (method === 'consume') {
        const id = comp.nextId(`ctx_${key.debugName}`);
        comp.consumes.push({ key: key.binding.id, binding: { id, name: key.debugName, type: key.binding.type, source: this.spanOf(site) } });
        comp.typesById.set(id, key.binding.type);
        return this.handle({ kind: 'context', id, type: key.binding.type });
      }
      const pf = method === 'provide' ? this.fnOf(a[1], site, 'producer/context', 'provide needs a function.') : undefined;
      if (pf) { const id = comp.nextId(`prov_${key.debugName}`); comp.behaviors.push(this.lowerBehavior(comp, id, `provide_${key.debugName}`, 'pure', pf.decl, key.binding.type, { bound: pf.bound, env: pf.env })); comp.provides.push({ key: key.binding.id, fn: id, source: this.spanOf(site) }); }
      return undefined;
    }
    if (path === 'meta.preference') {
      const pk = a[0];
      if (typeof pk !== 'string' || !PREFERENCE_KEYS.includes(pk as (typeof PREFERENCE_KEYS)[number])) rejectSource('PUI_PREFERENCE_KEY', 'preference-key', site, `Unsupported preference key ${typeof pk === 'string' ? pk : ''}.`);
      return this.handle({ kind: 'state', id: this.ensurePrefField(comp, pk, site), type: 'text' });
    }
    if (ns === 'view' && Object.hasOwn(CAPABILITY_REGISTRY, method)) {
      const o = a[0], val = (k: string) => this.dataOf(pick(o, k), `The ${k}`, this.at(o, k, site)) as never;
      if (method === 'overlay') {
        const fv = pick(o, 'family'), fam = fv === undefined ? undefined : this.familyOf(fv, this.at(o, 'family', site)), trigger = fam && val('trigger'), anchor = fam && val('anchor');
        this.lowerCap(comp, 'overlay', site, o, fam ? { regions: { family: fam.id, ...(trigger ? { trigger } : {}), ...(anchor ? { anchor } : {}) } } : undefined);
      } else if (method === 'material') {
        const material = Object.fromEntries(['source', 'paintReservation'].map((k) => [k, val(k)]).filter((e) => e[1] !== undefined)) as IR.MaterialSlot, why = materialError('slot', material);
        if (why) rejectSource('PUI_MATERIAL_SLOT', 'material-slot', this.at(o, pick(o, 'source') !== undefined ? 'source' : 'paintReservation', site), `${why}.`);
        this.lowerCap(comp, 'material', site, o, { material });
      } else this.lowerCap(comp, method as IR.CapabilityKind, site, o);
      return undefined;
    }
    if (ns === 'native' && Object.hasOwn(NATIVE_CAPS, method)) {
      const cap = this.lowerCap(comp, NATIVE_CAPS[method]!, site, a[0]);
      return cap.kind === 'file-picker' ? Object.freeze({ reset: this.handle({ kind: 'picker-reset', cap }) }) : undefined;
    }
    if (ns === 'anatomy' && (method === 'claim' || method === 'subscribeParts')) {
      const fam = this.familyOf(a[0], site.arguments[0] ?? site);
      const cap = comp.capabilities.find((c): c is IR.CapabilityUse<'anatomy'> => c.kind === 'anatomy' && c.meta?.family === fam.id) ?? this.lowerCap(comp, 'anatomy', site, undefined, { family: fam.id });
      const meta = cap.meta!;
      if (method === 'claim') {
        const role = pick(a[1], 'role');
        if (meta.role !== undefined) rejectSource('PUI_ANATOMY_CLAIM', 'anatomy', site, `Duplicate claim for family ${fam.debugName}.`);
        if (typeof role !== 'string' || !fam.roles.some((r) => r.name === role)) rejectSource('PUI_ANATOMY_ROLE', 'anatomy', site, `Unknown role ${typeof role === 'string' ? role : ''}.`);
        meta.role = role;
        (comp.capNodes ??= new Map()).set(cap, site);
        return undefined;
      }
      const role = str(1, ''), fn = this.run.fnInfo(a[2]) && this.fnOf(a[2], site, 'producer/anatomy', 'subscribeParts needs a function.');
      let fnId: string | undefined;
      if (fn) {
        fnId = comp.nextId(`sub_${role}`);
        const partsT = this.internType(`parts:${fam.id}:${role}`, () => ({ kind: 'parts', family: fam.id, role, source: this.spanOf(site) }));
        comp.behaviors.push(this.lowerBehavior(comp, fnId, `sub_${role}`, 'action', fn.decl, 'unit', { argTypes: [partsT], bound: fn.bound, env: fn.env }));
      } else { const ah = h(2); if (ah.kind === 'action') fnId = ah.id; }
      if (!fnId) return undefined;
      const subs = (meta.subscriptions ??= []), entry = { role, fn: fnId, source: this.spanOf(site) };
      subs.push(entry);
      return this.handle({ kind: 'sub-cancel', subs, entry }, () => { const i = subs.indexOf(entry); if (i >= 0) subs.splice(i, 1); });
    }
    return fail('producer/setup', site, `The compiler does not know def.${path}.`);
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

  lowerProps(comp: CompBuilder, spec: unknown, site: ts.CallExpression): object {
    const out: Record<string, object> = {};
    for (const [name, pv] of Object.entries(spec !== null && typeof spec === 'object' ? spec : {})) {
      const at = this.at(spec, name, site), source = this.spanOf(at);
      const { type: pt, optional, controlMode: cm, default: d, options: o } = (this.dataOf(pv, `Prop ${name}`, at) ?? fail('producer/props', at, `Prop ${name} needs a spec.`)) as { type?: string; optional?: boolean; controlMode?: IR.InputBinding['controlMode']; default?: unknown; options?: string[] };
      let vt: IR.ValueType = pt === 'boolean' ? 'bool' : pt === 'number' ? 'number' : pt === 'string-list' ? this.internTextList(source) : 'text';
      const options = pt === 'enum' ? o : undefined;
      if (optional) vt = this.internType(`pres:${vt}`, () => ({ kind: 'presence', value: vt, source }));
      const defVal: IR.LiteralValue | undefined = typeof d === 'boolean' ? { kind: 'bool', value: d } : typeof d === 'number' ? { kind: 'number', bits: numberBits(d) } : typeof d === 'string' ? { kind: 'text', value: d } : d === undefined ? undefined : fail('producer/props', at, `The compiler cannot carry the default of prop ${name}.`);
      const id = `prop:${name}`;
      comp.props.push({ id, name, type: vt, source, ...(defVal ? { default: defVal } : {}), ...(options ? { options } : {}), ...(cm ? { controlMode: cm } : {}) });
      comp.typesById.set(id, vt);
      out[name] = this.handle({ kind: 'prop', id, type: vt });
    }
    return Object.freeze(out);
  }

  lowerEventConnection(comp: CompBuilder, method: string, a: unknown[], site: ts.CallExpression): undefined {
    const ev = a[0] as IR.InputEventType, act = this.asHandle(a[1]);
    if (!INPUT_EVENTS.includes(ev) || act.kind !== 'action') fail('producer/event', site, `Unsupported event ${String(ev)}.`);
    const source = this.spanOf(site), exp = inputFields(ev), actionBeh = comp.behaviors.find((b) => b.binding.id === act.id)!, resp = a[2];
    let payload: IR.DataRef | undefined;
    if (exp && (actionBeh.params.length > 0 || resp !== undefined)) {
      payload = this.internRecord(Object.entries(exp).sort(([x], [y]) => (x < y ? -1 : 1)).map(([n, t]) => ({ name: n, type: t, source })), source);
    }
    let response: IR.EventConnection['response'];
    const pfn = this.fnOf(pick(resp, 'preventDefault'), this.at(resp, 'preventDefault', site), 'producer/options', 'preventDefault is not a function the compiler can read.');
    if (pfn) { const wid = comp.nextId('resp_pd'); comp.behaviors.push(this.lowerBehavior(comp, wid, 'preventDefault', 'pure', pfn.decl, 'bool', { argTypes: payload ? [payload] : [], bound: pfn.bound, env: pfn.env })); response = { kind: 'prevent-default', when: wid }; }
    comp.connections.push({ event: ev, ...(method === 'onGlobal' ? { scope: 'global' } : {}), ...(payload ? { payload } : {}), fn: act.id, ...(response ? { response } : {}), source });
    return undefined;
  }

  /** A prototype's or hook's name: the runtime rejects one that is not a non-empty string. */
  declName(v: unknown, at: ts.Node, what: string): string {
    return typeof v === 'string' && v ? v : rejectSource('PUI_STATIC_NAME', 'name', at, `${what} name must be a non-empty string.`);
  }

  /** Runs a prototype's setup with a live `def`, then lowers the renderer it returns. */
  compilePrototype(p: Extract<Made, { kind: 'proto' }>, publicName?: string): IR.ComponentBody {
    const call = p.site, protoName = this.declName(pick(p.decl, 'name'), this.at(p.decl, 'name', call), 'Prototype'), setup = pick(p.decl, 'setup');
    if (typeof setup !== 'function') fail('producer/setup', this.at(p.decl, 'setup', call), 'Setup is not a function the compiler can read.');
    const name = publicName ?? this.exportNameOf(call) ?? this.localBindingName(call) ?? defaultComponentName(call.getSourceFile().fileName);
    const compId = this.usedCompIds.has(name) ? `${name}_${++this.globalSeq}` : name;
    this.usedCompIds.add(compId);
    const comp: CompBuilder = {
      compId, seq: 0, nextId: (p) => `${p}:${++comp.seq}`,
      props: [], consumes: [], provides: [], fields: [], signals: [], controlled: [], capabilities: [], behaviors: [],
      tasks: [], created: [], unmounted: [], observers: [], connections: [], projections: [], actions: [], exposed: new Set(),
      env: new Map(), typesById: new Map(), helperCache: new Map(),
    };
    const prev = this.cur, savedStatic = this.staticEnv, savedWatch = this.watched, def = (comp.def = this.defOf(comp));
    this.staticEnv = this.protoEnv(setup, call);
    [this.cur, this.watched] = [comp, []];
    let render: unknown;
    try {
      render = this.exec(call, () => this.run.call(setup, def));
      this.protoEnv(render, call, true);
      this.checkReads();
    } finally { [this.cur, this.watched] = [prev, savedWatch]; }
    try {
    comp.renderFn = this.run.fnInfo(render)?.decl;
    if (!comp.renderFn?.body) fail('producer/view', call, 'setup must return renderer.');
    comp.env = this.boundOf(render, call);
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
    const renderSym = comp.renderFn.parameters[0] && ts.isIdentifier(comp.renderFn.parameters[0].name) ? this.symOf(comp.renderFn.parameters[0].name) : undefined;
    const vRead = (n: string, e: ts.Expression, t: IR.ValueType, rEnv?: StaticEnv) => {
      const saved = this.staticEnv;
      if (rEnv) this.staticEnv = mergeStaticEnv(saved, rEnv);
      try { return this.makeRead(comp, n, e, t, renderSym); } finally { this.staticEnv = saved; }
    };
    // An entry the renderer's own body wrote lowers there, wherever a helper forwards it.
    const lo = (n: string, v: StaticVal, rEnv: StaticEnv, t?: IR.ValueType) => { const at = v.atEnv === topRenderEnv ? v.atEnv : rEnv, e = this.written(v, at); return vRead(n, e, t ?? this.exprType(e), at); };
    const odd = (st: ts.Statement) => fail('producer/view', st, 'The compiler cannot read this statement.');
    const optRead = (o: StaticObj | undefined, k: string, t: IR.ValueType, rEnv: StaticEnv, n = k) => { const v = this.opt(o, k); return undef(v) ? undefined : lo(n, v!, rEnv, t); };
    const optReads = (o: StaticObj | undefined, pre: string, rEnv: StaticEnv) => this.entries(o).map(([name, v]) => ({ name, fn: lo(pre + name, v, rEnv), source: this.spanOf(v.at!) }));

    const evalRenderArg = (arg: ts.Expression, callerEnv: StaticEnv): StaticVal => {
      const st = this.evalStatic(arg, callerEnv);
      return st?.kind !== 'expr' ? st ?? { kind: 'expr', node: unwrap(arg), env: callerEnv } : { ...st, env: st.env ?? callerEnv };
    };
    let slotCount = 0;
    const childExprs = new Map<IR.ChildView, ts.Expression>();
    // `view.svg` or a binding of it.
    const isSvg = (e: ts.Expression, rEnv: StaticEnv): boolean => { const r = unwrap(e), v = ts.isIdentifier(r) && rEnv.get(this.symOf(r)!); return ts.isPropertyAccessExpression(r) ? r.name.text === 'svg' : !!v && v.kind === 'expr' && v.node !== r && isSvg(v.node, v.env ?? rEnv); };
    const inlineShape = (expr: ts.Expression, rEnv: StaticEnv, nestedSvg = false): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } => {
      const u = unwrap(expr);
      if (ts.isIdentifier(u)) {
        const s = this.symOf(u);
        const v = s ? (rEnv.get(s) ?? this.evalStatic(u, rEnv)) : undefined;
        if (v?.kind === 'expr') return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
      }
      if (ts.isCallExpression(u)) {
        const pa = ts.isPropertyAccessExpression(u.expression) && u.expression;
        if (pa && isSvg(pa.expression, rEnv)) return { svgNodes: [lowerSvgTag(pa.name.text, u, rEnv, nestedSvg)] };
        if (pa && /^(el|slot|child|nativeControl)$/.test(pa.name.text)) return { viewNode: lowerView(u, rEnv) };
        const cal = ts.isIdentifier(u.expression) ? (rEnv.get(this.symOf(u.expression)!) ?? this.evalStatic(u.expression, rEnv)) : this.evalStatic(u.expression, rEnv);
        // A geometry picked from a table of shape functions by a key known only at run time.
        const ea = cal?.kind === 'expr' && unwrap(cal.node), cEnv = (cal?.kind === 'expr' && cal.env) || rEnv;
        const tab = ea && ts.isElementAccessExpression(ea) && readString(ea.argumentExpression) === undefined ? this.evalStatic(ea.expression, cEnv) : undefined;
        if (ea && ts.isElementAccessExpression(ea) && tab?.kind === 'obj' && !tab.partial && tab.props.size) {
          const sel = this.evalStatic(ea.argumentExpression, cEnv), a = u.arguments[0];
          const gc: IR.GeometryChoice = {
            kind: 'geometry-choice',
            selector: vRead('geo_sel', sel?.kind === 'expr' ? sel.node : ea.argumentExpression, 'text', (sel?.kind === 'expr' && sel.env) || cEnv),
            cases: [...tab.props].map(([key, entry]) => {
              if (entry.kind !== 'fn') fail('producer/view', ea, `Table entry ${key} must be a shape function.`);
              const fn = entry.decl, bEnv = new Map(entry.env), p = paramsOf(fn)[0], ps = p && ts.isIdentifier(p.name) && this.symOf(p.name);
              if (ps && a) bEnv.set(ps, { kind: 'expr', node: a, env: rEnv });
              const b = fn.body!, bad = ts.isBlock(b) && b.statements.find((s) => !plain(s) && !ts.isReturnStatement(s) && !ts.isVariableStatement(s));
              const ret = bad ? odd(bad) : ts.isBlock(b) ? b.statements.find(ts.isReturnStatement)?.expression : b;
              const children = ret && inlineShape(ret, bEnv, nestedSvg).svgNodes;
              return { key, children: children ?? fail('producer/view', ret ?? b, `Table entry ${key} must return SVG geometry.`) };
            }),
            source: this.spanOf(u),
          };
          return { svgNodes: [gc] };
        }
        // A helper the compiler reads through its declaration folds as any other call does.
        const v = cal?.kind === 'fn' && this.evalStatic(u, rEnv);
        if (v && v.kind === 'expr' && v.node !== u) return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
      }
      return {};
    };
    const lowerSvgTag = (rawTag: string, expr: ts.CallExpression, rEnv: StaticEnv, nested = false): IR.Geometry => {
      const tag = (rawTag === 'root' ? 'svg' : rawTag) as IR.SvgTag;
      if (nested && tag === 'svg') rejectSource('PUI_SVG_NESTED', 'svg', expr, 'Nested svg.root is not allowed inside SVG.');
      if (!isSvgTag(tag)) fail('producer/svg', expr, `Unknown svg ${tag}.`);
      const childArg = expr.arguments[1] && unwrap(expr.arguments[1]);
      const kids = childArg ? (ts.isArrayLiteralExpression(childArg) ? [...childArg.elements] : [childArg]) : [];
      return {
        kind: 'svg', tag, source: this.spanOf(expr), attributes: optReads(this.opts(expr.arguments[0], rEnv), 'svg_', rEnv),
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
        const method = expr.expression.name.text;
        if (isSvg(expr.expression.expression, rEnv)) return lowerSvgTag(method, expr, rEnv);
        if (method === 'slot') {
          if (++slotCount > 1) rejectSource('PUI_SLOT_DUPLICATE', 'slot-duplicate', expr, 'Component allows at most one view.slot().');
          return { kind: 'slot', source: this.spanOf(expr) };
        }
        if (method === 'nativeControl') return { kind: 'element', tag: 'native-control', children: [], source: this.spanOf(expr) };
        if (method === 'child') {
          // The prototype is the value the renderer closes over, or one a render helper is handed.
          const argNode = unwrap(expr.arguments[0]!), sv = this.evalStatic(argNode, rEnv);
          const v = this.valueAt(comp, argNode) ?? (sv?.kind === 'expr' ? this.valueAt(comp, sv.node) : undefined);
          const pm = v !== null && typeof v === 'object' ? this.made.get(v) : undefined;
          if (pm?.kind !== 'proto') fail('producer/child', expr, 'Expected Prototype.');
          let cid = this.componentCache.get(pm);
          if (!cid) {
            const argSym = ts.isIdentifier(argNode) ? this.symOf(argNode) : undefined;
            const hint = (argSym ? this.entryExports.get(argSym) : undefined)
              ?? (ts.isIdentifier(argNode) ? argNode.text : undefined)
              ?? this.exportNameOf(pm.site)
              ?? this.localBindingName(pm.site);
            const cb = this.compilePrototype(pm, hint);
            cid = cb.id; this.componentCache.set(pm, cid); this.components.push(cb);
          }
          const opts = this.opts(expr.arguments[1], rEnv), key = optRead(opts, 'key', 'text', rEnv, 'child_key') ?? fail('producer/child', expr, 'The compiler cannot read a key for this child.');
          const node: IR.ChildView = { kind: 'child', component: cid, key, props: optReads(this.obj(this.opt(opts, 'props')), 'cp_', rEnv), source: this.spanOf(expr) };
          childExprs.set(node, expr);
          return node;
        }
        if (method === 'el') {
          const tag = (readString(expr.arguments[0]) ?? 'div') as IR.HtmlView['tag'], opts = this.opts(expr.arguments[1], rEnv), ka = expr.arguments[2] && unwrap(expr.arguments[2]);
          const kids = !ka || undef(evalRenderArg(ka, rEnv)) ? [] : ts.isArrayLiteralExpression(ka) ? ka.elements : fail('producer/view', ka, 'The compiler cannot read these children.');
          const children: IR.ViewNode[] = kids.map((k) => {
            const ke = unwrap(k as ts.Expression), ex = ts.isCallExpression(ke) ? inlineShape(ke, rEnv) : {};
            return ex.svgNodes?.[0] ?? ex.viewNode ?? { kind: 'text', value: vRead('text', ke, 'text', rEnv), source: this.spanOf(ke) };
          });
          return { kind: 'element', tag, children, source: this.spanOf(expr), style: optRead(opts, 'style', 'tokens', rEnv), disabled: optRead(opts, 'disabled', 'bool', rEnv), tabIndex: optRead(opts, 'tabIndex', 'number', rEnv) };
        }
      } else if (ts.isCallExpression(expr)) {
        const ex = inlineShape(expr, rEnv), n = ex.svgNodes?.[0] ?? ex.viewNode;
        if (n) return n;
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
            topRenderEnv.set(ds, evalRenderArg(init, topRenderEnv));
          }
        } else if (ts.isReturnStatement(st) && st.expression) {
          rootExpr = st.expression;
          break;
        } else if (!plain(st)) odd(st);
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
      id: comp.compId, name, prototypeName: protoName, source: this.spanOf(call),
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
    const callee = targetExpr && ts.isCallExpression(unwrap(targetExpr)) ? prod.symOf((unwrap(targetExpr) as ts.CallExpression).expression) : undefined;
    if (callee?.name === 'definePrototype' && callee.declarations?.[0]?.getSourceFile().fileName !== AUTHORING_DECLARATIONS) fail('producer/authoring-origin', exportDecl!, 'definePrototype must resolve to @proto.ui/core/authoring.');
    const ex = prod.exec(entryFile, () => prod.run.exportsOf(entryFile))[exportName], pm = ex !== null && typeof ex === 'object' ? prod.made.get(ex) : undefined;
    if (pm?.kind !== 'proto') fail('producer/entry', exportDecl ?? entryFile, `Export ${exportName} is not a Prototype.`);
    const rootName = entry.publicName ?? (exportName === 'default' ? defaultComponentName(filePath) : exportName);
    const root = prod.compilePrototype(pm, rootName);
    return { status: 'produced', sourceClosure, component: { version: 6, ...root, ...(prod.families.length ? { families: prod.families } : {}), types: prod.types, keys: prod.keys, externs: prod.externs, components: prod.components }, diagnostics: [] };
  } catch (error) {
    if (error instanceof ProducerIssue) {
      return { status: 'unavailable', sourceClosure, diagnostics: [{ code: error.code, ruleId: error.capabilityKey ? `proto/${error.capabilityKey}` : 'proto/producer', criterion: [`${FND}LANGUAGE`, `${FND}VALUES`], category: error.category, severity: error.category === 'source-invalid' ? 'error' : 'info', message: error.message, location: nodeLoc(error.node), ...(error.capabilityKey ? { capabilityKey: error.capabilityKey, trackingRef: TRACKING } : {}) }] };
    }
    throw error;
  }
}
