/**
 * Behavior, statement, helper-call, await, and read-projection lowering for the HIR producer.
 */
import ts from 'typescript';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { contextLocation, isActionContext } from './action-context.ts';
import { isAuthHandle, unwrap } from '../frontend.ts';
import {
  alignmentFields,
  alignmentConstraints,
  alignmentSize,
  lookupDataType,
  SCROLL_COMMANDS,
} from '../ir.ts';
import type * as IR from '../ir.ts';
import {
  BIN_OPS,
  ROVING_MOVES,
  SK,
  TF,
  bindCallArguments,
  calledMember,
  checkArguments,
  fail,
  paramsOf,
  readBool,
  readNumber,
  readString,
  reads,
  rejectAnatomy,
  rejectSource,
  scalarOf,
  type BehaviorOptions,
  type BehaviorSource,
  type CompBuilder,
  type HandleValue,
  type ProducerHost,
  type StaticVal,
} from './context.ts';
import {
  lowerExpr,
  lowerScopeOptionsArg,
  type BehaviorEnv,
  type LocalBinding,
  type TypedExpr,
} from './behavior-expr.ts';

interface Discriminant {
  srcId: string;
  srcType: IR.ValueType;
  disc: string;
}

function lowerHelperCallImpl(
  env: BehaviorEnv,
  callExpr: ts.CallExpression,
  callee: Extract<StaticVal, { kind: 'fn' }>,
  rt: IR.ValueType,
  helperPhase: IR.Behavior['phase']
): { fn: string; args: IR.Expr[] } | undefined {
  const { host, comp, bound } = env;
  const sigDecl = callee.decl;
  if (sigDecl.modifiers?.some((m) => m.kind === SK.AsyncKeyword)) return undefined;
  env.requireStableRead(callExpr.expression);
  const fnLabel =
    sigDecl.name?.getText() ??
    (ts.isVariableDeclaration(sigDecl.parent) && ts.isIdentifier(sigDecl.parent.name)
      ? sigDecl.parent.name.text
      : 'helper');
  const parameters = paramsOf(sigDecl);
  // A scalar literal reads no bindings and cannot throw. Never move an
  // arbitrary initializer out of the callee's parameter environment.
  const argumentFor = (p: ts.ParameterDeclaration, supplied?: ts.Expression) => {
    const initial = p.initializer;
    if (!initial && !(p.questionToken && needsSpec)) return supplied;
    if (supplied) {
      const arg = unwrap(supplied);
      if (ts.isVoidExpression(arg)) {
        if (!host.nil(arg))
          fail('producer/void', arg, 'Folding void here would discard evaluation of its operand.');
      } else {
        const sym = ts.isIdentifier(arg) && host.symOf(arg);
        if (!sym || !host.checker.isUndefinedSymbol(sym)) return supplied;
      }
    }
    if (!initial) return undefined;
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
  const lowerDefault = (p: ts.ParameterDeclaration, initial: ts.Expression) => {
    // A projected default reaches the callee as a call, so the literal's
    // singleton domain must survive in the projection's return type.
    const domain = readString(initial) !== undefined ? host.typeOf(p) : undefined;
    const expected = domain?.isStringLiteral() ? host.lowerType(domain, p) : undefined;
    return lowerExpr(env, initial, expected);
  };
  const needsSpec =
    parameters.some((p) => {
      const type = host.typeOf(p);
      return host.authContext(type) || isAuthHandle(type, host.checker);
    }) ||
    callExpr.arguments.some(
      (arg) => env.isCtx(unwrap(arg)) || host.lookupHandle(comp, arg, bound) !== undefined
    );
  // The helper also reads what its own closure captured, such as a handle of setup.
  const own = callee.value ?? host.valueAt(comp, callExpr.expression, bound);
  const outer = new Map(bound);
  if (own) host.bindCaptures(own, callExpr, outer);
  const args: IR.Expr[] = [];
  const subCtx = needsSpec ? new Set<ts.Symbol>() : undefined;
  const argTypes: IR.ValueType[] | undefined = needsSpec ? [] : undefined;
  const bind = (p: ts.ParameterDeclaration, supplied?: ts.Expression) => {
    const arg = argumentFor(p, supplied);
    let declaredDomain: IR.ValueType | undefined;
    let operandHint: IR.ValueType | undefined;
    if (subCtx && ts.isIdentifier(p.name)) {
      const ps = host.symOf(p.name)!,
        type = host.typeOf(p);
      const contextType = host.authContext(type);
      const contextValue = arg !== undefined && env.isCtx(unwrap(arg));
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
      if (!arg) {
        // A missing optional still occupies its slot before later defaults or rest.
        if (p.questionToken) {
          args.push({ kind: 'lit', value: { kind: 'unit' } });
          argTypes?.push('unit');
        }
        return;
      }
      const h = host.lookupHandle(comp, arg, bound);
      if (h && isAuthHandle(type, host.checker)) {
        outer.set(ps, h);
        return;
      }
      // Check the whole declaration, including payloads of unselected union arms.
      const objectUnion =
        type.isUnion() && type.types.every((part) => part.flags & (TF.Object | TF.Intersection));
      if (
        type.flags & (TF.StringLiteral | TF.NumberLiteral | TF.BooleanLiteral) ||
        objectUnion ||
        (type.isUnion() && type.types.every((part) => part.isNumberLiteral()))
      ) {
        declaredDomain = host.lowerType(type, p);
        // Supply the union to each constructed arm, but let a computed undefined
        // retain its own result type so it still selects the parameter default.
        if (
          objectUnion
            ? !(host.typeOf(unwrap(arg)).flags & (TF.Undefined | TF.Void))
            : host.typeOf(arg).isStringLiteral()
        )
          operandHint = declaredDomain;
      }
    }
    if (!arg) return;
    let value = arg === p.initializer ? lowerDefault(p, arg) : lowerExpr(env, arg, operandHint);
    // A computed undefined selects the same default as an omitted argument.
    // Keep its computation in the original argument slot, before the rest tail.
    if (p.initializer && value.type === 'unit') {
      const fallback = lowerDefault(p, argumentFor(p)!);
      value =
        value.expr.kind === 'lit' || value.expr.kind === 'ref'
          ? fallback
          : env.evaluatedCall(
              'default_value',
              'defaultValue',
              arg,
              fallback.type,
              [{ node: arg, ...value }],
              () => fallback.expr
            );
    }
    args.push(value.expr);
    argTypes?.push(declaredDomain ?? value.type);
  };
  const lowerArguments = () => {
    const extra = bindCallArguments(parameters, callExpr.arguments, bind, (p, start) => {
      const type = host.lowerType(host.typeOf(p), p);
      const kind = lookupDataType(host.types, type)?.kind;
      if (kind !== 'number-list' && kind !== 'text-list')
        fail('producer/parameter-rest', p, 'A helper rest parameter needs a portable list type.');
      const item = kind === 'number-list' ? 'number' : 'text';
      const items: IR.Expr[] = [];
      for (let i = start; i < callExpr.arguments.length; i++)
        items.push(lowerExpr(env, callExpr.arguments[i]!, item).expr);
      args.push({ kind: 'list', type, items });
      argTypes?.push(type);
    });
    if (needsSpec && extra < callExpr.arguments.length)
      fail(
        'producer/helper-arguments',
        callExpr.arguments[extra]!,
        'Specializing this helper would discard an extra argument. Bind its value before the call.'
      );
    // Keep surplus arguments visible to checked-IR arity validation.
    for (let i = extra; i < callExpr.arguments.length; i++)
      args.push(lowerExpr(env, callExpr.arguments[i]!).expr);
  };
  if (needsSpec) {
    lowerArguments();
    const specId = comp.nextId(`hlp_${fnLabel}`);
    const helper = host.lowerBehavior(comp, specId, fnLabel, helperPhase, sigDecl, rt, {
      ctxSyms: subCtx,
      bound: outer,
      argTypes,
      env: callee.env,
    });
    // Calls that bind the same handles give the same body. One of them is enough.
    if (helperPhase === 'pure') {
      const copies = comp.specialized.get(sigDecl) ?? new Map<string, IR.Behavior>();
      comp.specialized.set(sigDecl, copies);
      const text = specializedText(helper);
      const first = copies.get(text);
      if (first) {
        env.use(first);
        return { fn: first.binding.id, args };
      }
      copies.set(text, helper);
    }
    env.add(helper);
    return { fn: specId, args };
  }
  // Aliases share a closure, but a literal and its widened result need distinct bodies.
  // Publish each typed id before descending so a recursive call can refer back to it.
  const identity = helperPhase === 'pure' && typeof own === 'function' ? own : undefined;
  const variants = identity && comp.helperCache.get(identity);
  let helperId = variants?.get(rt);
  if (!helperId) {
    helperId = comp.nextId(`fn_${fnLabel}`);
    if (variants) variants.set(rt, helperId);
    else if (identity) comp.helperCache.set(identity, new Map([[rt, helperId]]));
    const helper = host.lowerBehavior(comp, helperId, fnLabel, helperPhase, sigDecl, rt, {
      bound: outer,
      env: callee.env,
    });
    env.add(helper);
  }
  lowerArguments();
  return { fn: helperId, args };
}

/** The text of a helper in which only the names of its own bindings and labels are left out. */
function specializedText(helper: IR.Behavior): string {
  const own = new Map<string, string>([[helper.binding.id, 'self']]);
  const bind = (id: string) => own.set(id, `own:${own.size}`);
  helper.params.forEach((param) => bind(param.id));
  JSON.stringify(helper.body, (key, value) => {
    if (key === 'binding' && typeof value?.id === 'string') bind(value.id);
    else if (value?.kind === 'scope') bind(value.label);
    return value;
  });
  return JSON.stringify(helper, (_, value) =>
    typeof value === 'string' ? (own.get(value) ?? value) : value
  );
}

function lowerAwait(env: BehaviorEnv, aw: ts.AwaitExpression, target?: ts.Identifier) {
  const { host, comp, bound } = env;
  const inner = unwrap(aw.expression);
  const member = ts.isCallExpression(inner) && calledMember(inner);
  if (
    !ts.isCallExpression(inner) ||
    !member ||
    member.name.text !== 'await' ||
    !env.isCtx(unwrap(member.expression))
  )
    fail('producer/await', aw, 'Expected task.await on an actual Context binding.');
  if (!inner.arguments.length)
    rejectSource(
      DIAGNOSTIC_CODES.operationArguments,
      'arguments',
      inner,
      'task.await needs a command.'
    );
  const ext = host.externOf(
    host.valueAt(comp, inner.arguments[0]!, bound),
    unwrap(inner.arguments[0]!)
  );
  checkArguments(inner, ext.params.length + 1);
  const args = inner.arguments.slice(1).map((a, i) => lowerExpr(env, a, ext.params[i]!.type).expr);
  const bid = target ? comp.nextId(`aw_${target.text}`) : '',
    binding = target
      ? { id: bid, name: target.text, type: ext.binding.type, source: host.spanOf(target) }
      : undefined;
  return {
    stmt: {
      kind: 'await',
      ...(binding ? { binding } : {}),
      extern: ext.binding.id,
      args,
      source: host.spanOf(aw),
    } as IR.Stmt,
    id: bid,
    type: ext.binding.type,
  };
}

/** Preserve literal metadata for static hosts. All other requests are evaluated once,
 * after the receiver, by the same segment machinery as ordinary part arguments. */
function focusRequest(env: BehaviorEnv, argument?: ts.Expression, forPart = false): IR.Expr[] {
  const { host, comp, bound } = env;
  if (!argument || host.nil(unwrap(argument))) return [];
  const arg = unwrap(argument);
  const literal =
    ts.isObjectLiteralExpression(arg) &&
    arg.properties.every(
      (p) =>
        ts.isPropertyAssignment(p) &&
        !ts.isComputedPropertyName(p.name) &&
        (readString(p.initializer) !== undefined ||
          readBool(p.initializer) !== undefined ||
          host.nil(unwrap(p.initializer)))
    );
  // A part call retains argument construction even when only the result is static.
  // This includes helpers returning a constant after reading a runtime argument.
  const folded = forPart ? host.evalStatic(arg, host.staticEnv) : undefined;
  const knownFields =
    folded?.kind === 'obj' &&
    !folded.partial &&
    [...folded.props.values()].every((v) => scalarOf(v) !== undefined || host.absent(v));
  if (literal || knownFields || host.refOf(comp, arg, bound)?.kind === 'value') {
    const o = host.known(argument, 'The focus request') as
      | { reason?: string; preventScroll?: boolean }
      | undefined;
    return o
      ? [env.text(JSON.stringify({ reason: o.reason, preventScroll: o.preventScroll }))]
      : [];
  }
  if (!ts.isObjectLiteralExpression(arg)) return [lowerExpr(env, argument).expr];
  // Project only request fields while retaining evaluation of computed and overwritten entries.
  const fields: IR.DataField[] = [];
  for (const prop of arg.properties) {
    if (ts.isSpreadAssignment(prop)) return [lowerExpr(env, argument).expr];
    const name = host.keyOf(prop.name);
    if ((name === 'reason' || name === 'preventScroll') && !fields.some((f) => f.name === name))
      fields.push({ name, type: name === 'reason' ? 'text' : 'bool', source: host.spanOf(prop) });
  }
  return [lowerExpr(env, arg, host.internRecord(fields, host.spanOf(arg))).expr];
}

/** Keep opaque leases out of ordinary data snapshots. The IR carries typed operands. */
function alignmentArguments(env: BehaviorEnv, node: ts.Expression): IR.Expr[] {
  if (unwrap(node).kind === SK.NullKeyword) return [];
  function fields(
    value: ts.Expression,
    names: readonly string[],
    optional: readonly string[] = []
  ) {
    const obj = unwrap(value);
    if (!ts.isObjectLiteralExpression(obj))
      fail('producer/positioning', value, 'Expected an inline target alignment object.');
    const result = new Map<string, ts.Expression>();
    for (const p of obj.properties) {
      if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p))
        fail('producer/positioning', p, 'Expected a target field.');
      const name = env.host.keyOf(p.name);
      if (!name || result.has(name) || (!names.includes(name) && !optional.includes(name)))
        fail('producer/positioning', p, 'Unexpected target field.');
      result.set(name, ts.isPropertyAssignment(p) ? p.initializer : p.name);
    }
    const get = (key: string) =>
      result.get(key) ?? fail('producer/positioning', obj, `Missing ${key}.`);
    return { get, optional: (key: string) => result.get(key) };
  }
  const request = fields(node, [...alignmentFields, 'constraints'], ['sizeMatch', 'inlineStart']);
  const constraints = fields(request.get('constraints'), alignmentConstraints);
  const values = [
    ...alignmentFields.map(request.get),
    ...alignmentConstraints.map(constraints.get),
  ];
  const size = request.optional('sizeMatch');
  const inline = request.optional('inlineStart');
  if (size) values.push(...alignmentSize.map(fields(size, alignmentSize).get));
  if (inline) values.push(inline);
  return values.map((value) => lowerExpr(env, value).expr);
}

