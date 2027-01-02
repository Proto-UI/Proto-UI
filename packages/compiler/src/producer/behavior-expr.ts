/**
 * Expression lowering for behavior bodies (literals, accessors, data literals, built-ins, anatomy queries, and helper calls).
 */
import ts from 'typescript';
import { staticDataShape } from './data-shape.ts';
import { internAdmission, internPlain, internPlainRecord } from './types-and-decls.ts';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { contextLocation, isActionContext } from './action-context.ts';
import { isCanonicalTsPath, PRELUDE_PATH, staticPropertyName, unwrap } from '../frontend.ts';
import {
  LIST_OPERATIONS,
  NUMBER_OPERATIONS,
  PLAIN_OPERATIONS,
  listItemType,
  lookupDataType,
} from '../ir.ts';
import type * as IR from '../ir.ts';
import {
  BIN_OPS,
  ROVING_MOVES,
  SK,
  TF,
  calledMember,
  checkArguments,
  fail,
  readNumber,
  reads,
  rejectAnatomy,
  rejectSource,
  twTokens,
  type CompBuilder,
  type HandleValue,
  type ProducerHost,
  type StaticVal,
} from './context.ts';

export interface LocalBinding {
  id: string;
  type: IR.ValueType;
  provider?: true;
  discAlias?: { srcId: string; srcType: IR.ValueType; disc: string };
}

export interface TypedExpr {
  expr: IR.Expr;
  type: IR.ValueType;
}

export interface BehaviorEnv {
  readonly host: ProducerHost;
  readonly comp: CompBuilder;
  readonly phase: IR.Behavior['phase'];
  readonly deps: Set<string>;
  readonly locals: Map<ts.Symbol, LocalBinding>;
  readonly ctxSyms: Set<ts.Symbol>;
  readonly bound: Map<ts.Symbol, HandleValue>;
  typed(expr: IR.Expr, type: IR.ValueType): TypedExpr;
  isCtx(n?: ts.Node): boolean;
  roleOf(dt: { family: string; role: string }): IR.AnatomyRole | undefined;
  text(value: string): IR.Expr;
  isDisc(dt: IR.DataType | undefined, k: string): boolean;
  effectful(at: ts.Node): void;
  add(h: IR.Behavior): void;
  /** Also reads what `h`, a helper that exists already, reads. */
  use(h: IR.Behavior): void;
  evaluatedCall(
    hint: string,
    name: string,
    at: ts.Expression,
    type: IR.ValueType,
    evaluated: readonly { node: ts.Expression; expr: IR.Expr; type: IR.ValueType }[],
    construct: (value: (index: number) => IR.Expr) => IR.Expr
  ): TypedExpr;
  cancel(at: ts.Node): never;
  requireStableRead(raw: ts.Expression): void;
  staticName(node: ts.Expression | undefined, key: string, at: ts.Node, message: string): string;
  namedState(
    dt: { family: string; role: string },
    call: ts.CallExpression,
    at?: number
  ): { name: string; type: IR.ValueType | undefined };
  unknownState(call: ts.CallExpression, name: string): never;
  lowerHelperCall(
    callExpr: ts.CallExpression,
    callee: Extract<StaticVal, { kind: 'fn' }>,
    rt: IR.ValueType,
    helperPhase: IR.Behavior['phase']
  ): { fn: string; args: IR.Expr[] } | undefined;
}

function capExpr(
  env: BehaviorEnv,
  expr: ts.Expression,
  cap: string,
  op: string,
  args: IR.Expr[],
  type: IR.ValueType
): TypedExpr {
  return env.typed({ kind: 'capOp', cap, op, args, source: env.host.spanOf(expr) }, type);
}

