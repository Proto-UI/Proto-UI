import {
  childExprs,
  componentBodies,
  mapExpr,
  rootBehaviorIds,
  stmtExprs,
  walkExpr,
  walkStmts,
  type ComponentBody,
  type ComponentIR,
  type Expr,
  type Stmt,
} from '../ir.ts';
import { writes } from '../semantic/local-writes.ts';
import { staticConstBool } from './body-facts.ts';
import { dynamicPairs } from './controlled-pairs.ts';

const readsParts = (expr: Expr): boolean =>
  expr.kind === 'capOp' || childExprs(expr).some(readsParts);

/** The kind that a local value has when the test holds, or fails: `value.kind === 'present'`. */
function kindTest(test: Expr, holds = true): { id: string; kind: string; is: boolean } | undefined {
  if (test.kind === 'unary' && test.op === 'not') return kindTest(test.value, !holds);
  if (test.kind !== 'bin' || (test.op !== 'eq' && test.op !== 'neq')) return undefined;
  const { left, right } = test;
  return left.kind === 'tag' &&
    left.value.kind === 'ref' &&
    right.kind === 'lit' &&
    right.value.kind === 'text'
    ? { id: left.value.id, kind: right.value.value, is: (test.op === 'eq') === holds }
    : undefined;
}

/** Whether no path leads past the statements. */
const ends = (stmts: readonly Stmt[]): boolean => {
  const last = stmts.at(-1);
  if (last?.kind === 'return' || last?.kind === 'fail' || last?.kind === 'exit') return true;
  return last?.kind === 'if' && ends(last.then) && ends(last.else);
};

function foldBody(body: ComponentBody): ComponentBody {
  // A helper that a setup branch chose can be a constant: "no field, so nothing to report". So can
  // a derived value that reads it.
  const constants = new Map<string, boolean>();
  let folded = body;
  for (;;) {
    const before = constants.size;
    for (const fn of folded.behaviors) {
      const last = fn.body.at(-1);
      const value =
        last?.kind === 'return' &&
        last.value &&
        fn.body.slice(0, -1).every((stmt) => stmt.kind === 'let' && !readsParts(stmt.value))
          ? staticConstBool(last.value)
          : undefined;
      if (value !== undefined) constants.set(fn.binding.id, value);
    }
    if (constants.size === before) return before ? withoutUnheard(folded) : body;
    folded = foldBehaviors(folded, constants);
  }
}

