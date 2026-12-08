/**
 * Direct TypeScript AST -> Structured HIR (version 6) producer.
 * Shares frontend analysis, authoring-symbol resolution, and capability metadata.
 */
import path from 'node:path';
import ts from 'typescript';
import {
  CAPABILITY_REGISTRY,
  isSvgTag,
  PREFERENCE_KEYS,
  type CapabilityInputKind,
} from './capabilities.ts';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  findObjectProp,
  getAuthoringExports,
  getAuthoringName,
  getObjectPropExpr,
  isAuthHandle,
  nodeLoc,
  PRELUDE_PATH,
  resolveConstExpr,
  staticPropertyName,
  unalias,
  unwrap,
  type ProtoDiagnostic,
  type ProtoSourceClosure,
} from './frontend.ts';
import { INPUT_EVENTS, inputFields, lookupDataType, numberBits, PROTO_TARGETS } from './ir.ts';
import type * as IR from './ir.ts';

export { AUTHORING_DECLARATIONS };
export interface ComponentEntry {
  fileName: string;
  exportName?: string;
  publicName?: string;
}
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
  constructor(
    code: string,
    category: ProtoDiagnostic['category'],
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
  throw new ProducerIssue('PUI_COMPILER_MISSING', 'compiler-missing', capabilityKey, node, message);
}
function rejectSource(code: string, capabilityKey: string, node: ts.Node, message: string): never {
  throw new ProducerIssue(code, 'source-invalid', capabilityKey, node, message);
}

const asObj = (expr?: ts.Expression): ts.ObjectLiteralExpression | undefined => {
  const u = expr && unwrap(expr);
  return u && ts.isObjectLiteralExpression(u) ? u : undefined;
};
const asArr = (expr?: ts.Expression): ts.ArrayLiteralExpression | undefined => {
  const u = expr && unwrap(expr);
  return u && ts.isArrayLiteralExpression(u) ? u : undefined;
};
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

function objectEntries(obj: ts.ObjectLiteralExpression) {
  const out: { name: string; expr: ts.Expression; node: ts.ObjectLiteralElementLike }[] = [];
  for (const prop of obj.properties) {
    const name =
      ts.isPropertyAssignment(prop) || ts.isMethodDeclaration(prop)
        ? staticPropertyName(prop.name)
        : ts.isShorthandPropertyAssignment(prop)
          ? prop.name.text
          : undefined;
    const expr = ts.isPropertyAssignment(prop)
      ? prop.initializer
      : ts.isShorthandPropertyAssignment(prop)
        ? prop.name
        : undefined;
    if (name && expr) out.push({ name, expr, node: prop });
  }
  return out;
}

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
  string,
  {
    kind: IR.CapabilityKind;
    handleKind?: 'focus' | 'accessible' | 'control-label';
    takesConfig?: boolean;
  }
> = {
  asFocusable: { kind: 'focus', handleKind: 'focus' },
  asAccessible: { kind: 'accessible', handleKind: 'accessible' },
  asTrigger: { kind: 'trigger' },
  asControlLabel: { kind: 'control-label', handleKind: 'control-label' },
  asFocusScope: { kind: 'focusScope', takesConfig: true },
};
const NATIVE_CAPS: Record<string, IR.CapabilityKind> = {
  textControl: 'text-control',
  imageView: 'image-view',
  filePicker: 'file-picker',
};
const isContextParam = (type: ts.Type) =>
  /^(ReadContext|ActionContext|TaskContext|InputReadContext|Renderer)$/.test(
    type.symbol?.name ?? ''
  );

type StaticEnv = Map<ts.Symbol, StaticVal>;
type StaticVal =
  | { kind: 'expr'; node: ts.Expression; env?: StaticEnv; allocKey?: string }
  | { kind: 'proto'; call: ts.CallExpression; env: StaticEnv; key: string }
  | { kind: 'hook'; call: ts.CallExpression; env: StaticEnv; allocKey?: string }
  | { kind: 'obj'; props: Map<string, StaticVal> }
  | { kind: 'arr'; items: StaticVal[] }
  | { kind: 'fn'; decl: ts.FunctionLikeDeclaration; env: StaticEnv };

function mergeStaticEnv(a?: StaticEnv, b?: StaticEnv): StaticEnv {
  const out = new Map<ts.Symbol, StaticVal>();
  a?.forEach((v, k) => out.set(k, v));
  b?.forEach((v, k) => out.set(k, v));
  return out;
}

type HandleValue =
  | { kind: 'def' }
  | {
      kind: 'prop' | 'state' | 'capture' | 'context' | 'derived' | 'event';
      id: string;
      type: IR.ValueType;
    }
  | { kind: 'props'; map: Map<string, { id: string; type: IR.ValueType }> }
  | { kind: 'action' | 'task'; id: string }
  | {
      kind: 'focus' | 'accessible' | 'control-label' | 'file-picker' | 'focus-cmd' | 'picker-reset';
      cap: IR.CapabilityUse;
    }
  | {
      kind: 'sub-cancel';
      subs: { role: string; fn: string }[];
      entry: { role: string; fn: string };
    }
  | { kind: 'pref'; key: string }
  | { kind: 'const'; node: ts.Expression; type: IR.ValueType }
  | { kind: 'bag'; map: Map<string, HandleValue> };

interface CompBuilder {
  compId: string;
  seq: number;
  nextId: (prefix: string) => string;
  props: IR.InputBinding[];
  consumes: IR.ContextRead[];
  provides: IR.ContextProvide[];
  fields: IR.InitialField[];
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
  env: Map<ts.Symbol, HandleValue>;
  typesById: Map<string, IR.ValueType>;
  helperCache: Map<ts.Node, string>;
  hookCache?: Map<string, HandleValue | undefined>;
  capNodes?: Map<IR.CapabilityUse, ts.Node>;
  renderFn?: ts.FunctionLikeDeclaration;
  currentHook?: string;
  focusFields?: { focused: string; focusVisible: string };
  prefFields?: Map<string, string>;
  prefPub?: IR.Behavior;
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
    const file = node.getSourceFile().fileName,
      rel = path.relative(this.rootDir, file);
    return {
      file:
        rel && !rel.startsWith('..') && !path.isAbsolute(rel)
          ? rel.split(path.sep).join('/')
          : path.basename(file),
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
  resolveExpr(expr: ts.Expression) {
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr'
      ? val.node
      : val?.kind === 'proto' || val?.kind === 'hook'
        ? val.call
        : resolveConstExpr(this.checker, expr);
  }

  staticFp(val: StaticVal, seen = new Set<StaticVal>()): string {
    if (seen.has(val)) return '*';
    seen.add(val);
    if (val.kind === 'expr') return val.node.getText();
    if (val.kind === 'fn') return `fn@${val.decl.pos}:${val.decl.end}`;
    if (val.kind === 'proto' || val.kind === 'hook') return `${val.kind}@${val.call.pos}`;
    if (val.kind === 'arr') return `[${val.items.map((x) => this.staticFp(x, seen)).join(',')}]`;
    return `{${[...val.props].map(([k, v]) => `${k}:${this.staticFp(v, seen)}`).join(',')}}`;
  }

  envFp(env: StaticEnv): string {
    return [...env].map(([s, v]) => `${s.name}=${this.staticFp(v)}`).join(';');
  }

  staticString(expr?: ts.Expression): string | undefined {
    const direct = readString(expr);
    if (direct !== undefined) return direct;
    if (!expr) return undefined;
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr' ? readString(val.node) : undefined;
  }

  staticNumber(expr?: ts.Expression): number | undefined {
    const direct = readNumber(expr);
    if (direct !== undefined) return direct;
    if (!expr) return undefined;
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr' ? readNumber(val.node) : undefined;
  }

  staticBool(expr?: ts.Expression): boolean | undefined {
    const direct = readBool(expr);
    if (direct !== undefined) return direct;
    if (!expr) return undefined;
    const val = this.evalStatic(expr, this.staticEnv);
    return val?.kind === 'expr' ? readBool(val.node) : undefined;
  }

  evalStatic(
    expr: ts.Expression,
    env: StaticEnv,
    depth = 0,
    stack = '',
    active = new Set<ts.FunctionLikeDeclaration>()
  ): StaticVal | undefined {
    if (depth > 24) return undefined;
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      if (!sym) return undefined;
      if (env.has(sym)) return env.get(sym);
      const decl = sym.valueDeclaration;
      if (
        decl &&
        ts.isVariableDeclaration(decl) &&
        decl.initializer &&
        ts.isVariableDeclarationList(decl.parent) &&
        decl.parent.flags & ts.NodeFlags.Const
      ) {
        return this.evalStatic(decl.initializer, env, depth + 1, stack, active);
      }
      if (decl && ts.isExportAssignment(decl) && !decl.isExportEquals)
        return this.evalStatic(decl.expression, env, depth + 1, stack, active);
      if (decl && ts.isFunctionLike(decl) && 'body' in decl && decl.body)
        return { kind: 'fn', decl: decl as ts.FunctionLikeDeclaration, env };
      return undefined;
    }
    if (ts.isFunctionExpression(inner) || ts.isArrowFunction(inner))
      return inner.body ? { kind: 'fn', decl: inner, env } : undefined;
    if (ts.isObjectLiteralExpression(inner)) {
      const props = new Map<string, StaticVal>();
      for (const e of objectEntries(inner)) {
        props.set(
          e.name,
          this.evalStatic(e.expr, env, depth + 1, stack, active) ?? {
            kind: 'expr',
            node: e.expr,
            env,
          }
        );
      }
      return { kind: 'obj', props };
    }
    if (ts.isArrayLiteralExpression(inner)) {
      return {
        kind: 'arr',
        items: inner.elements.map(
          (el) =>
            this.evalStatic(el as ts.Expression, env, depth + 1, stack, active) ?? {
              kind: 'expr',
              node: el as ts.Expression,
              env,
            }
        ),
      };
    }
    if (ts.isPropertyAccessExpression(inner)) {
      const base = this.evalStatic(inner.expression, env, depth + 1, stack, active);
      if (base?.kind === 'obj') return base.props.get(inner.name.text);
      return undefined;
    }
    if (ts.isElementAccessExpression(inner)) {
      const base = this.evalStatic(inner.expression, env, depth + 1, stack, active);
      const idxV = this.evalStatic(inner.argumentExpression, env, depth + 1, stack, active);
      const idxExpr = idxV?.kind === 'expr' ? idxV.node : inner.argumentExpression;
      if (base?.kind === 'arr') {
        const n = readNumber(idxExpr);
        return n !== undefined ? base.items[n] : undefined;
      }
      if (base?.kind === 'obj') {
        const s = readString(idxExpr);
        return s !== undefined ? base.props.get(s) : undefined;
      }
      return undefined;
    }
    if (ts.isCallExpression(inner)) {
      const an = this.authName(inner.expression);
      if (an === 'definePrototype')
        return { kind: 'proto', call: inner, env, key: `${inner.pos}:${this.envFp(env)}` };
      if (an === 'defineAsHook')
        return { kind: 'hook', call: inner, env, allocKey: `${inner.pos}:${stack}` };
      if (
        an &&
        /^(createContextKey|createAnatomyFamily|declareExtern|tw|equals|asFocusable|asAccessible|asTrigger|asControlLabel|asFocusScope)$/.test(
          an
        )
      ) {
        return {
          kind: 'expr',
          node: inner,
          env,
          ...(an === 'createAnatomyFamily' ? { allocKey: `${inner.pos}:${stack}` } : {}),
        };
      }
      const callee = this.evalStatic(inner.expression, env, depth + 1, stack, active);
      const sig =
        callee?.kind === 'fn' ? callee.decl : this.checker.getResolvedSignature(inner)?.declaration;
      const baseEnv = callee?.kind === 'fn' ? callee.env : env;
      if (
        sig &&
        ts.isFunctionLike(sig) &&
        'body' in sig &&
        sig.body &&
        !sig.getSourceFile().isDeclarationFile
      ) {
        if (active.has(sig))
          rejectSource('PUI_RENDER_CYCLE', 'view', inner, 'Recursive helper call is unsupported.');
        active.add(sig);
        try {
          const nextStack = `${stack}/${inner.pos}`;
          const sub = new Map(baseEnv);
          sig.parameters.forEach((p, i) => {
            if (!ts.isIdentifier(p.name) || i >= inner.arguments.length) return;
            const ps = this.symOf(p.name);
            if (!ps) return;
            const arg = inner.arguments[i]!;
            sub.set(
              ps,
              this.evalStatic(arg, env, depth + 1, stack, active) ?? {
                kind: 'expr',
                node: arg,
                env,
              }
            );
          });
          if (ts.isBlock(sig.body)) {
            for (const st of sig.body.statements) {
              if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
                for (const d of st.declarationList.declarations) {
                  if (ts.isIdentifier(d.name) && d.initializer) {
                    const ds = this.symOf(d.name);
                    if (ds)
                      sub.set(
                        ds,
                        this.evalStatic(d.initializer, sub, depth + 1, nextStack, active) ?? {
                          kind: 'expr',
                          node: d.initializer,
                          env: sub,
                        }
                      );
                  }
                }
              } else if (ts.isReturnStatement(st) && st.expression) {
                return (
                  this.evalStatic(st.expression, sub, depth + 1, nextStack, active) ?? {
                    kind: 'expr',
                    node: st.expression,
                    env: sub,
                  }
                );
              } else return undefined;
            }
            return undefined;
          }
          return (
            this.evalStatic(sig.body, sub, depth + 1, nextStack, active) ?? {
              kind: 'expr',
              node: sig.body,
              env: sub,
            }
          );
        } finally {
          active.delete(sig);
        }
      }
    }
    return { kind: 'expr', node: inner, env };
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

