import type { Behavior, Binding, Block, Edge, SourceSpan, Value } from '../targets/component-ir.ts';
import { mapValue, orderedBlocks, successors } from './walk.ts';

/**
 * A behavior body as structured statements. The semantic IR keeps a CFG because
 * analyses want one; a printer wants what an author would have written. A join
 * variable is assigned on every path before it is read.
 */
export type Statement = { readonly source: SourceSpan } & (
  | { readonly kind: 'let'; readonly binding: Binding; readonly value: Value }
  | { readonly kind: 'assign'; readonly target: Binding; readonly value: Value }
  | { readonly kind: 'write' | 'emit'; readonly target: string; readonly value: Value }
  | { readonly kind: 'invoke'; readonly fn: string; readonly args: readonly Value[] }
  | { readonly kind: 'start'; readonly task: string; readonly args: readonly Value[] }
  | { readonly kind: 'cancel'; readonly task: string }
  | {
      readonly kind: 'if';
      readonly condition: Value;
      readonly then: readonly Statement[];
      readonly else: readonly Statement[];
    }
  | {
      readonly kind: 'presence';
      readonly value: Value;
      /** Bound to the proven payload inside `present`. */
      readonly payload: Binding;
      readonly present: readonly Statement[];
      readonly omitted: readonly Statement[];
    }
  | {
      readonly kind: 'match';
      readonly value: Value;
      readonly cases: readonly {
        readonly tag: string;
        /** Bound to the case's fields inside `body`. */
        readonly payload: Binding;
        readonly body: readonly Statement[];
      }[];
    }
  | { readonly kind: 'return'; readonly value?: Value }
  | { readonly kind: 'fail'; readonly reason: string }
);

export interface StructuredBody {
  readonly joins: readonly Binding[];
  readonly statements: readonly Statement[];
}

class Unstructured extends Error {}

function negate(condition: Value): Value {
  return condition.kind === 'not' ? condition.value : { kind: 'not', value: condition };
}

/**
 * Recover `if`, `match` and early return from an acyclic CFG. Returns undefined
 * when control does not nest, or when the behavior suspends; the printer then
 * keeps the block form. Every reached block is emitted exactly once.
 */