function lowerObjectLiteralExpr(
  env: BehaviorEnv,
  expr: ts.ObjectLiteralExpression,
  expected?: IR.ValueType
): TypedExpr {
  const { host } = env;
  const vt = expected ?? host.lowerType(host.typeOf(expr), expr),
    dt = lookupDataType(host.types, vt);
  type Entry = {
    name: string;
    value: ts.Expression;
    key?: ts.Expression;
    field?: TypedExpr;
    omitAbsent?: true;
  };
  const entries = expr.properties.flatMap<Entry>((property) => {
    if (ts.isSpreadAssignment(property)) {
      const value = unwrap(property.expression);
      if (ts.isObjectLiteralExpression(value) && value.properties.length === 0) return [];
      // Only project already evaluated records. A call or getter must never run once per field.
      const local = ts.isIdentifier(value) && env.locals.get(host.symOf(value)!);
      const record = local && lookupDataType(host.types, local.type);
      if (!local || !record || record.kind !== 'record' || dt?.kind !== 'record')
        fail('producer/object', property, 'A spread requires a local record.');
      const base = lowerExpr(env, value);
      return record.fields.map(({ name, type, optional }) => ({
        name,
        omitAbsent: optional,
        value,
        field: env.typed({ kind: 'field', value: base.expr, field: name }, type),
      }));
    }
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
      fail('producer/object', property, 'The compiler cannot read this entry of a data literal.');
    const name = host.keyOf(property.name);
    if (name === undefined)
      fail('producer/object', property, 'The compiler cannot read this entry of a data literal.');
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
    tag = host.staticString(field(discriminant).value);
    if (tag !== 'omitted' && tag !== 'present')
      fail('producer/object', expr, 'The data literal tag is not known at compile time.');
    declared =
      tag === 'present' ? [{ name: 'value', type: dt.value, source: host.spanOf(expr) }] : [];
  } else if (dt?.kind === 'tagged') {
    discriminant = dt.discriminant;
    tag = host.staticString(field(discriminant).value);
    const arm = dt.cases.find((item) => item.tag === tag);
    if (!arm) fail('producer/object', expr, 'The data literal tag is not known at compile time.');
    payloadType = arm.payload;
    const payload = lookupDataType(host.types, payloadType);
    if (payload?.kind !== 'record') fail('producer/object', expr, 'Unsupported tagged payload.');
    declared = payload.fields;
  } else if (dt?.kind === 'record') declared = dt.fields;
  else fail('producer/object', expr, 'Unsupported object literal.');
  const fieldTypes = new Map(declared.map((item) => [item.name, item.type]));
  for (const item of declared) if (!item.optional) field(item.name);
  const evaluated: { node: ts.Expression; expr: IR.Expr; type: IR.ValueType }[] = [];
  const values = new Map<string, number>();
  const evaluate = (node: ts.Expression, type?: IR.ValueType): number => {
    const value = lowerExpr(env, node, type);
    return evaluated.push({ node, ...value }) - 1;
  };
  // Type projection and last-key selection happen only after every original key/value is lowered.
  for (const entry of entries) {
    if (entry.key) evaluate(entry.key);
    const retained = last.get(entry.name) === entry;
    if (entry.field) {
      if (retained && fieldTypes.has(entry.name))
        values.set(entry.name, evaluated.push({ node: entry.value, ...entry.field }) - 1);
      continue;
    }
    const index = evaluate(
      entry.value,
      retained
        ? (fieldTypes.get(entry.name) ?? (entry.name === discriminant ? 'text' : undefined))
        : undefined
    );
    if (retained && fieldTypes.has(entry.name)) values.set(entry.name, index);
  }
  const construct = (value: (index: number) => IR.Expr): IR.Expr => {
    const fields = [...values].map(([name, index]) => ({
      name,
      value: value(index),
      ...(last.get(name)?.omitAbsent ? { omitAbsent: true as const } : {}),
    }));
    if (dt.kind === 'record') return { kind: 'record', type: vt as IR.DataRef, fields };
    return {
      kind: 'tagged',
      type: vt as IR.DataRef,
      tag: tag!,
      payload:
        dt.kind === 'presence'
          ? tag === 'omitted'
            ? host.litOf(false)!.expr
            : value(values.get('value')!)
          : { kind: 'record', type: payloadType!, fields },
    };
  };
  const selected = new Set(values.values());
  if (!evaluated.some((value, index) => !selected.has(index) && value.expr.kind !== 'lit'))
    return env.typed(
      construct((index) => evaluated[index]!.expr),
      vt
    );
  return env.evaluatedCall('object_value', 'objectValue', expr, vt, evaluated, construct);
}

function lowerTableCellCall(
  env: BehaviorEnv,
  expr: ts.CallExpression,
  fam: IR.AnatomyFamilyIR
): TypedExpr {
  const { host, comp, bound } = env;
  const optNode = unwrap(expr.arguments[1]!);
  const allowedTableOptions = new Set([
    'rowRole',
    'cellRole',
    'additionalCellRole',
    'rowIdState',
    'rowSpanState',
    'columnSpanState',
  ]);
  const tableOpts: Record<string, string> = {};
  if (ts.isObjectLiteralExpression(optNode)) {
    for (const prop of optNode.properties) {
      if (!ts.isPropertyAssignment(prop))
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyTable,
          prop,
          'tableCell options must be static key-value properties.'
        );
      const key = staticPropertyName(prop.name);
      if (!key || !allowedTableOptions.has(key))
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyTable,
          prop,
          `Unknown tableCell option ${key ?? ''}.`
        );
      tableOpts[key] = env.staticName(
        prop.initializer,
        'producer/anatomy',
        prop.initializer,
        `tableCell.${key} must be known at compile time.`
      );
    }
  } else {
    const staticObj = host.valueAt(comp, optNode, bound);
    if (!staticObj || typeof staticObj !== 'object' || Array.isArray(staticObj))
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyTable,
        optNode,
        'tableCell options must be known at compile time.'
      );
    for (const [key, val] of Object.entries(staticObj as Record<string, unknown>)) {
      if (!allowedTableOptions.has(key))
        rejectAnatomy(DIAGNOSTIC_CODES.anatomyTable, optNode, `Unknown tableCell option ${key}.`);
      if (val === undefined) continue;
      if (typeof val !== 'string')
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyTable,
          optNode,
          `tableCell.${key} must be a static string.`
        );
      tableOpts[key] = val;
    }
  }
  const { rowRole, cellRole, additionalCellRole, rowIdState, rowSpanState, columnSpanState } =
    tableOpts;
  if (!rowRole || !cellRole || !rowIdState)
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyTable,
      optNode,
      'tableCell requires rowRole, cellRole, and rowIdState.'
    );
  const cellRoles = additionalCellRole === undefined ? [cellRole] : [cellRole, additionalCellRole];
  if (
    additionalCellRole !== undefined &&
    (additionalCellRole === cellRole || additionalCellRole === rowRole)
  )
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyTable,
      optNode,
      'tableCell additionalCellRole must differ from cellRole and rowRole.'
    );
  for (const role of [rowRole, ...cellRoles])
    if (!fam.roles.some((item) => item.name === role))
      rejectAnatomy(DIAGNOSTIC_CODES.anatomyRole, expr, `Unknown anatomy role ${role}.`);
  for (const role of cellRoles) {
    const { states } = fam.roles.find((item) => item.name === role)!;
    for (const [option, type, label] of [
      ['rowIdState', 'text', 'string'],
      ['rowSpanState', 'number', 'number'],
      ['columnSpanState', 'number', 'number'],
    ] as const) {
      const name = tableOpts[option];
      if (name && states.find((state) => state.name === name)?.type !== type)
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyState,
          expr,
          `tableCell ${option} ${name} must be a ${label} state on ${role}.`
        );
    }
  }
  const cellIdx = lowerExpr(env, expr.arguments[2]!, 'number');
  const span = host.spanOf(expr);
  const tableType = host.internRecord(
    [
      ...['columnCount', 'columnIndex', 'columnSpan', 'rowCount', 'rowIndex', 'rowSpan'].map(
        (name) => ({ name, type: 'number' as const, source: span })
      ),
      { name: 'valid', type: 'bool', source: span },
    ],
    span
  );
  return capExpr(
    env,
    expr,
    'anatomy',
    'tableCell',
    [
      env.text(fam.id),
      env.text(rowRole),
      env.text(cellRole),
      env.text(rowIdState),
      env.text(rowSpanState ?? ''),
      env.text(columnSpanState ?? ''),
      cellIdx.expr,
      ...(additionalCellRole === undefined ? [] : [env.text(additionalCellRole)]),
    ],
    tableType
  );
}

