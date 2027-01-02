/**
 * Shared types, constants, diagnostic helpers, and host interface for the HIR producer.
 * Leaf module: imports no sibling modules under `./producer/`.
 */
import path from 'node:path';
import ts from 'typescript';
import {
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_DEF_METHODS,
  AUTHORING_DEF_NAMESPACES,
  AUTHORING_TRAIT_EXPORTS,
  type AuthoringAccessibleStateKey,
} from '@proto.ui/core/internal';
import {
  DIAGNOSTIC_CODES,
  type ProtoDiagnosticCategory,
  type ProtoDiagnosticCode,
} from '../diagnostic-catalog.ts';
import { unwrap, type ProtoDiagnostic, type ProtoSourceClosure } from '../frontend.ts';
import { numberBits } from '../ir.ts';
import type * as IR from '../ir.ts';
import type { SetupRun } from '../setup-run.ts';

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
  | {
      status: 'unavailable';
      component?: undefined;
      diagnostics: ProtoDiagnostic[];
      /** Host resource-limit failure such as a setup timeout; callers must not cache it. */
      transient?: true;
    }
);

export const SK = ts.SyntaxKind;
export const TF = ts.TypeFlags;
export const FND = 'C-COMPILER-FOUNDATION-0001-';
export const TRACKING = 'proto-compiler/slim-90';

export class ProducerIssue extends Error {
  readonly code: ProtoDiagnosticCode;
  readonly category: ProtoDiagnosticCategory;
  readonly capabilityKey: string;
  readonly node: ts.Node;
  /** True for host resource limits (such as a setup timeout), not deterministic source evidence. */
  readonly transient: boolean;
  constructor(
    code: ProtoDiagnosticCode,
    category: ProtoDiagnosticCategory,
    capabilityKey: string,
    node: ts.Node,
    message: string,
    transient = false
  ) {
    super(message);
    this.code = code;
    this.category = category;
    this.capabilityKey = capabilityKey;
    this.node = node;
    this.transient = transient;
  }
}

export function fail(capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue(
    DIAGNOSTIC_CODES.compilerMissing,
    'compiler-missing',
    capabilityKey,
    node,
    message
  );
}

export function failResourceLimit(capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue(
    DIAGNOSTIC_CODES.compilerMissing,
    'compiler-missing',
    capabilityKey,
    node,
    message,
    true
  );
}

export function rejectSource(
  code: ProtoDiagnosticCode,
  capabilityKey: string,
  node: ts.Node,
  message: string
): never {
  throw new ProducerIssue(code, 'source-invalid', capabilityKey, node, message);
}

export function rejectAnatomy(code: ProtoDiagnosticCode, at: ts.Node, message: string): never {
  return rejectSource(code, 'anatomy', at, message);
}

export const readString = (expr?: ts.Expression): string | undefined => {
  const u = expr && unwrap(expr);
  return u && ts.isStringLiteralLike(u) ? u.text : undefined;
};