function foldBehaviors(
  body: ComponentBody,
  constants: ReadonlyMap<string, boolean> = new Map()
): ComponentBody {
  // A local that turned out constant is gone: each reader has its value.
  const locals = new Map<string, boolean>();
  const texts = new Map<string, string>();
  const text = (expr: Expr): string | undefined =>
    expr.kind === 'ref'
      ? texts.get(expr.id)
      : expr.kind === 'lit' && expr.value.kind === 'text'
        ? expr.value.value
        : undefined;
  /** Two texts that are both known, as after a helper took one of them as its argument. */
  const compared = (expr: Expr): boolean | undefined => {
    if (expr.kind !== 'bin' || (expr.op !== 'eq' && expr.op !== 'neq')) return undefined;
    const left = text(expr.left);
    const right = text(expr.right);
    return left === undefined || right === undefined
      ? undefined
      : (left === right) === (expr.op === 'eq');
  };
  // The kinds of local values that the tests around a place have settled.
  const kinds = new Map<string, string>();
  /**
   * The kind of a value that carries nothing. A kind with a payload is left to its tests, which
   * also open the payload to what follows them.
   */
  const emptyKind = (value: Expr): string | undefined =>
    value.kind === 'state'
      ? given.get(value.id)
      : value.kind === 'tagged' && value.payload.kind === 'record' && !value.payload.fields.length
        ? value.tag
        : undefined;
  // The empty kind that a state was given last on the way here.
  const given = new Map<string, string>();
  /** Reads statements that may not run to their end, or not at all. What they set is open after. */
  const apart = (stmts: readonly Stmt[]): Stmt[] => {
    const before = [...given];
    const out = statements(stmts);
    given.clear();
    for (const [id, kind] of before) given.set(id, kind);
    return out;
  };
  const forget = (stmts: readonly Stmt[]) => {
    const set = writes(stmts);
    if (set === 'everything') given.clear();
    else for (const id of set) given.delete(id);
    // An action that is not expanded here can set anything.
    walkStmts(stmts, (stmt) => {
      if (stmt.kind === 'call' && stmt.effect !== 'cap') given.clear();
    });
  };
  const known = (expr: Expr): boolean | undefined => {
    const test = kindTest(expr);
    const kind = test && kinds.get(test.id);
    return kind === undefined ? constant(expr) : (kind === test!.kind) === test!.is;
  };
  const constant = (expr: Expr): boolean | undefined =>
    expr.kind === 'ref' && locals.has(expr.id)
      ? locals.get(expr.id)
      : expr.kind === 'call' && !expr.args.some(readsParts)
        ? constants.get(expr.fn)
        : expr.kind === 'derived'
          ? constants.get(expr.id)
          : (staticConstBool(expr) ?? compared(expr));
  const within = <T>(test: Expr, holds: boolean, work: () => T): T => {
    const fact = kindTest(test, holds);
    if (!fact?.is || kinds.has(fact.id)) return work();
    kinds.set(fact.id, fact.kind);
    const result = work();
    kinds.delete(fact.id);
    return result;
  };
  const fold = (original: Expr): Expr => {
    const expr = mapExpr(original, fold);
    if (expr.kind === 'cond') {
      const test = known(expr.test);
      return test === undefined ? expr : test ? expr.then : expr.else;
    }
    if (expr.kind === 'bin' && (expr.op === 'and' || expr.op === 'or')) {
      const left = known(expr.left);
      // `and` goes on after true, and `or` after false.
      if (left !== undefined) return left === (expr.op === 'and') ? expr.right : expr.left;
      const right = known(expr.right);
      if (right === (expr.op === 'and')) return expr.left;
      if (right !== undefined && !readsParts(expr.left)) return expr.right;
      return expr;
    }
    const label = expr.kind === 'ref' ? texts.get(expr.id) : undefined;
    if (label !== undefined) return { kind: 'lit', value: { kind: 'text', value: label } };
    const value = /^(call|derived|ref|bin)$/.test(expr.kind) ? known(expr) : undefined;
    return value === undefined ? expr : { kind: 'lit', value: { kind: 'bool', value } };
  };
  const statements = (stmts: readonly Stmt[]): Stmt[] => {
    const out: Stmt[] = [];
    for (const stmt of stmts) {
      if (stmt.kind === 'if') {
        const test = fold(stmt.test);
        const value = known(test);
        if (value === undefined) {
          const then = within(test, true, () => apart(stmt.then));
          const otherwise = within(test, false, () => apart(stmt.else));
          out.push({ ...stmt, test, then, else: otherwise });
          for (const arm of [then, otherwise]) if (!ends(arm)) forget(arm);
          continue;
        }
        const arm = statements(value ? stmt.then : stmt.else);
        out.push(...arm);
        if (ends(arm)) break;
      } else if (stmt.kind === 'match') {
        out.push({
          ...stmt,
          value: fold(stmt.value),
          cases: stmt.cases.map((arm) => ({ ...arm, body: apart(arm.body) })),
        });
        forget(out.slice(-1));
      } else if (stmt.kind === 'scope') {
        out.push({ ...stmt, body: apart(stmt.body) });
        forget(out.slice(-1));
      } else if (stmt.kind === 'call' || stmt.kind === 'await') {
        out.push({ ...stmt, args: stmt.args.map(fold) });
        forget(out.slice(-1));
      } else if (stmt.kind === 'let') {
        const value = fold(stmt.value);
        const constant = staticConstBool(value);
        const known = text(value);
        const kind = emptyKind(value);
        if (kind !== undefined) kinds.set(stmt.binding.id, kind);
        if (known !== undefined) texts.set(stmt.binding.id, known);
        else if (constant === undefined) out.push({ ...stmt, value });
        else locals.set(stmt.binding.id, constant);
      } else if ('value' in stmt && stmt.value) {
        const value = fold(stmt.value);
        out.push({ ...stmt, value } as Stmt);
        if (stmt.kind !== 'set') continue;
        const kind = emptyKind(value);
        if (kind !== undefined) given.set(stmt.target, kind);
        else given.delete(stmt.target);
      } else {
        out.push(stmt);
        if (stmt.kind === 'commit') given.clear();
      }
    }
    return out;
  };
  return {
    ...body,
    behaviors: body.behaviors.map((fn) => ({ ...fn, body: apart(fn.body) })),
  };
}

