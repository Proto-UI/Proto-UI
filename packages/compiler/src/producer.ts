/**
 * Direct TypeScript AST -> Structured HIR (IR_VERSION) producer.
 * Shares frontend analysis, authoring-symbol resolution, and capability metadata.
 */
import path from 'node:path';
import ts from 'typescript';
import { equalValues } from '@proto.ui/core/value-equality';
import {
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_KEYS,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_DEF_METHODS,
  AUTHORING_DEF_NAMESPACES,
  AUTHORING_HIT_PARTICIPATION_MODES,
  AUTHORING_PROP_EMPTY_MODES,
  AUTHORING_TRAIT_EXPORTS,
  type AuthoringAccessibleStateKey,
  type AuthoringPropEmptyMode,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
  type NumberConstraints,
  type NumberListConstraints,
} from '@proto.ui/core/internal';
import {
  CAPABILITY_REGISTRY,
  capabilityInputIssue,
  isSvgTag,
  materialError,
  nativeControlIssue,
  PREFERENCE_KEYS,
} from './capabilities.ts';
import {
  DIAGNOSTIC_CODES,
  type ProtoDiagnosticCategory,
  type ProtoDiagnosticCode,
} from './diagnostic-catalog.ts';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  isCanonicalTsPath,
  getAuthoringExports,
  getAuthoringName,
  isAuthHandle,
  locationOf,
  nodeLoc,
  PRELUDE_PATH,
  staticPropertyName,
  unalias,
  unwrap,
  unwrapParent,
  writtenTargets,
  type ProtoDiagnostic,
  type ProtoSourceClosure,
} from './frontend.ts';
import {
  INPUT_EVENTS,
  inputFields,
  IR_VERSION,
  isHtmlTag,
  lookupDataType,
  numberBits,
  PROTO_TARGETS,
} from './ir.ts';
import type * as IR from './ir.ts';
import { SetupRun } from './setup-run.ts';
import { ComponentIRDiagnostic, validateComponent } from './targets/validate.ts';

export { AUTHORING_DECLARATIONS };
export interface ComponentEntry {
  fileName: string;
  exportName?: string;
  publicName?: string;
}
/** The module-level constant that declares a Context key or anatomy family. The component
 * records only a shortened file name, which two packages can share. */
export interface DeclarationSite {
  fileName: string;
  name: string;
}
export type ComponentProduction = { sourceClosure: ProtoSourceClosure } & (
  | {
      status: 'produced';
      component: IR.ComponentIR;
      /** By the id of a key or family. One made anywhere else has no entry. */
      declarations: ReadonlyMap<string, DeclarationSite>;
      diagnostics: ProtoDiagnostic[];
    }
  | { status: 'unavailable'; component?: undefined; diagnostics: ProtoDiagnostic[] }
);

const SK = ts.SyntaxKind;
const TF = ts.TypeFlags;
const FND = 'C-COMPILER-FOUNDATION-0001-';
const TRACKING = 'proto-compiler/slim-90';

class ProducerIssue extends Error {
  readonly code: ProtoDiagnosticCode;
  readonly category: ProtoDiagnosticCategory;
  readonly capabilityKey: string;
  readonly node: ts.Node;
  constructor(
    code: ProtoDiagnosticCode,
    category: ProtoDiagnosticCategory,
    capabilityKey: string,
    node: ts.Node,
    message: string
  ) {
    super(message);
    this.code = code;
    this.category = category;
    this.capabilityKey = capabilityKey;
    this.node = node;
  }
}

function fail(capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue(
    DIAGNOSTIC_CODES.compilerMissing,
    'compiler-missing',
    capabilityKey,
    node,
    message
  );
}
function rejectSource(
  code: ProtoDiagnosticCode,
  capabilityKey: string,
  node: ts.Node,
  message: string
): never {
  throw new ProducerIssue(code, 'source-invalid', capabilityKey, node, message);
}