export const readNumber = (expr?: ts.Expression): number | undefined => {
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

export const readBool = (expr?: ts.Expression): boolean | undefined => {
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

export function defaultComponentName(fileName: string): string {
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

export const BIN_OPS: Partial<Record<ts.SyntaxKind, IR.BinOp>> = {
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

export const TRAIT_CAPS: Record<
  (typeof AUTHORING_TRAIT_EXPORTS)[number],
  { kind: IR.CapabilityKind; takesConfig?: boolean }
> = {
  asFocusable: { kind: 'focus' },
  asAccessible: { kind: 'accessible' },
  asTrigger: { kind: 'trigger' },
  asControlLabel: { kind: 'control-label' },
  asFocusScope: { kind: 'focusScope', takesConfig: true },
};

/** What a state of each kind may be read from. Text of a state with listed values must stay within them. */
export const ACCESSIBLE_STATE_READS: Record<
  (typeof AUTHORING_ACCESSIBLE_STATE_SPECS)[AuthoringAccessibleStateKey]['kind'],
  { types: readonly ('bool' | 'number' | 'text')[]; label: (values: string) => string }
> = {
  boolean: { types: ['bool'], label: () => 'boolean' },
  'finite-number': { types: ['number'], label: () => 'numeric' },
  'table-count': { types: ['number'], label: () => 'numeric' },
  'positive-int': { types: ['number'], label: () => 'numeric' },
  text: { types: ['text'], label: () => 'string' },
  enum: { types: ['text'], label: (values) => values },
  'bool-or-enum': { types: ['bool', 'text'], label: (values) => `boolean or ${values}` },
};

export const NATIVE_CAPS: Record<string, IR.CapabilityKind> = {
  textControl: 'text-control',
  imageView: 'image-view',
  filePicker: 'file-picker',
};

export const ROVING_MOVES = ['focusFirst', 'focusLast', 'focusNext', 'focusPrev', 'focusSelected'];
export const OVERLAY_VIEW_METHODS = ['openOverlay', 'close', 'toggle', 'isOpen'] as const;
export const FOCUS_SCOPE_VIEW_METHODS = [
  'activate',
  'deactivate',
  'isActive',
  'configure',
  ...ROVING_MOVES,
] as const;

export const CONTEXT_TYPES = new Set([
  'ReadContext',
  'ActionContext',
  'TaskContext',
  'InputReadContext',
  'Renderer',
]);

export type StaticEnv = Map<ts.Symbol, StaticVal>;

/** `at` is the object entry a value was written in; `partial` is the entry that hides keys the compiler cannot read. */
export type StaticVal = (
  | { kind: 'expr'; node: ts.Expression; env?: StaticEnv }
  | { kind: 'value'; value: unknown; node: ts.Node }
  | { kind: 'obj'; props: Map<string, StaticVal>; node: ts.Node; partial?: ts.Node }
  | { kind: 'arr'; items: StaticVal[]; node: ts.Node; staticRestLength?: true }
  | { kind: 'fn'; decl: ts.FunctionLikeDeclaration; env: StaticEnv; value?: unknown }
  | { kind: 'mod'; sym: ts.Symbol }
) & { at?: ts.Node; atEnv?: StaticEnv };

export type StaticObj = Extract<StaticVal, { kind: 'obj' }>;

/** Where a static value was written: what a diagnostic points at, and what a read lowered at the call lowers. */
export const nodeOf = (v: StaticVal): ts.Node =>
  v.kind === 'fn'
    ? (v.at ?? v.decl)
    : v.kind === 'mod'
      ? (v.at ?? v.sym.declarations![0]!)
      : (v.kind === 'obj' && v.partial) || v.node;

export const leaf = (v?: StaticVal) => (v?.kind === 'expr' ? unwrap(v.node) : undefined);

/** Any statement but these, a const or the return could change what a fold reads. */
export const plain = (st: ts.Statement) =>
  [
    SK.FunctionDeclaration,
    SK.InterfaceDeclaration,
    SK.TypeAliasDeclaration,
    SK.EmptyStatement,
  ].includes(st.kind);

/** The parameters a call's arguments bind to; `this` takes none. */
export const paramsOf = (fn: ts.SignatureDeclarationBase) =>
  fn.parameters.filter((p) => !ts.isIdentifier(p.name) || p.name.text !== 'this');

/** Bind in declaration order, before erasing any Context or handle operands.
 * Defaults belong to the consuming environment. A rest parameter owns the
 * entire remaining tail, including the empty tail. Return the first surplus. */
export function bindCallArguments<T>(
  parameters: readonly ts.ParameterDeclaration[],
  args: readonly T[],
  bind: (parameter: ts.ParameterDeclaration, value: T | undefined) => void,
  rest: (parameter: ts.ParameterDeclaration, start: number) => void
): number {
  let next = 0;
  for (const parameter of parameters) {
    if (parameter.dotDotDotToken) {
      rest(parameter, next);
      return args.length;
    }
    bind(parameter, args[next++]);
  }
  return next;
}

export const local = (d?: ts.Node): d is ts.FunctionLikeDeclaration =>
  !!d && ts.isFunctionLike(d) && 'body' in d && !!d.body && !d.getSourceFile().isDeclarationFile;

/** Parentheses and type assertions preserve the receiver. Optional calls also need a guard. */
export function calledMember(call: ts.CallExpression) {
  const target = unwrap(call.expression);
  return ts.isPropertyAccessExpression(target) &&
    !ts.isOptionalChain(target) &&
    !ts.isOptionalChain(call)
    ? target
    : undefined;
}

export function checkArguments(call: ts.CallExpression, min: number, max = min): void {
  if (call.arguments.length < min || call.arguments.length > max)
    rejectSource(
      DIAGNOSTIC_CODES.operationArguments,
      'arguments',
      call.arguments[max] ?? call,
      `${call.expression.getText()} expects ${min === max ? min : `${min} to ${max}`} arguments.`
    );
}

export const scalarOf = (v?: StaticVal) =>
  v?.kind === 'value' ? v.value : (readString(leaf(v)) ?? readNumber(leaf(v)) ?? readBool(leaf(v)));

/** A real function body or a render-region expression, with its actual source and parameter scope. */
export interface BehaviorSource {
  body: ts.ConciseBody;
  parameters: readonly ts.ParameterDeclaration[];
  at: ts.Node;
}

export interface BehaviorOptions {
  ctxSyms?: ReadonlySet<ts.Symbol>;
  bound?: Map<ts.Symbol, HandleValue>;
  env?: StaticEnv;
  argTypes?: IR.ValueType[];
  /** The host calls this body, so it owns its defaults. A helper's caller supplies them. */
  entry?: boolean;
}

export const unionOf = (t: ts.Type): ts.Type[] => (t.isUnion() ? t.types : [t]);

export function stringLiteralsOf(type: ts.Type | undefined): readonly string[] | undefined {
  if (!type) return undefined;
  const parts = unionOf(type);
  if (!parts.length || !parts.every((part) => part.isStringLiteral())) return undefined;
  return [...new Set(parts.map((part) => (part as ts.StringLiteralType).value))];
}

export type HandleValue =
  | {
      kind: 'prop' | 'state' | 'context' | 'derived' | 'event';
      id: string;
      type: IR.ValueType;
      literals?: readonly string[];
    }
  | { kind: 'callbacks'; id: string; payload: readonly IR.ValueType[] }
  | { kind: 'action' | 'task'; id: string; payload?: readonly IR.ValueType[] }
  | { kind: 'focus-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'blur-cmd'; cap: IR.CapabilityUse<'focus'> }
  | { kind: 'focus-roving'; cap: IR.CapabilityUse<'focusRoving'> }
  | { kind: 'overlay-view'; cap: IR.CapabilityUse<'overlay'> }
  | { kind: 'focus-scope-view'; cap: IR.CapabilityUse<'focusScope'> }
  | { kind: 'scroll-command'; op: IR.ScrollCommand; cap: IR.CapabilityUse<'scroll'> }
  | { kind: 'scroll-request'; cap: IR.CapabilityUse<'scroll'> }
  | { kind: 'presence-view'; cap: IR.CapabilityUse<'presence'> }
  | { kind: 'presence-controls'; cap: IR.CapabilityUse<'presence'> }
  | { kind: 'presence-owner'; cap: IR.CapabilityUse<'presence'> }
  | { kind: 'picker-reset'; cap: IR.CapabilityUse<'file-picker'> }
  | { kind: 'text-reset' | 'text-select'; cap: IR.CapabilityUse<'text-control'> }
  | {
      kind: 'sub-cancel';
      subs: { role: string; fn: string }[];
      entry: { role: string; fn: string };
    }
  | { kind: 'value'; value: unknown };

export type Made =
  | { kind: 'proto'; site: ts.CallExpression; decl: unknown }
  | { kind: 'key'; site: ts.CallExpression; name: unknown }
  | { kind: 'family'; site: ts.CallExpression; name: unknown; spec: unknown }
  | { kind: 'extern'; site: ts.CallExpression; decl: unknown }
  | { kind: 'decoration' }
  | { kind: 'delay' };

/** What `tw` made: the runtime's `{ kind: 'tw', tokens }`, recognised by where it came from. */
export const TW = new WeakMap<object, string[]>();

export const twTokens = (t: unknown[]) => {
  const all = t.join(' ').trim();
  return all ? all.split(/\s+/) : [];
};

export const literal = (v: unknown): Exclude<IR.LiteralValue, { kind: 'texts' }> | undefined =>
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

export const reads = (
  h: HandleValue
): h is {
  kind: 'prop' | 'state' | 'context' | 'derived';
  id: string;
  type: IR.ValueType;
  literals?: readonly string[];
} => /^(prop|state|context|derived)$/.test(h.kind);

export const DEF_NS = AUTHORING_DEF_NAMESPACES;
export const DEF_FNS = AUTHORING_DEF_METHODS;

export const pick = (o: unknown, k: string): unknown =>
  o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined;

export const init = (n: ts.Node): ts.Node => (ts.isPropertyAssignment(n) ? n.initializer : n);

export interface CapturedFn {
  decl: ts.FunctionLikeDeclaration;
  bound: Map<ts.Symbol, HandleValue>;
  env: StaticEnv;
}

export interface CompBuilder {
  compId: string;
  seq: number;
  nextId: (prefix: string) => string;
  props: IR.InputBinding[];
  consumes: IR.ContextRead[];
  provides: IR.ContextProvide[];
  callbackLists?: Map<string, { handle: object; source: IR.SourceSpan }>;
  actionConsumers?: Map<string, ts.Expression>;
  actionProviders?: Map<string, { binding: IR.Binding; seeds: Set<string>; at: ts.Expression }>;
  fields: IR.InitialField[];
  domains: IR.DomainDeclaration[];
  signals: IR.Binding[];
  controlled: IR.ControlledPair[];
  capabilities: IR.CapabilityUse[];
  behaviors: IR.Behavior[];
  tasks: IR.TaskIR[];
  created: string[];
  mounted: string[];
  updated: string[];
  unmounted: string[];
  beforeDispose: string[];
  observers: IR.ChangeObserver[];
  connections: IR.EventConnection[];
  projections: IR.NamedBehavior[];
  actions: IR.NamedBehavior[];
  exposed: Set<string>;
  /** Each resolved hook caller installs once; distinct callers cannot share a public name. */
  def?: object;
  decorations?: Map<unknown, string>;
  hooks?: Map<string, { caller: object; installed: boolean; result?: unknown }>;
  env: Map<ts.Symbol, HandleValue>;
  helperCache: WeakMap<object, Map<IR.ValueType, string>>;
  /** Helpers with handles of the caller bound into them, by their source and then their text. */
  specialized: WeakMap<object, Map<string, IR.Behavior>>;
  capNodes?: Map<IR.CapabilityUse, ts.Node>;
  traits?: Map<string, unknown>;
}

/** Shared producer state and services consumed by sub-modules without circular imports. */
/** The name, the value and the source of one option that the call holds in an inner record. */
export type CapabilityEntry = [name: string, value: unknown, at: ts.Node];

export interface ProducerHost {
  readonly checker: ts.TypeChecker;
  readonly rootDir: string;
  readonly entryFile: ts.SourceFile;
  readonly types: IR.DataType[];
  readonly typeKeys: Map<string, IR.DataRef>;
  readonly keys: IR.ContextKeyIR[];
  readonly declarations: Map<string, DeclarationSite>;
  readonly externs: IR.ExternIR[];
  readonly families: IR.AnatomyFamilyIR[];
  readonly components: IR.ComponentBody[];
  readonly lowered: Map<Made, unknown>;
  readonly begun: Set<Made>;
  readonly usedCompIds: Set<string>;
  readonly entryExports: Map<ts.Symbol, string>;
  staticEnv: StaticEnv;
  readonly writes: Map<ts.Symbol, boolean>;
  readonly handles: WeakMap<object, HandleValue>;
  readonly made: WeakMap<object, Made>;
  readonly sites: Map<ts.Node, object | null>;
  readonly run: SetupRun;
  cur?: CompBuilder;
  setupDepth: number;
  /** A `defineAsHook` setup runs with the component builder but is not a component target itself. */
  hookDepth: number;
  globalSeq: number;

  ownerName(call: ts.CallExpression): ts.Identifier | undefined;
  declare(id: string, call: ts.CallExpression): string;
  exportNameOf(call: ts.CallExpression): string | undefined;
  spanOf(node: ts.Node): IR.SourceSpan;
  symOf(node: ts.Node): ts.Symbol | undefined;
  typeOf(node: ts.Node): ts.Type;
  authName(expr: ts.Expression): string | undefined;
  authContext(type: ts.Type): boolean;
  callbackContext(fn: ts.FunctionLikeDeclaration): ReadonlySet<ts.Symbol>;
  declName(v: unknown, at: ts.Node, what: string): string;

  known(expr: ts.Expression, what: string): unknown;
  data(v: StaticVal | undefined, what: string): unknown;
  opts(arg: ts.Expression | undefined, env: StaticEnv): StaticObj | undefined;
  obj(v: StaticVal | undefined, at?: ts.Node): StaticObj | undefined;
  opt(o: StaticObj | undefined, key: string): StaticVal | undefined;
  entries(o: StaticObj | undefined): [string, StaticVal][];
  checkOptions(o: StaticObj | undefined, keys: readonly string[], what: string): void;
  setupOptions(
    o: unknown,
    keys: readonly string[],
    at: ts.Node,
    what: string,
    optional?: boolean
  ): [string, unknown][];
  calleeOf(call: ts.CallExpression): Extract<StaticVal, { kind: 'fn' }> | undefined;
  absent(v: StaticVal | undefined): boolean;
  nil(n?: ts.Node): boolean;
  staticString(expr?: ts.Expression, env?: StaticEnv): string | undefined;
  keyOf(name: ts.PropertyName, env?: StaticEnv, depth?: number): string | undefined;
  evalStatic(
    expr: ts.Expression,
    env: StaticEnv,
    depth?: number,
    active?: Set<ts.FunctionLikeDeclaration>,
    selectedCallee?: Extract<StaticVal, { kind: 'fn' }>
  ): StaticVal | undefined;
  bindConstants(
    st: ts.VariableStatement,
    env: StaticEnv,
    evaluate: (e: ts.Expression) => StaticVal
  ): void;

  internRecord(fields: readonly IR.DataField[], source: IR.SourceSpan): IR.DataRef;
  internTagged(
    discriminant: string,
    cases: readonly IR.TaggedCase[],
    source: IR.SourceSpan
  ): IR.DataRef;
  internPart(kind: 'part' | 'parts', family: string, role: string, at: ts.Node): IR.DataRef;
  internPresence(value: IR.ValueType, source: IR.SourceSpan): IR.DataRef;
  internNullable(value: IR.ValueType, source: IR.SourceSpan): IR.DataRef;
  internTextList(source: IR.SourceSpan): IR.DataRef;
  internNumberList(source: IR.SourceSpan): IR.DataRef;
  lowerType(type: ts.Type, node: ts.Node, widen?: boolean, active?: Set<ts.Type>): IR.ValueType;
  lowerTypeArg(call: ts.CallExpression, index: number, fallback: () => IR.ValueType): IR.ValueType;
  exprType(expr: ts.Expression, expected?: IR.ValueType): IR.ValueType;

  madeOf<K extends Made['kind']>(
    v: unknown,
    kinds: readonly K[],
    at: ts.Node,
    code: string,
    msg: string
  ): Extract<Made, { kind: K }>;
  once<T>(m: Made, list: T[], f: () => T): T;
  ctxKeyOf(v: unknown, at: ts.Node): IR.ContextKeyIR;
  externOf(v: unknown, at: ts.Node): IR.ExternIR;
  familyOf(v: unknown, at: ts.Node): IR.AnatomyFamilyIR;

  refOf(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined;
  lookupHandle(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined;
  valueAt(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): unknown;
  litOf(v: unknown, expected?: IR.ValueType): { expr: IR.Expr; type: IR.ValueType } | undefined;
  withEnv<T>(env: StaticEnv | undefined, f: () => T): T;

  lowerBehavior(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    fn: ts.FunctionLikeDeclaration,
    retType: IR.ValueType,
    opts?: BehaviorOptions
  ): IR.Behavior;
  lowerBody(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    source: BehaviorSource,
    retType: IR.ValueType,
    opts?: BehaviorOptions
  ): IR.Behavior;
  readOf(
    comp: CompBuilder,
    name: string,
    h: HandleValue,
    expected: IR.ValueType,
    at: ts.Node
  ): string;

  lowerCap<K extends IR.CapabilityKind>(
    comp: CompBuilder,
    kind: K,
    callNode: ts.Node,
    o?: unknown,
    meta?: IR.CapabilityUse<K>['meta'],
    more?: readonly CapabilityEntry[]
  ): IR.CapabilityUse<K>;

  textValues(h: HandleValue): readonly string[] | undefined;
  valuesIn(h: HandleValue, allowed: readonly string[]): boolean;
  literalsOf(
    call: ts.CallExpression,
    fn?: ts.SignatureDeclaration
  ): { literals?: readonly string[] };
  asHandle(v: unknown): HandleValue;
  handle<T extends object>(h: HandleValue, obj?: T): T;
  make(m: Made): object;
  at(o: unknown, key: string, fallback: ts.Node): ts.Node;
  dataOf(v: unknown, what: string, at: ts.Node): unknown;
  isData(v: object): boolean;
  returnType(decl: ts.FunctionLikeDeclaration): IR.ValueType;
  fnOf(v: unknown, at: ts.Node, code: string, msg: string): CapturedFn | undefined;
  optFn(o: unknown, k: string, site: ts.Node): CapturedFn | undefined;
  lowerFn(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    f: CapturedFn,
    rt: IR.ValueType,
    o?: { argTypes?: IR.ValueType[] }
  ): void;
  bindCaptures(fn: unknown, at: ts.Node, bound: Map<ts.Symbol, HandleValue>): void;
  exec<T>(at: ts.Node, f: () => T): T;
  authFn(
    label: string,
    impl: (site: ts.CallExpression, ...a: unknown[]) => unknown
  ): (...a: unknown[]) => unknown;
  compilePrototype(p: Extract<Made, { kind: 'proto' }>, publicName?: string): IR.ComponentBody;
}