function lowerAnatomyOrderCall(
  env: BehaviorEnv,
  expr: ts.CallExpression,
  method: string
): TypedExpr {
  const { host, comp, bound } = env;
  if (
    method !== 'partsOf' &&
    method !== 'descendantsOf' &&
    method !== 'indexOfSelf' &&
    method !== 'idOfSelf' &&
    method !== 'tableCell' &&
    method !== 'tableValidity'
  ) {
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyMethod,
      expr,
      `Unsupported anatomy order method ${method}.`
    );
  }
  checkArguments(
    expr,
    method === 'tableCell' || method === 'descendantsOf'
      ? 3
      : method === 'partsOf' || method === 'tableValidity'
        ? 2
        : 1
  );
  const fam = host.familyOf(host.valueAt(comp, expr.arguments[0]!, bound), expr.arguments[0]!);
  if (
    !comp.capabilities.some(
      (c) => c.kind === 'anatomy' && c.meta?.family === fam.id && typeof c.meta?.role === 'string'
    )
  ) {
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyScope,
      expr,
      `Component must claim ${fam.debugName} before accessing anatomy order.`
    );
  }
  if (method === 'partsOf' || method === 'descendantsOf') {
    const role = env.staticName(
      expr.arguments[method === 'partsOf' ? 1 : 2],
      'producer/anatomy',
      expr,
      'Anatomy role must be known at compile time.'
    );
    if (!fam.roles.some((item) => item.name === role))
      rejectAnatomy(DIAGNOSTIC_CODES.anatomyRole, expr, `Unknown anatomy role ${role}.`);
    const args = [env.text(fam.id), env.text(role)];
    if (method === 'descendantsOf') {
      const ancestor = lowerExpr(env, expr.arguments[1]!);
      const type = lookupDataType(host.types, ancestor.type);
      if (type?.kind !== 'part' || type.family !== fam.id)
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyScope,
          expr.arguments[1]!,
          'Expected a part of the queried family.'
        );
      args.push(ancestor.expr);
    }
    return capExpr(
      env,
      expr,
      'anatomy',
      method,
      args,
      host.internPart('parts', fam.id, role, expr)
    );
  }
  if (method === 'indexOfSelf' || method === 'idOfSelf')
    return capExpr(
      env,
      expr,
      'anatomy',
      method,
      [env.text(fam.id)],
      method === 'idOfSelf' ? 'text' : 'number'
    );
  if (method === 'tableValidity') {
    if (
      !comp.capabilities.some(
        (c) => c.kind === 'anatomy' && c.meta?.family === fam.id && c.meta.role === 'root'
      )
    )
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyScope,
        expr,
        'tableValidity requires the claimed root.'
      );
    const roleNames = ['root', 'caption', 'row', 'headerCell', 'cell'];
    if (
      fam.roles.length !== roleNames.length ||
      roleNames.some((role) => !fam.roles.some((r) => r.name === role))
    )
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyRole,
        expr,
        'tableValidity requires the five Table roles.'
      );
    const optNode = unwrap(expr.arguments[1]!);
    const fields = [
      'headerKeyState',
      'headerKindState',
      'headersState',
      'rowSpanState',
      'columnSpanState',
    ] as const;
    const types = ['text', 'text', 'data', 'number', 'number'] as const;
    const opts: Record<string, unknown> = {};
    if (ts.isObjectLiteralExpression(optNode)) {
      for (const prop of optNode.properties) {
        if (!ts.isPropertyAssignment(prop))
          rejectAnatomy(
            DIAGNOSTIC_CODES.anatomyTable,
            prop,
            'tableValidity requires static key-value state names.'
          );
        const key = staticPropertyName(prop.name);
        if (!key || Object.hasOwn(opts, key))
          rejectAnatomy(
            DIAGNOSTIC_CODES.anatomyTable,
            prop,
            'tableValidity requires five distinct static state names.'
          );
        opts[key] = env.staticName(
          prop.initializer,
          'producer/anatomy',
          prop.initializer,
          'tableValidity.' + key + ' must be static.'
        );
      }
    } else {
      const val = host.valueAt(comp, optNode, bound);
      if (!val || typeof val !== 'object' || Array.isArray(val))
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyTable,
          optNode,
          'tableValidity requires five static state names.'
        );
      Object.assign(opts, val);
    }
    if (
      Object.keys(opts).length !== fields.length ||
      Object.keys(opts).some((name) => !fields.includes(name as (typeof fields)[number]))
    )
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyTable,
        optNode,
        'tableValidity requires five static state names.'
      );
    const args = [env.text(fam.id)];
    for (const [index, field] of fields.entries()) {
      const name = (opts as Record<string, unknown>)[field];
      if (typeof name !== 'string' || !name)
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyTable,
          optNode,
          'tableValidity requires a static ' + field
        );
      const type = types[index];
      for (const role of index < 2 ? ['headerCell'] : ['headerCell', 'cell']) {
        const state = fam.roles.find((r) => r.name === role)?.states.find((s) => s.name === name);
        if (
          !state ||
          (type === 'data'
            ? lookupDataType(host.types, state.type)?.kind !== 'plain'
            : state.type !== type)
        )
          rejectAnatomy(
            DIAGNOSTIC_CODES.anatomyState,
            optNode,
            'tableValidity ' + field + ' must be a declared ' + type + ' state on ' + role + '.'
          );
      }
      args.push(env.text(name));
    }
    return capExpr(env, expr, 'anatomy', 'tableValidity', args, 'bool');
  }
  return lowerTableCellCall(env, expr, fam);
}