export function structureBehavior(fn: Behavior): StructuredBody | undefined {
  const order = orderedBlocks(fn);
  if (order.some((block) => block.end.kind === 'await')) return undefined;
  const byId = new Map(order.map((block) => [block.id, block]));
  const position = new Map(order.map((block, index) => [block.id, index]));
  const incoming = new Map<string, number>();
  for (const block of order) {
    for (const edge of successors(block.end))
      incoming.set(edge.block, (incoming.get(edge.block) ?? 0) + 1);
  }
  // Blocks reachable from each block, itself included.
  const reach = new Map<string, Set<string>>();
  for (let index = order.length - 1; index >= 0; index--) {
    const block = order[index]!;
    const set = new Set([block.id]);
    for (const edge of successors(block.end)) for (const id of reach.get(edge.block)!) set.add(id);
    reach.set(block.id, set);
  }
  const emitted = new Set<string>();
  const joins: Binding[] = [];
  /** The construct whose arms assign each join. Its position bounds what the join may alias. */
  const homes = new Map<string, Statement>();
  let synthetic = 0;

  /** The earliest block two or more arms can reach, else the enclosing join. */
  function mergeOf(edges: readonly Edge[], stop: string | undefined): string | undefined {
    const counts = new Map<string, number>();
    for (const edge of edges)
      for (const id of reach.get(edge.block)!) counts.set(id, (counts.get(id) ?? 0) + 1);
    let merge: string | undefined;
    for (const [id, count] of counts) {
      if (count < 2) continue;
      if (merge === undefined || position.get(id)! < position.get(merge)!) merge = id;
    }
    return merge ?? stop;
  }

  /** Follow an edge. Returns whether control falls through to `stop`. */
  function flow(
    edge: Edge,
    payload: Binding | undefined,
    stop: string | undefined,
    source: SourceSpan,
    out: Statement[]
  ): boolean {
    const target = byId.get(edge.block)!;
    const offset = payload ? 1 : 0;
    const explicit = target.params.slice(offset);
    if (target.id === stop) {
      if (payload)
        out.push({
          kind: 'assign',
          source,
          target: target.params[0]!,
          value: { kind: 'local', id: payload.id },
        });
      for (const [index, binding] of explicit.entries())
        out.push({ kind: 'assign', source, target: binding, value: edge.args[index]! });
      return true;
    }
    if (incoming.get(target.id) !== 1) throw new Unstructured();
    for (const [index, binding] of explicit.entries())
      out.push({ kind: 'let', source, binding, value: edge.args[index]! });
    return emit(target, stop, out);
  }

  /** The binding an arm's implicit edge value takes. A block entered only by this
   * arm receives it directly; a join receives it through an assignment. */
  function payloadOf(edge: Edge, merge: string | undefined): Binding {
    const target = byId.get(edge.block)!;
    const formal = target.params[0]!;
    if (target.id !== merge && incoming.get(target.id) === 1) return formal;
    return { ...formal, id: `${formal.id}#edge${synthetic++}` };
  }

  function emit(block: Block, stop: string | undefined, out: Statement[]): boolean {
    if (emitted.has(block.id)) throw new Unstructured();
    emitted.add(block.id);
    for (const op of block.instructions) out.push(op);
    const end = block.end;
    switch (end.kind) {
      case 'return':
        out.push(
          end.value === undefined
            ? { kind: 'return', source: end.source }
            : { kind: 'return', source: end.source, value: end.value }
        );
        return false;
      case 'fail':
        out.push({ kind: 'fail', source: end.source, reason: end.reason });
        return false;
      case 'jump':
        return flow(end.to, undefined, stop, end.source, out);
      case 'branch': {
        const merge = mergeOf([end.yes, end.no], stop);
        const yes: Statement[] = [];
        const no: Statement[] = [];
        const yesFalls = flow(end.yes, undefined, merge, end.source, yes);
        const noFalls = flow(end.no, undefined, merge, end.source, no);
        // An arm that always leaves needs no `else`: the rest follows it.
        let construct: Statement;
        if (!yesFalls) {
          construct = {
            kind: 'if',
            source: end.source,
            condition: end.condition,
            then: yes,
            else: [],
          };
          out.push(construct, ...no);
        } else if (!noFalls) {
          construct = {
            kind: 'if',
            source: end.source,
            condition: negate(end.condition),
            then: no,
            else: [],
          };
          out.push(construct, ...yes);
        } else {
          construct = {
            kind: 'if',
            source: end.source,
            condition: end.condition,
            then: yes,
            else: no,
          };
          out.push(construct);
        }
        return continueAt(merge, stop, yesFalls || noFalls, construct, out);
      }
      case 'presence': {
        const merge = mergeOf([end.present, end.omitted], stop);
        const payload = payloadOf(end.present, merge);
        const present: Statement[] = [];
        const omitted: Statement[] = [];
        const presentFalls = flow(end.present, payload, merge, end.source, present);
        const omittedFalls = flow(end.omitted, undefined, merge, end.source, omitted);
        const hoist = !presentFalls;
        const construct: Statement = {
          kind: 'presence',
          source: end.source,
          value: end.value,
          payload,
          present,
          omitted: hoist ? [] : omitted,
        };
        out.push(construct);
        if (hoist) out.push(...omitted);
        return continueAt(merge, stop, presentFalls || omittedFalls, construct, out);
      }
      case 'match': {
        const edges = end.cases.map((item) => item.to);
        const merge = mergeOf(edges, stop);
        let falls = false;
        const cases = end.cases.map((item) => {
          const payload = payloadOf(item.to, merge);
          const body: Statement[] = [];
          if (flow(item.to, payload, merge, end.source, body)) falls = true;
          return { tag: item.tag, payload, body };
        });
        const construct: Statement = { kind: 'match', source: end.source, value: end.value, cases };
        out.push(construct);
        return continueAt(merge, stop, falls, construct, out);
      }
      case 'await':
        throw new Unstructured();
    }
  }

  function continueAt(
    merge: string | undefined,
    stop: string | undefined,
    falls: boolean,
    construct: Statement,
    out: Statement[]
  ): boolean {
    if (!falls) return false;
    if (merge === undefined || merge === stop) return true;
    const block = byId.get(merge)!;
    joins.push(...block.params);
    for (const binding of block.params) homes.set(binding.id, construct);
    return emit(block, stop, out);
  }

  const statements: Statement[] = [];
  try {
    emit(byId.get(fn.entry)!, undefined, statements);
  } catch (error) {
    if (error instanceof Unstructured) return undefined;
    throw error;
  }
  if (emitted.size !== order.length) return undefined;
  return simplify({ joins, statements }, fn.params, homes);
}

