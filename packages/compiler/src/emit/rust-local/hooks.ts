/** Construction, observer and input-publication hooks of a lowered Rust body. */
import { path, withRustOrigin, type Stmt } from '../rust-ast.ts';
import { rBorrow, rIdent, rMethod, rPath } from '../rust-data.ts';
import type { RustBody } from '../rust-local.ts';
import type { BodyLoweringContext } from './flow-host.ts';

export function createBodyStorageHooks(
  ctx: BodyLoweringContext
): Pick<
  RustBody,
  'fieldInits' | 'observerInits' | 'propsChanged' | 'acceptInputs' | 'observeInputs'
> {
  const {
    body,
    x,
    value,
    watched,
    observerValue,
    beh,
    info,
    types,
    host,
    propIds,
    orExprs,
    places,
    storage,
    copy,
    prepareObservers,
  } = ctx;
  return {
    fieldInits: () =>
      body.fields.map((f, i) =>
        withRustOrigin(
          {
            kind: 'let',
            pat: rIdent(`field_${i}`),
            init: x.own(value(f.init, 'new'), f.binding.type),
          },
          f.binding.source,
          f.binding.name
        )
      ),

    observerInits: () =>
      watched.map((id, i) =>
        withRustOrigin(
          {
            kind: 'let',
            pat: rIdent(`observer_value_${i}`),
            init: observerValue(id, 'new'),
          },
          beh(id).binding.source,
          beh(id).binding.name
        )
      ),

    propsChanged: () => {
      const tests = body.props.flatMap((p, i) =>
        info.viewReads.has(p.id)
          ? [
              types.differs(
                p.type,
                host.storage.prop(propIds[i]!, 'self'),
                host.storage.prop(propIds[i]!, 'new')
              ),
            ]
          : []
      );
      return tests.length ? orExprs(tests) : undefined;
    },

    acceptInputs: () =>
      info.inputPublication.controlled.map((pair): Stmt => {
        const v = rPath('value');
        const local = places.get(pair.local)!;
        return withRustOrigin(
          {
            kind: 'expr',
            expr: {
              kind: 'if',
              cond: {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('value')] },
                expr: rBorrow(storage(pair.prop, 'self')),
              },
              then: {
                stmts: [
                  {
                    kind: 'expr',
                    expr: host.storage.writeField(
                      local.index,
                      copy(local.type) ? { kind: 'unary', op: '*', expr: v } : rMethod(v, 'clone')
                    ),
                  },
                ],
              },
            },
          },
          pair.source
        );
      }),

    observeInputs: () => {
      const obs = prepareObservers(info.inputPublication.bindings);
      return [...obs.checks, ...obs.schedule];
    },
  };
}
