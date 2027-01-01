import type { gpuiClosure, gpuiReportFailure } from '../gpui-bindings.ts';
import type { Item, Stmt } from '../../emit/rust-ast.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import { cx, cxType, fn, param, queueField, selfPath, selfRef, stmt } from './rust-ast-helpers.ts';

export function buildReleaseItems(ctx: GpuiComponentContext): Item[] {
  const { queued, hasGeometry, hasAxis, hasScroll, releaseCaptures } = ctx;
  return [
    fn(
      '__pui_observe_release',
      [param('cx', { kind: 'ref', to: rType('Cx', [rType('Self')]) })],
      undefined,
      {
        stmts: [
          stmt(
            rMethod(
              rMethod(cx, 'on_release', [
                {
                  kind: 'closure',
                  params: [
                    { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                    { pat: rIdent('app') },
                  ],
                  body: rMethod(rPath('owner'), '__pui_release', [rPath('app')]),
                },
              ]),
              'detach'
            )
          ),
        ],
      }
    ),
    // Host captures are dropped after the update that releases the entity.
    fn(
      '__pui_release',
      [selfRef(true), param('app', { kind: 'ref', mut: true, to: rType('g::App') })],
      undefined,
      {
        stmts: [
          ...(queued
            ? [stmt(rMethod(rField(selfPath, 'publication'), 'retire', [rPath('app')]))]
            : []),
          ...(hasGeometry ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'dispose'))] : []),
          ...(hasAxis ? [stmt(rMethod(rField(selfPath, 'view_axis'), 'dispose'))] : []),
          ...(hasScroll ? [stmt(rMethod(rField(selfPath, 'scroll'), 'dispose'))] : []),
          ...releaseCaptures(rPath('app')),
        ],
      }
    ),
  ];
}

export function buildProviderRefreshItems(
  ctx: GpuiComponentContext,
  hooks: { closure: typeof gpuiClosure }
): Item[] {
  const out: Item[] = [];
  const { b, x, keyValue } = ctx;
  const { closure } = hooks;
  if (b.provides.some((p) => !p.fixed))
    out.push(
      fn('__pui_refresh', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: b.provides
          .filter((pr) => !pr.fixed)
          .flatMap((pr): Stmt[] => [
            {
              kind: 'let',
              pat: rIdent('value'),
              init: x.own(b.value(pr.fn, 'self'), keyValue(pr.key)),
            },
            stmt(
              rMethod(rField(selfPath, `provider_${pr.key}`), 'update', [
                cx,
                closure(
                  ['provider', 'cx'],
                  rMethod(rPath('provider'), 'publish', [rPath('value'), cx])
                ),
              ])
            ),
          ]),
      })
    );
  return out;
}

export function buildUnmountedItems(
  ctx: GpuiComponentContext,
  hooks: { closure: typeof gpuiClosure; report: typeof gpuiReportFailure }
): Item[] {
  const out: Item[] = [];
  const { b, cleanup, variant, publishing } = ctx;
  const { closure, report } = hooks;
  if (cleanup) {
    const q = queueField(selfPath);
    out.push(
      // The view left its window. The epoch's lease holds the entity through this update,
      // and its effect flush runs every deferred or queued hook before the handle drops.
      fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          stmt(
            rCall('p::dispatch_action', [
              { kind: 'bool', value: true },
              selfPath,
              cx,
              closure(['owner', 'cx'], {
                kind: 'block',
                block: {
                  stmts: [stmt(rMethod(rPath('owner'), '__pui_queue_unmounted', [cx]))],
                  tail: rPath('ActionOutcome::Committed'),
                },
              }),
              report(b.unmounted.some((e) => e.mayFail)),
            ])
          ),
        ],
      }),
      fn('__pui_queue_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          ...b.unmounted.map((e) =>
            stmt(rMethod(q, 'push_back', [variant(`Unmounted${e.index}`, [])]))
          ),
          stmt({
            kind: 'if',
            cond: { kind: 'unary', op: '!', expr: publishing(selfPath) },
            then: { stmts: [stmt(rMethod(selfPath, '__pui_resume', [cx]))] },
          }),
        ],
      })
    );
  }
  return out;
}