function sameAtom(left: Value, right: Value): boolean {
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case 'local':
      return left.id === (right as typeof left).id;
    case 'bool':
      return left.value === (right as typeof left).value;
    case 'text':
      return left.value === (right as typeof left).value;
    case 'number':
      return left.bits === (right as typeof left).bits;
    case 'literal-text':
      return left.type === (right as typeof left).type;
    default:
      return false;
  }
}

function mapStatements(
  list: readonly Statement[],
  value: (value: Value) => Value,
  keep: (statement: Statement) => boolean,
  replaced: Map<Statement, Statement>
): Statement[] {
  const out: Statement[] = [];
  const push = (from: Statement, to: Statement) => {
    replaced.set(from, to);
    out.push(to);
  };
  for (const item of list) {
    if (!keep(item)) continue;
    switch (item.kind) {
      case 'let':
      case 'assign':
      case 'write':
      case 'emit':
        out.push({ ...item, value: mapValue(item.value, value) });
        break;
      case 'invoke':
      case 'start':
        out.push({ ...item, args: item.args.map((arg) => mapValue(arg, value)) });
        break;
      case 'if':
        push(item, {
          ...item,
          condition: mapValue(item.condition, value),
          then: mapStatements(item.then, value, keep, replaced),
          else: mapStatements(item.else, value, keep, replaced),
        });
        break;
      case 'presence':
        push(item, {
          ...item,
          value: mapValue(item.value, value),
          present: mapStatements(item.present, value, keep, replaced),
          omitted: mapStatements(item.omitted, value, keep, replaced),
        });
        break;
      case 'match':
        push(item, {
          ...item,
          value: mapValue(item.value, value),
          cases: item.cases.map((arm) => ({
            ...arm,
            body: mapStatements(arm.body, value, keep, replaced),
          })),
        });
        break;
      case 'return':
        out.push(item.value === undefined ? item : { ...item, value: mapValue(item.value, value) });
        break;
      default:
        out.push(item);
    }
  }
  return out;
}

/**
 * Copy propagation on the structured form, where a name is visible after its
 * declaration as in the printed source. The block form passes every value that
 * crosses a block through a parameter; most of those are plain copies.
 */
