import type {
  Behavior,
  Binding,
  Block,
  ComponentBody,
  ComponentIR,
  Edge,
  Instruction,
  Terminator,
  Value,
} from '../targets/component-ir.ts';
import { inputPredicates, ownerActions, watchedValues } from '../targets/component-ir.ts';
import { componentViewBindings } from '../targets/view.ts';

/** The semantic IR is JSON data. Passes share these traversals instead of each
 * backend carrying its own copy. */
export function bodies(ir: ComponentIR): readonly ComponentBody[] {
  return [ir, ...ir.components];
}

export function successors(end: Terminator): readonly Edge[] {
  switch (end.kind) {
    case 'jump':
      return [end.to];
    case 'branch':
      return [end.yes, end.no];
    case 'presence':
      return [end.present, end.omitted];
    case 'match':
      return end.cases.map((item) => item.to);
    case 'await':
      return [end.resume];
    default:
      return [];
  }
}

/** Blocks reached from the entry, each after all of its predecessors. The
 * validator admits only acyclic behaviors, so this order always exists. */
export function orderedBlocks(fn: Behavior): Block[] {
  const byId = new Map(fn.blocks.map((block) => [block.id, block]));
  const reached = new Set([fn.entry]);
  const incoming = new Map<string, number>();
  for (const from of reached) {
    for (const edge of successors(byId.get(from)!.end)) {
      reached.add(edge.block);
      incoming.set(edge.block, (incoming.get(edge.block) ?? 0) + 1);
    }
  }
  const order = [byId.get(fn.entry)!];
  for (let index = 0; index < order.length; index++) {
    for (const edge of successors(order[index]!.end)) {
      const count = incoming.get(edge.block)! - 1;
      incoming.set(edge.block, count);
      if (!count) order.push(byId.get(edge.block)!);
    }
  }
  return order;
}

export function visitValue(value: Value, visit: (value: Value) => void): void {
  visit(value);
  switch (value.kind) {
    case 'not':
    case 'has-value':
    case 'member':
    case 'text-fold':
    case 'widen-text':
    case 'tag':
      visitValue(value.value, visit);
      break;
    case 'tagged':
      visitValue(value.payload, visit);
      break;
    case 'record':
      for (const field of value.fields) visitValue(field.value, visit);
      break;
    case 'text-contains':
    case 'binary':
      visitValue(value.left, visit);
      visitValue(value.right, visit);
      break;
    case 'part-read':
    case 'call':
      for (const arg of value.args) visitValue(arg, visit);
      break;
  }
}

/**
 * The largest expression that prints where it is used instead of behind a name.
 * It is a reading rule: people repeat a short expression and name a long one, and
 * an author's helper keeps its name. Speed is not the concern; bundlers, engines
 * and rustc already inline for that.
 */
export const INLINE_VALUE_NODES = 6;

export function valueNodes(value: Value): number {
  let count = 0;
  visitValue(value, () => count++);
  return count;
}

/** Rewrite bottom-up. An unchanged subtree keeps its identity, so a pass can
 * tell whether it changed anything. */
export function mapValue(value: Value, map: (value: Value) => Value): Value {
  let next: Value = value;
  switch (value.kind) {
    case 'not':
    case 'has-value':
    case 'member':
    case 'text-fold':
    case 'widen-text':
    case 'tag': {
      const inner = mapValue(value.value, map);
      if (inner !== value.value) next = { ...value, value: inner };
      break;
    }
    case 'tagged': {
      const payload = mapValue(value.payload, map);
      if (payload !== value.payload) next = { ...value, payload };
      break;
    }
    case 'record': {
      const fields = mapList(value.fields, (field) => {
        const inner = mapValue(field.value, map);
        return inner === field.value ? field : { ...field, value: inner };
      });
      if (fields !== value.fields) next = { ...value, fields };
      break;
    }
    case 'text-contains':
    case 'binary': {
      const left = mapValue(value.left, map);
      const right = mapValue(value.right, map);
      if (left !== value.left || right !== value.right) next = { ...value, left, right };
      break;
    }
    case 'part-read':
    case 'call': {
      const args = mapList(value.args, (arg) => mapValue(arg, map));
      if (args !== value.args) next = { ...value, args };
      break;
    }
  }
  return map(next);
}

