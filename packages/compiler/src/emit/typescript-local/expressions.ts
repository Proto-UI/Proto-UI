/** Expression, statement, behavior invocation, and pure helper lowering for local TypeScript bodies. */
import ts from 'typescript';
import {
  lookupDataType,
  trivialPureValue,
  type Behavior,
  type Expr,
  type SourceSpan,
  type Stmt,
} from '../../ir.ts';
import type { SharedFunctions } from '../../shared-functions.ts';
import { pureReturnExpr } from '../../middle/style-rules.ts';
import { reject } from '../../targets/validate.ts';
import type { NameAllocator } from '../names.ts';
import {
  call,
  factory as f,
  identifier as id,
  OPERATION_SUPPORT,
  plainNode,
  lowerExpression,
  member,
  textType,
  withOrigin,
} from '../typescript-ast.ts';
import { lowerCheckedEquality, lowerEquality } from '../typescript-data.ts';
import {
  lowerTsStatements,
  tsBlock as block,
  tsParam as param,
  type TsCommit,
  type TsTaskNodes,
} from '../typescript-flow.ts';
import { constraintLiteral } from '../typescript-input.ts';
import { exprStmt, functionArrow, type Environment, type LowerBodyContext } from './types.ts';

/** Context needed to lower one self-contained pure function declaration or its call sites. */
export type PureFunctionContext = Pick<
  LowerBodyContext,
  | 'ir'
  | 'unit'
  | 'names'
  | 'imports'
  | 'data'
  | 'typeOf'
  | 'support'
  | 'anatomySupport'
  | 'functions'
  | 'fnNames'
  | 'captured'
  | 'fnParts'
  | 'bodyParts'
  | 'fields'
  | 'publicName'
  | 'resolved'
> & {
  readonly sharedFunctions?: SharedFunctions;
  readonly currentView?: ts.Expression;
  readonly info: Pick<LowerBodyContext['info'], 'inlinedPureBehaviors'>;
  readonly host: Pick<LowerBodyContext['host'], 'notify'>;
  readonly overlaySurface?: LowerBodyContext['overlaySurface'];
  readonly overlayRefresh?: LowerBodyContext['overlayRefresh'];
};

function lookup(ctx: PureFunctionContext, environment: Environment, key: string): ts.Expression {
  const value = environment.get(key);
  if (!value) throw new TypeError(`Unknown local component binding ${key}.`);
  ctx.resolved.add(value);
  return value;
}

export function invokeBehavior(
  ctx: PureFunctionContext,
  fn: string,
  values: readonly ts.Expression[],
  environment: Environment,
  parts: ReadonlyMap<string, ts.Expression> = ctx.bodyParts,
  derivedOverrides?: ReadonlyMap<string, ts.Expression>
): ts.Expression {
  const behavior = ctx.functions.get(fn)!;
  if (!behavior) throw new TypeError(`Unknown reached behavior ${fn}.`);
  const value = ctx.info.inlinedPureBehaviors.has(fn)
    ? (pureReturnExpr(behavior) ?? trivialPureValue(behavior))
    : trivialPureValue(behavior);
  if (value)
    return lowerBodyExpression(
      ctx,
      value,
      environment,
      new Map(),
      parts,
      undefined,
      derivedOverrides
    );
  const closure =
    behavior.phase === 'action'
      ? []
      : [
          ...ctx.captured(fn).map((binding) => lookup(ctx, environment, binding.id)),
          ...ctx.fnParts(fn).map((claim) => parts.get(claim.family.family.id)!),
        ];
  return call(id(ctx.fnNames.get(fn)!), [...closure, ...values]);
}

export function readBehavior(
  ctx: LowerBodyContext,
  fn: string,
  environment: Environment = ctx.rendered
): ts.Expression {
  return invokeBehavior(ctx, fn, [], environment);
}