function lowerPartsMethodCall(
  env: BehaviorEnv,
  expr: ts.CallExpression,
  base: TypedExpr,
  dt: { family: string; role: string },
  method: string
): TypedExpr | undefined {
  const { host } = env;
  if (method === 'where' || method === 'indexOfState') {
    checkArguments(expr, 2);
    const state = env.namedState(dt, expr);
    const type = state.type ?? env.unknownState(expr, state.name);
    const val = lowerExpr(env, expr.arguments[1]!, type);
    return capExpr(
      env,
      expr,
      'anatomy',
      method,
      [base.expr, env.text(state.name), val.expr],
      method === 'where' ? base.type : 'number'
    );
  }
  if (method === 'whereIn') {
    checkArguments(expr, 2);
    const state = env.namedState(dt, expr);
    if (state.type !== 'text')
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyState,
        expr,
        `OrderedParts.whereIn requires a string state, got ${state.name}.`
      );
    const values = lowerExpr(env, expr.arguments[1]!);
    if (lookupDataType(host.types, values.type)?.kind !== 'text-list')
      fail('producer/type', expr, 'OrderedParts.whereIn requires a text list.');
    return capExpr(
      env,
      expr,
      'anatomy',
      'whereIn',
      [base.expr, env.text(state.name), values.expr],
      base.type
    );
  }
  if (method === 'values') {
    checkArguments(expr, 1);
    const state = env.namedState(dt, expr);
    if (state.type !== 'text')
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyState,
        expr,
        `OrderedParts.values requires a string state, got ${state.name}.`
      );
    return capExpr(
      env,
      expr,
      'anatomy',
      'values',
      [base.expr, env.text(state.name)],
      host.internTextList(host.spanOf(expr))
    );
  }
  if (method === 'record') {
    checkArguments(expr, 2);
    const key = env.namedState(dt, expr);
    const value = env.namedState(dt, expr, 1);
    if (
      key.type !== 'text' ||
      !value.type ||
      lookupDataType(host.types, value.type)?.kind !== 'plain'
    )
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyState,
        expr,
        `OrderedParts.record requires a string state and a data state, got ${key.name} and ${value.name}.`
      );
    return capExpr(
      env,
      expr,
      'anatomy',
      'record',
      [base.expr, env.text(key.name), env.text(value.name)],
      internPlainRecord(host, host.spanOf(expr))
    );
  }
  if (method === 'at') {
    checkArguments(expr, 1);
    const idx = lowerExpr(env, expr.arguments[0]!, 'number');
    return capExpr(
      env,
      expr,
      'anatomy',
      'at',
      [base.expr, idx.expr],
      host.internPart('part', dt.family, dt.role, expr)
    );
  }
  if (method === 'indexOfId') {
    checkArguments(expr, 1);
    const idExpr = lowerExpr(env, expr.arguments[0]!, 'text');
    return capExpr(env, expr, 'anatomy', 'indexOfId', [base.expr, idExpr.expr], 'number');
  }
  if (
    (method === 'step' || method === 'matchPrefix') &&
    (expr.arguments.length < 2 || expr.arguments.length > 3)
  )
    fail(
      'producer/anatomy',
      expr,
      `OrderedParts.${method} expects 2 or 3 arguments, received ${expr.arguments.length}.`
    );
  if (method === 'step') {
    const fromExpr = lowerExpr(env, expr.arguments[0]!, 'number');
    const deltaExpr = lowerExpr(env, expr.arguments[1]!, 'number');
    const wrapExpr = expr.arguments[2]
      ? lowerExpr(env, expr.arguments[2], 'bool').expr
      : host.litOf(false)!.expr;
    return capExpr(
      env,
      expr,
      'anatomy',
      'step',
      [base.expr, fromExpr.expr, deltaExpr.expr, wrapExpr],
      'number'
    );
  }
  if (method === 'matchPrefix') {
    const state = env.namedState(dt, expr);
    if (state.type !== 'text')
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyState,
        expr,
        `OrderedParts.matchPrefix requires a string state, got ${state.name}.`
      );
    const queryExpr = lowerExpr(env, expr.arguments[1]!, 'text');
    const fromExpr = expr.arguments[2]
      ? lowerExpr(env, expr.arguments[2], 'number').expr
      : host.litOf(0)!.expr;
    return capExpr(
      env,
      expr,
      'anatomy',
      'matchPrefix',
      [base.expr, env.text(state.name), queryExpr.expr, fromExpr],
      'number'
    );
  }
  return undefined;
}

