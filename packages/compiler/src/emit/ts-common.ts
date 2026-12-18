/** Shared TS expression nodes and host statement/view realization. */
import ts from 'typescript';
import {
  CAPABILITY_REGISTRY,
  capabilityTag,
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
  type ContextRead,
  type DataRef,
  type EventConnection,
  type Expr,
  type HtmlView,
  type InitialField,
  type InputBinding,
  type LiteralValue,
  type SlotView,
  type SourceSpan,
  type Stmt,
  type SvgView,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import { buttonCommit, type BodyAnalysis, type LoweredUnit, type TaskPlan } from '../middle.ts';
import { DOM_CONTROLS, type ReservedHostProp } from '../target-description.ts';
import {
  lowerObserverDiff,
  lowerTsStatements,
  tsParam,
  tsVariable,
  tsBlock,
  type TsTaskNodes,
  type TsDelivery,
} from './typescript-flow.ts';
import {
  allocDataUsage,
  emitTsType,
  tsTypeNode,
  lowerEquality,
  lowerCheckedEquality,
  lowerDataDeclarations,
  type DataUsage,
} from './typescript-data.ts';
import {
  lowerReadValue,
  inputShape,
  domInputGroups,
  lowerDomConnection,
  responseSnapshot,
} from './typescript-input.ts';
export { allocDataUsage, emitTsType, lowerEquality } from './typescript-data.ts';
import type { EsmExternBindings } from '../targets/extern-bindings.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import {
  call,
  factory as tsFactory,
  hostExpression,
  hostStatements,
  hostType,
  identifier,
  literalNode,
  lowerExpression,
  plainNode,
  printExpression,
  printNode,
  readonlyArray,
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
  readProp: (prop: InputBinding) => string;
  readState: (field: InitialField) => string;
  readCapture: (field: InitialField) => string;
  readContext: (ctx: ContextRead) => string;
  writePlace: (id: string) => ts.Expression;
  anatomyPart?: (familyId: string) => string;
}