/**
 * Drops what only the dropped arms kept alive: the cancellation of a task that nothing starts any
 * more, and the observers of state that nothing changes any more.
 */
function withoutUnheard(body: ComponentBody): ComponentBody {
  const facts = new Map(
    body.behaviors.map((fn) => {
      const uses = new Set<string>();
      const reads = new Set<string>();
      const writes = new Set<string>();
      const visit = (expr: Expr) =>
        walkExpr(expr, (node) => {
          if (node.kind === 'call') uses.add(node.fn);
          else if (node.kind === 'derived') uses.add(node.id);
          else if ('id' in node && node.kind !== 'ref') reads.add(node.id);
          else if (node.kind === 'capOp') reads.add(node.cap);
        });
      walkStmts(fn.body, (stmt) => {
        stmtExprs(stmt).forEach(visit);
        if (stmt.kind === 'set') writes.add(stmt.target);
        else if (stmt.kind === 'call' && stmt.effect !== 'cancel') uses.add(stmt.fn);
      });
      return [fn.binding.id, { uses, reads, writes }] as const;
    })
  );
  const reach = (roots: readonly string[]) => {
    const reached = new Set(roots);
    // Set iteration also visits what is added here.
    for (const id of reached) facts.get(id)?.uses.forEach((used) => reached.add(used));
    return reached;
  };
  const factsOf = (roots: readonly string[]) =>
    [...reach(roots)].flatMap((id) => facts.get(id) ?? []);
  const fields = new Set(body.fields.map((field) => field.binding.id));
  for (const pair of dynamicPairs(body)) fields.delete(pair.local);
  let observers: ComponentBody['observers'] = [];
  for (;;) {
    const roots = rootBehaviorIds({ ...body, observers });
    const written = new Set(factsOf(roots).flatMap((fact) => [...fact.writes]));
    const heard = (body.observers ?? []).filter((observer) =>
      factsOf(observer.watched).some(({ reads }) =>
        [...reads].some((id) => !fields.has(id) || written.has(id))
      )
    );
    if (heard.length > observers.length) {
      observers = heard;
      continue;
    }
    const reached = reach(roots);
    return {
      ...body,
      ...(body.observers ? { observers } : {}),
      behaviors: body.behaviors.map((fn) => ({
        ...fn,
        body: withoutCancels(fn.body, (task) => !reached.has(task)),
      })),
    };
  }
}

function withoutCancels(stmts: readonly Stmt[], idle: (task: string) => boolean): Stmt[] {
  return stmts.flatMap((stmt): Stmt[] => {
    if (stmt.kind === 'call' && stmt.effect === 'cancel' && idle(stmt.fn)) return [];
    if (stmt.kind === 'match')
      return [
        {
          ...stmt,
          cases: stmt.cases.map((arm) => ({ ...arm, body: withoutCancels(arm.body, idle) })),
        },
      ];
    if (stmt.kind !== 'if') return [stmt];
    const then = withoutCancels(stmt.then, idle);
    const otherwise = withoutCancels(stmt.else, idle);
    const emptied = !then.length && !otherwise.length && stmt.then.length + stmt.else.length > 0;
    return emptied && !readsParts(stmt.test) ? [] : [{ ...stmt, then, else: otherwise }];
  });
}

/** Puts the value of a constant helper where it is asked, and keeps the arm that it selects. */
export function foldConstantHelpers(ir: ComponentIR): ComponentIR {
  const [root, ...components] = componentBodies(ir).map(foldBody);
  return { ...ir, ...root, components };
}

/** Keeps the arm that a constant argument selects, once the helpers that took it are expanded. */
export function foldConstantArguments(ir: ComponentIR): ComponentIR {
  const [root, ...components] = componentBodies(ir).map((body) => foldBehaviors(body));
  return { ...ir, ...root, components };
}