export function lowerBodyExpression(
  ctx: PureFunctionContext,
  value: Expr,
  environment: Environment,
  locals: ReadonlyMap<string, string>,
  parts: ReadonlyMap<string, ts.Expression> = ctx.bodyParts,
  scope?: NameAllocator,
  derivedOverrides?: ReadonlyMap<string, ts.Expression>
): ts.Expression {
  const { ir, unit, data, names, imports } = ctx;
  return lowerExpression(value, {
    prepared(ref) {
      const slot = locals.get(ref.slot);
      if (!slot) reject('ir-shape', ir.source, 'Prepared operand has no local slot.');
      return f.createElementAccessExpression(f.createNonNullExpression(id(slot)), ref.index);
    },
    reference(ref) {
      if (ref.kind === 'derived')
        return (
          derivedOverrides?.get(ref.id) ??
          invokeBehavior(ctx, ref.id, [], environment, parts, derivedOverrides)
        );
      if (ref.kind === 'ref') {
        const name = locals.get(ref.id);
        if (!name) throw new TypeError(`Unknown local reference ${ref.id}.`);
        return id(name);
      }
      return lookup(ctx, environment, ref.id);
    },
    invoke(fn, args) {
      return invokeBehavior(ctx, fn, args, environment, parts, derivedOverrides);
    },
    equal(expr, left, right) {
      return lowerCheckedEquality(data, unit, expr, left, right);
    },
    capability(expr, args) {
      if (expr.cap === 'data' && expr.op === 'admit') {
        const shape = expr.args[1];
        if (shape?.kind !== 'lit' || shape.value.kind !== 'text')
          reject('ir-shape', expr.source ?? ir.source, 'data.admit requires a literal shape.');
        return call(
          id(imports.add('@proto.ui/compiler/support/values', 'admitData', 'admitData')),
          [args[0]!, plainNode(JSON.parse(shape.value.value))]
        );
      }
      if (expr.cap === 'view' && expr.op === 'isCurrent')
        return (
          ctx.currentView ??
          reject(
            'host-lowering',
            expr.source ?? ir.source,
            'View ownership requires an action lease.'
          )
        );
      const operation = OPERATION_SUPPORT[`${expr.cap}.${expr.op}`];
      if (operation)
        return call(
          id(imports.add('@proto.ui/compiler/support/values', operation, operation)),
          args
        );
      if (expr.cap === 'overlay' || expr.cap === 'focusScope') {
        const surface = ctx.overlaySurface;
        if (!surface)
          reject(
            'host-lowering',
            expr.source ?? ir.source,
            `Local TypeScript backend has no ${expr.cap}.${expr.op} realization.`
          );
        const method =
          expr.op === 'isOpen'
            ? 'isOpen'
            : expr.op === 'isActive'
              ? 'isScopeActive'
              : expr.cap === 'overlay'
                ? expr.op === 'openOverlay'
                  ? 'openOverlay'
                  : expr.op === 'close'
                    ? 'closeOverlay'
                    : expr.op === 'toggle'
                      ? 'toggleOverlay'
                      : undefined
                : expr.op === 'activate'
                  ? 'activateScope'
                  : expr.op === 'deactivate'
                    ? 'deactivateScope'
                    : expr.op === 'configure'
                      ? 'configureScope'
                      : expr.op === 'focusFirst'
                        ? 'focusScopeFirst'
                        : expr.op === 'focusLast'
                          ? 'focusScopeLast'
                          : expr.op === 'focusNext'
                            ? 'focusScopeNext'
                            : expr.op === 'focusPrev'
                              ? 'focusScopePrev'
                              : expr.op === 'focusSelected'
                                ? 'focusScopeSelected'
                                : undefined;
        if (!method)
          reject(
            'host-lowering',
            expr.source ?? ir.source,
            `Local TypeScript backend has no ${expr.cap}.${expr.op} realization.`
          );
        const result = call(member(surface, method), args);
        if (
          expr.cap === 'overlay' &&
          ctx.overlayRefresh &&
          (method === 'openOverlay' || method === 'closeOverlay' || method === 'toggleOverlay')
        )
          return f.createBinaryExpression(
            result,
            ts.SyntaxKind.CommaToken,
            call(ctx.overlayRefresh, [])
          );
        return result;
      }
      if (expr.cap !== 'anatomy')
        reject(
          'host-lowering',
          expr.source ?? ir.source,
          `Local TypeScript backend has no ${expr.cap}.${expr.op} realization.`
        );
      const lit = (node?: Expr) =>
        node?.kind === 'lit' && node.value.kind === 'text' ? node.value.value : '';
      if (expr.op === 'partsOf' || expr.op === 'descendantsOf') {
        const part = parts.get(lit(expr.args[0]));
        if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
        return call(
          member(part, expr.op),
          expr.op === 'partsOf' ? [args[1]!] : [args[2]!, args[1]!]
        );
      }
      if (expr.op === 'indexOfSelf') {
        const part = parts.get(lit(expr.args[0]));
        if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
        return call(member(part, 'indexOfSelf'));
      }
      if (expr.op === 'idOfSelf') {
        const part = parts.get(lit(expr.args[0]));
        if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
        return call(member(part, 'idOfSelf'));
      }
      if (expr.op === 'length') return member(args[0]!, 'length');
      if (expr.op === 'at')
        return f.createNonNullExpression(f.createElementAccessExpression(args[0]!, args[1]!));
      if (expr.op === 'partId')
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'readPartId')), [
          args[0]!,
        ]);
      if (expr.op === 'get') return call(member(call(args[0]!), lit(expr.args[1])));
      if (expr.op === 'indexOfId')
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'indexOfPartId')), [
          args[0]!,
          args[1]!,
        ]);
      if (expr.op === 'step')
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'stepOrderedParts')), [
          args[0]!,
          args[1]!,
          args[2]!,
          args[3]!,
        ]);
      if (expr.op === 'matchPrefix') {
        const stateName = lit(expr.args[1]);
        const item = (scope ? scope.scope() : names.scope()).take('$p');
        return call(
          id(imports.add('@proto.ui/compiler/support/anatomy', 'matchOrderedPartsPrefix')),
          [
            args[0]!,
            functionArrow([param(item)], call(member(id(item), stateName))),
            args[2]!,
            args[3]!,
          ]
        );
      }
      if (expr.op === 'tableValidity') {
        const part = parts.get(lit(expr.args[0]));
        if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
        const local = (scope ? scope.scope() : names.scope()).take('$c');
        const reader = (name: string) =>
          functionArrow([param(local)], call(member(id(local), name)));
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'computeTableValidity')), [
          part,
          ...expr.args.slice(1).map((arg) => reader(lit(arg))),
        ]);
      }
      if (expr.op === 'tableCell') {
        const part = parts.get(lit(expr.args[0]));
        if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
        const rowRole = lit(expr.args[1]);
        const cellRole = lit(expr.args[2]);
        const additionalCellRole = expr.args.length === 8 ? lit(expr.args[7]) : undefined;
        const primaryCells = call(member(part, 'partsOf'), [f.createStringLiteral(cellRole)]);
        const cells =
          additionalCellRole === undefined
            ? primaryCells
            : call(member(part, 'partsOfRoles'), [
                f.createStringLiteral(cellRole),
                f.createStringLiteral(additionalCellRole),
              ]);
        const rowIdState = lit(expr.args[3]);
        const rowSpanState = lit(expr.args[4]);
        const colSpanState = lit(expr.args[5]);
        const cellParam = (scope ? scope.scope() : names.scope()).take('$c');
        const readCellState = (name: string) =>
          functionArrow([param(cellParam)], call(member(id(cellParam), name)));
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'computeTableCell')), [
          call(member(part, 'partsOf'), [f.createStringLiteral(rowRole)]),
          cells,
          readCellState(rowIdState),
          rowSpanState ? readCellState(rowSpanState) : id('undefined'),
          colSpanState ? readCellState(colSpanState) : id('undefined'),
          args[6]!,
          ...(additionalCellRole === undefined ? [] : [primaryCells]),
        ]);
      }
      if (expr.op === 'where' || expr.op === 'indexOfState') {
        const stateName = lit(expr.args[1]);
        const receiver = unit.expressionTypes.get(expr.args[0]!);
        const receiverData = receiver ? lookupDataType(ir.types, receiver) : undefined;
        const stateType =
          receiverData?.kind === 'parts'
            ? ir.families
                ?.find((fam) => fam.id === receiverData.family)
                ?.roles.find((role) => role.name === receiverData.role)
                ?.states.find((state) => state.name === stateName)?.type
            : undefined;
        const item = (scope ? scope.scope() : names.scope()).take('$p');
        const same = lowerEquality(
          data,
          stateType,
          call(member(call(id(item)), stateName)),
          args[2]!,
          true
        );
        return call(member(args[0]!, expr.op === 'where' ? 'filter' : 'findIndex'), [
          functionArrow([param(item)], same),
        ]);
      }
      if (expr.op === 'whereIn') {
        const stateName = lit(expr.args[1]);
        const item = (scope ? scope.scope() : names.scope()).take('$p');
        return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'filterPartsInState')), [
          args[0]!,
          functionArrow([param(item)], call(member(call(id(item)), stateName))),
          args[2]!,
        ]);
      }
      if (expr.op === 'record') {
        // Every name is a plain one, also `__proto__`; the later of two parts stays.
        const item = (scope ? scope.scope() : names.scope()).take('$p');
        const state = (at: number) => call(member(call(id(item)), lit(expr.args[at])));
        return call(member(id('Object'), 'fromEntries'), [
          call(member(args[0]!, 'map'), [
            functionArrow([param(item)], f.createArrayLiteralExpression([state(1), state(2)])),
          ]),
        ]);
      }
      if (expr.op === 'values') {
        const stateName = lit(expr.args[1]);
        const item = (scope ? scope.scope() : names.scope()).take('$p');
        return call(member(args[0]!, 'map'), [
          functionArrow([param(item)], call(member(call(id(item)), stateName))),
        ]);
      }
      reject(
        'host-lowering',
        expr.source ?? ir.source,
        `Local TypeScript backend has no anatomy.${expr.op} realization.`
      );
    },
    tagged(expr) {
      const type = lookupDataType(ir.types, expr.type);
      return {
        discriminant: type?.kind === 'tagged' ? type.discriminant : 'kind',
        presence: type?.kind === 'presence',
      };
    },
  });
}

