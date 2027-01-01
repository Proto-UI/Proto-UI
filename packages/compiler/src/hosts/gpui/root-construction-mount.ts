import type {
  gpuiClosure,
  dispatchGpuiEntry,
  gpuiAxisInitStmts,
  gpuiGeometryInitStmts,
  gpuiScrollInitStmts,
  captureInits,
} from '../gpui-bindings.ts';
import type { Block, Item, Stmt } from '../../emit/rust-ast.ts';
import type { SourceSpan } from '../../ir.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { path } from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import { assign, cx, cxType, param, pubFn, selfPath, selfRef, stmt } from './rust-ast-helpers.ts';
import { scopeProvider } from './scope-and-keys.ts';

export interface RootMountHooks {
  closure: typeof gpuiClosure;
  dispatchGpuiEntry: typeof dispatchGpuiEntry;
  gpuiGeometryInitStmts: typeof gpuiGeometryInitStmts;
  gpuiAxisInitStmts: typeof gpuiAxisInitStmts;
  gpuiScrollInitStmts: typeof gpuiScrollInitStmts;
  captureInits: typeof captureInits;
}

export function buildRootMountItems(ctx: GpuiComponentContext, hooks: RootMountHooks): Item[] {
  const scopeVal = rPath('scope');
  const {
    b,
    N,
    keyed,
    queued,
    cleanup,
    hasGeometry,
    hasAxis,
    hasScroll,
    rawPropsName,
    variant,
    enqueue,
    captureSetters,
  } = ctx;
  const { closure } = hooks;
  const construct = buildMountConstructBlock(ctx, hooks);
  const preflight = (bind: boolean): Stmt[] => contextPreflightStmts(ctx, bind);
  const out: Item[] = [
    pubFn(
      'mount',
      [
        param(rawPropsName, rType(`${N}Props`)),
        param('scope', { kind: 'ref', to: rType('ContextScope') }),
        param('app', { kind: 'ref', mut: true, to: rType('g::App') }),
      ],
      rType('Result', [rType('g::Entity', [rType('Self')]), rType('MissingContext')]),
      {
        stmts: [
          {
            kind: 'item',
            item: { kind: 'use', tree: { path: ['g', 'AppContext'], alias: '_' } },
          },
          ...preflight(true),
        ],
        tail: rCall('Ok', [
          rMethod(rPath('app'), 'new', [closure(['cx'], { kind: 'block', block: construct })]),
        ]),
      }
    ),
    ...captureSetters(() => [], !(cleanup || hasGeometry || hasAxis || hasScroll)),
    ...(b.unit.ir.keys.length === 0
      ? [
          pubFn('child_scope', [selfRef()], rType('ContextScope'), {
            stmts: [],
            tail: rCall('ContextScope::default'),
          }),
        ]
      : b.provides.length
        ? [
            pubFn('child_scope', [selfRef()], rType('ContextScope'), {
              stmts: [
                {
                  kind: 'let',
                  pat: rIdent('s', true),
                  init: rMethod(rField(selfPath, 'scope'), 'clone'),
                },
                ...b.provides.map(
                  (pr): Stmt =>
                    assign(
                      scopeProvider(rPath('s'), pr.key),
                      rCall('Some', [rMethod(rField(selfPath, `provider_${pr.key}`), 'clone')])
                    )
                ),
              ],
              tail: rPath('s'),
            }),
          ]
        : [
            pubFn('child_scope', [selfRef()], rType('ContextScope'), {
              stmts: [],
              tail: rMethod(rField(selfPath, 'scope'), 'clone'),
            }),
          ]),
    pubFn(
      'rebind',
      [
        selfRef(true),
        param('scope', { kind: 'ref', to: rType('ContextScope') }),
        param('cx', cxType),
      ],
      rType('Result', [{ kind: 'tuple', items: [] }, rType('MissingContext')]),
      {
        stmts: [
          ...preflight(false),
          ...(keyed
            ? [
                stmt(
                  queued
                    ? enqueue(selfPath, variant('Scope', [rMethod(scopeVal, 'clone')]), cx)
                    : rMethod(selfPath, '__pui_rebind', [rMethod(scopeVal, 'clone'), cx])
                ),
              ]
            : []),
        ],
        tail: rCall('Ok', [{ kind: 'tuple', items: [] }]),
      }
    ),
  ];
  return out;
}

