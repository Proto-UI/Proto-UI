import type { Behavior, Binding, SourceSpan, Value, ValueType } from '../targets/component-ir.ts';
import type { Statement, StructuredBody } from './structure.ts';
import { mapValue, visitValue } from './walk.ts';

type PostCommitEffect = Extract<
  Statement,
  { readonly kind: 'emit' | 'start' | 'cancel' | 'part-effect' }
>;

/**
 * A synchronous action segment whose transaction is settled at compile time.
 * The contract fixes what a segment lets others observe: its writes together,
 * then its effects, or nothing at all when it fails. This form says where each
 * of those happens, so a printer needs no draft, no effect queue and no rollback.
 */
export type SegmentStatement = { readonly source: SourceSpan } & (
  | { readonly kind: 'let'; readonly binding: Binding; readonly value: Value }
  | { readonly kind: 'assign'; readonly target: Binding; readonly value: Value }
  /** Publish one field here. Nothing later in the segment can fail. */
  | { readonly kind: 'publish'; readonly target: string; readonly value: Value }
  /** Set a field's working copy. A later failure discards it. */
  | { readonly kind: 'stage'; readonly target: string; readonly value: Value }
  /** Publish the working copies of these fields together. */
  | { readonly kind: 'commit'; readonly fields: readonly string[] }
  /** Deliver the effect and leave: nothing after it writes, fails or delivers. */
  | { readonly kind: 'emit'; readonly target: string; readonly value: Value }
  /** Evaluate all operands against the working view, publish these fields,
   * then deliver the effects in order and leave the segment. */
  | {
      readonly kind: 'post-commit';
      readonly fields: readonly string[];
      readonly effects: readonly PostCommitEffect[];
    }
  | {
      readonly kind: 'if';
      readonly condition: Value;
      readonly then: readonly SegmentStatement[];
      readonly else: readonly SegmentStatement[];
    }
  | {
      readonly kind: 'presence';
      readonly value: Value;
      readonly payload: Binding;
      readonly present: readonly SegmentStatement[];
      readonly omitted: readonly SegmentStatement[];
    }
  | {
      readonly kind: 'match';
      readonly value: Value;
      readonly cases: readonly {
        readonly tag: string;
        readonly payload: Binding;
        readonly body: readonly SegmentStatement[];
      }[];
    }
  | { readonly kind: 'return' }
  | { readonly kind: 'fail'; readonly reason: string }
);

export interface ResolvedSegment {
  readonly params: readonly Binding[];
  readonly joins: readonly Binding[];
  /** Fields read and written through a working copy for the whole segment. */
  readonly staged: readonly string[];
  readonly statements: readonly SegmentStatement[];
}

export type SegmentResolution =
  | { readonly kind: 'resolved'; readonly segment: ResolvedSegment }
  /** The schedule is explicit. A host needs a printer for this form to use it. */
  | {
      readonly kind: 'ordered-effects';
      readonly segment: ResolvedSegment;
      readonly taskEffects: boolean;
      readonly reason: string;
      readonly source: SourceSpan;
    }
  /** The segment keeps the general lowering, for the stated reason. */
  | { readonly kind: 'blocked'; readonly reason: string; readonly source: SourceSpan };

class Blocked extends Error {
  readonly source: SourceSpan;
  constructor(reason: string, source: SourceSpan) {
    super(reason);
    this.source = source;
  }
}

/** The types of an effect's operands, so a deferred effect can capture them. */
export interface EffectOperands {
  signal(id: string): ValueType;
  partParams?(id: string): readonly ValueType[];
  taskParams(id: string): readonly Binding[];
}

export interface StructuredBehavior {
  readonly fn: Behavior;
  readonly body: StructuredBody;
}

function hasReturn(list: readonly Statement[]): boolean {
  return list.some((item) => {
    if (item.kind === 'return') return true;
    if (item.kind === 'if') return hasReturn(item.then) || hasReturn(item.else);
    if (item.kind === 'presence') return hasReturn(item.present) || hasReturn(item.omitted);
    if (item.kind === 'match') return item.cases.some((arm) => hasReturn(arm.body));
    return false;
  });
}