/** First portable profile: an explicit vertical reveal statement. Keep the
 * opaque family and part lease as checked operands, never a plain record. */
function lowerScrollRequest(
  env: BehaviorEnv,
  call: ts.CallExpression,
  handle: Extract<HandleValue, { kind: 'scroll-request' }>,
  source: IR.SourceSpan
): IR.Stmt {
  const { host, comp, bound, phase } = env;
  const unavailable = (node: ts.Node, message: string): never =>
    fail('producer/scroll-request', node, message);
  if (phase !== 'action' || handle.cap.mode !== 'vertical')
    unavailable(call, 'Scroll reveal requires a declared vertical surface in an action.');
  env.effectful(call);
  checkArguments(call, 1);
  const arg = unwrap(call.arguments[0]!);
  if (!ts.isObjectLiteralExpression(arg))
    return unavailable(arg, 'Expected an inline vertical reveal request.');
  const fields = new Map<string, ts.Expression>();
  for (const field of arg.properties) {
    if (!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field))
      return unavailable(field, 'Expected a checked reveal field.');
    const key = host.keyOf(field.name);
    if (!key || fields.has(key) || !['kind', 'axis', 'family', 'part'].includes(key))
      return unavailable(field, 'Unexpected reveal field.');
    fields.set(key, ts.isPropertyAssignment(field) ? field.initializer : field.name);
  }
  const get = (name: string) => fields.get(name) ?? unavailable(arg, `Missing reveal ${name}.`);
  const kind = get('kind'),
    axis = get('axis');
  if (
    env.staticName(kind, 'producer/scroll-request', kind, 'Request kind must be static.') !==
      'reveal' ||
    env.staticName(axis, 'producer/scroll-request', axis, 'Request axis must be static.') !==
      'vertical'
  )
    unavailable(arg, 'Only an inline vertical reveal request is portable here.');
  const familyNode = get('family');
  const family = host.familyOf(host.valueAt(comp, familyNode, bound), familyNode);
  if (
    !comp.capabilities.some(
      (cap) =>
        cap.kind === 'anatomy' &&
        cap.meta?.family === family.id &&
        typeof cap.meta?.role === 'string'
    )
  )
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyScope,
      familyNode,
      'Scroll reveal requires the same-family anatomy owner.'
    );
  const partNode = get('part');
  const part = lowerExpr(env, partNode);
  const type = lookupDataType(host.types, part.type);
  if (type?.kind !== 'part' || type.family !== family.id)
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomyScope,
      partNode,
      'Scroll reveal requires a current typed part of its declared family.'
    );
  return {
    kind: 'call',
    fn: 'scroll.reveal',
    effect: 'cap',
    cap: 'scroll',
    op: 'reveal',
    args: [env.text(family.id), part.expr],
    source,
  };
}