function lowerCallExpr(
  env: BehaviorEnv,
  expr: ts.CallExpression,
  expected?: IR.ValueType
): TypedExpr {
  const { host, comp, deps, bound } = env;
  const builtIn = host.authName(expr.expression);
  if (builtIn === 'tw') {
    const evaluated = expr.arguments.map((node) => ({ node, ...lowerExpr(env, node, 'text') }));
    const result: IR.Expr = {
      kind: 'lit',
      value: {
        kind: 'tokens',
        values: twTokens(
          expr.arguments.map(
            (node) =>
              host.staticString(node) ??
              fail('producer/static', expr, 'Style tokens are not known at compile time.')
          )
        ),
      },
    };
    return evaluated.every((value) => value.expr.kind === 'lit')
      ? env.typed(result, 'tokens')
      : env.evaluatedCall('tokens_value', 'tokensValue', expr, 'tokens', evaluated, () => result);
  }
  if (builtIn === 'equals') {
    checkArguments(expr, 2);
    const left = lowerExpr(env, expr.arguments[0]!),
      right = lowerExpr(env, expr.arguments[1]!, left.type);
    return env.typed(
      { kind: 'bin', op: 'eq', left: left.expr, right: right.expr, operandType: left.type },
      'bool'
    );
  }
  const member = calledMember(expr);
  if (member) {
    const recv = unwrap(member.expression),
      method = member.name.text;
    if (
      method === 'request' &&
      host.lookupHandle(comp, expr.expression, bound)?.kind === 'scroll-request'
    )
      fail('producer/scroll-request', expr, 'A compiled reveal must discard the request outcome.');
    if (method === 'read' && isActionContext(env, recv)) {
      checkArguments(expr, 1);
      const { kind, binding } = contextLocation(env, expr.arguments[0]!);
      deps.add(binding.id);
      return env.typed({ kind, id: binding.id }, binding.type);
    }
    const recvHandle = host.lookupHandle(comp, recv, bound);
    if (recvHandle?.kind === 'presence-view' && method === 'owner')
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-owner',
        expr,
        'presence.owner is not portable to compiled targets.'
      );
    if (recvHandle?.kind === 'presence-owner')
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-owner',
        expr,
        `presence.owner.${method} is not portable to compiled targets.`
      );
    if (recvHandle?.kind === 'overlay-view') {
      if (method === 'isOpen') checkArguments(expr, 0);
      else if (method === 'openOverlay' || method === 'close' || method === 'toggle')
        checkArguments(expr, 0, 1);
      else fail('producer/call', expr, `Unsupported overlay view method ${method}.`);
      return capExpr(
        env,
        expr,
        'overlay',
        method,
        expr.arguments.map((a) => lowerExpr(env, a, 'text').expr),
        method === 'isOpen' ? 'bool' : 'unit'
      );
    }
    if (recvHandle?.kind === 'focus-scope-view') {
      if (method === 'isActive') checkArguments(expr, 0);
      else if (method === 'configure') checkArguments(expr, 1);
      else if (method === 'activate' || method === 'deactivate') checkArguments(expr, 0, 1);
      else if (ROVING_MOVES.includes(method)) checkArguments(expr, 0);
      else fail('producer/call', expr, `Unsupported focus scope view method ${method}.`);
      return capExpr(
        env,
        expr,
        'focusScope',
        method,
        expr.arguments.map((a) => lowerScopeOptionsArg(env, a)),
        method === 'isActive' ? 'bool' : 'unit'
      );
    }
    if (host.authName(recv) === 'data' && method === 'admit') {
      checkArguments(expr, 2);
      const shape = staticDataShape(host, expr.arguments[1]!);
      const input = lowerExpr(env, expr.arguments[0]!);
      return capExpr(
        env,
        expr,
        'data',
        'admit',
        [input.expr, host.litOf(shape)!.expr],
        internAdmission(host, shape, host.spanOf(expr))
      );
    }
    if (host.authName(recv) === 'data' && method === 'of') {
      checkArguments(expr, 1);
      const plain = internPlain(host, host.spanOf(expr));
      const given = unwrap(expr.arguments[0]!);
      const value = given.kind === ts.SyntaxKind.NullKeyword ? undefined : lowerExpr(env, given);
      if (value?.type === plain) return value;
      return env.typed(
        {
          kind: 'capOp',
          cap: 'data',
          op: value ? 'of' : 'none',
          type: plain,
          args: value ? [value.expr] : [],
          source: host.spanOf(expr),
        },
        plain
      );
    }
    if (host.authName(recv) === 'data' && Object.hasOwn(PLAIN_OPERATIONS, method)) {
      checkArguments(expr, 1);
      const value = lowerExpr(env, expr.arguments[0]!);
      const gives = PLAIN_OPERATIONS[method as keyof typeof PLAIN_OPERATIONS];
      return capExpr(env, expr, 'data', method, [value.expr], gives);
    }
    if (host.authName(recv) === 'date' && method === 'format') {
      checkArguments(expr, 3);
      const args = expr.arguments.map(
        (arg, i) => lowerExpr(env, arg, i < 2 ? 'text' : undefined).expr
      );
      return capExpr(env, expr, 'date', method, args, 'text');
    }
    if (host.authName(recv) === 'number' && Object.hasOwn(NUMBER_OPERATIONS, method)) {
      const { takes, gives } = NUMBER_OPERATIONS[method as keyof typeof NUMBER_OPERATIONS];
      checkArguments(expr, takes.length + 1);
      const args = expr.arguments.map((arg, i) => lowerExpr(env, arg, takes[i]).expr);
      return capExpr(env, expr, 'number', method, args, gives);
    }
    if (host.authName(recv) === 'text') {
      if (
        method === 'lowercase' ||
        method === 'fold' ||
        method === 'contains' ||
        method === 'trim' ||
        method === 'keep' ||
        method === 'utf16Length' ||
        method === 'sliceUtf16' ||
        method === 'fromNumber'
      ) {
        checkArguments(
          expr,
          method === 'contains' || method === 'keep' ? 2 : method === 'sliceUtf16' ? 3 : 1
        );
        const args = expr.arguments.map(
          (arg, index) =>
            lowerExpr(
              env,
              arg,
              method === 'fromNumber' || (method === 'sliceUtf16' && index > 0) ? 'number' : 'text'
            ).expr
        );
        return capExpr(
          env,
          expr,
          'text',
          method,
          args,
          method === 'contains' ? 'bool' : method === 'utf16Length' ? 'number' : 'text'
        );
      }
    }
    if (host.authName(recv) === 'list') {
      const operation = Object.hasOwn(LIST_OPERATIONS, method) && LIST_OPERATIONS[method];
      if (operation) {
        checkArguments(expr, operation.args.length);
        const values = lowerExpr(env, expr.arguments[0]!);
        const item = listItemType(operation, lookupDataType(host.types, values.type));
        if (!item)
          fail(
            'producer/type',
            expr,
            `List operation ${method} requires a ${operation.lists === 'items' ? 'text or number' : operation.lists} list.`
          );
        const args = expr.arguments.map((argument, index) => {
          if (index === 0) return values.expr;
          const kind = operation.args[index]!;
          const value = lowerExpr(
            env,
            argument,
            kind === 'list' ? values.type : kind === 'item' ? item : 'number'
          );
          if (kind === 'list' && value.type !== values.type)
            fail('producer/type', expr, `List operation ${method} requires lists of one type.`);
          return value.expr;
        });
        const { gives } = operation;
        return capExpr(
          env,
          expr,
          'list',
          method,
          args,
          gives === 'list' ? values.type : gives === 'item' ? item : gives
        );
      }
    }
    const anat =
      ts.isPropertyAccessExpression(recv) && recv.name.text === 'order'
        ? unwrap(recv.expression)
        : undefined;
    const anatRoot =
      anat && ts.isPropertyAccessExpression(anat) && anat.name.text === 'anatomy'
        ? unwrap(anat.expression)
        : undefined;
    if (env.isCtx(anatRoot)) return lowerAnatomyOrderCall(env, expr, method);
    if (env.isCtx(recv)) {
      if (method === 'get') {
        checkArguments(expr, 1);
        const handle = host.lookupHandle(comp, expr.arguments[0]!, bound);
        if (handle) {
          if (reads(handle)) {
            deps.add(handle.id);
            return env.typed({ kind: handle.kind, id: handle.id }, handle.type);
          }
        }
      }
      if (method === 'isCurrentView') {
        checkArguments(expr, 0);
        env.effectful(expr);
        return capExpr(env, expr, 'view', 'isCurrent', [], 'bool');
      }
      if (method === 'now') {
        checkArguments(expr, 0);
        env.effectful(expr);
        return capExpr(env, expr, 'clock', 'now', [], 'number');
      }
    }
    if (!env.isCtx(recv)) {
      const base = lowerExpr(env, recv),
        dt = lookupDataType(host.types, base.type);
      if (dt?.kind === 'parts') {
        const res = lowerPartsMethodCall(env, expr, base, dt, method);
        if (res) return res;
      }
      if (dt?.kind === 'part' && method === 'id') {
        checkArguments(expr, 0);
        return capExpr(env, expr, 'anatomy', 'partId', [base.expr], 'text');
      }
      if (dt?.kind === 'part' && method === 'get') {
        checkArguments(expr, 1);
        const state = env.namedState(dt, expr);
        return capExpr(
          env,
          expr,
          'anatomy',
          'get',
          [base.expr, env.text(state.name)],
          state.type ?? env.unknownState(expr, state.name)
        );
      }
    }
  }
  const callHandle = host.lookupHandle(comp, expr.expression, bound);
  if (callHandle?.kind === 'sub-cancel') env.cancel(expr);
  if (callHandle?.kind === 'scroll-request')
    fail('producer/scroll-request', expr, 'A compiled reveal must discard the request outcome.');
  const fn = host.calleeOf(expr),
    rt = expected ?? host.exprType(expr);
  const helper = fn && env.lowerHelperCall(expr, fn, rt, 'pure');
  if (helper) return env.typed({ kind: 'call', fn: helper.fn, args: helper.args }, rt);
  fail('producer/call', expr, `Unsupported call ${expr.getText()}.`);
}