  lowerObjectFields(type: ts.Type, node: ts.Node, skipName?: string): IR.DataField[] {
    return this.checker
      .getPropertiesOfType(type)
      .filter((prop) => prop.name !== skipName)
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((prop) => ({
        name: prop.name,
        type: this.lowerType(this.checker.getTypeOfSymbolAtLocation(prop, node), node),
        source: this.spanOf(node),
      }));
  }

  lowerType(type: ts.Type, node: ts.Node, widen = false): IR.ValueType {
    const ch = this.checker;
    if (type.flags & (TF.Void | TF.Undefined)) return 'unit';
    if (
      type.flags & TF.Boolean ||
      (type.isUnion() &&
        type.types.length === 2 &&
        type.types.every((p) => Boolean(p.flags & TF.BooleanLiteral)))
    )
      return 'bool';
    if (type.flags & TF.BooleanLiteral)
      return widen
        ? 'bool'
        : fail('producer/value-type', node, `Restricted boolean ${ch.typeToString(type)}.`);
    if (type.flags & TF.Number) return 'number';
    if (type.flags & TF.NumberLiteral)
      return widen
        ? 'number'
        : fail('producer/value-type', node, `Restricted number ${ch.typeToString(type)}.`);
    if (type.flags & TF.String) return 'text';
    if (type.flags & TF.StringLiteral) {
      const v = (type as ts.StringLiteralType).value;
      return widen
        ? 'text'
        : this.internType(`lit:${v}`, () => ({
            kind: 'text-literal',
            value: v,
            source: this.spanOf(node),
          }));
    }
    if (this.handleKindOf(type) === 'style-tokens') return 'tokens';
    if (ch.isArrayType(type)) {
      const elem = ch.getTypeArguments(type as ts.TypeReference)[0];
      if (elem && elem.flags & TF.String) return this.internTextList(this.spanOf(node));
      fail('producer/value-type', node, `Unsupported array ${ch.typeToString(type)}.`);
    }
    if (type.isUnion()) {
      if (type.types.every((p) => Boolean(p.flags & TF.NumberLiteral)))
        return widen
          ? 'number'
          : fail('producer/value-type', node, `Restricted numeric union ${ch.typeToString(type)}.`);
      if (type.types.every((p) => Boolean(p.flags & TF.StringLike))) return 'text';
      if (type.types.length === 2 && type.types.every((p) => Boolean(p.flags & TF.Object))) {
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
          const inner = this.lowerType(ch.getTypeOfSymbolAtLocation(pv, node), node);
          return this.internType(`pres:${inner}`, () => ({
            kind: 'presence',
            value: inner,
            source: this.spanOf(node),
          }));
        }
      }
      if (
        type.types.every(
          (p) => Boolean(p.flags & (TF.Object | TF.Intersection)) && !isAuthHandle(p, ch)
        )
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
          const cases = type.types
            .map((arm) => {
              const tag = (
                ch.getTypeOfSymbolAtLocation(arm.getProperty(disc)!, node) as ts.StringLiteralType
              ).value;
              return {
                tag,
                payload: this.internRecord(
                  this.lowerObjectFields(arm, node, disc),
                  this.spanOf(node)
                ),
                source: this.spanOf(node),
              };
            })
            .sort((a, b) => (a.tag < b.tag ? -1 : 1));
          return this.internType(
            `tag:${disc}:${cases.map((c) => `${c.tag}=${c.payload}`).join('|')}`,
            () => ({ kind: 'tagged', discriminant: disc, cases, source: this.spanOf(node) })
          );
        }
      }
      fail('producer/value-type', node, `Unsupported union ${ch.typeToString(type)}.`);
    }
    if (
      type.flags & (TF.Object | TF.Intersection) &&
      !isAuthHandle(type, ch) &&
      type.getCallSignatures().length === 0
    ) {
      return this.internRecord(this.lowerObjectFields(type, node), this.spanOf(node));
    }
    fail('producer/value-type', node, `Unsupported type ${ch.typeToString(type)}.`);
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

  resolveContextKey(expr: ts.Expression): IR.ContextKeyIR {
    const call = this.resolveExpr(expr);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'createContextKey')
      fail('producer/context-key', expr, 'Expected createContextKey.');
    let key = this.keyCache.get(call);
    if (!key) {
      const vt = this.lowerTypeArg(call, 0, () => 'text'),
        debugName = readString(call.arguments[0]) ?? `ctx_${++this.globalSeq}`;
      const localName = this.localBindingName(call) ?? debugName;
      const exportName = this.exportNameOf(call);
      key = {
        binding: {
          id: `ctxk:${this.keys.length}`,
          name: localName,
          type: vt,
          source: this.spanOf(call),
        },
        debugName,
        ...(exportName ? { exportName } : {}),
      };
      this.keys.push(key);
      this.keyCache.set(call, key);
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
      const ext: IR.ExternIR = {
        intrinsic: 'delay',
        binding: { id: `ext:${this.externs.length}`, name: 'delay', type: resType, source },
        name: 'delay',
        params: [{ id: 'ms', name: 'milliseconds', type: 'number', source }],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: [...PROTO_TARGETS],
      };
      this.externs.push(ext);
      this.externCache.set(key, ext);
      return ext;
    }
    const call = this.resolveExpr(inner);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'declareExtern')
      fail('producer/extern', expr, 'Expected declareExtern or delay.');
    const cacheKey = (ts.isIdentifier(inner) ? this.symOf(inner) : undefined) ?? call;
    if (this.externCache.has(cacheKey)) return this.externCache.get(cacheKey)!;
    const cfg =
      asObj(call.arguments[0]) ?? fail('producer/extern', call, 'declareExtern requires options.');
    const name =
      readString(getObjectPropExpr(cfg, 'name')) ??
      fail('producer/extern', call, 'declareExtern requires name.');
    const targetArr = asArr(getObjectPropExpr(cfg, 'targets'));
    const targets = targetArr
      ? targetArr.elements
          .map((el) => readString(el))
          .filter(
            (t): t is IR.ProtoTarget => Boolean(t) && PROTO_TARGETS.includes(t as IR.ProtoTarget)
          )
      : [];
    const params: IR.Binding[] =
      call.typeArguments?.[0] && ts.isTupleTypeNode(call.typeArguments[0])
        ? call.typeArguments[0].elements.map((el, i) => ({
            id: `p${i}`,
            name: ts.isNamedTupleMember(el) ? el.name.text : `arg${i}`,
            type: this.lowerType(
              this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el),
              el
            ),
            source: this.spanOf(el),
          }))
        : [];
    const id = ts.isIdentifier(inner) ? inner.text : `ext_${this.externs.length}`;
    const ext: IR.ExternIR = {
      binding: {
        id,
        name: id,
        type: this.lowerTypeArg(call, 1, () => 'unit'),
        source: this.spanOf(call),
      },
      name,
      params,
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets,
    };
    this.externs.push(ext);
    this.externCache.set(cacheKey, ext);
    return ext;
  }

  resolveAnatomyFamily(expr: ts.Expression): IR.AnatomyFamilyIR {
    const st = this.evalStatic(expr, this.staticEnv);
    const call = st?.kind === 'expr' ? unwrap(st.node) : this.resolveExpr(expr);
    if (!ts.isCallExpression(call) || this.authName(call.expression) !== 'createAnatomyFamily')
      fail('producer/anatomy', expr, 'Expected createAnatomyFamily.');
    const cacheKey = st?.kind === 'expr' && st.allocKey ? st.allocKey : `${call.pos}`;
    let fam = this.familyCache.get(cacheKey);
    if (!fam) {
      const debugName = readString(call.arguments[0]) ?? `fam_${this.families.length}`,
        spec = asObj(call.arguments[1]);
      const rolesObj = spec && asObj(getObjectPropExpr(spec, 'roles')),
        scalarMap: Record<string, IR.ValueType> = {
          boolean: 'bool',
          number: 'number',
          string: 'text',
        };
      const roles: IR.AnatomyRole[] = rolesObj
        ? objectEntries(rolesObj).flatMap((re) => {
            const ro = asObj(re.expr);
            if (!ro) return [];
            const sObj = asObj(getObjectPropExpr(ro, 'states')),
              aObj = asObj(getObjectPropExpr(ro, 'actions'));
            const states = sObj
              ? objectEntries(sObj).flatMap((e) =>
                  scalarMap[readString(e.expr) ?? '']
                    ? [
                        {
                          name: e.name,
                          type: scalarMap[readString(e.expr)!]!,
                          source: this.spanOf(e.node),
                        },
                      ]
                    : []
                )
              : [];
            const actions = aObj
              ? objectEntries(aObj).flatMap((e) => {
                  const arr = asArr(e.expr);
                  return arr
                    ? [
                        {
                          name: e.name,
                          params: arr.elements.map((x) => scalarMap[readString(x) ?? ''] ?? 'text'),
                          source: this.spanOf(e.node),
                        },
                      ]
                    : [];
                })
              : [];
            return [
              {
                name: re.name,
                states,
                actions,
                focusSelf: readBool(getObjectPropExpr(ro, 'focusSelf')) === true,
                source: this.spanOf(re.node),
              },
            ];
          })
        : [];
      fam = { id: `fam:${this.families.length}`, debugName, roles, source: this.spanOf(call) };
      this.families.push(fam);
      this.familyCache.set(cacheKey, fam);
    }
    return fam;
  }

  lookupHandle(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      return sym ? (bound?.get(sym) ?? comp.env.get(sym)) : undefined;
    }
    if (ts.isPropertyAccessExpression(inner)) {
      const base = this.lookupHandle(comp, inner.expression, bound);
      if (base?.kind === 'props') {
        const item = base.map.get(inner.name.text);
        return item ? { kind: 'prop', id: item.id, type: item.type } : undefined;
      }
      if (base?.kind === 'bag') return base.map.get(inner.name.text);
      if (
        base?.kind === 'focus' &&
        (inner.name.text === 'focused' || inner.name.text === 'focusVisible')
      ) {
        const fid = this.ensureFocusFields(comp, inner)[inner.name.text];
        return { kind: 'state', id: fid, type: 'bool' };
      }
      if (base?.kind === 'focus' && inner.name.text === 'focusSelf')
        return { kind: 'focus-cmd', cap: base.cap };
      if (base?.kind === 'file-picker' && inner.name.text === 'reset')
        return { kind: 'picker-reset', cap: base.cap };
    }
    return undefined;
  }

  lowerBehavior(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    fn: ts.FunctionLikeDeclaration,
    retType: IR.ValueType,
    opts: {
      ctxSym?: ts.Symbol;
      bound?: Map<ts.Symbol, HandleValue>;
      hookOrigin?: string;
      argTypes?: IR.ValueType[];
    } = {}
  ): IR.Behavior {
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
    const ctxSyms = new Set<ts.Symbol>(opts.ctxSym ? [opts.ctxSym] : []),
      bound = new Map<ts.Symbol, HandleValue>(opts.bound);

    for (const param of fn.parameters) {
      if (!ts.isIdentifier(param.name))
        fail('producer/param', param, 'Destructured parameter unsupported.');
      const sym = this.symOf(param.name);
      if (!sym) continue;
      const pt = this.typeOf(param);
      if (opts.ctxSym === sym || isContextParam(pt)) {
        ctxSyms.add(sym);
        continue;
      }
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

    const lowerExpr = (
      raw: ts.Expression,
      expected?: IR.ValueType
    ): { expr: IR.Expr; type: IR.ValueType } => {
      const expr = unwrap(raw);
      if (expr.kind === SK.TrueKeyword || expr.kind === SK.FalseKeyword)
        return {
          expr: { kind: 'lit', value: { kind: 'bool', value: expr.kind === SK.TrueKeyword } },
          type: 'bool',
        };
      if (ts.isNumericLiteral(expr))
        return {
          expr: { kind: 'lit', value: { kind: 'number', bits: numberBits(Number(expr.text)) } },
          type: 'number',
        };
      if (ts.isStringLiteralLike(expr))
        return {
          expr: { kind: 'lit', value: { kind: 'text', value: expr.text } },
          type:
            expected && lookupDataType(this.types, expected)?.kind === 'text-literal'
              ? expected
              : 'text',
        };
      if (ts.isPrefixUnaryExpression(expr)) {
        if (expr.operator === SK.ExclamationToken)
          return {
            expr: { kind: 'unary', op: 'not', value: lowerExpr(expr.operand, 'bool').expr },
            type: 'bool',
          };
        if (expr.operator === SK.MinusToken) {
          const num = readNumber(expr);
          return {
            expr:
              num !== undefined
                ? { kind: 'lit', value: { kind: 'number', bits: numberBits(num) } }
                : { kind: 'unary', op: 'neg', value: lowerExpr(expr.operand, 'number').expr },
            type: 'number',
          };
        }
        if (expr.operator === SK.PlusToken) return lowerExpr(expr.operand, 'number');
      }
      if (ts.isIdentifier(expr)) {
        const sym = this.symOf(expr);
        if (sym) {
          const local = locals.get(sym);
          if (local) return { expr: { kind: 'ref', id: local.id }, type: local.type };
          const handle = bound.get(sym) ?? comp.env.get(sym);
          if (handle?.kind === 'capture') {
            deps.add(handle.id);
            return { expr: { kind: 'capture', id: handle.id }, type: handle.type };
          }
          if (handle?.kind === 'const') return lowerExpr(handle.node, expected ?? handle.type);
          const sv = this.staticEnv.get(sym);
          if (sv?.kind === 'expr') {
            const savedEnv = this.staticEnv;
            if (sv.env) this.staticEnv = sv.env;
            try {
              return lowerExpr(sv.node, expected);
            } finally {
              this.staticEnv = savedEnv;
            }
          }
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
        if (expr.text === 'NaN' || expr.text === 'Infinity')
          return {
            expr: {
              kind: 'lit',
              value: { kind: 'number', bits: numberBits(expr.text === 'NaN' ? NaN : Infinity) },
            },
            type: 'number',
          };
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
        return {
          expr: {
            kind: 'bin',
            op: fop,
            left: left.expr,
            right: right.expr,
            ...(op === 'eq' || op === 'neq' ? { operandType: left.type } : {}),
          },
          type: /^(eq|neq|lt|lte|gt|gte|and|or)$/.test(fop)
            ? 'bool'
            : fop === 'concat'
              ? 'text'
              : 'number',
        };
      }
      if (ts.isConditionalExpression(expr)) {
        const test = lowerExpr(expr.condition, 'bool'),
          tVal = lowerExpr(expr.whenTrue, expected),
          fVal = lowerExpr(expr.whenFalse, expected ?? tVal.type);
        return {
          expr: { kind: 'cond', test: test.expr, then: tVal.expr, else: fVal.expr },
          type: expected ?? tVal.type,
        };
      }
      if (ts.isPropertyAccessExpression(expr)) {
        const stv = this.evalStatic(expr, this.staticEnv);
        if (stv?.kind === 'expr' && stv.node !== expr) {
          const savedEnv = this.staticEnv;
          if (stv.env) this.staticEnv = stv.env;
          try {
            return lowerExpr(stv.node, expected);
          } finally {
            this.staticEnv = savedEnv;
          }
        }
        const base = lowerExpr(expr.expression),
          dt = lookupDataType(this.types, base.type);
        if (dt?.kind === 'parts' && expr.name.text === 'length')
          return {
            expr: {
              kind: 'capOp',
              cap: 'anatomy',
              op: 'length',
              args: [base.expr],
              source: this.spanOf(expr),
            },
            type: 'number',
          };
        if (
          (dt?.kind === 'tagged' && dt.discriminant === expr.name.text) ||
          (dt?.kind === 'presence' && expr.name.text === 'kind')
        )
          return {
            expr: { kind: 'tag', value: base.expr, discriminant: expr.name.text },
            type: 'text',
          };
        return {
          expr: { kind: 'field', value: base.expr, field: expr.name.text },
          type:
            (dt?.kind === 'record'
              ? dt.fields.find((f) => f.name === expr.name.text)?.type
              : undefined) ?? this.exprType(expr, expected),
        };
      }
      if (ts.isObjectLiteralExpression(expr)) {
        const vt = expected ?? this.lowerType(this.typeOf(expr), expr),
          dt = lookupDataType(this.types, vt);
        if (dt?.kind === 'presence')
          return readString(getObjectPropExpr(expr, 'kind')) === 'omitted'
            ? {
                expr: {
                  kind: 'tagged',
                  type: vt as IR.DataRef,
                  tag: 'omitted',
                  payload: { kind: 'lit', value: { kind: 'bool', value: false } },
                },
                type: vt,
              }
            : {
                expr: {
                  kind: 'tagged',
                  type: vt as IR.DataRef,
                  tag: 'present',
                  payload: lowerExpr(getObjectPropExpr(expr, 'value')!, dt.value).expr,
                },
                type: vt,
              };
        if (dt?.kind === 'tagged') {
          const tag = readString(getObjectPropExpr(expr, dt.discriminant))!,
            arm = dt.cases.find((c) => c.tag === tag)!,
            rec = lookupDataType(this.types, arm.payload) as Extract<
              IR.DataType,
              { kind: 'record' }
            >;
          return {
            expr: {
              kind: 'tagged',
              type: vt as IR.DataRef,
              tag,
              payload: {
                kind: 'record',
                type: arm.payload,
                fields: rec.fields.map((f) => ({
                  name: f.name,
                  value: lowerExpr(getObjectPropExpr(expr, f.name)!, f.type).expr,
                })),
              },
            },
            type: vt,
          };
        }
        if (dt?.kind === 'record')
          return {
            expr: {
              kind: 'record',
              type: vt as IR.DataRef,
              fields: dt.fields.map((f) => ({
                name: f.name,
                value: lowerExpr(getObjectPropExpr(expr, f.name)!, f.type).expr,
              })),
            },
            type: vt,
          };
        fail('producer/object', expr, 'Unsupported object literal.');
      }
      if (ts.isArrayLiteralExpression(expr))
        return {
          expr: {
            kind: 'list',
            items: expr.elements.map((x) => lowerExpr(x as ts.Expression, 'text').expr),
            type: 'text',
          },
          type: this.internTextList(this.spanOf(expr)),
        };
      if (ts.isCallExpression(expr)) {
        const builtIn = this.authName(expr.expression);
        if (builtIn === 'tw') {
          const rawTxt = (readString(expr.arguments[0]) ?? '').trim();
          return {
            expr: {
              kind: 'lit',
              value: { kind: 'tokens', values: rawTxt ? rawTxt.split(/\s+/) : [] },
            },
            type: 'tokens',
          };
        }
        if (builtIn === 'equals') {
          const left = lowerExpr(expr.arguments[0]!),
            right = lowerExpr(expr.arguments[1]!, left.type);
          return {
            expr: {
              kind: 'bin',
              op: 'eq',
              left: left.expr,
              right: right.expr,
              operandType: left.type,
            },
            type: 'bool',
          };
        }
        if (ts.isPropertyAccessExpression(expr.expression)) {
          const recv = unwrap(expr.expression.expression),
            method = expr.expression.name.text;
          if (this.authName(recv) === 'text' && (method === 'fold' || method === 'contains'))
            return {
              expr: {
                kind: 'capOp',
                cap: 'text',
                op: method,
                args: expr.arguments.map((a) => lowerExpr(a, 'text').expr),
                source: this.spanOf(expr),
              },
              type: method === 'contains' ? 'bool' : 'text',
            };
          const anat =
            ts.isPropertyAccessExpression(recv) && recv.name.text === 'order'
              ? unwrap(recv.expression)
              : undefined;
          const anatRoot =
            anat && ts.isPropertyAccessExpression(anat) && anat.name.text === 'anatomy'
              ? unwrap(anat.expression)
              : undefined;
          if (anatRoot && ts.isIdentifier(anatRoot) && ctxSyms.has(this.symOf(anatRoot)!)) {
            const fam = this.resolveAnatomyFamily(expr.arguments[0]!);
            if (
              !comp.capabilities.some(
                (c) =>
                  c.kind === 'anatomy' &&
                  c.meta?.family === fam.id &&
                  typeof c.meta?.role === 'string'
              )
            ) {
              rejectSource(
                'PUI_ANATOMY_SCOPE',
                'anatomy',
                expr,
                `Component must claim ${fam.debugName} before accessing anatomy order.`
              );
            }
            if (method === 'partsOf') {
              const role = this.staticString(expr.arguments[1]) ?? '';
              return {
                expr: {
                  kind: 'capOp',
                  cap: 'anatomy',
                  op: 'partsOf',
                  args: [
                    { kind: 'lit', value: { kind: 'text', value: fam.id } },
                    { kind: 'lit', value: { kind: 'text', value: role } },
                  ],
                  source: this.spanOf(expr),
                },
                type: this.internType(`parts:${fam.id}:${role}`, () => ({
                  kind: 'parts',
                  family: fam.id,
                  role,
                  source: this.spanOf(expr),
                })),
              };
            }
            if (method === 'indexOfSelf') {
              return {
                expr: {
                  kind: 'capOp',
                  cap: 'anatomy',
                  op: 'indexOfSelf',
                  args: [{ kind: 'lit', value: { kind: 'text', value: fam.id } }],
                  source: this.spanOf(expr),
                },
                type: 'number',
              };
            }
          }
          if (ts.isIdentifier(recv) && ctxSyms.has(this.symOf(recv)!)) {
            if (method === 'get') {
              const handle = this.lookupHandle(comp, expr.arguments[0]!, bound);
              if (handle) {
                if (
                  handle.kind === 'prop' ||
                  handle.kind === 'state' ||
                  handle.kind === 'capture' ||
                  handle.kind === 'context' ||
                  handle.kind === 'derived'
                ) {
                  deps.add(handle.id);
                  return { expr: { kind: handle.kind, id: handle.id }, type: handle.type };
                }
                if (handle.kind === 'pref') {
                  const f = handle.key.startsWith('focus.');
                  return {
                    expr: {
                      kind: 'capOp',
                      cap: f ? 'focus' : 'preferences',
                      op: f ? handle.key.slice(6) : handle.key,
                      args: [],
                      source: this.spanOf(expr),
                    },
                    type: f ? 'bool' : 'text',
                  };
                }
                if (handle.kind === 'const') return lowerExpr(handle.node, handle.type);
              }
            }
            if (method === 'now')
              return {
                expr: {
                  kind: 'capOp',
                  cap: 'clock',
                  op: 'now',
                  args: [],
                  source: this.spanOf(expr),
                },
                type: 'number',
              };
          }
          if (!ts.isIdentifier(recv) || !ctxSyms.has(this.symOf(recv)!)) {
            const base = lowerExpr(recv),
              dt = lookupDataType(this.types, base.type);
            if (dt?.kind === 'parts') {
              const fam = this.families.find((f) => f.id === dt.family);
              const rSpec = fam?.roles.find((r) => r.name === dt.role);
              if (method === 'where' || method === 'indexOfState') {
                const stName = this.staticString(expr.arguments[0]) ?? '';
                const stType = rSpec?.states.find((s) => s.name === stName)?.type;
                const val = lowerExpr(expr.arguments[1]!, stType);
                return {
                  expr: {
                    kind: 'capOp',
                    cap: 'anatomy',
                    op: method,
                    args: [
                      base.expr,
                      { kind: 'lit', value: { kind: 'text', value: stName } },
                      val.expr,
                    ],
                    source: this.spanOf(expr),
                  },
                  type: method === 'where' ? base.type : 'number',
                };
              }
              if (method === 'at') {
                const idx = lowerExpr(expr.arguments[0]!, 'number');
                return {
                  expr: {
                    kind: 'capOp',
                    cap: 'anatomy',
                    op: 'at',
                    args: [base.expr, idx.expr],
                    source: this.spanOf(expr),
                  },
                  type: this.internType(`part:${dt.family}:${dt.role}`, () => ({
                    kind: 'part',
                    family: dt.family,
                    role: dt.role,
                    source: this.spanOf(expr),
                  })),
                };
              }
            }
            if (dt?.kind === 'part' && method === 'get') {
              const fam = this.families.find((f) => f.id === dt.family);
              const stName = this.staticString(expr.arguments[0]) ?? '';
              const stType =
                fam?.roles.find((r) => r.name === dt.role)?.states.find((s) => s.name === stName)
                  ?.type ?? 'text';
              return {
                expr: {
                  kind: 'capOp',
                  cap: 'anatomy',
                  op: 'get',
                  args: [base.expr, { kind: 'lit', value: { kind: 'text', value: stName } }],
                  source: this.spanOf(expr),
                },
                type: stType,
              };
            }
          }
        }
        if (this.lookupHandle(comp, expr.expression, bound)?.kind === 'sub-cancel') {
          rejectSource(
            'PUI_ANATOMY_CANCEL',
            'anatomy',
            expr,
            'Cannot cancel anatomy subscription outside setup.'
          );
        }
        const sigDecl = this.checker.getResolvedSignature(expr)?.declaration;
        const rt = expected ?? this.lowerType(this.typeOf(expr), expr, true);
        const helper = sigDecl ? lowerHelperCall(expr, sigDecl, rt, 'pure') : undefined;
        if (helper) return { expr: { kind: 'call', fn: helper.fn, args: helper.args }, type: rt };
        fail('producer/call', expr, `Unsupported call ${expr.getText()}.`);
      }
      fail('producer/expr', expr, `Unsupported expression ${SK[expr.kind]}.`);
    };

    const lowerHelperCall = (
      callExpr: ts.CallExpression,
      sigDecl: ts.SignatureDeclaration | ts.JSDocSignature,
      rt: IR.ValueType,
      helperPhase: IR.Behavior['phase']
    ): { fn: string; args: IR.Expr[] } | undefined => {
      if (
        !ts.isFunctionLike(sigDecl) ||
        !('body' in sigDecl) ||
        !sigDecl.body ||
        sigDecl.getSourceFile().isDeclarationFile
      )
        return undefined;
      if (sigDecl.modifiers?.some((m) => m.kind === SK.AsyncKeyword)) return undefined;
      const fnLabel =
        sigDecl.name?.getText() ??
        (ts.isVariableDeclaration(sigDecl.parent) && ts.isIdentifier(sigDecl.parent.name)
          ? sigDecl.parent.name.text
          : 'helper');
      const needsSpec = sigDecl.parameters.some(
        (p, i) =>
          isContextParam(this.typeOf(p)) ||
          isAuthHandle(this.typeOf(p), this.checker) ||
          (callExpr.arguments[i] &&
            this.lookupHandle(comp, callExpr.arguments[i]!, bound) !== undefined)
      );
      if (needsSpec) {
        const subBound = new Map(bound),
          valArgs: IR.Expr[] = [],
          valTypes: IR.ValueType[] = [];
        let subCtx: ts.Symbol | undefined;
        sigDecl.parameters.forEach((p, i) => {
          if (!ts.isIdentifier(p.name) || i >= callExpr.arguments.length) return;
          const ps = this.symOf(p.name)!,
            arg = callExpr.arguments[i]!;
          if (isContextParam(this.typeOf(p))) {
            subCtx = ps;
            return;
          }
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
          ctxSym: subCtx,
          bound: subBound,
          argTypes: valTypes,
        });
        comp.behaviors.push(helper);
        helper.dependencies.forEach((d) => deps.add(d));
        return { fn: specId, args: valArgs };
      }
      let helperId = helperPhase === 'pure' ? comp.helperCache.get(sigDecl) : undefined;
      if (!helperId) {
        helperId = comp.nextId(`fn_${fnLabel}`);
        if (helperPhase === 'pure') comp.helperCache.set(sigDecl, helperId);
        const helper = this.lowerBehavior(comp, helperId, fnLabel, helperPhase, sigDecl, rt);
        comp.behaviors.push(helper);
        helper.dependencies.forEach((d) => deps.add(d));
      }
      return { fn: helperId, args: callExpr.arguments.map((a) => lowerExpr(a).expr) };
    };

    const lowerAwait = (aw: ts.AwaitExpression, target?: ts.Identifier) => {
      const inner = unwrap(aw.expression);
      if (
        !ts.isCallExpression(inner) ||
        !ts.isPropertyAccessExpression(inner.expression) ||
        inner.expression.name.text !== 'await'
      )
        fail('producer/await', aw, 'Expected task.await.');
      const ext = this.resolveExtern(inner.arguments[0]!),
        args = inner.arguments.slice(1).map((a, i) => lowerExpr(a, ext.params[i]?.type).expr);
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
      if (ts.isPropertyAccessExpression(callExpr.expression)) {
        const recv = unwrap(callExpr.expression.expression),
          m = callExpr.expression.name.text;
        if (ts.isIdentifier(recv) && ctxSyms.has(this.symOf(recv)!)) {
          const h = callExpr.arguments[0] && this.lookupHandle(comp, callExpr.arguments[0], bound);
          if (m === 'set' && h?.kind === 'state')
            return {
              kind: 'set',
              target: h.id,
              value: lowerExpr(callExpr.arguments[1]!, h.type).expr,
              source: this.spanOf(stmtNode),
            };
          if (m === 'emit' && h?.kind === 'event')
            return {
              kind: 'emit',
              target: h.id,
              value: lowerExpr(callExpr.arguments[1]!, h.type).expr,
              source: this.spanOf(stmtNode),
            };
          if (m === 'start' && h?.kind === 'task')
            return {
              kind: 'call',
              fn: h.id,
              effect: 'start',
              args: callExpr.arguments.slice(1).map((a) => lowerExpr(a).expr),
              source: this.spanOf(stmtNode),
            };
          if (m === 'cancel' && h?.kind === 'task')
            return {
              kind: 'call',
              fn: h.id,
              effect: 'cancel',
              args: [],
              source: this.spanOf(stmtNode),
            };
        } else if (m === 'call' || m === 'focusSelf') {
          const base = lowerExpr(recv),
            dt = lookupDataType(this.types, base.type);
          if (dt?.kind === 'part') {
            if (m === 'focusSelf') {
              const opts = asObj(callExpr.arguments[0]);
              const rsn = opts && this.staticString(getObjectPropExpr(opts, 'reason'));
              const ps = opts && this.staticBool(getObjectPropExpr(opts, 'preventScroll'));
              const cfg = opts
                ? JSON.stringify({
                    ...(rsn ? { reason: rsn } : {}),
                    ...(ps !== undefined ? { preventScroll: ps } : {}),
                  })
                : '';
              return {
                kind: 'call',
                fn: 'anatomy.focusSelf',
                effect: 'cap',
                cap: 'anatomy',
                op: 'focusSelf',
                args: [
                  base.expr,
                  ...(cfg ? [{ kind: 'lit', value: { kind: 'text', value: cfg } } as const] : []),
                ],
                source: this.spanOf(stmtNode),
              };
            }
            const fam = this.families.find((f) => f.id === dt.family);
            const actName = this.staticString(callExpr.arguments[0]) ?? '';
            const aSpec = fam?.roles
              .find((r) => r.name === dt.role)
              ?.actions.find((a) => a.name === actName);
            if (!aSpec)
              rejectSource(
                'PUI_ANATOMY_CALL',
                'anatomy',
                stmtNode,
                `Unknown action ${actName} on role ${dt.role}.`
              );
            if (callExpr.arguments.length - 1 !== aSpec.params.length) {
              rejectSource(
                'PUI_ANATOMY_CALL',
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
              args: [base.expr, { kind: 'lit', value: { kind: 'text', value: actName } }, ...args],
              source: this.spanOf(stmtNode),
            };
          }
        }
      }
      const act = this.lookupHandle(comp, callExpr.expression, bound);
      if (act?.kind === 'sub-cancel')
        rejectSource(
          'PUI_ANATOMY_CANCEL',
          'anatomy',
          stmtNode,
          'Cannot cancel anatomy subscription outside setup.'
        );
      if (act?.kind === 'action')
        return {
          kind: 'call',
          fn: act.id,
          effect: 'invoke',
          args: callExpr.arguments.map((a) => lowerExpr(a).expr),
          source: this.spanOf(stmtNode),
        };
      if (phase === 'action' || phase === 'task') {
        const sigDecl = this.checker.getResolvedSignature(callExpr)?.declaration;
        const helper = sigDecl ? lowerHelperCall(callExpr, sigDecl, 'unit', 'action') : undefined;
        if (helper)
          return {
            kind: 'call',
            fn: helper.fn,
            effect: 'invoke',
            args: helper.args,
            source: this.spanOf(stmtNode),
          };
      }
      return undefined;
    };
    const discOf = (expr: ts.Expression) => {
      const inner = unwrap(expr);
      if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(unwrap(inner.expression))) {
        const local = locals.get(this.symOf(unwrap(inner.expression))!),
          dt = local && lookupDataType(this.types, local.type);
        if (
          local &&
          ((dt?.kind === 'tagged' && dt.discriminant === inner.name.text) ||
            (dt?.kind === 'presence' && inner.name.text === 'kind'))
        )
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
            thenS = ts.isBlock(stmt.thenStatement)
              ? [...stmt.thenStatement.statements]
              : [stmt.thenStatement],
            elseS = stmt.elseStatement
              ? ts.isBlock(stmt.elseStatement)
                ? [...stmt.elseStatement.statements]
                : [stmt.elseStatement]
              : [];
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
          const disc =
            discOf(stmt.expression) ??
            fail('producer/switch', stmt, 'Switch requires tagged discriminant.');
          out.push({
            kind: 'match',
            mode:
              lookupDataType(this.types, disc.srcType)?.kind === 'presence' ? 'presence' : 'tagged',
            discriminant: disc.disc,
            value: { kind: 'ref', id: disc.srcId },
            cases: stmt.caseBlock.clauses
              .filter(ts.isCaseClause)
              .map((c) => ({
                tag:
                  readString(c.expression) ??
                  fail('producer/switch', c, 'Case needs string literal.'),
                body: lowerStmts(c.statements.filter((x) => !ts.isBreakStatement(x))),
              })),
            source: this.spanOf(stmt),
          });
        } else if (ts.isBlock(stmt)) out.push(...lowerStmts(stmt.statements));
        else if (ts.isExpressionStatement(stmt)) {
          const inner = unwrap(stmt.expression);
          if (ts.isAwaitExpression(inner)) out.push(lowerAwait(inner).stmt);
          else {
            const cs = ts.isCallExpression(inner) ? lowerCallStmt(inner, stmt) : undefined;
            if (cs) out.push(cs);
            else {
              if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression))
                lowerExpr(inner);
              fail('producer/stmt', stmt, `Unsupported statement ${stmt.getText()}.`);
            }
          }
        } else if (!ts.isEmptyStatement(stmt))
          fail('producer/stmt', stmt, `Unsupported statement ${SK[stmt.kind]}.`);
      }
      return out;
    };

    const body = ts.isBlock(fn.body!)
      ? lowerStmts(fn.body.statements)
      : (() => {
          const call =
            retType === 'unit' && ts.isCallExpression(unwrap(fn.body!))
              ? lowerCallStmt(unwrap(fn.body!) as ts.CallExpression, fn.body!)
              : undefined;
          return call
            ? [call]
            : [
                {
                  kind: 'return' as const,
                  value: lowerExpr(fn.body!, retType).expr,
                  source: this.spanOf(fn.body!),
                },
              ];
        })();
    return {
      binding: { id, name, type: retType, source: this.spanOf(fn) },
      phase,
      params,
      body,
      dependencies: [...deps],
      ...(opts.hookOrigin ? { hookOrigin: opts.hookOrigin } : {}),
    };
  }

  makeRead(
    comp: CompBuilder,
    name: string,
    expr: ts.Expression,
    expected: IR.ValueType,
    ctxSym?: ts.Symbol
  ): string {
    const id = comp.nextId(name),
      h = !ctxSym ? this.lookupHandle(comp, expr) : undefined;
    if (
      h &&
      (h.kind === 'prop' ||
        h.kind === 'state' ||
        h.kind === 'capture' ||
        h.kind === 'context' ||
        h.kind === 'derived')
    ) {
      comp.behaviors.push({
        binding: { id, name, type: h.type, source: this.spanOf(expr) },
        phase: 'pure',
        params: [],
        dependencies: [h.id],
        body: [{ kind: 'return', value: { kind: h.kind, id: h.id }, source: this.spanOf(expr) }],
      });
      return id;
    }
    if (h?.kind === 'pref') {
      const f = h.key.startsWith('focus.');
      comp.behaviors.push({
        binding: { id, name, type: f ? 'bool' : 'text', source: this.spanOf(expr) },
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: {
              kind: 'capOp',
              cap: f ? 'focus' : 'preferences',
              op: f ? h.key.slice(6) : h.key,
              args: [],
              source: this.spanOf(expr),
            },
            source: this.spanOf(expr),
          },
        ],
      });
      return id;
    }
    const fakeFn = {
      kind: SK.ArrowFunction,
      body: expr,
      parameters: ctxSym ? comp.renderFn!.parameters : [],
      getSourceFile: () => expr.getSourceFile(),
      getStart: () => expr.getStart(),
      getEnd: () => expr.getEnd(),
    } as unknown as ts.FunctionLikeDeclaration;
    comp.behaviors.push(this.lowerBehavior(comp, id, name, 'pure', fakeFn, expected, { ctxSym }));
    return id;
  }

  capInputType(kind: CapabilityInputKind, at: ts.Node): IR.ValueType {
    return kind === 'bool'
      ? 'bool'
      : kind === 'number'
        ? 'number'
        : kind === 'tokens'
          ? 'tokens'
          : kind === 'text-list'
            ? this.internTextList(this.spanOf(at))
            : 'text';
  }

  lowerCap(
    comp: CompBuilder,
    kind: IR.CapabilityKind,
    callNode: ts.CallExpression,
    optsObj?: ts.ObjectLiteralExpression,
    extraMeta?: Record<string, unknown>
  ): IR.CapabilityUse {
    const spec = CAPABILITY_REGISTRY[kind],
      inputs: IR.CapabilityProp[] = [],
      policies: Record<string, string> = {},
      meta: Record<string, unknown> = { ...extraMeta };
    let callback: string | undefined, mode: string | undefined;
    if (optsObj)
      for (const entry of objectEntries(optsObj)) {
        if (entry.name === 'mode' || entry.name === 'lineMode')
          mode = this.staticString(entry.expr);
        else if (spec.policies?.[entry.name]) {
          const v = this.staticString(entry.expr);
          if (v) policies[entry.name] = v;
        } else if (entry.name === spec.callbackKey) {
          const h = this.resolveHandle(comp, entry.expr);
          if (h?.kind === 'action') callback = h.id;
        } else if (spec.inputs[entry.name])
          inputs.push({
            name: entry.name,
            fn: this.makeRead(
              comp,
              `${kind}_${entry.name}`,
              entry.expr,
              this.capInputType(spec.inputs[entry.name]!, callNode)
            ),
            source: this.spanOf(entry.node),
          });
        else {
          const s = this.staticString(entry.expr);
          if (s !== undefined) meta[entry.name] = s;
        }
      }
    const use: IR.CapabilityUse = {
      kind,
      source: this.spanOf(callNode),
      inputs,
      ...(callback ? { callback } : {}),
      ...(mode ? { mode } : {}),
      ...(Object.keys(policies).length ? { policies } : {}),
      ...(Object.keys(meta).length ? { meta } : {}),
    };
    comp.capabilities.push(use);
    return use;
  }

  resolveHandle(comp: CompBuilder, expr: ts.Expression): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isCallExpression(inner)) return this.evalSetupCall(comp, inner);
    if (ts.isObjectLiteralExpression(inner))
      return {
        kind: 'bag',
        map: new Map(
          objectEntries(inner).map((e) => [
            e.name,
            this.resolveHandle(comp, e.expr) ?? {
              kind: 'const',
              node: e.expr,
              type: this.exprType(e.expr),
            },
          ])
        ),
      };
    return this.lookupHandle(comp, inner);
  }

  evalSetupCall(comp: CompBuilder, callExpr: ts.CallExpression): HandleValue | undefined {
    const builtIn = this.authName(callExpr.expression);
    if (builtIn && Object.hasOwn(TRAIT_CAPS, builtIn)) {
      const trait = TRAIT_CAPS[builtIn]!;
      const existing =
        trait.kind !== 'focusScope'
          ? comp.capabilities.find((c) => c.kind === trait.kind)
          : undefined;
      const cap =
        existing ??
        this.lowerCap(
          comp,
          trait.kind,
          callExpr,
          trait.takesConfig ? asObj(callExpr.arguments[0]) : undefined
        );
      if (trait.kind === 'focus') this.ensureFocusFields(comp, callExpr, cap);
      return trait.handleKind ? { kind: trait.handleKind, cap } : undefined;
    }
    const calleeVal = this.evalStatic(callExpr.expression, this.staticEnv);
    const callee =
      calleeVal?.kind === 'hook' ? calleeVal.call : this.resolveExpr(callExpr.expression);
    if (ts.isCallExpression(callee) && this.authName(callee.expression) === 'defineAsHook') {
      const hEnv = calleeVal?.kind === 'hook' ? calleeVal.env : this.staticEnv;
      const keyNode =
        calleeVal?.kind === 'hook' && calleeVal.allocKey ? calleeVal.allocKey : `${callee.pos}`;
      const hCache = (comp.hookCache ??= new Map());
      if (!callExpr.arguments.length && hCache.has(keyNode)) return hCache.get(keyNode);
      const savedEnv = this.staticEnv;
      this.staticEnv = mergeStaticEnv(savedEnv, hEnv);
      try {
        const hc = asObj(callee.arguments[0]),
          sm = hc && findObjectProp(hc, 'setup');
        const hfn =
          sm &&
          (ts.isMethodDeclaration(sm)
            ? sm
            : getObjectPropExpr(hc!, 'setup') &&
              this.resolveExpr(getObjectPropExpr(hc!, 'setup')!));
        const hNameExpr = hc && getObjectPropExpr(hc, 'name');
        const hNameVal = hNameExpr ? this.staticString(hNameExpr) : 'hook';
        if (hNameExpr && hNameVal === undefined) {
          const st = this.evalStatic(hNameExpr, this.staticEnv);
          rejectSource(
            'PUI_STATIC_NAME',
            'name',
            st?.kind === 'expr' ? st.node : hNameExpr,
            'Hook name must be a static string.'
          );
        }
        const hName = hNameVal ?? 'hook';
        const res =
          hfn && ts.isFunctionLike(hfn) && hfn.body
            ? this.evalSetupBody(
                comp,
                hfn,
                hfn.parameters[0] && ts.isIdentifier(hfn.parameters[0].name)
                  ? this.symOf(hfn.parameters[0].name)
                  : undefined,
                hName
              )
            : undefined;
        if (!callExpr.arguments.length) hCache.set(keyNode, res);
        return res;
      } finally {
        this.staticEnv = savedEnv;
      }
    }
    const callH = this.lookupHandle(comp, callExpr.expression);
    if (callH?.kind === 'sub-cancel') {
      const idx = callH.subs.indexOf(callH.entry);
      if (idx >= 0) callH.subs.splice(idx, 1);
      return undefined;
    }
    const sigDecl = this.checker.getResolvedSignature(callExpr)?.declaration;
    if (
      sigDecl &&
      ts.isFunctionLike(sigDecl) &&
      'body' in sigDecl &&
      sigDecl.body &&
      !sigDecl.getSourceFile().isDeclarationFile
    ) {
      let helperDef: ts.Symbol | undefined;
      sigDecl.parameters.forEach((p, i) => {
        if (!ts.isIdentifier(p.name) || !callExpr.arguments[i]) return;
        const ps = this.symOf(p.name)!,
          h = this.lookupHandle(comp, callExpr.arguments[i]!);
        if (h?.kind === 'def') helperDef = ps;
        else if (h) comp.env.set(ps, h);
      });
      return this.evalSetupBody(comp, sigDecl, helperDef, comp.currentHook);
    }
    if (!ts.isPropertyAccessExpression(callExpr.expression)) return undefined;
    const method = callExpr.expression.name.text,
      recv = unwrap(callExpr.expression.expression),
      recvH = this.resolveHandle(comp, recv);
    if (recvH?.kind === 'focus' && method === 'configure') {
      const dis =
        asObj(callExpr.arguments[0]) &&
        getObjectPropExpr(asObj(callExpr.arguments[0])!, 'disabled');
      if (dis)
        (recvH.cap.inputs as IR.CapabilityProp[]).push({
          name: 'disabled',
          fn: this.makeRead(comp, 'focus_disabled', dis, 'bool'),
          source: this.spanOf(dis),
        });
      return undefined;
    }
    if (recvH?.kind === 'accessible') {
      const cap = recvH.cap as {
        meta?: Record<string, unknown>;
        callback?: string;
        readonly inputs: readonly IR.CapabilityProp[];
      };
      const capInputs = cap.inputs as IR.CapabilityProp[];
      if (method === 'role' && callExpr.arguments[0])
        (cap.meta ??= {}).role = readString(callExpr.arguments[0]);
      else if (method === 'nameFromContent') (cap.meta ??= {}).nameFromContent = true;
      else if (method === 'name' && callExpr.arguments[0])
        capInputs.push({
          name: 'name',
          fn: this.makeRead(comp, 'acc_name', callExpr.arguments[0], 'text'),
          source: this.spanOf(callExpr),
        });
      else if (method === 'state' && callExpr.arguments[1]) {
        const k = readString(callExpr.arguments[0]);
        if (k)
          capInputs.push({
            name: k,
            fn: this.makeRead(comp, `acc_${k}`, callExpr.arguments[1], 'bool'),
            source: this.spanOf(callExpr),
          });
      } else if (method === 'action' && callExpr.arguments[1]) {
        const a = this.resolveHandle(comp, callExpr.arguments[1]);
        if (a?.kind === 'action') cap.callback = a.id;
      }
      return undefined;
    }
    if (recvH?.kind === 'control-label') {
      const meta = ((recvH.cap as { meta?: Record<string, unknown> }).meta ??= {});
      if (method === 'target' && callExpr.arguments[0]) {
        const a = this.resolveHandle(comp, callExpr.arguments[0]);
        if (a?.kind === 'action') (recvH.cap as { callback?: string }).callback = a.id;
      } else if (method === 'label') {
        const cfg = asObj(callExpr.arguments[0]);
        meta.kind = 'label';
        meta.naming = cfg ? readBool(getObjectPropExpr(cfg, 'naming')) === true : false;
        meta.activation = cfg ? readBool(getObjectPropExpr(cfg, 'activation')) === true : false;
      }
      return undefined;
    }

    const isDef = (e: ts.Expression) => this.lookupHandle(comp, e)?.kind === 'def';
    const ns =
      ts.isPropertyAccessExpression(recv) && isDef(recv.expression) ? recv.name.text : undefined;
    if (isDef(recv)) return this.evalDefMethod(comp, method, callExpr);
    if (ns === 'props' && method === 'define') return this.lowerPropsDefine(comp, callExpr);
    if (ns === 'state' && method === 'define') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'state',
        opts =
          asObj(callExpr.arguments[1]) ??
          fail('producer/state', callExpr, 'state.define needs options.');
      const initExpr = getObjectPropExpr(opts, 'initialize'),
        initFn = initExpr && this.resolveExpr(initExpr);
      if (!initFn || !ts.isFunctionLike(initFn))
        fail('producer/state', callExpr, 'Missing initialize.');
      const vt = this.lowerTypeArg(callExpr, 0, () =>
        this.lowerType(this.typeOf(initFn).getCallSignatures()[0]!.getReturnType(), initFn, true)
      );
      const id = comp.nextId(`st_${name}`),
        initId = comp.nextId(`init_${name}`);
      comp.behaviors.push(
        this.lowerBehavior(comp, initId, `init_${name}`, 'init', initFn, vt, {
          hookOrigin: comp.currentHook,
        })
      );
      comp.fields.push({
        kind: 'state',
        binding: { id, name, type: vt, source: this.spanOf(callExpr) },
        init: initId,
      });
      comp.typesById.set(id, vt);
      return { kind: 'state', id, type: vt };
    }
    if (ns === 'expose') {
      const name = this.staticString(callExpr.arguments[0]) ?? '';
      if (method === 'state') {
        const h = this.resolveHandle(comp, callExpr.arguments[1]!);
        if (h && ('id' in h || h.kind === 'pref'))
          comp.projections.push({
            name,
            fn:
              h.kind === 'derived'
                ? h.id
                : this.makeRead(
                    comp,
                    `proj_${name}`,
                    callExpr.arguments[1]!,
                    (h.kind === 'pref'
                      ? h.key.startsWith('focus.')
                        ? 'bool'
                        : 'text'
                      : comp.typesById.get(h.id)) ?? 'text'
                  ),
          });
      } else if (method === 'action') {
        const h = this.resolveHandle(comp, callExpr.arguments[1]!);
        if (h?.kind === 'action') comp.actions.push({ name, fn: h.id });
      } else if (method === 'method') {
        const h = this.lookupHandle(comp, callExpr.arguments[1]!);
        if (h?.kind === 'focus-cmd')
          ((h.cap as { meta?: Record<string, unknown> }).meta ??= {}).command = name;
        else if (h?.kind === 'picker-reset')
          ((h.cap as { meta?: Record<string, unknown> }).meta ??= {}).reset = name;
      } else if (method === 'event') {
        const vt = this.lowerTypeArg(callExpr, 0, () => 'unit'),
          id = comp.nextId(`ev_${name}`);
        comp.signals.push({ id, name, type: vt, source: this.spanOf(callExpr) });
        return { kind: 'event', id, type: vt };
      } else if (method === 'controlled') {
        const pr = this.lookupHandle(comp, callExpr.arguments[0]!),
          sg = this.lookupHandle(comp, callExpr.arguments[1]!),
          lc = callExpr.arguments[2] ? this.lookupHandle(comp, callExpr.arguments[2]) : undefined;
        if (
          pr?.kind !== 'prop' ||
          sg?.kind !== 'event' ||
          (callExpr.arguments[2] && lc?.kind !== 'state')
        )
          fail('producer/controlled', callExpr, 'Invalid controlled binding.');
        const prop = comp.props.find((x) => x.id === pr.id),
          pt =
            lookupDataType(this.types, pr.type)?.kind === 'presence'
              ? (lookupDataType(this.types, pr.type) as Extract<IR.DataType, { kind: 'presence' }>)
                  .value
              : pr.type;
        if (lc?.kind === 'state' && comp.typesById.get(lc.id) !== pt)
          fail('producer/controlled', callExpr, 'Controlled local state type mismatch.');
        if (prop) {
          if (!prop.controlMode) prop.controlMode = lc ? 'dynamic' : 'fixed-instance';
          else if ((prop.controlMode === 'fixed-instance') !== !lc)
            fail(
              'producer/controlled',
              callExpr,
              'Controlled prop controlMode conflicts with local state.'
            );
        }
        comp.controlled.push({
          prop: pr.id,
          signal: sg.id,
          ...(lc?.kind === 'state' ? { local: lc.id } : {}),
          source: this.spanOf(callExpr),
        });
      }
      return undefined;
    }
    if (ns === 'event' && (method === 'on' || method === 'onGlobal'))
      return this.lowerEventConnection(comp, method, callExpr);
    if (ns === 'lifecycle') {
      const a = this.resolveHandle(comp, callExpr.arguments[0]!);
      if (a?.kind === 'action') (method === 'onCreated' ? comp.created : comp.unmounted).push(a.id);
      return undefined;
    }
    if (ns === 'context') {
      const key = this.resolveContextKey(callExpr.arguments[0]!);
      if (method === 'consume') {
        const id = comp.nextId(`ctx_${key.debugName}`);
        comp.consumes.push({
          key: key.binding.id,
          binding: {
            id,
            name: key.debugName,
            type: key.binding.type,
            source: this.spanOf(callExpr),
          },
        });
        comp.typesById.set(id, key.binding.type);
        return { kind: 'context', id, type: key.binding.type };
      }
      if (method === 'provide') {
        const pf = this.resolveExpr(callExpr.arguments[1]!);
        if (ts.isFunctionLike(pf)) {
          const id = comp.nextId(`prov_${key.debugName}`);
          comp.behaviors.push(
            this.lowerBehavior(comp, id, `provide_${key.debugName}`, 'pure', pf, key.binding.type)
          );
          comp.provides.push({ key: key.binding.id, fn: id, source: this.spanOf(callExpr) });
        }
      }
      return undefined;
    }
    if (ns === 'meta' && method === 'preference') {
      const pk = readString(callExpr.arguments[0]);
      if (!pk || !PREFERENCE_KEYS.includes(pk as (typeof PREFERENCE_KEYS)[number]))
        rejectSource(
          'PUI_PREFERENCE_KEY',
          'preference-key',
          callExpr,
          `Unsupported preference key ${pk ?? ''}.`
        );
      const fid = this.ensurePrefField(comp, pk, callExpr);
      return { kind: 'state', id: fid, type: 'text' };
    }
    if (ns === 'view' && Object.hasOwn(CAPABILITY_REGISTRY, method)) {
      const opts = asObj(callExpr.arguments[0]);
      let extraMeta: Record<string, unknown> | undefined;
      if (method === 'overlay' && opts) {
        const famExpr = getObjectPropExpr(opts, 'family'),
          trig = getObjectPropExpr(opts, 'trigger'),
          anch = getObjectPropExpr(opts, 'anchor');
        if (famExpr) {
          const fam = this.resolveAnatomyFamily(famExpr);
          extraMeta = {
            regions: {
              family: fam.id,
              ...(trig ? { trigger: this.staticString(trig) } : {}),
              ...(anch ? { anchor: this.staticString(anch) } : {}),
            },
          };
        }
      } else if (method === 'material') {
        const src = opts && asObj(getObjectPropExpr(opts, 'source'));
        const sKind = src && readString(getObjectPropExpr(src, 'kind'));
        const sSlot = src && readString(getObjectPropExpr(src, 'slot'));
        if (sKind === 'owned-scene' && !sSlot?.trim())
          rejectSource(
            'PUI_MATERIAL_SLOT',
            'material-slot',
            src!,
            'owned-scene material source requires a non-empty slot.'
          );
        const resv = opts && readString(getObjectPropExpr(opts, 'paintReservation'));
        extraMeta = {
          material: {
            ...(sKind
              ? {
                  source: {
                    kind: sKind,
                    ...(sKind === 'owned-scene' && sSlot ? { slot: sSlot } : {}),
                  },
                }
              : {}),
            ...(resv ? { paintReservation: resv } : {}),
          },
        };
      }
      this.lowerCap(comp, method as IR.CapabilityKind, callExpr, opts, extraMeta);
      return undefined;
    }
    if (ns === 'native' && Object.hasOwn(NATIVE_CAPS, method)) {
      const cap = this.lowerCap(comp, NATIVE_CAPS[method]!, callExpr, asObj(callExpr.arguments[0]));
      return method === 'filePicker' ? { kind: 'file-picker', cap } : undefined;
    }
    if (ns === 'anatomy') {
      const fam = this.resolveAnatomyFamily(callExpr.arguments[0]!);
      const cap =
        comp.capabilities.find((c) => c.kind === 'anatomy' && c.meta?.family === fam.id) ??
        this.lowerCap(comp, 'anatomy', callExpr, undefined, { family: fam.id });
      const meta = ((cap as { meta?: Record<string, unknown> }).meta ??= {});
      if (method === 'claim') {
        if (meta.role !== undefined)
          rejectSource(
            'PUI_ANATOMY_CLAIM',
            'anatomy',
            callExpr,
            `Duplicate claim for family ${fam.debugName}.`
          );
        const opts = asObj(callExpr.arguments[1]);
        const role = opts && this.staticString(getObjectPropExpr(opts, 'role'));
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
          const partsT = this.internType(`parts:${fam.id}:${role}`, () => ({
            kind: 'parts',
            family: fam.id,
            role,
            source: this.spanOf(callExpr),
          }));
          comp.behaviors.push(
            this.lowerBehavior(comp, fnId, `sub_${role}`, 'action', fnExpr, 'unit', {
              argTypes: [partsT],
            })
          );
        } else {
          const ah = this.resolveHandle(comp, arg2);
          if (ah?.kind === 'action') fnId = ah.id;
        }
        if (fnId) {
          const subs = (meta.subscriptions ??= []) as {
            role: string;
            fn: string;
            source: IR.SourceSpan;
          }[];
          const entry = { role, fn: fnId, source: this.spanOf(callExpr) };
          subs.push(entry);
          return { kind: 'sub-cancel', subs, entry };
        }
      }
    }
    return undefined;
  }

  evalDefMethod(
    comp: CompBuilder,
    method: string,
    callExpr: ts.CallExpression
  ): HandleValue | undefined {
    if (method === 'derive') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'derived',
        fnExpr = this.resolveExpr(callExpr.arguments[1]!);
      if (!ts.isFunctionLike(fnExpr)) fail('producer/derive', callExpr, 'derive needs function.');
      const rt = this.lowerTypeArg(callExpr, 0, () =>
          this.lowerType(this.typeOf(fnExpr).getCallSignatures()[0]!.getReturnType(), fnExpr, true)
        ),
        id = comp.nextId(`drv_${name}`);
      comp.behaviors.push(
        this.lowerBehavior(comp, id, name, 'pure', fnExpr, rt, { hookOrigin: comp.currentHook })
      );
      comp.typesById.set(id, rt);
      return { kind: 'derived', id, type: rt };
    }
    if (method === 'action') {
      const name = this.staticString(callExpr.arguments[0]) ?? 'action',
        fnExpr = this.resolveExpr(callExpr.arguments[1]!);
      if (!ts.isFunctionLike(fnExpr)) fail('producer/action', callExpr, 'action needs function.');
      const argTypes =
        callExpr.typeArguments?.[0] && ts.isTupleTypeNode(callExpr.typeArguments[0])
          ? callExpr.typeArguments[0].elements.map((el) =>
              this.lowerType(
                this.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el),
                el
              )
            )
          : undefined;
      const id = comp.nextId(`act_${name}`);
      comp.behaviors.push(
        this.lowerBehavior(
          comp,
          id,
          name,
          'action',
          fnExpr,
          this.lowerTypeArg(callExpr, 1, () => 'unit'),
          { hookOrigin: comp.currentHook, argTypes }
        )
      );
      return { kind: 'action', id };
    }
    if (method === 'task') {
      const name = readString(callExpr.arguments[0]) ?? 'task',
        opts = asObj(callExpr.arguments[1]),
        fnExpr = this.resolveExpr(callExpr.arguments[2]!);
      if (!opts || !ts.isFunctionLike(fnExpr))
        fail('producer/task', callExpr, 'task needs options + function.');
      const id = comp.nextId(`tsk_${name}`);
      comp.behaviors.push(
        this.lowerBehavior(comp, id, name, 'task', fnExpr, 'unit', { hookOrigin: comp.currentHook })
      );
      comp.tasks.push({
        fn: id,
        policy: (readString(getObjectPropExpr(opts, 'policy')) ?? 'latest') as IR.TaskIR['policy'],
        source: this.spanOf(callExpr),
      });
      return { kind: 'task', id };
    }
    if (method === 'observe') {
      const watched = unwrap(callExpr.arguments[0]!),
        act = this.resolveHandle(comp, callExpr.arguments[1]!);
      if (act?.kind !== 'action') fail('producer/observe', callExpr, 'observe needs action.');
      const actFn = comp.behaviors.find((b) => b.binding.id === act.id);
      if (actFn && actFn.params.length > 0)
        fail('producer/observe', callExpr, 'observe action takes no arguments.');
      const items = ts.isArrayLiteralExpression(watched) ? [...watched.elements] : [watched];
      if (!items.length) fail('producer/observe', callExpr, 'observe needs at least one target.');
      comp.observers.push({
        watched: items.map((x, i) => this.makeRead(comp, `obs_${i}`, x as ts.Expression, 'text')),
        fn: act.id,
        source: this.spanOf(callExpr),
      });
    } else if (method === 'rule') {
      const ruleObj = asObj(callExpr.arguments[0]);
      if (ruleObj) {
        const whenExpr = getObjectPropExpr(ruleObj, 'when'),
          whenFn = whenExpr && this.resolveExpr(whenExpr),
          styleExpr = getObjectPropExpr(ruleObj, 'style'),
          matExpr = getObjectPropExpr(ruleObj, 'material'),
          wid = comp.nextId('rule_when');
        let matCandidate: Record<string, unknown> | undefined;
        if (matExpr) {
          if (!comp.capabilities.some((c) => c.kind === 'material'))
            rejectSource(
              'PUI_MATERIAL_SLOT',
              'material-slot',
              callExpr,
              'Material rules require def.view.material().'
            );
          const matObj = asObj(matExpr),
            intent = matObj && readString(getObjectPropExpr(matObj, 'intent'));
          const allowed =
            intent === 'liquid-glass'
              ? /^(intent|variant|tint|deformation)$/
              : intent === 'adaptive-blur'
                ? /^(intent|tone)$/
                : undefined;
          if (!matObj || !allowed || objectEntries(matObj).some((e) => !allowed.test(e.name)))
            rejectSource(
              'PUI_MATERIAL_CANDIDATE',
              'material-candidate',
              matExpr,
              'Invalid material rule candidate.'
            );
          const cand: Record<string, unknown> = { intent };
          for (const key of ['variant', 'tint', 'tone']) {
            const val = getObjectPropExpr(matObj, key);
            const s = val && readString(val);
            if (s) cand[key] = s;
          }
          const defObj = asObj(getObjectPropExpr(matObj, 'deformation'));
          if (defObj) {
            const dk = readString(getObjectPropExpr(defObj, 'kind')),
              dp = readString(getObjectPropExpr(defObj, 'phase')),
              dc = readString(getObjectPropExpr(defObj, 'contact'));
            cand.deformation = {
              ...(dk ? { kind: dk } : {}),
              ...(dp ? { phase: dp } : {}),
              ...(dc ? { contact: dc } : {}),
            };
          }
          matCandidate = cand;
        }
        if (whenFn && ts.isFunctionLike(whenFn))
          comp.behaviors.push(this.lowerBehavior(comp, wid, 'when', 'pure', whenFn, 'bool'));
        comp.capabilities.push({
          kind: styleExpr ? 'style-rule' : 'material-rule',
          source: this.spanOf(callExpr),
          inputs: [
            { name: 'when', fn: wid, source: this.spanOf(ruleObj) },
            ...(styleExpr
              ? [
                  {
                    name: 'style',
                    fn: this.makeRead(comp, 'rule_style', styleExpr, 'tokens'),
                    source: this.spanOf(styleExpr),
                  },
                ]
              : []),
          ],
          ...(matCandidate ? { meta: { candidate: matCandidate } } : {}),
        });
      }
    }
    return undefined;
  }

  addSynthField(
    comp: CompBuilder,
    name: string,
    type: IR.ValueType,
    lit: IR.LiteralValue,
    node: ts.Node
  ): string {
    const id = comp.nextId(`st_${name}`),
      initId = comp.nextId(`init_${name}`),
      source = this.spanOf(node);
    comp.behaviors.push({
      binding: { id: initId, name: `init_${name}`, type, source },
      phase: 'init',
      params: [],
      dependencies: [],
      body: [{ kind: 'return', value: { kind: 'lit', value: lit }, source }],
    });
    comp.fields.push({ kind: 'state', binding: { id, name, type, source }, init: initId });
    comp.typesById.set(id, type);
    return id;
  }

  ensureFocusFields(
    comp: CompBuilder,
    node: ts.Node,
    existingCap?: IR.CapabilityUse
  ): { focused: string; focusVisible: string } {
    if (comp.focusFields) return comp.focusFields;
    const source = this.spanOf(node);
    const focused = this.addSynthField(
      comp,
      'focused',
      'bool',
      { kind: 'bool', value: false },
      node
    );
    const focusVisible = this.addSynthField(
      comp,
      'focusVisible',
      'bool',
      { kind: 'bool', value: false },
      node
    );
    const pubId = comp.nextId('act_focus_publish');
    const pf: IR.Binding = { id: `${pubId}_f`, name: 'focused', type: 'bool', source };
    const pv: IR.Binding = { id: `${pubId}_v`, name: 'focusVisible', type: 'bool', source };
    comp.behaviors.push({
      binding: { id: pubId, name: 'publishFocus', type: 'unit', source },
      phase: 'action',
      params: [pf, pv],
      dependencies: [],
      body: [
        { kind: 'set', target: focused, value: { kind: 'ref', id: pf.id }, source },
        { kind: 'set', target: focusVisible, value: { kind: 'ref', id: pv.id }, source },
      ],
    });
    const cap = existingCap ?? comp.capabilities.find((c) => c.kind === 'focus');
    if (cap) ((cap as { meta?: Record<string, unknown> }).meta ??= {}).publish = pubId;
    return (comp.focusFields = { focused, focusVisible });
  }

  ensurePrefField(comp: CompBuilder, pk: string, node: ts.Node): string {
    const map = (comp.prefFields ??= new Map());
    const cur = map.get(pk);
    if (cur) return cur;
    const source = this.spanOf(node);
    const fid = this.addSynthField(
      comp,
      pk.replace(/[^A-Za-z0-9_]/g, '_'),
      'text',
      { kind: 'text', value: 'unknown' },
      node
    );
    map.set(pk, fid);
    const cap =
      comp.capabilities.find((c) => c.kind === 'preferences') ??
      this.lowerCap(comp, 'preferences', node as ts.CallExpression);
    if (!comp.prefPub) {
      const pubId = comp.nextId('act_pref_publish');
      comp.prefPub = {
        binding: { id: pubId, name: 'publishPreferences', type: 'unit', source },
        phase: 'action',
        params: [],
        dependencies: [],
        body: [],
      };
      comp.behaviors.push(comp.prefPub);
    }
    const pIdx = comp.prefPub.params.length;
    const pb: IR.Binding = {
      id: `${comp.prefPub.binding.id}_${pIdx}`,
      name: `v${pIdx}`,
      type: 'text',
      source,
    };
    (comp.prefPub.params as IR.Binding[]).push(pb);
    (comp.prefPub.body as IR.Stmt[]).push({
      kind: 'set',
      target: fid,
      value: { kind: 'ref', id: pb.id },
      source,
    });
    const meta = ((cap as { meta?: Record<string, unknown> }).meta ??= {});
    meta.publish = comp.prefPub.binding.id;
    meta.items = [...map.keys()].map((key) => ({ key }));
    return fid;
  }

  lowerPropsDefine(comp: CompBuilder, callExpr: ts.CallExpression): HandleValue {
    const specObj =
      asObj(callExpr.arguments[0]) ??
      fail('producer/props', callExpr, 'props.define needs object.');
    const map = new Map<string, { id: string; type: IR.ValueType }>();
    for (const entry of objectEntries(specObj)) {
      const cfg = asObj(entry.expr);
      if (!cfg) continue;
      const pt = readString(getObjectPropExpr(cfg, 'type')),
        opt = readBool(getObjectPropExpr(cfg, 'optional')) === true;
      const cm = readString(
          getObjectPropExpr(cfg, 'controlMode')
        ) as IR.InputBinding['controlMode'],
        de = getObjectPropExpr(cfg, 'default'),
        source = this.spanOf(entry.node);
      let vt: IR.ValueType =
        pt === 'boolean'
          ? 'bool'
          : pt === 'number'
            ? 'number'
            : pt === 'string-list'
              ? this.internTextList(source)
              : 'text';
      const optArr = pt === 'enum' ? asArr(getObjectPropExpr(cfg, 'options')) : undefined;
      const options = optArr
        ? optArr.elements.map((x) => this.staticString(x)!).filter(Boolean)
        : undefined;
      if (opt) vt = this.internType(`pres:${vt}`, () => ({ kind: 'presence', value: vt, source }));
      let defVal: IR.LiteralValue | undefined;
      if (de) {
        const b = this.staticBool(de),
          n = this.staticNumber(de),
          s = this.staticString(de);
        defVal =
          b !== undefined
            ? { kind: 'bool', value: b }
            : n !== undefined
              ? { kind: 'number', bits: numberBits(n) }
              : s !== undefined
                ? { kind: 'text', value: s }
                : undefined;
      }
      const id = `prop:${entry.name}`;
      comp.props.push({
        id,
        name: entry.name,
        type: vt,
        source,
        ...(defVal ? { default: defVal } : {}),
        ...(options ? { options } : {}),
        ...(cm ? { controlMode: cm } : {}),
      });
      map.set(entry.name, { id, type: vt });
      comp.typesById.set(id, vt);
    }
    return { kind: 'props', map };
  }

  lowerEventConnection(comp: CompBuilder, method: string, callExpr: ts.CallExpression): undefined {
    const ev = readString(callExpr.arguments[0]) as IR.InputEventType,
      act = this.resolveHandle(comp, callExpr.arguments[1]!);
    if (!INPUT_EVENTS.includes(ev) || act?.kind !== 'action')
      fail('producer/event', callExpr, `Unsupported event ${ev}.`);
    const source = this.spanOf(callExpr),
      exp = inputFields(ev),
      actionBeh = comp.behaviors.find((b) => b.binding.id === act.id)!;
    let payload: IR.DataRef | undefined;
    if (exp && (actionBeh.params.length > 0 || callExpr.arguments[2])) {
      payload = this.internRecord(
        Object.entries(exp)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([n, t]) => ({ name: n, type: t, source })),
        source
      );
    }
    let response: IR.EventConnection['response'];
    const respObj = asObj(callExpr.arguments[2]),
      pf = respObj && getObjectPropExpr(respObj, 'preventDefault'),
      pfn = pf && this.resolveExpr(pf);
    if (pfn && ts.isFunctionLike(pfn)) {
      const wid = comp.nextId('resp_pd');
      comp.behaviors.push(
        this.lowerBehavior(comp, wid, 'preventDefault', 'pure', pfn, 'bool', {
          argTypes: payload ? [payload] : [],
        })
      );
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
    return undefined;
  }

  evalSetupBody(
    comp: CompBuilder,
    fn: ts.FunctionLikeDeclaration,
    defSym?: ts.Symbol,
    hookName?: string
  ): HandleValue | undefined {
    const prev = comp.currentHook;
    comp.currentHook = hookName;
    try {
      if (defSym) comp.env.set(defSym, { kind: 'def' });
      for (const stmt of ts.isBlock(fn.body!) ? fn.body.statements : []) {
        if (ts.isVariableStatement(stmt)) {
          if (!(stmt.declarationList.flags & ts.NodeFlags.Const))
            fail('producer/mutable-local', stmt, 'Mutable setup binding unsupported.');
          for (const decl of stmt.declarationList.declarations) {
            if (!decl.initializer) fail('producer/setup-decl', decl, 'Expected const initializer.');
            const init = unwrap(decl.initializer);
            if (ts.isObjectBindingPattern(decl.name)) {
              const val = this.resolveHandle(comp, init);
              for (const el of decl.name.elements) {
                if (!ts.isIdentifier(el.name) || el.dotDotDotToken)
                  fail('producer/setup-decl', el, 'Unsupported destructured binding.');
                const key = el.propertyName ? staticPropertyName(el.propertyName) : el.name.text;
                const resolved =
                  key && val?.kind === 'bag'
                    ? val.map.get(key)
                    : key && val?.kind === 'props'
                      ? (() => {
                          const item = val.map.get(key);
                          return item
                            ? { kind: 'prop' as const, id: item.id, type: item.type }
                            : undefined;
                        })()
                      : undefined;
                if (!resolved)
                  fail(
                    'producer/setup-decl',
                    el,
                    `Unresolved destructured binding ${el.name.text}.`
                  );
                comp.env.set(this.symOf(el.name)!, resolved);
              }
              continue;
            }
            if (!ts.isIdentifier(decl.name))
              fail('producer/setup-decl', decl, 'Expected const initializer.');
            comp.env.set(
              this.symOf(decl.name)!,
              this.resolveHandle(comp, init) ?? {
                kind: 'const',
                node: init,
                type: decl.type
                  ? this.lowerType(this.checker.getTypeFromTypeNode(decl.type), decl)
                  : this.exprType(init),
              }
            );
          }
        } else if (ts.isExpressionStatement(stmt) && ts.isCallExpression(unwrap(stmt.expression)))
          this.evalSetupCall(comp, unwrap(stmt.expression) as ts.CallExpression);
        else if (ts.isReturnStatement(stmt) && stmt.expression) {
          if (!hookName) {
            const ret = this.resolveExpr(stmt.expression);
            if (ts.isFunctionLike(ret)) {
              comp.renderFn = ret;
              return undefined;
            }
          }
          return this.resolveHandle(comp, stmt.expression);
        }
      }
      return undefined;
    } finally {
      comp.currentHook = prev;
    }
  }

  compilePrototype(
    call: ts.CallExpression,
    publicName?: string,
    protoEnv?: StaticEnv
  ): IR.ComponentBody {
    const savedStatic = this.staticEnv;
    this.staticEnv = mergeStaticEnv(savedStatic, protoEnv);
    try {
      const cfg =
        (call.arguments[0] && asObj(this.resolveExpr(call.arguments[0]))) ||
        fail('producer/prototype', call, 'definePrototype needs object.');
      const pNameExpr = getObjectPropExpr(cfg, 'name');
      const pNameVal = pNameExpr ? this.staticString(pNameExpr) : 'component';
      if (pNameExpr && pNameVal === undefined) {
        const st = this.evalStatic(pNameExpr, this.staticEnv);
        rejectSource(
          'PUI_STATIC_NAME',
          'name',
          st?.kind === 'expr' ? st.node : pNameExpr,
          'Prototype name must be a static string.'
        );
      }
      const protoName = pNameVal ?? 'component';
      const sp = findObjectProp(cfg, 'setup');
      const setupFn =
        sp &&
        (ts.isMethodDeclaration(sp)
          ? sp
          : getObjectPropExpr(cfg, 'setup') && this.resolveExpr(getObjectPropExpr(cfg, 'setup')!));
      if (!setupFn || !ts.isFunctionLike(setupFn) || !setupFn.body)
        fail('producer/prototype', call, 'Missing setup.');
      const name =
        publicName ??
        this.exportNameOf(call) ??
        this.localBindingName(call) ??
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
        env: new Map(),
        typesById: new Map(),
        helperCache: new Map(),
      };
      this.evalSetupBody(
        comp,
        setupFn,
        setupFn.parameters[0] && ts.isIdentifier(setupFn.parameters[0].name)
          ? this.symOf(setupFn.parameters[0].name)
          : undefined
      );
      for (const cap of comp.capabilities) {
        if (cap.kind !== 'anatomy') continue;
        const capNode = comp.capNodes?.get(cap) ?? call;
        const famId = cap.meta?.family,
          roleName = cap.meta?.role;
        const fam = this.families.find((f) => f.id === famId);
        const roleSpec = fam?.roles.find((r) => r.name === roleName);
        if (!fam || !roleSpec)
          rejectSource(
            'PUI_ANATOMY_ROLE',
            'anatomy',
            capNode,
            'Anatomy usage requires a valid role claim.'
          );
        for (const st of roleSpec.states) {
          const proj = comp.projections.find((p) => p.name === st.name);
          const beh = proj && comp.behaviors.find((b) => b.binding.id === proj.fn);
          if (!beh || beh.binding.type !== st.type) {
            rejectSource(
              'PUI_ANATOMY_CONTRACT',
              'anatomy',
              capNode,
              `Role ${roleSpec.name} requires exposed state ${st.name}: ${st.type}.`
            );
          }
        }
        for (const act of roleSpec.actions) {
          const expAct = comp.actions.find((a) => a.name === act.name);
          const beh = expAct && comp.behaviors.find((b) => b.binding.id === expAct.fn);
          if (
            !beh ||
            beh.params.length !== act.params.length ||
            beh.params.some((p, i) => p.type !== act.params[i])
          ) {
            rejectSource(
              'PUI_ANATOMY_CONTRACT',
              'anatomy',
              capNode,
              `Role ${roleSpec.name} requires exposed action ${act.name}.`
            );
          }
        }
        if (roleSpec.focusSelf) {
          const foc = comp.capabilities.find((c) => c.kind === 'focus');
          if (foc?.meta?.command !== 'focusSelf') {
            rejectSource(
              'PUI_ANATOMY_CONTRACT',
              'anatomy',
              capNode,
              `Role ${roleSpec.name} requires exposed method focusSelf.`
            );
          }
        }
      }
      if (!comp.renderFn?.body) fail('producer/view', call, 'setup must return renderer.');
      const renderSym =
        comp.renderFn.parameters[0] && ts.isIdentifier(comp.renderFn.parameters[0].name)
          ? this.symOf(comp.renderFn.parameters[0].name)
          : undefined;
      const vRead = (n: string, e: ts.Expression, t: IR.ValueType, rEnv?: StaticEnv) => {
        const saved = this.staticEnv;
        if (rEnv) this.staticEnv = mergeStaticEnv(saved, rEnv);
        try {
          return this.makeRead(comp, n, e, t, renderSym);
        } finally {
          this.staticEnv = saved;
        }
      };

      type RChoice = {
        kind: 'choice';
        selector: ts.Expression;
        selEnv: StaticEnv;
        cases: readonly [string, ts.FunctionLikeDeclaration, StaticEnv][];
      };
      const evalRenderArg = (arg: ts.Expression, callerEnv: StaticEnv): StaticVal => {
        const inner = unwrap(arg);
        if (ts.isObjectLiteralExpression(inner)) {
          const props = new Map<string, StaticVal>();
          for (const e of objectEntries(inner)) props.set(e.name, evalRenderArg(e.expr, callerEnv));
          return { kind: 'obj', props };
        }
        const st = this.evalStatic(inner, callerEnv);
        if (st && st.kind !== 'expr') return st;
        return st?.kind === 'expr'
          ? { ...st, env: st.env ?? callerEnv }
          : { kind: 'expr', node: inner, env: callerEnv };
      };
      let slotCount = 0;
      const childExprs = new Map<IR.ChildView, ts.Expression>();
      const svgVal = (env: StaticEnv): StaticVal => ({
        kind: 'expr',
        node: ts.factory.createIdentifier('__svg__'),
        env,
      });
      const inlineShape = (
        expr: ts.Expression,
        rEnv: StaticEnv,
        nestedSvg = false
      ): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } => {
        const u = unwrap(expr);
        if (ts.isIdentifier(u)) {
          const s = this.symOf(u);
          const v = s ? (rEnv.get(s) ?? this.evalStatic(u, rEnv)) : undefined;
          if (v?.kind === 'expr') return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
        }
        if (ts.isCallExpression(u)) {
          if (ts.isPropertyAccessExpression(u.expression)) {
            const recv = unwrap(u.expression.expression);
            if (ts.isPropertyAccessExpression(recv) && recv.name.text === 'svg')
              return { svgNodes: [lowerSvg(u, rEnv, nestedSvg)] };
            const recvSt = ts.isIdentifier(recv) ? rEnv.get(this.symOf(recv)!) : undefined;
            if (
              recvSt?.kind === 'expr' &&
              ts.isIdentifier(recvSt.node) &&
              recvSt.node.text === '__svg__'
            )
              return { svgNodes: [lowerSvgTag(u.expression.name.text, u, rEnv, nestedSvg)] };
          }
          const cal = ts.isIdentifier(u.expression)
            ? (rEnv.get(this.symOf(u.expression)!) ?? this.evalStatic(u.expression, rEnv))
            : this.evalStatic(u.expression, rEnv);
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
                const ret = ts.isBlock(fn.body!)
                  ? fn.body!.statements.find(ts.isReturnStatement)?.expression
                  : (fn.body as ts.Expression);
                return { key, children: ret ? (inlineShape(ret, bEnv).svgNodes ?? []) : [] };
              }),
              source: this.spanOf(u),
            };
            return { svgNodes: [gc] };
          }
          const sig =
            cal?.kind === 'fn' ? cal.decl : this.checker.getResolvedSignature(u)?.declaration;
          if (
            sig &&
            ts.isFunctionLike(sig) &&
            'body' in sig &&
            sig.body &&
            !sig.getSourceFile().isDeclarationFile
          ) {
            const sub = new Map(cal?.kind === 'fn' ? cal.env : rEnv);
            const choices = new Map<ts.Symbol, RChoice>();
            sig.parameters.forEach((p, i) => {
              if (!ts.isIdentifier(p.name) || i >= u.arguments.length) return;
              const ps = this.symOf(p.name);
              if (!ps) return;
              const a = unwrap(u.arguments[i]!);
              if (ts.isPropertyAccessExpression(a) && a.name.text === 'svg') {
                sub.set(ps, svgVal(rEnv));
                return;
              }
              sub.set(ps, evalRenderArg(a, rEnv));
            });
            const bodyStmts = ts.isBlock(sig.body) ? sig.body.statements : [];
            for (const st of bodyStmts) {
              if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
                for (const d of st.declarationList.declarations) {
                  if (!ts.isIdentifier(d.name) || !d.initializer) continue;
                  const ds = this.symOf(d.name);
                  if (!ds) continue;
                  const init = unwrap(d.initializer);
                  if (ts.isElementAccessExpression(init)) {
                    const base = this.evalStatic(init.expression, sub);
                    if (base?.kind === 'obj') {
                      const cases: [string, ts.FunctionLikeDeclaration, StaticEnv][] = [];
                      for (const [k, v] of base.props)
                        if (v.kind === 'fn') cases.push([k, v.decl, v.env]);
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
                if (choices.size)
                  for (const [k, v] of choices) sub.set(k, v as unknown as StaticVal);
                const retU = unwrap(st.expression);
                if (
                  ts.isCallExpression(retU) &&
                  ts.isPropertyAccessExpression(retU.expression) &&
                  /^(el|slot|child|nativeControl)$/.test(retU.expression.name.text)
                ) {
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
      const lowerSvgTag = (
        rawTag: string,
        expr: ts.CallExpression,
        rEnv: StaticEnv,
        nested = false
      ): IR.Geometry => {
        const tag = (rawTag === 'root' ? 'svg' : rawTag) as IR.SvgTag;
        if (nested && tag === 'svg')
          rejectSource('PUI_SVG_NESTED', 'svg', expr, 'Nested svg.root is not allowed inside SVG.');
        if (!isSvgTag(tag)) fail('producer/svg', expr, `Unknown svg ${tag}.`);
        const pObj = asObj(expr.arguments[0]),
          childArg = expr.arguments[1] && unwrap(expr.arguments[1]);
        const kids = childArg
          ? ts.isArrayLiteralExpression(childArg)
            ? [...childArg.elements]
            : [childArg]
          : [];
        const saved = this.staticEnv;
        this.staticEnv = mergeStaticEnv(saved, rEnv);
        let attrs: IR.ChildProp[] = [];
        try {
          attrs = pObj
            ? objectEntries(pObj).map((e) => ({
                name: e.name,
                fn: vRead(`svg_${e.name}`, e.expr, this.exprType(e.expr), rEnv),
                source: this.spanOf(e.node),
              }))
            : [];
        } finally {
          this.staticEnv = saved;
        }
        return {
          kind: 'svg',
          tag,
          source: this.spanOf(expr),
          attributes: attrs,
          children: kids.flatMap((c) => {
            const ex = inlineShape(c as ts.Expression, rEnv, true);
            return ex.svgNodes ?? [lowerSvg(c as ts.Expression, rEnv, true)];
          }),
        };
      };
      const lowerSvg = (
        raw: ts.Expression,
        rEnv: StaticEnv = this.staticEnv,
        nested = false
      ): IR.Geometry => {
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
          const method = expr.expression.name.text,
            recv = unwrap(expr.expression.expression);
          if (ts.isPropertyAccessExpression(recv) && recv.name.text === 'svg')
            return lowerSvg(expr, rEnv);
          const recvSt = ts.isIdentifier(recv) ? rEnv.get(this.symOf(recv)!) : undefined;
          if (
            recvSt?.kind === 'expr' &&
            ts.isIdentifier(recvSt.node) &&
            recvSt.node.text === '__svg__'
          )
            return lowerSvgTag(method, expr, rEnv);
          if (method === 'slot') {
            if (++slotCount > 1)
              rejectSource(
                'PUI_SLOT_DUPLICATE',
                'slot-duplicate',
                expr,
                'Component allows at most one view.slot().'
              );
            return { kind: 'slot', source: this.spanOf(expr) };
          }
          if (method === 'nativeControl')
            return {
              kind: 'element',
              tag: 'native-control',
              children: [],
              source: this.spanOf(expr),
            };
          if (method === 'child') {
            const argNode = unwrap(expr.arguments[0]!);
            const sv = this.evalStatic(argNode, mergeStaticEnv(this.staticEnv, rEnv));
            const pc = sv?.kind === 'proto' ? sv.call : this.resolveExpr(argNode);
            if (!ts.isCallExpression(pc) || this.authName(pc.expression) !== 'definePrototype')
              fail('producer/child', expr, 'Expected Prototype.');
            const cEnv = sv?.kind === 'proto' ? sv.env : undefined;
            const cacheKey = sv?.kind === 'proto' ? sv.key : `${pc.pos}`;
            let cid = this.componentCache.get(cacheKey);
            if (!cid) {
              const argSym = ts.isIdentifier(argNode) ? this.symOf(argNode) : undefined;
              const hint =
                (argSym ? this.entryExports.get(argSym) : undefined) ??
                (ts.isIdentifier(argNode) ? argNode.text : undefined) ??
                this.exportNameOf(pc) ??
                this.localBindingName(pc);
              const cb = this.compilePrototype(pc, hint, cEnv);
              cid = cb.id;
              this.componentCache.set(cacheKey, cid);
              this.components.push(cb);
            }
            const opts = asObj(expr.arguments[1])!,
              pObj = asObj(getObjectPropExpr(opts, 'props'));
            const node: IR.ChildView = {
              kind: 'child',
              component: cid,
              key: vRead('child_key', getObjectPropExpr(opts, 'key')!, 'text', rEnv),
              props: pObj
                ? objectEntries(pObj).map((e) => ({
                    name: e.name,
                    fn: vRead(`cp_${e.name}`, e.expr, this.exprType(e.expr), rEnv),
                    source: this.spanOf(e.node),
                  }))
                : [],
              source: this.spanOf(expr),
            };
            childExprs.set(node, expr);
            return node;
          }
          if (method === 'el') {
            const tag = (readString(expr.arguments[0]) ?? 'div') as
                | 'span'
                | 'i'
                | 'section'
                | 'div'
                | 'button',
              opts = asObj(expr.arguments[1]),
              kidsArr = asArr(expr.arguments[2]);
            const styleE = opts && getObjectPropExpr(opts, 'style'),
              disE = opts && getObjectPropExpr(opts, 'disabled'),
              tabE = opts && getObjectPropExpr(opts, 'tabIndex');
            const children: IR.ViewNode[] = kidsArr
              ? kidsArr.elements.map((k) => {
                  const ke = unwrap(k as ts.Expression);
                  if (
                    ts.isCallExpression(ke) &&
                    ts.isPropertyAccessExpression(ke.expression) &&
                    /^(el|slot|child|nativeControl)$/.test(ke.expression.name.text)
                  )
                    return lowerView(ke, rEnv);
                  if (
                    ts.isCallExpression(ke) &&
                    ts.isPropertyAccessExpression(ke.expression) &&
                    ts.isPropertyAccessExpression(ke.expression.expression) &&
                    ke.expression.expression.name.text === 'svg'
                  )
                    return lowerSvg(ke, rEnv);
                  if (ts.isCallExpression(ke)) {
                    const ex = inlineShape(ke, rEnv);
                    if (ex.svgNodes?.[0]) return ex.svgNodes[0];
                    if (ex.viewNode) return ex.viewNode;
                  }
                  return {
                    kind: 'text',
                    value: vRead('text', ke, 'text', rEnv),
                    source: this.spanOf(ke),
                  };
                })
              : [];
            return {
              kind: 'element',
              tag,
              children,
              source: this.spanOf(expr),
              ...(styleE ? { style: vRead('style', styleE, 'tokens', rEnv) } : {}),
              ...(disE ? { disabled: vRead('disabled', disE, 'bool', rEnv) } : {}),
              ...(tabE ? { tabIndex: vRead('tabIndex', tabE, 'number', rEnv) } : {}),
            };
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
          if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
            for (const d of st.declarationList.declarations) {
              if (!ts.isIdentifier(d.name) || !d.initializer) continue;
              const ds = this.symOf(d.name),
                init = unwrap(d.initializer);
              if (!ds) continue;
              if (
                renderSym &&
                ts.isPropertyAccessExpression(init) &&
                init.name.text === 'svg' &&
                this.symOf(unwrap(init.expression)) === renderSym
              ) {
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
      const hasNativeCap = comp.capabilities.some(
        (c) => CAPABILITY_REGISTRY[c.kind]?.category === 'native'
      );
      const isNativeRoot =
        rootView.kind === 'element' &&
        rootView.tag === 'native-control' &&
        !rootView.children.length;
      const hasNativeNode = (n: IR.ViewNode): boolean =>
        n.kind === 'element' && (n.tag === 'native-control' || n.children.some(hasNativeNode));
      if (hasNativeCap && !isNativeRoot)
        rejectSource(
          'PUI_NATIVE_ROOT',
          'native-control',
          rootExpr,
          'Native control requires renderer.nativeControl() root.'
        );
      if (!hasNativeCap && hasNativeNode(rootView))
        rejectSource(
          'PUI_NATIVE_ROOT',
          'native-control',
          rootExpr,
          'renderer.nativeControl() requires a native control capability.'
        );
      if (comp.capabilities.some((c) => c.kind === 'trigger')) {
        let directTriggers = 0;
        const walkView = (n: IR.ViewNode) => {
          if (n.kind === 'child') {
            const target = this.components.find((c) => c.id === n.component);
            if (target?.capabilities.some((c) => c.kind === 'trigger') && ++directTriggers > 1) {
              rejectSource(
                'trigger-branch',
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
        name:
          publicName ??
          this.exportNameOf(call) ??
          this.localBindingName(call) ??
          defaultComponentName(call.getSourceFile().fileName),
        prototypeName: protoName,
        source: this.spanOf(call),
        props: comp.props,
        consumes: comp.consumes,
        provides: comp.provides,
        fields: comp.fields,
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

  checkModuleInit(): void {
    const state = new Map<ts.SourceFile, 1 | 2>(),
      modEx = new Map<ts.SourceFile, Set<ts.Symbol>>();
    const ownExports = (sf: ts.SourceFile): Set<ts.Symbol> =>
      modEx.get(sf) ??
      (() => {
        const set = new Set<ts.Symbol>(),
          modSym = this.checker.getSymbolAtLocation(sf);
        if (modSym)
          for (const exp of this.checker.getExportsOfModule(modSym)) {
            const target = unalias(this.checker, exp);
            if (target) set.add(target);
          }
        modEx.set(sf, set);
        return set;
      })();
    const visit = (sf: ts.SourceFile) => {
      if (sf.isDeclarationFile || sf.fileName === PRELUDE_PATH || state.has(sf)) return;
      state.set(sf, 1);
      for (const stmt of sf.statements)
        if (
          (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
          stmt.moduleSpecifier &&
          ts.isStringLiteral(stmt.moduleSpecifier)
        ) {
          const ms = this.checker.getSymbolAtLocation(stmt.moduleSpecifier),
            dep =
              ms?.valueDeclaration && ts.isSourceFile(ms.valueDeclaration)
                ? ms.valueDeclaration
                : ms?.declarations?.find(ts.isSourceFile);
          if (dep && !dep.isDeclarationFile) visit(dep);
        }
      const scan = (node: ts.Node) => {
        if (
          ts.isFunctionLike(node) ||
          ts.isTypeNode(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isInterfaceDeclaration(node)
        )
          return;
        if (ts.isIdentifier(node)) {
          const sym = this.symOf(node),
            decl = sym?.valueDeclaration,
            dsf = decl?.getSourceFile();
          if (
            sym &&
            decl &&
            dsf &&
            dsf !== sf &&
            !dsf.isDeclarationFile &&
            state.get(dsf) === 1 &&
            ownExports(dsf).has(sym) &&
            ts.isVariableDeclaration(decl)
          ) {
            fail(
              'producer/module-initialization-order',
              node,
              `Cyclic eager read of ${node.text}.`
            );
          }
        }
        ts.forEachChild(node, scan);
      };
      for (const stmt of sf.statements)
        if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) scan(stmt);
      state.set(sf, 2);
    };
    visit(this.entryFile);
  }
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
          code: 'PUI_MISSING_ENTRY',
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
    prod.checkModuleInit();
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
    const pv = targetExpr ? prod.evalStatic(targetExpr, prod.staticEnv) : undefined;
    const protoCall = pv?.kind === 'proto' ? pv.call : targetExpr && prod.resolveExpr(targetExpr);
    if (
      !protoCall ||
      !ts.isCallExpression(protoCall) ||
      prod.authName(protoCall.expression) !== 'definePrototype'
    ) {
      const sym =
        protoCall && ts.isCallExpression(protoCall) ? prod.symOf(protoCall.expression) : undefined;
      const declFile = sym?.declarations?.[0]?.getSourceFile().fileName;
      const isAltAuth =
        sym?.name === 'definePrototype' && declFile && declFile !== AUTHORING_DECLARATIONS;
      fail(
        isAltAuth ? 'producer/authoring-origin' : 'producer/entry',
        exportDecl ?? entryFile,
        isAltAuth
          ? 'definePrototype must resolve to @proto.ui/core/authoring.'
          : `Export ${exportName} is not a Prototype.`
      );
    }
    const rootName =
      entry.publicName ?? (exportName === 'default' ? defaultComponentName(filePath) : exportName);
    const root = prod.compilePrototype(
      protoCall,
      rootName,
      pv?.kind === 'proto' ? pv.env : undefined
    );
    return {
      status: 'produced',
      sourceClosure,
      component: {
        version: 6,
        ...root,
        ...(prod.families.length ? { families: prod.families } : {}),
        types: prod.types,
        keys: prod.keys,
        externs: prod.externs,
        components: prod.components,
      },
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