/**
 * Resolve one action entry. A helper it invokes shares its segment, so the
 * helper's statements join the caller's before anything else is decided.
 * `observed` names the fields an outside observer reads while the segment runs,
 * on a host that notifies inside a write. A path that writes them twice would
 * show a state the segment never commits, so such a segment stages its writes.
 */
export function resolveSegment(
  entry: StructuredBehavior,
  structured: (fn: string) => StructuredBehavior | undefined,
  observed: ReadonlySet<string> = new Set(),
  readsHost = false,
  operands: EffectOperands
): SegmentResolution {
  try {
    const joins = [...entry.body.joins];
    let copies = 0;

    /** A copy of a helper's body with its own bindings, behind its arguments. */
    function instantiate(callee: StructuredBehavior, args: readonly Value[], source: SourceSpan) {
      const suffix = `@${copies++}`;
      const renamed = new Map<string, Binding>();
      const fresh = (binding: Binding): Binding => {
        const next = { ...binding, id: `${binding.id}${suffix}` };
        renamed.set(binding.id, next);
        return next;
      };
      const value = (expr: Value): Value =>
        mapValue(expr, (node) =>
          node.kind === 'local' && renamed.has(node.id)
            ? { kind: 'local', id: renamed.get(node.id)!.id }
            : node
        );
      const copy = (list: readonly Statement[]): Statement[] =>
        list.map((item): Statement => {
          switch (item.kind) {
            case 'let': {
              const bound = value(item.value);
              return { ...item, binding: fresh(item.binding), value: bound };
            }
            case 'assign':
              return {
                ...item,
                target: renamed.get(item.target.id) ?? item.target,
                value: value(item.value),
              };
            case 'write':
            case 'emit':
              return { ...item, value: value(item.value) };
            case 'part-effect':
            case 'invoke':
            case 'start':
              return { ...item, args: item.args.map(value) };
            case 'if':
              return {
                ...item,
                condition: value(item.condition),
                then: copy(item.then),
                else: copy(item.else),
              };
            case 'presence': {
              const subject = value(item.value);
              const payload = fresh(item.payload);
              return {
                ...item,
                value: subject,
                payload,
                present: copy(item.present),
                omitted: copy(item.omitted),
              };
            }
            case 'match': {
              const subject = value(item.value);
              return {
                ...item,
                value: subject,
                cases: item.cases.map((arm) => {
                  const payload = fresh(arm.payload);
                  return { ...arm, payload, body: copy(arm.body) };
                }),
              };
            }
            case 'return':
              return item.value === undefined ? item : { ...item, value: value(item.value) };
            default:
              return item;
          }
        });
      const bound: Statement[] = callee.fn.params.map((param, index) => ({
        kind: 'let',
        source,
        binding: fresh(param),
        value: args[index]!,
      }));
      for (const join of callee.body.joins) joins.push(fresh(join));
      return [...bound, ...copy(callee.body.statements)];
    }

    /** `tail` is true where leaving the list leaves the whole segment. */
    function inline(list: readonly Statement[], tail: boolean): Statement[] {
      const out: Statement[] = [];
      for (const [index, item] of list.entries()) {
        const next = list[index + 1];
        const last =
          tail &&
          (next === undefined ||
            (index === list.length - 2 && next.kind === 'return' && next.value === undefined));
        switch (item.kind) {
          case 'invoke': {
            const callee = structured(item.fn);
            if (!callee) throw new Blocked('an invoked helper keeps the block form', item.source);
            const body = { ...callee.body, statements: inline(callee.body.statements, true) };
            // The helper's `return` leaves the helper. Spliced into its caller it
            // would leave the caller, which is the same only at the caller's end.
            if (!last && hasReturn(body.statements))
              throw new Blocked('a helper returns early while its caller continues', item.source);
            out.push(...instantiate({ fn: callee.fn, body }, item.args, item.source));
            break;
          }
          case 'if':
            out.push({ ...item, then: inline(item.then, last), else: inline(item.else, last) });
            break;
          case 'presence':
            out.push({
              ...item,
              present: inline(item.present, last),
              omitted: inline(item.omitted, last),
            });
            break;
          case 'match':
            out.push({
              ...item,
              cases: item.cases.map((arm) => ({ ...arm, body: inline(arm.body, last) })),
            });
            break;
          default:
            out.push(item);
        }
      }
      return out;
    }

    const whole = live(inline(entry.body.statements, true), true).list;
    const facts: SegmentFacts = {
      observed,
      readsHost,
      failsAfterWrite: false,
      rewritesObserved: false,
      written: new Set(),
      taskEffects: false,
      deferred: new Set(),
    };
    scan(whole, { wrote: false, wroteObserved: false, open: [] }, facts);
    const staged =
      readsHost || facts.failsAfterWrite || facts.postCommit || facts.rewritesObserved
        ? [...facts.written]
        : [];
    let captures = 0;
    /** A deferred effect reads its operands where it stands, so later writes do not change them. */
    const freeze = (
      effect: PostCommitEffect
    ): { lets: SegmentStatement[]; effect: PostCommitEffect } => {
      if (effect.kind === 'cancel') return { lets: [], effect };
      const lets: SegmentStatement[] = [];
      const capture = (value: Value, name: string, type: ValueType): Value => {
        if (LITERALS.has(value.kind)) return value;
        const binding = { id: `${name}#effect@${captures++}`, name, type, source: effect.source };
        lets.push({ kind: 'let', source: effect.source, binding, value });
        return { kind: 'local', id: binding.id };
      };
      if (effect.kind === 'emit')
        return {
          lets,
          effect: {
            ...effect,
            value: capture(effect.value, 'payload', operands.signal(effect.target)),
          },
        };
      const params =
        effect.kind === 'part-effect'
          ? operands.partParams!(effect.edge)
          : operands.taskParams(effect.task).map((p) => p.type);
      return {
        lets,
        effect: {
          ...effect,
          args: effect.args.map((arg, index) => capture(arg, 'argument', params[index]!)),
        },
      };
    };
    const placed = place(sink(whole, facts.deferred, { left: 4 * size(whole) }), new Set(), [], {
      staging: staged.length > 0,
      readsHost,
      observed,
      deferred: facts.deferred,
      freeze,
    });
    const statements = [...placed.list];
    if (placed.falls && placed.pending.length)
      statements.push({
        kind: 'post-commit',
        source: entry.fn.binding.source,
        fields: [...placed.dirty],
        effects: placed.pending,
      });
    else if (placed.falls && placed.dirty.size)
      statements.push({
        kind: 'commit',
        source: entry.fn.binding.source,
        fields: [...placed.dirty],
      });
    const segment = { params: entry.fn.params, joins, staged, statements: tidy(statements) };
    if (facts.postCommit)
      return {
        kind: 'ordered-effects',
        segment,
        taskEffects: facts.taskEffects,
        reason: 'the segment needs ordered post-commit effects',
        source: facts.postCommit,
      };
    return { kind: 'resolved', segment };
  } catch (error) {
    if (error instanceof Blocked)
      return { kind: 'blocked', reason: error.message, source: error.source };
    throw error;
  }
}