const readString = (expr?: ts.Expression): string | undefined => {
  const u = expr && unwrap(expr);
  return u && ts.isStringLiteralLike(u) ? u.text : undefined;
};
const readNumber = (expr?: ts.Expression): number | undefined => {
  const u = expr && unwrap(expr);
  if (!u) return undefined;
  if (ts.isNumericLiteral(u)) return Number(u.text);
  if (
    ts.isPrefixUnaryExpression(u) &&
    (u.operator === SK.MinusToken || u.operator === SK.PlusToken)
  ) {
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
  if (ts.isPrefixUnaryExpression(u) && u.operator === SK.ExclamationToken) {
    const v = readBool(u.operand);
    return v === undefined ? undefined : !v;
  }
  return undefined;
};

function defaultComponentName(fileName: string): string {
  const stem = path
    .basename(fileName)
    .replace(/(?:\.proto)?(?:\.[cm]?[jt]sx?)?(?:\.txt)?$/, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => (w[0] ? w[0].toUpperCase() + w.slice(1) : ''))
    .join('');
  return /^[A-Za-z_]/.test(stem) ? stem : `Proto${stem || 'Component'}`;
}

const BIN_OPS: Partial<Record<ts.SyntaxKind, IR.BinOp>> = {
  [SK.PlusToken]: 'add',
  [SK.MinusToken]: 'sub',
  [SK.AsteriskToken]: 'mul',
  [SK.SlashToken]: 'div',
  [SK.PercentToken]: 'mod',
  [SK.EqualsEqualsToken]: 'eq',
  [SK.EqualsEqualsEqualsToken]: 'eq',
  [SK.ExclamationEqualsToken]: 'neq',
  [SK.ExclamationEqualsEqualsToken]: 'neq',
  [SK.LessThanToken]: 'lt',
  [SK.LessThanEqualsToken]: 'lte',
  [SK.GreaterThanToken]: 'gt',
  [SK.GreaterThanEqualsToken]: 'gte',
  [SK.AmpersandAmpersandToken]: 'and',
  [SK.BarBarToken]: 'or',
};

const TRAIT_CAPS: Record<
  (typeof AUTHORING_TRAIT_EXPORTS)[number],
  { kind: IR.CapabilityKind; takesConfig?: boolean }
> = {
  asFocusable: { kind: 'focus' },
  asAccessible: { kind: 'accessible' },
  asTrigger: { kind: 'trigger' },
  asControlLabel: { kind: 'control-label' },
  asFocusScope: { kind: 'focusScope', takesConfig: true },
};
const NATIVE_CAPS: Record<string, IR.CapabilityKind> = {
  textControl: 'text-control',
  imageView: 'image-view',
  filePicker: 'file-picker',
};
const CONTEXT_TYPES = new Set([
  'ReadContext',
  'ActionContext',
  'TaskContext',
  'InputReadContext',
  'Renderer',
]);

type StaticEnv = Map<ts.Symbol, StaticVal>;
/** `at` is the object entry a value was written in; `partial` is the entry that hides keys the compiler cannot read. */
type StaticVal = (
  | { kind: 'expr'; node: ts.Expression; env?: StaticEnv }
  | { kind: 'value'; value: unknown; node: ts.Node }
  | { kind: 'obj'; props: Map<string, StaticVal>; node: ts.Node; partial?: ts.Node }
  | { kind: 'arr'; items: StaticVal[]; node: ts.Node }
  | { kind: 'fn'; decl: ts.FunctionLikeDeclaration; env: StaticEnv; value?: unknown }
  | { kind: 'mod'; sym: ts.Symbol }
) & { at?: ts.Node; atEnv?: StaticEnv };
type StaticObj = Extract<StaticVal, { kind: 'obj' }>;
/** Where a static value was written: what a diagnostic points at, and what a read lowered at the call lowers. */
const nodeOf = (v: StaticVal): ts.Node =>
  v.kind === 'fn'
    ? (v.at ?? v.decl)
    : v.kind === 'mod'
      ? (v.at ?? v.sym.declarations![0]!)
      : (v.kind === 'obj' && v.partial) || v.node;
const leaf = (v?: StaticVal) => (v?.kind === 'expr' ? unwrap(v.node) : undefined);
/** Any statement but these, a const or the return could change what a fold reads. */
const plain = (st: ts.Statement) =>
  [
    SK.FunctionDeclaration,
    SK.InterfaceDeclaration,
    SK.TypeAliasDeclaration,
    SK.EmptyStatement,
  ].includes(st.kind);
/** The parameters a call's arguments bind to; `this` takes none. */
const paramsOf = (fn: ts.SignatureDeclarationBase) =>
  fn.parameters.filter((p) => p.name.getText() !== 'this');
const local = (d?: ts.Node): d is ts.FunctionLikeDeclaration =>
  !!d && ts.isFunctionLike(d) && 'body' in d && !!d.body && !d.getSourceFile().isDeclarationFile;
/** Parentheses and type assertions preserve the receiver. Optional calls also need a guard. */
function calledMember(call: ts.CallExpression) {
  const target = unwrap(call.expression);
  return ts.isPropertyAccessExpression(target) &&
    !ts.isOptionalChain(target) &&
    !ts.isOptionalChain(call)
    ? target
    : undefined;
}
function checkArguments(call: ts.CallExpression, min: number, max = min): void {
  if (call.arguments.length < min || call.arguments.length > max)
    rejectSource(
      DIAGNOSTIC_CODES.operationArguments,
      'arguments',
      call.arguments[max] ?? call,
      `${call.expression.getText()} expects ${min === max ? min : `${min} to ${max}`} arguments.`
    );
}
const scalarOf = (v?: StaticVal) =>
  v?.kind === 'value' ? v.value : (readString(leaf(v)) ?? readNumber(leaf(v)) ?? readBool(leaf(v)));

/** A real function body or a render-region expression, with its actual source and parameter scope. */
interface BehaviorSource {
  body: ts.ConciseBody;
  parameters: readonly ts.ParameterDeclaration[];
  at: ts.Node;
}
interface BehaviorOptions {
  ctxSyms?: ReadonlySet<ts.Symbol>;
  bound?: Map<ts.Symbol, HandleValue>;
  env?: StaticEnv;
  argTypes?: IR.ValueType[];
}

const unionOf = (t: ts.Type): ts.Type[] => (t.isUnion() ? t.types : [t]);
function stringLiteralsOf(type: ts.Type | undefined): readonly string[] | undefined {
  if (!type) return undefined;
  const parts = unionOf(type);
  if (!parts.length || !parts.every((part) => part.isStringLiteral())) return undefined;
  return [...new Set(parts.map((part) => (part as ts.StringLiteralType).value))];
}

type HandleValue =
  | {
      kind: 'prop' | 'state' | 'context' | 'derived' | 'event';
      id: string;
      type: IR.ValueType;
      literals?: readonly string[];
    }
  | { kind: 'action' | 'task'; id: string }
  | { kind: 'focus-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'blur-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'focus-roving'; cap: IR.CapabilityUse<'focusRoving'> }
  | { kind: 'picker-reset'; cap: IR.CapabilityUse<'file-picker'> }
  | { kind: 'text-reset'; cap: IR.CapabilityUse<'text-control'> }
  | {
      kind: 'sub-cancel';
      subs: { role: string; fn: string }[];
      entry: { role: string; fn: string };
    }
  | { kind: 'value'; value: unknown };
type Made =
  | { kind: 'proto'; site: ts.CallExpression; decl: unknown }
  | { kind: 'key'; site: ts.CallExpression; name: unknown }
  | { kind: 'family'; site: ts.CallExpression; name: unknown; spec: unknown }
  | { kind: 'extern'; site: ts.CallExpression; decl: unknown }
  | { kind: 'delay' };
/** What `tw` made: the runtime's `{ kind: 'tw', tokens }`, recognised by where it came from. */
const TW = new WeakMap<object, string[]>();
const twTokens = (t: unknown[]) => {
  const all = t.join(' ').trim();
  return all ? all.split(/\s+/) : [];
};
const literal = (v: unknown): IR.LiteralValue | undefined =>
  typeof v === 'boolean'
    ? { kind: 'bool', value: v }
    : typeof v === 'number'
      ? { kind: 'number', bits: numberBits(v) }
      : typeof v === 'string'
        ? { kind: 'text', value: v }
        : TW.has(v as object)
          ? { kind: 'tokens', values: [...TW.get(v as object)!] }
          : Array.isArray(v) && v.every((item) => typeof item === 'number')
            ? { kind: 'numbers', values: v.map((item) => numberBits(item as number)) }
            : undefined;
const reads = (
  h: HandleValue
): h is {
  kind: 'prop' | 'state' | 'context' | 'derived';
  id: string;
  type: IR.ValueType;
  literals?: readonly string[];
} => /^(prop|state|context|derived)$/.test(h.kind);
const DEF_NS = AUTHORING_DEF_NAMESPACES,
  DEF_FNS = AUTHORING_DEF_METHODS;
const pick = (o: unknown, k: string): unknown =>
  o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined;
const init = (n: ts.Node): ts.Node => (ts.isPropertyAssignment(n) ? n.initializer : n);

interface CompBuilder {
  compId: string;
  seq: number;
  nextId: (prefix: string) => string;
  props: IR.InputBinding[];
  consumes: IR.ContextRead[];
  provides: IR.ContextProvide[];
  fields: IR.InitialField[];
  domains: IR.DomainDeclaration[];
  signals: IR.Binding[];
  controlled: IR.ControlledPair[];
  capabilities: IR.CapabilityUse[];
  behaviors: IR.Behavior[];
  tasks: IR.TaskIR[];
  created: string[];
  unmounted: string[];
  observers: IR.ChangeObserver[];
  connections: IR.EventConnection[];
  projections: IR.NamedBehavior[];
  actions: IR.NamedBehavior[];
  exposed: Set<string>;
  /** Each resolved hook caller installs once; distinct callers cannot share a public name. */
  def?: object;
  hooks?: Map<string, { caller: object; installed: boolean; result?: unknown }>;
  env: Map<ts.Symbol, HandleValue>;
  helperCache: WeakMap<object, string>;
  capNodes?: Map<IR.CapabilityUse, ts.Node>;
  renderFn?: ts.FunctionLikeDeclaration;
  traits?: Map<string, unknown>;
}

class ModuleProducer {
  readonly checker: ts.TypeChecker;
  readonly rootDir: string;
  readonly entryFile: ts.SourceFile;
  readonly authExports: Map<ts.Symbol, string>;
  readonly types: IR.DataType[] = [];
  readonly typeKeys = new Map<string, IR.DataRef>();
  readonly keys: IR.ContextKeyIR[] = [];
  readonly declarations = new Map<string, DeclarationSite>();
  readonly externs: IR.ExternIR[] = [];
  readonly families: IR.AnatomyFamilyIR[] = [];
  readonly components: IR.ComponentBody[] = [];
  readonly lowered = new Map<Made, unknown>();
  readonly usedCompIds = new Set<string>();
  readonly entryExports = new Map<ts.Symbol, string>();
  staticEnv: StaticEnv = new Map();
  readonly writes = new Map<ts.Symbol, boolean>();
  readonly handles = new WeakMap<object, HandleValue>();
  readonly made = new WeakMap<object, Made>();
  /** What each call made, when it ran once: the static evaluator reaches a call, not the value it made. */
  readonly sites = new Map<ts.Node, object | null>();
  readonly run: SetupRun;
  cur?: CompBuilder;
  setupDepth = 0;
  globalSeq = 0;

  constructor(program: ts.Program, entryFile: ts.SourceFile, rootDir: string) {
    this.checker = program.getTypeChecker();
    this.entryFile = entryFile;
    this.rootDir = rootDir;
    this.authExports = getAuthoringExports(program);
    this.run = new SetupRun(this.checker, (n) => this.symOf(n));
    this.run.library = this.makeLib();
    const modSym = this.checker.getSymbolAtLocation(entryFile);
    if (modSym) {
      for (const exp of this.checker.getExportsOfModule(modSym)) {
        if (exp.name === 'default') continue;
        const target = unalias(this.checker, exp);
        if (target && !this.entryExports.has(target)) this.entryExports.set(target, exp.name);
      }
    }
  }

  ownerName(call: ts.CallExpression): ts.Identifier | undefined {
    const cur = unwrapParent(call).parent;
    return cur && ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name) ? cur.name : undefined;
  }

  /** Remember a key or family that is the value of a module-level constant. */
  declare(id: string, call: ts.CallExpression): string {
    const name = this.ownerName(call);
    if (name && ts.isSourceFile(name.parent.parent.parent.parent))
      this.declarations.set(id, { fileName: call.getSourceFile().fileName, name: name.text });
    return id;
  }

  exportNameOf(call: ts.CallExpression): string | undefined {
    const id = this.ownerName(call),
      sym = id && this.symOf(id);
    return sym ? this.entryExports.get(sym) : undefined;
  }

  sourceName(file: string): string {
    const rel = path.relative(this.rootDir, file);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel)
      ? rel.split(path.sep).join('/')
      : path.basename(file);
  }

  spanOf(node: ts.Node): IR.SourceSpan {
    return {
      file: this.sourceName(node.getSourceFile().fileName),
      start: node.getStart(),
      end: node.getEnd(),
    };
  }
  symOf(node: ts.Node) {
    return unalias(
      this.checker,
      ts.isIdentifier(node) && node.parent && ts.isShorthandPropertyAssignment(node.parent)
        ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
        : this.checker.getSymbolAtLocation(node)
    );
  }
  typeOf(node: ts.Node) {
    return this.checker.getTypeAtLocation(node);
  }
  authName(expr: ts.Expression) {
    return getAuthoringName(this.checker, this.authExports, expr);
  }
  /** Type aliases preserve the resolved authoring declaration; a matching user spelling does not. */
  authContext(type: ts.Type): boolean {
    const symbol = unalias(this.checker, type.getSymbol());
    const name = symbol && this.authExports.get(symbol);
    return name !== undefined && CONTEXT_TYPES.has(name);
  }
  /** A registered authoring callback receives its first actual argument from the host phase. */
  callbackContext(fn: ts.FunctionLikeDeclaration): ReadonlySet<ts.Symbol> {
    const param = paramsOf(fn).at(0);
    const symbol = param && ts.isIdentifier(param.name) ? this.symOf(param.name) : undefined;
    return new Set(symbol ? [symbol] : []);
  }
  known(expr: ts.Expression, what: string): unknown {
    return this.data(this.evalStatic(expr, this.staticEnv) ?? { kind: 'expr', node: expr }, what);
  }

  /** The plain data a static value holds, undefined when absent; compiler-missing at the first part not known at compile time. */
  data(v: StaticVal | undefined, what: string): unknown {
    if (v?.kind === 'value') return this.dataOf(v.value, what, v.node);
    if (v?.kind === 'obj' && !v.partial)
      return Object.fromEntries([...v.props].map(([k, x]) => [k, this.data(x, what)]));
    if (v?.kind === 'arr') return v.items.map((x) => this.data(x, what));
    const n = leaf(v);
    return this.absent(v)
      ? undefined
      : (readString(n) ??
          readNumber(n) ??
          readBool(n) ??
          (n?.kind === SK.NullKeyword
            ? null
            : fail('producer/static', nodeOf(v!), `${what} is not known at compile time.`)));
  }

  /** Options as the runtime builds them at the call; what the compiler cannot fold is compiler-missing, not fewer keys. */
  opts(arg: ts.Expression | undefined, env: StaticEnv): StaticObj | undefined {
    return arg && this.obj(this.evalStatic(arg, env) ?? { kind: 'expr', node: arg }, arg);
  }
  obj(v: StaticVal | undefined, at?: ts.Node): StaticObj | undefined {
    return v?.kind === 'obj'
      ? v
      : this.absent(v)
        ? undefined
        : fail('producer/options', at ?? nodeOf(v!), 'The compiler cannot read these options.');
  }
  opt(o: StaticObj | undefined, key: string): StaticVal | undefined {
    return (
      o?.props.get(key) ??
      (o?.partial &&
        fail(
          'producer/options',
          o.partial,
          `The compiler cannot tell whether this entry sets ${key}.`
        ))
    );
  }
  entries(o: StaticObj | undefined): [string, StaticVal][] {
    return o?.partial
      ? fail('producer/options', o.partial, 'The compiler cannot read this entry.')
      : [...(o?.props ?? [])];
  }
  checkOptions(o: StaticObj | undefined, keys: readonly string[], what: string): void {
    for (const [key, value] of this.entries(o)) {
      if (!keys.includes(key))
        rejectSource(
          DIAGNOSTIC_CODES.unknownOption,
          'options',
          value.at ?? nodeOf(value),
          `${what} has no option ${key}.`
        );
    }
  }
  setupOptions(
    o: unknown,
    keys: readonly string[],
    at: ts.Node,
    what: string,
    optional = true
  ): [string, unknown][] {
    if (o === undefined && optional) return [];
    if (o === null || typeof o !== 'object' || Array.isArray(o) || !this.isData(o))
      rejectSource(
        DIAGNOSTIC_CODES.options,
        'options',
        at,
        `${what} requires a plain options record.`
      );
    for (const key of Reflect.ownKeys(o)) {
      if (typeof key !== 'string' || !keys.includes(key))
        rejectSource(
          DIAGNOSTIC_CODES.unknownOption,
          'options',
          typeof key === 'string' ? this.at(o, key, at) : at,
          `${what} has no option ${String(key)}.`
        );
    }
    return Object.entries(o);
  }
  /** Only a function held by the callee can be lowered. The caller diagnoses an unresolved call. */
  calleeOf(call: ts.CallExpression): Extract<StaticVal, { kind: 'fn' }> | undefined {
    const value = this.evalStatic(call.expression, this.staticEnv);
    return value?.kind === 'fn' ? value : undefined;
  }
  absent(v: StaticVal | undefined): boolean {
    if (!v || v.kind === 'value') return !v || v.value === undefined;
    const n = leaf(v);
    return !!n && n.kind !== SK.NullKeyword && this.nil(n);
  }

  /** Spreads as nothing: `null`, the global `undefined` or `void` of a literal. */
  nil(n?: ts.Node): boolean {
    return (
      !!n &&
      (n.kind === SK.NullKeyword ||
        (ts.isVoidExpression(n)
          ? ts.isLiteralExpression(unwrap(n.expression))
          : ts.isIdentifier(n) && n.text === 'undefined' && !this.symOf(n)?.declarations?.length))
    );
  }

  staticString(expr?: ts.Expression, env = this.staticEnv): string | undefined {
    const value = scalarOf(expr && this.evalStatic(expr, env));
    return typeof value === 'string' ? value : undefined;
  }

  keyOf(name: ts.PropertyName, env = this.staticEnv, depth = 0): string | undefined {
    if (!ts.isComputedPropertyName(name)) return staticPropertyName(name);
    const v = this.evalStatic(name.expression, env, depth + 1),
      n = v?.kind === 'expr' ? unwrap(v.node) : undefined,
      e = unwrap(name.expression);
    const m = ts.isPropertyAccessExpression(e) ? this.symOf(e.name)?.valueDeclaration : undefined;
    const k =
      scalarOf(v) ??
      (n && (readString(n) ?? readNumber(n))) ??
      (m && ts.isEnumMember(m) ? this.checker.getConstantValue(m) : undefined);
    return typeof k === 'string' || typeof k === 'number' ? String(k) : undefined;
  }

  /** What a name holds, read through its declaration, never its type; undefined when it can change or is not readable. */
  symVal(
    sym: ts.Symbol,
    env: StaticEnv,
    ev: (x: ts.Expression) => StaticVal | undefined
  ): StaticVal | undefined {
    const d = sym.declarations?.find(local) ?? sym.valueDeclaration;
    const bound = (b: ts.Node): StaticVal | undefined => {
      if (ts.isVariableDeclaration(b))
        return b.initializer && b.parent.flags & ts.NodeFlags.Const ? ev(b.initializer) : undefined;
      const key =
        ts.isBindingElement(b) &&
        ts.isObjectBindingPattern(b.parent) &&
        !b.initializer &&
        !b.dotDotDotToken
          ? b.propertyName
            ? this.keyOf(b.propertyName, env)
            : ts.isIdentifier(b.name)
              ? b.name.text
              : undefined
          : undefined;
      return key === undefined ? undefined : this.member(bound(b.parent.parent), key, env, ev);
    };
    if (d && ts.isExportAssignment(d)) return d.isExportEquals ? undefined : ev(d.expression);
    if (local(d)) return { kind: 'fn', decl: d, env };
    if (d && (ts.isSourceFile(d) || ts.isModuleDeclaration(d))) return { kind: 'mod', sym };
    return d && bound(d);
  }

  member(
    base: StaticVal | undefined,
    key: string,
    env: StaticEnv,
    ev: (x: ts.Expression) => StaticVal | undefined
  ): StaticVal | undefined {
    if (base?.kind === 'obj') return base.props.get(key);
    const x =
      base?.kind === 'mod'
        ? this.checker.getExportsOfModule(base.sym).find((s) => s.name === key)
        : undefined;
    return x && this.symVal(unalias(this.checker, x)!, env, ev);
  }

  evalStatic(
    expr: ts.Expression,
    env: StaticEnv,
    depth = 0,
    active = new Set<ts.FunctionLikeDeclaration>(),
    selectedCallee?: Extract<StaticVal, { kind: 'fn' }>
  ): StaticVal | undefined {
    if (depth > 24) return undefined;
    const inner = unwrap(expr);
    if (ts.isVoidExpression(inner) && !this.nil(inner))
      fail('producer/void', inner, 'Folding void here would discard evaluation of its operand.');
    const ev = (x: ts.Expression) => this.evalStatic(x, env, depth + 1, active);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      return sym && (env.get(sym) ?? this.symVal(sym, env, ev));
    }
    if (ts.isFunctionExpression(inner) || ts.isArrowFunction(inner))
      return inner.body ? { kind: 'fn', decl: inner, env } : undefined;
    if (ts.isObjectLiteralExpression(inner)) {
      // Later entries win; an entry the compiler cannot read hides the ones before it and leaves the object `partial`.
      const props = new Map<string, StaticVal>();
      let partial: ts.Node | undefined;
      for (const p of inner.properties) {
        const k = p.name && this.keyOf(p.name, env, depth),
          v = ts.isPropertyAssignment(p)
            ? p.initializer
            : ts.isShorthandPropertyAssignment(p)
              ? p.name
              : undefined;
        const spread = ts.isSpreadAssignment(p)
          ? (ev(p.expression) ?? { kind: 'expr' as const, node: p.expression })
          : undefined;
        // `__proto__:` sets the prototype, which the compiler does not follow.
        if (k !== undefined && k !== '__proto__' && v)
          props.set(k, { ...(ev(v) ?? { kind: 'expr', node: v, env }), at: p, atEnv: env });
        else if (k !== undefined && ts.isMethodDeclaration(p) && p.body)
          props.set(k, { kind: 'fn', decl: p, env, at: p });
        else if (spread?.kind === 'obj' && !spread.partial)
          spread.props.forEach((x, key) => props.set(key, x));
        else if (
          !spread ||
          !(this.nil(leaf(spread)) || (spread.kind === 'value' && spread.value == null))
        ) {
          if (k === undefined) props.clear();
          else props.delete(k);
          partial = p;
        }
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
    if (ts.isPropertyAccessExpression(inner))
      return this.member(ev(inner.expression), inner.name.text, env, ev);
    if (ts.isElementAccessExpression(inner)) {
      const base = ev(inner.expression),
        idxV = ev(inner.argumentExpression);
      const index = scalarOf(idxV);
      const key = typeof index === 'string' ? index : undefined;
      if (base?.kind === 'arr') return typeof index === 'number' ? base.items[index] : undefined;
      return key === undefined ? undefined : this.member(base, key, env, ev);
    }
    if (ts.isCallExpression(inner)) {
      // Fold the body the callee holds, not the checker's type-picked signature.
      const callee = selectedCallee ?? ev(inner.expression),
        body = callee?.kind === 'fn' ? callee.decl.body : undefined;
      if (callee?.kind === 'fn' && body) {
        const sig = callee.decl,
          baseEnv = callee.env;
        // Arguments bind as at runtime; under a default, an argument whose type admits undefined
        // leaves the parameter unknown. The svg factories are a made-up node with no type.
        const args: StaticVal[] = [];
        const mayUnset = (v?: StaticVal) =>
          !!leaf(v) &&
          leaf(v)!.pos >= 0 &&
          unionOf(this.typeOf(leaf(v)!)).some(
            (t) => t.flags & (TF.Undefined | TF.Void | TF.Any | TF.Unknown | TF.TypeVariable)
          );
        for (const a of inner.arguments) {
          const v = ev(ts.isSpreadElement(a) ? a.expression : a) ?? { kind: 'expr', node: a, env };
          if (!ts.isSpreadElement(a)) args.push(v);
          else if (v.kind === 'arr') args.push(...v.items);
          else return { kind: 'expr', node: inner, env };
        }
        if (active.has(sig))
          rejectSource(
            DIAGNOSTIC_CODES.renderCycle,
            'view',
            inner,
            'Recursive helper call is unsupported.'
          );
        active.add(sig);
        try {
          const sub = new Map(baseEnv),
            fold = (x: ts.Expression): StaticVal =>
              this.evalStatic(x, sub, depth + 1, active) ?? { kind: 'expr', node: x, env: sub },
            names = (n: ts.BindingName): ts.Identifier[] =>
              ts.isIdentifier(n)
                ? [n]
                : n.elements.flatMap((e) => (ts.isBindingElement(e) ? names(e.name) : []));
          paramsOf(sig).forEach((p, i) => {
            // Parameters bind afresh: an unknown one hides another call's binding in the env.
            for (const id of names(p.name))
              sub.set(this.symOf(id)!, { kind: 'expr', node: id, env: new Map() });
            const ps = ts.isIdentifier(p.name) ? this.symOf(p.name) : undefined;
            // A missing argument is `undefined`.
            const v = p.dotDotDotToken
              ? { kind: 'arr' as const, items: args.slice(i), node: p.name }
              : (args[i] ?? { kind: 'value' as const, value: undefined, node: inner });
            if (ps && p.initializer && this.absent(v)) sub.set(ps, fold(p.initializer));
            else if (ps && v && !(p.initializer && mayUnset(v))) sub.set(ps, v);
          });
          if (ts.isBlock(body)) {
            for (const st of body.statements) {
              if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
                this.bindConstants(st, sub, fold);
              } else if (ts.isReturnStatement(st) && st.expression) {
                return fold(st.expression);
              } else if (!plain(st)) return undefined;
            }
            return undefined;
          }
          return fold(body);
        } finally {
          active.delete(sig);
        }
      }
    }
    return { kind: 'expr', node: inner, env };
  }

  bindConstants(
    st: ts.VariableStatement,
    env: StaticEnv,
    evaluate: (e: ts.Expression) => StaticVal
  ): void {
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer)
        fail('producer/decl', d, 'This declaration needs a direct identifier and initializer.');
      const sym = this.symOf(d.name);
      if (!sym) fail('producer/decl', d.name, 'The compiler cannot resolve this binding.');
      env.set(sym, evaluate(unwrap(d.initializer)));
    }
  }

  handleKindOf(type: ts.Type): string | undefined {
    const prop = this.checker
      .getPropertiesOfType(type)
      .find((item) => String(item.escapedName).startsWith('__@kind@'));
    const propType =
      prop && this.checker.getTypeOfSymbolAtLocation(prop, prop.valueDeclaration ?? this.entryFile);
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
    return this.internType(`rec:${fields.map((f) => `${f.name}:${f.type}`).join(',')}`, () => ({
      kind: 'record',
      fields,
      source,
    }));
  }
  internTextList(source: IR.SourceSpan): IR.DataRef {
    return this.internType('text-list', () => ({ kind: 'text-list', source }));
  }
  internNumberList(source: IR.SourceSpan): IR.DataRef {
    return this.internType('number-list', () => ({ kind: 'number-list', source }));
  }

  lowerObjectFields(
    type: ts.Type,
    node: ts.Node,
    skipName?: string,
    active?: Set<ts.Type>
  ): IR.DataField[] {
    return this.checker
      .getPropertiesOfType(type)
      .filter((prop) => prop.name !== skipName)
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((prop) => ({
        name: prop.name,
        type: this.lowerType(
          this.checker.getTypeOfSymbolAtLocation(prop, node),
          node,
          false,
          active
        ),
        source: this.spanOf(node),
      }));
  }

  lowerType(
    type: ts.Type,
    node: ts.Node,
    widen = false,
    active = new Set<ts.Type>()
  ): IR.ValueType {
    const ch = this.checker,
      sp = () => this.spanOf(node);
    const guardCycle = <T>(fn: () => T): T => {
      if (active.has(type))
        fail('producer/recursive-data', node, `Recursive data type ${ch.typeToString(type)}.`);
      active.add(type);
      try {
        return fn();
      } finally {
        active.delete(type);
      }
    };
    const bad = (what: string): never =>
      fail('producer/value-type', node, `${what} ${ch.typeToString(type)}.`);
    if (type.flags & (TF.Void | TF.Undefined)) return 'unit';
    if (
      type.flags & TF.Boolean ||
      (type.isUnion() &&
        type.types.length === 2 &&
        type.types.every((p) => p.flags & TF.BooleanLiteral))
    )
      return 'bool';
    if (type.flags & TF.BooleanLiteral) return widen ? 'bool' : bad('Restricted boolean');
    if (type.flags & TF.Number) return 'number';
    if (type.flags & TF.NumberLiteral) return widen ? 'number' : bad('Restricted number');
    if (type.flags & TF.String) return 'text';
    if (type.flags & TF.StringLiteral) {
      const v = (type as ts.StringLiteralType).value;
      return widen
        ? 'text'
        : this.internType(`lit:${v}`, () => ({ kind: 'text-literal', value: v, source: sp() }));
    }
    if (this.handleKindOf(type) === 'style-tokens') return 'tokens';
    if (ch.isArrayType(type)) {
      const elem = ch.getTypeArguments(type as ts.TypeReference)[0];
      if (elem && elem.flags & TF.String) return this.internTextList(sp());
      if (elem && elem.flags & TF.Number) return this.internNumberList(sp());
      return bad('Unsupported array');
    }
    if (type.isUnion()) {
      if (type.types.every((p) => p.flags & TF.NumberLiteral))
        return widen ? 'number' : bad('Restricted numeric union');
      if (type.types.every((p) => p.flags & TF.StringLike)) return 'text';
      if (type.types.length === 2 && type.types.every((p) => p.flags & TF.Object)) {
        const omitted = type.types.find((p) => {
          const k = p.getProperty('kind'),
            kt = k && ch.getTypeOfSymbolAtLocation(k, node);
          return p.getProperties().length === 1 && kt?.isStringLiteral() && kt.value === 'omitted';
        });
        const present = type.types.find((p) => p !== omitted),
          pk = present?.getProperty('kind'),
          pv = present?.getProperty('value');
        if (
          omitted &&
          present &&
          pk &&
          pv &&
          present.getProperties().length === 2 &&
          (ch.getTypeOfSymbolAtLocation(pk, node) as ts.StringLiteralType).value === 'present'
        ) {
          return guardCycle(() => {
            const inner = this.lowerType(
              ch.getTypeOfSymbolAtLocation(pv, node),
              node,
              false,
              active
            );
            return this.internType(`pres:${inner}`, () => ({
              kind: 'presence',
              value: inner,
              source: sp(),
            }));
          });
        }
      }
      if (
        type.types.every((p) => p.flags & (TF.Object | TF.Intersection) && !isAuthHandle(p, ch))
      ) {
        const disc = ch
          .getPropertiesOfType(type.types[0]!)
          .map((p) => p.name)
          .find((nm) => {
            const tags = new Set<string>();
            return type.types.every((arm) => {
              const p = arm.getProperty(nm),
                pt = p && ch.getTypeOfSymbolAtLocation(p, node);
              if (!pt?.isStringLiteral() || tags.has(pt.value)) return false;
              tags.add(pt.value);
              return true;
            });
          });
        if (disc) {
          return guardCycle(() => {
            const cases = type.types
              .map((arm) => {
                const tag = (
                  ch.getTypeOfSymbolAtLocation(arm.getProperty(disc)!, node) as ts.StringLiteralType
                ).value;
                return {
                  tag,
                  payload: this.internRecord(this.lowerObjectFields(arm, node, disc, active), sp()),
                  source: sp(),
                };
              })
              .sort((a, b) => (a.tag < b.tag ? -1 : 1));
            return this.internType(
              `tag:${disc}:${cases.map((c) => `${c.tag}=${c.payload}`).join('|')}`,
              () => ({ kind: 'tagged', discriminant: disc, cases, source: sp() })
            );
          });
        }
      }
      return bad('Unsupported union');
    }
    if (
      type.flags & (TF.Object | TF.Intersection) &&
      !isAuthHandle(type, ch) &&
      type.getCallSignatures().length === 0
    ) {
      return guardCycle(() =>
        this.internRecord(this.lowerObjectFields(type, node, undefined, active), sp())
      );
    }
    return bad('Unsupported type');
  }

  lowerTypeArg(call: ts.CallExpression, index: number, fallback: () => IR.ValueType): IR.ValueType {
    const arg = call.typeArguments?.[index];
    return arg ? this.lowerType(this.checker.getTypeFromTypeNode(arg), call) : fallback();
  }
  exprType(expr: ts.Expression, expected?: IR.ValueType): IR.ValueType {
    const type = this.typeOf(expr);
    return expected && type.flags & (TF.NumberLiteral | TF.BooleanLiteral | TF.StringLiteral)
      ? expected
      : this.lowerType(type, expr, true);
  }

  madeOf<K extends Made['kind']>(
    v: unknown,
    kinds: readonly K[],
    at: ts.Node,
    code: string,
    msg: string
  ): Extract<Made, { kind: K }> {
    const m = this.made.get(v as object);
    return m && (kinds as readonly string[]).includes(m.kind)
      ? (m as Extract<Made, { kind: K }>)
      : fail(code, at, msg);
  }

  once<T>(m: Made, list: T[], f: () => T): T {
    if (!this.lowered.has(m)) {
      const x = f();
      list.push(x);
      this.lowered.set(m, x);
    }
    return this.lowered.get(m) as T;
  }

  ctxKeyOf(v: unknown, at: ts.Node): IR.ContextKeyIR {
    const m = this.madeOf(v, ['key'], at, 'producer/context-key', 'Expected createContextKey.');
    return this.once(m, this.keys, () => {
      const call = m.site,
        vt = this.lowerTypeArg(call, 0, () => 'text'),
        debugName = typeof m.name === 'string' ? m.name : `ctx_${++this.globalSeq}`,
        exportName = this.exportNameOf(call);
      return {
        binding: {
          id: this.declare(`ctxk:${this.keys.length}`, call),
          name: this.ownerName(call)?.text ?? debugName,
          type: vt,
          source: this.spanOf(call),
        },
        debugName,
        ...(exportName ? { exportName } : {}),
      };
    });
  }

  externOf(v: unknown, at: ts.Node): IR.ExternIR {
    const m = this.madeOf(
      v,
      ['extern', 'delay'],
      at,
      'producer/extern',
      'Expected declareExtern or delay.'
    );
    return this.once(m, this.externs, (): IR.ExternIR => {
      if (m.kind === 'delay') {
        const source = this.spanOf(at);
        const okPayload = this.internRecord([{ name: 'value', type: 'number', source }], source);
        const errLit = this.internType('lit:invalid-duration', () => ({
          kind: 'text-literal',
          value: 'invalid-duration',
          source,
        }));
        const errPayload = this.internRecord([{ name: 'error', type: errLit, source }], source);
        const resType = this.internType(`tag:kind:err=${errPayload}|ok=${okPayload}`, () => ({
          kind: 'tagged',
          discriminant: 'kind',
          cases: [
            { tag: 'err', payload: errPayload, source },
            { tag: 'ok', payload: okPayload, source },
          ],
          source,
        }));
        return {
          intrinsic: 'delay',
          binding: { id: `ext:${this.externs.length}`, name: 'delay', type: resType, source },
          name: 'delay',
          params: [{ id: 'ms', name: 'milliseconds', type: 'number', source }],
          effect: 'after-state-commit',
          lifetime: 'task',
          async: true,
          targets: [...PROTO_TARGETS],
        };
      }
      const call = m.site,
        name = pick(m.decl, 'name'),
        targets = pick(m.decl, 'targets');
      if (
        !Array.isArray(targets) ||
        !targets.length ||
        !targets.every((t): t is IR.ProtoTarget => PROTO_TARGETS.includes(t))
      )
        fail('producer/extern', call, 'Every extern target must name a supported compiler target.');
      if (
        pick(m.decl, 'effect') !== 'after-state-commit' ||
        pick(m.decl, 'lifetime') !== 'task' ||
        pick(m.decl, 'async') !== true
      )
        fail(
          'producer/extern',
          call,
          'An awaited extern must be asynchronous and owned by a task after state commit.'
        );
      const [args, result] = call.typeArguments ?? [];
      if (!args || !ts.isTupleTypeNode(args) || !result)
        fail('producer/extern', call, 'An extern needs explicit tuple and result types.');
      if (typeof name !== 'string') fail('producer/extern', call, 'declareExtern requires name.');
      const params: IR.Binding[] = args.elements.map((el, i) => ({
        id: `p${i}`,
        name: ts.isNamedTupleMember(el) ? el.name.text : `arg${i}`,
        type: this.lowerType(
          this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el),
          el
        ),
        source: this.spanOf(el),
      }));
      const id0 = ts.isIdentifier(at) ? at.text : `ext_${this.externs.length}`,
        id = this.externs.some((e) => e.binding.id === id0) ? `${id0}_${this.externs.length}` : id0;
      return {
        binding: {
          id,
          name: id,
          type: this.lowerType(this.checker.getTypeFromTypeNode(result), call),
          source: this.spanOf(call),
        },
        name,
        params,
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets,
      };
    });
  }

  familyOf(v: unknown, at: ts.Node): IR.AnatomyFamilyIR {
    const m = this.madeOf(v, ['family'], at, 'producer/anatomy', 'Expected createAnatomyFamily.');
    return this.once(m, this.families, () => {
      const call = m.site,
        debugName = typeof m.name === 'string' ? m.name : `fam_${this.families.length}`,
        scalar = new Map<unknown, IR.ValueType>([
          ['boolean', 'bool'],
          ['number', 'number'],
          ['string', 'text'],
        ]),
        rolesV = pick(m.spec, 'roles'),
        cardinalityV = pick(m.spec, 'cardinality'),
        relationsV = pick(m.spec, 'relations');
      this.dataOf(rolesV, 'The roles', call);
      const cardinalities = this.dataOf(cardinalityV, 'The anatomy cardinality', call);
      const relationData = this.dataOf(relationsV, 'The anatomy relations', call);
      const readCardinality = (
        role: string,
        roleAt: ts.Node
      ): IR.AnatomyCardinalityIR | undefined => {
        const raw = pick(cardinalities, role);
        if (raw === undefined) return undefined;
        const min = pick(raw, 'min');
        const max = pick(raw, 'max');
        if (typeof min !== 'number' || (typeof max !== 'number' && max !== '*')) {
          rejectSource(
            DIAGNOSTIC_CODES.anatomyCardinality,
            'anatomy',
            roleAt,
            `Anatomy role ${role} cardinality requires numeric min and numeric or '*' max.`
          );
        }
        if (
          !Number.isInteger(min) ||
          min < 0 ||
          (typeof max === 'number' && (!Number.isInteger(max) || max < min))
        ) {
          rejectSource(
            DIAGNOSTIC_CODES.anatomyCardinality,
            'anatomy',
            roleAt,
            `Anatomy role ${role} cardinality must satisfy integer 0 <= min <= max.`
          );
        }
        return { min, max, source: this.spanOf(roleAt) };
      };
      const relations: IR.AnatomyRelationIR[] = Array.isArray(relationData)
        ? relationData.map((relation) => {
            const relationAt = call;
            const kind = pick(relation, 'kind');
            const parent = pick(relation, 'parent');
            const child = pick(relation, 'child');
            if (kind !== 'contains' || typeof parent !== 'string' || typeof child !== 'string') {
              rejectSource(
                DIAGNOSTIC_CODES.anatomyRelation,
                'anatomy',
                relationAt,
                'Anatomy relations require kind "contains" and string parent/child roles.'
              );
            }
            if (typeof parent === 'string' && typeof child === 'string') {
              const roleTable =
                rolesV !== null && typeof rolesV === 'object' && !Array.isArray(rolesV)
                  ? (rolesV as Record<string, unknown>)
                  : undefined;
              if (
                roleTable &&
                (!Object.hasOwn(roleTable, parent) || !Object.hasOwn(roleTable, child))
              ) {
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyRelation,
                  'anatomy',
                  relationAt,
                  'Anatomy relation endpoints must reference declared roles.'
                );
              }
            }
            return { kind, parent, child, source: this.spanOf(relationAt) };
          })
        : [];
      const roles: IR.AnatomyRole[] = Object.entries(rolesV ?? {}).map(([name, ro]) => {
        const roleAt = this.at(rolesV, name, call);
        const cardinality = readCardinality(name, roleAt);
        const part = <T>(k: string, f: (d: unknown, s: (x: unknown) => IR.ValueType) => T) =>
          Object.entries(pick(ro, k) ?? {}).map(([n, d]) => {
            const pAt = this.at(pick(ro, k), n, call);
            return {
              name: n,
              ...f(
                d,
                (x) =>
                  scalar.get(x) ?? fail('producer/anatomy', pAt, `Role ${name} needs part scalars.`)
              ),
              source: this.spanOf(pAt),
            };
          });
        return {
          name,
          states: part('states', (d, s) => ({ type: s(d) })),
          actions: part('actions', (d, s) => ({ params: [d].flat().map(s) })),
          focusSelf: !!pick(ro, 'focusSelf'),
          ...(cardinality ? { cardinality } : {}),
          source: this.spanOf(this.at(rolesV, name, call)),
        };
      });
      return {
        id: this.declare(`fam:${this.families.length}`, call),
        debugName,
        roles,
        ...(relationsV !== undefined ? { relations } : {}),
        source: this.spanOf(call),
      };
    });
  }

  refOf(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      return sym && (bound?.get(sym) ?? comp.env.get(sym));
    }
    const key = ts.isPropertyAccessExpression(inner)
      ? inner.name.text
      : ts.isElementAccessExpression(inner)
        ? (readString(inner.argumentExpression) ?? readNumber(inner.argumentExpression)?.toString())
        : undefined;
    const base =
      key === undefined
        ? undefined
        : this.refOf(comp, (inner as ts.PropertyAccessExpression).expression, bound);
    return base?.kind === 'value' &&
      base.value !== null &&
      (typeof base.value === 'object' || typeof base.value === 'function')
      ? this.asHandle((base.value as Record<string, unknown>)[key!])
      : undefined;
  }
  lookupHandle(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? undefined : h;
  }
  valueAt(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): unknown {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? h.value : undefined;
  }
  litOf(v: unknown, expected?: IR.ValueType): { expr: IR.Expr; type: IR.ValueType } | undefined {
    const value = literal(v);
    return (
      value && {
        expr: { kind: 'lit', value },
        type:
          value.kind === 'numbers'
            ? this.internNumberList(this.spanOf(this.entryFile))
            : value.kind === 'texts'
              ? this.internTextList(this.spanOf(this.entryFile))
              : value.kind !== 'text'
                ? value.kind
                : expected && lookupDataType(this.types, expected)?.kind === 'text-literal'
                  ? expected
                  : 'text',
      }
    );
  }

  withEnv<T>(env: StaticEnv | undefined, f: () => T): T {
    const saved = this.staticEnv;
    if (env) this.staticEnv = env;
    try {
      return f();
    } finally {
      this.staticEnv = saved;
    }
  }

  lowerBehavior(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    fn: ts.FunctionLikeDeclaration,
    retType: IR.ValueType,
    opts: BehaviorOptions = {}
  ): IR.Behavior {
    const body = fn.body ?? fail('producer/function', fn, 'A lowered function must have a body.');
    return this.lowerBody(
      comp,
      id,
      name,
      phase,
      { body, parameters: paramsOf(fn), at: fn },
      retType,
      opts
    );
  }

  lowerBody(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    source: BehaviorSource,
    retType: IR.ValueType,
    opts: BehaviorOptions = {}
  ): IR.Behavior {
    // A function setup made reads its own captures first: two closures of one helper differ in them.
    if (opts.env)
      return this.withEnv(new Map([...this.staticEnv, ...opts.env]), () =>
        this.lowerBody(comp, id, name, phase, source, retType, { ...opts, env: undefined })
      );
    const deps = new Set<string>(),
      params: IR.Binding[] = [];
    const locals = new Map<
      ts.Symbol,
      {
        id: string;
        type: IR.ValueType;
        discAlias?: { srcId: string; srcType: IR.ValueType; disc: string };
      }
    >();
    const ctxSyms = new Set<ts.Symbol>(opts.ctxSyms),
      bound = new Map<ts.Symbol, HandleValue>(opts.bound);

    for (const param of source.parameters) {
      if (!ts.isIdentifier(param.name))
        fail('producer/param', param, 'Destructured parameter unsupported.');
      const sym = this.symOf(param.name);
      if (!sym) fail('producer/param', param, 'The compiler cannot resolve this parameter.');
      const pt = this.typeOf(param);
      if (ctxSyms.has(sym)) continue;
      if (bound.has(sym)) continue;
      const vt = opts.argTypes?.[params.length] ?? this.lowerType(pt, param);
      const binding: IR.Binding = {
        id: `p_${params.length}_${param.name.text}`,
        name: param.name.text,
        type: vt,
        source: this.spanOf(param),
      };
      params.push(binding);
      locals.set(sym, { id: binding.id, type: vt });
    }

    const typed = (expr: IR.Expr, type: IR.ValueType) => ({ expr, type }),
      isCtx = (n?: ts.Node) => !!n && ts.isIdentifier(n) && ctxSyms.has(this.symOf(n)!);
    const roleOf = (dt: { family: string; role: string }) =>
      this.families.find((f) => f.id === dt.family)?.roles.find((r) => r.name === dt.role);
    const text = (value: string): IR.Expr => ({ kind: 'lit', value: { kind: 'text', value } });
    const isDisc = (dt: IR.DataType | undefined, k: string) =>
      (dt?.kind === 'tagged' && dt.discriminant === k) || (dt?.kind === 'presence' && k === 'kind');
    const effectful = (at: ts.Node) =>
      (phase === 'pure' || phase === 'init') &&
      fail('producer/effectful-result', at, 'Effectful helper cannot return a value.');
    const add = (h: IR.Behavior) => {
      comp.behaviors.push(h);
      h.dependencies.forEach((d) => deps.add(d));
    };
    const evaluatedCall = (
      hint: string,
      name: string,
      at: ts.Expression,
      type: IR.ValueType,
      evaluated: readonly { node: ts.Expression; expr: IR.Expr; type: IR.ValueType }[],
      construct: (value: (index: number) => IR.Expr) => IR.Expr
    ) => {
      // Call operands preserve source evaluation even when the result projects some of them away.
      const helperId = comp.nextId(hint);
      const arguments_ = evaluated.map(
        (value, index): IR.Binding => ({
          id: `${helperId}:value:${index}`,
          name: `value_${index}`,
          type: value.type,
          source: this.spanOf(value.node),
        })
      );
      add({
        binding: { id: helperId, name, type, source: this.spanOf(at) },
        phase: 'pure',
        params: arguments_,
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: construct((index) => ({ kind: 'ref', id: arguments_[index]!.id })),
            source: this.spanOf(at),
          },
        ],
      });
      return typed(
        { kind: 'call', fn: helperId, args: evaluated.map((value) => value.expr) },
        type
      );
    };
    const cancel = (at: ts.Node) =>
      rejectSource(
        DIAGNOSTIC_CODES.anatomyCancel,
        'anatomy',
        at,
        'Cannot cancel anatomy subscription outside setup.'
      );
    const lowerStatic = (v: Extract<StaticVal, { kind: 'expr' }>, expected?: IR.ValueType) =>
      this.withEnv(v.env, () => lowerExpr(v.node, expected));
    // Knowing the selected value does not imply its lookup can be erased. In
    // particular a function returning a constant key can still read the clock
    // or fail before any of the selected helper's arguments are evaluated.
    const requireStableRead = (raw: ts.Expression): void => {
      const node = unwrap(raw);
      if (
        ts.isIdentifier(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isStringLiteralLike(node) ||
        readNumber(node) !== undefined
      )
        return;
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        requireStableRead(node.expression);
        if (ts.isElementAccessExpression(node)) requireStableRead(node.argumentExpression);
        return;
      }
      fail(
        'producer/runtime-reference',
        node,
        'This lookup would discard runtime evaluation. Bind the computation before the lookup.'
      );
    };
    const staticName = (
      node: ts.Expression | undefined,
      key: string,
      at: ts.Node,
      message: string
    ): string => {
      const value = node && this.staticString(node);
      if (value === undefined) fail(key, at, message);
      const lowered = lowerExpr(node!, 'text').expr;
      // These IR fields carry a fixed name, not an expression evaluated at the call/case site.
      // A local reference has already evaluated its initializer; other computations cannot be erased.
      if (lowered.kind !== 'lit' && lowered.kind !== 'ref')
        fail(key, node!, `${message} Use a literal or an already evaluated constant.`);
      return value;
    };
    const lowerExpr = (
      raw: ts.Expression,
      expected?: IR.ValueType
    ): { expr: IR.Expr; type: IR.ValueType } => {
      const expr = unwrap(raw);
      const cap = (cap: string, op: string, args: IR.Expr[], type: IR.ValueType) =>
        typed({ kind: 'capOp', cap, op, args, source: this.spanOf(expr) }, type);
      if (expr.kind === SK.TrueKeyword || expr.kind === SK.FalseKeyword)
        return this.litOf(expr.kind === SK.TrueKeyword)!;
      if (ts.isNumericLiteral(expr)) return this.litOf(Number(expr.text))!;
      if (ts.isStringLiteralLike(expr)) return this.litOf(expr.text, expected)!;
      if (ts.isPrefixUnaryExpression(expr)) {
        if (expr.operator === SK.ExclamationToken)
          return typed(
            { kind: 'unary', op: 'not', value: lowerExpr(expr.operand, 'bool').expr },
            'bool'
          );
        if (expr.operator === SK.MinusToken) {
          const num = readNumber(expr);
          return num !== undefined
            ? this.litOf(num)!
            : typed(
                { kind: 'unary', op: 'neg', value: lowerExpr(expr.operand, 'number').expr },
                'number'
              );
        }
        if (expr.operator === SK.PlusToken) return lowerExpr(expr.operand, 'number');
      }
      if (ts.isIdentifier(expr)) {
        const sym = this.symOf(expr);
        if (sym) {
          const local = locals.get(sym);
          if (local) return typed({ kind: 'ref', id: local.id }, local.type);
          const lit = this.litOf(this.valueAt(comp, expr, bound), expected);
          if (lit) return lit;
          const sv = this.staticEnv.get(sym);
          if (sv?.kind === 'value')
            return (
              this.litOf(sv.value, expected) ??
              fail('producer/value', expr, `The compiler cannot lower captured value ${expr.text}.`)
            );
          if (sv?.kind === 'expr') return lowerStatic(sv, expected);
          const decl = sym.valueDeclaration;
          if (
            decl &&
            ts.isVariableDeclaration(decl) &&
            decl.initializer &&
            ts.isVariableDeclarationList(decl.parent) &&
            decl.parent.flags & ts.NodeFlags.Const
          )
            return lowerExpr(decl.initializer, expected);
        }
        if (
          (sym?.name === 'NaN' || sym?.name === 'Infinity') &&
          isCanonicalTsPath(sym.valueDeclaration?.getSourceFile().fileName ?? '', PRELUDE_PATH)
        )
          return this.litOf(sym.name === 'NaN' ? NaN : Infinity)!;
        if (expr.text === 'undefined' && expected === 'unit')
          return typed({ kind: 'lit', value: { kind: 'unit' } }, 'unit');
        fail('producer/identifier', expr, `Unresolved ${expr.text}.`);
      }
      if (ts.isBinaryExpression(expr)) {
        const op =
          BIN_OPS[expr.operatorToken.kind] ??
          fail('producer/expr', expr, 'Unsupported binary operator.');
        const left = lowerExpr(expr.left),
          right = lowerExpr(expr.right);
        const fop: IR.BinOp =
          op === 'add' && (left.type === 'text' || right.type === 'text') ? 'concat' : op;
        return typed(
          {
            kind: 'bin',
            op: fop,
            left: left.expr,
            right: right.expr,
            ...(op === 'eq' || op === 'neq' ? { operandType: left.type } : {}),
          },
          /^(eq|neq|lt|lte|gt|gte|and|or)$/.test(fop)
            ? 'bool'
            : fop === 'concat'
              ? 'text'
              : 'number'
        );
      }
      if (ts.isConditionalExpression(expr)) {
        const test = lowerExpr(expr.condition, 'bool'),
          tVal = lowerExpr(expr.whenTrue, expected),
          fVal = lowerExpr(expr.whenFalse, expected ?? tVal.type);
        return typed(
          { kind: 'cond', test: test.expr, then: tVal.expr, else: fVal.expr },
          expected ?? tVal.type
        );
      }
      if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) {
        let root = unwrap(expr.expression);
        while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root))
          root = unwrap(root.expression);
        // Runtime locals already hold the evaluated object. A static projection would read its initializer again.
        if (ts.isIdentifier(root) && !locals.has(this.symOf(root)!)) {
          requireStableRead(expr);
          const lit = this.litOf(this.valueAt(comp, expr, bound), expected);
          if (lit) return lit;
          const stv = this.evalStatic(expr, this.staticEnv);
          if (stv?.kind === 'value')
            return (
              this.litOf(stv.value, expected) ??
              fail('producer/value', expr, 'The compiler cannot lower this captured value.')
            );
          if (stv?.kind === 'expr' && stv.node !== expr) return lowerStatic(stv, expected);
        }
        if (ts.isElementAccessExpression(expr))
          fail('producer/element-access', expr, 'Only statically indexed arrays are supported.');
        const base = lowerExpr(expr.expression),
          dt = lookupDataType(this.types, base.type);
        if (dt?.kind === 'parts' && expr.name.text === 'length')
          return cap('anatomy', 'length', [base.expr], 'number');
        if (isDisc(dt, expr.name.text))
          return typed({ kind: 'tag', value: base.expr, discriminant: expr.name.text }, 'text');
        return typed(
          { kind: 'field', value: base.expr, field: expr.name.text },
          (dt?.kind === 'record'
            ? dt.fields.find((f) => f.name === expr.name.text)?.type
            : undefined) ?? this.exprType(expr, expected)
        );
      }
      if (ts.isObjectLiteralExpression(expr)) {
        const vt = expected ?? this.lowerType(this.typeOf(expr), expr),
          dt = lookupDataType(this.types, vt);
        const entries = expr.properties.flatMap((property) => {
          // A literal empty spread evaluates no keys or values. Other spreads need their own lowering.
          if (ts.isSpreadAssignment(property)) {
            const value = unwrap(property.expression);
            if (ts.isObjectLiteralExpression(value) && value.properties.length === 0) return [];
          }
          if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
            fail(
              'producer/object',
              property,
              'The compiler cannot read this entry of a data literal.'
            );
          const name = this.keyOf(property.name);
          if (name === undefined)
            fail(
              'producer/object',
              property,
              'The compiler cannot read this entry of a data literal.'
            );
          return [
            {
              name,
              value: ts.isPropertyAssignment(property) ? property.initializer : property.name,
              key: ts.isComputedPropertyName(property.name) ? property.name.expression : undefined,
            },
          ];
        });
        const last = new Map(entries.map((entry) => [entry.name, entry]));
        const field = (name: string) =>
          last.get(name) ?? fail('producer/object', expr, `The data literal has no ${name}.`);
        let discriminant: string | undefined,
          tag: string | undefined,
          payloadType: IR.DataRef | undefined,
          declared: readonly IR.DataField[];
        if (dt?.kind === 'presence') {
          discriminant = 'kind';
          tag = this.staticString(field(discriminant).value);
          if (tag !== 'omitted' && tag !== 'present')
            fail('producer/object', expr, 'The data literal tag is not known at compile time.');
          declared =
            tag === 'present' ? [{ name: 'value', type: dt.value, source: this.spanOf(expr) }] : [];
        } else if (dt?.kind === 'tagged') {
          discriminant = dt.discriminant;
          tag = this.staticString(field(discriminant).value);
          const arm = dt.cases.find((item) => item.tag === tag);
          if (!arm)
            fail('producer/object', expr, 'The data literal tag is not known at compile time.');
          payloadType = arm.payload;
          const payload = lookupDataType(this.types, payloadType);
          if (payload?.kind !== 'record')
            fail('producer/object', expr, 'Unsupported tagged payload.');
          declared = payload.fields;
        } else if (dt?.kind === 'record') declared = dt.fields;
        else fail('producer/object', expr, 'Unsupported object literal.');
        const fieldTypes = new Map(declared.map((item) => [item.name, item.type]));
        for (const item of declared) field(item.name);
        const evaluated: { node: ts.Expression; expr: IR.Expr; type: IR.ValueType }[] = [];
        const values = new Map<string, number>();
        const evaluate = (node: ts.Expression, type?: IR.ValueType): number => {
          const value = lowerExpr(node, type);
          return evaluated.push({ node, ...value }) - 1;
        };
        // Type projection and last-key selection happen only after every original key/value is lowered.
        for (const entry of entries) {
          if (entry.key) evaluate(entry.key);
          const retained = last.get(entry.name) === entry;
          const index = evaluate(
            entry.value,
            retained
              ? (fieldTypes.get(entry.name) ?? (entry.name === discriminant ? 'text' : undefined))
              : undefined
          );
          if (retained && fieldTypes.has(entry.name)) values.set(entry.name, index);
        }
        const construct = (value: (index: number) => IR.Expr): IR.Expr => {
          const fields = [...values].map(([name, index]) => ({ name, value: value(index) }));
          if (dt.kind === 'record') return { kind: 'record', type: vt as IR.DataRef, fields };
          return {
            kind: 'tagged',
            type: vt as IR.DataRef,
            tag: tag!,
            payload:
              dt.kind === 'presence'
                ? tag === 'omitted'
                  ? this.litOf(false)!.expr
                  : value(values.get('value')!)
                : { kind: 'record', type: payloadType!, fields },
          };
        };
        const selected = new Set(values.values());
        if (!evaluated.some((value, index) => !selected.has(index) && value.expr.kind !== 'lit'))
          return typed(
            construct((index) => evaluated[index]!.expr),
            vt
          );
        return evaluatedCall('object_value', 'objectValue', expr, vt, evaluated, construct);
      }
      if (ts.isArrayLiteralExpression(expr)) {
        const expectedKind = expected ? lookupDataType(this.types, expected)?.kind : undefined;
        const elemType = this.checker.getTypeAtLocation(expr);
        const elemArg = this.checker.isArrayType(elemType)
          ? this.checker.getTypeArguments(elemType as ts.TypeReference)[0]
          : undefined;
        const isNumberList =
          expectedKind === 'number-list' ||
          (expectedKind !== 'text-list' &&
            ((elemArg !== undefined && Boolean(elemArg.flags & TF.NumberLike)) ||
              (expr.elements.length > 0 &&
                Boolean(this.checker.getTypeAtLocation(expr.elements[0]!).flags & TF.NumberLike))));
        const type = isNumberList
          ? this.internNumberList(this.spanOf(expr))
          : this.internTextList(this.spanOf(expr));
        const itemType = isNumberList ? 'number' : 'text';
        return typed(
          {
            kind: 'list',
            items: expr.elements.map((x) => lowerExpr(x as ts.Expression, itemType).expr),
            type,
          },
          type
        );
      }
      if (ts.isCallExpression(expr)) {
        const builtIn = this.authName(expr.expression);
        if (builtIn === 'tw') {
          const evaluated = expr.arguments.map((node) => ({ node, ...lowerExpr(node, 'text') }));
          const result: IR.Expr = {
            kind: 'lit',
            value: {
              kind: 'tokens',
              values: twTokens(
                expr.arguments.map(
                  (node) =>
                    this.staticString(node) ??
                    fail('producer/static', expr, 'Style tokens are not known at compile time.')
                )
              ),
            },
          };
          return evaluated.every((value) => value.expr.kind === 'lit')
            ? typed(result, 'tokens')
            : evaluatedCall('tokens_value', 'tokensValue', expr, 'tokens', evaluated, () => result);
        }
        if (builtIn === 'equals') {
          checkArguments(expr, 2);
          const left = lowerExpr(expr.arguments[0]!),
            right = lowerExpr(expr.arguments[1]!, left.type);
          return typed(
            { kind: 'bin', op: 'eq', left: left.expr, right: right.expr, operandType: left.type },
            'bool'
          );
        }
        const member = calledMember(expr);
        if (member) {
          const recv = unwrap(member.expression),
            method = member.name.text;
          if (this.authName(recv) === 'text' && (method === 'fold' || method === 'contains'))
            return cap(
              'text',
              method,
              expr.arguments.map((a) => lowerExpr(a, 'text').expr),
              method === 'contains' ? 'bool' : 'text'
            );
          const anat =
            ts.isPropertyAccessExpression(recv) && recv.name.text === 'order'
              ? unwrap(recv.expression)
              : undefined;
          const anatRoot =
            anat && ts.isPropertyAccessExpression(anat) && anat.name.text === 'anatomy'
              ? unwrap(anat.expression)
              : undefined;
          if (isCtx(anatRoot)) {
            if (
              method !== 'partsOf' &&
              method !== 'indexOfSelf' &&
              method !== 'idOfSelf' &&
              method !== 'tableCell'
            ) {
              rejectSource(
                DIAGNOSTIC_CODES.anatomyMethod,
                'anatomy',
                expr,
                `Unsupported anatomy order method ${method}.`
              );
            }
            checkArguments(expr, method === 'tableCell' ? 3 : method === 'partsOf' ? 2 : 1);
            const fam = this.familyOf(
              this.valueAt(comp, expr.arguments[0]!, bound),
              expr.arguments[0]!
            );
            if (
              !comp.capabilities.some(
                (c) =>
                  c.kind === 'anatomy' &&
                  c.meta?.family === fam.id &&
                  typeof c.meta?.role === 'string'
              )
            ) {
              rejectSource(
                DIAGNOSTIC_CODES.anatomyScope,
                'anatomy',
                expr,
                `Component must claim ${fam.debugName} before accessing anatomy order.`
              );
            }
            if (method === 'partsOf') {
              const role = staticName(
                expr.arguments[1],
                'producer/anatomy',
                expr,
                'Anatomy role must be known at compile time.'
              );
              if (!fam.roles.some((item) => item.name === role))
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyRole,
                  'anatomy',
                  expr,
                  `Unknown anatomy role ${role}.`
                );
              return cap(
                'anatomy',
                'partsOf',
                [text(fam.id), text(role)],
                this.internType(`parts:${fam.id}:${role}`, () => ({
                  kind: 'parts',
                  family: fam.id,
                  role,
                  source: this.spanOf(expr),
                }))
              );
            }
            if (method === 'indexOfSelf') {
              return cap('anatomy', 'indexOfSelf', [text(fam.id)], 'number');
            }
            if (method === 'idOfSelf') {
              return cap('anatomy', 'idOfSelf', [text(fam.id)], 'text');
            }
            const optNode = unwrap(expr.arguments[1]!);
            const allowedTableOptions = new Set([
              'rowRole',
              'cellRole',
              'rowIdState',
              'rowSpanState',
              'columnSpanState',
            ]);
            const tableOpts: Record<string, string> = {};
            if (ts.isObjectLiteralExpression(optNode)) {
              for (const prop of optNode.properties) {
                if (!ts.isPropertyAssignment(prop))
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyTable,
                    'anatomy',
                    prop,
                    'tableCell options must be static key-value properties.'
                  );
                const key = staticPropertyName(prop.name);
                if (!key || !allowedTableOptions.has(key))
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyTable,
                    'anatomy',
                    prop,
                    `Unknown tableCell option ${key ?? ''}.`
                  );
                tableOpts[key] = staticName(
                  prop.initializer,
                  'producer/anatomy',
                  prop.initializer,
                  `tableCell.${key} must be known at compile time.`
                );
              }
            } else {
              const staticObj = this.valueAt(comp, optNode, bound);
              if (!staticObj || typeof staticObj !== 'object' || Array.isArray(staticObj))
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyTable,
                  'anatomy',
                  optNode,
                  'tableCell options must be known at compile time.'
                );
              for (const [key, val] of Object.entries(staticObj as Record<string, unknown>)) {
                if (!allowedTableOptions.has(key))
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyTable,
                    'anatomy',
                    optNode,
                    `Unknown tableCell option ${key}.`
                  );
                if (val === undefined) continue;
                if (typeof val !== 'string')
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyTable,
                    'anatomy',
                    optNode,
                    `tableCell.${key} must be a static string.`
                  );
                tableOpts[key] = val;
              }
            }
            const { rowRole, cellRole, rowIdState, rowSpanState, columnSpanState } = tableOpts;
            if (!rowRole || !cellRole || !rowIdState)
              rejectSource(
                DIAGNOSTIC_CODES.anatomyTable,
                'anatomy',
                optNode,
                'tableCell requires rowRole, cellRole, and rowIdState.'
              );
            if (!fam.roles.some((item) => item.name === rowRole))
              rejectSource(
                DIAGNOSTIC_CODES.anatomyRole,
                'anatomy',
                expr,
                `Unknown anatomy role ${rowRole}.`
              );
            const cellSpec = fam.roles.find((item) => item.name === cellRole);
            if (!cellSpec)
              rejectSource(
                DIAGNOSTIC_CODES.anatomyRole,
                'anatomy',
                expr,
                `Unknown anatomy role ${cellRole}.`
              );
            const rowIdSpec = cellSpec.states.find((s) => s.name === rowIdState);
            if (!rowIdSpec || rowIdSpec.type !== 'text')
              rejectSource(
                DIAGNOSTIC_CODES.anatomyState,
                'anatomy',
                expr,
                `tableCell rowIdState ${rowIdState} must be a string state on ${cellRole}.`
              );
            if (rowSpanState) {
              const spec = cellSpec.states.find((s) => s.name === rowSpanState);
              if (!spec || spec.type !== 'number')
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyState,
                  'anatomy',
                  expr,
                  `tableCell rowSpanState ${rowSpanState} must be a number state on ${cellRole}.`
                );
            }
            if (columnSpanState) {
              const spec = cellSpec.states.find((s) => s.name === columnSpanState);
              if (!spec || spec.type !== 'number')
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyState,
                  'anatomy',
                  expr,
                  `tableCell columnSpanState ${columnSpanState} must be a number state on ${cellRole}.`
                );
            }
            const cellIdx = lowerExpr(expr.arguments[2]!, 'number');
            const span = this.spanOf(expr);
            const tableType = this.internRecord(
              [
                { name: 'columnCount', type: 'number', source: span },
                { name: 'columnIndex', type: 'number', source: span },
                { name: 'columnSpan', type: 'number', source: span },
                { name: 'rowCount', type: 'number', source: span },
                { name: 'rowIndex', type: 'number', source: span },
                { name: 'rowSpan', type: 'number', source: span },
                { name: 'valid', type: 'bool', source: span },
              ],
              span
            );
            return cap(
              'anatomy',
              'tableCell',
              [
                text(fam.id),
                text(rowRole),
                text(cellRole),
                text(rowIdState),
                text(rowSpanState ?? ''),
                text(columnSpanState ?? ''),
                cellIdx.expr,
              ],
              tableType
            );
          }
          if (isCtx(recv)) {
            if (method === 'get') {
              checkArguments(expr, 1);
              const handle = this.lookupHandle(comp, expr.arguments[0]!, bound);
              if (handle) {
                if (reads(handle)) {
                  deps.add(handle.id);
                  return typed({ kind: handle.kind, id: handle.id }, handle.type);
                }
              }
            }
            if (method === 'now') {
              checkArguments(expr, 0);
              effectful(expr);
              return cap('clock', 'now', [], 'number');
            }
          }
          if (!isCtx(recv)) {
            const base = lowerExpr(recv),
              dt = lookupDataType(this.types, base.type);
            if (dt?.kind === 'parts') {
              const rSpec = roleOf(dt);
              if (method === 'where' || method === 'indexOfState') {
                checkArguments(expr, 2);
                const stName = staticName(
                  expr.arguments[0],
                  'producer/anatomy',
                  expr,
                  'Anatomy state name must be known at compile time.'
                );
                const stType = rSpec?.states.find((s) => s.name === stName)?.type;
                if (!stType)
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyState,
                    'anatomy',
                    expr,
                    `Unknown anatomy state ${stName}.`
                  );
                const val = lowerExpr(expr.arguments[1]!, stType);
                return cap(
                  'anatomy',
                  method,
                  [base.expr, text(stName), val.expr],
                  method === 'where' ? base.type : 'number'
                );
              }
              if (method === 'at') {
                checkArguments(expr, 1);
                const idx = lowerExpr(expr.arguments[0]!, 'number');
                return cap(
                  'anatomy',
                  'at',
                  [base.expr, idx.expr],
                  this.internType(`part:${dt.family}:${dt.role}`, () => ({
                    kind: 'part',
                    family: dt.family,
                    role: dt.role,
                    source: this.spanOf(expr),
                  }))
                );
              }
              if (method === 'indexOfId') {
                checkArguments(expr, 1);
                const idExpr = lowerExpr(expr.arguments[0]!, 'text');
                return cap('anatomy', 'indexOfId', [base.expr, idExpr.expr], 'number');
              }
              if (method === 'step') {
                if (expr.arguments.length < 2 || expr.arguments.length > 3)
                  fail(
                    'producer/anatomy',
                    expr,
                    `OrderedParts.step expects 2 or 3 arguments, received ${expr.arguments.length}.`
                  );
                const fromExpr = lowerExpr(expr.arguments[0]!, 'number');
                const deltaExpr = lowerExpr(expr.arguments[1]!, 'number');
                const wrapExpr = expr.arguments[2]
                  ? lowerExpr(expr.arguments[2], 'bool').expr
                  : this.litOf(false)!.expr;
                return cap(
                  'anatomy',
                  'step',
                  [base.expr, fromExpr.expr, deltaExpr.expr, wrapExpr],
                  'number'
                );
              }
              if (method === 'matchPrefix') {
                if (expr.arguments.length < 2 || expr.arguments.length > 3)
                  fail(
                    'producer/anatomy',
                    expr,
                    `OrderedParts.matchPrefix expects 2 or 3 arguments, received ${expr.arguments.length}.`
                  );
                const stName = staticName(
                  expr.arguments[0],
                  'producer/anatomy',
                  expr,
                  'Anatomy state name must be known at compile time.'
                );
                const stType = rSpec?.states.find((s) => s.name === stName)?.type;
                if (!stType || stType !== 'text')
                  rejectSource(
                    DIAGNOSTIC_CODES.anatomyState,
                    'anatomy',
                    expr,
                    `OrderedParts.matchPrefix requires a string state, got ${stName}.`
                  );
                const queryExpr = lowerExpr(expr.arguments[1]!, 'text');
                const fromExpr = expr.arguments[2]
                  ? lowerExpr(expr.arguments[2], 'number').expr
                  : this.litOf(0)!.expr;
                return cap(
                  'anatomy',
                  'matchPrefix',
                  [base.expr, text(stName), queryExpr.expr, fromExpr],
                  'number'
                );
              }
            }
            if (dt?.kind === 'part' && method === 'id') {
              checkArguments(expr, 0);
              return cap('anatomy', 'partId', [base.expr], 'text');
            }
            if (dt?.kind === 'part' && method === 'get') {
              checkArguments(expr, 1);
              const stName = staticName(
                expr.arguments[0],
                'producer/anatomy',
                expr,
                'Anatomy state name must be known at compile time.'
              );
              const stType =
                roleOf(dt)?.states.find((s) => s.name === stName)?.type ??
                rejectSource(
                  DIAGNOSTIC_CODES.anatomyState,
                  'anatomy',
                  expr,
                  `Unknown anatomy state ${stName}.`
                );
              return cap('anatomy', 'get', [base.expr, text(stName)], stType);
            }
          }
        }
        if (this.lookupHandle(comp, expr.expression, bound)?.kind === 'sub-cancel') cancel(expr);
        const fn = this.calleeOf(expr),
          rt = expected ?? this.exprType(expr);
        const helper = fn && lowerHelperCall(expr, fn, rt, 'pure');
        if (helper) return typed({ kind: 'call', fn: helper.fn, args: helper.args }, rt);
        fail('producer/call', expr, `Unsupported call ${expr.getText()}.`);
      }
      fail('producer/expr', expr, `Unsupported expression ${SK[expr.kind]}.`);
    };

    const lowerHelperCall = (
      callExpr: ts.CallExpression,
      callee: Extract<StaticVal, { kind: 'fn' }>,
      rt: IR.ValueType,
      helperPhase: IR.Behavior['phase']
    ): { fn: string; args: IR.Expr[] } | undefined => {
      const sigDecl = callee.decl;
      if (sigDecl.modifiers?.some((m) => m.kind === SK.AsyncKeyword)) return undefined;
      requireStableRead(callExpr.expression);
      const fnLabel =
        sigDecl.name?.getText() ??
        (ts.isVariableDeclaration(sigDecl.parent) && ts.isIdentifier(sigDecl.parent.name)
          ? sigDecl.parent.name.text
          : 'helper');
      const parameters = paramsOf(sigDecl);
      // A scalar literal reads no bindings and cannot throw. Never move an
      // arbitrary initializer out of the callee's parameter environment.
      const argumentAt = (index: number) => {
        const supplied = callExpr.arguments[index];
        const initial = parameters[index]?.initializer;
        if (!initial) return supplied;
        if (supplied) {
          const arg = unwrap(supplied);
          const sym = ts.isIdentifier(arg) && this.symOf(arg);
          if (!sym || !this.checker.isUndefinedSymbol(sym)) return supplied;
        }
        if (
          readNumber(initial) !== undefined ||
          readBool(initial) !== undefined ||
          readString(initial) !== undefined
        )
          return initial;
        fail(
          'producer/parameter-default',
          initial,
          'This default needs the callee parameter environment.'
        );
      };
      const needsSpec = parameters.some(
        (p, i) =>
          this.authContext(this.typeOf(p)) ||
          (callExpr.arguments[i] && isCtx(unwrap(callExpr.arguments[i]!))) ||
          isAuthHandle(this.typeOf(p), this.checker) ||
          (callExpr.arguments[i] &&
            this.lookupHandle(comp, callExpr.arguments[i]!, bound) !== undefined)
      );
      // The helper also reads what its own closure captured, such as a handle of setup.
      const own = callee.value ?? this.valueAt(comp, callExpr.expression, bound),
        outer = new Map([...(bound ?? []), ...(own ? this.boundOf(own, callExpr) : [])]);
      if (needsSpec) {
        if (callExpr.arguments.length > parameters.length)
          fail(
            'producer/helper-arguments',
            callExpr.arguments[parameters.length]!,
            'Specializing this helper would discard an extra argument. Bind its value before the call.'
          );
        const subBound = new Map(outer),
          valArgs: IR.Expr[] = [],
          valTypes: IR.ValueType[] = [];
        const subCtx = new Set<ts.Symbol>();
        parameters.forEach((p, i) => {
          if (!ts.isIdentifier(p.name)) return;
          const ps = this.symOf(p.name)!,
            arg = argumentAt(i);
          const contextType = this.authContext(this.typeOf(p));
          const contextValue = arg !== undefined && isCtx(unwrap(arg));
          if (contextType || contextValue) {
            if (!contextType || !contextValue)
              fail(
                'producer/context-argument',
                arg ?? callExpr,
                'A Context helper parameter requires an authoring Context declaration and an actual Context argument.'
              );
            subCtx.add(ps);
            return;
          }
          if (!arg) return;
          const h = this.lookupHandle(comp, arg, bound);
          if (h && isAuthHandle(this.typeOf(p), this.checker)) {
            subBound.set(ps, h);
            return;
          }
          const la = lowerExpr(arg);
          valArgs.push(la.expr);
          valTypes.push(la.type);
        });
        const specId = comp.nextId(`hlp_${fnLabel}`);
        const helper = this.lowerBehavior(comp, specId, fnLabel, helperPhase, sigDecl, rt, {
          ctxSyms: subCtx,
          bound: subBound,
          argTypes: valTypes,
          env: callee.env,
        });
        add(helper);
        return { fn: specId, args: valArgs };
      }
      // A declaration can create multiple closures. Aliases of a recorded
      // function share its captures, while separate factory calls never do.
      const identity = helperPhase === 'pure' && typeof own === 'function' ? own : undefined;
      let helperId = identity && comp.helperCache.get(identity);
      if (!helperId) {
        helperId = comp.nextId(`fn_${fnLabel}`);
        if (identity) comp.helperCache.set(identity, helperId);
        const helper = this.lowerBehavior(comp, helperId, fnLabel, helperPhase, sigDecl, rt, {
          bound: outer,
          env: callee.env,
        });
        add(helper);
      }
      const args: IR.Expr[] = [];
      const count = Math.max(parameters.length, callExpr.arguments.length);
      for (let i = 0; i < count; i++) {
        const arg = argumentAt(i);
        if (!arg) break;
        args.push(lowerExpr(arg).expr);
      }
      return { fn: helperId, args };
    };

    const lowerAwait = (aw: ts.AwaitExpression, target?: ts.Identifier) => {
      const inner = unwrap(aw.expression);
      const member = ts.isCallExpression(inner) && calledMember(inner);
      if (
        !ts.isCallExpression(inner) ||
        !member ||
        member.name.text !== 'await' ||
        !isCtx(unwrap(member.expression))
      )
        fail('producer/await', aw, 'Expected task.await on an actual Context binding.');
      if (!inner.arguments.length)
        rejectSource(
          DIAGNOSTIC_CODES.operationArguments,
          'arguments',
          inner,
          'task.await needs a command.'
        );
      const ext = this.externOf(
        this.valueAt(comp, inner.arguments[0]!, bound),
        unwrap(inner.arguments[0]!)
      );
      checkArguments(inner, ext.params.length + 1);
      const args = inner.arguments.slice(1).map((a, i) => lowerExpr(a, ext.params[i]!.type).expr);
      const bid = target ? comp.nextId(`aw_${target.text}`) : '',
        binding = target
          ? { id: bid, name: target.text, type: ext.binding.type, source: this.spanOf(target) }
          : undefined;
      return {
        stmt: {
          kind: 'await',
          ...(binding ? { binding } : {}),
          extern: ext.binding.id,
          args,
          source: this.spanOf(aw),
        } as IR.Stmt,
        id: bid,
        type: ext.binding.type,
      };
    };
    const lowerCallStmt = (callExpr: ts.CallExpression, stmtNode: ts.Node): IR.Stmt | undefined => {
      const source = this.spanOf(stmtNode);
      const member = calledMember(callExpr);
      if (member) {
        const recv = unwrap(member.expression),
          m = member.name.text;
        const roving = this.lookupHandle(comp, recv, bound);
        if (roving?.kind === 'focus-roving') {
          const operations = new Set([
            'focusFirst',
            'focusLast',
            'focusNext',
            'focusPrev',
            'focusSelected',
            'configure',
          ]);
          if (!operations.has(m)) return undefined;
          checkArguments(callExpr, m === 'configure' ? 1 : 0);
          return {
            kind: 'call',
            fn: `focusRoving.${m}`,
            effect: 'cap',
            cap: 'focusRoving',
            op: m,
            args: callExpr.arguments.map((a) => lowerExpr(a).expr),
            source,
          };
        }
        if (isCtx(recv)) {
          if (m === 'set' || m === 'emit') checkArguments(callExpr, 2);
          if (m === 'cancel') checkArguments(callExpr, 1);
          const h = callExpr.arguments[0] && this.lookupHandle(comp, callExpr.arguments[0], bound);
          if ((m === 'set' && h?.kind === 'state') || (m === 'emit' && h?.kind === 'event'))
            return {
              kind: m,
              target: h.id,
              value: lowerExpr(callExpr.arguments[1]!, h.type).expr,
              source,
            };
          if (m === 'start' && h?.kind === 'task')
            return {
              kind: 'call',
              fn: h.id,
              effect: 'start',
              args: callExpr.arguments.slice(1).map((a) => lowerExpr(a).expr),
              source,
            };
          if (m === 'cancel' && h?.kind === 'task')
            return { kind: 'call', fn: h.id, effect: 'cancel', args: [], source };
          if (m === 'focusSelf') {
            checkArguments(callExpr, 0, 1);
            const focusCap = comp.capabilities.find((c) => c.kind === 'focus');
            if (!focusCap)
              rejectSource(
                DIAGNOSTIC_CODES.focusRequired,
                'focus',
                stmtNode,
                'ActionContext.focusSelf requires asFocusable().'
              );
            const argument = callExpr.arguments[0],
              o =
                argument &&
                (this.known(argument, 'The focus request') as {
                  reason?: string;
                  preventScroll?: boolean;
                }),
              cfg = o ? JSON.stringify({ reason: o.reason, preventScroll: o.preventScroll }) : '';
            return {
              kind: 'call',
              fn: 'focus.focusSelf',
              effect: 'cap',
              cap: 'focus',
              op: 'focusSelf',
              args: cfg ? [text(cfg)] : [],
              source,
            };
          }
        } else if (m === 'call' || m === 'focusSelf') {
          const base = lowerExpr(recv),
            dt = lookupDataType(this.types, base.type);
          if (dt?.kind === 'part') {
            if (m === 'focusSelf') {
              checkArguments(callExpr, 0, 1);
              const argument = callExpr.arguments[0],
                o =
                  argument &&
                  (this.known(argument, 'The focus request') as {
                    reason?: string;
                    preventScroll?: boolean;
                  }),
                cfg = o ? JSON.stringify({ reason: o.reason, preventScroll: o.preventScroll }) : '';
              // The request is serialized for the host, but constructing it still runs at this call.
              // Captured data was evaluated by setup; ordinary locals lower to their existing reference.
              const receiver =
                argument &&
                !this.nil(unwrap(argument)) &&
                this.refOf(comp, argument, bound)?.kind !== 'value'
                  ? evaluatedCall(
                      'focus_value',
                      'focusValue',
                      callExpr,
                      base.type,
                      [
                        { node: recv, ...base },
                        {
                          node: argument,
                          ...lowerExpr(
                            argument,
                            ts.isObjectLiteralExpression(unwrap(argument))
                              ? this.internRecord([], this.spanOf(argument))
                              : undefined
                          ),
                        },
                      ],
                      (value) => value(0)
                    ).expr
                  : base.expr;
              return {
                kind: 'call',
                fn: 'anatomy.focusSelf',
                effect: 'cap',
                cap: 'anatomy',
                op: 'focusSelf',
                args: [receiver, ...(cfg ? [text(cfg)] : [])],
                source,
              };
            }
            const actName = staticName(
              callExpr.arguments[0],
              'producer/anatomy',
              callExpr,
              'Anatomy action name must be known at compile time.'
            );
            const aSpec = roleOf(dt)?.actions.find((a) => a.name === actName);
            if (!aSpec)
              rejectSource(
                DIAGNOSTIC_CODES.anatomyCall,
                'anatomy',
                stmtNode,
                `Unknown action ${actName} on role ${dt.role}.`
              );
            if (callExpr.arguments.length - 1 !== aSpec.params.length) {
              rejectSource(
                DIAGNOSTIC_CODES.anatomyCall,
                'anatomy',
                stmtNode,
                `Action ${actName} expects ${aSpec.params.length} args.`
              );
            }
            const args = callExpr.arguments
              .slice(1)
              .map((a, i) => lowerExpr(a, aSpec.params[i]).expr);
            return {
              kind: 'call',
              fn: 'anatomy.call',
              effect: 'cap',
              cap: 'anatomy',
              op: 'call',
              args: [base.expr, text(actName), ...args],
              source,
            };
          }
        }
      }
      const act = this.lookupHandle(comp, callExpr.expression, bound);
      if (act?.kind === 'sub-cancel') cancel(stmtNode);
      if (act?.kind === 'action')
        return {
          kind: 'call',
          fn: act.id,
          effect: 'invoke',
          args: callExpr.arguments.map((a) => lowerExpr(a).expr),
          source,
        };
      if (phase === 'action' || phase === 'task') {
        const fn = this.calleeOf(callExpr),
          helper = fn && lowerHelperCall(callExpr, fn, 'unit', 'action');
        if (helper)
          return { kind: 'call', fn: helper.fn, effect: 'invoke', args: helper.args, source };
      }
      return undefined;
    };
    const discOf = (expr: ts.Expression) => {
      const inner = unwrap(expr);
      if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(unwrap(inner.expression))) {
        const local = locals.get(this.symOf(unwrap(inner.expression))!),
          dt = local && lookupDataType(this.types, local.type);
        if (local && isDisc(dt, inner.name.text))
          return { srcId: local.id, srcType: local.type, disc: inner.name.text };
      }
      return ts.isIdentifier(inner) ? locals.get(this.symOf(inner)!)?.discAlias : undefined;
    };
    const lowerStmts = (stmts: readonly ts.Statement[]): IR.Stmt[] => {
      const out: IR.Stmt[] = [];
      for (const stmt of stmts) {
        if (ts.isVariableStatement(stmt)) {
          if (!(stmt.declarationList.flags & ts.NodeFlags.Const))
            fail('producer/mutable-local', stmt, 'Mutable local unsupported.');
          for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer)
              fail('producer/decl', decl, 'Expected const initializer.');
            const init = unwrap(decl.initializer);
            if (isCtx(init)) {
              ctxSyms.add(this.symOf(decl.name)!);
              continue;
            }
            if (ts.isAwaitExpression(init)) {
              const aw = lowerAwait(init, decl.name);
              out.push(aw.stmt);
              locals.set(this.symOf(decl.name)!, { id: aw.id, type: aw.type });
              continue;
            }
            const dt = decl.type
                ? this.lowerType(this.checker.getTypeFromTypeNode(decl.type), decl)
                : undefined,
              val = lowerExpr(init, dt),
              bid = comp.nextId(`v_${decl.name.text}`);
            locals.set(this.symOf(decl.name)!, {
              id: bid,
              type: dt ?? val.type,
              discAlias: discOf(init),
            });
            out.push({
              kind: 'let',
              binding: {
                id: bid,
                name: decl.name.text,
                type: dt ?? val.type,
                source: this.spanOf(decl),
              },
              value: val.expr,
              source: this.spanOf(stmt),
            });
          }
        } else if (ts.isReturnStatement(stmt))
          out.push({
            kind: 'return',
            ...(stmt.expression ? { value: lowerExpr(stmt.expression, retType).expr } : {}),
            source: this.spanOf(stmt),
          });
        else if (ts.isIfStatement(stmt)) {
          const cond = unwrap(stmt.expression),
            stmtsOf = (s?: ts.Statement) => (!s ? [] : ts.isBlock(s) ? [...s.statements] : [s]),
            thenS = stmtsOf(stmt.thenStatement),
            elseS = stmtsOf(stmt.elseStatement);
          let matchInfo:
            | { srcId: string; srcType: IR.ValueType; disc: string; tag: string; neg: boolean }
            | undefined;
          if (
            ts.isBinaryExpression(cond) &&
            [
              SK.EqualsEqualsEqualsToken,
              SK.EqualsEqualsToken,
              SK.ExclamationEqualsEqualsToken,
              SK.ExclamationEqualsToken,
            ].includes(cond.operatorToken.kind)
          ) {
            const neg =
              cond.operatorToken.kind === SK.ExclamationEqualsEqualsToken ||
              cond.operatorToken.kind === SK.ExclamationEqualsToken;
            const ld = discOf(cond.left),
              rd = discOf(cond.right);
            if (ld && readString(cond.right) !== undefined)
              matchInfo = { ...ld, tag: readString(cond.right)!, neg };
            else if (rd && readString(cond.left) !== undefined)
              matchInfo = { ...rd, tag: readString(cond.left)!, neg };
          }
          if (matchInfo) {
            const dt = lookupDataType(this.types, matchInfo.srcType)!,
              tags =
                dt.kind === 'presence'
                  ? ['present', 'omitted']
                  : dt.kind === 'tagged'
                    ? dt.cases.map((c) => c.tag)
                    : [];
            out.push({
              kind: 'match',
              mode: dt.kind === 'presence' ? 'presence' : 'tagged',
              discriminant: matchInfo.disc,
              value: { kind: 'ref', id: matchInfo.srcId },
              cases: tags.map((tag) => ({
                tag,
                body: lowerStmts(
                  (matchInfo!.neg ? tag !== matchInfo!.tag : tag === matchInfo!.tag) ? thenS : elseS
                ),
              })),
              source: this.spanOf(stmt),
            });
          } else
            out.push({
              kind: 'if',
              test: lowerExpr(stmt.expression, 'bool').expr,
              then: lowerStmts(thenS),
              else: lowerStmts(elseS),
              source: this.spanOf(stmt),
            });
        } else if (ts.isSwitchStatement(stmt)) {
          const clauses = [...stmt.caseBlock.clauses];
          const tags = new Map(
            clauses.map((clause) => [
              clause,
              ts.isCaseClause(clause)
                ? staticName(
                    clause.expression,
                    'producer/switch',
                    clause,
                    'Switch cases need static string values.'
                  )
                : undefined,
            ])
          );
          const clauseBodies = new Map<ts.CaseOrDefaultClause, readonly ts.Statement[]>();
          let tail: readonly ts.Statement[] = [];
          for (const clause of [...clauses].reverse()) {
            const body: ts.Statement[] = [];
            let terminated = false;
            for (const statement of clause.statements) {
              if (ts.isBreakStatement(statement)) {
                if (statement.label)
                  fail('producer/switch', statement, 'Labeled switch breaks are unsupported.');
                terminated = true;
                break;
              }
              body.push(statement);
              if (ts.isReturnStatement(statement)) {
                terminated = true;
                break;
              }
            }
            tail = terminated ? body : [...body, ...tail];
            clauseBodies.set(clause, tail);
          }
          const before = new Map(locals);
          const lowerCase = (clause?: ts.CaseOrDefaultClause): IR.Stmt[] => {
            try {
              return lowerStmts(clause ? clauseBodies.get(clause)! : []);
            } finally {
              locals.clear();
              before.forEach((value, key) => locals.set(key, value));
            }
          };
          const fallback = clauses.find(ts.isDefaultClause);
          const disc = discOf(stmt.expression);
          if (disc) {
            const type = lookupDataType(this.types, disc.srcType)!;
            const variants =
              type.kind === 'presence'
                ? ['present', 'omitted']
                : type.kind === 'tagged'
                  ? type.cases.map((arm) => arm.tag)
                  : [];
            for (const tag of tags.values())
              if (tag !== undefined && !variants.includes(tag))
                fail('producer/switch', stmt, `Unknown switch case ${tag} for this discriminant.`);
            out.push({
              kind: 'match',
              mode: type.kind === 'presence' ? 'presence' : 'tagged',
              discriminant: disc.disc,
              value: { kind: 'ref', id: disc.srcId },
              cases: variants.map((tag) => ({
                tag,
                body: lowerCase(clauses.find((clause) => tags.get(clause) === tag) ?? fallback),
              })),
              source: this.spanOf(stmt),
            });
          } else {
            if (this.staticString(stmt.expression) === undefined)
              fail(
                'producer/switch',
                stmt,
                'Switch requires a tagged discriminant or a static string.'
              );
            const selected = comp.nextId('switchValue');
            out.push({
              kind: 'let',
              binding: {
                id: selected,
                name: 'switchValue',
                type: 'text',
                source: this.spanOf(stmt.expression),
              },
              value: lowerExpr(stmt.expression, 'text').expr,
              source: this.spanOf(stmt),
            });
            let lowered: IR.Stmt[] = lowerCase(fallback);
            for (const clause of clauses.filter(ts.isCaseClause).reverse())
              lowered = [
                {
                  kind: 'if',
                  test: {
                    kind: 'bin',
                    op: 'eq',
                    operandType: 'text',
                    left: { kind: 'ref', id: selected },
                    right: text(tags.get(clause)!),
                  },
                  then: lowerCase(clause),
                  else: lowered,
                  source: this.spanOf(stmt),
                },
              ];
            out.push(...lowered);
          }
        } else if (ts.isBlock(stmt)) out.push(...lowerStmts(stmt.statements));
        else if (ts.isExpressionStatement(stmt)) {
          const inner = unwrap(stmt.expression);
          if (ts.isAwaitExpression(inner)) out.push(lowerAwait(inner).stmt);
          else {
            const cs = ts.isCallExpression(inner) ? lowerCallStmt(inner, stmt) : undefined;
            if (cs) {
              effectful(stmt);
              out.push(cs);
            } else {
              if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression))
                lowerExpr(inner);
              fail('producer/stmt', stmt, `Unsupported statement ${stmt.getText()}.`);
            }
          }
        } else if (ts.isThrowStatement(stmt)) {
          effectful(stmt);
          const expr = unwrap(stmt.expression);
          let reason = 'error';
          if (ts.isNewExpression(expr) && expr.arguments?.[0]) {
            const msg = readString(expr.arguments[0]);
            if (msg !== undefined) reason = msg;
          } else if (
            ts.isCallExpression(expr) &&
            expr.arguments[0] &&
            ts.isNewExpression(unwrap(expr.arguments[0]))
          ) {
            const first = unwrap(expr.arguments[0]) as ts.NewExpression;
            const msg = first.arguments?.[0] ? readString(first.arguments[0]) : undefined;
            if (msg !== undefined) reason = msg;
          } else {
            const msg = readString(expr);
            if (msg !== undefined) reason = msg;
          }
          out.push({ kind: 'fail', reason, source: this.spanOf(stmt) });
        } else if (!ts.isEmptyStatement(stmt))
          fail('producer/stmt', stmt, `Unsupported statement ${SK[stmt.kind]}.`);
      }
      return out;
    };

    const body = ts.isBlock(source.body)
      ? lowerStmts(source.body.statements)
      : (() => {
          const e = source.body,
            inner = unwrap(e),
            call =
              retType === 'unit' && ts.isCallExpression(inner)
                ? lowerCallStmt(inner, e)
                : undefined;
          return call
            ? [call]
            : [
                {
                  kind: 'return' as const,
                  value: lowerExpr(e, retType).expr,
                  source: this.spanOf(e),
                },
              ];
        })();
    return {
      binding: { id, name, type: retType, source: this.spanOf(source.at) },
      phase,
      params,
      body,
      dependencies: [...deps],
    };
  }

  readOf(
    comp: CompBuilder,
    name: string,
    h: HandleValue,
    expected: IR.ValueType,
    at: ts.Node
  ): string {
    const id = comp.nextId(name),
      source = this.spanOf(at),
      r = reads(h) ? h : undefined;
    const lit = r
      ? undefined
      : (h.kind === 'value' && this.litOf(h.value, expected)) ||
        fail('producer/value', at, `The compiler cannot read ${name} as a value.`);
    const body: IR.Stmt[] = [
      { kind: 'return', value: r ? { kind: r.kind, id: r.id } : lit!.expr, source },
    ];
    comp.behaviors.push(
      r
        ? {
            binding: { id, name, type: r.type, source },
            phase: 'pure',
            params: [],
            dependencies: [r.id],
            body,
          }
        : {
            binding: { id, name, type: expected, source },
            phase: 'pure',
            params: [],
            body,
            dependencies: [],
          }
    );
    return id;
  }

  lowerCap<K extends IR.CapabilityKind>(
    comp: CompBuilder,
    kind: K,
    callNode: ts.Node,
    o?: unknown,
    meta?: IR.CapabilityUse<K>['meta']
  ): IR.CapabilityUse<K> {
    const spec = CAPABILITY_REGISTRY[kind],
      inputs: IR.CapabilityProp[] = [],
      policies: Record<string, string> = {};
    let callback: string | undefined, mode: string | undefined;
    const modeKey = spec.modeOption ?? 'mode';
    const allowed = [
      ...Object.keys(spec.inputs),
      ...Object.keys(spec.policies ?? {}),
      ...(spec.modes ? [modeKey] : []),
      ...(spec.callbackKey ? [spec.callbackKey] : []),
      ...(spec.sourceOptions ?? []),
    ];
    for (const [name, v] of this.setupOptions(o, allowed, callNode, kind)) {
      const entry = this.at(o, name, callNode),
        at = init(entry);
      if (v === undefined) continue;
      if (spec.modes && name === modeKey) {
        if (typeof v !== 'string' || !spec.modes.includes(v))
          rejectSource(
            DIAGNOSTIC_CODES.capabilityMode,
            'capability-mode',
            at,
            `Unknown ${kind} mode ${String(v)}.`
          );
        mode = v;
      } else if (spec.policies && Object.hasOwn(spec.policies, name)) {
        const handle = this.asHandle(v);
        if (handle.kind !== 'value') {
          inputs.push({
            name,
            fn: this.readOf(comp, `${kind}_${name}`, handle, 'text', at),
            source: this.spanOf(entry),
          });
        } else {
          if (typeof v !== 'string' || !spec.policies[name]!.includes(v))
            rejectSource(
              DIAGNOSTIC_CODES.capabilityPolicy,
              'capability-policy',
              at,
              `Unknown ${kind} ${name} policy ${String(v)}.`
            );
          policies[name] = v;
        }
      } else if (name === spec.callbackKey) {
        const handle = this.asHandle(v);
        if (handle.kind !== 'action')
          rejectSource(
            DIAGNOSTIC_CODES.capabilityCallback,
            'capability-callback',
            at,
            `${kind}.${name} requires an action handle.`
          );
        callback = handle.id;
      } else if (Object.hasOwn(spec.inputs, name)) {
        const k = spec.inputs[name]!;
        inputs.push({
          name,
          fn: this.readOf(
            comp,
            `${kind}_${name}`,
            this.asHandle(v),
            k === 'text-list'
              ? this.internTextList(this.spanOf(callNode))
              : k === 'optional-text' || k === 'bool-or-text'
                ? 'text'
                : k,
            at
          ),
          source: this.spanOf(entry),
        });
      }
    }
    const inputIssue = capabilityInputIssue(kind, new Set(inputs.map((input) => input.name)));
    if (inputIssue)
      rejectSource(DIAGNOSTIC_CODES.capabilityInput, 'capability-input', callNode, inputIssue);
    // The casts only restate `kind`: TypeScript cannot relate the per-kind union to a generic key.
    const use = {
      kind,
      source: this.spanOf(callNode),
      inputs,
      ...(callback ? { callback } : {}),
      ...(mode ? { mode } : {}),
      ...(Object.keys(policies).length ? { policies } : {}),
      ...(meta ? { meta } : {}),
    } as IR.CapabilityUse;
    comp.capabilities.push(use);
    return use as IR.CapabilityUse<K>;
  }

  asHandle(v: unknown): HandleValue {
    return this.handles.get(v as object) ?? { kind: 'value', value: v };
  }
  handle<T extends object>(h: HandleValue, obj: T = this.run.obj() as T): T {
    this.handles.set(obj, h);
    return obj;
  }
  make(m: Made): object {
    const o = this.run.obj();
    this.made.set(o, m);
    if ('site' in m) this.sites.set(m.site, this.sites.has(m.site) ? null : o);
    return o;
  }
  at(o: unknown, key: string, fallback: ts.Node): ts.Node {
    return (
      this.run.objNode(o)?.properties.findLast((p) => p.name && this.keyOf(p.name) === key) ??
      fallback
    );
  }
  dataOf(v: unknown, what: string, at: ts.Node): unknown {
    if (v === null || /^(string|number|boolean|undefined)$/.test(typeof v)) return v;
    if (Array.isArray(v)) return v.map((x) => this.dataOf(x, what, at));
    if (typeof v === 'object' && this.isData(v!))
      return Object.fromEntries(
        Object.entries(v as object).map(([k, x]) => [k, this.dataOf(x, what, at)])
      );
    return fail('producer/static', at, `${what} is not plain data.`);
  }
  /** Plain data as the runtime's `equals` sees it: not a handle or Made, and of setup's plain or a null prototype. */
  isData(v: object): boolean {
    return (
      !this.handles.has(v) &&
      !this.made.has(v) &&
      [null, Object.getPrototypeOf(this.run.library)].includes(Object.getPrototypeOf(v))
    );
  }
  returnType(decl: ts.FunctionLikeDeclaration): IR.ValueType {
    return this.lowerType(this.typeOf(decl).getCallSignatures()[0]!.getReturnType(), decl, true);
  }
  fnOf(v: unknown, at: ts.Node, code: string, msg: string) {
    if (v === undefined) return undefined;
    const info = this.run.fnInfo(v) ?? fail(code, at, msg);
    return { decl: info.decl, bound: this.boundOf(v, at), env: this.capturedEnv(v, at) };
  }
  optFn(o: unknown, k: string, site: ts.Node) {
    return this.fnOf(
      pick(o, k),
      this.at(o, k, site),
      'producer/options',
      `${k} is not a function the compiler can read.`
    );
  }
  lowerFn(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    f: NonNullable<ReturnType<ModuleProducer['fnOf']>>,
    rt: IR.ValueType,
    o: { argTypes?: IR.ValueType[] } = {}
  ): void {
    comp.behaviors.push(
      this.lowerBehavior(comp, id, name, phase, f.decl, rt, {
        ...o,
        ...f,
        ctxSyms: this.callbackContext(f.decl),
      })
    );
  }
  /**
   * What a function closes over, read now; a name not yet initialised is left out. What is read cannot change later: a
   * binding written anywhere is compiler-missing, and author data read here must not change before setup ends.
   */
  captured(fn: unknown, at: ts.Node): Map<ts.Symbol, unknown> {
    const out = new Map<ts.Symbol, unknown>();
    for (const [sym, read] of this.run.fnInfo(fn)?.captures ?? []) {
      const d = sym.valueDeclaration,
        list = d && ts.findAncestor(d, ts.isVariableDeclarationList);
      if (
        d &&
        (ts.isVariableDeclaration(d) || ts.isParameter(d) || ts.isBindingElement(d)) &&
        !(list && list.flags & ts.NodeFlags.Const) &&
        this.reassigned(sym, d)
      )
        fail(
          'producer/mutable-capture',
          at,
          `${sym.name} can change after setup, and a function here reads it.`
        );
      let v: unknown;
      try {
        v = read();
      } catch {
        continue; /* not yet initialised */
      }
      this.run.watch(v, at);
      out.set(sym, v);
    }
    return out;
  }
  reassigned(sym: ts.Symbol, d: ts.Node): boolean {
    const visit = (n: ts.Node): boolean =>
      writtenTargets(n).some((t) => ts.isIdentifier(t) && this.symOf(t) === sym) ||
      !!ts.forEachChild(n, visit);
    return (
      this.writes.get(sym) ??
      this.writes
        .set(
          sym,
          visit(ts.findAncestor(d.parent, (n) => ts.isFunctionLike(n) || ts.isSourceFile(n))!)
        )
        .get(sym)!
    );
  }
  boundOf(fn: unknown, at: ts.Node): Map<ts.Symbol, HandleValue> {
    return new Map([...this.captured(fn, at)].map(([s, v]) => [s, this.asHandle(v)]));
  }
  /** Captured values stay values. Each closure owns its environment; no synthesized source nodes or global flattening. */
  capturedEnv(fn: unknown, at: ts.Node): StaticEnv {
    const memo = new Map<unknown, StaticVal>();
    const convert = (v: unknown, anchor: ts.Node): StaticVal => {
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
        const cached = memo.get(v);
        if (cached) return cached;
        const info = this.run.fnInfo(v);
        if (info) {
          const value: StaticVal = { kind: 'fn', decl: info.decl, env: new Map(), value: v };
          memo.set(v, value);
          environment(v, value.env);
          return value;
        }
        if (Array.isArray(v)) {
          const value: StaticVal = { kind: 'arr', items: [], node: anchor };
          memo.set(v, value);
          value.items.push(...v.map((item) => convert(item, anchor)));
          return value;
        }
        if (this.isData(v)) {
          const value: StaticVal = { kind: 'obj', props: new Map(), node: anchor };
          memo.set(v, value);
          for (const [key, item] of Object.entries(v)) {
            const entry = this.at(v, key, anchor);
            value.props.set(key, { ...convert(item, init(entry)), at: entry });
          }
          return value;
        }
      }
      return { kind: 'value', value: v, node: anchor };
    };
    const environment = (value: unknown, env: StaticEnv): void => {
      for (const [symbol, captured] of this.captured(value, at)) {
        env.set(symbol, convert(captured, symbol.valueDeclaration ?? at));
      }
    };
    const env: StaticEnv = new Map();
    environment(fn, env);
    return env;
  }

  /**
   * Runs author code; a compiler error inside it wins even if author code caught it. What author code throws is
   * compiler-missing; an error the host made, other than the time limit or a full stack, is a compiler fault and stays one.
   */
  exec<T>(at: ts.Node, f: () => T): T {
    let out: T;
    try {
      out = f();
    } catch (e) {
      if (this.run.issue) throw this.run.issue;
      const err = e as { code?: string; message?: unknown } | undefined;
      if (
        e instanceof ProducerIssue ||
        (e instanceof Error &&
          err?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT' &&
          !(e instanceof RangeError))
      )
        throw e;
      this.refused(at);
      // Reads the message as data: a toString or getter of author code would run here, untimed.
      const m = Object(e) === e ? Object.getOwnPropertyDescriptor(e, 'message')?.value : e;
      const text =
        Object(m) === m || (m === undefined && e !== undefined)
          ? 'a value with no text'
          : String(m);
      fail(
        'producer/setup',
        at,
        err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
          ? 'Setup did not finish within the time limit.'
          : `Setup threw: ${text}`
      );
    }
    if (this.run.issue) throw this.run.issue;
    this.refused(at);
    const moved = this.run.changed();
    if (moved !== undefined)
      fail(
        'producer/setup',
        moved ?? at,
        'Setup changes data after the compiler read it; the runtime would read the changed data.'
      );
    return out;
  }
  /** A refusal stays one even if author code caught it: the first one the run made fails where it was made. */
  refused(at: ts.Node): void {
    const u = this.run.unset;
    if (u) fail('producer/setup', u.at ?? at, `Setup threw: ${u.error.message}`);
  }
  /**
   * An authoring function. It runs at the call written for it: one author code makes directly, so that call's type
   * arguments and span are its own. The first compiler error it raises is kept, since author code may catch it.
   */
  authFn(
    label: string,
    impl: (site: ts.CallExpression, ...a: unknown[]) => unknown
  ): (...a: unknown[]) => unknown {
    const fn = this.run.fn((...a: unknown[]): unknown => {
      try {
        if (this.run.ended)
          fail(
            'producer/setup',
            this.run.site ?? this.entryFile,
            `${label} runs after setup returned; the runtime rejects it.`
          );
        for (const x of a) this.run.watch(x, this.run.site);
        return impl(
          this.run.callee === fn
            ? this.run.site!
            : fail(
                'producer/setup',
                this.run.site ?? this.entryFile,
                `The compiler cannot tell where ${label} is called.`
              ),
          ...a
        );
      } catch (e) {
        if (e instanceof ProducerIssue) this.run.issue ??= e;
        // A promise job has no caller to take the error, and a rejection would reach the host; the issue already fails the run.
        if (this.run.ended) return undefined;
        throw e;
      }
    });
    return fn;
  }

  textOf(v: unknown) {
    return typeof v === 'string'
      ? v
      : fail('producer/setup', this.run.site ?? this.entryFile, 'Text operations take text.');
  }
  makeLib(): object {
    return this.run.obj({
      definePrototype: this.authFn('definePrototype', (site, decl) =>
        this.make({ kind: 'proto', site, decl })
      ),
      defineAsHook: this.authFn('defineAsHook', (hsite, decl) => {
        const caller = this.authFn('a hook', (site) => this.installHook(caller, decl, hsite, site));
        return caller;
      }),
      createContextKey: this.authFn('createContextKey', (site, name) =>
        this.make({ kind: 'key', site, name })
      ),
      createAnatomyFamily: this.authFn('createAnatomyFamily', (site, name, spec) => {
        if (this.setupDepth > 0)
          fail(
            'producer/anatomy-family-lifetime',
            site,
            'An anatomy family created during setup has instance lifetime; only module-level families can be emitted.'
          );
        return this.make({ kind: 'family', site, name, spec });
      }),
      declareExtern: this.authFn('declareExtern', (site, decl) =>
        this.make({ kind: 'extern', site, decl })
      ),
      delay: this.make({ kind: 'delay' }),
      // Open, as at runtime; the change guard holds it from the start, so the tokens it records are the ones that run.
      tw: this.run.fn((...t: unknown[]) => {
        const tokens = twTokens(t),
          o = this.run.obj({ kind: 'tw', tokens: this.run.list(...tokens) }, true);
        TW.set(o, tokens);
        this.run.watch(o, this.run.site, false);
        return o;
      }),
      text: this.run.obj({
        fold: this.run.fn((v: unknown) =>
          this.textOf(v).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
        ),
        contains: this.run.fn((v: unknown, q: unknown) => this.textOf(v).includes(this.textOf(q))),
      }),
      equals: this.run.fn((x: unknown, y: unknown) =>
        equalValues(x, y, (a, b) =>
          [a, b].every((v) => this.isData(v) && !Object.getOwnPropertySymbols(v).length)
        )
      ),
      // A trait is a named hook, so it installs once per component; a focus scope lowers its options at each call.
      ...Object.fromEntries(
        AUTHORING_TRAIT_EXPORTS.map((n) => [
          n,
          this.authFn(n, (site, ...a) => {
            const r = this.trait(n, a, site),
              done = (this.cur!.traits ??= new Map());
            return TRAIT_CAPS[n].takesConfig ? r : (done.get(n) ?? (done.set(n, r), r));
          }),
        ])
      ),
    });
  }

  installHook(
    caller: object,
    decl: unknown,
    hsite: ts.CallExpression,
    site: ts.CallExpression
  ): unknown {
    const comp = this.cur ?? fail('producer/hook', site, 'A hook runs outside setup.'),
      hName = this.declName(pick(decl, 'name'), this.at(decl, 'name', hsite), 'Hook');
    const hooks = (comp.hooks ??= new Map()),
      previous = hooks.get(hName),
      setup = pick(decl, 'setup');
    if (previous && previous.caller !== caller)
      fail(
        'producer/hook-name-collision',
        site,
        `Distinct hook declarations use the public name ${JSON.stringify(hName)} in this component. The compiler does not support the legacy name-first-wins rule. Reuse the same hook value or give the declarations distinct names.`
      );
    if (previous?.installed) return previous.result;
    if (previous)
      fail(
        'producer/hook',
        site,
        `Hook ${hName} is called again before its first install completes.`
      );
    if (typeof setup !== 'function')
      fail(
        'producer/setup',
        this.at(decl, 'setup', hsite),
        'Setup is not a function the compiler can read.'
      );
    const installation: { caller: object; installed: boolean; result?: unknown } = {
      caller,
      installed: false,
    };
    hooks.set(hName, installation);
    try {
      const r = Reflect.apply(setup, undefined, [comp.def]);
      installation.result = r;
      installation.installed = true;
      return r;
    } finally {
      if (!installation.installed) hooks.delete(hName);
    }
  }

  trait(
    name: (typeof AUTHORING_TRAIT_EXPORTS)[number],
    a: unknown[],
    site: ts.CallExpression
  ): unknown {
    const comp = this.cur ?? fail('producer/setup', site, `${name} runs outside setup.`),
      trait = TRAIT_CAPS[name];
    const cap =
      (trait.kind !== 'focusScope' && comp.capabilities.find((c) => c.kind === trait.kind)) ||
      this.lowerCap(comp, trait.kind, site, trait.takesConfig ? a[0] : undefined);
    const m = (n: string, count: number, f: (s: ts.CallExpression, ...x: unknown[]) => void) =>
      this.authFn(n, (s, ...x) => {
        if (x.length !== count)
          rejectSource(
            DIAGNOSTIC_CODES.traitArgument,
            'trait-argument',
            s,
            `${name}.${n} requires ${count} argument${count === 1 ? '' : 's'}.`
          );
        f(s, ...x);
      });
    const input = (
      v: unknown,
      expected: 'bool' | 'text',
      at: ts.Node,
      what: string,
      handleOnly = false
    ): HandleValue => {
      const h = this.asHandle(v);
      const valid = reads(h)
        ? h.type === expected ||
          (expected === 'text' && lookupDataType(this.types, h.type)?.kind === 'text-literal')
        : !handleOnly &&
          h.kind === 'value' &&
          typeof h.value === (expected === 'bool' ? 'boolean' : 'string');
      if (!valid)
        rejectSource(
          DIAGNOSTIC_CODES.traitArgument,
          'trait-argument',
          at,
          `${what} requires a ${expected === 'bool' ? 'boolean' : 'text'} ${handleOnly ? 'read handle' : 'value or read handle'}.`
        );
      return h;
    };
    const action = (v: unknown, at: ts.Node) => {
      const h = this.asHandle(v);
      const fn = h.kind === 'action' && comp.behaviors.find((fn) => fn.binding.id === h.id);
      if (!fn || fn.params.length !== 0 || fn.binding.type !== 'unit')
        rejectSource(
          DIAGNOSTIC_CODES.capabilityCallback,
          'capability-callback',
          at,
          `${name} requires an action handle with no arguments and a unit result.`
        );
      return fn.binding.id;
    };
    if (cap.kind === 'focus') {
      let domain = comp.domains.find(
        (decl): decl is Extract<IR.DomainDeclaration, { kind: 'focus' }> => decl.kind === 'focus'
      );
      if (!domain) {
        const source = this.spanOf(site);
        const flag = (name: string): IR.Binding => ({
          id: comp.nextId(`st_${name}`),
          name,
          type: 'bool',
          source,
        });
        domain = {
          kind: 'focus',
          focused: flag('focused'),
          focusVisible: flag('focusVisible'),
          source,
        };
        comp.domains.push(domain);
      }
      const st = (binding: IR.Binding) =>
        this.handle({ kind: 'state', id: binding.id, type: binding.type });
      return this.run.obj({
        focused: st(domain.focused),
        focusVisible: st(domain.focusVisible),
        focusSelf: this.handle({ kind: 'focus-cmd', cap }),
        blurSelf: this.handle({ kind: 'blur-cmd', cap }),
        configure: m('configure', 1, (s, o) => {
          this.setupOptions(o, ['disabled'], s.arguments[0] ?? s, 'focus.configure', false);
          const at = init(this.at(o, 'disabled', s));
          const disabled = input(pick(o, 'disabled'), 'bool', at, 'focus.configure.disabled');
          (cap.inputs as IR.CapabilityProp[]).push({
            name: 'disabled',
            fn: this.readOf(comp, 'focus_disabled', disabled, 'bool', at),
            source: this.spanOf(at),
          });
        }),
        roving: m('roving', 1, (s, o) => {
          this.setupOptions(o, ['selected', 'active'], s.arguments[0] ?? s, 'focus.roving', false);
          let declared = false;
          for (const name of ['selected', 'active'] as const) {
            const value = pick(o, name);
            if (value === undefined) continue;
            declared = true;
            const at = init(this.at(o, name, s));
            const status = input(value, 'bool', at, `focus.roving.${name}`);
            (cap.inputs as IR.CapabilityProp[]).push({
              name,
              fn: this.readOf(comp, `focus_roving_${name}`, status, 'bool', at),
              source: this.spanOf(at),
            });
          }
          if (!declared)
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s.arguments[0] ?? s,
              'focus.roving requires selected or active.'
            );
        }),
      });
    }
    if (cap.kind === 'accessible') {
      const ins = cap.inputs as IR.CapabilityProp[];
      return this.run.obj({
        role: m('role', 1, (s, r) => {
          const at = s.arguments[0] ?? s;
          if (cap.meta?.role !== undefined || ins.some((entry) => entry.name === 'role'))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              at,
              'Duplicate accessible.role declaration.'
            );
          if (typeof r === 'string') {
            if (!(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(r))
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.role requires a valid WAI-ARIA role: ${JSON.stringify(r)}.`
              );
            (cap.meta ??= {}).role = r;
            return;
          }
          const h = this.asHandle(r);
          if (!reads(h))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              at,
              'accessible.role requires a valid WAI-ARIA role or bounded role read handle.'
            );
          const dt = lookupDataType(this.types, h.type);
          const isTextHandle = h.type === 'text' || dt?.kind === 'text-literal';
          const textLiterals = dt?.kind === 'text-literal' ? [dt.value] : h.literals;
          if (
            !isTextHandle ||
            !textLiterals ||
            !textLiterals.length ||
            textLiterals.some(
              (val) =>
                val !== '' && !(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(val)
            )
          )
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              at,
              'accessible.role requires a bounded WAI-ARIA role read handle.'
            );
          ins.push({
            name: 'role',
            fn: this.readOf(comp, 'acc_role', h, 'text', at),
            source: this.spanOf(s),
          });
        }),
        nameFromContent: m('nameFromContent', 0, () => {
          (cap.meta ??= {}).nameFromContent = true;
        }),
        name: m('name', 1, (s, x) => {
          const at = s.arguments[0] ?? s;
          const value = input(x, 'text', at, 'accessible.name');
          ins.push({
            name: 'name',
            fn: this.readOf(comp, 'acc_name', value, 'text', at),
            source: this.spanOf(s),
          });
        }),
        part: m('part', 2, (s, familyValue, declaration) => {
          const family = this.familyOf(familyValue, s.arguments[0] ?? s);
          const sourceClaim = comp.capabilities.find(
            (candidate): candidate is IR.CapabilityUse<'anatomy'> =>
              candidate.kind === 'anatomy' && candidate.meta?.family === family.id
          );
          const role = sourceClaim?.meta?.role;
          if (!role)
            rejectSource(
              DIAGNOSTIC_CODES.a11yPart,
              'a11y-part',
              s.arguments[0] ?? s,
              'accessible.part requires an anatomy claim in the same family.'
            );
          const keyAt = this.at(declaration, 'key', s);
          const key = input(pick(declaration, 'key'), 'text', keyAt, 'accessible.part.key');
          const keyValue =
            key.kind === 'value'
              ? { key: key.value as string }
              : { key: { fn: this.readOf(comp, 'acc_part_key', key, 'text', keyAt) } };
          cap.meta = {
            ...cap.meta,
            parts: [...(cap.meta?.parts ?? []), { family: family.id, role, ...keyValue }],
          };
        }),
        relation: m('relation', 2, (s, relationKey, spec) => {
          if (typeof relationKey !== 'string')
            rejectSource(
              DIAGNOSTIC_CODES.a11yRelation,
              'a11y-relation',
              s.arguments[0] ?? s,
              'accessible.relation requires a string relation key.'
            );
          const mode = pick(spec, 'mode');
          if (mode !== undefined && mode !== 'replace' && mode !== 'append')
            rejectSource(
              DIAGNOSTIC_CODES.a11yRelation,
              'a11y-relation',
              this.at(spec, 'mode', s),
              'accessible.relation mode must be replace or append.'
            );
          const target = pick(spec, 'target');
          let targetValue:
            | string
            | { fn: string }
            | { kind: 'part'; family: string; role: string; key: string | { fn: string } };
          if (pick(target, 'kind') === 'part') {
            const family = this.familyOf(pick(target, 'family'), this.at(target, 'family', s));
            const role = pick(target, 'role');
            if (typeof role !== 'string' || !family.roles.some((item) => item.name === role))
              rejectSource(
                DIAGNOSTIC_CODES.a11yRelation,
                'a11y-relation',
                this.at(target, 'role', s),
                'accessible.relation part target requires a declared anatomy role.'
              );
            const keyAt = this.at(target, 'key', s);
            const key = input(pick(target, 'key'), 'text', keyAt, 'accessible.relation target key');
            targetValue = {
              kind: 'part',
              family: family.id,
              role,
              ...(key.kind === 'value'
                ? { key: key.value as string }
                : { key: { fn: this.readOf(comp, 'acc_relation_key', key, 'text', keyAt) } }),
            };
          } else {
            const keyAt = this.at(spec, 'target', s);
            const key = input(target, 'text', keyAt, 'accessible.relation target');
            targetValue =
              key.kind === 'value'
                ? (key.value as string)
                : { fn: this.readOf(comp, 'acc_relation_target', key, 'text', keyAt) };
          }
          cap.meta = {
            ...cap.meta,
            relations: [
              ...(cap.meta?.relations ?? []),
              {
                key: relationKey,
                target: targetValue,
                ...(mode === undefined ? {} : { mode }),
              },
            ],
          };
        }),
        state: m('state', 2, (s, k, x) => {
          if (typeof k !== 'string' || !Object.hasOwn(AUTHORING_ACCESSIBLE_STATE_SPECS, k))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s.arguments[0] ?? s,
              `accessible.state requires one of: ${AUTHORING_ACCESSIBLE_STATE_KEYS.join(', ')}.`
            );
          const stateKey = k as AuthoringAccessibleStateKey;
          if (ins.some((entry) => entry.name === stateKey))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s.arguments[0] ?? s,
              `Duplicate accessible.state(${stateKey}) declaration.`
            );
          const spec = AUTHORING_ACCESSIBLE_STATE_SPECS[stateKey];
          const at = s.arguments[1] ?? s;
          const h = this.asHandle(x);
          if (!reads(h))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              at,
              `accessible.state(${stateKey}) requires a read handle.`
            );
          const dt = lookupDataType(this.types, h.type);
          const isTextHandle = h.type === 'text' || dt?.kind === 'text-literal';
          const textLiterals = dt?.kind === 'text-literal' ? [dt.value] : h.literals;
          const assertEnumValues = (allowed: readonly string[], allowEmpty = false) => {
            if (
              !textLiterals ||
              !textLiterals.length ||
              textLiterals.some((val) => (!allowEmpty || val !== '') && !allowed.includes(val))
            ) {
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires values in ${allowed.join(' | ')}.`
              );
            }
          };
          let expected: IR.ValueType;
          if (spec.kind === 'boolean') {
            if (h.type !== 'bool')
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires a boolean read handle.`
              );
            expected = 'bool';
          } else if (
            spec.kind === 'finite-number' ||
            spec.kind === 'table-count' ||
            spec.kind === 'positive-int'
          ) {
            if (h.type !== 'number')
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires a numeric read handle.`
              );
            expected = 'number';
          } else if (spec.kind === 'text') {
            if (!isTextHandle)
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires a string read handle.`
              );
            expected = 'text';
          } else if (spec.kind === 'enum') {
            if (!isTextHandle)
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires a ${spec.values.join(' | ')} read handle.`
              );
            assertEnumValues(spec.values, 'allowEmpty' in spec && spec.allowEmpty === true);
            expected = 'text';
          } else {
            if (h.type === 'bool') {
              expected = 'bool';
            } else if (isTextHandle) {
              assertEnumValues(spec.values);
              expected = 'text';
            } else {
              rejectSource(
                DIAGNOSTIC_CODES.traitArgument,
                'trait-argument',
                at,
                `accessible.state(${stateKey}) requires a boolean or ${spec.values.join(' | ')} read handle.`
              );
            }
          }
          ins.push({
            name: stateKey,
            fn: this.readOf(comp, `acc_${stateKey}`, h, expected, at),
            source: this.spanOf(s),
          });
        }),
        tree: m('tree', 1, (s, spec) => {
          this.setupOptions(spec, ['hidden'], s.arguments[0] ?? s, 'accessible.tree', false);
          if (ins.some((entry) => entry.name === 'treeHidden'))
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s.arguments[0] ?? s,
              'Duplicate accessible.tree declaration.'
            );
          const at = init(this.at(spec, 'hidden', s));
          const hidden = input(pick(spec, 'hidden'), 'bool', at, 'accessible.tree.hidden');
          ins.push({
            name: 'treeHidden',
            fn: this.readOf(comp, 'acc_tree_hidden', hidden, 'bool', at),
            source: this.spanOf(s),
          });
        }),
        action: m('action', 2, (s, key, x) => {
          if (key !== 'activate')
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s.arguments[0] ?? s,
              'accessible.action requires the activate key.'
            );
          cap.callback = action(x, s.arguments[1] ?? s);
        }),
      });
    }
    if (cap.kind === 'control-label') {
      return this.run.obj({
        target: m('target', 1, (s, x) => {
          const id = action(x, s.arguments[0] ?? s);
          cap.meta ??= {};
          cap.callback = id;
        }),
        label: m('label', 1, (s, cfg) => {
          this.setupOptions(
            cfg,
            ['naming', 'activation'],
            s.arguments[0] ?? s,
            'control-label.label',
            false
          );
          if (cap.meta?.kind === 'label')
            rejectSource(
              DIAGNOSTIC_CODES.traitArgument,
              'trait-argument',
              s,
              'Duplicate control-label.label declaration.'
            );
          const naming = pick(cfg, 'naming');
          const activation = pick(cfg, 'activation');
          const namingAt = init(this.at(cfg, 'naming', s));
          const activationAt = init(this.at(cfg, 'activation', s));
          const namingInput =
            typeof naming === 'boolean'
              ? undefined
              : input(naming, 'bool', namingAt, 'control-label.label');
          const activationInput =
            typeof activation === 'boolean'
              ? undefined
              : input(activation, 'bool', activationAt, 'control-label.label');
          const meta = (cap.meta ??= {});
          const ins = cap.inputs as IR.CapabilityProp[];
          meta.kind = 'label';
          if (typeof naming === 'boolean') {
            meta.naming = naming;
          } else if (namingInput) {
            ins.push({
              name: 'naming',
              fn: this.readOf(comp, 'label_naming', namingInput, 'bool', namingAt),
              source: this.spanOf(namingAt),
            });
          }
          if (typeof activation === 'boolean') {
            meta.activation = activation;
          } else if (activationInput) {
            ins.push({
              name: 'activation',
              fn: this.readOf(comp, 'label_activation', activationInput, 'bool', activationAt),
              source: this.spanOf(activationAt),
            });
          }
        }),
      });
    }
  }

  defOf(comp: CompBuilder): object {
    const fns = new Map<string, (...a: unknown[]) => unknown>();
    const call = (path: string) =>
      fns.get(path) ??
      fns
        .set(
          path,
          this.authFn(`def.${path}`, (site, ...a) => this.defCall(comp, path, a, site))
        )
        .get(path)!;
    const ns = (n: string) =>
      new Proxy(this.run.obj(), {
        get: (_, m) => (typeof m === 'string' ? call(`${n}.${m}`) : undefined),
      });
    return this.run.obj(
      Object.fromEntries([...DEF_NS.map((n) => [n, ns(n)]), ...DEF_FNS.map((n) => [n, call(n)])])
    );
  }

  defCall(comp: CompBuilder, path: string, a: unknown[], site: ts.CallExpression): unknown {
    const [ns, method] = path.includes('.') ? (path.split('.') as [string, string]) : ['', path];
    const h = (i: number) => this.asHandle(a[i]);
    const need = (v: unknown, code: string, msg: string) =>
      this.fnOf(v, site, code, msg) ?? fail(code, site, msg);
    if (path === 'derive' || path === 'action' || path === 'task') {
      const derived = path === 'derive',
        task = path === 'task',
        name = this.declName(a[0], site.arguments[0] ?? site, path);
      if (task)
        this.setupOptions(a[1], ['policy', 'lifetime'], site.arguments[1] ?? site, 'task', false);
      const policy = task
        ? this.dataOf(pick(a[1], 'policy'), 'The task policy', this.at(a[1], 'policy', site))
        : undefined;
      const lifetime = task
        ? this.dataOf(pick(a[1], 'lifetime'), 'The task lifetime', this.at(a[1], 'lifetime', site))
        : undefined;
      if (
        task &&
        (typeof policy !== 'string' || !['latest', 'serial', 'parallel'].includes(policy))
      )
        fail(
          'producer/task-policy',
          this.at(a[1], 'policy', site),
          'The task needs a declared latest, serial or parallel policy.'
        );
      if (task && lifetime !== undefined && lifetime !== 'view' && lifetime !== 'instance')
        fail(
          'producer/task-lifetime',
          this.at(a[1], 'lifetime', site),
          'The task lifetime is view or instance.'
        );
      const fn = need(
          a[task ? 2 : 1],
          `producer/${path}`,
          `${path} needs ${task ? 'a ' : ''}function.`
        ),
        t0 = path === 'action' && site.typeArguments?.[0];
      const argTypes =
        t0 && ts.isTupleTypeNode(t0)
          ? t0.elements.map((el) =>
              this.lowerType(
                this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el),
                el
              )
            )
          : undefined;
      const rt = derived
        ? this.lowerTypeArg(site, 0, () => this.returnType(fn.decl))
        : task
          ? 'unit'
          : this.lowerTypeArg(site, 1, () => this.returnType(fn.decl));
      const id = comp.nextId(`${derived ? 'drv' : task ? 'tsk' : 'act'}_${name}`);
      comp.behaviors.push(
        this.lowerBehavior(
          comp,
          id,
          name,
          derived ? 'pure' : task ? 'task' : 'action',
          fn.decl,
          rt,
          { argTypes, ...fn, ctxSyms: this.callbackContext(fn.decl) }
        )
      );
      if (task)
        comp.tasks.push({
          fn: id,
          policy: policy as IR.TaskIR['policy'],
          ...(lifetime === 'view' ? { lifetime: 'view' as const } : {}),
          source: this.spanOf(site),
        });
      if (derived) {
        const tsType = site.typeArguments?.[0]
          ? this.checker.getTypeFromTypeNode(site.typeArguments[0])
          : this.checker.getSignatureFromDeclaration(fn.decl)?.getReturnType();
        const literals = stringLiteralsOf(tsType);
        return this.handle({ kind: 'derived', id, type: rt, ...(literals ? { literals } : {}) });
      }
      return this.handle({ kind: task ? 'task' : 'action', id });
    }
    if (path === 'observe') {
      const act = h(1);
      if (act.kind !== 'action') fail('producer/observe', site, 'observe needs action.');
      const actFn = comp.behaviors.find((b) => b.binding.id === act.id),
        items = Array.isArray(a[0]) ? a[0] : [a[0]];
      if (actFn && actFn.params.length > 0)
        fail('producer/observe', site, 'observe action takes no arguments.');
      if (!items.length) fail('producer/observe', site, 'observe needs at least one target.');
      const arg = site.arguments[0],
        argAt = (i: number) =>
          (arg && ts.isArrayLiteralExpression(arg) ? arg.elements[i] : arg) ?? site;
      comp.observers.push({
        watched: items.map((x, i) =>
          this.readOf(comp, `obs_${i}`, this.asHandle(x), 'text', argAt(i))
        ),
        fn: act.id,
        source: this.spanOf(site),
      });
      return;
    }
    if (path === 'rule') {
      const r = a[0],
        rAt = this.run.objNode(r) ?? site,
        style = pick(r, 'style'),
        mv = pick(r, 'material'),
        sAt = init(this.at(r, 'style', site)),
        mAt = init(this.at(r, 'material', site));
      this.setupOptions(r, ['when', 'style', 'material'], rAt, 'rule', false);
      const whenFn =
          this.optFn(r, 'when', site) ??
          fail('producer/rule', rAt, 'A rule needs a when function.'),
        wid = comp.nextId('rule_when');
      if (style !== undefined && mv !== undefined)
        rejectSource(
          DIAGNOSTIC_CODES.ruleTarget,
          'rule',
          rAt,
          'A rule must declare either style or material.'
        );
      let candidate: IR.MaterialCandidate | undefined;
      if (mv !== undefined) {
        if (!comp.capabilities.some((c) => c.kind === 'material'))
          rejectSource(
            DIAGNOSTIC_CODES.materialSlot,
            'material-slot',
            site,
            'Material rules require def.view.material().'
          );
        candidate = this.dataOf(mv, 'Material candidate', mAt) as IR.MaterialCandidate;
        const why = materialError('candidate', candidate);
        if (why)
          rejectSource(DIAGNOSTIC_CODES.materialCandidate, 'material-candidate', mAt, `${why}.`);
      } else if (style === undefined)
        rejectSource(
          DIAGNOSTIC_CODES.materialCandidate,
          'material-candidate',
          rAt,
          'A rule needs a style or a material candidate.'
        );
      this.lowerFn(comp, wid, 'when', 'pure', whenFn, 'bool');
      const when: IR.CapabilityProp = { name: 'when', fn: wid, source: this.spanOf(rAt) };
      comp.capabilities.push(
        style !== undefined
          ? {
              kind: 'style-rule',
              source: this.spanOf(site),
              inputs: [
                when,
                {
                  name: 'style',
                  fn: this.readOf(comp, 'rule_style', this.asHandle(style), 'tokens', sAt),
                  source: this.spanOf(sAt),
                },
              ],
            }
          : {
              kind: 'material-rule',
              source: this.spanOf(site),
              inputs: [when],
              meta: { candidate: candidate! },
            }
      );
      return;
    }
    if (path === 'state.define') {
      this.setupOptions(
        a[1],
        ['initialize', 'constraints'],
        site.arguments[1] ?? site,
        'state.define',
        false
      );
      const name = this.declName(a[0], site.arguments[0] ?? site, 'State'),
        init =
          this.optFn(a[1], 'initialize', site) ??
          fail('producer/state', site, 'Missing initialize.');
      const vt = this.lowerTypeArg(site, 0, () => this.returnType(init.decl)),
        id = comp.nextId(`st_${name}`),
        initId = comp.nextId(`init_${name}`);
      const rawConstraints = pick(a[1], 'constraints');
      let constraints: NumberConstraints | NumberListConstraints | undefined;
      if (rawConstraints !== undefined) {
        const cAt = this.at(a[1], 'constraints', site);
        const isNum = vt === 'number';
        const isNumList = lookupDataType(this.types, vt)?.kind === 'number-list';
        if (!isNum && !isNumList) {
          rejectSource(
            DIAGNOSTIC_CODES.stateConstraint,
            'state',
            cAt,
            `State ${name} constraints require a number or number-list state.`
          );
        }
        const data = this.dataOf(rawConstraints, `State ${name}.constraints`, cAt);
        if (data === undefined) {
          rejectSource(
            DIAGNOSTIC_CODES.stateConstraint,
            'state',
            cAt,
            `State ${name}.constraints must be a static declarative constraint object without functions.`
          );
        }
        try {
          constraints = isNum
            ? validateNumberConstraintsSpec(data, `State ${name}.constraints`)
            : validateNumberListConstraintsSpec(data, `State ${name}.constraints`);
        } catch (error) {
          rejectSource(DIAGNOSTIC_CODES.stateConstraint, 'state', cAt, (error as Error).message);
        }
      }
      this.lowerFn(comp, initId, `init_${name}`, 'init', init, vt);
      comp.fields.push({
        kind: 'state',
        binding: { id, name, type: vt, source: this.spanOf(site) },
        init: initId,
        ...(constraints ? { constraints } : {}),
      });
      const stateTsType = site.typeArguments?.[0]
        ? this.checker.getTypeFromTypeNode(site.typeArguments[0])
        : this.checker.getSignatureFromDeclaration(init.decl)?.getReturnType();
      const stateLiterals = stringLiteralsOf(stateTsType);
      return this.handle({
        kind: 'state',
        id,
        type: vt,
        ...(stateLiterals ? { literals: stateLiterals } : {}),
      });
    }
    if (path === 'props.define') {
      const spec = a[0];
      if (spec === null || typeof spec !== 'object' || Array.isArray(spec) || !this.isData(spec))
        rejectSource(
          DIAGNOSTIC_CODES.propSchema,
          'props',
          site.arguments[0] ?? site,
          'props.define requires a plain property record.'
        );
      const out: Record<string, object> = {};
      for (const [name, pv] of Object.entries(spec)) {
        const at = this.at(spec, name, site),
          source = this.spanOf(at);
        this.setupOptions(
          pv,
          ['type', 'optional', 'controlMode', 'default', 'options', 'constraints', 'empty'],
          at,
          `Prop ${name}`,
          false
        );
        const {
          type: pt,
          optional,
          controlMode: cm,
          default: d,
          options: o,
          constraints: rawConstraints,
          empty: rawEmpty,
        } = (this.dataOf(pv, `Prop ${name}`, at) ??
          fail('producer/props', at, `Prop ${name} needs a spec.`)) as {
          type?: string;
          optional?: boolean;
          controlMode?: IR.InputBinding['controlMode'];
          default?: unknown;
          options?: string[];
          constraints?: unknown;
          empty?: unknown;
        };
        if (!['boolean', 'number', 'string', 'string-list', 'number-list', 'enum'].includes(pt!))
          rejectSource(
            DIAGNOSTIC_CODES.propType,
            'props',
            this.at(pv, 'type', at),
            `Unknown prop type ${String(pt)} for ${name}.`
          );
        if (optional !== undefined && typeof optional !== 'boolean')
          rejectSource(
            DIAGNOSTIC_CODES.propSchema,
            'props',
            this.at(pv, 'optional', at),
            `Prop ${name}.optional must be boolean.`
          );
        if (cm !== undefined && (optional !== true || !['fixed-instance', 'dynamic'].includes(cm)))
          rejectSource(
            DIAGNOSTIC_CODES.propSchema,
            'props',
            this.at(pv, 'controlMode', at),
            `Prop ${name}.controlMode requires an optional prop and a declared policy.`
          );
        if (
          pt === 'enum'
            ? !Array.isArray(o) || !o.length || o.some((x) => typeof x !== 'string')
            : o !== undefined
        )
          rejectSource(
            DIAGNOSTIC_CODES.propSchema,
            'props',
            this.at(pv, 'options', at),
            `Prop ${name} requires enum options only for the enum type.`
          );
        if (optional && (pt === 'enum' || d !== undefined))
          rejectSource(
            DIAGNOSTIC_CODES.propSchema,
            'props',
            at,
            `Optional prop ${name} must be a scalar, number-list, or string-list with no default.`
          );
        let constraints: NumberConstraints | NumberListConstraints | undefined;
        if (rawConstraints !== undefined) {
          const cAt = this.at(pv, 'constraints', at);
          if (pt !== 'number' && pt !== 'number-list') {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              cAt,
              `Prop ${name}.constraints requires a number or number-list prop.`
            );
          }
          try {
            constraints =
              pt === 'number'
                ? validateNumberConstraintsSpec(rawConstraints, `Prop ${name}.constraints`)
                : validateNumberListConstraintsSpec(rawConstraints, `Prop ${name}.constraints`);
          } catch (error) {
            rejectSource(DIAGNOSTIC_CODES.propSchema, 'props', cAt, (error as Error).message);
          }
        }
        if (constraints !== undefined && d !== undefined) {
          const err =
            pt === 'number'
              ? numberConstraintViolation(d, constraints)
              : numberListConstraintViolation(d, constraints);
          if (err) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              this.at(pv, 'default', at),
              `Prop ${name} default violates constraints: ${err}.`
            );
          }
        }
        let empty: AuthoringPropEmptyMode | undefined;
        if (rawEmpty !== undefined) {
          const eAt = this.at(pv, 'empty', at);
          if (
            typeof rawEmpty !== 'string' ||
            !(AUTHORING_PROP_EMPTY_MODES as readonly string[]).includes(rawEmpty)
          ) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              eAt,
              `Prop ${name}.empty must be one of: ${AUTHORING_PROP_EMPTY_MODES.join(', ')}.`
            );
          }
          if (optional === true) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              eAt,
              `Prop ${name}.empty cannot be combined with optional.`
            );
          }
          if (d === undefined) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              eAt,
              `Prop ${name} with empty: 'fallback' requires a default.`
            );
          }
          if (
            pt === 'string-list' &&
            (!Array.isArray(d) ||
              d.some((item) => typeof item !== 'string' || /[\uD800-\uDFFF]/u.test(item)))
          ) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              this.at(pv, 'default', at),
              `Prop ${name} with empty: 'fallback' requires a string list default.`
            );
          }
          if (pt === 'number' && (typeof d !== 'number' || !Number.isFinite(d))) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              this.at(pv, 'default', at),
              `Prop ${name} with empty: 'fallback' requires a finite numeric default.`
            );
          }
          if (
            pt === 'number-list' &&
            (!Array.isArray(d) ||
              d.some((item) => typeof item !== 'number' || !Number.isFinite(item)))
          ) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              this.at(pv, 'default', at),
              `Prop ${name} with empty: 'fallback' requires a finite numeric list default.`
            );
          }
          if (pt === 'enum' && (typeof d !== 'string' || !o!.includes(d))) {
            rejectSource(
              DIAGNOSTIC_CODES.propSchema,
              'props',
              this.at(pv, 'default', at),
              `Prop ${name} default must be one of its declared enum options.`
            );
          }
          empty = rawEmpty as AuthoringPropEmptyMode;
        }
        let vt: IR.ValueType =
          pt === 'boolean'
            ? 'bool'
            : pt === 'number'
              ? 'number'
              : pt === 'string-list'
                ? this.internTextList(source)
                : pt === 'number-list'
                  ? this.internNumberList(source)
                  : 'text';
        const options = pt === 'enum' ? o : undefined;
        if (optional)
          vt = this.internType(`pres:${vt}`, () => ({ kind: 'presence', value: vt, source }));
        if (
          pt === 'string-list' &&
          d !== undefined &&
          (!Array.isArray(d) ||
            d.some((item) => typeof item !== 'string' || /[\uD800-\uDFFF]/u.test(item)))
        ) {
          rejectSource(
            DIAGNOSTIC_CODES.propSchema,
            'props',
            this.at(pv, 'default', at),
            `Prop ${name} default must be a string list.`
          );
        }
        const defVal =
          d === undefined
            ? undefined
            : pt === 'string-list'
              ? ({ kind: 'texts', values: [...(d as readonly string[])] } as IR.LiteralValue)
              : (literal(d) ??
                fail(
                  'producer/props',
                  at,
                  `The compiler cannot carry the default of prop ${name}.`
                ));
        const id = `prop:${name}`;
        comp.props.push({
          id,
          name,
          type: vt,
          source,
          ...(defVal ? { default: defVal } : {}),
          ...(options ? { options } : {}),
          ...(cm ? { controlMode: cm } : {}),
          ...(constraints ? { constraints } : {}),
          ...(empty ? { empty } : {}),
        });
        out[name] = this.handle({
          kind: 'prop',
          id,
          type: vt,
          ...(options ? { literals: options } : {}),
        });
      }
      return this.run.obj(out);
    }
    if (ns === 'expose') {
      if (!['controlled', 'state', 'event', 'action', 'method'].includes(method))
        rejectSource(
          DIAGNOSTIC_CODES.exposeMethod,
          'expose',
          site,
          `Unknown expose operation ${method}.`
        );
      if (method === 'controlled') {
        const pr = h(0),
          sg = h(1),
          lc = a[2] === undefined ? undefined : h(2);
        if (pr.kind !== 'prop' || sg.kind !== 'event' || (lc && lc.kind !== 'state'))
          fail('producer/controlled', site, 'Invalid controlled binding.');
        const prop = comp.props.find((x) => x.id === pr.id),
          pd = lookupDataType(this.types, pr.type),
          pt = pd?.kind === 'presence' ? pd.value : pr.type;
        if (
          lc?.kind === 'state' &&
          comp.fields.find((f) => f.binding.id === lc.id)?.binding.type !== pt
        )
          fail('producer/controlled', site, 'Controlled local state type mismatch.');
        if (prop) {
          if (!prop.controlMode) prop.controlMode = lc ? 'dynamic' : 'fixed-instance';
          else if ((prop.controlMode === 'fixed-instance') !== !lc)
            fail(
              'producer/controlled',
              site,
              'Controlled prop controlMode conflicts with local state.'
            );
        }
        comp.controlled.push({
          prop: pr.id,
          signal: sg.id,
          ...(lc?.kind === 'state' ? { local: lc.id } : {}),
          source: this.spanOf(site),
        });
        return;
      }
      // An exposed key the runtime rejects (not a non-empty string, or exposed twice) is source-invalid.
      const name = a[0] as string,
        x = h(1);
      if (typeof name !== 'string' || !name || comp.exposed.has(name))
        rejectSource(
          DIAGNOSTIC_CODES.exposeKey,
          'expose',
          site.arguments[0] ?? site,
          comp.exposed.has(name)
            ? `${name} is already exposed.`
            : 'Exposed name must be a non-empty string.'
        );
      comp.exposed.add(name);
      if (method === 'event') {
        const vt = this.lowerTypeArg(site, 0, () => 'unit'),
          id = comp.nextId(`ev_${name}`);
        comp.signals.push({ id, name, type: vt, source: this.spanOf(site) });
        return this.handle({ kind: 'event', id, type: vt });
      }
      if (method === 'state' && 'id' in x)
        comp.projections.push({
          name,
          fn:
            x.kind === 'derived'
              ? x.id
              : this.readOf(comp, `proj_${name}`, x, 'text', site.arguments[1] ?? site),
        });
      else if (method === 'action' && x.kind === 'action') comp.actions.push({ name, fn: x.id });
      else if (
        method === 'method' &&
        (x.kind === 'focus-cmd' ||
          x.kind === 'blur-cmd' ||
          x.kind === 'picker-reset' ||
          x.kind === 'text-reset')
      ) {
        const m = (x.cap.meta ??= {}) as {
            command?: string;
            blurCommand?: string;
            reset?: string;
          },
          k = x.kind === 'focus-cmd' ? 'command' : x.kind === 'blur-cmd' ? 'blurCommand' : 'reset';
        if (m[k] !== undefined)
          fail('producer/expose', site, 'One command exposed under two names.');
        m[k] = name;
      } else
        rejectSource(
          DIAGNOSTIC_CODES.exposeHandle,
          'expose',
          site,
          `Invalid handle for expose.${method}.`
        );
      return;
    }
    if (ns === 'event' && (method === 'on' || method === 'onGlobal')) {
      const ev = a[0] as IR.InputEventType,
        act = h(1);
      if (!INPUT_EVENTS.includes(ev) || act.kind !== 'action')
        fail('producer/event', site, `Unsupported event ${String(ev)}.`);
      const source = this.spanOf(site),
        exp = inputFields(ev),
        actionBeh = comp.behaviors.find((b) => b.binding.id === act.id)!,
        resp = a[2];
      let payload: IR.DataRef | undefined;
      if (exp && (actionBeh.params.length > 0 || resp !== undefined)) {
        payload = this.internRecord(
          Object.entries(exp)
            .sort(([x], [y]) => (x < y ? -1 : 1))
            .map(([n, t]) => ({ name: n, type: t, source })),
          source
        );
      }
      let response: IR.EventConnection['response'];
      const pfn = this.optFn(resp, 'preventDefault', site);
      if (pfn) {
        const wid = comp.nextId('resp_pd');
        this.lowerFn(comp, wid, 'preventDefault', 'pure', pfn, 'bool', {
          argTypes: payload ? [payload] : [],
        });
        response = { kind: 'prevent-default', when: wid };
      }
      comp.connections.push({
        event: ev,
        ...(method === 'onGlobal' ? { scope: 'global' } : {}),
        ...(payload ? { payload } : {}),
        fn: act.id,
        ...(response ? { response } : {}),
        source,
      });
      return;
    }
    if (ns === 'lifecycle') {
      if (method !== 'onCreated' && method !== 'onUnmounted')
        rejectSource(
          DIAGNOSTIC_CODES.lifecycleMethod,
          'lifecycle',
          site,
          `Unknown lifecycle operation ${method}.`
        );
      const action = h(0);
      if (action.kind !== 'action')
        rejectSource(
          DIAGNOSTIC_CODES.lifecycleAction,
          'lifecycle',
          site,
          `${method} requires an action handle.`
        );
      (method === 'onCreated' ? comp.created : comp.unmounted).push(action.id);
      return;
    }
    if (ns === 'context') {
      if (method !== 'consume' && method !== 'consumeOptional' && method !== 'provide')
        rejectSource(
          DIAGNOSTIC_CODES.contextMethod,
          'context',
          site,
          `Unknown context operation ${method}.`
        );
      const key = this.ctxKeyOf(a[0], site.arguments[0] ?? site);
      if (method === 'consume') {
        const id = comp.nextId(`ctx_${key.debugName}`);
        const madeKey = this.madeOf(
          a[0],
          ['key'],
          site.arguments[0] ?? site,
          'producer/context-key',
          'Expected createContextKey.'
        );
        const keyTsType = madeKey.site.typeArguments?.[0]
          ? this.checker.getTypeFromTypeNode(madeKey.site.typeArguments[0])
          : undefined;
        const keyLiterals = stringLiteralsOf(keyTsType);
        comp.consumes.push({
          key: key.binding.id,
          binding: { id, name: key.debugName, type: key.binding.type, source: this.spanOf(site) },
        });
        return this.handle({
          kind: 'context',
          id,
          type: key.binding.type,
          ...(keyLiterals ? { literals: keyLiterals } : {}),
        });
      }
      if (method === 'consumeOptional') {
        const id = comp.nextId(`ctx_${key.debugName}`);
        const source = this.spanOf(site);
        const nonePayload = this.internRecord([], source);
        const somePayload = this.internRecord(
          [{ name: 'value', type: key.binding.type, source }],
          source
        );
        const optType = this.internType(`tag:kind:none=${nonePayload}|some=${somePayload}`, () => ({
          kind: 'tagged',
          discriminant: 'kind',
          cases: [
            { tag: 'none', payload: nonePayload, source },
            { tag: 'some', payload: somePayload, source },
          ],
          source,
        }));
        comp.consumes.push({
          key: key.binding.id,
          binding: { id, name: key.debugName, type: optType, source },
          optional: true,
        });
        return this.handle({ kind: 'context', id, type: optType });
      }
      const pf = need(a[1], 'producer/context', 'provide needs a function.');
      const id = comp.nextId(`prov_${key.debugName}`);
      this.lowerFn(comp, id, `provide_${key.debugName}`, 'pure', pf, key.binding.type);
      comp.provides.push({ key: key.binding.id, fn: id, source: this.spanOf(site) });
      return;
    }
    if (path === 'meta.preference') {
      const pk = a[0];
      if (
        typeof pk !== 'string' ||
        !PREFERENCE_KEYS.includes(pk as (typeof PREFERENCE_KEYS)[number])
      )
        rejectSource(
          DIAGNOSTIC_CODES.preferenceKey,
          'preference-key',
          site,
          `Unsupported preference key ${typeof pk === 'string' ? pk : ''}.`
        );
      let domain = comp.domains.find(
        (decl): decl is Extract<IR.DomainDeclaration, { kind: 'preferences' }> =>
          decl.kind === 'preferences'
      );
      if (!domain) {
        domain = { kind: 'preferences', entries: [], source: this.spanOf(site) };
        comp.domains.push(domain);
        if (!comp.capabilities.some((cap) => cap.kind === 'preferences'))
          this.lowerCap(comp, 'preferences', site);
      }
      let entry = domain.entries.find((value) => value.key === pk);
      if (!entry) {
        const name = pk.replace(/[^A-Za-z0-9_]/g, '_');
        const binding: IR.Binding = {
          id: comp.nextId(`st_${name}`),
          name,
          type: 'text',
          source: this.spanOf(site),
        };
        entry = { key: pk, binding };
        domain.entries = [...domain.entries, entry];
      }
      return this.handle({ kind: 'state', id: entry.binding.id, type: 'text' });
    }
    if (ns === 'view' && method === 'focusRoving') {
      const cap = this.lowerCap(comp, 'focusRoving', site, a[0]);
      const roving = this.run.obj({
        focusFirst: this.authFn('focusRoving.focusFirst', () => undefined),
        focusLast: this.authFn('focusRoving.focusLast', () => undefined),
        focusNext: this.authFn('focusRoving.focusNext', () => undefined),
        focusPrev: this.authFn('focusRoving.focusPrev', () => undefined),
        focusSelected: this.authFn('focusRoving.focusSelected', () => undefined),
        configure: this.authFn('focusRoving.configure', () => undefined),
      });
      return this.handle({ kind: 'focus-roving', cap }, roving);
    }
    if (ns === 'view' && Object.hasOwn(CAPABILITY_REGISTRY, method)) {
      const o = a[0],
        val = (k: string) => this.dataOf(pick(o, k), `The ${k}`, this.at(o, k, site));
      if (method === 'overlay') {
        const role = (key: 'trigger' | 'anchor') => {
          const value = val(key);
          return value === undefined ? undefined : this.declName(value, this.at(o, key, site), key);
        };
        const fv = pick(o, 'family'),
          fam = fv === undefined ? undefined : this.familyOf(fv, this.at(o, 'family', site)),
          trigger = fam && role('trigger'),
          anchor = fam && role('anchor');
        this.lowerCap(
          comp,
          'overlay',
          site,
          o,
          fam
            ? {
                regions: {
                  family: fam.id,
                  ...(trigger ? { trigger } : {}),
                  ...(anchor ? { anchor } : {}),
                },
              }
            : undefined
        );
      } else if (method === 'axis') {
        const role = (key: 'inputRole' | 'geometryRole' | 'travelRole') => {
          const value = val(key);
          return value === undefined ? undefined : this.declName(value, this.at(o, key, site), key);
        };
        const fv = pick(o, 'family'),
          fam = fv === undefined ? undefined : this.familyOf(fv, this.at(o, 'family', site)),
          inputRole = fam && role('inputRole'),
          geometryRole = fam && role('geometryRole'),
          travelRole = fam && role('travelRole');
        this.lowerCap(
          comp,
          'axis',
          site,
          o,
          fam
            ? {
                regions: {
                  family: fam.id,
                  ...(inputRole ? { inputRole } : {}),
                  ...(geometryRole ? { geometryRole } : {}),
                  ...(travelRole ? { travelRole } : {}),
                },
              }
            : undefined
        );
      } else if (method === 'material') {
        const material = Object.fromEntries(
            ['source', 'paintReservation'].map((k) => [k, val(k)]).filter((e) => e[1] !== undefined)
          ) as IR.MaterialSlot,
          why = materialError('slot', material);
        if (why)
          rejectSource(
            DIAGNOSTIC_CODES.materialSlot,
            'material-slot',
            this.at(o, pick(o, 'source') !== undefined ? 'source' : 'paintReservation', site),
            `${why}.`
          );
        this.lowerCap(comp, 'material', site, o, { material });
      } else if (method === 'hitParticipation') {
        const modeVal = pick(o, 'mode');
        const modeAt = this.at(o, 'mode', site);
        if (typeof modeVal === 'string') {
          if (!(AUTHORING_HIT_PARTICIPATION_MODES as readonly string[]).includes(modeVal))
            rejectSource(
              DIAGNOSTIC_CODES.hitParticipationMode,
              'hit-participation',
              modeAt,
              `hitParticipation.mode must be one of: ${AUTHORING_HIT_PARTICIPATION_MODES.join(', ')}.`
            );
        } else {
          const handle = this.asHandle(modeVal);
          if (reads(handle)) {
            const dt = lookupDataType(this.types, handle.type);
            const isTextHandle = handle.type === 'text' || dt?.kind === 'text-literal';
            const literals = dt?.kind === 'text-literal' ? [dt.value] : handle.literals;
            if (
              !isTextHandle ||
              !literals ||
              !literals.length ||
              literals.some(
                (candidate) =>
                  !(AUTHORING_HIT_PARTICIPATION_MODES as readonly string[]).includes(candidate)
              )
            ) {
              rejectSource(
                DIAGNOSTIC_CODES.hitParticipationMode,
                'hit-participation',
                modeAt,
                `hitParticipation.mode requires values in ${AUTHORING_HIT_PARTICIPATION_MODES.join(' | ')}.`
              );
            }
          }
        }
        this.lowerCap(comp, 'hitParticipation', site, o);
      } else this.lowerCap(comp, method as IR.CapabilityKind, site, o);
      return;
    }
    if (ns === 'native' && Object.hasOwn(NATIVE_CAPS, method)) {
      const cap = this.lowerCap(comp, NATIVE_CAPS[method]!, site, a[0]);
      if (
        cap.kind === 'text-control' &&
        cap.mode === 'single' &&
        cap.inputs.some((inp) => inp.name === 'rows' || inp.name === 'cols' || inp.name === 'wrap')
      ) {
        rejectSource(
          DIAGNOSTIC_CODES.textControlOptions,
          'native',
          site,
          'native.textControl rows, cols, and wrap require lineMode "multiline".'
        );
      }
      return cap.kind === 'file-picker'
        ? this.run.obj({ reset: this.handle({ kind: 'picker-reset', cap }) })
        : cap.kind === 'text-control'
          ? this.run.obj({ resetValue: this.handle({ kind: 'text-reset', cap }) })
          : undefined;
    }
    if (ns === 'anatomy' && (method === 'claim' || method === 'subscribeParts')) {
      const fam = this.familyOf(a[0], site.arguments[0] ?? site);
      const cap =
        comp.capabilities.find(
          (c): c is IR.CapabilityUse<'anatomy'> => c.kind === 'anatomy' && c.meta?.family === fam.id
        ) ?? this.lowerCap(comp, 'anatomy', site, undefined, { family: fam.id });
      const meta = cap.meta!;
      if (method === 'claim') {
        const role = pick(a[1], 'role');
        if (meta.role !== undefined)
          rejectSource(
            DIAGNOSTIC_CODES.anatomyClaim,
            'anatomy',
            site,
            `Duplicate claim for family ${fam.debugName}.`
          );
        if (typeof role !== 'string' || !fam.roles.some((r) => r.name === role))
          rejectSource(
            DIAGNOSTIC_CODES.anatomyRole,
            'anatomy',
            site,
            `Unknown role ${typeof role === 'string' ? role : ''}.`
          );
        meta.role = role;
        (comp.capNodes ??= new Map()).set(cap, site);
        return;
      }
      const role = this.declName(a[1], site.arguments[1] ?? site, 'Anatomy role'),
        fn =
          this.run.fnInfo(a[2]) &&
          this.fnOf(a[2], site, 'producer/anatomy', 'subscribeParts needs a function.');
      let fnId: string | undefined;
      if (fn) {
        fnId = comp.nextId(`sub_${role}`);
        const partsT = this.internType(`parts:${fam.id}:${role}`, () => ({
          kind: 'parts',
          family: fam.id,
          role,
          source: this.spanOf(site),
        }));
        this.lowerFn(comp, fnId, `sub_${role}`, 'action', fn, 'unit', { argTypes: [partsT] });
      } else {
        const ah = h(2);
        if (ah.kind === 'action') fnId = ah.id;
      }
      if (!fnId)
        rejectSource(
          DIAGNOSTIC_CODES.anatomySubscription,
          'anatomy',
          site,
          'subscribeParts requires a callback or action handle.'
        );
      const subs = (meta.subscriptions ??= []),
        entry = { role, fn: fnId, source: this.spanOf(site) };
      subs.push(entry);
      return this.handle(
        { kind: 'sub-cancel', subs, entry },
        this.run.fn(() => {
          const i = subs.indexOf(entry);
          if (i >= 0) subs.splice(i, 1);
        })
      );
    }
    return fail('producer/setup', site, `The compiler does not know def.${path}.`);
  }

  declName(v: unknown, at: ts.Node, what: string): string {
    return typeof v === 'string' && v
      ? v
      : rejectSource(
          DIAGNOSTIC_CODES.staticName,
          'name',
          at,
          `${what} name must be a non-empty string.`
        );
  }

  compilePrototype(p: Extract<Made, { kind: 'proto' }>, publicName?: string): IR.ComponentBody {
    const call = p.site,
      setup = pick(p.decl, 'setup');
    this.declName(pick(p.decl, 'name'), this.at(p.decl, 'name', call), 'Prototype');
    if (typeof setup !== 'function')
      fail(
        'producer/setup',
        this.at(p.decl, 'setup', call),
        'Setup is not a function the compiler can read.'
      );
    const name =
      publicName ??
      this.exportNameOf(call) ??
      this.ownerName(call)?.text ??
      defaultComponentName(call.getSourceFile().fileName);
    const compId = this.usedCompIds.has(name) ? `${name}_${++this.globalSeq}` : name;
    this.usedCompIds.add(compId);
    const comp: CompBuilder = {
      compId,
      seq: 0,
      nextId: (p) => `${p}:${++comp.seq}`,
      props: [],
      consumes: [],
      provides: [],
      fields: [],
      domains: [],
      signals: [],
      controlled: [],
      capabilities: [],
      behaviors: [],
      tasks: [],
      created: [],
      unmounted: [],
      observers: [],
      connections: [],
      projections: [],
      actions: [],
      exposed: new Set(),
      env: new Map(),
      helperCache: new WeakMap(),
    };
    const prev = this.cur,
      savedStatic = this.staticEnv,
      def = (comp.def = this.defOf(comp));
    this.staticEnv = this.capturedEnv(setup, call);
    this.cur = comp;
    this.setupDepth++;
    let render: unknown;
    try {
      render = this.exec(call, () => this.run.call(setup, def));
    } catch (error) {
      this.staticEnv = savedStatic;
      throw error;
    } finally {
      this.setupDepth--;
      this.cur = prev;
    }
    try {
      comp.renderFn = this.run.fnInfo(render)?.decl;
      if (!comp.renderFn?.body) fail('producer/view', call, 'setup must return renderer.');
      comp.env = this.boundOf(render, call);
      this.staticEnv = new Map([...this.staticEnv, ...this.capturedEnv(render, call)]);
      for (const cap of comp.capabilities) {
        if (cap.kind !== 'anatomy') continue;
        const capNode = comp.capNodes?.get(cap) ?? call;
        const famId = cap.meta?.family,
          roleName = cap.meta?.role;
        const fam = this.families.find((f) => f.id === famId);
        const roleSpec = fam?.roles.find((r) => r.name === roleName);
        if (!fam || !roleSpec)
          rejectSource(
            DIAGNOSTIC_CODES.anatomyRole,
            'anatomy',
            capNode,
            'Anatomy usage requires a valid role claim.'
          );
        const missing = (what: string) =>
          rejectSource(
            DIAGNOSTIC_CODES.anatomyContract,
            'anatomy',
            capNode,
            `Role ${roleSpec.name} requires exposed ${what}.`
          );
        for (const st of roleSpec.states) {
          const proj = comp.projections.find((p) => p.name === st.name);
          const beh = proj && comp.behaviors.find((b) => b.binding.id === proj.fn);
          if (!beh || beh.binding.type !== st.type) missing(`state ${st.name}: ${st.type}`);
        }
        for (const act of roleSpec.actions) {
          const expAct = comp.actions.find((a) => a.name === act.name);
          const beh = expAct && comp.behaviors.find((b) => b.binding.id === expAct.fn);
          if (
            !beh ||
            beh.params.length !== act.params.length ||
            beh.params.some((p, i) => p.type !== act.params[i])
          )
            missing(`action ${act.name}`);
        }
        if (roleSpec.focusSelf) {
          const foc = comp.capabilities.find((c) => c.kind === 'focus');
          if (foc?.meta?.command !== 'focusSelf') missing('method focusSelf');
        }
      }
      const renderer = paramsOf(comp.renderFn)[0]?.name;
      const renderSym = renderer && ts.isIdentifier(renderer) ? this.symOf(renderer) : undefined;
      const vRead = (n: string, e: ts.Expression, t: IR.ValueType, rEnv: StaticEnv) =>
        this.withEnv(new Map([...this.staticEnv, ...rEnv]), () => {
          const h = !renderSym ? this.lookupHandle(comp, e) : undefined;
          if (h && reads(h)) return this.readOf(comp, n, h, t, e);
          const id = comp.nextId(n);
          comp.behaviors.push(
            this.lowerBody(
              comp,
              id,
              n,
              'pure',
              { body: e, parameters: renderSym ? paramsOf(comp.renderFn!) : [], at: e },
              t,
              { ctxSyms: new Set(renderSym ? [renderSym] : []) }
            )
          );
          return id;
        });
      /**
       * Reads an option as the expression it is written as in its entry, lowered at the call: a handle is named there, while
       * evalStatic folds a handle const to the call that made it. Only an entry written in the scope being lowered names its
       * handles: one a folded call wrote names that call's bindings, which comp.env may hold for another call. An entry the
       * renderer's own body wrote lowers there, wherever a helper forwards it.
       */
      const lo = (n: string, v: StaticVal, rEnv: StaticEnv, t?: IR.ValueType) => {
        if (v.kind === 'value') {
          const value = literal(v.value),
            type: IR.ValueType | undefined =
              t ??
              (value?.kind === 'numbers'
                ? this.internNumberList(this.spanOf(v.node))
                : value?.kind === 'texts'
                  ? this.internTextList(this.spanOf(v.node))
                  : value?.kind === 'text'
                    ? 'text'
                    : value?.kind);
          if (!type)
            fail('producer/options', v.node, 'The compiler cannot infer this option value.');
          return this.readOf(comp, n, this.asHandle(v.value), type, v.node);
        }
        const at = v.atEnv === topRenderEnv ? v.atEnv : rEnv,
          p = v.atEnv === at ? v.at : undefined;
        const e =
          p && ts.isPropertyAssignment(p)
            ? p.initializer
            : p && ts.isShorthandPropertyAssignment(p)
              ? p.name
              : fail('producer/options', nodeOf(v), 'The compiler cannot read this option.');
        return vRead(n, e, t ?? this.exprType(e), at);
      };
      const odd = (st: ts.Statement) =>
        fail('producer/view', st, 'The compiler cannot read this statement.');
      const optRead = (
        o: StaticObj | undefined,
        k: string,
        t: IR.ValueType,
        rEnv: StaticEnv,
        n = k
      ) => {
        const v = this.opt(o, k);
        return this.absent(v) ? undefined : lo(n, v!, rEnv, t);
      };
      const optReads = (o: StaticObj | undefined, pre: string, rEnv: StaticEnv) =>
        this.entries(o).map(([name, v]) => ({
          name,
          fn: lo(pre + name, v, rEnv),
          source: this.spanOf(v.at!),
        }));

      const evalRenderArg = (arg: ts.Expression, callerEnv: StaticEnv): StaticVal => {
        const st = this.evalStatic(arg, callerEnv);
        return st?.kind !== 'expr'
          ? (st ?? { kind: 'expr', node: unwrap(arg), env: callerEnv })
          : { ...st, env: st.env ?? callerEnv };
      };
      let slotCount = 0;
      const childExprs = new Map<IR.ChildView, ts.Expression>();
      const isRenderer = (
        e: ts.Expression,
        rEnv: StaticEnv,
        seen = new Set<ts.Symbol>()
      ): boolean => {
        const expression = unwrap(e);
        if (!ts.isIdentifier(expression)) return false;
        const symbol = this.symOf(expression);
        if (!symbol || seen.has(symbol)) return false;
        if (symbol === renderSym) return true;
        seen.add(symbol);
        const value = rEnv.get(symbol);
        return (
          value?.kind === 'expr' &&
          value.node !== expression &&
          isRenderer(value.node, value.env ?? rEnv, seen)
        );
      };
      // `view.svg` or a binding of that capability, never a same-named member of another object.
      const isSvg = (e: ts.Expression, rEnv: StaticEnv): boolean => {
        const expression = unwrap(e),
          value = ts.isIdentifier(expression) && rEnv.get(this.symOf(expression)!);
        return ts.isPropertyAccessExpression(expression)
          ? expression.name.text === 'svg' && isRenderer(expression.expression, rEnv)
          : !!value &&
              value.kind === 'expr' &&
              value.node !== expression &&
              isSvg(value.node, value.env ?? rEnv);
      };
      // Only SVG child positions accept recursively nested geometry lists.
      // Each item keeps the environment of the call that constructed it.
      const geometryItems = (value: StaticVal, env: StaticEnv): IR.Geometry[] => {
        if (value.kind === 'arr') return value.items.flatMap((item) => geometryItems(item, env));
        if (value.kind === 'expr') {
          const nodes = inlineShape(value.node, value.env ?? env, true).svgNodes;
          if (nodes) return nodes;
        }
        fail('producer/svg', nodeOf(value), 'Expected view.svg.*.');
      };
      const inlineShape = (
        expr: ts.Expression,
        rEnv: StaticEnv,
        nestedSvg = false
      ): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } => {
        const u = unwrap(expr);
        if (nestedSvg && ts.isArrayLiteralExpression(u)) {
          const list = this.evalStatic(u, rEnv);
          if (list?.kind === 'arr') return { svgNodes: geometryItems(list, rEnv) };
          fail('producer/svg', u, 'The compiler cannot determine the SVG child list.');
        }
        if (ts.isIdentifier(u)) {
          const s = this.symOf(u);
          const v = s ? (rEnv.get(s) ?? this.evalStatic(u, rEnv)) : undefined;
          if (nestedSvg && v?.kind === 'arr') return { svgNodes: geometryItems(v, rEnv) };
          if (v?.kind === 'expr' && v.node !== u)
            return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
        }
        if (ts.isCallExpression(u)) {
          const pa = calledMember(u);
          if (pa && isSvg(pa.expression, rEnv))
            return { svgNodes: [lowerSvgTag(pa.name.text, u, rEnv, nestedSvg)] };
          if (
            pa &&
            isRenderer(pa.expression, rEnv) &&
            /^(el|slot|child|nativeControl)$/.test(pa.name.text)
          )
            return { viewNode: lowerView(u, rEnv) };
          const cal = ts.isIdentifier(u.expression)
            ? (rEnv.get(this.symOf(u.expression)!) ?? this.evalStatic(u.expression, rEnv))
            : this.evalStatic(u.expression, rEnv);
          // A geometry picked from a table of shape functions by a key known only at run time.
          const ea = cal?.kind === 'expr' ? unwrap(cal.node) : !cal && unwrap(u.expression),
            cEnv = (cal?.kind === 'expr' && cal.env) || rEnv;
          const tab =
            ea &&
            ts.isElementAccessExpression(ea) &&
            readString(ea.argumentExpression) === undefined
              ? this.evalStatic(ea.expression, cEnv)
              : undefined;
          if (
            ea &&
            ts.isElementAccessExpression(ea) &&
            tab?.kind === 'obj' &&
            !tab.partial &&
            tab.props.size
          ) {
            const sel = this.evalStatic(ea.argumentExpression, cEnv);
            const gc: IR.GeometryChoice = {
              kind: 'geometry-choice',
              selector: vRead(
                'geo_sel',
                sel?.kind === 'expr' ? sel.node : ea.argumentExpression,
                'text',
                (sel?.kind === 'expr' && sel.env) || cEnv
              ),
              cases: [...tab.props].map(([key, entry]) => {
                if (entry.kind !== 'fn')
                  fail('producer/view', ea, `Table entry ${key} must be a shape function.`);
                // Use the ordinary helper binder for captures, defaults, locals and all arguments.
                const result = this.evalStatic(u, rEnv, 0, new Set(), entry);
                const children =
                  nestedSvg && result?.kind === 'arr'
                    ? geometryItems(result, rEnv)
                    : result?.kind === 'expr' && result.node !== u
                      ? inlineShape(result.node, result.env ?? rEnv, nestedSvg).svgNodes
                      : undefined;
                return {
                  key,
                  children:
                    children ??
                    fail(
                      'producer/view',
                      entry.decl,
                      `Table entry ${key} must return SVG geometry.`
                    ),
                };
              }),
              source: this.spanOf(u),
            };
            return { svgNodes: [gc] };
          }
          // A helper the compiler reads through its declaration folds as any other call does.
          const v = cal?.kind === 'fn' && this.evalStatic(u, rEnv);
          if (nestedSvg && v && v.kind === 'arr') return { svgNodes: geometryItems(v, rEnv) };
          if (v && v.kind === 'expr' && v.node !== u)
            return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
        }
        return {};
      };
      const lowerSvgTag = (
        rawTag: string,
        expr: ts.CallExpression,
        rEnv: StaticEnv,
        nested = false
      ): IR.Geometry => {
        const tag = (rawTag === 'root' ? 'svg' : rawTag) as IR.SvgTag;
        if (nested && tag === 'svg')
          rejectSource(
            DIAGNOSTIC_CODES.svgNested,
            'svg',
            expr,
            'Nested svg.root is not allowed inside SVG.'
          );
        if (!isSvgTag(tag)) fail('producer/svg', expr, `Unknown svg ${tag}.`);
        checkArguments(expr, tag === 'g' ? 0 : 1, tag === 'svg' || tag === 'g' ? 2 : 1);
        const childArg = expr.arguments[1] && unwrap(expr.arguments[1]);
        return {
          kind: 'svg',
          tag,
          source: this.spanOf(expr),
          attributes: optReads(this.opts(expr.arguments[0], rEnv), 'svg_', rEnv),
          children: childArg
            ? (inlineShape(childArg, rEnv, true).svgNodes ??
              fail('producer/svg', childArg, 'Expected view.svg.*.'))
            : [],
        };
      };
      const lowerView = (raw: ts.Expression, rEnv: StaticEnv): IR.ViewNode => {
        const expr = unwrap(raw);
        if (ts.isIdentifier(expr)) {
          const s = this.symOf(expr);
          const v = s ? (rEnv.get(s) ?? this.evalStatic(expr, rEnv)) : undefined;
          if (v?.kind === 'expr') return lowerView(v.node, v.env ?? rEnv);
        }
        const member = ts.isCallExpression(expr) && calledMember(expr);
        if (ts.isCallExpression(expr) && member) {
          const method = member.name.text;
          if (isSvg(member.expression, rEnv)) return lowerSvgTag(method, expr, rEnv);
          if (!isRenderer(member.expression, rEnv)) {
            const helper = inlineShape(expr, rEnv).viewNode;
            return (
              helper ??
              fail('producer/view', expr, 'This call is not bound to the renderer capability.')
            );
          }
          if (method === 'slot') {
            if (expr.arguments.length)
              rejectSource(
                DIAGNOSTIC_CODES.viewArguments,
                'view',
                expr,
                'slot takes no arguments.'
              );
            if (++slotCount > 1)
              rejectSource(
                DIAGNOSTIC_CODES.slotDuplicate,
                'slot-duplicate',
                expr,
                'Component allows at most one view.slot().'
              );
            return { kind: 'slot', source: this.spanOf(expr) };
          }
          if (method === 'nativeControl') {
            if (expr.arguments.length)
              rejectSource(
                DIAGNOSTIC_CODES.viewArguments,
                'view',
                expr,
                'nativeControl takes no arguments.'
              );
            return {
              kind: 'element',
              tag: 'native-control',
              children: [],
              source: this.spanOf(expr),
            };
          }
          if (method === 'child') {
            if (expr.arguments.length !== 2)
              rejectSource(
                DIAGNOSTIC_CODES.viewArguments,
                'view',
                expr,
                'child requires a prototype and options.'
              );
            // The prototype is a value the renderer or a render helper closes over, one a helper is handed, or the one a call
            // the evaluator folds to made.
            const argNode = unwrap(expr.arguments[0]!),
              sv = this.evalStatic(argNode, rEnv),
              at = sv?.kind === 'expr' ? sv.node : argNode;
            const v =
              (sv?.kind === 'value' ? sv.value : undefined) ??
              this.valueAt(comp, argNode) ??
              this.valueAt(comp, at) ??
              this.sites.get(at);
            const pm = this.madeOf(v, ['proto'], expr, 'producer/child', 'Expected Prototype.');
            const cid = this.once(pm, this.components, () =>
              this.compilePrototype(
                pm,
                ts.isIdentifier(argNode)
                  ? (this.entryExports.get(this.symOf(argNode)!) ?? argNode.text)
                  : undefined
              )
            ).id;
            const opts = this.opts(expr.arguments[1], rEnv),
              key =
                optRead(opts, 'key', 'text', rEnv, 'child_key') ??
                fail('producer/child', expr, 'The compiler cannot read a key for this child.');
            this.checkOptions(opts, ['key', 'props'], 'child');
            const node: IR.ChildView = {
              kind: 'child',
              component: cid,
              key,
              props: optReads(this.obj(this.opt(opts, 'props')), 'cp_', rEnv),
              source: this.spanOf(expr),
            };
            childExprs.set(node, expr);
            return node;
          }
          if (method === 'el') {
            if (expr.arguments.length < 1 || expr.arguments.length > 3)
              rejectSource(
                DIAGNOSTIC_CODES.viewArguments,
                'view',
                expr,
                'el requires a tag and accepts options and children.'
              );
            const tag = this.staticString(expr.arguments[0], rEnv);
            if (tag === undefined)
              fail(
                'producer/view-tag',
                expr.arguments[0]!,
                'The element tag must resolve to a supported portable element; dynamic tag lowering is not implemented.'
              );
            if (!isHtmlTag(tag) || tag === 'native-control')
              fail(
                'producer/view-tag',
                expr.arguments[0]!,
                `The compiler does not support portable element ${tag}.`
              );
            const opts = this.opts(expr.arguments[1], rEnv),
              ka = expr.arguments[2] && unwrap(expr.arguments[2]);
            this.checkOptions(opts, ['style', 'disabled', 'tabIndex'], 'el');
            const kids =
              !ka || this.absent(evalRenderArg(ka, rEnv))
                ? []
                : ts.isArrayLiteralExpression(ka)
                  ? ka.elements
                  : fail('producer/view', ka, 'The compiler cannot read these children.');
            const children: IR.ViewNode[] = kids.map((k) => {
              const ke = unwrap(k as ts.Expression),
                ex = ts.isCallExpression(ke) ? inlineShape(ke, rEnv) : {};
              return (
                ex.svgNodes?.[0] ??
                ex.viewNode ?? {
                  kind: 'text',
                  value: vRead('text', ke, 'text', rEnv),
                  source: this.spanOf(ke),
                }
              );
            });
            return {
              kind: 'element',
              tag,
              children,
              source: this.spanOf(expr),
              style: optRead(opts, 'style', 'tokens', rEnv),
              disabled: optRead(opts, 'disabled', 'bool', rEnv),
              tabIndex: optRead(opts, 'tabIndex', 'number', rEnv),
            };
          }
        } else if (ts.isCallExpression(expr)) {
          const ex = inlineShape(expr, rEnv),
            n = ex.svgNodes?.[0] ?? ex.viewNode;
          if (n) return n;
        }
        fail('producer/view', expr, `Unsupported view ${expr.getText()}.`);
      };
      const topRenderEnv: StaticEnv = new Map(this.staticEnv);
      let rootExpr: ts.Expression | undefined;
      if (ts.isBlock(comp.renderFn.body)) {
        for (const st of comp.renderFn.body.statements) {
          if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
            this.bindConstants(st, topRenderEnv, (init) => evalRenderArg(init, topRenderEnv));
          } else if (ts.isReturnStatement(st) && st.expression) {
            rootExpr = st.expression;
            break;
          } else if (!plain(st)) odd(st);
        }
        if (!rootExpr) fail('producer/view', comp.renderFn, 'Renderer missing return.');
      } else {
        rootExpr = comp.renderFn.body;
      }
      const rootView =
        unwrap(rootExpr).kind === ts.SyntaxKind.NullKeyword
          ? ({
              kind: 'element',
              tag: 'div',
              children: [],
              source: this.spanOf(rootExpr),
            } satisfies IR.HtmlView)
          : (lowerView(rootExpr, topRenderEnv) as IR.RootView);
      const controlIssue = nativeControlIssue(comp.capabilities, rootView);
      if (controlIssue)
        rejectSource(DIAGNOSTIC_CODES.nativeRoot, 'native-control', rootExpr, controlIssue);
      if (comp.capabilities.some((c) => c.kind === 'trigger')) {
        let directTriggers = 0;
        const walkView = (n: IR.ViewNode) => {
          if (n.kind === 'child') {
            const target = this.components.find((c) => c.id === n.component);
            if (target?.capabilities.some((c) => c.kind === 'trigger') && ++directTriggers > 1) {
              rejectSource(
                DIAGNOSTIC_CODES.triggerBranch,
                'trigger-branch',
                childExprs.get(n) ?? rootExpr!,
                'Trigger cannot directly contain multiple trigger children.'
              );
            }
          } else if (n.kind === 'element') {
            n.children.forEach(walkView);
          }
        };
        walkView(rootView);
      }
      return {
        id: comp.compId,
        name,
        source: this.spanOf(call),
        props: comp.props,
        consumes: comp.consumes,
        provides: comp.provides,
        fields: comp.fields,
        ...(comp.domains.length ? { domains: comp.domains } : {}),
        signals: comp.signals,
        ...(comp.controlled.length ? { controlled: comp.controlled } : {}),
        capabilities: comp.capabilities,
        behaviors: comp.behaviors,
        tasks: comp.tasks,
        created: comp.created,
        ...(comp.unmounted.length ? { unmounted: comp.unmounted } : {}),
        ...(comp.observers.length ? { observers: comp.observers } : {}),
        ...(comp.connections.length ? { connections: comp.connections } : {}),
        projections: comp.projections,
        actions: comp.actions,
        view: rootView,
      };
    } finally {
      this.staticEnv = savedStatic;
    }
  }
}

