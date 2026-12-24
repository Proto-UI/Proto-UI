import type { gpuiClosure } from '../gpui-bindings.ts';
import type { Expr, Item } from '../../emit/rust-ast.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { path } from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import {
  assign,
  cx,
  cxType,
  fn,
  keyType,
  param,
  provType,
  selfPath,
  selfRef,
  stmt,
} from './rust-ast-helpers.ts';
import { scopeProvider } from './scope-and-keys.ts';

export function buildKeyedRebindItems(
  ctx: GpuiComponentContext,
  hooks: { closure: typeof gpuiClosure }
): Item[] {
  const out: Item[] = [];
  const scopeVal = rPath('scope');
  const { b, keyed, queued, publish, boundProvider } = ctx;
  const { closure } = hooks;
  if (keyed) {
    // A different scope rebinds each consumed context whose provider changed, then publishes.
    const rebinds = b.contexts.map((k) =>
      b.optionalContexts.has(k)
        ? stmt({
            kind: 'if',
            cond: {
              kind: 'binary',
              op: '!=',
              left: boundProvider(selfPath, k),
              right: rMethod(scopeProvider(scopeVal, k), 'as_ref'),
            },
            then: {
              stmts: [
                assign(
                  rField(selfPath, `context_${k}`),
                  rMethod(rMethod(scopeProvider(scopeVal, k), 'as_ref'), 'map', [
                    closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
                  ])
                ),
              ],
            },
          })
        : stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('provider')] },
              expr: rBorrow(scopeProvider(scopeVal, k)),
            },
            then: {
              stmts: [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '!=',
                    left: rMethod(rField(selfPath, `context_${k}`), 'provider'),
                    right: rCall('Some', [rPath('provider')]),
                  },
                  then: {
                    stmts: [
                      assign(
                        rField(selfPath, `context_${k}`),
                        rCall(`Self::__pui_bind_${k}`, [rPath('provider'), cx])
                      ),
                    ],
                  },
                }),
              ],
            },
          })
    );
    out.push(
      fn(
        '__pui_rebind',
        [selfRef(true), param('scope', rType('ContextScope')), param('cx', cxType)],
        undefined,
        {
          stmts: [
            stmt({
              kind: 'if',
              cond: rMethod(rField(selfPath, 'scope'), 'same', [rBorrow(scopeVal)]),
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
            ...rebinds,
            assign(rField(selfPath, 'scope'), scopeVal),
            stmt(rMethod(selfPath, '__pui_publish', [cx])),
          ],
        }
      ),
      fn('__pui_publish', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: publish(queued),
      })
    );
  }
  return out;
}

export function buildContextBindingItems(ctx: GpuiComponentContext): Item[] {
  const out: Item[] = [];
  const { b, queued, variant, enqueue, boundProvider } = ctx;
  // A provider notification for the context still bound publishes it.
  for (const k of b.contexts) {
    const provider = rPath('provider'),
      owner = rPath('owner');
    const current: Expr = {
      kind: 'binary',
      op: '==',
      left: boundProvider(owner, k),
      right: rCall('Some', [rBorrow(provider)]),
    };
    out.push(
      fn(
        `__pui_bind_${k}`,
        [param('provider', { kind: 'ref', to: provType(k) }), param('cx', cxType)],
        rType('pc::BoundContext', [keyType(k)]),
        {
          stmts: [],
          tail: rCall('pc::BoundContext::bind', [
            provider,
            cx,
            {
              kind: 'closure',
              params: [
                { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                { pat: rIdent('provider') },
                { pat: rIdent('cx') },
              ],
              body: {
                kind: 'block',
                block: {
                  stmts: [
                    stmt({
                      kind: 'if',
                      cond: current,
                      then: {
                        stmts: [
                          stmt(
                            queued
                              ? enqueue(owner, variant(`Provider${k}`, [provider]), cx)
                              : rMethod(owner, '__pui_publish', [cx])
                          ),
                        ],
                      },
                    }),
                  ],
                },
              },
            },
          ]),
        }
      )
    );
  }
  return out;
}