export function mapList<T>(items: readonly T[], map: (item: T) => T): readonly T[] {
  let changed = false;
  const next = items.map((item) => {
    const mapped = map(item);
    if (mapped !== item) changed = true;
    return mapped;
  });
  return changed ? next : items;
}

export function mapInstruction(op: Instruction, map: (value: Value) => Value): Instruction {
  switch (op.kind) {
    case 'let':
    case 'write':
    case 'emit': {
      const value = mapValue(op.value, map);
      return value === op.value ? op : { ...op, value };
    }
    case 'part-effect':
    case 'invoke':
    case 'start': {
      const args = mapList(op.args, (arg) => mapValue(arg, map));
      return args === op.args ? op : { ...op, args };
    }
    case 'cancel':
      return op;
  }
}

function mapEdge(edge: Edge, map: (value: Value) => Value): Edge {
  const args = mapList(edge.args, (arg) => mapValue(arg, map));
  return args === edge.args ? edge : { ...edge, args };
}

export function mapTerminator(end: Terminator, map: (value: Value) => Value): Terminator {
  switch (end.kind) {
    case 'return': {
      if (!end.value) return end;
      const value = mapValue(end.value, map);
      return value === end.value ? end : { ...end, value };
    }
    case 'jump': {
      const to = mapEdge(end.to, map);
      return to === end.to ? end : { ...end, to };
    }
    case 'branch': {
      const condition = mapValue(end.condition, map);
      const yes = mapEdge(end.yes, map);
      const no = mapEdge(end.no, map);
      return condition === end.condition && yes === end.yes && no === end.no
        ? end
        : { ...end, condition, yes, no };
    }
    case 'presence': {
      const value = mapValue(end.value, map);
      const present = mapEdge(end.present, map);
      const omitted = mapEdge(end.omitted, map);
      return value === end.value && present === end.present && omitted === end.omitted
        ? end
        : { ...end, value, present, omitted };
    }
    case 'match': {
      const value = mapValue(end.value, map);
      const cases = mapList(end.cases, (item) => {
        const to = mapEdge(item.to, map);
        return to === item.to ? item : { ...item, to };
      });
      return value === end.value && cases === end.cases ? end : { ...end, value, cases };
    }
    case 'await': {
      const args = mapList(end.args, (arg) => mapValue(arg, map));
      const resume = mapEdge(end.resume, map);
      return args === end.args && resume === end.resume ? end : { ...end, args, resume };
    }
    case 'fail':
      return end;
  }
}

export function mapBehaviorValues(fn: Behavior, map: (value: Value) => Value): Behavior {
  const blocks = mapList(fn.blocks, (block) => {
    const instructions = mapList(block.instructions, (op) => mapInstruction(op, map));
    const end = mapTerminator(block.end, map);
    return instructions === block.instructions && end === block.end
      ? block
      : { ...block, instructions, end };
  });
  return blocks === fn.blocks ? fn : { ...fn, blocks };
}

/** The CFG scopes locals to their block. Give distinct bindings distinct IDs
 * before a pass merges blocks or emits them into one structured body. */