function isPureReExportBarrel(sf: ts.SourceFile): boolean {
  if (sf.statements.length === 0) return false;
  return sf.statements.every(
    (stmt) =>
      (ts.isExportDeclaration(stmt) && Boolean(stmt.moduleSpecifier)) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt)
  );
}

function resolvePureBarrelExport(
  checker: ts.TypeChecker,
  entryFile: ts.SourceFile,
  exportName: string
): { file: ts.SourceFile; exportName: string } {
  let file = entryFile;
  let currentName = exportName;
  const seen = new Set<ts.SourceFile>();
  while (!seen.has(file) && isPureReExportBarrel(file)) {
    seen.add(file);
    let next: { file: ts.SourceFile; exportName: string } | undefined;
    for (const stmt of file.statements) {
      if (!ts.isExportDeclaration(stmt) || !stmt.moduleSpecifier || stmt.isTypeOnly) continue;
      const dep = checker
        .getSymbolAtLocation(stmt.moduleSpecifier)
        ?.declarations?.find(ts.isSourceFile);
      if (!dep || dep.isDeclarationFile) continue;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          if (el.isTypeOnly) continue;
          if (el.name.text === currentName) {
            next = { file: dep, exportName: (el.propertyName ?? el.name).text };
            break;
          }
        }
        if (next) break;
      } else if (!stmt.exportClause && currentName !== 'default') {
        const depSym = checker.getSymbolAtLocation(dep);
        if (depSym && checker.getExportsOfModule(depSym).some((s) => s.name === currentName)) {
          next = { file: dep, exportName: currentName };
          break;
        }
      }
    }
    if (!next) break;
    file = next.file;
    currentName = next.exportName;
  }
  return { file, exportName: currentName };
}

