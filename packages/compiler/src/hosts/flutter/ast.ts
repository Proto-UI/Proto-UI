/** Shared Dart AST helpers, library/body lowering contexts, and common Flutter widget helpers. */
import {
  capabilityOf,
  type CapabilityKind,
  type CapabilityUse,
  type ChangeObserver,
  type ComponentBody,
  type EventConnection,
  type InputBinding,
  type TaskIR,
} from '../../ir.ts';
import type { BodyAnalysis, LoweredUnit } from '../../middle.ts';
import { NameAllocator } from '../../emit/names.ts';
import type { Arg, Expr, Member, Param, Stmt, Type } from '../../emit/dart-ast.ts';
import type { DartData } from '../../emit/dart-data.ts';
import type { DartBody, DartHost } from '../../emit/dart-local.ts';
import { CLASS_RESERVED, LOCAL_RESERVED } from '../../emit/dart-names.ts';
import type { FlutterAdmission } from '../../targets/flutter-admission.ts';
import type { DartFamily, FlutterDeclarations } from '../flutter-parts.ts';

export const name = (n: string): Expr => ({ kind: 'name', name: n });

export const member = (on: Expr, n: string, nullAware = false): Expr => ({
  kind: 'member',
  on,
  name: n,
  ...(nullAware ? { nullAware: true } : {}),
});

export const call = (fn: Expr, args: Arg[] = [], types?: Type[]): Expr => ({
  kind: 'call',
  fn,
  ...(types ? { types } : {}),
  args,
});

export const named = (n: string, value: Expr) => ({ kind: 'named' as const, name: n, value });

export const bin = (
  op: Extract<Expr, { kind: 'binary' }>['op'],
  left: Expr,
  right: Expr
): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});

/** Widgets the tree names that a component may also be called. */
export const UNRESERVED = new Set([
  'Text',
  'Row',
  'Column',
  'SizedBox',
  'MainAxisSize',
  'WidgetsBinding',
]);

export interface FlutterImportFlags {
  usesSupport: boolean;
  usesGlass: boolean;
  usesText: boolean;
  usesNumber: boolean;
  usesOverlay: boolean;
  usesScroll: boolean;
  usesMaterial: boolean;
  usesServices: boolean;
  usesGestures: boolean;
  usesSemantics: boolean;
  emitsCasts: boolean;
}

export interface FlutterLibraryContext {
  readonly unit: LoweredUnit;
  readonly admitted: FlutterAdmission;
  readonly bodiesById: ReadonlyMap<string, ComponentBody>;
  readonly topNames: NameAllocator;
  readonly prefix: string;
  readonly fw: (n: string) => string;
  readonly shrink: Expr;
  readonly omittedSentinel: string;
  readonly flags: FlutterImportFlags;
  readonly declarations: FlutterDeclarations;
  readonly contextKey: (id: string) => string;
  readonly topReserved: readonly string[];
  readonly sharedData: DartData;
}

export interface JoinedFamily {
  readonly id: string;
  readonly family: DartFamily;
  readonly role: { readonly type: string; readonly member: string };
  readonly root: boolean;
  readonly at: string;
  readonly subscriptions: readonly { readonly role: string; readonly fn: string }[];
}

export interface PreferencePublish {
  readonly fn: string;
  readonly keys: readonly string[];
}

export interface AccessibleControlRef {
  readonly target:
    | {
        readonly kind: 'part';
        readonly family: string;
        readonly role: string;
        readonly key: string | { readonly fn: string };
      }
    | string
    | { readonly fn: string };
  readonly mode?: 'replace' | 'append';
}

export interface FlutterBodyContext {
  readonly lib: FlutterLibraryContext;
  readonly body: ComponentBody;
  readonly info: BodyAnalysis;
  readonly widget: string;
  readonly stateCls: string;
  readonly handleCls: string;
  readonly textCap: CapabilityUse<'text-control'> | undefined;
  readonly focusCap: CapabilityUse<'focus'> | undefined;
  readonly overlayCap: CapabilityUse<'overlay'> | undefined;
  readonly axisCap: CapabilityUse<'axis'> | undefined;
  readonly focusCommand: string | undefined;
  readonly blurCommand: string | undefined;
  readonly focusPublish: string | undefined;
  readonly prefPublish: PreferencePublish | undefined;
  readonly hasHandle: boolean;
  readonly partSelf: () => Expr;
  readonly localConnections: readonly EventConnection[];
  readonly globalConnections: readonly EventConnection[];
  readonly keyDown: readonly EventConnection[];
  readonly keyUp: readonly EventConnection[];
  readonly pointerGlobals: readonly EventConnection[];
  readonly keyGlobals: readonly EventConnection[];
  readonly inputObservers: readonly ChangeObserver[];
  readonly dynamicControlled: BodyAnalysis['inputPublication']['controlled'];
  readonly reachedTasks: readonly TaskIR[];
  readonly viewTasks: readonly TaskIR[];
  readonly hasCreated: boolean;
  readonly hasViewEpoch: boolean;
  readonly featureFormatting: boolean;
  readonly hostPriv: readonly string[];
  readonly dispatcher: string;
  readonly retiring: string;
  readonly observersReady: string;
  readonly observerCache: ReadonlyMap<string, string>;
  readonly observeInputs: string;
  readonly createdFlag: string;
  readonly viewKey: string;
  readonly viewMounted: string;
  readonly beginView: string;
  readonly endView: string;
  readonly globalPointer: string;
  readonly globalKey: string;
  readonly globalViewId: string;
  readonly globalAttached: string;
  readonly detachInputs: string;
  readonly axisCtrl: string;
  readonly textCtrl: string;
  readonly focusNode: string;
  readonly roving: string;
  /** The fields that take what an action asks of a capability. */
  readonly asked: ReadonlyMap<string, string>;
  readonly entryNode: string;
  readonly syncFocus: string;
  readonly highlightChanged: string;
  readonly joined: readonly JoinedFamily[];
  readonly controls: readonly AccessibleControlRef[];
  readonly controlsField: string;
  readonly taskGroups: ReadonlyMap<string, string>;
  readonly fixed: readonly InputBinding[];
  readonly fallbackProps: readonly InputBinding[];
  readonly fallbackFields: ReadonlyMap<string, string>;
  readonly fallbackResolvers: ReadonlyMap<string, string>;
  readonly inputs: string;
  readonly host: DartHost;
  readonly lowered: DartBody;
  capOf<K extends CapabilityKind>(kind: K): CapabilityUse<K> | undefined;
  familyParts(id: string): Expr;
  familyParts(id: string): Expr;
  roleParts(id: string, role: string): Expr;
}