function lowerCallStmt(
  env: BehaviorEnv,
  callExpr: ts.CallExpression,
  stmtNode: ts.Node
): IR.Stmt | undefined {
  const { host, comp, phase, bound } = env;
  const source = host.spanOf(stmtNode);
  const callee = unwrap(callExpr.expression);
  const lookup = ts.isCallExpression(callee) ? calledMember(callee) : undefined;
  const exposed =
    lookup?.name.text === 'getExpose' && ts.isCallExpression(callee) ? callee : undefined;
  const member = exposed ? lookup : calledMember(callExpr);
  if (member) {
    const recv = unwrap(member.expression),
      m = exposed ? 'call' : member.name.text;
    if (m === 'update' && isActionContext(env, recv)) {
      checkArguments(callExpr, 2);
      const { kind, binding } = contextLocation(env, callExpr.arguments[0]!);
      if (kind !== 'state')
        fail('producer/context', callExpr, 'Updating an ancestor provider requires host support.');
      const next = unwrap(callExpr.arguments[1]!);
      const update = (value: IR.Expr): IR.Stmt => ({
        kind: 'set',
        target: binding.id,
        value,
        source,
      });
      if (!ts.isArrowFunction(next) && !ts.isFunctionExpression(next))
        return update(lowerExpr(env, next, binding.type).expr);
      const [param, extra] = paramsOf(next);
      const body = ts.isBlock(next.body) ? next.body.statements[0] : next.body;
      const result = body && ts.isReturnStatement(body) ? body.expression : body;
      if (
        extra ||
        (param && (!ts.isIdentifier(param.name) || param.initializer || param.dotDotDotToken)) ||
        (ts.isBlock(next.body) && next.body.statements.length !== 1) ||
        !result ||
        !ts.isExpression(result)
      )
        fail('producer/context', next, 'The updater must return a single expression.');
      if (!param) return update(lowerExpr(env, result, binding.type).expr);
      const locals = new Map(env.locals);
      locals.set(host.symOf(param.name)!, { id: binding.id, type: binding.type, provider: true });
      env.deps.add(binding.id);
      return update(lowerExpr({ ...env, locals }, result, binding.type).expr);
    }
    const roving = host.lookupHandle(comp, recv, bound);
    if (roving?.kind === 'callbacks' && m === 'dispatch') {
      env.effectful(callExpr);
      checkArguments(callExpr, roving.payload.length + 1);
      if (!env.isCtx(unwrap(callExpr.arguments[0]!)))
        fail('producer/callbacks', callExpr, 'Dispatch requires the current action context.');
      return {
        kind: 'call',
        fn: roving.id,
        effect: 'invoke',
        args: callExpr.arguments
          .slice(1)
          .map((arg, index) => lowerExpr(env, arg, roving.payload[index]).expr),
        source,
      };
    }
    if (roving?.kind === 'focus-roving') {
      if (m !== 'configure' && !ROVING_MOVES.includes(m)) return undefined;
      checkArguments(callExpr, m === 'configure' ? 1 : 0);
      return {
        kind: 'call',
        fn: `focusRoving.${m}`,
        effect: 'cap',
        cap: 'focusRoving',
        op: m,
        args: callExpr.arguments.map((a) => lowerExpr(env, a).expr),
        source,
      };
    }
    const overlayView = host.lookupHandle(comp, recv, bound);
    if (overlayView?.kind === 'overlay-view') {
      if (!['openOverlay', 'close', 'toggle'].includes(m)) return undefined;
      checkArguments(callExpr, 0, 1);
      return {
        kind: 'call',
        fn: `overlay.${m}`,
        effect: 'cap',
        cap: 'overlay',
        op: m,
        args: callExpr.arguments.map((a) => lowerExpr(env, a, 'text').expr),
        source,
      };
    }
    const scopeView = host.lookupHandle(comp, recv, bound);
    if (scopeView?.kind === 'focus-scope-view') {
      if (m === 'configure') checkArguments(callExpr, 1);
      else if (m === 'activate' || m === 'deactivate') checkArguments(callExpr, 0, 1);
      else if (ROVING_MOVES.includes(m)) checkArguments(callExpr, 0);
      else return undefined;
      return {
        kind: 'call',
        fn: `focusScope.${m}`,
        effect: 'cap',
        cap: 'focusScope',
        op: m,
        args: callExpr.arguments.map((a) => lowerScopeOptionsArg(env, a)),
        source,
      };
    }
    const controlsView =
      ts.isPropertyAccessExpression(recv) && recv.name.text === 'controls'
        ? host.lookupHandle(comp, recv.expression, bound)
        : undefined;
    const presence: HandleValue | undefined =
      host.lookupHandle(comp, recv, bound) ??
      (controlsView?.kind === 'presence-view'
        ? { kind: 'presence-controls', cap: controlsView.cap }
        : undefined);
    if (presence?.kind === 'presence-controls') {
      if (!['enter', 'leave', 'complete'].includes(m)) return undefined;
      checkArguments(callExpr, 0);
      return {
        kind: 'call',
        fn: `presence.${m}`,
        effect: 'cap',
        cap: 'presence',
        op: m,
        args: [],
        source,
      };
    }
    if (presence?.kind === 'presence-view') {
      if (m === 'owner')
        rejectSource(
          DIAGNOSTIC_CODES.capabilityInput,
          'presence-owner',
          callExpr,
          'presence.owner is not portable to compiled targets.'
        );
      if (!['setPresent', 'configure', 'interrupt'].includes(m)) return undefined;
      checkArguments(callExpr, 1);
      const arg =
        m === 'setPresent'
          ? lowerExpr(env, callExpr.arguments[0]!, 'bool').expr
          : m === 'interrupt'
            ? lowerExpr(env, callExpr.arguments[0]!, 'text').expr
            : lowerExpr(env, callExpr.arguments[0]!).expr;
      return {
        kind: 'call',
        fn: `presence.${m}`,
        effect: 'cap',
        cap: 'presence',
        op: m,
        args: [arg],
        source,
      };
    }
    if (presence?.kind === 'presence-owner')
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-owner',
        callExpr,
        `presence.owner.${m} is not portable to compiled targets.`
      );
    if (env.isCtx(recv)) {
      if (m === 'targetAlignment') {
        checkArguments(callExpr, 1);
        return {
          kind: 'call',
          fn: 'positioning.targetAlignment',
          effect: 'cap',
          cap: 'positioning',
          op: m,
          args: alignmentArguments(env, callExpr.arguments[0]!),
          source,
        };
      }
      if (m === 'set' || m === 'emit') checkArguments(callExpr, 2);
      if (m === 'cancel') checkArguments(callExpr, 1);
      const h = callExpr.arguments[0] && host.lookupHandle(comp, callExpr.arguments[0], bound);
      if ((m === 'set' && h?.kind === 'state') || (m === 'emit' && h?.kind === 'event'))
        return {
          kind: m,
          target: h.id,
          value: lowerExpr(env, callExpr.arguments[1]!, h.type).expr,
          source,
        };
      if (m === 'start' && h?.kind === 'task')
        return {
          kind: 'call',
          fn: h.id,
          effect: 'start',
          args: callExpr.arguments.slice(1).map((a) => lowerExpr(env, a).expr),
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
        return {
          kind: 'call',
          fn: 'focus.focusSelf',
          effect: 'cap',
          cap: 'focus',
          op: 'focusSelf',
          args: focusRequest(env, callExpr.arguments[0]),
          source,
        };
      }
    } else if (m === 'call' || m === 'focusSelf' || m === 'request') {
      const request = m === 'request' && host.lookupHandle(comp, callExpr.expression, bound);
      if (request && request.kind === 'scroll-request')
        return lowerScrollRequest(env, callExpr, request, source);
      const base = lowerExpr(env, recv),
        dt = lookupDataType(host.types, base.type);
      if (dt?.kind === 'part') {
        if (m === 'focusSelf') {
          checkArguments(callExpr, 0, 1);
          const argument = callExpr.arguments[0];
          const request = focusRequest(env, argument, true);
          // Static metadata replaces the argument. Retain its construction after the receiver.
          // A dynamic record already has its own operand and must never be evaluated twice.
          const receiver =
            argument &&
            request[0]?.kind === 'lit' &&
            host.refOf(comp, argument, bound)?.kind !== 'value'
              ? env.evaluatedCall(
                  'focus_value',
                  'focusValue',
                  callExpr,
                  base.type,
                  [
                    { node: recv, ...base },
                    {
                      node: argument,
                      ...lowerExpr(
                        env,
                        argument,
                        ts.isObjectLiteralExpression(unwrap(argument))
                          ? host.internRecord([], host.spanOf(argument))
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
            args: [receiver, ...request],
            source,
          };
        }
        if (exposed) checkArguments(exposed, 1);
        const actName = env.staticName(
          (exposed ?? callExpr).arguments[0],
          'producer/anatomy',
          callExpr,
          'Anatomy action name must be known at compile time.'
        );
        const aSpec = env.roleOf(dt)?.actions.find((a) => a.name === actName);
        if (!aSpec || (aSpec.result !== undefined) !== (m === 'request'))
          rejectAnatomy(
            DIAGNOSTIC_CODES.anatomyCall,
            stmtNode,
            `Unknown action ${actName} on role ${dt.role}.`
          );
        const offset = exposed ? 0 : m === 'request' ? 2 : 1;
        if (callExpr.arguments.length - offset !== aSpec.params.length) {
          rejectAnatomy(
            DIAGNOSTIC_CODES.anatomyCall,
            stmtNode,
            `Action ${actName} expects ${aSpec.params.length} args.`
          );
        }
        const args = callExpr.arguments
          .slice(offset)
          .map((a, i) => lowerExpr(env, a, aSpec.params[i]).expr);
        if (m === 'request') {
          const callback = host.lookupHandle(comp, callExpr.arguments[1]!, bound);
          if (callback?.kind !== 'action')
            rejectAnatomy(
              DIAGNOSTIC_CODES.anatomyCall,
              stmtNode,
              'Anatomy request requires an action callback.'
            );
          return {
            kind: 'call',
            fn: callback.id,
            effect: 'cap',
            cap: 'anatomy',
            op: 'request',
            args: [base.expr, env.text(actName), ...args],
            source,
          };
        }
        return {
          kind: 'call',
          fn: 'anatomy.call',
          effect: 'cap',
          cap: 'anatomy',
          op: 'call',
          args: [base.expr, env.text(actName), ...args],
          source,
        };
      }
    }
  }
  const act = host.lookupHandle(comp, callExpr.expression, bound);
  if (act?.kind === 'sub-cancel') env.cancel(stmtNode);
  if (act?.kind === 'scroll-request') return lowerScrollRequest(env, callExpr, act, source);
  if (act?.kind === 'scroll-command') {
    const params = SCROLL_COMMANDS[act.op];
    env.effectful(callExpr);
    checkArguments(callExpr, params.length);
    return {
      kind: 'call',
      fn: `scroll.${act.op}`,
      effect: 'cap',
      cap: 'scroll',
      op: act.op,
      args: params.map((type, index) => lowerExpr(env, callExpr.arguments[index]!, type).expr),
      source,
    };
  }
  if (act?.kind === 'action')
    return {
      kind: 'call',
      fn: act.id,
      effect: 'invoke',
      args: callExpr.arguments.map((a) => lowerExpr(env, a).expr),
      source,
    };
  if (phase === 'action' || phase === 'task') {
    const fn = host.calleeOf(callExpr),
      helper = fn && env.lowerHelperCall(callExpr, fn, 'unit', 'action');
    if (helper) return { kind: 'call', fn: helper.fn, effect: 'invoke', args: helper.args, source };
  }
  return undefined;
}

function discOf(env: BehaviorEnv, expr: ts.Expression): Discriminant | undefined {
  const inner = unwrap(expr);
  if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(unwrap(inner.expression))) {
    const local = env.locals.get(env.host.symOf(unwrap(inner.expression))!),
      dt = local && lookupDataType(env.host.types, local.type);
    if (local && env.isDisc(dt, inner.name.text))
      return { srcId: local.id, srcType: local.type, disc: inner.name.text };
  }
  return ts.isIdentifier(inner) ? env.locals.get(env.host.symOf(inner)!)?.discAlias : undefined;
}

function matchedType(env: BehaviorEnv, disc: Discriminant) {
  return lookupDataType(env.host.types, disc.srcType) as Extract<
    IR.DataType,
    { kind: 'presence' | 'tagged' }
  >;
}

/** Every tag the discriminant can have. */
function tagsOf(env: BehaviorEnv, disc: Discriminant): string[] {
  const type = matchedType(env, disc);
  return type.kind === 'presence' ? ['present', 'omitted'] : type.cases.map((arm) => arm.tag);
}

function lowerMatch(
  env: BehaviorEnv,
  disc: Discriminant,
  at: ts.Statement,
  bodyOf: (tag: string) => IR.Stmt[]
): IR.Stmt {
  return {
    kind: 'match',
    mode: matchedType(env, disc).kind,
    discriminant: disc.disc,
    value: { kind: 'ref', id: disc.srcId },
    cases: tagsOf(env, disc).map((tag) => ({ tag, body: bodyOf(tag) })),
    source: env.host.spanOf(at),
  };
}

function lowerSwitchStmt(
  env: BehaviorEnv,
  stmt: ts.SwitchStatement,
  retType: IR.ValueType
): IR.Stmt[] {
  const { host, comp, locals } = env;
  const clauses = [...stmt.caseBlock.clauses];
  const tags = new Map(
    clauses.map((clause) => [
      clause,
      ts.isCaseClause(clause)
        ? env.staticName(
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
      return lowerStmts(env, clause ? clauseBodies.get(clause)! : [], retType);
    } finally {
      locals.clear();
      before.forEach((value, key) => locals.set(key, value));
    }
  };
  const fallback = clauses.find(ts.isDefaultClause);
  const disc = discOf(env, stmt.expression);
  if (disc) {
    const known = tagsOf(env, disc);
    for (const tag of tags.values())
      if (tag !== undefined && !known.includes(tag))
        fail('producer/switch', stmt, `Unknown switch case ${tag} for this discriminant.`);
    return [
      lowerMatch(env, disc, stmt, (tag) =>
        lowerCase(clauses.find((clause) => tags.get(clause) === tag) ?? fallback)
      ),
    ];
  }
  if (host.staticString(stmt.expression) === undefined)
    fail('producer/switch', stmt, 'Switch requires a tagged discriminant or a static string.');
  const selected = comp.nextId('switchValue');
  const out: IR.Stmt[] = [
    {
      kind: 'let',
      binding: {
        id: selected,
        name: 'switchValue',
        type: 'text',
        source: host.spanOf(stmt.expression),
      },
      value: lowerExpr(env, stmt.expression, 'text').expr,
      source: host.spanOf(stmt),
    },
  ];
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
          right: env.text(tags.get(clause)!),
        },
        then: lowerCase(clause),
        else: lowered,
        source: host.spanOf(stmt),
      },
    ];
  out.push(...lowered);
  return out;
}