function buildMountConstructBlock(ctx: GpuiComponentContext, hooks: RootMountHooks): Block {
  const scopeVal = rPath('scope');
  const upstream = (k: number) => rPath(`upstream_${k}`);
  const {
    b,
    body,
    x,
    keyed,
    queued,
    cleanup,
    leased,
    hasGeometry,
    hasAxis,
    hasScroll,
    captures,
    caps,
    resolvePropsInit,
    keyValue,
  } = ctx;
  const {
    closure,
    dispatchGpuiEntry,
    gpuiGeometryInitStmts,
    gpuiAxisInitStmts,
    gpuiScrollInitStmts,
    captureInits,
  } = hooks;
  const observeRelease = stmt(rCall('Self::__pui_observe_release', [cx]));
  const created: Stmt[] = b.created.length
    ? [
        { kind: 'let', pat: rIdent('weak'), init: rMethod(cx, 'weak_entity') },
        stmt(
          rMethod(cx, 'defer', [
            closure(
              ['app'],
              {
                kind: 'block',
                block: {
                  stmts: [
                    stmt({
                      kind: 'if',
                      cond: {
                        kind: 'let',
                        pat: {
                          kind: 'tupleStruct',
                          path: path('Some'),
                          items: [rIdent('owner')],
                        },
                        expr: rMethod(rPath('weak'), 'upgrade'),
                      },
                      then: {
                        stmts: [
                          stmt(
                            rMethod(rPath('owner'), 'update', [
                              rPath('app'),
                              {
                                kind: 'closure',
                                params: [
                                  {
                                    pat: rIdent('owner'),
                                    type: { kind: 'ref', mut: true, to: rType('Self') },
                                  },
                                  { pat: rIdent('cx') },
                                ],
                                body: {
                                  kind: 'block',
                                  block: {
                                    stmts: body.created.map((id) =>
                                      dispatchGpuiEntry(b, id, rPath('owner'))
                                    ),
                                  },
                                },
                              },
                            ])
                          ),
                        ],
                      },
                    }),
                  ],
                },
              },
              true
            ),
          ])
        ),
      ]
    : [];
  const construct: Block = {
    stmts: [
      ...resolvePropsInit(rPath('None')),
      ...b.contexts.map(
        (k): Stmt => ({
          kind: 'let',
          pat: rIdent(`context_${k}`),
          init: b.optionalContexts.has(k)
            ? rMethod(rMethod(scopeProvider(scopeVal, k), 'as_ref'), 'map', [
                closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
              ])
            : rCall(`Self::__pui_bind_${k}`, [upstream(k), cx]),
        })
      ),
      ...b.fieldInits(),
      ...b.observerInits(),
      ...gpuiGeometryInitStmts(b, caps),
      ...gpuiAxisInitStmts(b, caps),
      ...gpuiScrollInitStmts(b, caps),
      ...b.provides.map(
        (pr): Stmt => ({
          kind: 'let',
          pat: rIdent(`provider_${pr.key}`),
          init: rMethod(cx, 'new', [
            closure(
              ['_'],
              rMethod(rPath(`__PuiContextKey${pr.key}::KEY`), 'provider', [
                x.own(b.value(pr.fn, 'new'), keyValue(pr.key)),
              ])
            ),
          ]),
        })
      ),
      ...(cleanup || hasGeometry || hasAxis || hasScroll ? [observeRelease] : []),
      ...created,
    ],
    tail: {
      kind: 'struct',
      path: path('Self'),
      fields: [
        { name: 'props' },
        ...captureInits(captures),
        ...body.fields.map((_, i) => ({ name: `field_${i}` })),
        ...b.observerFields.map(({ name }) => ({ name })),
        ...(queued ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }] : []),
        ...(hasGeometry ? [{ name: 'view_geometry' }] : []),
        ...(hasAxis ? [{ name: 'view_axis' }] : []),
        ...(hasScroll ? [{ name: 'scroll' }] : []),
        ...(leased
          ? [{ name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') }]
          : []),
        ...(keyed ? [{ name: 'scope', value: rMethod(scopeVal, 'clone') }] : []),
        ...b.contexts.map((k) => ({ name: `context_${k}` })),
        ...b.provides.map((pr) => ({ name: `provider_${pr.key}` })),
      ],
    },
  };
  return construct;
}

function contextPreflightStmts(ctx: GpuiComponentContext, bind: boolean): Stmt[] {
  const { b, x } = ctx;
  const scopeVal = rPath('scope');
  const err = (r: { key: string; source: SourceSpan }): Stmt =>
    stmt({
      kind: 'return',
      value: rCall('Err', [
        {
          kind: 'struct',
          path: path('MissingContext'),
          fields: [
            { name: 'key', value: x.text(r.key) },
            { name: 'file', value: x.text(r.source.file) },
            { name: 'start', value: { kind: 'int', value: r.source.start } },
            { name: 'end', value: { kind: 'int', value: r.source.end } },
          ],
        },
      ]),
    });
  return b.requirements.map((r): Stmt => {
    const field = scopeProvider(scopeVal, r.index);
    return bind && b.contexts.includes(r.index)
      ? {
          kind: 'let',
          pat: {
            kind: 'tupleStruct',
            path: path('Some'),
            items: [rIdent(`upstream_${r.index}`)],
          },
          init: rBorrow(field),
          else: { stmts: [err(r)] },
        }
      : stmt({ kind: 'if', cond: rMethod(field, 'is_none'), then: { stmts: [err(r)] } });
  });
}