/**
 * Failure-path analysis. A write or an effect that only failing paths follow is
 * never published or delivered, so it is not part of the segment at all.
 * `completes` says whether some path after the list reaches a successful exit.
 */
function live(
  list: readonly Statement[],
  completes: boolean
): { list: Statement[]; completes: boolean } {
  const out: Statement[] = [];
  let after = completes;
  for (let index = list.length - 1; index >= 0; index--) {
    const item = list[index]!;
    switch (item.kind) {
      case 'return':
        after = true;
        out.unshift(item);
        break;
      case 'fail':
        after = false;
        out.unshift(item);
        break;
      case 'if': {
        const then = live(item.then, after);
        const otherwise = live(item.else, after);
        out.unshift({ ...item, then: then.list, else: otherwise.list });
        after = then.completes || otherwise.completes;
        break;
      }
      case 'presence': {
        const present = live(item.present, after);
        const omitted = live(item.omitted, after);
        out.unshift({ ...item, present: present.list, omitted: omitted.list });
        after = present.completes || omitted.completes;
        break;
      }
      case 'match': {
        const cases = item.cases.map((arm) => ({ arm, result: live(arm.body, after) }));
        out.unshift({
          ...item,
          cases: cases.map(({ arm, result }) => ({ ...arm, body: result.list })),
        });
        after = cases.some(({ result }) => result.completes);
        break;
      }
      case 'write':
      case 'part-effect':
      case 'emit':
      case 'start':
        if (after) out.unshift(item);
        break;
      case 'cancel':
        if (after) {
          // Cancellation has no operands to capture and runs after commit.
          // Leave other effects and branches in their authored order.
          const boundary = out.findIndex(
            (next) => next.kind !== 'let' && next.kind !== 'assign' && next.kind !== 'write'
          );
          out.splice(boundary < 0 ? out.length : boundary, 0, item);
        }
        break;
      default:
        out.unshift(item);
    }
  }
  return { list: out, completes: after };
}

