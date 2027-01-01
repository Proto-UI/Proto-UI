/** GPUI bindings for lowered native Rust components: entity state, construction, scoped
 * keyed child composition, props, appearance, the actions facade and the render tree.
 * Storage, event and capability bindings are delegated to `./gpui-bindings.ts` where shared;
 * component lowering is decomposed into strictly acyclic modules under `./gpui/*.ts`.
 * Behaviors arrive already lowered. */
import type { ComponentIR } from '../ir.ts';
import { path, type Expr, type Item, type Type } from '../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rType,
  RustTypes,
  SHARED_ROOT,
} from '../emit/rust-data.ts';
import type { RustBody, RustHost, RustModule } from '../emit/rust-local.ts';
import { sharedPartItems } from '../emit/rust-anatomy.ts';
import { sharedDeclaration } from '../shared-declarations.ts';
import { rustName } from '../emit/rust-names.ts';
import { gpuiStorage } from './gpui-bindings.ts';
import {
  cx,
  cxType,
  generatedModule,
  gpuiSupportUse,
  lt,
  notify,
  queueField,
  repaintStmts,
  selfPath,
  SHARED_KEY,
  stmt,
} from './gpui/rust-ast-helpers.ts';
import { nominalKey, rootScopeItems, scopeItems } from './gpui/scope-and-keys.ts';
import { createComponentContext } from './gpui/component-context.ts';
import {
  buildComponentDeclItems,
  buildDirectConstructionMethods,
  buildFacadeAccessorMethods,
  buildGlassReport,
  buildProjectionFn,
  buildResolvePropsMethod,
  buildUnscopedSetPropsMethod,
} from './gpui/props-and-projection.ts';
import { buildRootConstruction } from './gpui/root-construction.ts';
import { buildScopedLifecycleMethods } from './gpui/scoped-lifecycle.ts';
import { buildScopedSyncAndChildrenMethods } from './gpui/scoped-sync-and-children.ts';
import {
  buildEntryMethods,
  buildQueueItemsAndMethods,
  buildTaskSegmentMethods,
} from './gpui/entries-and-queue.ts';
import { buildCapabilityCallbackMethods } from './gpui/render-events.ts';
import { buildRenderImpl } from './gpui/render-tree.ts';

function component(b: RustBody, mod: RustModule): Item[] {
  const ctx = createComponentContext(b, mod);
  const items: Item[] = buildComponentDeclItems(ctx);
  const methods: Item[] = [];

  // Evaluate propsChanged and projectionFn before scoped/unscoped branching to preserve
  // deterministic helper discovery order on `RustBody`.
  const changed = b.propsChanged();
  const projectionFn = buildProjectionFn(ctx);
  if (ctx.scoped) {
    methods.push(
      ...buildScopedLifecycleMethods(ctx),
      ...buildScopedSyncAndChildrenMethods(ctx, changed, projectionFn)
    );
  } else {
    methods.push(
      ...(ctx.rooted ? buildRootConstruction(ctx) : buildDirectConstructionMethods(ctx)),
      projectionFn,
      buildUnscopedSetPropsMethod(ctx, changed)
    );
  }

  if (ctx.hasFallback) methods.push(buildResolvePropsMethod(ctx));
  methods.push(...buildFacadeAccessorMethods(ctx), ...buildGlassReport(ctx));

  if (ctx.queued) {
    const { commandItems, queueMethods } = buildQueueItemsAndMethods(ctx, changed);
    items.push(...commandItems);
    methods.push(...queueMethods);
  }

  methods.push(...buildEntryMethods(ctx), ...buildCapabilityCallbackMethods(ctx));
  const render = buildRenderImpl(ctx);
  methods.push(...buildTaskSegmentMethods(ctx));
  items.push({ kind: 'impl', self: rType(ctx.N), items: [...methods, ...b.helpers()] }, render);
  return items;
}