export interface TsEmitOptions {
  bindings?: EsmExternBindings;
  trustedHostTypes?: boolean;
  componentName?: string;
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
  propsById: ReadonlyMap<string, InputBinding>;
  fieldsById: ReadonlyMap<string, InitialField>;
  signalsById: ReadonlyMap<string, Binding>;
  contextsById: ReadonlyMap<string, ContextRead>;
  fnNames: Map<string, string>;
  localNames: Map<string, string>;
  dataUsage: Map<DataRef, DataUsage>;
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

function unboundHostHooks(source: SourceSpan): HostHooks {
  const missing = (hook: string): never =>
    reject('host-lowering', source, `Host hook ${hook} is not bound in this TypeScript context.`);
  return {
    readProp: () => missing('readProp'),
    readState: () => missing('readState'),
    readCapture: () => missing('readCapture'),
    readContext: () => missing('readContext'),
    writePlace: () => missing('writePlace'),
  };
}

/** A module's context before any body: shared names, imports and data, and empty per-body tables. */
export function moduleTsContext(
  unit: LoweredUnit,
  names: NameAllocator,
  imports: ImportBag,
  dataUsage: Map<DataRef, DataUsage>,
  options: TsEmitOptions = {}
): TsEmitContext {
  // Legacy rebind callbacks receive the new view and control under fixed parameter names.
  for (const name of ['globalThis', '$view', '$task', '$tv', '$nv', '$nt'])
    if (!names.has(name)) names.take(name);
  return {
    unit,
    ir: unit.ir,
    body: unit.ir,
    analysis: unit.bodies.get(unit.ir.id)!,
    hooks: unboundHostHooks(unit.ir.source),
    names,
    imports,
    trustedHostTypes: options.trustedHostTypes ?? false,
    propsById: new Map(),
    fieldsById: new Map(),
    signalsById: new Map(),
    contextsById: new Map(),
    fnNames: new Map(),
    localNames: new Map(),
    dataUsage,
    needSameTokens: false,
  };
}

/** `base` narrowed to one body, with that body's tables and fresh local names. */
export const bodyTsContext = (
  base: TsEmitContext,
  body: ComponentBody,
  hooks: HostHooks = base.hooks
): TsEmitContext => ({
  ...base,
  body,
  analysis: base.unit.bodies.get(body.id)!,
  hooks,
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
  hooks?: HostHooks,
  options: TsEmitOptions = {}
): TsEmitContext {
  const names = new NameAllocator();
  names.take(options.componentName ?? body.name);
  const imports = new ImportBag(names);
  const ctx = bodyTsContext(
    moduleTsContext(unit, names, imports, allocDataUsage(unit.ir, names), options),
    body,
    hooks
  );
  for (const fn of body.behaviors) ctx.fnNames.set(fn.binding.id, names.take(fn.binding.name));
  return ctx;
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
  const compare = lowerObserverDiff(obs, (id, i) => {
    const fn = fns.get(id)!,
      old = h.name(false, fn, i);
    if (!h.held) w.line(`const ${old} = ${h.read(id, false, i)};`);
    return () => {
      const changed = h.name(true, fn, i),
        next = h.next?.(i),
        value = h.read(id, true, i);
      const same = emitEquality(ctx, fn.binding.type, old, next ?? value, true);
      w.line(`const ${next ? `${next} = ${value}, ` : ''}${changed} = !${same};`);
      return identifier(changed);
    };
  });
  return () => compare((fn, changed) => w.line(`if (${printNode(changed)}) ${h.fire(fn)};`));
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

export function emitExprNode(ctx: TsEmitContext, expr: Expr): ts.Expression {
  return lowerExpression(expr, {
    prepared(value) {
      const slot = ctx.localNames.get(value.slot);
      if (!slot) reject('ir-shape', ctx.body.source, 'Prepared operand has no local slot.');
      return tsFactory.createElementAccessExpression(
        tsFactory.createNonNullExpression(identifier(slot)),
        value.index
      );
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
          return call(hostExpression(ctx.fnNames.get(value.id) ?? value.id));
      }
    },
    invoke(fn, args) {
      return call(hostExpression(ctx.fnNames.get(fn) ?? fn), args);
    },
    equal(value, left, right) {
      return lowerCheckedEquality(ctx, ctx.unit, value, left, right);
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
        if (expr.cap === 'anatomy' && ctx.hooks.anatomyPart) {
          const args = nodes.map(printExpression);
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
        reject(
          'host-lowering',
          expr.source ?? ctx.body.source,
          `No TypeScript realization for ${expr.cap}.${expr.op}.`
        );
      };
      return hostExpression(spelling());
    },
  });
}

export const emitExpr = (ctx: TsEmitContext, expr: Expr): string =>
  printExpression(emitExprNode(ctx, expr));

/** Effectful operations have already been moved into checked commits. */
export function lowerTsLeaf(ctx: TsEmitContext, stmt: LeafStmt): readonly ts.Statement[] {
  if (stmt.kind === 'set')
    return [
      tsFactory.createExpressionStatement(
        tsFactory.createAssignment(ctx.hooks.writePlace(stmt.target), emitExprNode(ctx, stmt.value))
      ),
    ];
  if (stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke'))
    return [
      tsFactory.createExpressionStatement(
        call(
          hostExpression(ctx.fnNames.get(stmt.fn) ?? stmt.fn),
          stmt.args.map((value) => emitExprNode(ctx, value))
        )
      ),
    ];
  reject('ir-shape', stmt.source, 'Realized effects must occur inside a commit.');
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

export function emitDataDecls(ctx: TsEmitContext, writer: CodeWriter): void {
  for (const node of lowerDataDeclarations(ctx))
    for (const line of printNode(node).split('\n')) writer.line(line);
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
  const support = (name: string) =>
    identifier(ctx.imports.add('@proto.ui/compiler/support/values', name));
  return printExpression(
    lowerReadValue(
      ctx.ir,
      support,
      type,
      hostExpression(raw),
      hostExpression(qOrigin),
      opts,
      trusted,
      readNested
        ? (t, value, origin) =>
            hostExpression(readNested(t, printExpression(value), printExpression(origin)))
        : undefined
    )
  );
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
  const { presence: pres, inner } = inputShape(ir, p);
  const missing = () => `${sup('missingInput')}(${orig})`;
  return {
    pres,
    inner,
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
  props: readonly ReservedHostProp[],
  supImport: (mod: string, exp: string, typeOnly?: boolean) => string
): [TraitProp, string][] {
  return props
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
    loneBtn =
      !hasPres &&
      !nativeCap &&
      !caps.some((c) =>
        ['focus', 'accessible', 'preferences', 'trigger', 'control-label', 'anatomy'].includes(
          c.kind
        )
      )
        ? buttonCommit(body)
        : undefined,
    focusCmd = capabilityOf(caps, 'focus')?.meta?.command,
    resetCmd = capabilityOf(caps, 'file-picker')?.meta?.reset;
  return {
    hasPres,
    nativeCap,
    nativeControl: nativeCap && DOM_CONTROLS[nativeCap.kind],
    nativeTag: nativeCap && capabilityTag(nativeCap),
    styleRules: caps.filter((c) => c.kind === 'style-rule'),
    matRules: caps.filter((c) => c.kind === 'material-rule'),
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

/** Root accessibility attributes: fixed text, a text input, or a boolean input shown as "true"/"false". */
export function rootA11yFacts(
  acc: CapabilityUse<'accessible'> | undefined
): { name: string; text?: string; fn?: string; flag?: true }[] {
  if (!acc) return [];
  const out: ReturnType<typeof rootA11yFacts> = [];
  if (acc.meta?.role !== undefined) out.push({ name: 'role', text: acc.meta.role });
  const nameFn = capInputFn(acc, 'name');
  if (nameFn) out.push({ name: 'aria-label', fn: nameFn });
  for (const st of ['pressed', 'disabled'] as const) {
    const fn = capInputFn(acc, st);
    if (fn) out.push({ name: `aria-${st}`, fn, flag: true });
  }
  if (acc.callback) out.push({ name: 'data-pui-a11y-actions', text: 'activate' });
  return out;
}

export const rootA11yEntries = (
  acc: CapabilityUse<'accessible'> | undefined,
  call: (fnId: string) => string
): { name: string; value: string; dynamic: boolean }[] =>
  rootA11yFacts(acc).map(({ name, text, fn, flag }) => ({
    name,
    value: fn ? (flag ? `${call(fn)} ? "true" : "false"` : call(fn)) : quoteStr(text!),
    dynamic: Boolean(fn),
  }));

/** Select only helpers that can read a rebound value. Name all selected helpers
 * before printing any body so a recursive edge cannot fall back to live storage. */
export function scopedPureNames(
  ctx: TsEmitContext,
  functions: ReadonlyMap<string, Behavior>,
  roots: readonly string[],
  scope: NameAllocator,
  emit: (fn: Behavior, name: string, names: Map<string, string>) => void,
  staged?: ReadonlySet<string>,
  includeRoots = false
): Map<string, string> {
  const names = new Map(ctx.fnNames);
  if (staged && !staged.size) return names;
  const seen = new Set<string>(),
    selected: Behavior[] = [];
  const visit = (id: string, root: boolean) => {
    if (seen.has(id)) return;
    seen.add(id);
    const facts = ctx.analysis.behaviors.get(id)!;
    for (const dep of facts.calls) {
      const fn = functions.get(dep);
      if (fn && (fn.phase === 'pure' || fn.phase === 'init')) visit(dep, false);
    }
    const fn = functions.get(id)!;
    if (
      (!root || includeRoots) &&
      (fn.phase === 'pure' || fn.phase === 'init') &&
      (!staged || [...facts.reads].some((dep) => staged.has(dep)))
    )
      selected.push(fn);
  };
  for (const id of roots) visit(id, true);
  for (const { binding } of selected)
    names.set(binding.id, scope.take(staged ? binding.name : `i_${binding.name}`));
  for (const fn of selected) emit(fn, names.get(fn.binding.id)!, names);
  return names;
}

/** The shells supply storage and action bindings. Native sampling, cancellation and
 * dispatch order are shared with complete TypeScript modules. */
export function emitDomEventConnections(
  out: CodeWriter,
  ctx: TsEmitContext,
  connections: readonly EventConnection[],
  functions: ReadonlyMap<string, Behavior>,
  presses: Map<string, string[]>,
  host: {
    action(id: string): string;
    observe: string;
    inputs?: string | undefined;
    owns?(connection: EventConnection): string | undefined;
    prefix?: string;
    explicit?: {
      scope: NameAllocator;
      captures: ReadonlyMap<string, readonly string[]>;
      read(id: string): string;
      invoke(
        fn: Behavior,
        facts: readonly ts.Identifier[],
        at: (id: string) => string
      ): ts.Expression;
    };
  }
): void {
  for (const group of domInputGroups(connections).values()) {
    const owns = host.owns?.(group[0]!);
    const scope = (host.explicit?.scope ?? ctx.names).scope();
    const prefix = host.prefix ?? '$';
    scope.take(`${prefix}signal`);
    const binding = lowerDomConnection(
      group,
      scope,
      identifier(`${prefix}root`),
      identifier(`${prefix}signal`),
      (name) => identifier(ctx.imports.add('@proto.ui/compiler/support/elements', name)),
      functions,
      (key, args) => call(identifier(host.observe), [call(hostExpression(host.action(key)), args)]),
      (predicates, args, before) => {
        const inputs = host.explicit ? '$inputs' : scope.take('inputs');
        const inputRead = host.inputs;
        const captured = responseSnapshot(
          scope,
          before,
          predicates,
          ctx.analysis,
          (dep) => {
            if (host.explicit) return hostExpression(host.explicit.read(dep));
            const prop = ctx.propsById.get(dep),
              field = ctx.fieldsById.get(dep);
            return hostExpression(
              prop
                ? memberAccessExpr(inputs, prop.name)
                : field
                  ? ctx.hooks.readState(field)
                  : ctx.hooks.readContext(ctx.contextsById.get(dep)!)
            );
          },
          inputRead ? () => tsVariable(inputs, hostExpression(inputRead)) : undefined,
          host.explicit?.captures
        );
        const at = (key: string) => captured.get(key)!.text;
        const explicit = host.explicit;
        if (explicit) return predicates.map((pred) => explicit.invoke(pred, args(pred), at));
        const hooks = {
          ...ctx.hooks,
          readProp: (p: InputBinding) => at(p.id),
          readState: (f: InitialField) => at(f.binding.id),
          readCapture: (f: InitialField) => at(f.binding.id),
          readContext: (c: ContextRead) => at(c.binding.id),
        };
        const names = scopedPureNames(
          ctx,
          functions,
          predicates.map((pred) => pred.binding.id),
          scope,
          (fn, name, fnNames) => {
            const local = { ...ctx, hooks, fnNames, localNames: new Map<string, string>() };
            const inner = scope.scope();
            const parameters = fn.params.map((p) => {
              const label = inner.take(p.name);
              local.localNames.set(p.id, label);
              return tsParam(label, tsTypeNode(ctx, p.type));
            });
            const body = lowerStmtList(local, out, fn.body, inner, {}).nodes;
            ctx.needSameTokens ||= local.needSameTokens;
            before.push(
              tsVariable(
                name,
                tsFactory.createArrowFunction(
                  undefined,
                  undefined,
                  parameters,
                  tsTypeNode(ctx, fn.binding.type),
                  undefined,
                  tsBlock(body)
                )
              )
            );
          },
          new Set(captured.keys()),
          true
        );
        return predicates.map((pred) =>
          call(hostExpression(names.get(pred.binding.id)!), args(pred))
        );
      },
      owns ? (event) => call(identifier(owns), [tsFactory.createThis(), event]) : undefined
    );
    if (binding.listen) out.line(printNode(binding.listen));
    else {
      const { phase, handler } = binding;
      presses.set(phase, [printNode(handler)]);
    }
  }
}

export function checkViewChildParents(
  view: ViewNode,
  rejectConflict: (first: ChildView, second: ChildView) => never,
  webComponents = false
): void {
  const seen = new Map<string, readonly [ViewNode | number, ChildView]>();
  let nextParent = 0;
  const visit = (node: ViewNode): void => {
    if (node.kind !== 'element' && !(webComponents && node.kind === 'svg')) return;
    // WC uses node identity; React treats each visit as a separate host.
    const parent = webComponents ? node : nextParent++;
    for (const child of node.children) {
      if (child.kind === 'child') {
        const prev = seen.get(child.component);
        if (prev && prev[0] !== parent) rejectConflict(prev[1], child);
        seen.set(child.component, [parent, child]);
      } else if (child.kind === 'element' || (webComponents && child.kind === 'svg')) visit(child);
    }
  };
  visit(view);
}

export function checkChildParentTopology(
  ir: ComponentIR,
  message: (component: string) => string
): void {
  for (const body of componentBodies(ir)) {
    checkViewChildParents(body.view, (first, second) =>
      reject('child-parent-topology', second.source, message(second.component), [
        body.id,
        second.component,
        first.key,
        second.key,
      ])
    );
  }
}

/** Host operations at an ordinary statement boundary. */
export type LeafStmt = Extract<Stmt, { kind: 'set' | 'emit' | 'call' }>;

/** One printer's spelling of an owned task's continuations in {@link emitStmtList}. */
export interface TaskCps {
  /** The middle end's plan of the body: the branches that split at an await. */
  readonly plan: TaskPlan;
  /** The view a continuation receives with `$task`: `$view`, `$tv` or `$inputs`. */
  readonly view: string;
  /** Continuations take `($nv, $nt)` and open with `<view> = $nv; $task = $nt;`. */
  readonly rebind?: boolean;
  /** The value a tail list completes with when it falls off its end, `undefined` by default. */
  readonly done?: string;
  /** SDK type spellings for a join, requested only when one is emitted. */
  readonly joinTypes: () => readonly [view: string, control: string, result?: string];
  readonly command: TsTaskNodes['command'];
}

/** What a printer prints itself in {@link emitStmtList}. */
export interface StmtOps {
  evalNode?: (value: Expr) => ts.Expression;
  bindLocal?: (binding: Binding, name: string) => void;
  readonly delivery?: TsDelivery;
  readonly publish?: (fields: readonly string[], scope: NameAllocator) => void;
  readonly result?: 'unit' | 'value' | 'void';
  /** A field write or ordinary invocation. */
  readonly leaf?: (st: LeafStmt, sc: NameAllocator) => readonly ts.Statement[] | void;
  /** A fail; nothing is printed without it. */
  readonly fail?: (st: Extract<Stmt, { kind: 'fail' }>) => void;
  /** Present for an owned task body, which suspends at each await. */
  readonly task?: TaskCps;
}

/** Emit actual TypeScript statements into a remaining host shell. Only host-local
 * effect/publish callbacks use the transitional statement-fragment bridge. */
export function emitStmtList(
  ctx: TsEmitContext,
  w: CodeWriter,
  stmts: readonly Stmt[],
  scope: NameAllocator,
  ops: StmtOps
): boolean {
  const { nodes, terminal } = lowerStmtList(ctx, w, stmts, scope, ops);
  for (const node of nodes) for (const line of printNode(node).split('\n')) w.line(line);
  return terminal;
}

function lowerStmtList(
  ctx: TsEmitContext,
  w: CodeWriter,
  stmts: readonly Stmt[],
  scope: NameAllocator,
  ops: StmtOps
) {
  const ex = ops.evalNode ?? ((value: Expr) => emitExprNode(ctx, value));
  const capture = (fn: () => readonly ts.Statement[] | void): readonly ts.Statement[] => {
    let native: readonly ts.Statement[] | void = undefined;
    const text = w.capture(() => {
      native = fn();
    });
    return text ? [...hostStatements(text), ...(native ?? [])] : (native ?? []);
  };
  const t = ops.task;
  return lowerTsStatements(stmts, scope, {
    expression: ex,
    typeOf: (type) => tsTypeNode(ctx, type),
    bind: (binding, name) => {
      if (ops.bindLocal && !('kind' in binding)) ops.bindLocal(binding, name);
      else ctx.localNames.set(binding.id, name);
    },
    locals: ctx.localNames,
    ...(ops.delivery && {
      commit: {
        delivery: ops.delivery,
        result: t ? 'deferred' : (ops.result ?? 'unit'),
        ...(ops.publish && {
          publish: (fields, inner) =>
            capture(() => {
              ops.publish!(fields, inner);
            }),
        }),
      },
    }),
    leaf: (s, sc) => {
      if (s.kind === 'fail')
        return ops.fail
          ? capture(() => {
              ops.fail!(s);
            })
          : [
              tsFactory.createThrowStatement(
                tsFactory.createNewExpression(identifier('Error'), undefined, [
                  tsFactory.createStringLiteral(s.reason),
                ])
              ),
            ];
      if (s.kind === 'set' || s.kind === 'emit' || s.kind === 'call')
        return ops.leaf ? capture(() => ops.leaf!(s, sc)) : lowerTsLeaf(ctx, s);
      reject('ir-shape', s.source, `Unexpected ${s.kind} in TypeScript leaf emission.`);
    },
    ...(t
      ? {
          task: {
            plan: t.plan,
            view: t.view,
            control: '$task',
            rebind: t.rebind,
            ...(t.done ? { done: hostExpression(t.done) } : {}),
            joinSignature: () => {
              const [view, control, type] = t.joinTypes();
              return {
                parameters: [
                  tsParam(t.rebind ? '$nv' : t.view, hostType(view)),
                  tsParam(t.rebind ? '$nt' : '$task', hostType(control)),
                ],
                ...(type ? { type: hostType(type) } : {}),
              };
            },
            command: t.command,
          },
        }
      : {}),
  });
}
