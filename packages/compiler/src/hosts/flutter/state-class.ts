/** Flutter State class assembly: fields, context reads, anatomy parts, lifecycle, and dispose. */
import type { Class, Expr, Member, Stmt, Type } from '../../emit/dart-ast.ts';
import {
  bin,
  call,
  cleanupStmts,
  createHostLocals,
  lifecycleMethod,
  liveCapInputs,
  member,
  name,
  named,
  reportCleanup,
  type FlutterBodyContext,
} from './ast.ts';
import { buildFocusSyncMethods, buildGlobalInputMethods } from './events.ts';
import {
  buildBeginViewMethod,
  buildDepAndUpdateStmts,
  buildEndViewMethod,
  buildNativeLifecycleStmts,
  buildObserverMethod,
} from './state-methods.ts';
import { buildFallbackPropSupport } from './widget-and-handle.ts';

export function buildStateClass(
  ctx: FlutterBodyContext,
  build: Member,
  viewMeta: {
    readonly shownPart?: { readonly family: string; readonly key: Expr };
    readonly controlTargets?: Expr;
  },
  partTypes: readonly Type[],
  partCallbacks: ReadonlyMap<string, Expr>
): Class {
  const {
    lib: { fw, contextKey },
    body,
    widget,
    stateCls,
    handleCls,
    hasHandle,
    partSelf,
    focusCap,
    reachedTasks,
    hasViewEpoch,
    featureFormatting,
    dispatcher,
    retiring,
    observersReady,
    observerCache,
    createdFlag,
    viewKey,
    viewMounted,
    endView,
    globalPointer,
    globalViewId,
    globalAttached,
    detachInputs,
    overlayCtrl,
    textCtrl,
    focusNode,
    roving,
    entryNode,
    syncFocus,
    highlightChanged,
    joined,
    controlsField,
    taskGroups,
    fixed,
    fallbackProps,
    fallbackFields,
    inputs,
    host,
    lowered,
  } = ctx;
  const { type } = lowered;
  const { shownPart, controlTargets } = viewMeta;

  const storage: Member[] = [];
  const fieldInits: Stmt[] = [];
  for (const f of lowered.fields()) {
    // A literal initial value needs no lifecycle hook.
    const constant = /^(bool|double|string|list|unary)$/.test(f.init.kind);
    const mods = `${constant ? '' : 'late '}${f.written ? '' : 'final'}`.trim();
    storage.push({
      kind: 'field',
      mods,
      type: f.type,
      name: f.name,
      ...(constant ? { init: f.init } : {}),
    });
    if (!constant)
      fieldInits.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(f.name), right: f.init },
      });
  }

  const { nativeInitStmts, nativeUpdateStmts } = buildNativeLifecycleStmts(ctx);
  const { depStmts, updateStmts, oldWidgetName } = buildDepAndUpdateStmts(ctx, nativeUpdateStmts);
  const endViewMethod = buildEndViewMethod(ctx);
  const globalInputMethods = buildGlobalInputMethods(ctx);
  const focusSyncMethods = buildFocusSyncMethods(ctx);
  const observerMethod = buildObserverMethod(ctx);

  // Every created/unmounted/observer action call and context read is lowered above, before
  // the method list and context read flags are snapshotted.
  const methods = lowered.methods();
  const contextFields: Member[] = [];
  const contextInits: Stmt[] = [];
  const contextDeps: Stmt[] = [];
  for (const c of lowered.contexts()) {
    const keyConst = contextKey(c.key);
    if (c.optional) {
      const readOnce = call(member(name(keyConst), 'tryReadOnce'), [name('context')]);
      const depend = call(member(name(keyConst), 'tryDepend'), [name('context')]);
      if (c.read) {
        contextFields.push({
          kind: 'field',
          mods: '',
          type: { name: host.support('ProtoContextSource'), args: [c.type], nullable: true },
          name: c.member,
        });
        contextInits.push({
          kind: 'expr',
          expr: { kind: 'binary', op: '=', left: name(c.member), right: readOnce },
        });
        contextDeps.push({
          kind: 'expr',
          expr: { kind: 'binary', op: '=', left: name(c.member), right: depend },
        });
      } else {
        contextDeps.push({ kind: 'expr', expr: depend });
      }
      continue;
    }
    const origin: Expr = { kind: 'string', value: `${widget}.${c.name}` };
    const readOnce = call(member(name(keyConst), 'readOnce'), [name('context'), origin]);
    const depend = call(member(name(keyConst), 'depend'), [name('context'), origin]);
    if (c.read) {
      contextFields.push({
        kind: 'field',
        mods: 'late',
        type: { name: host.support('ProtoContextSource'), args: [c.type] },
        name: c.member,
      });
      contextInits.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(c.member), right: readOnce },
      });
      contextDeps.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(c.member), right: depend },
      });
    } else {
      contextInits.push({ kind: 'expr', expr: readOnce });
      contextDeps.push({ kind: 'expr', expr: depend });
    }
  }
  const partKey = (id: string) =>
    shownPart?.family === id
      ? [named('key', { kind: 'arrow', value: shownPart.key } satisfies Expr)]
      : [];
  const partInits = joined.flatMap(({ id, at, root, role, subscriptions }): Stmt[] => [
    ...(root
      ? [
          {
            kind: 'expr' as const,
            expr: call(member(member(name(at), role.member), 'join'), [
              name('context'),
              partSelf(),
              ...partKey(id),
            ]),
          },
        ]
      : []),
    ...subscriptions.map(
      (sub): Stmt => ({
        kind: 'expr',
        expr: call(name(host.support('protoWatchParts')), [
          name('this'),
          {
            kind: 'arrow',
            value: ctx.roleParts(id, sub.role),
          },
          partCallbacks.get(sub.fn)!,
        ]),
      })
    ),
  ]);
  if (controlTargets)
    partInits.push({
      kind: 'expr',
      expr: call(name(host.support('protoWatchControls')), [
        name('this'),
        { kind: 'arrow', value: controlTargets },
        {
          kind: 'closure',
          params: [{ name: 'ids' }],
          body: call(name('setState'), [
            { kind: 'arrow', value: bin('=', name(controlsField), name('ids')) },
          ]),
        },
      ]),
    });
  const initState = [...contextInits, ...fieldInits, ...nativeInitStmts, ...partInits];
  const stateMembers: (Member | undefined)[] = [];
  const queue = lowered.queue;
  if (dispatcher)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      ...(featureFormatting ? {} : { type: { name: host.support('ProtoActionDispatcher') } }),
      name: dispatcher,
      init: call(name(host.support('ProtoActionDispatcher')), [
        { kind: 'arrow', value: name('mounted') },
      ]),
    });
  if (retiring)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: retiring,
      init: { kind: 'bool', value: false },
    });
  if (globalPointer)
    stateMembers.push({ kind: 'field', mods: 'late', type: { name: 'int' }, name: globalViewId });
  if (globalAttached)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: globalAttached,
      init: { kind: 'bool', value: false },
    });
  for (const task of reachedTasks) {
    const resultType = type(body.behaviors.find((b) => b.binding.id === task.fn)!.binding.type);
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      type: { name: host.support('OwnedTaskGroup'), args: [resultType] },
      name: taskGroups.get(task.fn)!,
      init: call(name(host.support('OwnedTaskGroup')), [
        name(dispatcher),
        member(name(host.support('TaskPolicy')), task.policy),
        ...(task.lifetime === 'view' ? [named('ownerActive', { kind: 'bool', value: false })] : []),
      ]),
    });
  }
  if (observersReady) {
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: observersReady,
      init: { kind: 'bool', value: false },
    });
    for (const [id, cache] of observerCache) {
      const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!.binding
        .type;
      stateMembers.push({ kind: 'field', mods: 'late', type: type(watchedType), name: cache });
    }
  }
  if (fixed.length)
    stateMembers.push({ kind: 'field', mods: 'late', type: { name: widget }, name: inputs });
  for (const p of fallbackProps) {
    stateMembers.push({
      kind: 'field',
      mods: 'late',
      type: type(p.type),
      name: fallbackFields.get(p.name)!,
    });
  }
  if (hasHandle)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      type: { name: handleCls },
      name: 'handle',
      init: call(member(name(handleCls), '_'), [name('this')]),
    });
  if (createdFlag)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: createdFlag,
      init: { kind: 'bool', value: false },
    });
  if (overlayCtrl)
    stateMembers.push({
      kind: 'field',
      mods: 'final',
      type: { name: fw('OverlayPortalController') },
      name: overlayCtrl,
      init: call(name(fw('OverlayPortalController'))),
    });
  if (textCtrl)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      type: { name: fw('TextEditingController') },
      name: textCtrl,
    });
  const statusArgs = liveCapInputs(lowered, focusCap, ['selected', 'active']);
  if (focusNode)
    stateMembers.push({
      kind: 'field',
      mods: statusArgs.length ? 'late final' : 'final',
      ...(statusArgs.length ? {} : { type: { name: fw('FocusNode') } }),
      name: focusNode,
      init: statusArgs.length
        ? call(name(host.support('ProtoRovingNode')), statusArgs)
        : call(name(fw('FocusNode'))),
    });
  if (roving) {
    const cap = ctx.capOf('focusRoving')!;
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      name: roving,
      init: call(name(host.support('ProtoRovingGroup')), [
        ...Object.entries(cap.policies ?? {}).map(([key, value]) =>
          named(
            key,
            key === 'orientation'
              ? { kind: 'arrow', value: { kind: 'string', value: String(value) } }
              : { kind: 'string', value: String(value) }
          )
        ),
        ...liveCapInputs(lowered, cap, ['orientation', 'loop']),
      ]),
    });
  }
  if (entryNode)
    stateMembers.push({
      kind: 'field',
      mods: 'final',
      name: entryNode,
      init: call(name(host.support('ProtoEntryNode'))),
    });
  if (controlsField)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'Set', args: [{ name: 'String' }], nullable: true },
      name: controlsField,
    });
  for (const { id, at, root, family, role } of joined)
    stateMembers.push({
      kind: 'field',
      mods: root ? 'final' : 'late final',
      name: at,
      init: root
        ? call(name(family.type))
        : call(
            {
              kind: 'name',
              name: host.support('ProtoPart'),
              types: [{ name: family.type }, { name: role.type }],
            },
            [
              partSelf(),
              {
                kind: 'closure',
                params: [{ name: 'parts' }],
                body: member(name('parts'), role.member),
              },
              ...partKey(id),
            ]
          ),
    });
  stateMembers.push(...contextFields, ...storage);
  if (hasViewEpoch) {
    stateMembers.push(
      {
        kind: 'field',
        mods: 'final',
        type: { name: fw('GlobalKey') },
        name: viewKey,
        init: call(name(fw('GlobalKey'))),
      },
      {
        kind: 'field',
        mods: '',
        type: { name: 'bool' },
        name: viewMounted,
        init: { kind: 'bool', value: false },
      }
    );
  }
  const { fallbackInitStmts, fallbackUpdateStmts, fallbackMethods } = buildFallbackPropSupport(ctx);
  if (fallbackInitStmts.length) initState.unshift(...fallbackInitStmts);
  if (fixed.length)
    initState.unshift({ kind: 'expr', expr: bin('=', name(inputs), name('widget')) });
  if (initState.length) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(lifecycleMethod('initState', initState));
  }
  const members = joined.filter(({ root }) => !root);
  if (contextDeps.length || depStmts.length || members.length) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push({
      kind: 'method',
      override: true,
      ret: { name: 'void' },
      name: 'didChangeDependencies',
      body: [
        { kind: 'expr', expr: call(member(name('super'), 'didChangeDependencies')) },
        ...members.map(
          ({ at }): Stmt => ({
            kind: 'expr',
            expr: call(member(name(at), 'attach'), [name('context')]),
          })
        ),
        ...contextDeps,
        ...depStmts,
      ],
    });
  }
  if (members.length)
    stateMembers.push(
      undefined,
      lifecycleMethod(
        'deactivate',
        members.map(({ at }) => ({ kind: 'expr', expr: call(member(name(at), 'detach')) })),
        [],
        false
      )
    );
  // A fixed input keeps the presence it was constructed with; a rejected update keeps the
  // inputs the State last accepted.
  if (fixed.length || fallbackUpdateStmts.length || updateStmts.length) {
    const old = name(oldWidgetName);
    const checks: Stmt[] = fixed.flatMap((p) => {
      if (!type(p.type).nullable) return [];
      const absent = (on: Expr) => bin('==', member(on, p.name), { kind: 'null' });
      return [
        {
          kind: 'if',
          cond: bin('!=', absent(old), absent(name('widget'))),
          then: [
            {
              kind: 'expr',
              expr: {
                kind: 'throw',
                expr: call(name('ArgumentError'), [
                  { kind: 'string', value: `Fixed input "${p.name}" cannot switch presence.` },
                ]),
              },
            },
          ],
        },
      ];
    });
    const lifecycleBody: Stmt[] = [...checks];
    if (fixed.length)
      lifecycleBody.push({ kind: 'expr', expr: bin('=', name(inputs), name('widget')) });
    lifecycleBody.push(...fallbackUpdateStmts, ...updateStmts);
    stateMembers.push(
      undefined,
      lifecycleMethod('didUpdateWidget', lifecycleBody, [
        { name: oldWidgetName, type: { name: widget }, covariant: true },
      ])
    );
  }
  const hostMethods: Member[] = [];
  if (hasViewEpoch) {
    hostMethods.push(buildBeginViewMethod(ctx), endViewMethod!);
  }
  hostMethods.push(...fallbackMethods, ...globalInputMethods, ...focusSyncMethods);
  if (observerMethod) hostMethods.push(observerMethod);
  const disposeNames = createHostLocals(ctx);
  const disposeErrors = disposeNames.take('errors');
  const disposeError = disposeNames.take('error');
  const disposeStack = disposeNames.take('stack');
  if (
    retiring ||
    hasViewEpoch ||
    detachInputs ||
    textCtrl ||
    focusNode ||
    roving ||
    entryNode ||
    reachedTasks.length
  ) {
    const disposeOps: Stmt[] = [
      ...(retiring
        ? [
            {
              kind: 'expr' as const,
              expr: bin('=', name(retiring), { kind: 'bool', value: true }),
            },
          ]
        : []),
      ...(detachInputs ? [{ kind: 'expr' as const, expr: call(name(detachInputs)) }] : []),
      ...reachedTasks.map((task) => ({
        kind: 'expr' as const,
        expr: call(member(name(taskGroups.get(task.fn)!), 'dispose')),
      })),
      ...(textCtrl
        ? [{ kind: 'expr' as const, expr: call(member(name(textCtrl), 'dispose')) }]
        : []),
      ...(syncFocus
        ? [
            {
              kind: 'expr' as const,
              expr: call(member(member(name(fw('FocusManager')), 'instance'), 'removeListener'), [
                name(syncFocus),
              ]),
            },
            {
              kind: 'expr' as const,
              expr: call(
                member(member(name(fw('FocusManager')), 'instance'), 'removeHighlightModeListener'),
                [name(highlightChanged)]
              ),
            },
          ]
        : []),
      ...[focusNode, roving, entryNode]
        .filter(Boolean)
        .map((node) => ({ kind: 'expr' as const, expr: call(member(name(node), 'dispose')) })),
      ...(hasViewEpoch
        ? [{ kind: 'expr' as const, expr: call(name(endView), [name(disposeErrors)]) }]
        : []),
      ...(queue
        ? [{ kind: 'expr' as const, expr: call(member(name(queue.name), 'dispose')) }]
        : []),
      { kind: 'expr', expr: call(member(name('super'), 'dispose')) },
    ];
    stateMembers.push(undefined, {
      kind: 'method',
      override: true,
      ret: { name: 'void' },
      name: 'dispose',
      body: [
        {
          kind: 'final',
          name: disposeErrors,
          init: { kind: 'list', type: { name: fw('FlutterErrorDetails') }, items: [] },
        },
        ...cleanupStmts(fw, disposeOps, disposeErrors, disposeError, disposeStack),
        reportCleanup(fw, disposeErrors, disposeError),
      ],
    });
  } else if (queue) {
    stateMembers.push(
      undefined,
      lifecycleMethod(
        'dispose',
        [{ kind: 'expr', expr: call(member(name(queue.name), 'dispose')) }],
        [],
        false
      )
    );
  }
  for (const m of [...hostMethods, ...methods, build]) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(m);
  }
  return {
    kind: 'class',
    name: stateCls,
    extends: { name: fw('State'), args: [{ name: widget }] },
    ...(!hasHandle && partTypes.length ? { implements: [...partTypes] } : {}),
    members: stateMembers,
  };
}
