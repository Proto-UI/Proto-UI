/**
 * Statement and block validation for Component IR behaviors.
 */
import { dataDiscriminant, type CommitEffect, type Stmt } from '../../ir.ts';
import { isScalarText } from '@proto.ui/core/value-equality';
import {
  bindLocal,
  checkArity,
  childScope,
  dataTypeOf,
  endsAfter,
  forEachArgument,
  recordPureCall,
  requireEffectful,
  requireFn,
  testScope,
  type BehaviorCheckState,
  type BehaviorScope,
  type EffectScope,
} from './behavior-context.ts';
import { checkCapCallStmt } from './behavior-cap-ops.ts';
import { checkExprType, requireExprArgs, requireExprType } from './behavior-expr.ts';
import { isObjectRecord, ownField } from './shape.ts';

export function checkBlock(
  state: BehaviorCheckState,
  statements: readonly Stmt[],
  scope: BehaviorScope,
  entry = false
): boolean {
  if (!Array.isArray(statements))
    state.fail(
      'ir-shape',
      state.behavior.binding.source ?? state.body.source,
      'Behavior body must be an array of statements.'
    );
  let terminates = false;
  let slotPrefix = entry;
  const caller = state.caller;
  for (let i = 0; i < statements.length; i++) {
    const statement: Stmt | undefined = ownField(statements, i);
    if (!isObjectRecord(statement) || !Object.hasOwn(statement, 'kind'))
      state.fail(
        'ir-shape',
        state.behavior.binding.source ?? state.body.source,
        'Statements must be objects.'
      );
    // Dead tails are still type checked, but cannot introduce a reactive cycle.
    if (terminates) state.caller = undefined;
    slotPrefix &&= statement.kind === 'effect-slot';
    terminates = checkStmt(state, statement, scope, 'body', slotPrefix) || terminates;
  }
  state.caller = caller;
  return terminates;
}