export function produceComponentIR(
  program: ts.Program,
  entry: ComponentEntry
): ComponentProduction {
  const analysis = analyzeProtoProgram(program),
    { sourceClosure } = analysis;
  const sourceErrors = analysis.diagnostics.filter((diag) => diag.category === 'source-invalid');
  if (sourceErrors.length > 0)
    return { status: 'unavailable', diagnostics: sourceErrors, sourceClosure };
  if (!sourceClosure.complete)
    return {
      status: 'unavailable',
      diagnostics: analysis.diagnostics.filter((diag) => diag.category !== 'source-invalid'),
      sourceClosure,
    };

  const cwd = (sourceClosure.configuration.currentDirectory as string) ?? process.cwd();
  const filePath = path.resolve(cwd, entry.fileName),
    entryFile = program.getSourceFile(filePath);
  if (!entryFile) {
    return {
      status: 'unavailable',
      sourceClosure,
      diagnostics: [
        {
          code: DIAGNOSTIC_CODES.missingEntry,
          ruleId: 'proto/entry',
          criterion: [`${FND}LANGUAGE`],
          category: 'compiler-missing',
          severity: 'info',
          message: `Missing entry ${entry.fileName}.`,
          capabilityKey: 'producer/entry',
          trackingRef: TRACKING,
        },
      ],
    };
  }

  try {
    const prod = new ModuleProducer(program, entryFile, cwd);
    const modSym = prod.checker.getSymbolAtLocation(entryFile),
      exportName = entry.exportName ?? 'default';
    const exportDecl = unalias(
      prod.checker,
      modSym && prod.checker.getExportsOfModule(modSym).find((s) => s.name === exportName)
    )?.valueDeclaration;
    const targetExpr =
      exportDecl && ts.isExportAssignment(exportDecl) && !exportDecl.isExportEquals
        ? exportDecl.expression
        : exportDecl && ts.isVariableDeclaration(exportDecl)
          ? exportDecl.initializer
          : undefined;
    const callee =
      targetExpr && ts.isCallExpression(unwrap(targetExpr))
        ? prod.symOf((unwrap(targetExpr) as ts.CallExpression).expression)
        : undefined;
    if (
      callee?.name === 'definePrototype' &&
      !isCanonicalTsPath(
        callee.declarations?.[0]?.getSourceFile().fileName ?? '',
        AUTHORING_DECLARATIONS
      )
    )
      fail(
        'producer/authoring-origin',
        exportDecl!,
        'definePrototype must resolve to @proto.ui/core/authoring.'
      );
    const { file: execFile, exportName: execExport } = resolvePureBarrelExport(
      prod.checker,
      entryFile,
      exportName
    );
    const pm = prod.madeOf(
      prod.exec(execFile, () => prod.run.exportsOf(execFile))[execExport],
      ['proto'],
      exportDecl ?? entryFile,
      'producer/entry',
      `Export ${exportName} is not a Prototype.`
    );
    const rootName =
      entry.publicName ?? (exportName === 'default' ? defaultComponentName(filePath) : exportName);
    const component: IR.ComponentIR = {
      version: IR_VERSION,
      ...prod.compilePrototype(pm, rootName),
      ...(prod.families.length ? { families: prod.families } : {}),
      types: prod.types,
      keys: prod.keys,
      externs: prod.externs,
      components: prod.components,
    };
    try {
      validateComponent(component);
    } catch (error) {
      const diagnostic =
        error instanceof ComponentIRDiagnostic
          ? error
          : new ComponentIRDiagnostic(
              'compiler-missing',
              undefined,
              `IR validation failed: ${error instanceof Error ? error.message : String(error)}`,
              [],
              'compiler-missing'
            );
      // Validation describes our lowering. A malformed IR does not establish
      // that the original TypeScript violated the authoring contract.
      const category =
        diagnostic.category === 'invalid-ir' ? 'compiler-missing' : diagnostic.category;
      const span = diagnostic.source;
      const files = span
        ? program.getSourceFiles().filter((file) => prod.sourceName(file.fileName) === span.file)
        : [];
      // External modules can share the same shortened name. Never attribute
      // their offsets to an arbitrary file with that basename.
      const sourceFile = span && files.length === 1 ? files[0]! : undefined;
      const located =
        span && sourceFile ? locationOf(sourceFile, span.start, span.end - span.start) : undefined;
      // A resolved location replaces the class's offset prefix. An unresolved
      // or ambiguous span stays in the message rather than being misattributed.
      const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
      const location = located ?? (span ? undefined : nodeLoc(exportDecl ?? entryFile));
      return {
        status: 'unavailable',
        sourceClosure,
        diagnostics: [
          {
            code: diagnostic.code,
            ruleId: 'proto/checked-ir',
            criterion: [`${FND}IR`, `${FND}DIAGNOSTICS`],
            category,
            severity: category === 'source-invalid' ? 'error' : 'info',
            message:
              located && diagnostic.message.startsWith(prefix)
                ? diagnostic.message.slice(prefix.length)
                : diagnostic.message,
            ...(location ? { location } : {}),
            callChain: [...diagnostic.bindings],
            capabilityKey: `producer/checked-ir/${diagnostic.code}`,
            trackingRef: TRACKING,
          },
        ],
      };
    }
    return {
      status: 'produced',
      sourceClosure,
      component,
      declarations: prod.declarations,
      diagnostics: [],
    };
  } catch (error) {
    if (error instanceof ProducerIssue) {
      return {
        status: 'unavailable',
        sourceClosure,
        diagnostics: [
          {
            code: error.code,
            ruleId: error.capabilityKey ? `proto/${error.capabilityKey}` : 'proto/producer',
            criterion: [`${FND}LANGUAGE`, `${FND}VALUES`],
            category: error.category,
            severity: error.category === 'source-invalid' ? 'error' : 'info',
            message: error.message,
            location: nodeLoc(error.node),
            ...(error.capabilityKey
              ? { capabilityKey: error.capabilityKey, trackingRef: TRACKING }
              : {}),
          },
        ],
      };
    }
    throw error;
  }
}