export function checkFieldWrite(
  ctx: PureFunctionContext,
  targetId: string,
  value: ts.Expression,
  source?: SourceSpan
): ts.Expression {
  const entry = ctx.fields.get(targetId);
  if (!entry?.field.constraints) return value;
  const isList = lookupDataType(ctx.ir.types, entry.field.binding.type)?.kind === 'number-list';
  return withOrigin(
    call(ctx.support(isList ? 'checkConstrainedNumberList' : 'checkConstrainedNumber'), [
      value,
      constraintLiteral(entry.field.constraints),
      f.createStringLiteral(`${ctx.publicName}.${entry.field.binding.name}`),
    ]),
    source ?? entry.field.binding.source,
    entry.field.binding.name
  );
}

export function lowerBodyStatements(
  ctx: PureFunctionContext,
  list: readonly Stmt[],
  environment: Environment,
  locals: Map<string, string>,
  scope: NameAllocator,
  previous: ReadonlyMap<string, ts.Expression> = new Map(),
  failure?: (statement: Extract<Stmt, { kind: 'fail' }>) => readonly ts.Statement[],
  extensions: {
    set?: (target: string, value: ts.Expression, scope: NameAllocator) => readonly ts.Statement[];
    commit?: TsCommit;
    task?: TsTaskNodes;
  } = {},
  parts: ReadonlyMap<string, ts.Expression> = ctx.bodyParts
): ts.Statement[] {
  const ex = (value: Expr) => lowerBodyExpression(ctx, value, environment, locals, parts, scope);
  return lowerTsStatements(list, scope, {
    expression: ex,
    typeOf: ctx.typeOf,
    locals,
    commit: extensions.commit,
    bind: (binding, name) => locals.set(binding.id, name),
    labelHint: (label) => label,
    leaf: (stmt, inner) => {
      if (stmt.kind === 'set') {
        const checked = checkFieldWrite(ctx, stmt.target, ex(stmt.value), stmt.source);
        return extensions.set
          ? extensions.set(stmt.target, checked, inner)
          : ctx.fields.get(stmt.target)!.storage.write(checked);
      }
      if (stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke'))
        return [exprStmt(invokeBehavior(ctx, stmt.fn, stmt.args.map(ex), environment, parts))];
      if (stmt.kind === 'fail' && failure) return failure(stmt);
      if (stmt.kind === 'commit' && !stmt.effects.length) {
        if (!ctx.host.notify || !stmt.fields.length) return [];
        const changed = stmt.fields.map((field) => {
          const before = previous.get(field);
          if (!before)
            reject('ir-shape', stmt.source, 'Local commit has no captured prior field.', [field]);
          return f.createPrefixUnaryExpression(
            ts.SyntaxKind.ExclamationToken,
            call(member(id('Object'), 'is'), [before, ctx.fields.get(field)!.storage.live])
          );
        });
        const condition = changed.reduce<ts.Expression>(
          (left, right) => f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right),
          changed.shift()!
        );
        return [f.createIfStatement(condition, block([ctx.host.notify()]))];
      }
      reject(
        'host-lowering',
        stmt.source,
        `Local TypeScript backend has no ${stmt.kind} realization.`
      );
    },
    ...(extensions.task ? { task: extensions.task } : {}),
  }).nodes;
}