export function checkStmt(
  state: BehaviorCheckState,
  stmt: Stmt,
  scope: BehaviorScope,
  effectScope: EffectScope = 'body',
  slotDeclaration = false
): boolean {
  const stmtSource = stmt.source ?? state.body.source;
  const { behavior } = state;
  const needs = (allowed: boolean | undefined, detail: string): void => {
    if (!allowed) state.fail('ir-shape', stmtSource, detail);
  };
  const guard = 'guard' in stmt ? stmt.guard : undefined;
  if (guard !== undefined) {
    if (!state.context.realized || effectScope !== 'commit-effect')
      state.fail('ir-shape', stmt.source, 'Effect guards require a realized commit.');
    if (typeof guard !== 'string' || !state.effectSlots.has(guard))
      state.fail('unknown-binding', stmt.source, `Unknown effect slot ${String(guard)}.`);
    scope = { ...scope, preparedSlot: guard };
  }
  if (
    state.context.realized &&
    effectScope === 'body' &&
    (stmt.kind === 'emit' ||
      (stmt.kind === 'call' &&
        (stmt.effect === 'start' || stmt.effect === 'cancel' || stmt.effect === 'cap')))
  )
    state.fail('ir-shape', stmt.source, 'Realized effects must occur inside a commit.');
  const effectful = (): void => requireEffectful(state, stmt);

  if (stmt.kind === 'effect-slot') {
    needs(
      state.context.realized && slotDeclaration,
      'Effect slots must be declared at the entry of a realized behavior.'
    );
    effectful();
    if (typeof stmt.id !== 'string' || !stmt.id || typeof stmt.name !== 'string' || !stmt.name)
      state.fail('ir-shape', stmt.source, 'Effect slots require nonempty id and name.');
    if (state.effectSlots.has(stmt.id) || scope.locals.has(stmt.id))
      state.fail('ir-shape', stmt.source, `Duplicate effect slot ${stmt.id}.`);
    needs(Array.isArray(ownField(stmt, 'operands')), 'Effect slot operands require a type list.');
    forEachArgument(state, stmt.operands, stmt.source, (type) => {
      needs(typeof type === 'string', 'Effect slot operands require a type list.');
      state.context.checkType(type, stmt.source);
    });
    state.effectSlots.set(stmt.id, stmt.operands);
  } else if (stmt.kind === 'prepare') {
    needs(state.context.realized, 'Preparing an effect requires realized IR.');
    effectful();
    needs(Array.isArray(ownField(stmt, 'values')), 'Prepared effects require a value list.');
    const operands =
      state.effectSlots.get(stmt.slot) ??
      state.fail('unknown-binding', stmt.source, `Unknown effect slot ${stmt.slot}.`);
    checkArity(state, stmt.values.length, operands.length, stmt.source, `Effect slot ${stmt.slot}`);
    requireExprArgs(state, stmt.values, operands, scope, stmt.source, 'Prepared operand');
  } else if (stmt.kind === 'scope') {
    needs(
      state.context.expanded || state.context.realized,
      'Lexical helper scopes require expanded IR.'
    );
    effectful();
    if (typeof stmt.label !== 'string' || !stmt.label || state.activeScopes.has(stmt.label))
      state.fail('ir-shape', stmt.source, `Invalid or active helper scope ${stmt.label}.`);
    const exits: BehaviorScope[] = [];
    state.activeScopes.set(stmt.label, exits);
    const inner = childScope(scope);
    let terminates: boolean;
    try {
      terminates = checkBlock(state, stmt.body, inner);
    } finally {
      state.activeScopes.delete(stmt.label);
    }
    return endsAfter(state, scope, terminates ? exits : [...exits, inner]);
  } else if (stmt.kind === 'exit') {
    needs(
      state.context.expanded || state.context.realized,
      'Lexical helper exits require expanded IR.'
    );
    effectful();
    const target =
      state.activeScopes.get(stmt.label) ??
      state.fail('unknown-binding', stmt.source, `No active helper scope ${stmt.label}.`);
    target.push(childScope(scope));
    return true;
  } else if (stmt.kind === 'let') {
    needs(Object.hasOwn(stmt, 'binding'), 'Binding must be an object.');
    state.context.checkBinding(stmt.binding);
    requireExprType(
      state,
      stmt.value,
      stmt.binding.type,
      scope,
      stmt.source,
      `Local ${stmt.binding.name}`
    );
    bindLocal(state, stmt.binding, scope);
    if (stmt.value.kind === 'tag') {
      const reference = state.references.get(stmt.value.value);
      if (reference) scope.discriminants.set(stmt.binding.id, reference.key);
    } else if (stmt.value.kind === 'ref' && scope.discriminants.has(stmt.value.id))
      scope.discriminants.set(stmt.binding.id, scope.discriminants.get(stmt.value.id)!);
  } else if (stmt.kind === 'await') {
    if (state.activeScopes.size)
      state.fail('invalid-phase', stmt.source, 'An inline helper scope cannot suspend.');
    if (behavior.phase !== 'task')
      state.fail('invalid-phase', stmt.source, 'Await requires task phase.');
    needs(Array.isArray(ownField(stmt, 'args')), 'Await requires an argument list.');
    if (stmt.binding !== undefined) state.context.checkBinding(stmt.binding);
    const ext =
      state.context.externs.get(stmt.extern) ??
      state.fail('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
    checkArity(state, stmt.args.length, ext.params.length, stmt.source, ext.name);
    requireExprArgs(
      state,
      stmt.args,
      ext.params,
      scope,
      stmt.source,
      `Extern ${ext.name} argument`
    );
    if (stmt.binding !== undefined) {
      if (stmt.binding.type !== ext.binding.type)
        state.fail('type-mismatch', stmt.source, 'Await result type mismatch.');
      bindLocal(state, stmt.binding, scope);
    }
  } else if (stmt.kind === 'set' || stmt.kind === 'emit') {
    effectful();
    if (stmt.kind === 'set' && state.context.domainStates.has(stmt.target))
      state.fail('illegal-effect', stmt.source, `Domain handle ${stmt.target} is read-only.`);
    const target =
      stmt.kind === 'set'
        ? state.context.states.get(stmt.target)
        : state.context.signals.get(stmt.target);
    if (!target)
      state.fail(
        'unknown-binding',
        stmt.source,
        `Unknown ${stmt.kind === 'set' ? 'state' : 'signal'} ${stmt.target}.`
      );
    requireExprType(
      state,
      stmt.value,
      target.type,
      scope,
      stmt.source,
      `${stmt.kind} ${target.name}`
    );
  } else if (stmt.kind === 'commit') {
    needs(state.context.realized, 'Commit nodes require realized IR validation.');
    effectful();
    needs(Array.isArray(ownField(stmt, 'fields')), 'Commit fields must be an array.');
    needs(Array.isArray(ownField(stmt, 'effects')), 'Commit effects must be an array.');
    const fields = new Set<string>();
    for (let i = 0; i < stmt.fields.length; i++) {
      const id = ownField(stmt.fields, i);
      if (typeof id !== 'string') state.fail('ir-shape', stmtSource, 'Commit fields must be ids.');
      if (!state.context.states.has(id))
        state.fail('unknown-binding', stmt.source, `Unknown committed state ${id}.`);
      if (fields.has(id)) state.fail('ir-shape', stmt.source, `Duplicate committed state ${id}.`);
      fields.add(id);
    }
    const guards = new Set<string>();
    for (let i = 0; i < stmt.effects.length; i++) {
      const effect: CommitEffect | undefined = ownField(stmt.effects, i);
      if (!isObjectRecord(effect) || !Object.hasOwn(effect, 'kind'))
        state.fail('ir-shape', stmtSource, 'Commit effects must be objects.');
      if (effect.kind === 'emit') {
        if (typeof ownField(effect, 'target') !== 'string' || !Object.hasOwn(effect, 'value'))
          state.fail(
            'ir-shape',
            effect.source ?? stmtSource,
            'Committed signals require a target and value.'
          );
      } else if (
        effect.kind !== 'call' ||
        typeof ownField(effect, 'fn') !== 'string' ||
        !['start', 'cancel', 'cap'].includes(ownField(effect, 'effect') ?? '')
      ) {
        state.fail(
          'ir-shape',
          effect.source ?? stmtSource,
          'Commit effects must be signals, task operations or capability commands.'
        );
      }
      if (effect.guard !== undefined) {
        if (guards.has(effect.guard))
          state.fail('ir-shape', effect.source, `Duplicate committed effect slot ${effect.guard}.`);
        guards.add(effect.guard);
      }
      checkStmt(state, effect, scope, 'commit-effect');
    }
  } else if (stmt.kind === 'return') {
    if (stmt.value !== undefined)
      requireExprType(
        state,
        stmt.value,
        behavior.binding.type,
        scope,
        stmt.source,
        `Return from ${behavior.binding.id}`
      );
    else if (behavior.binding.type !== 'unit')
      state.fail(
        'type-mismatch',
        stmt.source,
        `Return from ${behavior.binding.id} requires ${behavior.binding.type}.`
      );
    return true;
  } else if (stmt.kind === 'fail') {
    effectful();
    needs(isScalarText(stmt.reason), 'Failure reason requires text.');
    return true;
  } else if (stmt.kind === 'if') {
    requireExprType(state, stmt.test, 'bool', scope, stmt.source, 'If condition');
    const thenScope = testScope(state, scope, stmt.test, true),
      elseScope = testScope(state, scope, stmt.test, false);
    const live: BehaviorScope[] = [];
    if (!checkBlock(state, stmt.then, thenScope)) live.push(thenScope);
    if (!checkBlock(state, stmt.else, elseScope)) live.push(elseScope);
    return endsAfter(state, scope, live);
  } else if (stmt.kind === 'match') {
    const type = dataTypeOf(state, checkExprType(state, stmt.value, scope, stmt.source));
    needs(Array.isArray(stmt.cases), 'Match requires a case list.');
    if (stmt.mode !== 'presence' && stmt.mode !== 'tagged')
      state.fail('ir-shape', stmt.source, `Unknown match mode ${stmt.mode}.`);
    if (type?.kind !== stmt.mode)
      state.fail('type-mismatch', stmt.source, `Match ${stmt.mode} requires a ${stmt.mode} value.`);
    const tags =
      type.kind === 'presence' ? ['omitted', 'present'] : type.cases.map((arm) => arm.tag);
    if (stmt.discriminant !== undefined && stmt.discriminant !== dataDiscriminant(type))
      state.fail('ir-shape', stmt.source, `Unknown match discriminant ${stmt.discriminant}.`);
    const seen = new Set<string>();
    const live: BehaviorScope[] = [];
    const reference = state.references.get(stmt.value);
    for (const arm of stmt.cases) {
      if (!arm || typeof arm !== 'object' || Array.isArray(arm))
        state.fail('ir-shape', stmtSource, 'Match cases must be objects.');
      if (!tags.includes(arm.tag) || seen.has(arm.tag))
        state.fail('ir-shape', stmt.source, `Invalid or duplicate match tag ${arm.tag}.`);
      seen.add(arm.tag);
      const armScope = childScope(scope);
      if (reference) armScope.tags.set(reference.key, new Set([arm.tag]));
      if (arm.binding !== undefined) {
        state.context.checkBinding(arm.binding);
        const payload =
          type.kind === 'presence'
            ? arm.tag === 'present'
              ? type.value
              : undefined
            : type.cases.find((item) => item.tag === arm.tag)!.payload;
        if (!payload || arm.binding.type !== payload)
          state.fail('type-mismatch', stmt.source, `${arm.tag} payload type mismatch.`);
        bindLocal(state, arm.binding, armScope);
      }
      if (!checkBlock(state, arm.body, armScope)) live.push(armScope);
    }
    if (seen.size !== tags.length) {
      const unmatched = childScope(scope);
      if (reference)
        unmatched.tags.set(reference.key, new Set(tags.filter((tag) => !seen.has(tag))));
      live.push(unmatched);
    }
    return endsAfter(state, scope, live);
  } else if (stmt.kind === 'call') {
    needs(Array.isArray(ownField(stmt, 'args')), 'Statement call requires an argument list.');
    if (stmt.effect === 'cap') {
      checkCapCallStmt(state, stmt, scope, (arg, argScope, argSrc) =>
        checkExprType(state, arg, argScope, argSrc)
      );
      return false;
    }
    const callee = requireFn(state, stmt.fn, stmt.source);
    if (stmt.effect === 'start' || stmt.effect === 'cancel') {
      effectful();
      if (!state.body.tasks.some((task) => task.fn === stmt.fn) || callee.phase !== 'task')
        state.fail('unknown-binding', stmt.source, `Unknown task ${stmt.fn}.`);
      checkArity(
        state,
        stmt.args.length,
        stmt.effect === 'start' ? callee.params.length : 0,
        stmt.source,
        `Task ${stmt.effect} ${stmt.fn}`
      );
    } else {
      if (stmt.effect !== undefined && stmt.effect !== 'invoke')
        state.fail('ir-shape', stmt.source, `Unknown call effect ${stmt.effect}.`);
      if (callee.phase === 'task')
        state.fail('invalid-phase', stmt.source, `Task ${stmt.fn} requires start or cancel.`);
      if (callee.phase === 'action') {
        if (state.context.realized)
          state.fail(
            'ir-shape',
            stmt.source,
            'Realized IR cannot invoke an unexpanded action helper.'
          );
        effectful();
      }
      checkArity(state, stmt.args.length, callee.params.length, stmt.source, stmt.fn);
      recordPureCall(state, stmt.fn, stmt.source);
    }
    requireExprArgs(
      state,
      stmt.args,
      callee.params,
      scope,
      stmt.source,
      `Call ${stmt.fn} argument`
    );
  } else
    state.fail(
      'ir-shape',
      stmtSource,
      `Unknown statement kind ${(stmt as { kind?: string }).kind}.`
    );
  return false;
}