/** Focus-scope options carry optional literal fields; lower them without demanding a declared record type. */
export function lowerScopeOptionsArg(env: BehaviorEnv, raw: ts.Expression): IR.Expr {
  const arg = unwrap(raw);
  if (!ts.isObjectLiteralExpression(arg)) return lowerExpr(env, raw).expr;
  const { host } = env;
  const span = host.spanOf(arg);
  const fields: IR.DataField[] = [];
  const values: { name: string; value: IR.Expr }[] = [];
  for (const prop of arg.properties) {
    if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop))
      return lowerExpr(env, raw).expr;
    const name = host.keyOf(prop.name);
    if (name === undefined) return lowerExpr(env, raw).expr;
    const valueNode = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name;
    const value = unwrap(valueNode);
    if (ts.isIdentifier(value) && value.text === 'undefined') continue;
    const lowered = lowerExpr(env, valueNode);
    const at = fields.findIndex((field) => field.name === name);
    if (at >= 0) {
      fields.splice(at, 1);
      values.splice(at, 1);
    }
    fields.push({ name, type: lowered.type, source: span });
    values.push({ name, value: lowered.expr });
  }
  const record = host.internRecord(fields, span);
  return env.typed({ kind: 'record', type: record, fields: values }, record).expr;
}

/** Lower `raw`. Where TypeScript knows that a nullable value is not null, it is read as such. */
export function lowerExpr(
  env: BehaviorEnv,
  raw: ts.Expression,
  expected?: IR.ValueType
): TypedExpr {
  const lowered = lowerPlain(env, raw, expected);
  const expr = unwrap(raw);
  if (!ts.isIdentifier(expr) && !ts.isPropertyAccessExpression(expr)) return lowered;
  const data = lookupDataType(env.host.types, lowered.type);
  if (data?.kind !== 'nullable' || admitsNull(env.host.typeOf(expr))) return lowered;
  return env.typed(
    { kind: 'field', value: lowered.expr, field: 'value', nullable: true },
    data.value
  );
}

