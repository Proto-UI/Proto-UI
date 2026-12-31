import type ts from 'typescript';
import type * as IR from '../ir.ts';
import { fail, type CompBuilder, type ProducerHost } from './context.ts';

export function defineCallbacks(
  host: ProducerHost,
  comp: CompBuilder,
  name: unknown,
  site: ts.CallExpression
): object {
  if (typeof name !== 'string') fail('producer/callbacks', site, 'Expected a callback list name.');
  const lists = (comp.callbackLists ??= new Map());
  const existing = lists.get(name);
  if (existing) return existing.handle;
  const arg = site.typeArguments?.[0];
  const tuple = arg && host.checker.getTypeFromTypeNode(arg);
  if (!tuple || !host.checker.isTupleType(tuple))
    fail('producer/callbacks', site, 'Specify the callback argument tuple.');
  const source = host.spanOf(site);
  const payload = host.checker
    .getTypeArguments(tuple as ts.TypeReference)
    .map((type) => host.lowerType(type, site));
  const params = payload.map((type, index) => ({
    id: `p_${index}`,
    name: `arg${index}`,
    type,
    source,
  }));
  const id = comp.nextId('dispatch');
  const body: IR.Stmt[] = [];
  const seen = new Set<unknown>();
  comp.behaviors.push({
    binding: { id, name, type: 'unit', source },
    phase: 'action',
    params,
    body,
    dependencies: [],
  });
  const subscribe = host.authFn('callbacks.subscribe', (at, callback) => {
    if (typeof callback !== 'function') return false;
    if (seen.has(callback)) return true;
    const message = 'Expected a static callback.';
    const fn =
      host.fnOf(callback, at, 'producer/callbacks', message) ??
      fail('producer/callbacks', at, message);
    const handler = host.lowerBehavior(
      comp,
      comp.nextId('subscriber'),
      name,
      'action',
      fn.decl,
      'unit',
      {
        ...fn,
        ctxSyms: host.callbackContext(fn.decl),
        argTypes: payload,
      }
    );
    comp.behaviors.push(handler);
    body.push({
      kind: 'call',
      effect: 'invoke',
      fn: handler.binding.id,
      source: host.spanOf(at),
      args: params.slice(0, handler.params.length).map((param) => ({ kind: 'ref', id: param.id })),
    });
    seen.add(callback);
    return true;
  });
  const handle = host.handle({ kind: 'callbacks', id, payload }, host.run.obj({ subscribe }));
  lists.set(name, { handle, source });
  return handle;
}