export function separateBlockBindings(fn: Behavior): Behavior {
  const occupied = new Set(fn.params.map((binding) => binding.id));
  let repeated = false;
  const reserve = ({ id }: Binding) => {
    if (occupied.has(id)) repeated = true;
    occupied.add(id);
  };
  for (const block of fn.blocks) {
    for (const param of block.params) reserve(param);
    for (const op of block.instructions) if (op.kind === 'let') reserve(op.binding);
  }
  if (!repeated) return fn;

  const seen = new Set(fn.params.map((binding) => binding.id));
  let suffix = 0;
  const blocks = fn.blocks.map((block) => {
    const renamed = new Map<string, string>();
    const rename = (binding: Binding): Binding => {
      if (!seen.has(binding.id)) {
        seen.add(binding.id);
        return binding;
      }
      let id: string;
      do {
        id = `${binding.id}#${suffix++}`;
      } while (occupied.has(id));
      occupied.add(id);
      renamed.set(binding.id, id);
      return { ...binding, id };
    };
    const params = mapList(block.params, rename);
    const instructions = mapList(block.instructions, (op) => {
      if (op.kind !== 'let') return op;
      const binding = rename(op.binding);
      return binding === op.binding ? op : { ...op, binding };
    });
    if (!renamed.size) return block;

    const local = (value: Value): Value => {
      const id = value.kind === 'local' ? renamed.get(value.id) : undefined;
      return id === undefined ? value : { kind: 'local', id };
    };
    return {
      ...block,
      params,
      instructions: mapList(instructions, (op) => mapInstruction(op, local)),
      end: mapTerminator(block.end, local),
    };
  });
  return { ...fn, blocks };
}

/** Apply one rewrite to every component body of a unit. */
export function mapBodies(
  ir: ComponentIR,
  map: (body: ComponentBody) => ComponentBody
): ComponentIR {
  const root = map(ir) as ComponentIR;
  const components = mapList(ir.components, map);
  if (root === ir && components === ir.components) return ir;
  return { ...root, components };
}

/** Visit every value a behavior evaluates, including edge arguments. */
export function visitBehaviorValues(fn: Behavior, visit: (value: Value) => void): void {
  for (const block of fn.blocks) {
    for (const op of block.instructions) {
      if (op.kind === 'let' || op.kind === 'write' || op.kind === 'emit')
        visitValue(op.value, visit);
      else if (op.kind === 'invoke' || op.kind === 'start' || op.kind === 'part-effect')
        for (const arg of op.args) visitValue(arg, visit);
    }
    const end = block.end;
    if (end.kind === 'return' && end.value) visitValue(end.value, visit);
    if (end.kind === 'branch') visitValue(end.condition, visit);
    if (end.kind === 'presence' || end.kind === 'match') visitValue(end.value, visit);
    if (end.kind === 'await') for (const arg of end.args) visitValue(arg, visit);
    for (const edge of successors(end)) for (const arg of edge.args) visitValue(arg, visit);
  }
}

/** Where the host or the instance enters an action. Each entry starts a segment. */
export function segmentEntries(body: ComponentBody): Set<string> {
  return new Set([
    ...body.actions.map((action) => action.fn),
    ...componentViewBindings(body)
      .filter((binding) => binding.role === 'activate')
      .map((binding) => binding.fn),
    ...ownerActions(body),
    ...(body.connections ?? []).map((connection) => connection.fn),
  ]);
}

/** Behaviors a body can reach from its declared roots, in discovery order. */
export function reachedBehaviors(body: ComponentBody): Set<string> {
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const reached = new Set<string>([
    ...componentViewBindings(body).map((binding) => binding.fn),
    ...body.fields.map((field) => field.init),
    ...body.projections.map((item) => item.fn),
    ...body.actions.map((item) => item.fn),
    ...body.provides.map((item) => item.fn),
    ...ownerActions(body),
    ...(body.connections ?? []).map((connection) => connection.fn),
    ...inputPredicates(body),
    ...watchedValues(body),
    ...body.tasks.map((task) => task.fn),
  ]);
  for (const key of reached) {
    const fn = byId.get(key);
    if (!fn) continue;
    visitBehaviorValues(fn, (value) => {
      if (value.kind === 'call') reached.add(value.fn);
    });
    for (const block of fn.blocks) {
      for (const op of block.instructions) {
        if (op.kind === 'invoke') reached.add(op.fn);
        if (op.kind === 'start') reached.add(op.task);
      }
    }
  }
  return reached;
}
