/** Shared TS expression nodes and host statement/view realization. */
import ts from 'typescript';
import {
  CAPABILITY_REGISTRY,
  capabilityReservedProps,
  isNativeControl,
  portableMaterialSlot,
} from '../capabilities.ts';
import {
  capabilityOf,
  componentBodies,
  lookupDataType,
  viewNodes,
  type AnatomyFamilyIR,
  type AnatomyRole,
  type Behavior,
  type Binding,
  type CapabilityKind,
  type CapabilityUse,
  type ChangeObserver,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type CommitEffect,
  type ContextRead,
  type DataField,
  type DataRef,
  type DataType,
  type EventConnection,
  type Expr,
  type ExternIR,
  type HtmlView,
  type InitialField,
  type InputBinding,
  type LiteralValue,
  type ScalarType,
  type SlotView,
  type SourceSpan,
  type Stmt,
  type SvgView,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import type { BodyAnalysis, LoweredUnit, TaskPlan } from '../middle.ts';
import type { ReservedHostProp } from '../target-description.ts';
import { emitFlow } from './flow.ts';
import {
  requireExternBinding,
  type EsmExternBindings,
  type EsmTarget,
} from '../targets/extern-bindings.ts';
import { reject, unsupportedHostName, type ReachedExtern } from '../targets/validate.ts';
import {
  call,
  factory as tsFactory,
  hostExpression,
  identifier,
  literalNode,
  lowerExpression,
  member,
  plainNode,
  printExpression,
  printNode,
  readonlyArray,
  readonlyField,
  scalarType,
  textType,
} from './typescript-ast.ts';
import {
  CodeWriter,
  ImportBag,
  NameAllocator,
  memberAccessExpr,
  propKey,
  quoteStr,
} from './code-writer.ts';

/** Select an already resolved task publication; this does not discover writes at runtime. */
export function emitTaskCommitSelection(
  writer: CodeWriter,
  plan: TaskPlan,
  boundary: Extract<Stmt, { kind: 'commit' }>,
  view: string
): void {
  const index = plan.publicationIndex.get(boundary);
  if (index === undefined)
    reject('ir-shape', boundary.source, 'Task commit has no middle-end publication plan.');
  if (plan.publications.length > 1) writer.line(`${view}.$publication = ${index};`);
}

/** Print the exact field group selected by a successful task segment. */
export function emitTaskPublication(
  writer: CodeWriter,
  plan: TaskPlan,
  view: string,
  publish: (fields: readonly string[]) => void
): void {
  if (plan.publications.length <= 1) {
    const fields = plan.publications[0];
    if (fields?.length) publish(fields);
    return;
  }
  writer.block(`switch (${view}.$publication) {`, () => {
    plan.publications.forEach((fields, index) => {
      if (!fields.length) return;
      writer.block(`case ${index}: {`, () => {
        publish(fields);
        writer.line('break;');
      });
    });
  });
}

export interface HostHooks {
  target: EsmTarget;
  readProp: (prop: InputBinding) => string;
  readState: (field: InitialField) => string;
  readCapture: (field: InitialField) => string;
  readContext: (ctx: ContextRead) => string;
  writeState: (id: string, valueExpr: string) => string;
  emitSignal: (signal: Binding, valueExpr: string) => string;
  startTask: (id: string, args: readonly string[]) => string;
  cancelTask: (id: string) => string;
  awaitExtern: (extern: ExternIR, args: readonly string[]) => string;
  callCapOp?: (cap: string, op: string, args: readonly string[], isStmt: boolean) => string;
  anatomyPart?: (familyId: string) => string;
}

export interface TsEmitOptions {
  bindings?: EsmExternBindings;
  trustedHostTypes?: boolean;
  componentName?: string;
}
interface DataUsage {
  alias: string;
  eqName: string;
  sameName: string;
  used: boolean;
  eq: boolean;
  same: boolean;
}

export interface TsEmitContext {
  unit: LoweredUnit;
  ir: ComponentIR;
  body: ComponentBody;
  analysis: BodyAnalysis;
  hooks: HostHooks;
  names: NameAllocator;
  imports: ImportBag;
  trustedHostTypes: boolean;
  bindings?: EsmExternBindings;
  propsById: ReadonlyMap<string, InputBinding>;
  fieldsById: ReadonlyMap<string, InitialField>;
  signalsById: ReadonlyMap<string, Binding>;
  contextsById: ReadonlyMap<string, ContextRead>;
  externsById: ReadonlyMap<string, ExternIR>;
  fnNames: Map<string, string>;
  localNames: Map<string, string>;
  dataUsage: Map<DataRef, DataUsage>;
  needTextFold: boolean;
  needTextContains: boolean;
  needSameTokens: boolean;
}

export function eventPropName(
  name: string,
  style: 'onCamelCase' | 'camelCase' | 'kebab-case' = 'onCamelCase'
): string {
  const camel = name.replace(/[-_]+([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
  if (style === 'camelCase') return camel;
  if (style === 'kebab-case') return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  return `on${camel[0] ? camel[0].toUpperCase() + camel.slice(1) : ''}`;
}

/** Plain checked data (a material slot or candidate) as a TS literal, keys in their recorded order. */
export const plainLit = (value: unknown): string => printNode(plainNode(value));

/** `Data{i}` and its equality helper names for every data type of the unit, allocated in type order. */
export function allocDataUsage(ir: ComponentIR, names: NameAllocator): Map<DataRef, DataUsage> {
  return new Map(
    ir.types.map((_, index) => {
      const alias = names.take(`Data${index}`);
      return [
        `data:${index}`,
        {
          alias,
          eqName: names.take(`equal${alias}`),
          sameName: names.take(`same${alias}`),
          used: false,
          eq: false,
          same: false,
        },
      ] as const;
    })
  );
}

/** A module's context before any body: shared names, imports and data, and empty per-body tables. */
export function moduleTsContext(
  unit: LoweredUnit,
  names: NameAllocator,
  imports: ImportBag,
  dataUsage: Map<DataRef, DataUsage>,
  hooks: HostHooks,
  options: TsEmitOptions = {}
): TsEmitContext {
  return {
    unit,
    ir: unit.ir,
    body: unit.ir,
    analysis: unit.bodies.get(unit.ir.id)!,
    hooks,
    names,
    imports,
    trustedHostTypes: options.trustedHostTypes ?? false,
    bindings: options.bindings,
    propsById: new Map(),
    fieldsById: new Map(),
    signalsById: new Map(),
    contextsById: new Map(),
    externsById: new Map(unit.ir.externs.map((ext) => [ext.binding.id, ext])),
    fnNames: new Map(),
    localNames: new Map(),
    dataUsage,
    needTextFold: false,
    needTextContains: false,
    needSameTokens: false,
  };
}

/** `base` narrowed to one body, with that body's tables and fresh local names. */
export const bodyTsContext = (base: TsEmitContext, body: ComponentBody): TsEmitContext => ({
  ...base,
  body,
  analysis: base.unit.bodies.get(body.id)!,
  propsById: new Map(body.props.map((prop) => [prop.id, prop])),
  fieldsById: new Map(body.fields.map((field) => [field.binding.id, field])),
  signalsById: new Map(body.signals.map((sig) => [sig.id, sig])),
  contextsById: new Map(body.consumes.map((ctx) => [ctx.binding.id, ctx])),
  fnNames: new Map(),
  localNames: new Map(),
});

export function createTsEmitContext(
  unit: LoweredUnit,
  body: ComponentBody,
  hooks: HostHooks,
  options: TsEmitOptions = {}
): TsEmitContext {
  const names = new NameAllocator();
  names.take(options.componentName ?? body.name);
  const imports = new ImportBag(names);
  const ctx = bodyTsContext(
    moduleTsContext(unit, names, imports, allocDataUsage(unit.ir, names), hooks, options),
    body
  );
  for (const fn of body.behaviors) ctx.fnNames.set(fn.binding.id, names.take(fn.binding.name));
  return ctx;
}

const SCALAR_TS: Record<ScalarType, string> = {
  bool: printNode(scalarType('bool')),
  number: printNode(scalarType('number')),
  text: printNode(scalarType('text')),
  unit: printNode(scalarType('unit')),
  tokens: printNode(scalarType('tokens')),
};
function isScalar(type: ValueType): type is ScalarType {
  return Object.hasOwn(SCALAR_TS, type);
}
function dataAlias(ctx: TsEmitContext, type: DataRef): string {
  const usage = ctx.dataUsage.get(type)!;
  usage.used = true;
  return usage.alias;
}
export function emitTsType(ctx: TsEmitContext, type: ValueType): string {
  return isScalar(type) ? SCALAR_TS[type] : dataAlias(ctx, type);
}

export const emitTextOptions = (options: readonly string[]): string =>
  printNode(tsFactory.createUnionTypeNode(options.map(textType)));

export const emitLiteral = (lit: LiteralValue): string => printExpression(literalNode(lit));

export interface FamilyEmit {
  readonly family: AnatomyFamilyIR;
  readonly table: string;
  readonly channel: string;
  readonly slot: string;
}

export function buildAnatomyFamilies(
  ir: ComponentIR,
  names: NameAllocator
): Map<string, FamilyEmit> {
  return new Map(
    (ir.families ?? []).map((f) => {
      const base = f.debugName.replace(/[^a-zA-Z0-9_$]+/g, '_');
      const title = base ? `${base[0]!.toUpperCase()}${base.slice(1)}` : 'Family';
      return [
        f.id,
        {
          family: f,
          table: names.take(`${title}Parts`),
          channel: names.take(`${title}Domain`),
          slot: `part_${f.id.replace(/[^a-zA-Z0-9_]/g, '_')}`,
        },
      ] as const;
    })
  );
}

export function emitAnatomyInterfaces(
  families: ReadonlyMap<string, FamilyEmit>,
  tsType: (t: ValueType) => string,
  focusOptType: () => string,
  out: CodeWriter
): void {
  for (const { family, table } of families.values()) {
    out.block(`interface ${table} {`, () => {
      for (const r of family.roles) {
        const mems = [
          ...r.states.map((s) => `readonly ${propKey(s.name)}: () => ${tsType(s.type)}`),
          ...r.actions.map(
            (a) =>
              `readonly ${propKey(a.name)}: (${a.params.map((t, i) => `a${i}: ${tsType(t)}`).join(', ')}) => void`
          ),
          ...(r.focusSelf ? [`readonly focusSelf: (options?: ${focusOptType()}) => void`] : []),
        ];
        out.line(`readonly ${propKey(r.name)}: { ${mems.join('; ')} };`);
      }
    });
  }
}

export function emitPartAliases(
  ir: ComponentIR,
  dataUsage: ReadonlyMap<DataRef, { alias: string; used: boolean }>,
  families: ReadonlyMap<string, FamilyEmit>,
  out: CodeWriter
): void {
  ir.types.forEach((dt, i) => {
    const u = dataUsage.get(`data:${i}`)!;
    if (!u.used || (dt.kind !== 'part' && dt.kind !== 'parts')) return;
    const lease = tsFactory.createFunctionTypeNode(
      undefined,
      [],
      tsFactory.createIndexedAccessTypeNode(
        tsFactory.createTypeReferenceNode(families.get(dt.family)!.table),
        textType(dt.role)
      )
    );
    writeAlias(out, u.alias, dt.kind === 'part' ? lease : readonlyArray(lease));
    u.used = false;
  });
}

export function anatomyCallCode(
  op: string,
  args: readonly string[],
  bindTemp: (name: string, val: string) => string = (_n, v) => v
): string {
  const pt = bindTemp('part', args[0]!);
  if (op === 'focusSelf') {
    const cfg = args[1] ? JSON.stringify(JSON.parse(JSON.parse(args[1]))) : '';
    return `${pt}().focusSelf(${cfg})`;
  }
  const act = JSON.parse(args[1]!) as string;
  const cArgs = args.slice(2).map((a, i) => bindTemp(`pa${i}`, a));
  return `${memberAccessExpr(`${pt}()`, act)}(${cArgs.join(', ')})`;
}

export function anatomyThunk(op: string, args: readonly string[]): string {
  const act = anatomyCallCode(op, args, (name) => (name === 'part' ? '$p' : `$a${name.slice(2)}`));
  const ps = ['$p', ...(op === 'call' ? args.slice(2).map((_, i) => `$a${i}`) : [])];
  const vals = [args[0]!, ...(op === 'call' ? args.slice(2) : [])];
  return `((${ps.join(', ')}) => () => { ${act}; })(${vals.join(', ')})`;
}

const litText = (e?: Expr): string =>
  e?.kind === 'lit' && e.value.kind === 'text' ? e.value.value : '';

function inferAnatomyStateType(
  ctx: TsEmitContext,
  partsExpr: Expr | undefined,
  stName: string
): ValueType | undefined {
  const resolveParts = (e?: Expr): { family: string; role: string } | undefined => {
    if (!e) return undefined;
    if (e.kind === 'capOp' && e.cap === 'anatomy') {
      if (e.op === 'partsOf') return { family: litText(e.args[0]), role: litText(e.args[1]) };
      if (e.op === 'where') return resolveParts(e.args[0]);
    }
    return undefined;
  };
  const info = resolveParts(partsExpr);
  if (info) {
    const t = ctx.ir.families
      ?.find((f) => f.id === info.family)
      ?.roles.find((r) => r.name === info.role)
      ?.states.find((s) => s.name === stName)?.type;
    if (t) return t;
  }
  return ctx.ir.families
    ?.flatMap((f) => f.roles)
    .flatMap((r) => r.states)
    .find((s) => s.name === stName)?.type;
}

function lowerEquality(
  ctx: TsEmitContext,
  type: ValueType | undefined,
  left: ts.Expression,
  right: ts.Expression,
  commitSame = false
): ts.Expression {
  if (type === 'number' && commitSame)
    return call(member(identifier('Object'), 'is'), [left, right]);
  const dataType = type && lookupDataType(ctx.ir.types, type);
  if (type === 'tokens' || dataType?.kind === 'text-list') {
    ctx.needSameTokens = true;
    return call(identifier('sameTokens'), [left, right]);
  }
  if (!dataType || dataType.kind === 'text-literal')
    return tsFactory.createBinaryExpression(left, ts.SyntaxKind.EqualsEqualsEqualsToken, right);
  const usage = ctx.dataUsage.get(type as DataRef)!;
  usage.used = true;
  if (commitSame) usage.same = true;
  else usage.eq = true;
  return call(identifier(commitSame ? usage.sameName : usage.eqName), [left, right]);
}

export function emitEquality(
  ctx: TsEmitContext,
  type: ValueType | undefined,
  left: string,
  right: string,
  commitSame = false
): string {
  return printExpression(
    lowerEquality(ctx, type, hostExpression(left), hostExpression(right), commitSame)
  );
}

/** How one printer names, reads and fires in {@link observeDiff}. */
export interface ObserveDiffHooks {
  /** Names the old value of the `i`th distinct watched value `fn`, or with `chg` its change flag. */
  name: (chg: boolean, fn: Behavior, i: number) => string;
  /** Reads watched value `id` before the write, or with `after` after it. */
  read: (id: string, after: boolean, i: number) => string;
  /** Names a temporary that holds the new value for the comparison. */
  next?: (i: number) => string;
  /** The statement that fires observer function `fn`. */
  fire: (fn: string) => string;
  /** Old values are `let` and advance to the new ones after each diff, for a commit that runs again. */
  roll?: boolean;
  /** The printer already holds the old values, so no snapshot is printed. */
  held?: boolean;
}

/**
 * Observer diffing around a write. Prints `const <old> = <value>;` now for each distinct value the
 * affected observers `obs` watch, and returns the printer to call after the write: per value
 * `const <changed> = !<equal>;`, then per observer `if (<changed> || ...) <fire>;`.
 */
export function observeDiff(
  w: CodeWriter,
  ctx: TsEmitContext,
  fns: ReadonlyMap<string, Behavior>,
  obs: readonly ChangeObserver[],
  h: ObserveDiffHooks
): () => void {
  const ids = [...new Set(obs.flatMap((o) => o.watched))];
  const old = ids.map((id, i) => {
    const o = h.name(false, fns.get(id)!, i);
    if (!h.held) w.line(`${h.roll ? 'let' : 'const'} ${o} = ${h.read(id, false, i)};`);
    return o;
  });
  return () => {
    const chg = ids.map((id, i) => {
      const f = fns.get(id)!,
        c = h.name(true, f, i),
        n = h.next?.(i),
        v = h.read(id, true, i);
      w.line(
        `const ${n ? `${n} = ${v}, ` : ''}${c} = !${emitEquality(ctx, f.binding.type, old[i]!, n ?? v, true)};${h.roll ? ` ${old[i]} = ${n};` : ''}`
      );
      return c;
    });
    for (const o of obs)
      w.line(`if (${o.watched.map((id) => chg[ids.indexOf(id)]).join(' || ')}) ${h.fire(o.fn)};`);
  };
}

/** How a printer runs an action in {@link emitDispatchShell}. */
export interface DispatchShell {
  /** Runs the body at once in the dispatcher instead of handing `$run` to `deferAction`. */
  reenter: boolean;
  /** Owner expression, `$owner` by default. */
  owner?: string;
  /** Local name of a support export. */
  sup: (name: string) => string;
  /** A local dispatcher in place of `dispatchAction`. */
  via?: string | false;
  /** Callback parameters; a `$run` with any is passed `<owner>.read()`. */
  param: string;
  /** The disposed guard is already printed. */
  guarded?: boolean;
  /** Reads the inputs before a `$run` without parameters. */
  touch?: boolean;
  /** A non-unit action has a total, typed outcome and needs no implicit unit result. */
  result?: string;
}

/**
 * The action dispatch shell around `body`: with `reenter` `return <dispatcher>(<owner>, (<param>) =>
 * {`, else the disposed guard, `const $run = (<param>) => {`, the `deferAction` hand-off and
 * `return $run(<owner>.read()?) ?? committed;`.
 */
export function emitDispatchShell(w: CodeWriter, s: DispatchShell, body: () => void): void {
  const { owner: o = '$owner', sup, param: p } = s;
  const result = s.result ? `: ${s.result}` : '';
  if (s.reenter)
    w.block(`return ${s.via || sup('dispatchAction')}(${o}, (${p})${result} => {`, body, '});');
  else {
    if (!s.guarded) w.line(`if (!${o}.active()) return ${sup('disposed')};`);
    w.block(`const $run = (${p})${result} => {`, body, '};');
    const defer = sup('deferAction');
    w.line(`if (${defer}) return ${defer}(${o}, $run);`);
    if (s.touch && !p) w.line(`${o}.read();`);
    w.line(`return $run(${p && `${o}.read()`})${s.result ? '' : ` ?? ${sup('committed')}`};`);
  }
}

/** Preserve a resolved action's captured return after publication and ordered effects. */
export function actionCompletion(
  w: CodeWriter,
  carriesValue: boolean,
  sup: (name: string) => string,
  unitOutcome?: () => string
): {
  commit: (outcome: string | undefined, scope: NameAllocator) => void;
  ret: (value: string | undefined) => void;
} {
  // resolveSegments emits a commit immediately before every successful return.
  let committedOutcome: string;
  return {
    commit(outcome, scope) {
      if (!carriesValue) {
        const value = outcome ?? unitOutcome?.();
        w.line(value ? `return ${value};` : 'return;');
      } else if (outcome) {
        committedOutcome = scope.take('outcome');
        w.line(`const ${committedOutcome} = ${outcome};`);
      } else committedOutcome = sup('committed');
    },
    ret(value) {
      if (carriesValue) w.line(`return ${sup('actionValue')}(${committedOutcome}, ${value});`);
    },
  };
}

export function emitExpr(ctx: TsEmitContext, expr: Expr): string {
  return printExpression(
    lowerExpression(expr, {
      prepared(value) {
        const slot = ctx.localNames.get(value.slot);
        if (!slot) reject('ir-shape', ctx.body.source, 'Prepared operand has no local slot.');
        return tsFactory.createElementAccessExpression(hostExpression(slot), value.index);
      },
      reference(value) {
        switch (value.kind) {
          case 'ref':
            return hostExpression(ctx.localNames.get(value.id) ?? value.id);
          case 'prop':
            return hostExpression(ctx.hooks.readProp(ctx.propsById.get(value.id)!));
          case 'state':
            return hostExpression(ctx.hooks.readState(ctx.fieldsById.get(value.id)!));
          case 'capture':
            return hostExpression(ctx.hooks.readCapture(ctx.fieldsById.get(value.id)!));
          case 'context':
            return hostExpression(ctx.hooks.readContext(ctx.contextsById.get(value.id)!));
          case 'derived':
            return call(identifier(ctx.fnNames.get(value.id) ?? value.id));
        }
      },
      invoke(fn, args) {
        return call(identifier(ctx.fnNames.get(fn) ?? fn), args);
      },
      equal(value, left, right) {
        return lowerEquality(ctx, value.operandType, left, right);
      },
      tagged(value) {
        const type = lookupDataType(ctx.ir.types, value.type);
        return {
          discriminant: type?.kind === 'tagged' ? type.discriminant : 'kind',
          presence: type?.kind === 'presence',
        };
      },
      capability(expr, nodes) {
        const spelling = (): string => {
          const args = nodes.map(printExpression);
          if (expr.cap === 'clock' && expr.op === 'now') return 'performance.now()';
          if (expr.cap === 'text' && expr.op === 'fold') {
            ctx.needTextFold = true;
            return `protoTextFold(${args[0]!})`;
          }
          if (expr.cap === 'text' && expr.op === 'contains') {
            ctx.needTextContains = true;
            return `protoTextContains(${args[0]!}, ${args[1]!})`;
          }
          if (expr.cap === 'anatomy' && ctx.hooks.anatomyPart) {
            const partVar = ctx.hooks.anatomyPart;
            if (expr.op === 'partsOf')
              return `${partVar(litText(expr.args[0]))}.partsOf(${args[1]!})`;
            if (expr.op === 'indexOfSelf') return `${partVar(litText(expr.args[0]))}.indexOfSelf()`;
            if (expr.op === 'length') return `${args[0]!}.length`;
            if (expr.op === 'at') return `${args[0]!}[${args[1]!}]!`;
            if (expr.op === 'get')
              return `${memberAccessExpr(`${args[0]!}()`, litText(expr.args[1]))}()`;
            if (expr.op === 'where' || expr.op === 'indexOfState') {
              const stName = litText(expr.args[1]);
              const cmp = emitEquality(
                ctx,
                inferAnatomyStateType(ctx, expr.args[0], stName),
                `${memberAccessExpr('$p()', stName)}()`,
                args[2]!,
                true
              );
              return `${args[0]!}.${expr.op === 'where' ? 'filter' : 'findIndex'}(($p) => ${cmp})`;
            }
          }
          if (!ctx.hooks.callCapOp)
            reject(
              'host-lowering',
              expr.source ?? ctx.body.source,
              `No TypeScript realization for ${expr.cap}.${expr.op}.`
            );
          return ctx.hooks.callCapOp(expr.cap, expr.op, args, false);
        };
        return hostExpression(spelling());
      },
    })
  );
}

/** Language leaf operations; all statement lists use emitFlow. */
export function emitStmt(
  ctx: TsEmitContext,
  stmt: LeafStmt,
  writer: CodeWriter,
  scope: NameAllocator
): void {
  if (stmt.kind === 'set')
    writer.line(`${ctx.hooks.writeState(stmt.target, emitExpr(ctx, stmt.value))};`);
  else if (stmt.kind === 'emit')
    writer.line(
      `${ctx.hooks.emitSignal(ctx.signalsById.get(stmt.target)!, emitExpr(ctx, stmt.value))};`
    );
  else if (stmt.kind === 'call') {
    const args = stmt.args.map((arg) => emitExpr(ctx, arg));
    const capabilityCall = () => {
      if (!ctx.hooks.callCapOp)
        reject(
          'host-lowering',
          stmt.source,
          `No TypeScript realization for ${stmt.cap}.${stmt.op ?? stmt.fn}.`
        );
      const code = ctx.hooks.callCapOp(stmt.cap ?? 'cap', stmt.op ?? stmt.fn, args, true);
      if (!code.trim())
        reject('host-lowering', stmt.source, 'A capability statement has no host realization.');
      return code;
    };
    const callCode =
      stmt.effect === 'start'
        ? ctx.hooks.startTask(stmt.fn, args)
        : stmt.effect === 'cancel'
          ? ctx.hooks.cancelTask(stmt.fn)
          : stmt.effect === 'cap'
            ? capabilityCall()
            : `${ctx.fnNames.get(stmt.fn) ?? stmt.fn}(${args.join(', ')})`;
    writer.line(`${callCode};`);
  } else if (stmt.kind === 'await') {
    const callCode = ctx.hooks.awaitExtern(
      ctx.externsById.get(stmt.extern)!,
      stmt.args.map((arg) => emitExpr(ctx, arg))
    );
    if (stmt.binding) {
      const localName = scope.take(stmt.binding.name);
      ctx.localNames.set(stmt.binding.id, localName);
      writer.line(`const ${localName} = await ${callCode};`);
    } else writer.line(`await ${callCode};`);
  }
}

export const emitStmts = (
  ctx: TsEmitContext,
  stmts: readonly Stmt[],
  writer: CodeWriter,
  scope: NameAllocator
) => emitStmtList(ctx, writer, stmts, scope, {});

/** A Web host's view construction, independent of behavior/storage hooks. */
type ViewAttributes = { style?: string; disabled?: string; tabIndex?: string; activate?: string };
export interface ViewBindings {
  read(id: string): string;
  action(id: string): string;
  renderText(expr: string): string;
  renderSlot(node: SlotView): string;
  renderChild(
    node: ChildView,
    key: string,
    props: readonly { name: string; value: string }[]
  ): string;
  renderSvg(
    node: SvgView,
    attrs: readonly { name: string; value: string }[],
    children: readonly string[]
  ): string;
  renderElement(node: HtmlView, attrs: () => ViewAttributes, children: () => string[]): string;
}

/** Shared structural view traversal. A host supplies node construction, not a second walker. */
export function emitView(node: ViewNode, binding: ViewBindings): string {
  const read = binding.read;
  const render = (child: ViewNode) => emitView(child, binding);
  switch (node.kind) {
    case 'text':
      return binding.renderText(read(node.value));
    case 'slot':
      return binding.renderSlot(node);
    case 'child':
      return binding.renderChild(
        node,
        read(node.key),
        node.props.map((prop) => ({ name: prop.name, value: read(prop.fn) }))
      );
    case 'svg':
      return binding.renderSvg(
        node,
        node.attributes.map((attr) => ({ name: attr.name, value: read(attr.fn) })),
        node.children.map(render)
      );
    case 'geometry-choice': {
      const selector = read(node.selector);
      const arms = node.cases
        .map(
          (arm) =>
            `case ${quoteStr(arm.key)}: return [${arm.children.map((child) => (child.kind === 'geometry-choice' ? `...${render(child)}` : render(child))).join(', ')}];`
        )
        .join(' ');
      return `(() => { switch (${selector}) { ${arms} } throw new RangeError("Unknown geometry key"); })()`;
    }
    case 'element':
      return binding.renderElement(
        node,
        () => ({
          ...(node.style ? { style: read(node.style) } : {}),
          ...(node.disabled ? { disabled: read(node.disabled) } : {}),
          ...(node.tabIndex ? { tabIndex: read(node.tabIndex) } : {}),
          ...(node.activate ? { activate: binding.action(node.activate) } : {}),
        }),
        () => node.children.map(render)
      );
  }
}

function writeAlias(writer: CodeWriter, name: string, type: ts.TypeNode): void {
  writer.line(printNode(tsFactory.createTypeAliasDeclaration(undefined, name, undefined, type)));
}

function dataTypeNode(ctx: TsEmitContext, data: DataType): ts.TypeNode | undefined {
  const typeOf = (type: ValueType) =>
    isScalar(type) ? scalarType(type) : tsFactory.createTypeReferenceNode(dataAlias(ctx, type));
  const field = (item: DataField) => readonlyField(item.name, typeOf(item.type));
  switch (data.kind) {
    case 'part':
    case 'parts':
      // Anatomy projections belong to the host API and have no data alias.
      return undefined;
    case 'text-list':
      return scalarType('tokens');
    case 'text-literal':
      return textType(data.value);
    case 'record':
      return tsFactory.createTypeLiteralNode(data.fields.map(field));
    case 'presence':
      return tsFactory.createUnionTypeNode([
        tsFactory.createTypeLiteralNode([readonlyField('kind', textType('omitted'))]),
        tsFactory.createTypeLiteralNode([
          readonlyField('kind', textType('present')),
          readonlyField('value', typeOf(data.value)),
        ]),
      ]);
    case 'tagged':
      return tsFactory.createUnionTypeNode(
        data.cases.map((arm) => {
          const payload = lookupDataType(ctx.ir.types, arm.payload);
          if (payload?.kind !== 'record')
            reject('ir-shape', arm.source, `Tagged arm ${arm.tag} requires record payload.`);
          return tsFactory.createTypeLiteralNode([
            readonlyField(data.discriminant, textType(arm.tag)),
            ...payload.fields.map(field),
          ]);
        })
      );
  }
}

export function emitDataDecls(ctx: TsEmitContext, writer: CodeWriter): void {
  // Validation requires data references to point to earlier types; visit users before dependencies.
  for (let idx = ctx.ir.types.length - 1; idx >= 0; idx--) {
    const dt = ctx.ir.types[idx]!,
      usage = ctx.dataUsage.get(`data:${idx}`)!;
    if (!usage.used) continue;
    const mark = (vt: ValueType) => {
      const sub = ctx.dataUsage.get(vt as DataRef);
      if (sub) sub.used = true;
      if (!usage.eq && !usage.same) return;
      const inner = lookupDataType(ctx.ir.types, vt);
      if (vt === 'tokens' || inner?.kind === 'text-list') ctx.needSameTokens = true;
      else if (sub && inner?.kind !== 'text-literal') {
        sub.eq ||= usage.eq;
        sub.same ||= usage.same;
      }
    };
    if (dt.kind === 'presence') mark(dt.value);
    else if (dt.kind === 'record') dt.fields.forEach((f) => mark(f.type));
    else if (dt.kind === 'tagged') dt.cases.forEach((arm) => mark(arm.payload));
  }
  if (ctx.needSameTokens)
    writer.line(
      'function sameTokens(a: readonly string[], b: readonly string[]): boolean { return a.length === b.length && a.every((v, i) => v === b[i]); }'
    );
  if (ctx.needTextFold)
    writer.line(
      'function protoTextFold(v: string): string { return v.normalize("NFKD").replace(/\\p{M}/gu, "").toLowerCase(); }'
    );
  if (ctx.needTextContains)
    writer.line(
      'function protoTextContains(v: string, q: string): boolean { return v.includes(q); }'
    );
  ctx.ir.types.forEach((dataType, idx) => {
    const usage = ctx.dataUsage.get(`data:${idx}`)!;
    if (!usage.used) return;
    const node = dataTypeNode(ctx, dataType);
    if (!node) return;
    writeAlias(writer, usage.alias, node);
    const emitCmp = (fnName: string, commitSame: boolean) =>
      writer.block(`function ${fnName}(a: ${usage.alias}, b: ${usage.alias}): boolean {`, () => {
        if (dataType.kind === 'record')
          writer.line(
            `return ${dataType.fields.length ? dataType.fields.map((field) => emitEquality(ctx, field.type, memberAccessExpr('a', field.name), memberAccessExpr('b', field.name), commitSame)).join(' && ') : 'true'};`
          );
        else if (dataType.kind === 'presence')
          writer.line(
            `return a.kind === "omitted" ? b.kind === "omitted" : b.kind === "present" && ${emitEquality(ctx, dataType.value, 'a.value', 'b.value', commitSame)};`
          );
        else if (dataType.kind === 'tagged') {
          const disc = dataType.discriminant;
          writer.line(
            `if (${memberAccessExpr('a', disc)} !== ${memberAccessExpr('b', disc)}) return false;`
          );
          writer.block(`switch (${memberAccessExpr('a', disc)}) {`, () => {
            for (const arm of dataType.cases) {
              const payload = lookupDataType(ctx.ir.types, arm.payload);
              // The preceding discriminant check establishes that b has a's narrowed type.
              const castB = '(b as typeof a)';
              writer.line(
                `case ${quoteStr(arm.tag)}: return ${payload?.kind === 'record' && payload.fields.length ? payload.fields.map((field) => emitEquality(ctx, field.type, memberAccessExpr('a', field.name), memberAccessExpr(castB, field.name), commitSame)).join(' && ') : 'true'};`
              );
            }
          });
        } else writer.line('return a === b;');
      });
    if (usage.eq) emitCmp(usage.eqName, false);
    if (usage.same) emitCmp(usage.sameName, true);
  });
}

export function emitPropsInterface(
  ctx: TsEmitContext,
  writer: CodeWriter,
  name: string,
  extra: readonly string[] = []
): void {
  writer.block(`export interface ${name} {`, () => {
    for (const prop of ctx.body.props) {
      const pres = lookupDataType(ctx.ir.types, prop.type);
      writer.line(
        `readonly ${propKey(prop.name)}${pres?.kind === 'presence' || prop.default !== undefined ? '?' : ''}: ${pres?.kind === 'presence' ? emitTsType(ctx, pres.value) : prop.options ? emitTextOptions(prop.options) : emitTsType(ctx, prop.type)};`
      );
    }
    if (ctx.unit.description.events === 'listener-props')
      for (const sig of ctx.body.signals)
        writer.line(
          `readonly ${propKey(eventPropName(sig.name, 'onCamelCase'))}?: (value: ${emitTsType(ctx, sig.type)}) => void;`
        );
    extra.forEach((line) => writer.line(line));
  });
}

export function emitExternImports(
  ctx: TsEmitContext,
  reached: readonly ReachedExtern[]
): Map<string, string> {
  const locals = new Map<string, string>();
  for (const item of reached) {
    if (item.extern.intrinsic) continue;
    const binding = requireExternBinding(
      item.extern,
      ctx.hooks.target,
      ctx.bindings,
      item.source,
      item.callPath
    );
    locals.set(
      item.extern.binding.id,
      ctx.imports.add(binding.module, binding.export, item.extern.binding.name)
    );
  }
  return locals;
}

export function emitProjectionInterface(
  w: CodeWriter,
  exported: boolean,
  name: string,
  body: ComponentBody,
  typeOfFn: (fnId: string) => string
): void {
  if (!body.projections.length) return;
  w.block(`${exported ? 'export ' : ''}interface ${name} {`, () => {
    for (const p of body.projections) w.line(`readonly ${propKey(p.name)}: ${typeOfFn(p.fn)};`);
  });
}

export function emitHandleInterface(
  w: CodeWriter,
  exported: boolean,
  name: string,
  projName: string,
  body: ComponentBody,
  paramsOf: (fnId: string) => readonly Binding[],
  tsType: (t: ValueType) => string,
  dispatchType: (fnId: string) => string,
  focusCmd: unknown,
  focusOptType: () => string,
  resetCmd: unknown,
  asProperty = false
): void {
  w.block(
    `${exported ? 'export ' : ''}interface ${name}${body.projections.length ? ` extends ${projName}` : ''} {`,
    () => {
      for (const { name: aName, fn } of body.actions) {
        const disp = dispatchType(fn);
        const params = paramsOf(fn);
        const names = asProperty && params.length ? new NameAllocator() : undefined;
        const sig = params
          .map((p, i) => `${names ? names.take(p.name || `a${i}`) : `a${i}`}: ${tsType(p.type)}`)
          .join(', ');
        w.line(
          asProperty
            ? `readonly ${propKey(aName)}: (${sig}) => ${disp};`
            : `${propKey(aName)}(${sig}): ${disp};`
        );
      }
      if (typeof resetCmd === 'string')
        w.line(
          asProperty
            ? `readonly ${propKey(resetCmd)}: () => void;`
            : `${propKey(resetCmd)}(): void;`
        );
      if (typeof focusCmd === 'string') {
        const fSig = `options?: ${focusOptType()}`;
        w.line(
          asProperty
            ? `readonly ${propKey(focusCmd)}: (${fSig}) => void;`
            : `${propKey(focusCmd)}(${fSig}): void;`
        );
      }
    }
  );
}

export const SCALAR_READ: Readonly<Record<string, string>> = {
  bool: 'readBool',
  number: 'readNumber',
  unit: 'readUnit',
  text: 'readText',
  tokens: 'readTokens',
};

export interface AnatomyClaimEmit {
  readonly family: FamilyEmit;
  readonly role: string;
  readonly roleSpec: AnatomyRole;
  readonly injected: string;
  readonly subs: readonly { role: string; fn: string }[];
}

export function collectAnatomyClaims(
  body: ComponentBody,
  families: ReadonlyMap<string, FamilyEmit>,
  injectName: (family: FamilyEmit) => string
): AnatomyClaimEmit[] {
  return body.capabilities.flatMap((c) => {
    if (c.kind !== 'anatomy' || c.meta?.role === undefined) return [];
    const family = families.get(c.meta.family)!,
      role = c.meta.role,
      subs = c.meta.subscriptions ?? [];
    return [
      {
        family,
        role,
        roleSpec: family.family.roles.find((r) => r.name === role)!,
        injected: injectName(family),
        subs,
      },
    ];
  });
}

export function checkSignalEventCollisions(
  target: string,
  signals: readonly Binding[],
  propBySpelling: ReadonlyMap<string, InputBinding>,
  normalize: (s: string) => string = (s) => s
): void {
  const claimed = new Map<string, string>();
  for (const s of signals) {
    const evProp = normalize(eventPropName(s.name, 'onCamelCase'));
    const hit = propBySpelling.get(evProp);
    if (hit)
      unsupportedHostName(
        target,
        evProp,
        hit.source,
        `Prop ${quoteStr(hit.name)} collides with signal ${quoteStr(s.name)}.`,
        [hit.id, s.id]
      );
    const prev = claimed.get(evProp);
    if (prev)
      unsupportedHostName(target, evProp, s.source, `Two signals claim ${quoteStr(evProp)}.`, [
        prev,
        s.id,
      ]);
    claimed.set(evProp, s.id);
  }
}

export function emitReadValue(
  ctx: TsEmitContext,
  type: ValueType,
  raw: string,
  qOrigin: string,
  opts?: readonly string[],
  trusted = false,
  readNested?: (type: ValueType, raw: string, origin: string) => string
): string {
  const val = (name: string) => ctx.imports.add('@proto.ui/compiler/support/values', name);
  const readEnum = (v: string, choices: readonly string[], o = qOrigin) =>
    `${val('readEnum')}(${v}, [${choices.map(quoteStr).join(', ')}], ${o})`;
  if (opts) return readEnum(raw, opts);
  if (SCALAR_READ[type])
    return trusted && (type === 'bool' || type === 'number')
      ? raw
      : `${val(SCALAR_READ[type]!)}(${raw}, ${qOrigin})`;
  const dt = lookupDataType(ctx.ir.types, type);
  if (!dt) return raw;
  if (dt.kind === 'text-list') return `${val('readTextList')}(${raw}, ${qOrigin})`;
  if (dt.kind === 'text-literal') return trusted ? raw : readEnum(raw, [dt.value]);
  const own = (name: string) => `${val('ownMember')}(o, ${quoteStr(name)}, ${qOrigin})`;
  const wrapObj = (expr: string) => `((o) => ${expr})(${val('readObject')}(${raw}, ${qOrigin}))`;
  const childOrig = (name: string) => `(${qOrigin}) + ${quoteStr(`.${name}`)}`;
  const read = readNested ?? ((t: ValueType, v: string, o: string) => emitReadValue(ctx, t, v, o));
  const fields = (fs: readonly { name: string; type: ValueType }[]) =>
    fs.map((f) => `${propKey(f.name)}: ${read(f.type, own(f.name), childOrig(f.name))}`).join(', ');
  if (dt.kind === 'presence') {
    const k = readEnum(own('kind'), ['omitted', 'present'], qOrigin);
    return wrapObj(
      `${k} === "omitted" ? ${val('omittedInput')} : ${val('presentInput')}(${read(dt.value, own('value'), childOrig('value'))})`
    );
  }
  if (dt.kind === 'record') return wrapObj(`Object.freeze({ ${fields(dt.fields)} })`);
  if (dt.kind !== 'tagged') return raw;
  const arms = dt.cases
    .map((arm) => {
      const rec = lookupDataType(ctx.ir.types, arm.payload);
      const entries = [
        `${propKey(dt.discriminant)}: ${quoteStr(arm.tag)} as const`,
        ...(rec?.kind === 'record' ? [fields(rec.fields)] : []),
      ];
      return `case ${quoteStr(arm.tag)}: return Object.freeze({ ${entries.join(', ')} });`;
    })
    .join(' ');
  const disc = readEnum(
    own(dt.discriminant),
    dt.cases.map((c) => c.tag),
    qOrigin
  );
  return wrapObj(`{ switch (${disc}) { ${arms} } }`);
}

/**
 * Arms of reading host prop `p`, printed on call so only used `sup` (values) exports are imported:
 * `inner` is the host value's type (presence payload or declared type); `present(val)` is the read
 * `val`, in presentInput for a presence prop; `omitted()` is omittedInput, the declared default or
 * `missing()`, missingInput(orig).
 */
export function propPresence(
  ir: ComponentIR,
  p: InputBinding,
  orig: string,
  sup: (exp: string) => string
) {
  const dt = lookupDataType(ir.types, p.type),
    pres = dt?.kind === 'presence',
    missing = () => `${sup('missingInput')}(${orig})`;
  return {
    pres,
    inner: pres ? dt.value : p.type,
    missing,
    present: (val: string) => (pres ? `${sup('presentInput')}(${val})` : val),
    omitted: () => (pres ? sup('omittedInput') : p.default ? emitLiteral(p.default) : missing()),
  };
}

export const PRES_CAPABILITIES = new Set<CapabilityKind>(
  Object.values(CAPABILITY_REGISTRY)
    .filter((spec) => spec.category === 'presentation')
    .map((spec) => spec.kind)
);

export const capInputFn = (cap: CapabilityUse | undefined, name: string): string | undefined =>
  cap?.inputs.find((i) => i.name === name)?.fn;

export const spanLit = (s: SourceSpan): string =>
  `{ file: ${quoteStr(s.file)}, start: ${s.start}, end: ${s.end} }`;

/** Shared TypeScript support types. A caller renderer has a host-specific signature instead. */
export const TRAIT_PROP_TYPES = {
  instanceAssociations: ['control-label', 'InstanceAssociations'],
  puiTriggerParent: ['traits', 'TriggerRoute'],
  preferenceSource: ['preferences', 'WebPreferenceSource'],
  materialProvider: ['material', 'MaterialHostProvider'],
} as const satisfies Record<Exclude<ReservedHostProp, 'renderItem'>, readonly [string, string]>;
export type TraitProp = keyof typeof TRAIT_PROP_TYPES;

export function collectTraitPropTypes(
  caps: readonly CapabilityUse[],
  target: EsmTarget,
  supImport: (mod: string, exp: string, typeOnly?: boolean) => string
): [TraitProp, string][] {
  return capabilityReservedProps(caps, target)
    .filter((name): name is TraitProp => Object.hasOwn(TRAIT_PROP_TYPES, name))
    .map((name) => {
      const [module, symbol] = TRAIT_PROP_TYPES[name];
      return [name, supImport(module, symbol, true)];
    });
}

/** Bodies that own a trigger: a child of one of them is the composing body's trigger surface. */
export const triggerBodyIds = (bodies: readonly ComponentBody[]): Set<string> =>
  new Set(bodies.filter((b) => b.capabilities.some((c) => c.kind === 'trigger')).map((b) => b.id));

/** What every TS printer first works out about one body, the same way. */
export function bodyFacts(body: ComponentBody, triggerBodies: ReadonlySet<string>) {
  const caps = body.capabilities,
    hasPres = caps.some((c) => PRES_CAPABILITIES.has(c.kind)),
    nativeCap = caps.find(isNativeControl),
    loneBtn = loneButtonPressConn(body, hasPres, Boolean(nativeCap)),
    focusCmd = capabilityOf(caps, 'focus')?.meta?.command,
    resetCmd = capabilityOf(caps, 'file-picker')?.meta?.reset;
  return {
    hasPres,
    nativeCap,
    loneBtn,
    /** Connections still to lower once a lone native button press has become a click. */
    conns: loneBtn ? [] : (body.connections ?? []),
    focusCmd,
    resetCmd,
    hasHandle:
      body.projections.length > 0 || body.actions.length > 0 || Boolean(focusCmd || resetCmd),
    composesTrigger: [...viewNodes(body.view)].some(
      (n) => n.kind === 'child' && triggerBodies.has(n.component)
    ),
  };
}

/** Behaviors behind what the body shows: its view, projections, capability inputs and, with `withProvides`, provided values. */
export function viewReadFns(body: ComponentBody, withProvides: boolean): string[] {
  return [
    ...(withProvides ? body.provides.map((p) => p.fn) : []),
    ...body.projections.map((p) => p.fn),
    ...body.capabilities.flatMap((c) => c.inputs.map((i) => i.fn)),
    ...[...viewNodes(body.view)].flatMap((n) =>
      n.kind === 'element'
        ? [n.style, n.disabled, n.tabIndex]
        : n.kind === 'text'
          ? [n.value]
          : n.kind === 'child'
            ? [n.key, ...n.props.map((p) => p.fn)]
            : n.kind === 'svg'
              ? n.attributes.map((a) => a.fn)
              : n.kind === 'geometry-choice'
                ? [n.selector]
                : []
    ),
  ].filter((id): id is string => Boolean(id));
}

/** Fields that `fns` read: a write to one of them changes what the body shows. */
export function fieldsReadBy(
  body: ComponentBody,
  analysis: BodyAnalysis,
  fns: readonly string[]
): Set<string> {
  const fieldIds = new Set(body.fields.map((f) => f.binding.id));
  return new Set(
    fns
      .flatMap((id) => [...(analysis.behaviors.get(id)?.reads ?? [])])
      .filter((r) => fieldIds.has(r))
  );
}

export function loneButtonPressConn(
  body: ComponentBody,
  hasPres: boolean,
  hasNative: boolean
): EventConnection | undefined {
  const conns = body.connections ?? [];
  const plainRoot =
    !hasPres &&
    !hasNative &&
    !body.unmounted?.length &&
    !body.tasks.some((t) => t.lifetime === 'view') &&
    !body.capabilities.some((c) =>
      ['focus', 'accessible', 'preferences', 'trigger', 'control-label', 'anatomy'].includes(c.kind)
    );
  return plainRoot &&
    body.view.kind === 'element' &&
    body.view.tag === 'button' &&
    conns.length === 1 &&
    conns[0]!.event === 'press.commit' &&
    !conns[0]!.response
    ? conns[0]!
    : undefined;
}

export function collectPresViewVals(
  body: ComponentBody,
  matCap: CapabilityUse | undefined,
  matRules: readonly CapabilityUse<'material-rule'>[],
  styleExpr: () => string | undefined,
  call: (fnId: string) => string,
  prefSource: string,
  matProvider: string
): string[] {
  const g = body.capabilities.find((c) => c.kind === 'geometry');
  const inputs = g
    ? ['revision', 'request'].flatMap((n) => g.inputs.filter((i) => i.name === n))
    : body.capabilities.filter((c) => PRES_CAPABILITIES.has(c.kind)).flatMap((c) => c.inputs);
  const vals = inputs.map((i) => call(i.fn));
  if (!g && matCap) {
    for (const r of matRules) {
      const wh = capInputFn(r, 'when');
      if (wh) vals.push(call(wh));
    }
    const st = body.view.kind === 'element' ? styleExpr() : undefined;
    if (st) vals.push(`${st}.join(" ")`);
    vals.push(prefSource, matProvider);
  }
  return vals;
}

export function mergeStyleRulesExpr(
  mergeImport: () => string,
  base: string | undefined,
  rules: readonly CapabilityUse[],
  call: (fnId: string) => string
): string | undefined {
  if (!rules.length) return base;
  const toks = [
    ...(base ? [`...${base}`] : []),
    ...rules.map(
      (r) => `...(${call(capInputFn(r, 'when')!)} ? ${call(capInputFn(r, 'style')!)} : [])`
    ),
  ];
  return `${mergeImport()}([${toks.join(', ')}]).tokens`;
}

export function overlayKeepsExpr(
  ovCap: CapabilityUse | undefined,
  presCap: CapabilityUse | undefined,
  presRef: string,
  call: (fnId: string) => string,
  fallback = ''
): string {
  const ov = capInputFn(ovCap, 'open'),
    pr = capInputFn(presCap, 'present');
  const oe = ov ? call(ov) : '';
  const pe = pr ? `${presRef}.keepsContent(${call(pr)})` : '';
  return oe && pe ? `(${oe} || ${pe})` : oe || pe || fallback;
}

export function capObjLiteral(
  c: CapabilityUse,
  call: (fnId: string) => string,
  ex: readonly string[] = []
): string {
  return `{ ${[...c.inputs.map((i) => `${propKey(i.name)}: ${call(i.fn)}`), ...Object.entries(c.policies ?? {}).map(([k, v]) => `${propKey(k)}: ${quoteStr(v)}`), ...ex].join(', ')} }`;
}

export interface PresentationAttachOps {
  geo?: string;
  root?: string;
  signal?: string;
  overlayVar?: string;
  overlayOwner: string;
  windowVar?: string;
  presenceVar?: string;
  defaultPresenceMode?: string;
  materialVar?: string;
  refresh?: string;
  prefSource?: string;
  matProvider?: string;
  presKeeps: string;
  families: ReadonlyMap<string, FamilyEmit>;
  familyDomain: (slot: string) => string;
  call: (fnId: string) => string;
  ro: (c: CapabilityUse, ex?: string[]) => string;
  rep: (kind: CapabilityKind) => string;
  supImport: (mod: string, exp: string, typeOnly?: boolean) => string;
  wrapMatCands: (candType: string, candsStmt: string) => string;
  beforeOverlay?: () => void;
}

export function emitPresentationAttachments(
  w: CodeWriter,
  body: ComponentBody,
  matRules: readonly CapabilityUse<'material-rule'>[],
  ops: PresentationAttachOps
): void {
  const geo = ops.geo ?? '$geometry',
    root = ops.root ?? '$root',
    signal = ops.signal ?? '$signal';
  const overlayVar = ops.overlayVar ?? '$overlay',
    windowVar = ops.windowVar ?? '$window';
  const presenceVar = ops.presenceVar ?? '$presence',
    materialVar = ops.materialVar ?? '$material';
  const refresh = ops.refresh ?? '$refresh';
  const cap = <K extends CapabilityKind>(k: K) => capabilityOf(body.capabilities, k);
  for (const c of body.capabilities) {
    if (c.kind === 'overlay') {
      const ex = [
        `shown: ${ops.presKeeps}`,
        ...(
          [
            ['positioning', 'position'],
            ['focusScope', 'scope'],
            ['boundary', 'boundary'],
          ] as const
        ).flatMap(([k, f]) => {
          const found = cap(k);
          return found ? [`${f}: ${capObjLiteral(found, ops.call)}`] : [];
        }),
      ];
      const reg = c.kind === 'overlay' ? c.meta?.regions : undefined;
      const regs =
        reg?.family && ops.families.has(reg.family)
          ? (['trigger', 'anchor'] as const).flatMap((k) =>
              reg[k]
                ? [
                    `${k}: () => ${ops.familyDomain(ops.families.get(reg.family)!.slot)}?.surfacesOf(${quoteStr(reg[k]!)}) ?? []`,
                  ]
                : []
            )
          : [];
      ops.beforeOverlay?.();
      w.line(
        `${overlayVar}.attach(${geo}, ${root}, ${ops.overlayOwner}, ${signal}, ${ops.ro(c, ex)}, { ${regs.join(', ')} }, ${ops.rep('boundary')}, ${ops.rep('positioning')});`
      );
    } else if (c.kind === 'axis') {
      w.line(
        `${ops.supImport('axis-gesture', 'bindAxis')}(${geo}, ${root}, ${signal}, ${quoteStr(c.mode ?? '')}, ${ops.ro(c)}, ${ops.rep('axis')});`
      );
    } else if (c.kind === 'scroll') {
      w.line(
        `${ops.supImport('viewport', 'bindScroll')}(${geo}, ${root}, ${signal}, ${quoteStr(c.mode ?? '')}, ${ops.ro(c)}, ${ops.rep('scroll')}${cap('window') ? ', true' : ''});`
      );
    } else if (c.kind === 'window') {
      const pa = capInputFn(cap('scroll'), 'preserveAnchor');
      w.line(
        `${windowVar}.attach(${geo}, ${root}, ${signal}, ${quoteStr(cap('scroll')?.mode ?? 'vertical')}, ${ops.ro(c, pa ? [`preserveAnchor: ${ops.call(pa)}`] : [])}, ${refresh}, ${ops.rep('window')});`
      );
    } else if (c.kind === 'presence') {
      w.line(
        `${presenceVar}.attach(${geo}, ${signal}, ${quoteStr(c.mode ?? ops.defaultPresenceMode ?? '')}, ${ops.ro(c)}, ${refresh}, ${ops.rep('presence')});`
      );
    } else if (c.kind === 'material') {
      const cT = ops.supImport('material', 'MaterialCandidate', true);
      const ps = matRules
        .map((r) => {
          const wh = capInputFn(r, 'when');
          return `${wh ? `if (${ops.call(wh)}) ` : ''}$c.push(${plainLit(r.meta!.candidate)});`;
        })
        .join(' ');
      w.line(
        `${materialVar}.attach(${geo}, ${root}, ${signal}, ${plainLit(portableMaterialSlot(c.meta?.material))}, ${ops.wrapMatCands(cT, ps)}, ${ops.rep('material')}, ${ops.prefSource ?? '$inputs.preferenceSource'}, ${ops.matProvider ?? '$inputs.materialProvider'});`
      );
    }
  }
}

export interface AnatomyClaimAttachOps {
  root?: string;
  signal?: string;
  slotRef: (slot: string) => string;
  focusTarget?: string;
  trigSurface?: string;
  tsType: (t: ValueType) => string;
  projFn: (name: string) => string;
  stateBody: (fnId: string) => string;
  actionFn: (name: string) => string;
  actionCall: (fnId: string, args: string) => string;
  subHasParam: (fnId: string) => boolean;
  subCall?: (fnId: string, param: string) => string;
}

export function emitAnatomyClaimAttachments(
  w: CodeWriter,
  claims: readonly AnatomyClaimEmit[],
  ops: AnatomyClaimAttachOps
): void {
  const root = ops.root ?? '$root',
    signal = ops.signal ?? '$signal',
    focusTarget = ops.focusTarget ?? '$focusTarget';
  const sub = ops.subCall ?? ops.actionCall;
  for (const c of claims) {
    const mems = [
      ...c.roleSpec.states.map(
        (st) => `${propKey(st.name)}: () => ${ops.stateBody(ops.projFn(st.name))}`
      ),
      ...c.roleSpec.actions.map((a) => {
        const fn = ops.actionFn(a.name);
        return `${propKey(a.name)}: (${a.params.map((t, i) => `a${i}: ${ops.tsType(t)}`).join(', ')}) => ${ops.actionCall(fn, a.params.map((_, i) => `a${i}`).join(', '))}`;
      }),
      ...(c.roleSpec.focusSelf ? [`focusSelf: (o) => ${focusTarget}.focusSelf(o)`] : []),
    ];
    const extra = [
      ...(c.subs.length
        ? [
            `($d) => [${c.subs
              .map((s) => {
                const p = ops.subHasParam(s.fn) ? '$p' : '';
                return `$d.subscribe(${quoteStr(s.role)}, (${p}) => ${sub(s.fn, p)})`;
              })
              .join(', ')}]`,
          ]
        : ops.trigSurface
          ? ['undefined']
          : []),
      ...(ops.trigSurface ? [`() => ${ops.trigSurface}`] : []),
    ];
    w.line(
      `${ops.slotRef(c.family.slot)}.attach(${root}, ${signal}, { ${mems.join(', ')} }${extra.length ? `, ${extra.join(', ')}` : ''});`
    );
  }
}

export interface TraitAttachOps {
  root?: string;
  signal?: string;
  presses: ReadonlyMap<string, readonly string[]>;
  trigCap?: CapabilityUse;
  trigParent: string;
  hasTriggerChild: boolean;
  bindPress: () => string;
  enabledExpr: string;
  trigVar?: string;
  focusCap?: CapabilityUse<'focus'>;
  focusVar?: string;
  focusEnabled?: string;
  prefCap?: CapabilityUse<'preferences'>;
  prefVar?: string;
  prefItems: readonly string[];
  prefSource: string;
  prefArgSuffix?: string;
  labelCap?: CapabilityUse<'control-label'>;
  labelVar?: string;
  nativeCap?: CapabilityUse;
  nativeVar?: string;
  nativeArg?: string;
  nativeSuffix?: string;
  actionCall: (fnId: string, args: string) => string;
}

export function emitTraitAttachments(w: CodeWriter, ops: TraitAttachOps): void {
  const root = ops.root ?? '$root',
    signal = ops.signal ?? '$signal',
    trigVar = ops.trigVar ?? '$triggerRoute',
    focusVar = ops.focusVar ?? '$focusTarget',
    prefVar = ops.prefVar ?? '$preferences',
    labelVar = ops.labelVar ?? '$labelParticipant',
    nativeVar = ops.nativeVar ?? '$nativeControl',
    nArg = ops.nativeArg ?? '$f';
  if (ops.presses.size || ops.trigCap) {
    const cb = `{ ${[...ops.presses].map(([k, v]) => `${k}: [${v.join(', ')}]`).join(', ')} }`;
    w.line(
      ops.trigCap
        ? `${trigVar}.attach(${root}, ${signal}, ${ops.trigParent}, ${!ops.hasTriggerChild}, ${cb}${ops.enabledExpr ? `, ${ops.enabledExpr}` : ''});`
        : `${ops.bindPress()}(${root}, ${signal}, ${cb}${ops.enabledExpr ? `, ${ops.enabledExpr}` : ''});`
    );
  }
  if (ops.focusCap?.meta?.publish) {
    w.line(
      `${focusVar}.attach(${root}, ${signal}, (f, v) => { ${ops.actionCall(ops.focusCap.meta.publish, 'f, v')}; }, ${ops.focusEnabled || 'undefined'}${ops.trigCap ? `, ${trigVar}` : ''});`
    );
  }
  if (ops.prefCap?.meta?.publish) {
    w.line(
      `${prefVar}.attach(${root}, ${signal}, ($v) => { ${ops.actionCall(ops.prefCap.meta.publish, ops.prefItems.map((_, i) => `$v[${i}]${ops.prefArgSuffix ?? ''}`).join(', '))}; }, ${ops.prefSource});`
    );
  }
  if (ops.labelCap) {
    const isLbl = ops.labelCap.meta?.kind === 'label',
      opt = `{ naming: ${Boolean(isLbl && ops.labelCap.meta?.naming)}, activation: ${Boolean(isLbl && ops.labelCap.meta?.activation)} }`;
    if (!isLbl && ops.labelCap.callback) {
      const g = ops.enabledExpr ? `(cur() && (${ops.enabledExpr})())` : 'cur()';
      const st = [
        ...(ops.focusCap
          ? [
              `if (${g}) ${focusVar}.focusSelf({ reason: src === "pointer" ? "pointer" : "programmatic" });`,
            ]
          : []),
        `if (${g}) ${ops.actionCall(ops.labelCap.callback, '')};`,
      ];
      w.line(
        `${labelVar}.attach(${root}, ${signal}, ${opt}, (${ops.focusCap ? 'cur, src' : 'cur'}) => { ${st.join(' ')} }${ops.trigCap ? `, ${trigVar}` : ''});`
      );
    } else w.line(`${labelVar}.attach(${root}, ${signal}, ${opt});`);
  }
  if (ops.nativeCap) {
    w.line(
      `${nativeVar}.attach(${root}, ${signal}${ops.nativeCap.callback ? `, (${nArg}) => { ${ops.actionCall(ops.nativeCap.callback, nArg)}; }` : ''});${ops.nativeSuffix ?? ''}`
    );
  }
}

export function rootA11yEntries(
  acc: CapabilityUse<'accessible'> | undefined,
  call: (fnId: string) => string
): { name: string; value: string; dynamic: boolean }[] {
  if (!acc) return [];
  const out: { name: string; value: string; dynamic: boolean }[] = [];
  if (acc.meta?.role !== undefined)
    out.push({ name: 'role', value: quoteStr(acc.meta.role), dynamic: false });
  const nameFn = capInputFn(acc, 'name');
  if (nameFn) out.push({ name: 'aria-label', value: call(nameFn), dynamic: true });
  for (const st of ['pressed', 'disabled'] as const) {
    const fn = capInputFn(acc, st);
    if (fn)
      out.push({ name: `aria-${st}`, value: `${call(fn)} ? "true" : "false"`, dynamic: true });
  }
  if (acc.callback)
    out.push({ name: 'data-pui-a11y-actions', value: '"activate"', dynamic: false });
  return out;
}

export function collectWindowRenderers(bodies: readonly ComponentBody[]): Set<string> {
  const out = new Set(
    bodies.filter((b) => b.capabilities.some((c) => c.kind === 'window')).map((b) => b.id)
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of bodies) {
      if (
        !out.has(b.id) &&
        [...viewNodes(b.view)].some((n) => n.kind === 'child' && out.has(n.component))
      ) {
        out.add(b.id);
        changed = true;
      }
    }
  }
  return out;
}

/**
 * Binds input connection `c`: a handler running `pre`, the key/pointer facts read for a payload,
 * `preventDefault` when the response predicate `pred` holds and `call` of the action, passed the
 * facts when `act` takes any; it takes the sample unless only `call` runs. `press.*` handlers
 * queue on `presses`; others listen on the root.
 * Locals take prefix `v`: React and Vue `$` with an `any` sample, Web Components none with a cast.
 */
export function emitDomEventConnection(
  w: CodeWriter,
  imports: ImportBag,
  c: EventConnection,
  pre: readonly string[],
  pred: string | undefined,
  act: Behavior | undefined,
  call: (args: string) => string,
  presses: Map<string, string[]>,
  v = '$'
): void {
  const { event, scope } = c,
    s = `${v}sample`,
    signal = `${v}signal`,
    stop = ` if (${signal}.aborted) return;`,
    ls = [...pre];
  if (c.payload)
    ls.push(
      `const ${v}facts = ${imports.add('@proto.ui/compiler/support/elements', event.startsWith('key.') ? 'keyFacts' : 'pointerFacts')}(${v ? s : `${s} as any`});${stop}`
    );
  if (pred) ls.push(`if (${pred} && ${s}.cancelable) ${s}.preventDefault();${stop}`);
  ls.push(`${call(act?.params.length ? `${v}facts` : '')};`);
  const handler = `(${c.payload || pred || pre.length ? (v ? `${s}: any` : s) : ''}) => { ${ls.join(' ')} }`;
  if (event.startsWith('press.')) {
    const phase = event.slice(6);
    (presses.get(phase) ?? presses.set(phase, []).get(phase)!).push(handler);
    return;
  }
  const gl = scope === 'global';
  const capture = gl && (event === 'pointer.enter' || event === 'pointer.leave');
  w.line(
    `${v}root${gl ? '.ownerDocument.defaultView?.' : '.'}addEventListener(${quoteStr(event.replace('.', ''))}, ${handler}, ${capture ? `{ signal: ${signal}, capture: true }` : `{ signal: ${signal} }`});`
  );
}

export function inlinePredicateExpr(
  ctx: TsEmitContext,
  pred: Behavior,
  snSc: NameAllocator,
  factsVar: string,
  propRec: string,
  readInputStmt: string | undefined,
  readState: (id: string) => string,
  readCtx: (id: string) => string,
  defaultExpr: string
): { snaps: string[]; expr: string } {
  const pInfo = ctx.analysis.behaviors.get(pred.binding.id);
  const snapVars = new Map<string, string>();
  const snaps: string[] = [];
  if (pInfo?.readsInputs && readInputStmt) snaps.push(readInputStmt);
  for (const dep of pInfo?.reads ?? []) {
    const v = snSc.take('snap');
    snapVars.set(dep, v);
    if (ctx.propsById.has(dep))
      snaps.push(`const ${v} = ${memberAccessExpr(propRec, ctx.propsById.get(dep)!.name)};`);
    else if (ctx.fieldsById.has(dep)) snaps.push(`const ${v} = ${readState(dep)};`);
    else if (ctx.contextsById.has(dep)) snaps.push(`const ${v} = ${readCtx(dep)};`);
  }
  if (!snapVars.size && !(pInfo?.readsInputs && readInputStmt)) {
    return { snaps, expr: defaultExpr };
  }
  const pCtx: TsEmitContext = {
    ...ctx,
    localNames: new Map(),
    hooks: {
      ...ctx.hooks,
      readProp: (p) => snapVars.get(p.id) ?? memberAccessExpr(propRec, p.name),
      readState: (f) => snapVars.get(f.binding.id)!,
      readCapture: (f) => snapVars.get(f.binding.id)!,
      readContext: (c) => snapVars.get(c.binding.id)!,
    },
  };
  pred.params.forEach((p) => pCtx.localNames.set(p.id, factsVar));
  if (pred.body.length === 1 && pred.body[0]!.kind === 'return' && pred.body[0]!.value) {
    return { snaps, expr: `(${emitExpr(pCtx, pred.body[0]!.value)})` };
  }
  const pw = new CodeWriter();
  emitStmts(pCtx, pred.body, pw, snSc);
  return { snaps, expr: `(() => { ${pw.toString().trim().replace(/\n\s*/g, ' ')} })()` };
}

export function checkChildParentTopology(
  ir: ComponentIR,
  message: (component: string) => string
): void {
  for (const body of componentBodies(ir)) {
    const seen = new Map<string, readonly [parent: number, key: string]>();
    let nextParent = 0;
    const visit = (node: ViewNode): void => {
      if (node.kind !== 'element') return;
      const parent = nextParent++;
      for (const ch of node.children) {
        if (ch.kind === 'element') visit(ch);
        else if (ch.kind === 'child') {
          const prev = seen.get(ch.component);
          if (prev && prev[0] !== parent) {
            reject('child-parent-topology', ch.source, message(ch.component), [
              body.id,
              ch.component,
              prev[1],
              ch.key,
            ]);
          }
          seen.set(ch.component, [parent, ch.key]);
        }
      }
    };
    visit(body.view);
  }
}

export interface BranchHooks {
  evalExpr?: (e: Expr) => string;
  bindLocal?: (b: Binding, varName: string) => void;
}

export function emitBranch(
  ctx: TsEmitContext | undefined,
  st: Extract<Stmt, { kind: 'if' | 'match' }>,
  w: CodeWriter,
  sc: NameAllocator,
  onBody: (stmts: readonly Stmt[], scope: NameAllocator) => void,
  forceElse = false,
  addBreak = true,
  hooks?: BranchHooks
): void {
  const expr = hooks?.evalExpr ?? ((e: Expr) => emitExpr(ctx!, e));
  const bindLocal =
    hooks?.bindLocal ?? ((b: Binding, varName: string) => ctx!.localNames.set(b.id, varName));
  if (st.kind === 'if') {
    const hasElse = st.else.length > 0 || forceElse;
    w.block(
      `if (${expr(st.test)}) {`,
      () => onBody(st.then, sc.scope()),
      hasElse ? '} else {' : '}'
    );
    if (hasElse) {
      w.indent(() => onBody(st.else, sc.scope()));
      w.line('}');
    }
    return;
  }
  const subj = st.value.kind === 'ref' ? expr(st.value) : sc.take('matched');
  if (st.value.kind !== 'ref') w.line(`const ${subj} = ${expr(st.value)};`);
  if (st.mode === 'presence') {
    const present = st.cases.find((c) => c.tag === 'present'),
      omitted = st.cases.find((c) => c.tag === 'omitted');
    const hasElse = Boolean(omitted?.body.length) || forceElse;
    w.block(
      `if (${subj}.kind === "present") {`,
      () => {
        const armScope = sc.scope();
        if (present?.binding) {
          const bind = armScope.take(present.binding.name);
          bindLocal(present.binding, bind);
          w.line(`const ${bind} = ${subj}.value;`);
        }
        onBody(present?.body ?? [], armScope);
      },
      hasElse ? '} else {' : '}'
    );
    if (hasElse) {
      w.indent(() => onBody(omitted?.body ?? [], sc.scope()));
      w.line('}');
    }
  } else {
    w.block(`switch (${memberAccessExpr(subj, st.discriminant ?? 'kind')}) {`, () => {
      for (const arm of st.cases) {
        w.block(`case ${quoteStr(arm.tag)}: {`, () => {
          const armScope = sc.scope();
          if (arm.binding) {
            const bind = armScope.take(arm.binding.name);
            bindLocal(arm.binding, bind);
            w.line(`const ${bind} = ${subj};`);
          }
          onBody(arm.body, armScope);
          if (addBreak) w.line('break;');
        });
      }
    });
  }
}

type AwaitStmt = Extract<Stmt, { kind: 'await' }>;
/** Statements a printer prints itself in {@link emitStmtList}; `await` only outside a task. */
export type LeafStmt = Extract<Stmt, { kind: 'set' | 'emit' | 'call' | 'await' }>;

/** One printer's spelling of an owned task's continuations in {@link emitStmtList}. */
export interface TaskCps {
  /** The middle end's plan of the body: the branches that split at an await. */
  readonly plan: TaskPlan;
  /** The view a continuation receives with `$task`: `$view`, `$tv` or `$inputs`. */
  readonly view: string;
  /** Continuations take `($nv, $nt)` and open with `<view> = $nv; $task = $nt;`. */
  readonly rebind?: boolean;
  /** The await callback parameter for an unbound result. */
  readonly discard: string;
  /** The value a tail list completes with when it falls off its end, `undefined` by default. */
  readonly done?: string;
  /** `(<params>)[: <exit>]` of a join, called only when one is printed. */
  readonly joinSig: () => string;
  /** `(<signal>) => <operation>` for `$task.await`; it may print hoisted operands first. */
  readonly command: (st: AwaitStmt, sc: NameAllocator) => string;
}

/** What a printer prints itself in {@link emitStmtList}. */
export interface StmtOps extends BranchHooks {
  /** The middle end's explicit publication and ordered-effect boundary. */
  readonly commit?: (st: Extract<Stmt, { kind: 'commit' }>, sc: NameAllocator) => void;
  /** A set, emit or call, or an await outside a task; {@link emitStmt} by default. */
  readonly leaf?: (st: LeafStmt, sc: NameAllocator) => void;
  /** A return outside a task; inside one the walker completes the task. */
  readonly ret?: (value: Expr | undefined) => void;
  /** A fail; nothing is printed without it. */
  readonly fail?: (st: Extract<Stmt, { kind: 'fail' }>) => void;
  /** Present for an owned task body, which suspends at each await. */
  readonly task?: TaskCps;
}

/** Consume one statically prepared effect site before invoking its existing host delivery. */
function emitEffectCallback(
  ctx: TsEmitContext,
  effect: CommitEffect,
  scope: NameAllocator,
  code: () => string,
  params = ''
): string {
  if (!effect.guard) return `(${params}) => { ${code()}; }`;
  const slot = ctx.localNames.get(effect.guard);
  if (!slot) reject('ir-shape', effect.source, 'Committed effect has no local slot.');
  const hasOperands =
    effect.kind === 'emit'
      ? effect.value.kind === 'prepared'
      : effect.args.some((arg) => arg.kind === 'prepared');
  const prepared = hasOperands ? scope.take('prepared') : undefined;
  if (prepared) ctx.localNames.set(effect.guard, prepared);
  try {
    // Decide membership before delivery. An absent branch needs neither a live owner nor inputs.
    const capture = prepared ? `const ${prepared} = ${slot}!; ` : '';
    return `${slot} === undefined ? undefined : (${params}) => { ${capture}${slot} = undefined; ${code()}; }`;
  } finally {
    ctx.localNames.set(effect.guard, slot);
  }
}

/** Host calls for the already resolved, ordered commit effects. The expression
 * is rendered lazily for hosts whose unit signals carry no native payload. */
interface CommitBindings {
  readonly expression: (value: Expr) => string;
  readonly signal: (binding: Binding, value: () => string) => string;
  readonly start: HostHooks['startTask'];
  readonly cancel: HostHooks['cancelTask'];
  readonly anatomy: (op: string, args: readonly string[]) => string;
  readonly host: string;
}

export function emitCommitEffects(
  ctx: TsEmitContext,
  effects: readonly CommitEffect[],
  scope: NameAllocator,
  binding: CommitBindings,
  task = false,
  params = ''
): string[] {
  return effects.map((effect) =>
    emitEffectCallback(
      ctx,
      effect,
      scope,
      () => {
        if (effect.kind === 'emit')
          return binding.signal(ctx.signalsById.get(effect.target)!, () =>
            binding.expression(effect.value)
          );
        const args = effect.args.map(binding.expression);
        if (effect.effect === 'start') return binding.start(effect.fn, args);
        if (effect.effect === 'cancel') return binding.cancel(effect.fn);
        if (effect.cap === 'anatomy') return binding.anatomy(effect.op ?? effect.fn, args);
        reject(
          'host-lowering',
          effect.source,
          `${binding.host} cannot deliver ${effect.cap}.${effect.op}${task ? ' from a task' : ''}.`
        );
      },
      params
    )
  );
}

/**
 * Print a statement list: `let`, `return`, `fail` and branches here, the rest through `ops.leaf`.
 * With `ops.task` each await and split branch consumes the continuation planned by the middle end.
 * A branch with no local join forwards its enclosing tail. A tail list that falls off its end
 * resumes the enclosing join or completes the task. True when the list ends in a return, fail,
 * await or split branch, and always with a task.
 */
export function emitStmtList(
  ctx: TsEmitContext | undefined,
  w: CodeWriter,
  stmts: readonly Stmt[],
  scope: NameAllocator,
  ops: StmtOps
): boolean {
  const ex = ops.evalExpr ?? ((e: Expr) => emitExpr(ctx!, e));
  const bind = ops.bindLocal ?? ((b: Binding, v: string) => ctx!.localNames.set(b.id, v));
  const leaf = ops.leaf ?? ((st: LeafStmt, sc: NameAllocator) => emitStmt(ctx!, st, w, sc));
  const t = ops.task;
  const labels = new Map<string, string>();
  const finish = (join?: string) =>
    w.line(
      join
        ? `return ${join}(${t!.view}, $task);`
        : `return $task.complete(${t!.done ?? 'undefined'});`
    );
  const enter = (head: string, body: () => void, foot: string) =>
    w.block(
      head,
      () => {
        if (t!.rebind) w.line(`${t!.view} = $nv; $task = $nt;`);
        body();
      },
      foot
    );
  return emitFlow<NameAllocator, string>(stmts, scope, {
    leaf: (s, sc) => {
      if (s.kind === 'let') {
        const value = ex(s.value),
          v = sc.take(s.binding.name);
        bind(s.binding, v);
        w.line(`const ${v} = ${value};`);
      } else if (s.kind === 'effect-slot') {
        const name = sc.take(s.name);
        ctx!.localNames.set(s.id, name);
        w.line(
          `let ${name}: [${s.operands.map((type) => emitTsType(ctx!, type)).join(', ')}] | undefined;`
        );
      } else if (s.kind === 'prepare') {
        w.line(`${ctx!.localNames.get(s.slot)!} = [${s.values.map(ex).join(', ')}];`);
      } else if (s.kind === 'exit') {
        const label = labels.get(s.label);
        if (!label) reject('ir-shape', s.source, 'Helper exit has no local label.');
        w.line(`break ${label};`);
      } else if (s.kind === 'commit') {
        if (!ops.commit)
          reject('host-lowering', s.source, 'This printer does not implement resolved commits.');
        ops.commit(s, sc);
      } else if (s.kind === 'return') {
        if (t) w.line(`return $task.complete(${s.value ? ex(s.value) : 'undefined'});`);
        else if (ops.ret) ops.ret(s.value);
        else w.line(s.value ? `return ${ex(s.value)};` : 'return;');
      } else if (s.kind === 'fail') {
        if (ops.fail) ops.fail(s);
        else w.line(`throw new Error(${quoteStr(s.reason)});`);
      } else leaf(s, sc);
    },
    scope: (s, sc, body) => {
      const label = sc.take('helper');
      labels.set(s.label, label);
      w.block(`${label}: {`, () => {
        body(s.body, sc.scope());
      });
      labels.delete(s.label);
      return false;
    },
    branch: (s, sc, split, join, arm) => {
      emitBranch(ctx, s, w, sc, (b, as) => void arm(b, as), split, !split, ops);
      // A partial tagged switch has an implicit fall-through arm.
      if (split && s.kind === 'match' && s.mode !== 'presence') finish(join);
      return false;
    },
    ...(t
      ? {
          task: {
            plan: t.plan,
            join: (_continuation, sc, _outer, body) => {
              const name = sc.take('cont');
              enter(`const ${name} = ${t.joinSig()} => {`, () => body(sc.scope()), '};');
              return name;
            },
            suspend: (s, _continuation, sc, _join, body) => {
              const cmd = t.command(s, sc),
                bn = s.binding ? sc.take(s.binding.name) : t.discard;
              if (s.binding) bind(s.binding, bn);
              const ps = t.rebind ? '$nv, $nt' : `${t.view}, $task`;
              enter(`return $task.await(${cmd}, (${ps}, ${bn}) => {`, () => body(sc), '});');
            },
            finish: (_sc, join) => finish(join),
          },
        }
      : {}),
  });
}