export function lowerPureFunctionDeclaration(
  ctx: PureFunctionContext,
  fn: Behavior,
  localName: string,
  exported = false
): ts.FunctionDeclaration {
  const scope = ctx.names.scope(),
    environment = new Map<string, ts.Expression>(),
    helperParts = new Map<string, ts.Expression>(),
    locals = new Map<string, string>();
  const parameters = ctx.captured(fn.binding.id).map((binding) => {
    const name = scope.take(binding.name);
    environment.set(binding.id, id(name));
    return param(name, ctx.typeOf(binding.type));
  });
  for (const claim of ctx.fnParts(fn.binding.id)) {
    const name = scope.take(claim.partName);
    helperParts.set(claim.family.family.id, id(name));
    parameters.push(
      param(
        name,
        f.createTypeReferenceNode(ctx.anatomySupport('PartParticipant', true), [
          f.createTypeReferenceNode(claim.family.table),
          textType(claim.role),
        ])
      )
    );
  }
  for (const binding of fn.params) {
    const name = scope.take(binding.name);
    locals.set(binding.id, name);
    parameters.push(param(name, ctx.typeOf(binding.type)));
  }
  return withOrigin(
    f.createFunctionDeclaration(
      exported ? [f.createModifier(ts.SyntaxKind.ExportKeyword)] : undefined,
      undefined,
      localName,
      undefined,
      parameters,
      ctx.typeOf(fn.binding.type),
      block(
        lowerBodyStatements(
          ctx,
          fn.body,
          environment,
          locals,
          scope,
          new Map(),
          undefined,
          {},
          helperParts
        )
      )
    ),
    fn.binding.source,
    fn.binding.name
  );
}

export function emitPureFunctionDeclarations(ctx: LowerBodyContext): void {
  for (const fn of ctx.functions.values()) {
    if (
      fn.phase === 'action' ||
      fn.phase === 'task' ||
      trivialPureValue(fn) ||
      ctx.info.inlinedPureBehaviors.has(fn.binding.id) ||
      ctx.sharedFunctions?.has(fn.binding.id)
    )
      continue;
    ctx.declarations.push(lowerPureFunctionDeclaration(ctx, fn, ctx.fnNames.get(fn.binding.id)!));
  }
}