export function capInputExpr(
  lowered: DartBody,
  cap: CapabilityUse | undefined,
  inputName: string,
  receiver?: Expr
): Expr | undefined {
  const found = cap?.inputs.find((inp) => inp.name === inputName);
  return found ? lowered.value(found.fn, receiver) : undefined;
}

/** When a focus capability is disabled; a constant `false` never is. */
export function disabledExpr(
  lowered: DartBody,
  cap: CapabilityUse | undefined,
  receiver?: Expr
): Expr | undefined {
  const value = capInputExpr(lowered, cap, 'disabled', receiver);
  return value?.kind === 'bool' && !value.value ? undefined : value;
}

export function liveCapInputs(
  lowered: DartBody,
  cap: CapabilityUse | undefined,
  keys: readonly string[]
): Arg[] {
  return keys.flatMap((key) => {
    const value = capInputExpr(lowered, cap, key);
    return value ? [named(key, { kind: 'arrow', value })] : [];
  });
}

/** Skip a press whose contact a directional axis recognized as a movement. */
export function axisPressGuard(ctx: FlutterBodyContext, handler: Expr): Expr {
  if (!ctx.axisCtrl || ctx.axisCap?.policies?.activation !== 'directional') return handler;
  let then: Stmt[];
  if (handler.kind === 'closure' && !handler.params?.length) {
    then = Array.isArray(handler.body) ? handler.body : [{ kind: 'return', value: handler.body }];
  } else if (handler.kind === 'arrow') {
    then = [{ kind: 'expr', expr: handler.value }];
  } else if (handler.kind === 'closure') {
    then = [{ kind: 'expr', expr: call(handler) }];
  } else {
    then = [{ kind: 'expr', expr: call(handler) }];
  }
  return {
    kind: 'closure',
    body: [
      {
        kind: 'if',
        cond: {
          kind: 'unary',
          op: '!',
          expr: member(name(ctx.axisCtrl), 'pressSuppressed'),
        },
        then,
      },
    ],
  };
}

export function gateExpr(lowered: DartBody, disabled: string | undefined, tap: Expr): Expr {
  return disabled
    ? { kind: 'cond', test: lowered.value(disabled), then: { kind: 'null' }, else: tap }
    : tap;
}

export function semanticsWidget(
  fw: (n: string) => string,
  lowered: DartBody,
  button: boolean,
  disabled: string | undefined,
  child: Expr
): Expr {
  return call(name(fw('Semantics')), [
    named('button', { kind: 'bool', value: button }),
    ...(disabled
      ? [named('enabled', { kind: 'unary', op: '!', expr: lowered.value(disabled) } as Expr)]
      : []),
    named('child', child),
  ]);
}

export function createHostLocals(ctx: FlutterBodyContext): NameAllocator {
  return new NameAllocator([
    ...LOCAL_RESERVED,
    ...CLASS_RESERVED,
    ctx.widget,
    ctx.stateCls,
    ctx.handleCls,
    ...(ctx.lib.prefix ? [ctx.lib.prefix] : []),
    ...ctx.lib.topReserved,
    ...ctx.hostPriv,
    ...ctx.lowered.memberNames(),
  ]);
}

export type ExprStmt = Extract<Stmt, { kind: 'expr' }>;

export function cleanupStmts(
  support: (n: string) => string,
  operations: readonly ExprStmt[],
  errorsName: string
): ExprStmt[] {
  return operations.map(({ expr }) => ({
    kind: 'expr',
    expr: call(name(support('protoCleanup')), [{ kind: 'arrow', value: expr }, name(errorsName)]),
  }));
}

export function reportCleanup(support: (n: string) => string, errorsName: string): ExprStmt {
  return { kind: 'expr', expr: call(name(support('protoReportErrors')), [name(errorsName)]) };
}

export function lifecycleMethod(
  n: string,
  body: Stmt[],
  params: Param[] = [],
  first = true
): Member {
  const sup: Stmt = {
    kind: 'expr',
    expr: call(
      member(name('super'), n),
      params.map((p) => name(p.name))
    ),
  };
  return {
    kind: 'method',
    override: true,
    ret: { name: 'void' },
    name: n,
    params,
    body: first ? [sup, ...body] : [...body, sup],
  };
}

export function findCapOf<K extends CapabilityKind>(
  body: ComponentBody,
  kind: K
): CapabilityUse<K> | undefined {
  return capabilityOf(body.capabilities, kind);
}