interface Seen {
  wrote: boolean;
  /** The path wrote a field an outside observer reads. */
  wroteObserved: boolean;
  /** Effect groups on this path, each named by its first effect. */
  open: readonly Statement[];
}

interface SegmentFacts {
  readonly readsHost: boolean;
  readonly observed: ReadonlySet<string>;
  failsAfterWrite: boolean;
  /** Some path writes observed fields twice. */
  rewritesObserved: boolean;
  written: Set<string>;
  taskEffects: boolean;
  postCommit?: SourceSpan;
  /** Effect groups something observable follows: they are delivered at the segment's exit. */
  deferred: Set<Statement>;
}

function effectGroup(list: readonly Statement[], start: number): PostCommitEffect[] {
  const effects: PostCommitEffect[] = [];
  for (let index = start; index < list.length; index++) {
    const item = list[index]!;
    if (
      item.kind !== 'emit' &&
      item.kind !== 'start' &&
      item.kind !== 'cancel' &&
      item.kind !== 'part-effect'
    )
      break;
    effects.push(item);
  }
  return effects;
}

/**
 * Check the order this form relies on along every path. A path delivers its
 * effects after its writes, in order, and none of them if it fails. An effect
 * group that a write, a failure or another effect follows is deferred: its
 * operands are read where it stands and it is delivered at the exit. A group
 * needs a working copy so all its operands can be prepared before publication.
 */
function scan(list: readonly Statement[], seen: Seen, facts: SegmentFacts): Seen | undefined {
  let current = seen;
  const merge = (arms: readonly (Seen | undefined)[]): Seen | undefined => {
    const falling = arms.filter((arm): arm is Seen => arm !== undefined);
    if (!falling.length) return undefined;
    return {
      wrote: falling.some((arm) => arm.wrote),
      wroteObserved: falling.some((arm) => arm.wroteObserved),
      open: [...new Set(falling.flatMap((arm) => arm.open))],
    };
  };
  const defer = (): void => {
    for (const group of current.open) {
      facts.deferred.add(group);
      facts.postCommit ??= group.source;
    }
  };
  for (let index = 0; index < list.length; index++) {
    const item = list[index]!;
    switch (item.kind) {
      case 'write':
        defer();
        facts.written.add(item.target);
        if (facts.observed.has(item.target)) {
          if (current.wroteObserved) facts.rewritesObserved = true;
          current = { ...current, wroteObserved: true };
        }
        current = { ...current, wrote: true };
        break;
      case 'part-effect':
      case 'emit':
      case 'start':
      case 'cancel': {
        defer();
        const effects = effectGroup(list, index);
        facts.taskEffects ||= effects.some(
          (effect) => effect.kind === 'start' || effect.kind === 'cancel'
        );
        if (
          effects.length > 1 ||
          item.kind !== 'emit' ||
          (facts.readsHost && current.wrote) ||
          current.wroteObserved
        )
          facts.postCommit ??= item.source;
        index += effects.length - 1;
        current = { ...current, open: [...current.open, item] };
        break;
      }
      case 'invoke':
        throw new Blocked('an invoked helper was not resolved', item.source);
      case 'fail':
        // A failure discards the effects before it, so they wait for the exit.
        defer();
        if (current.wrote) facts.failsAfterWrite = true;
        return undefined;
      case 'return':
        if (item.value !== undefined) throw new Blocked('an action returns a value', item.source);
        return undefined;
      case 'if': {
        const merged = merge([scan(item.then, current, facts), scan(item.else, current, facts)]);
        if (!merged) return undefined;
        current = merged;
        break;
      }
      case 'presence': {
        const merged = merge([
          scan(item.present, current, facts),
          scan(item.omitted, current, facts),
        ]);
        if (!merged) return undefined;
        current = merged;
        break;
      }
      case 'match': {
        const merged = merge(item.cases.map((arm) => scan(arm.body, current, facts)));
        if (!merged) return undefined;
        current = merged;
        break;
      }
    }
  }
  return current;
}

