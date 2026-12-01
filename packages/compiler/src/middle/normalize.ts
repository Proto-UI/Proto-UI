import type {
  Behavior,
  Block,
  ComponentBody,
  ComponentIR,
  Instruction,
  Value,
} from '../targets/component-ir.ts';
import {
  INLINE_VALUE_NODES,
  mapBehaviorValues,
  mapBodies,
  mapList,
  mapValue,
  orderedBlocks,
  reachedBehaviors,
  separateBlockBindings,
  successors,
  valueNodes,
  visitValue,
} from './walk.ts';

/** A pure behavior whose whole body is one returned expression, short enough to
 * repeat at its uses. A longer one keeps the name its author gave it. */
function returnedExpression(fn: Behavior): Value | undefined {
  if (fn.phase !== 'pure' && fn.phase !== 'init') return undefined;
  const reached = orderedBlocks(fn);
  if (reached.length !== 1) return undefined;
  const [block] = reached;
  if (block!.instructions.length || block!.end.kind !== 'return') return undefined;
  const returned = block!.end.value;
  return returned && valueNodes(returned) <= INLINE_VALUE_NODES ? returned : undefined;
}

const atoms = new Set<Value['kind']>([
  'bool',
  'number',
  'text',
  'tokens',
  'literal-text',
  'prop',
  'state',
  'capture',
  'context',
  'local',
]);

/**
 * Behavior inlining: a call to a behavior that only returns a short expression
 * becomes that expression. Every value is total and free of effects, so an
 * argument may be evaluated less often than the call did, and never more often.
 */
export function inlineExpressionCalls(ir: ComponentIR): ComponentIR {
  return mapBodies(ir, (body) => {
    const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    const expanding = new Set<string>();

    function expand(value: Value, caller: Behavior): Value {
      return mapValue(value, (node) => {
        if (node.kind !== 'call') return node;
        const callee = byId.get(node.fn);
        if (!callee || expanding.has(node.fn)) return node;
        // An initializer may run only while an instance initializes.
        if (callee.phase === 'init' && caller.phase !== 'init') return node;
        const returned = returnedExpression(callee);
        if (!returned) return node;
        const uses = new Map<string, number>();
        visitValue(returned, (inner) => {
          if (inner.kind === 'local') uses.set(inner.id, (uses.get(inner.id) ?? 0) + 1);
        });
        const args = new Map<string, Value>();
        for (const [index, param] of callee.params.entries()) {
          const arg = node.args[index]!;
          if ((uses.get(param.id) ?? 0) > 1 && !atoms.has(arg.kind)) return node;
          args.set(param.id, arg);
        }
        expanding.add(node.fn);
        const body = expand(returned, callee);
        expanding.delete(node.fn);
        return mapValue(body, (inner) =>
          inner.kind === 'local' && args.has(inner.id) ? args.get(inner.id)! : inner
        );
      });
    }

    const behaviors = mapList(body.behaviors, (fn) =>
      mapBehaviorValues(fn, (value) => (value.kind === 'call' ? expand(value, fn) : value))
    );
    return behaviors === body.behaviors ? body : { ...body, behaviors };
  });
}

function foldConstants(fn: Behavior): Behavior {
  return mapBehaviorValues(fn, (value) => {
    if (value.kind === 'not' && value.value.kind === 'bool')
      return { kind: 'bool', value: !value.value.value };
    if (value.kind === 'not' && value.value.kind === 'not') return value.value.value;
    return value;
  });
}

/**
 * CFG simplification: fold a branch on a literal, drop blocks no path reaches,
 * and merge a block into the only block that jumps to it. Segments end at an
 * await, never at a jump, so merging keeps every commit boundary.
 */
function simplifyBehavior(input: Behavior): Behavior {
  let fn = foldConstants(separateBlockBindings(input));
  const folded = mapList(fn.blocks, (block) => {
    const end = block.end;
    if (end.kind !== 'branch' || end.condition.kind !== 'bool') return block;
    return {
      ...block,
      end: { kind: 'jump', source: end.source, to: end.condition.value ? end.yes : end.no },
    } satisfies Block;
  });
  if (folded !== fn.blocks) fn = { ...fn, blocks: folded };

  for (;;) {
    const reached = orderedBlocks(fn);
    const incoming = new Map<string, number>();
    for (const block of reached) {
      for (const edge of successors(block.end))
        incoming.set(edge.block, (incoming.get(edge.block) ?? 0) + 1);
    }
    const byId = new Map(reached.map((block) => [block.id, block]));
    const host = reached.find(
      (block) =>
        block.end.kind === 'jump' &&
        block.end.to.block !== fn.entry &&
        incoming.get(block.end.to.block) === 1
    );
    if (!host) {
      const kept = fn.blocks.filter((block) => byId.has(block.id));
      return kept.length === fn.blocks.length ? fn : { ...fn, blocks: kept };
    }
    const jump = host.end as Extract<Block['end'], { kind: 'jump' }>;
    const target = byId.get(jump.to.block)!;
    const moves: Instruction[] = target.params.map((binding, index) => ({
      kind: 'let',
      source: jump.source,
      binding,
      value: jump.to.args[index]!,
    }));
    const merged: Block = {
      ...host,
      instructions: [...host.instructions, ...moves, ...target.instructions],
      end: target.end,
    };
    fn = {
      ...fn,
      blocks: fn.blocks
        .filter((block) => block.id !== target.id)
        .map((block) => (block.id === host.id ? merged : block)),
    };
  }
}

export function simplifyControlFlow(ir: ComponentIR): ComponentIR {
  return mapBodies(ir, (body) => {
    const behaviors = mapList(body.behaviors, simplifyBehavior);
    return behaviors === body.behaviors ? body : { ...body, behaviors };
  });
}

/** Dead behavior elimination: keep what the body's declared roots can reach. */
export function dropUnreachedBehaviors(ir: ComponentIR): ComponentIR {
  return mapBodies(ir, (body: ComponentBody) => {
    const reached = reachedBehaviors(body);
    const behaviors = body.behaviors.filter((fn) => reached.has(fn.binding.id));
    return behaviors.length === body.behaviors.length ? body : { ...body, behaviors };
  });
}