function lowerStmts(
  env: BehaviorEnv,
  stmts: readonly ts.Statement[],
  retType: IR.ValueType
): IR.Stmt[] {
  const { host, comp, locals, ctxSyms } = env;
  const out: IR.Stmt[] = [];
  for (const stmt of stmts) {
    if (ts.isVariableStatement(stmt)) {
      if (!(stmt.declarationList.flags & ts.NodeFlags.Const))
        fail('producer/mutable-local', stmt, 'Mutable local unsupported.');
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer)
          fail('producer/decl', decl, 'Expected const initializer.');
        const init = unwrap(decl.initializer);
        if (env.isCtx(init)) {
          ctxSyms.add(host.symOf(decl.name)!);
          continue;
        }
        if (ts.isAwaitExpression(init)) {
          const aw = lowerAwait(env, init, decl.name);
          out.push(aw.stmt);
          locals.set(host.symOf(decl.name)!, { id: aw.id, type: aw.type });
          continue;
        }
        const dt = decl.type
            ? host.lowerType(host.checker.getTypeFromTypeNode(decl.type), decl)
            : undefined,
          val = lowerExpr(env, init, dt),
          bid = comp.nextId(`v_${decl.name.text}`);
        locals.set(host.symOf(decl.name)!, {
          id: bid,
          type: dt ?? val.type,
          discAlias: discOf(env, init),
        });
        out.push({
          kind: 'let',
          binding: {
            id: bid,
            name: decl.name.text,
            type: dt ?? val.type,
            source: host.spanOf(decl),
          },
          value: val.expr,
          source: host.spanOf(stmt),
        });
      }
    } else if (ts.isReturnStatement(stmt)) {
      out.push({
        kind: 'return',
        ...(stmt.expression ? { value: lowerExpr(env, stmt.expression, retType).expr } : {}),
        source: host.spanOf(stmt),
      });
    } else if (ts.isIfStatement(stmt)) {
      const cond = unwrap(stmt.expression),
        stmtsOf = (s?: ts.Statement) => (!s ? [] : ts.isBlock(s) ? [...s.statements] : [s]),
        thenS = stmtsOf(stmt.thenStatement),
        elseS = stmtsOf(stmt.elseStatement);
      const operator = ts.isBinaryExpression(cond) ? BIN_OPS[cond.operatorToken.kind] : undefined;
      /** `subject === 'tag'`, where the subject is a discriminant. */
      const tagTest = (subject: ts.Expression, value: ts.Expression) => {
        const disc = discOf(env, subject),
          tag = readString(value);
        return disc && tag !== undefined ? { disc, tag } : undefined;
      };
      const match =
        ts.isBinaryExpression(cond) && (operator === 'eq' || operator === 'neq')
          ? (tagTest(cond.left, cond.right) ?? tagTest(cond.right, cond.left))
          : undefined;
      if (match) {
        const { disc, tag: expected } = match;
        out.push(
          lowerMatch(env, disc, stmt, (tag) =>
            lowerStmts(env, (tag === expected) === (operator === 'eq') ? thenS : elseS, retType)
          )
        );
      } else
        out.push({
          kind: 'if',
          test: lowerExpr(env, stmt.expression, 'bool').expr,
          then: lowerStmts(env, thenS, retType),
          else: lowerStmts(env, elseS, retType),
          source: host.spanOf(stmt),
        });
    } else if (ts.isSwitchStatement(stmt)) {
      out.push(...lowerSwitchStmt(env, stmt, retType));
    } else if (ts.isBlock(stmt)) {
      out.push(...lowerStmts(env, stmt.statements, retType));
    } else if (ts.isExpressionStatement(stmt)) {
      const inner = unwrap(stmt.expression);
      if (ts.isAwaitExpression(inner)) out.push(lowerAwait(env, inner).stmt);
      else {
        const cs = ts.isCallExpression(inner) ? lowerCallStmt(env, inner, stmt) : undefined;
        if (cs) {
          env.effectful(stmt);
          out.push(cs);
        } else {
          if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression))
            lowerExpr(env, inner);
          fail('producer/stmt', stmt, `Unsupported statement ${stmt.getText()}.`);
        }
      }
    } else if (ts.isThrowStatement(stmt)) {
      env.effectful(stmt);
      let thrown = unwrap(stmt.expression);
      // In `throw wrap(new Error('text'))` the text is in the error the call receives.
      const received =
        ts.isCallExpression(thrown) && thrown.arguments[0] && unwrap(thrown.arguments[0]);
      if (received && ts.isNewExpression(received)) thrown = received;
      const message = ts.isNewExpression(thrown) ? thrown.arguments?.[0] : thrown;
      const reason = readString(message) ?? 'error';
      out.push({ kind: 'fail', reason, source: host.spanOf(stmt) });
    } else if (!ts.isEmptyStatement(stmt))
      fail('producer/stmt', stmt, `Unsupported statement ${SK[stmt.kind]}.`);
  }
  return out;
}