function holdsDeferred(list: readonly Statement[], deferred: ReadonlySet<Statement>): boolean {
  return list.some((item) => {
    if (deferred.has(item)) return true;
    if (item.kind === 'if')
      return holdsDeferred(item.then, deferred) || holdsDeferred(item.else, deferred);
    if (item.kind === 'presence')
      return holdsDeferred(item.present, deferred) || holdsDeferred(item.omitted, deferred);
    if (item.kind === 'match') return item.cases.some((arm) => holdsDeferred(arm.body, deferred));
    return false;
  });
}

function size(list: readonly Statement[]): number {
  let count = 0;
  for (const item of list) {
    count += 1;
    if (item.kind === 'if') count += size(item.then) + size(item.else);
    else if (item.kind === 'presence') count += size(item.present) + size(item.omitted);
    else if (item.kind === 'match') for (const arm of item.cases) count += size(arm.body);
  }
  return count;
}

/** Whether control can reach the end of the list. */
function falls(list: readonly Statement[]): boolean {
  const last = list[list.length - 1];
  if (!last) return true;
  if (last.kind === 'return' || last.kind === 'fail') return false;
  if (last.kind === 'if') return falls(last.then) || falls(last.else);
  if (last.kind === 'presence') return falls(last.present) || falls(last.omitted);
  if (last.kind === 'match') return last.cases.some((arm) => falls(arm.body));
  return true;
}

/**
 * A branch that defers an effect on some arms gives each falling arm its own
 * copy of what follows and its own exit, so every exit knows the effects its
 * path holds. Each such branch doubles the paths after it, so the copies may
 * add at most four times the segment's statements; past that the segment is
 * blocked rather than grown without bound.
 */
function sink(
  list: readonly Statement[],
  deferred: ReadonlySet<Statement>,
  budget: { left: number }
): Statement[] {
  const out: Statement[] = [];
  for (let index = 0; index < list.length; index++) {
    const item = list[index]!;
    if (
      (item.kind !== 'if' && item.kind !== 'presence' && item.kind !== 'match') ||
      !holdsDeferred([item], deferred)
    ) {
      out.push(item);
      continue;
    }
    const tail: Statement[] = [...list.slice(index + 1), { kind: 'return', source: item.source }];
    const bodies =
      item.kind === 'if'
        ? [item.then, item.else]
        : item.kind === 'presence'
          ? [item.present, item.omitted]
          : item.cases.map((arm) => arm.body);
    // The original tail is replaced by one copy, so each further falling arm adds one.
    const copies = bodies.filter(falls).length;
    budget.left -= Math.max(0, copies - 1) * size(tail);
    if (budget.left < 0)
      throw new Blocked('deferring its effects would copy too much of the segment', item.source);
    const arm = (body: readonly Statement[]) =>
      sink(falls(body) ? [...body, ...tail] : body, deferred, budget);
    if (item.kind === 'if') out.push({ ...item, then: arm(item.then), else: arm(item.else) });
    else if (item.kind === 'presence')
      out.push({ ...item, present: arm(item.present), omitted: arm(item.omitted) });
    else
      out.push({ ...item, cases: item.cases.map((each) => ({ ...each, body: arm(each.body) })) });
    return out;
  }
  return out;
}