const admitsNull = (type: ts.Type): boolean =>
  (type.isUnion() ? type.types : [type]).some((t) => Boolean(t.flags & (TF.Null | TF.Any)));

function lowerPlain(env: BehaviorEnv, raw: ts.Expression, expected?: IR.ValueType): TypedExpr {
  const { host, comp, locals, bound } = env;
  const expr = unwrap(raw);
  const lowerStatic = (v: Extract<StaticVal, { kind: 'expr' }>, exp?: IR.ValueType) =>
    host.withEnv(v.env, () => lowerExpr(env, v.node, exp));

  const expectedData = expected && lookupDataType(host.types, expected);
  if (expectedData?.kind === 'nullable') {
    if (expr.kind === SK.NullKeyword)
      return env.typed(
        {
          kind: 'capOp',
          cap: 'value',
          op: 'null',
          args: [],
          type: expected as IR.DataRef,
          source: host.spanOf(expr),
        },
        expected!
      );
    if (ts.isObjectLiteralExpression(expr))
      return lowerObjectLiteralExpr(env, expr, expectedData.value);
  }
  if (expr.kind === SK.TrueKeyword || expr.kind === SK.FalseKeyword)
    return host.litOf(expr.kind === SK.TrueKeyword)!;
  if (ts.isNumericLiteral(expr)) return host.litOf(Number(expr.text))!;
  if (ts.isStringLiteralLike(expr)) return host.litOf(expr.text, expected)!;
  if (ts.isPrefixUnaryExpression(expr)) {
    if (expr.operator === SK.ExclamationToken)
      return env.typed(
        { kind: 'unary', op: 'not', value: lowerExpr(env, expr.operand, 'bool').expr },
        'bool'
      );
    if (expr.operator === SK.MinusToken) {
      const num = readNumber(expr);
      return num !== undefined
        ? host.litOf(num)!
        : env.typed(
            { kind: 'unary', op: 'neg', value: lowerExpr(env, expr.operand, 'number').expr },
            'number'
          );
    }
    if (expr.operator === SK.PlusToken) return lowerExpr(env, expr.operand, 'number');
  }
  if (ts.isIdentifier(expr)) {
    const sym = host.symOf(expr);
    if (sym) {
      const local = locals.get(sym);
      if (local)
        return env.typed({ kind: local.provider ? 'state' : 'ref', id: local.id }, local.type);
      const lit = host.litOf(host.valueAt(comp, expr, bound), expected);
      if (lit) return lit;
      const sv = host.staticEnv.get(sym);
      if (sv?.kind === 'value')
        return (
          host.litOf(sv.value, expected) ??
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
        return lowerExpr(env, decl.initializer, expected);
    }
    if (
      (sym?.name === 'NaN' || sym?.name === 'Infinity') &&
      isCanonicalTsPath(sym.valueDeclaration?.getSourceFile().fileName ?? '', PRELUDE_PATH)
    )
      return host.litOf(sym.name === 'NaN' ? NaN : Infinity)!;
    if (expr.text === 'undefined' && expected === 'unit')
      return env.typed({ kind: 'lit', value: { kind: 'unit' } }, 'unit');
    fail('producer/identifier', expr, `Unresolved ${expr.text}.`);
  }
  if (ts.isBinaryExpression(expr)) {
    if (expr.operatorToken.kind === SK.QuestionQuestionToken) {
      const left = lowerExpr(env, expr.left);
      const data = lookupDataType(host.types, left.type);
      const result = data?.kind === 'nullable' ? data.value : left.type;
      const right = lowerExpr(env, expr.right, result);
      return capExpr(env, expr, 'value', 'coalesce', [left.expr, right.expr], result);
    }
    const op =
      BIN_OPS[expr.operatorToken.kind] ??
      fail('producer/expr', expr, 'Unsupported binary operator.');
    const lhs = unwrap(expr.left);
    const rhs = unwrap(expr.right);
    const checkingAdmission =
      ts.isTypeOfExpression(lhs) &&
      ts.isStringLiteralLike(rhs) &&
      rhs.text === 'undefined' &&
      (expr.operatorToken.kind === SK.EqualsEqualsEqualsToken ||
        expr.operatorToken.kind === SK.ExclamationEqualsEqualsToken);
    if (checkingAdmission) {
      const result = lowerExpr(env, lhs.expression);
      if (lookupDataType(host.types, result.type)?.kind !== 'admission')
        fail('producer/expr', lhs, 'Expected a data.admit result for an undefined check.');
      const ok = capExpr(env, expr, 'data', 'accepted', [result.expr], 'bool');
      return op === 'neq' ? ok : env.typed({ kind: 'unary', op: 'not', value: ok.expr }, 'bool');
    }
    if ((op === 'eq' || op === 'neq') && [lhs, rhs].some((x) => x.kind === SK.NullKeyword)) {
      const value = lowerExpr(env, lhs.kind === SK.NullKeyword ? rhs : lhs);
      if (lookupDataType(host.types, value.type)?.kind !== 'nullable')
        fail('producer/expr', expr, 'Only a value that may be null is compared with null.');
      const there = env.typed({ kind: 'hasValue', value: value.expr, nullable: true }, 'bool');
      return op === 'neq'
        ? there
        : env.typed({ kind: 'unary', op: 'not', value: there.expr }, 'bool');
    }
    const left = lowerExpr(env, expr.left);
    const right = lowerExpr(env, expr.right);
    const fop: IR.BinOp =
      op === 'add' && (left.type === 'text' || right.type === 'text') ? 'concat' : op;
    return env.typed(
      {
        kind: 'bin',
        op: fop,
        left: left.expr,
        right: right.expr,
        ...(op === 'eq' || op === 'neq' ? { operandType: left.type } : {}),
      },
      /^(eq|neq|lt|lte|gt|gte|and|or)$/.test(fop) ? 'bool' : fop === 'concat' ? 'text' : 'number'
    );
  }
  if (ts.isConditionalExpression(expr)) {
    const test = lowerExpr(env, expr.condition, 'bool'),
      tVal = lowerExpr(env, expr.whenTrue, expected),
      fVal = lowerExpr(env, expr.whenFalse, expected ?? tVal.type);
    return env.typed(
      { kind: 'cond', test: test.expr, then: tVal.expr, else: fVal.expr },
      expected ?? tVal.type
    );
  }
  if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) {
    let root = unwrap(expr.expression);
    while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root))
      root = unwrap(root.expression);
    // Runtime locals already hold the evaluated object. A static projection would read its initializer again.
    if (ts.isIdentifier(root) && !locals.has(host.symOf(root)!)) {
      env.requireStableRead(expr);
      const lit = host.litOf(host.valueAt(comp, expr, bound), expected);
      if (lit) return lit;
      const stv = host.evalStatic(expr, host.staticEnv);
      if (stv?.kind === 'value')
        return (
          host.litOf(stv.value, expected) ??
          fail('producer/value', expr, 'The compiler cannot lower this captured value.')
        );
      if (stv?.kind === 'expr' && stv.node !== expr) return lowerStatic(stv, expected);
    }
    if (ts.isElementAccessExpression(expr))
      fail('producer/element-access', expr, 'Only statically indexed arrays are supported.');
    const base = lowerExpr(env, expr.expression),
      dt = lookupDataType(host.types, base.type);
    if (expr.name.text === 'length') {
      if (dt?.kind === 'parts')
        return capExpr(env, expr, 'anatomy', 'length', [base.expr], 'number');
      if (dt?.kind === 'text-list' || dt?.kind === 'number-list')
        return capExpr(env, expr, 'list', 'length', [base.expr], 'number');
    }
    if (env.isDisc(dt, expr.name.text))
      return env.typed({ kind: 'tag', value: base.expr, discriminant: expr.name.text }, 'text');
    return env.typed(
      { kind: 'field', value: base.expr, field: expr.name.text },
      (dt?.kind === 'record'
        ? dt.fields.find((f) => f.name === expr.name.text)?.type
        : dt?.kind === 'presence' && lookupDataType(host.types, dt.value)?.kind === 'nullable'
          ? dt.value
          : undefined) ?? host.exprType(expr, expected)
    );
  }
  if (ts.isObjectLiteralExpression(expr)) return lowerObjectLiteralExpr(env, expr, expected);
  if (ts.isArrayLiteralExpression(expr)) {
    const expectedKind = expected ? lookupDataType(host.types, expected)?.kind : undefined;
    let isNumberList = expectedKind === 'number-list';
    if (!isNumberList && expectedKind !== 'text-list') {
      const array = host.typeOf(expr);
      const element = host.checker.isArrayType(array)
        ? host.checker.getTypeArguments(array as ts.TypeReference)[0]
        : undefined;
      isNumberList =
        (element !== undefined && Boolean(element.flags & TF.NumberLike)) ||
        (expr.elements.length > 0 && Boolean(host.typeOf(expr.elements[0]!).flags & TF.NumberLike));
    }
    const type = isNumberList
      ? host.internNumberList(host.spanOf(expr))
      : host.internTextList(host.spanOf(expr));
    const itemType = isNumberList ? 'number' : 'text';
    return env.typed(
      {
        kind: 'list',
        items: expr.elements.map((x) => lowerExpr(env, x as ts.Expression, itemType).expr),
        type,
      },
      type
    );
  }
  if (ts.isCallExpression(expr)) return lowerCallExpr(env, expr, expected);
  fail('producer/expr', expr, `Unsupported expression ${SK[expr.kind]}.`);
}