/** The module that declares one Context key or anatomy family for the modules that share it. */
export function lowerGpuiDeclaration(ir: ComponentIR, id: string): Item[] {
  const { key, family, types } = sharedDeclaration(ir, id);
  const own = { ...ir, types: [...types], keys: key ? [key] : [], externs: [] };
  const data = new RustTypes(own, SHARED_ROOT, [], undefined, { exported: true });
  const items = [
    ...data.items(),
    ...(key
      ? nominalKey(SHARED_KEY, key.binding, key.binding.name, data, 'pub')
      : sharedPartItems(family, data)),
  ];
  const name = '__pui_generated';
  return [
    generatedModule(name, [
      { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
      ...gpuiSupportUse(items, false),
      { kind: 'type', name: 'Str', type: rType('g::SharedString') },
      ...items,
    ]),
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
  ];
}

export const gpuiHost: RustHost = {
  storage: gpuiStorage,
  repaint: (scoped, publishes, geometry, axis, textControl, scroll, media) =>
    scoped
      ? [stmt(rMethod(selfPath, '__pui_refresh', [rBool(false), cx])), notify]
      : repaintStmts(
          publishes,
          Boolean(geometry),
          Boolean(axis),
          Boolean(textControl),
          Boolean(scroll),
          Boolean(media)
        ),
  committed: () => rPath('ActionOutcome::Committed'),
  failed: (reason) => rCall('ActionOutcome::Failed', [reason]),
  delivery: () => [
    [stmt(rCall('p::begin_delivery', [cx]))],
    [
      stmt(
        rMethod(rField(selfPath, 'publication'), 'mark', [
          cx,
          { kind: 'bool', value: true },
          rPath('Self::__pui_resume'),
        ])
      ),
    ],
  ],
  emit: (signal) => stmt(rMethod(cx, 'emit', [signal])),
  reserve: (componentName, entry) =>
    stmt(
      rMethod(queueField(selfPath), 'push_back', [rPath(`${componentName}Command::Action${entry}`)])
    ),
  afterFrame: (entry) =>
    stmt(rMethod(rField(selfPath, 'after_frame'), 'wait', [{ kind: 'int', value: entry }, cx])),
  failure: (reason, file, start, end) => ({
    kind: 'struct',
    path: path('p::SegmentFailure'),
    fields: [
      { name: 'reason', value: reason },
      { name: 'file', value: file },
      { name: 'start', value: { kind: 'int', value: start } },
      { name: 'end', value: { kind: 'int', value: end } },
    ],
  }),
  startTask: (taskIndex, entryMethod, args) =>
    stmt({
      kind: 'block',
      block: {
        stmts: [
          {
            kind: 'let',
            pat: rIdent('start'),
            init: {
              kind: 'closure',
              move: true,
              params: [
                { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                { pat: rIdent('cx'), type: cxType },
              ],
              body: rMethod(rPath('owner'), entryMethod, [cx, ...args]),
            },
          },
          stmt(rMethod(rField(selfPath, `owned_task_${taskIndex}`), 'defer', [cx, rPath('start')])),
        ],
      },
    }),
  cancelTask: (taskIndex) =>
    stmt(rMethod(rField(selfPath, `owned_task_${taskIndex}`), 'defer_cancel', [cx])),
  capEffect: (cap, op, args) => {
    if (cap === 'focus' && op === 'focusSelf')
      return stmt(rMethod(selfPath, '__pui_focus_self', [cx]));
    if (cap === 'positioning' && op === 'targetAlignment')
      return stmt(
        rMethod(rField(selfPath, 'target_alignment'), 'ask', [
          { kind: 'bool', value: args.length > 0 },
          rPath('Self::__pui_unaligned'),
          cx,
        ])
      );
    if (cap === 'scroll') {
      const method = op.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
      return stmt(rMethod(rField(selfPath, 'scroll'), method, [...args, cx]));
    }
    if (cap === 'presence')
      return stmt(
        rMethod(rField(selfPath, 'presence_controls'), 'ask', [
          rPath(`p::view_presence::Control::${op[0]!.toUpperCase()}${op.slice(1)}`),
          cx,
        ])
      );
    const names: Record<string, string> = {
      focusFirst: 'roving_focus_first',
      focusLast: 'roving_focus_last',
      focusNext: 'roving_focus_next',
      focusPrev: 'roving_focus_prev',
      focusSelected: 'roving_focus_selected',
    };
    const fn = cap === 'focusRoving' && args.length === 0 ? names[op] : undefined;
    if (!fn) throw new Error(`GPUI internal error: unsupported capability effect ${cap}.${op}`);
    return stmt(rCall(`p::${fn}`, [rBorrow(rField(selfPath, 'roving_group')), cx]));
  },
  callPart: (target, command) =>
    stmt(rCall('an::call', [selfPath, cx, target, command, rPath('Self::__pui_live')])),
  requestPart: (target, command, reply) =>
    stmt(
      rCall('an::request', [
        selfPath,
        cx,
        target,
        {
          kind: 'closure',
          move: true,
          params: [{ pat: rIdent('answer') }],
          body: command(rPath('answer')),
        },
        rPath('Self::__pui_live'),
        rPath(`Self::__pui_reply_${reply}`),
      ])
    ),
  taskComplete: (value) =>
    rCall('Ok', [rCall('ot::TaskStep::complete', [value ?? { kind: 'tuple', items: [] }])]),
  taskFail: (failure) => rCall('Err', [failure]),
  taskAwait: (
    externIndex,
    externIntrinsic,
    externRetType,
    args,
    segmentMethod,
    carryVars,
    awaitedVar
  ) => {
    const start: Expr =
      externIntrinsic === 'delay'
        ? {
            kind: 'closure',
            move: true,
            params: [{ pat: rIdent('cx') }],
            body: {
              kind: 'block',
              block: {
                stmts: [
                  { kind: 'let', pat: rIdent('ms'), type: rType('f64'), init: args[0]! },
                  {
                    kind: 'let',
                    pat: rIdent('bg'),
                    init: rMethod(cx, 'background_executor'),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('dur'),
                    init: rCall('::std::time::Duration::from_secs_f64', [
                      {
                        kind: 'binary',
                        op: '/',
                        left: rMethod(rPath('ms'), 'max', [{ kind: 'float', value: 0 }]),
                        right: { kind: 'float', value: 1000 },
                      },
                    ]),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('timer'),
                    init: rMethod(rPath('bg'), 'timer', [rPath('dur')]),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('task'),
                    init: rMethod(rPath('bg'), 'spawn', [
                      {
                        kind: 'block',
                        async: true,
                        move: true,
                        block: {
                          stmts: [stmt({ kind: 'await', expr: rPath('timer') })],
                          tail: {
                            kind: 'call',
                            fn: {
                              kind: 'path',
                              path: {
                                segments: [
                                  ...(externRetType as Extract<Type, { kind: 'path' }>).path
                                    .segments,
                                  { name: 'ok' },
                                ],
                              },
                            },
                            args: [rPath('ms')],
                          },
                        },
                      },
                    ]),
                  },
                ],
                tail: rCall('ot::TaskOperation::cancellable', [rPath('task')]),
              },
            },
          }
        : {
            kind: 'closure',
            move: true,
            params: [{ pat: rIdent('cx') }],
            body: rCall(`__pui_ext_${externIndex}`, [...args, cx]),
          };
    const resume: Expr = {
      kind: 'closure',
      move: true,
      params: [
        { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
        { pat: rIdent('cx') },
        { pat: awaitedVar ? rIdent(awaitedVar) : { kind: 'wild' } },
      ],
      body: rMethod(rPath('owner'), segmentMethod, [
        cx,
        ...carryVars.map(rPath),
        ...(awaitedVar ? [rPath(awaitedVar)] : []),
      ]),
    };
    return rCall('Ok', [rCall('ot::TaskStep::awaiting', [start, resume])]);
  },
  taskCallJoin: (joinMethod, args) => rMethod(selfPath, joinMethod, [cx, ...args]),
  taskInitPending: (fieldIndex) => ({
    kind: 'let',
    pat: rIdent(`pending_${fieldIndex}`, true),
    init: rCall('p::PendingWrite::new', [rBorrow(rField(selfPath, `field_${fieldIndex}`))]),
  }),
  scope: (mod) => [...scopeItems(mod), ...rootScopeItems(mod)],
  component,
  module: (name, items, mod) => [
    generatedModule(name, [
      { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
      ...gpuiSupportUse(items, mod.unit.ir.keys.length > 0),
      {
        kind: 'type',
        name: 'Cx',
        generics: [lt('a'), { kind: 'type', name: 'T' }],
        type: rType('g::Context', [lt('a'), rType('T')]),
      },
      ...(mod.unit.ir.keys.length
        ? [
            {
              kind: 'type' as const,
              name: 'Prov',
              generics: [{ kind: 'type' as const, name: 'K' }],
              type: rType('g::Entity', [rType('pc::Provider', [rType('K')])]),
            },
          ]
        : []),
      { kind: 'type', name: 'Str', type: rType('g::SharedString') },
      { kind: 'type', name: 'Sty', type: rType('g::StyleRefinement') },
      ...items,
    ]),
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
    // Exported context keys are constants of their nominal key types.
    ...mod.unit.ir.keys.flatMap((key, k): Item[] =>
      key.exportName
        ? [
            {
              kind: 'const',
              vis: 'pub',
              attrs: [
                { meta: { path: path('allow'), args: [{ path: path('non_upper_case_globals') }] } },
              ],
              name: rustName(key.exportName),
              type: rType(`${name}::__PuiContextKey${k}`),
              value: rPath(`${name}::__PuiContextKey${k}::KEY`),
            },
          ]
        : []
    ),
  ],
};