/** Operands that read the same value wherever they are evaluated. */
const LITERALS: ReadonlySet<Value['kind']> = new Set([
  'bool',
  'number',
  'text',
  'tokens',
  'literal-text',
]);

interface Placed {
  readonly list: SegmentStatement[];
  /** Fields staged and not yet published on some path that reaches the end. */
  readonly dirty: ReadonlySet<string>;
  /** Deferred effects, operands captured, held for the exit. */
  readonly pending: readonly PostCommitEffect[];
  /** Whether control can run off the end of the list. */
  readonly falls: boolean;
}

interface Placing {
  readonly staging: boolean;
  readonly readsHost: boolean;
  readonly observed: ReadonlySet<string>;
  readonly deferred: ReadonlySet<Statement>;
  readonly freeze: (effect: PostCommitEffect) => {
    lets: SegmentStatement[];
    effect: PostCommitEffect;
  };
}

/**
 * Scalarize the write set and place commits at successful exits. A terminal
 * group holds its commit together with the effects it prepares before it. A
 * deferred group captures its operands where it stands and joins the effects
 * of the exit its path reaches.
 */
function place(
  list: readonly Statement[],
  start: ReadonlySet<string>,
  held: readonly PostCommitEffect[],
  how: Placing
): Placed {
  const out: SegmentStatement[] = [];
  let dirty = start;
  let pending = held;
  const left = (): Placed => ({ list: out, dirty: new Set(), pending: [], falls: false });
  const deliver = (source: SourceSpan, effects: readonly PostCommitEffect[]): void => {
    out.push({ kind: 'post-commit', source, fields: [...dirty], effects });
  };
  const commit = (source: SourceSpan): void => {
    if (dirty.size) out.push({ kind: 'commit', source, fields: [...dirty] });
  };
  const join = (arms: readonly Placed[], source: SourceSpan): boolean => {
    const falling = arms.filter((arm) => arm.falls);
    if (!falling.length) return false;
    const [first] = falling;
    const same = falling.every(
      (arm) =>
        arm.pending.length === first!.pending.length &&
        arm.pending.every((effect, index) => effect === first!.pending[index])
    );
    // Sinking gives a branch that defers its own exits, so falling arms hold what they were given.
    if (!same) throw new Blocked('branches that fall through hold different effects', source);
    dirty = new Set(falling.flatMap((arm) => [...arm.dirty]));
    pending = first!.pending;
    return true;
  };
  const nested = (body: readonly Statement[]) => place(body, dirty, pending, how);
  for (const [index, item] of list.entries()) {
    switch (item.kind) {
      case 'let':
      case 'assign':
        out.push(item);
        break;
      case 'write':
        if (how.staging) {
          out.push({ kind: 'stage', source: item.source, target: item.target, value: item.value });
          dirty = new Set([...dirty, item.target]);
        } else {
          out.push({
            kind: 'publish',
            source: item.source,
            target: item.target,
            value: item.value,
          });
        }
        break;
      case 'part-effect':
      case 'emit':
      case 'start':
      case 'cancel': {
        const effects = effectGroup(list, index);
        if (how.deferred.has(item)) {
          const frozen = effects.map(how.freeze);
          for (const each of frozen) out.push(...each.lets);
          pending = [...pending, ...frozen.map((each) => each.effect)];
          // The loop skips the rest of the group: entries() cannot jump, so recurse on what follows.
          const rest = place(list.slice(index + effects.length), dirty, pending, how);
          return { ...rest, list: [...out, ...rest.list] };
        }
        const wroteObserved = [...dirty].some((field) => how.observed.has(field));
        if (pending.length) deliver(item.source, [...pending, ...effects]);
        else if (
          effects.length === 1 &&
          item.kind === 'emit' &&
          !(how.readsHost && dirty.size) &&
          !wroteObserved
        ) {
          commit(item.source);
          out.push(item);
        } else deliver(item.source, effects);
        return left();
      }
      case 'return':
        if (pending.length) deliver(item.source, pending);
        else {
          commit(item.source);
          out.push({ kind: 'return', source: item.source });
        }
        return left();
      case 'fail':
        // A failure delivers none of the effects its path held.
        out.push({ kind: 'fail', source: item.source, reason: item.reason });
        return left();
      case 'if': {
        const then = nested(item.then);
        const otherwise = nested(item.else);
        out.push({ ...item, then: then.list, else: otherwise.list });
        if (!join([then, otherwise], item.source)) return left();
        break;
      }
      case 'presence': {
        const present = nested(item.present);
        const omitted = nested(item.omitted);
        out.push({ ...item, present: present.list, omitted: omitted.list });
        if (!join([present, omitted], item.source)) return left();
        break;
      }
      case 'match': {
        const arms = item.cases.map((arm) => nested(arm.body));
        out.push({
          ...item,
          cases: item.cases.map((arm, index) => ({ ...arm, body: arms[index]!.list })),
        });
        if (!join(arms, item.source)) return left();
        break;
      }
    }
  }
  return { list: out, dirty, pending, falls: true };
}