export function lowerBehavior(
  host: ProducerHost,
  comp: CompBuilder,
  id: string,
  name: string,
  phase: IR.Behavior['phase'],
  fn: ts.FunctionLikeDeclaration,
  retType: IR.ValueType,
  opts: BehaviorOptions = {}
): IR.Behavior {
  const body = fn.body ?? fail('producer/function', fn, 'A lowered function must have a body.');
  return lowerBody(
    host,
    comp,
    id,
    name,
    phase,
    { body, parameters: paramsOf(fn), at: fn },
    retType,
    opts
  );
}

export function lowerBody(
  host: ProducerHost,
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
    return host.withEnv(new Map([...host.staticEnv, ...opts.env]), () =>
      lowerBody(host, comp, id, name, phase, source, retType, { ...opts, env: undefined })
    );
  const deps = new Set<string>(),
    params: IR.Parameter[] = [];
  const locals = new Map<ts.Symbol, LocalBinding>();
  const ctxSyms = new Set<ts.Symbol>(opts.ctxSyms),
    bound = new Map<ts.Symbol, HandleValue>(opts.bound);

  for (const param of source.parameters) {
    if (!ts.isIdentifier(param.name))
      fail('producer/param', param, 'Destructured parameter unsupported.');
    const sym = host.symOf(param.name);
    if (!sym) fail('producer/param', param, 'The compiler cannot resolve this parameter.');
    if (ctxSyms.has(sym)) continue;
    if (bound.has(sym)) continue;
    const vt = opts.argTypes?.[params.length] ?? host.lowerType(host.typeOf(param), param);
    const binding: IR.Parameter = {
      id: `p_${params.length}_${param.name.text}`,
      name: param.name.text,
      type: vt,
      source: host.spanOf(param),
    };
    params.push(binding);
    locals.set(sym, { id: binding.id, type: vt });
  }

  const typed = (expr: IR.Expr, type: IR.ValueType): TypedExpr => ({ expr, type });
  const use = (h: IR.Behavior) => h.dependencies.forEach((d) => deps.add(d));
  const add = (h: IR.Behavior) => {
    comp.behaviors.push(h);
    use(h);
  };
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

  const env: BehaviorEnv = {
    host,
    comp,
    phase,
    deps,
    locals,
    ctxSyms,
    bound,
    typed,
    isCtx: (n?: ts.Node) => !!n && ts.isIdentifier(n) && ctxSyms.has(host.symOf(n)!),
    roleOf: (dt: { family: string; role: string }) =>
      host.families.find((f) => f.id === dt.family)?.roles.find((r) => r.name === dt.role),
    text: (value: string): IR.Expr => ({ kind: 'lit', value: { kind: 'text', value } }),
    isDisc: (dt: IR.DataType | undefined, k: string) =>
      (dt?.kind === 'tagged' && dt.discriminant === k) || (dt?.kind === 'presence' && k === 'kind'),
    effectful: (at: ts.Node) => {
      if (phase === 'pure' || phase === 'init')
        fail('producer/effectful-result', at, 'Effectful helper cannot return a value.');
    },
    add,
    use,
    evaluatedCall: (hint, helperName, at, type, evaluated, construct) => {
      // Call operands preserve source evaluation even when the result projects some of them away.
      const helperId = comp.nextId(hint);
      const arguments_ = evaluated.map(
        (value, index): IR.Binding => ({
          id: `${helperId}:value:${index}`,
          name: `value_${index}`,
          type: value.type,
          source: host.spanOf(value.node),
        })
      );
      add({
        binding: { id: helperId, name: helperName, type, source: host.spanOf(at) },
        phase: 'pure',
        params: arguments_,
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: construct((index) => ({ kind: 'ref', id: arguments_[index]!.id })),
            source: host.spanOf(at),
          },
        ],
      });
      return typed(
        { kind: 'call', fn: helperId, args: evaluated.map((value) => value.expr) },
        type
      );
    },
    cancel: (at: ts.Node) =>
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyCancel,
        at,
        'Cannot cancel anatomy subscription outside setup.'
      ),
    requireStableRead,
    staticName: (node, key, at, message): string => {
      const value = node && host.staticString(node);
      if (value === undefined) fail(key, at, message);
      const lowered = lowerExpr(env, node!, 'text').expr;
      // These IR fields carry a fixed name, not an expression evaluated at the call/case site.
      // A local reference has already evaluated its initializer; other computations cannot be erased.
      if (lowered.kind !== 'lit' && lowered.kind !== 'ref')
        fail(key, node!, `${message} Use a literal or an already evaluated constant.`);
      return value;
    },
    namedState: (dt, call, at = 0) => {
      const stateName = env.staticName(
        call.arguments[at],
        'producer/anatomy',
        call,
        'Anatomy state name must be known at compile time.'
      );
      return {
        name: stateName,
        type: env.roleOf(dt)?.states.find((s) => s.name === stateName)?.type,
      };
    },
    unknownState: (call, stateName) =>
      rejectAnatomy(DIAGNOSTIC_CODES.anatomyState, call, `Unknown anatomy state ${stateName}.`),
    lowerHelperCall: (callExpr, callee, rt, helperPhase) =>
      lowerHelperCallImpl(env, callExpr, callee, rt, helperPhase),
  };

  if (opts.entry)
    for (const { initializer } of source.parameters) {
      if (!initializer) continue;
      const parameter = params.find((item) => {
        const { start, end } = host.spanOf(initializer.parent);
        return item.source.start === start && item.source.end === end;
      });
      const value = lowerExpr(env, initializer, parameter?.type).expr;
      if (
        !parameter ||
        value.kind !== 'lit' ||
        !['bool', 'number', 'text'].includes(parameter.type)
      )
        fail(
          'producer/parameter-default',
          initializer,
          'A default of an action is a literal text, number or boolean.'
        );
      parameter.default = value.value;
    }

  const body = ts.isBlock(source.body)
    ? lowerStmts(env, source.body.statements, retType)
    : (() => {
        const e = source.body,
          inner = unwrap(e),
          call =
            retType === 'unit' && ts.isCallExpression(inner)
              ? lowerCallStmt(env, inner, e)
              : undefined;
        return call
          ? [call]
          : [
              {
                kind: 'return' as const,
                value: lowerExpr(env, e, retType).expr,
                source: host.spanOf(e),
              },
            ];
      })();
  return {
    binding: { id, name, type: retType, source: host.spanOf(source.at) },
    phase,
    params,
    body,
    dependencies: [...deps],
  };
}

export function readOf(
  host: ProducerHost,
  comp: CompBuilder,
  name: string,
  h: HandleValue,
  expected: IR.ValueType,
  at: ts.Node
): string {
  const id = comp.nextId(name),
    source = host.spanOf(at),
    r = reads(h) ? h : undefined;
  const lit = r
    ? undefined
    : (h.kind === 'value' && host.litOf(h.value, expected)) ||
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
