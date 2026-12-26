/** Typed behavior admission and flow scopes shared by every lowering pass. */
import type { ComponentBody, ComponentIR, SourceSpan } from '../../ir.ts';
import {
  createBehaviorCheckState,
  isComputesPhase,
  type BehaviorCheckState,
  type BehaviorScope,
  type BehaviorValidationContext,
} from './behavior-context.ts';
import { checkBlock } from './behavior-stmt.ts';

export type { BehaviorValidationContext };

// A derivation has no arguments. Its dependency walk can cross recursive helpers,
// but a helper called with new arguments does not itself read a derived value.
function checkPureCycles(state: BehaviorCheckState): void {
  if (!state.pureCalls.size) return;
  const finished = new Set<string>();
  const active = new Map<string, number>();
  const stack: {
    id: string;
    calls: Iterator<[string, SourceSpan]>;
    helpers?: Set<string>;
  }[] = [];
  const enter = (id: string, parent?: (typeof stack)[number]) => {
    const calls = state.pureCalls.get(id);
    if (!calls || finished.has(id)) return;
    let helpers: Set<string> | undefined;
    if (state.context.functions.get(id)!.params.length) {
      if (!parent) return;
      // Share visits only within this derivation. Another derivation may call the
      // same recursive group on a path back to itself.
      helpers = parent.helpers ??= new Set();
      if (helpers.has(id)) return;
      helpers.add(id);
    } else {
      active.set(id, stack.length);
    }
    stack.push({ id, calls: calls.entries(), helpers });
  };
  for (const root of state.pureCalls.keys()) {
    enter(root);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = top.calls.next();
      if (next.done) {
        stack.pop();
        if (active.delete(top.id)) finished.add(top.id);
        continue;
      }
      const [callee, source] = next.value;
      const start = active.get(callee);
      if (start !== undefined) {
        const cycle = stack.slice(start).map((item) => item.id);
        cycle.push(callee);
        state.fail('pure-cycle', source, `Pure dependency cycle: ${cycle.join(' -> ')}.`, cycle);
      }
      enter(callee, top);
    }
  }
}

export function validateBehaviors(
  ir: ComponentIR,
  body: ComponentBody,
  context: BehaviorValidationContext
): void {
  if (!body.behaviors.length) return;
  const state = createBehaviorCheckState(ir, body, context, body.behaviors[0]!);
  for (const behavior of body.behaviors) {
    state.effectSlots.clear();
    state.activeScopes.clear();
    if (!['pure', 'init', 'action', 'task'].includes(behavior.phase))
      state.fail('invalid-phase', behavior.binding.source, `Unknown phase ${behavior.phase}.`);
    const scope: BehaviorScope = {
      locals: new Map(),
      paths: new Map(),
      tags: new Map(),
      discriminants: new Map(),
    };
    for (let i = 0; i < behavior.params.length; i++) {
      const param = behavior.params[i]!;
      scope.locals.set(context.checkDeclaration(param, scope.locals), param.type);
    }
    state.behavior = behavior;
    state.caller = isComputesPhase(state) ? behavior.binding.id : undefined;
    const terminates = checkBlock(state, behavior.body, scope, true);
    if (behavior.binding.type !== 'unit' && !terminates)
      state.fail(
        'type-mismatch',
        behavior.binding.source,
        `Behavior ${behavior.binding.id} may complete without returning ${behavior.binding.type}.`
      );
  }
  checkPureCycles(state);
}