function uses(list: readonly SegmentStatement[], used: Set<string>): void {
  const note = (value: Value): void =>
    visitValue(value, (node) => {
      if (node.kind === 'local') used.add(node.id);
    });
  for (const item of list) {
    switch (item.kind) {
      case 'let':
      case 'assign':
      case 'publish':
      case 'stage':
      case 'emit':
        note(item.value);
        break;
      case 'post-commit':
        for (const effect of item.effects) {
          if (effect.kind === 'emit') note(effect.value);
          if (effect.kind === 'start' || effect.kind === 'part-effect') effect.args.forEach(note);
        }
        break;
      case 'if':
        note(item.condition);
        uses(item.then, used);
        uses(item.else, used);
        break;
      case 'presence':
        note(item.value);
        uses(item.present, used);
        uses(item.omitted, used);
        break;
      case 'match':
        note(item.value);
        for (const arm of item.cases) uses(arm.body, used);
        break;
    }
  }
}

/** Drop names nothing reads any more, conditions left empty and a closing bare return. */
function tidy(statements: readonly SegmentStatement[]): SegmentStatement[] {
  let current = [...statements];
  for (;;) {
    const used = new Set<string>();
    uses(current, used);
    let changed = false;
    const sweep = (list: readonly SegmentStatement[]): SegmentStatement[] => {
      const out: SegmentStatement[] = [];
      for (const item of list) {
        if (item.kind === 'let' && !used.has(item.binding.id)) {
          changed = true;
        } else if (item.kind === 'if') {
          const then = sweep(item.then);
          const otherwise = sweep(item.else);
          if (!then.length && !otherwise.length) changed = true;
          else if (then.length) out.push({ ...item, then, else: otherwise });
          else
            out.push({
              ...item,
              condition:
                item.condition.kind === 'not'
                  ? item.condition.value
                  : { kind: 'not', value: item.condition },
              then: otherwise,
              else: [],
            });
        } else if (item.kind === 'presence') {
          const present = sweep(item.present);
          const omitted = sweep(item.omitted);
          if (!present.length && !omitted.length) changed = true;
          else out.push({ ...item, present, omitted });
        } else if (item.kind === 'match') {
          const cases = item.cases.map((arm) => ({ ...arm, body: sweep(arm.body) }));
          if (cases.some((arm) => arm.body.length)) out.push({ ...item, cases });
          else changed = true;
        } else {
          out.push(item);
        }
      }
      return out;
    };
    current = sweep(current);
    if (!changed) break;
  }
  if (current[current.length - 1]?.kind === 'return') current.pop();
  return current;
}
