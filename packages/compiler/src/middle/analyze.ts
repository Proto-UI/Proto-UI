import {
  inputPredicates,
  ownerActions,
  watchedValues,
  type ComponentBody,
  type ComponentIR,
  type Value,
} from '../targets/component-ir.ts';
import { componentViewBindings } from '../targets/view.ts';
import { bodies, orderedBlocks, successors, visitValue } from './walk.ts';

/** What one behavior does, itself and through every behavior it calls. */
export interface BehaviorFacts {
  /** Behaviors it calls from a value or invokes as a helper, directly. */
  readonly calls: ReadonlySet<string>;
  /** Props, consumed Context values, state and captures it reads: its own in
   * source order, then those of its callees as they settle. A printer passes them
   * in this order. */
  readonly reads: ReadonlySet<string>;
  /** It reads a prop or a consumed Context value. */
  readonly readsInputs: boolean;
  /** It reads or writes instance state, or reads a capture. */
  readonly touchesFields: boolean;
  readonly writes: boolean;
  readonly writtenFields: ReadonlySet<string>;
  readonly emits: boolean;
  /** It starts or cancels a task. */
  readonly schedulesTasks: boolean;
}

export interface BodyFacts {
  /** Behaviors execution can reach from the body's roots, in discovery order. A
   * declared task is reached once a reached behavior starts it. */
  readonly behaviors: ReadonlyMap<string, BehaviorFacts>;
  /** Fields a reached behavior writes. */
  readonly written: ReadonlySet<string>;
  /** Signals a reached behavior emits. */
  readonly emitted: ReadonlySet<string>;
}

interface Collected {
  calls: Set<string>;
  reads: Set<string>;
  readsInputs: boolean;
  touchesFields: boolean;
  writes: boolean;
  writtenFields: Set<string>;
  emits: boolean;
  schedulesTasks: boolean;
}

/**
 * Reachability with read, write and effect sets. Every printer needs these to
 * decide what a behavior receives and what an instance must hold; computing
 * them here keeps the answer the same for all of them.
 */
export function analyzeBody(body: ComponentBody): BodyFacts {
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const behaviors = new Map<string, Collected>();
  const written = new Set(body.controlled?.flatMap((pair) => (pair.local ? [pair.local] : [])));
  const emitted = new Set<string>();
  const reached = new Set<string>([
    ...componentViewBindings(body).map((binding) => binding.fn),
    ...body.fields.map((field) => field.init),
    ...body.projections.map((item) => item.fn),
    ...body.actions.map((item) => item.fn),
    ...body.provides.map((item) => item.fn),
    ...ownerActions(body),
    ...watchedValues(body),
    ...(body.connections ?? []).map((connection) => connection.fn),
    ...inputPredicates(body),
  ]);
  for (const id of reached) {
    const fn = byId.get(id)!;
    const own: Collected = {
      calls: new Set(),
      reads: new Set(),
      readsInputs: false,
      touchesFields: false,
      writes: false,
      writtenFields: new Set(),
      emits: false,
      schedulesTasks: false,
    };
    const inspect = (value: Value): void => {
      if (value.kind === 'part-read') own.readsInputs = true;
      if (value.kind === 'call') own.calls.add(value.fn);
      if (value.kind === 'prop' || value.kind === 'context') {
        own.reads.add(value.id);
        own.readsInputs = true;
      } else if (value.kind === 'state' || value.kind === 'capture') {
        own.reads.add(value.id);
        own.touchesFields = true;
      }
    };
    for (const block of orderedBlocks(fn)) {
      for (const op of block.instructions) {
        if (op.kind === 'part-effect') {
          own.readsInputs = true;
          own.emits = true;
          for (const arg of op.args) visitValue(arg, inspect);
        } else if (op.kind === 'invoke') {
          own.calls.add(op.fn);
          for (const arg of op.args) visitValue(arg, inspect);
        } else if (op.kind === 'start' || op.kind === 'cancel') {
          own.schedulesTasks = true;
          if (op.kind === 'start') {
            reached.add(op.task);
            for (const arg of op.args) visitValue(arg, inspect);
          }
        } else {
          visitValue(op.value, inspect);
          if (op.kind === 'write') {
            written.add(op.target);
            own.writtenFields.add(op.target);
            own.touchesFields = true;
            own.writes = true;
          }
          if (op.kind === 'emit') {
            emitted.add(op.target);
            own.emits = true;
          }
        }
      }
      const end = block.end;
      if (end.kind === 'branch') visitValue(end.condition, inspect);
      if (end.kind === 'presence' || end.kind === 'match') visitValue(end.value, inspect);
      if (end.kind === 'await') for (const arg of end.args) visitValue(arg, inspect);
      if (end.kind === 'return' && end.value) visitValue(end.value, inspect);
      for (const edge of successors(end)) for (const arg of edge.args) visitValue(arg, inspect);
    }
    behaviors.set(id, own);
    for (const callee of own.calls) reached.add(callee);
  }

  // A caller does what its callees do. Calls are acyclic, so callees settle first.
  // Dependencies declared on a behavior may name a field it never reads; these
  // sets hold only what the reached code reads.
  const callers = new Map<string, string[]>();
  const pending = new Map<string, number>();
  const settled: string[] = [];
  for (const [id, own] of behaviors) {
    pending.set(id, own.calls.size);
    if (!own.calls.size) settled.push(id);
    for (const callee of own.calls) {
      const parents = callers.get(callee);
      if (parents) parents.push(id);
      else callers.set(callee, [id]);
    }
  }
  for (const id of settled) {
    const callee = behaviors.get(id)!;
    for (const parent of callers.get(id) ?? []) {
      const caller = behaviors.get(parent)!;
      for (const binding of callee.reads) caller.reads.add(binding);
      caller.readsInputs ||= callee.readsInputs;
      caller.touchesFields ||= callee.touchesFields;
      caller.writes ||= callee.writes;
      for (const field of callee.writtenFields) caller.writtenFields.add(field);
      caller.emits ||= callee.emits;
      caller.schedulesTasks ||= callee.schedulesTasks;
      const left = pending.get(parent)! - 1;
      pending.set(parent, left);
      if (!left) settled.push(parent);
    }
  }
  return { behaviors, written, emitted };
}

/** Facts for the root body and every linked component body, by body ID. */
export function analyzeComponent(ir: ComponentIR): ReadonlyMap<string, BodyFacts> {
  return new Map(bodies(ir).map((body) => [body.id, analyzeBody(body)]));
}