function simplify(
  body: StructuredBody,
  params: readonly Binding[],
  initialHomes: ReadonlyMap<string, Statement>
): StructuredBody {
  let { joins, statements } = body;
  let homes = new Map(initialHomes);
  for (;;) {
    // A `let` that renames another immutable local is that local.
    const renames = new Map<string, Value>();
    const joinIds = new Set(joins.map((binding) => binding.id));
    (function find(list: readonly Statement[]): void {
      for (const item of list) {
        if (item.kind === 'let' && item.value.kind === 'local' && !joinIds.has(item.value.id))
          renames.set(item.binding.id, item.value);
        else if (item.kind === 'if') (find(item.then), find(item.else));
        else if (item.kind === 'presence') (find(item.present), find(item.omitted));
        else if (item.kind === 'match') for (const arm of item.cases) find(arm.body);
      }
    })(statements);

    // A join that receives the same visible value on every path is that value.
    const assigned = new Map<string, Value[]>();
    const visibleAt = new Map<Statement, Set<string>>();
    (function scan(list: readonly Statement[], visible: Set<string>): void {
      const scope = new Set(visible);
      for (const item of list) {
        if ([...homes.values()].includes(item)) visibleAt.set(item, new Set(scope));
        switch (item.kind) {
          case 'let':
            scope.add(item.binding.id);
            break;
          case 'assign': {
            const values = assigned.get(item.target.id);
            if (values) values.push(item.value);
            else assigned.set(item.target.id, [item.value]);
            break;
          }
          case 'if':
            scan(item.then, scope);
            scan(item.else, scope);
            break;
          case 'presence':
            scan(item.present, new Set([...scope, item.payload.id]));
            scan(item.omitted, scope);
            break;
          case 'match':
            for (const arm of item.cases) scan(arm.body, new Set([...scope, arm.payload.id]));
            break;
        }
      }
    })(statements, new Set(params.map((binding) => binding.id)));
    const resolve = (value: Value): Value => {
      let current = value;
      while (current.kind === 'local' && renames.has(current.id))
        current = renames.get(current.id)!;
      return current;
    };
    for (const join of joins) {
      const values = assigned.get(join.id)?.map(resolve);
      const home = homes.get(join.id);
      if (!values?.length || !home) continue;
      const [first] = values;
      if (!values.every((value) => sameAtom(value, first!))) continue;
      if (first!.kind === 'local' && !visibleAt.get(home)?.has(first!.id)) continue;
      renames.set(join.id, first!);
    }
    if (!renames.size) break;

    const replaced = new Map<Statement, Statement>();
    statements = mapStatements(
      statements,
      (value) => (value.kind === 'local' ? resolve(value) : value),
      (item) =>
        !(item.kind === 'let' && renames.has(item.binding.id)) &&
        !(item.kind === 'assign' && renames.has(item.target.id)),
      replaced
    );
    joins = joins.filter((binding) => !renames.has(binding.id));
    homes = new Map(
      [...homes]
        .filter(([id]) => !renames.has(id))
        .map(([id, statement]) => [id, replaced.get(statement) ?? statement])
    );
  }
  statements = prune(statements);
  // A bare return that ends the body says nothing.
  const last = statements[statements.length - 1];
  if (last?.kind === 'return' && last.value === undefined) statements = statements.slice(0, -1);
  return { joins, statements };
}

/**
 * Drop conditions left with nothing to do, and turn an empty `then` around.
 * Dropping one also drops the evaluation of its subject. That is sound because
 * every IR value is total and free of effects: the validator rejects a failing
 * pure behavior. A value that can fail has to be kept here once the IR has one.
 */
function prune(list: readonly Statement[]): Statement[] {
  const out: Statement[] = [];
  for (const item of list) {
    if (item.kind === 'if') {
      const then = prune(item.then);
      const otherwise = prune(item.else);
      if (!then.length && !otherwise.length) continue;
      out.push(
        then.length
          ? { ...item, then, else: otherwise }
          : { ...item, condition: negate(item.condition), then: otherwise, else: [] }
      );
    } else if (item.kind === 'presence') {
      const present = prune(item.present);
      const omitted = prune(item.omitted);
      if (!present.length && !omitted.length) continue;
      out.push({ ...item, present, omitted });
    } else if (item.kind === 'match') {
      const cases = item.cases.map((arm) => ({ ...arm, body: prune(arm.body) }));
      if (cases.some((arm) => arm.body.length)) out.push({ ...item, cases });
    } else {
      out.push(item);
    }
  }
  return out;
}

/** A behavior that is one returned expression, cheap enough to print where it is used. */
export function inlineExpression(
  fn: Behavior,
  body: StructuredBody | undefined
): Value | undefined {
  if (!body || (fn.phase !== 'pure' && fn.phase !== 'init')) return undefined;
  if (body.joins.length || body.statements.length !== 1) return undefined;
  const [only] = body.statements;
  if (only!.kind !== 'return' || only!.value === undefined) return undefined;
  const value = only!.value;
  let size = 0;
  const uses = new Map<string, number>();
  (function count(node: Value): void {
    size++;
    switch (node.kind) {
      case 'local':
        uses.set(node.id, (uses.get(node.id) ?? 0) + 1);
        break;
      case 'not':
      case 'has-value':
      case 'member':
      case 'widen-text':
      case 'tag':
        count(node.value);
        break;
      case 'tagged':
        count(node.payload);
        break;
      case 'record':
        for (const field of node.fields) count(field.value);
        break;
      case 'binary':
        count(node.left);
        count(node.right);
        break;
      case 'call':
        for (const arg of node.args) count(arg);
        break;
    }
  })(value);
  if (size > 6) return undefined;
  for (const param of fn.params) if ((uses.get(param.id) ?? 0) > 1) return undefined;
  return value;
}
