import ts from 'typescript';
import { unwrap } from '../frontend.ts';
import { walkExpr, walkStmts, type Binding } from '../ir.ts';
import type { BehaviorEnv } from './behavior-expr.ts';
import { fail, type CompBuilder } from './context.ts';

export function isActionContext(env: BehaviorEnv, receiver: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(receiver) &&
    receiver.name.text === 'context' &&
    env.isCtx(unwrap(receiver.expression))
  );
}

export function contextLocation(
  env: BehaviorEnv,
  at: ts.Expression
): { kind: 'context' | 'state'; binding: Binding } {
  const { host, comp } = env;
  env.effectful(at);
  env.requireStableRead(at);
  const key = host.ctxKeyOf(host.valueAt(comp, at, env.bound), at).binding;
  const provider = comp.provides.find((item) => item.key === key.id);
  if (!provider) {
    const read = comp.consumes.find((item) => item.key === key.id && !item.optional);
    if (!read)
      fail(
        'producer/context',
        at,
        'Declare a required consumer or local provider before this action.'
      );
    (comp.actionConsumers ??= new Map()).set(key.id, at);
    return { kind: 'context', binding: read.binding };
  }
  const existing = comp.actionProviders?.get(key.id);
  if (existing) return { kind: 'state', binding: existing.binding };

  // A stable provider is a per-instance seed. Give updates their own cell so they
  // never mutate the source state, and publish only through the normal commit.
  const projection = comp.behaviors.find((fn) => fn.binding.id === provider.fn)!;
  const first = projection.body[0];
  const unsupported = () =>
    fail(
      'producer/context',
      at,
      'Action access to a reactive provider needs a stable initial value.'
    );
  if (projection.body.length !== 1 || first?.kind !== 'return' || !first.value)
    return unsupported();
  const seeds = new Set<string>();
  walkExpr(first.value, (expr) => {
    if (expr.kind === 'state' && comp.fields.some((field) => field.binding.id === expr.id))
      seeds.add(expr.id);
    else if (!['lit', 'record', 'tagged', 'list'].includes(expr.kind)) unsupported();
  });
  const name = `provider_${key.name}`;
  const source = provider.source;
  const binding = { id: comp.nextId(name), name, type: key.type, source };
  const init = comp.nextId(`init_${name}`);
  comp.behaviors.push({
    ...projection,
    binding: { ...binding, name: `init_${name}`, id: init },
    phase: 'init',
  });
  comp.fields.push({ kind: 'state', binding, init });
  projection.body = [{ kind: 'return', value: { kind: 'state', id: binding.id }, source }];
  projection.dependencies = [binding.id];
  (comp.actionProviders ??= new Map()).set(key.id, { binding, seeds, at });
  return { kind: 'state', binding };
}

/** Later declarations can introduce writes or shadow a previously selected consumer. */
export function validateActionContexts(comp: CompBuilder): void {
  for (const [key, at] of comp.actionConsumers ?? [])
    if (comp.provides.some((item) => item.key === key))
      fail('producer/context', at, 'Declare the local provider before reading it in an action.');
  if (!comp.actionProviders) return;
  const mutable = new Set(comp.controlled.map((pair) => pair.local));
  for (const fn of comp.behaviors)
    walkStmts(fn.body, (stmt) => {
      if (stmt.kind === 'set') mutable.add(stmt.target);
    });
  for (const { seeds, at } of comp.actionProviders.values())
    for (const seed of seeds)
      if (mutable.has(seed))
        fail('producer/context', at, 'The initial state of an action-owned provider can change.');
}
