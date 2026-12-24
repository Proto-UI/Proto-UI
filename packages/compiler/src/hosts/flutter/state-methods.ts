/** Native capability init/update statements, view-epoch hooks, and input-observer methods. */
import type { Expr, Member, Stmt } from '../../emit/dart-ast.ts';
import {
  bin,
  call,
  capInputExpr,
  cleanupStmts,
  createHostLocals,
  member,
  name,
  named,
  reportCleanup,
  type FlutterBodyContext,
} from './ast.ts';
import { globalRoutes } from './events.ts';

export function buildNativeLifecycleStmts(ctx: FlutterBodyContext): {
  nativeInitStmts: Stmt[];
  nativeUpdateStmts: Stmt[];
} {
  const {
    lib: { fw },
    body,
    overlayCtrl,
    overlayCap,
    textCtrl,
    textCap,
    syncFocus,
    highlightChanged,
    host,
    lowered,
  } = ctx;
  const nativeInitStmts: Stmt[] = [];
  const nativeUpdateStmts: Stmt[] = [];
  if (overlayCtrl) {
    const syncOverlay = (): Stmt => ({
      kind: 'expr',
      expr: call(name(host.support('syncOverlayPortal')), [
        name('this'),
        name(overlayCtrl),
        capInputExpr(lowered, overlayCap, 'open') ?? { kind: 'bool', value: false },
      ]),
    });
    nativeInitStmts.push(syncOverlay());
    nativeUpdateStmts.push(syncOverlay());
  }
  if (textCtrl && textCap) {
    const valInput = textCap.inputs.find((inp) => inp.name === 'value');
    const val = valInput ? lowered.value(valInput.fn) : undefined;
    const defVal = capInputExpr(lowered, textCap, 'defaultValue');
    const initialText: Expr =
      val && defVal ? bin('??', val, defVal) : (val ?? defVal ?? { kind: 'string', value: '' });
    nativeInitStmts.push({
      kind: 'expr',
      expr: bin(
        '=',
        name(textCtrl),
        call(name(fw('TextEditingController')), [named('text', initialText)])
      ),
    });
    if (valInput) {
      const valBehavior = body.behaviors.find((behavior) => behavior.binding.id === valInput.fn);
      const valNullable = valBehavior ? lowered.type(valBehavior.binding.type).nullable : true;
      const nextText = createHostLocals(ctx).take('nextText');
      nativeUpdateStmts.push(
        { kind: 'final', name: nextText, init: lowered.value(valInput.fn) },
        {
          kind: 'if',
          cond: valNullable
            ? bin(
                '&&',
                bin('!=', name(nextText), { kind: 'null' }),
                bin('!=', member(name(textCtrl), 'text'), name(nextText))
              )
            : bin('!=', member(name(textCtrl), 'text'), name(nextText)),
          then: [
            {
              kind: 'expr',
              expr: bin('=', member(name(textCtrl), 'text'), name(nextText)),
            },
          ],
        }
      );
    }
  }
  if (syncFocus) {
    nativeInitStmts.push(
      {
        kind: 'expr',
        expr: call(member(member(name(fw('FocusManager')), 'instance'), 'addListener'), [
          name(syncFocus),
        ]),
      },
      {
        kind: 'expr',
        expr: call(
          member(member(name(fw('FocusManager')), 'instance'), 'addHighlightModeListener'),
          [name(highlightChanged)]
        ),
      }
    );
  }
  return { nativeInitStmts, nativeUpdateStmts };
}

export function buildDepAndUpdateStmts(
  ctx: FlutterBodyContext,
  nativeUpdateStmts: readonly Stmt[]
): {
  depStmts: Stmt[];
  updateStmts: Stmt[];
  oldWidgetName: string;
} {
  const {
    lib: { fw },
    body,
    widget,
    globalPointer,
    globalViewId,
    prefPublish,
    joined,
    observeInputs,
    hasCreated,
    createdFlag,
    dynamicControlled,
    host,
    lowered,
  } = ctx;
  const depStmts: Stmt[] = [];
  if (globalPointer) {
    depStmts.push({
      kind: 'expr',
      expr: bin(
        '=',
        name(globalViewId),
        member(call(member(name(fw('View')), 'of'), [name('context')]), 'viewId')
      ),
    });
  }
  if (prefPublish) {
    depStmts.push({
      kind: 'expr',
      expr: call(
        lowered.entry(prefPublish.fn),
        prefPublish.keys.map((key) =>
          call(name(host.support('protoPreference')), [
            name('context'),
            { kind: 'string', value: key },
          ])
        )
      ),
    });
  }
  const afterFrame = (then: Stmt[]): Stmt => {
    const frameBody: Stmt[] = [{ kind: 'if', cond: name('mounted'), then }];
    // A part shares the queue that runs before the checks on its family.
    return {
      kind: 'expr',
      expr: joined.length
        ? call(name(host.support('protoAfterFrame')), [{ kind: 'closure', body: frameBody }])
        : call(member(member(name(fw('WidgetsBinding')), 'instance'), 'addPostFrameCallback'), [
            { kind: 'closure', params: [{ name: '_' }], body: frameBody },
          ]),
    };
  };
  if (observeInputs) depStmts.push({ kind: 'expr', expr: call(name(observeInputs)) });
  if (hasCreated)
    depStmts.push({
      kind: 'if',
      cond: { kind: 'unary', op: '!', expr: name(createdFlag) },
      then: [
        { kind: 'expr', expr: bin('=', name(createdFlag), { kind: 'bool', value: true }) },
        afterFrame(body.created.map((fnId) => ({ kind: 'expr', expr: lowered.actionCall(fnId) }))),
      ],
    });
  const oldWidgetName = widget === 'oldWidget' ? 'previousWidget' : 'oldWidget';
  const updateStmts: Stmt[] = [];
  for (const pair of dynamicControlled) {
    const prop = body.props.find((entry) => entry.id === pair.prop)!;
    const nextProp = member(name('widget'), prop.name);
    const previousProp = member(name(oldWidgetName), prop.name);
    updateStmts.push({
      kind: 'if',
      cond: bin('&&', bin('!=', nextProp, { kind: 'null' }), {
        kind: 'unary',
        op: '!',
        expr: call(name(lowered.sameHelper(prop.type)), [nextProp, previousProp]),
      }),
      then: [
        {
          kind: 'expr',
          expr: bin('=', name(lowered.fieldName(pair.local)), {
            kind: 'postfix',
            op: '!',
            expr: nextProp,
          }),
        },
      ],
    });
  }
  updateStmts.push(...nativeUpdateStmts);
  if (observeInputs) updateStmts.push({ kind: 'expr', expr: call(name(observeInputs)) });
  return { depStmts, updateStmts, oldWidgetName };
}

export function buildEndViewMethod(ctx: FlutterBodyContext): Member | undefined {
  const {
    lib: { fw },
    body,
    info,
    hasViewEpoch,
    endView,
    viewMounted,
    detachInputs,
    viewTasks,
    taskGroups,
    dispatcher,
    lowered,
  } = ctx;
  if (!hasViewEpoch) return undefined;
  const endNames = createHostLocals(ctx);
  const parentErrors = endNames.take('parentErrors');
  const errors = endNames.take('errors');
  const error = endNames.take('error');
  const stack = endNames.take('stack');
  return {
    kind: 'method',
    ret: { name: 'void' },
    name: endView,
    optionalParams: [
      {
        name: parentErrors,
        type: { name: 'List', args: [{ name: fw('FlutterErrorDetails') }], nullable: true },
      },
    ],
    body: [
      {
        kind: 'if',
        cond: { kind: 'unary', op: '!', expr: name(viewMounted) },
        then: [{ kind: 'return' }],
      },
      { kind: 'expr', expr: bin('=', name(viewMounted), { kind: 'bool', value: false }) },
      {
        kind: 'final',
        name: errors,
        init: bin('??', name(parentErrors), {
          kind: 'list',
          type: { name: fw('FlutterErrorDetails') },
          items: [],
        }),
      },
      ...cleanupStmts(
        fw,
        [
          ...(detachInputs ? [{ kind: 'expr' as const, expr: call(name(detachInputs)) }] : []),
          ...viewTasks.map((task) => ({
            kind: 'expr' as const,
            expr: call(member(name(taskGroups.get(task.fn)!), 'endView')),
          })),
          ...(body.unmounted ?? []).map((fnId) => ({
            kind: 'expr' as const,
            expr:
              dispatcher && info.partActions.size
                ? call(member(name(dispatcher), 'inPlace'), [
                    { kind: 'arrow', value: lowered.actionCall(fnId) },
                  ])
                : lowered.actionCall(fnId),
          })),
        ],
        errors,
        error,
        stack
      ),
      {
        kind: 'if',
        cond: bin('==', name(parentErrors), { kind: 'null' }),
        then: [reportCleanup(fw, errors, error)],
      },
    ],
  };
}

export function buildBeginViewMethod(ctx: FlutterBodyContext): Member {
  const { beginView, retiring, globalAttached, viewMounted, viewTasks, taskGroups } = ctx;
  return {
    kind: 'method',
    ret: { name: 'void' },
    name: beginView,
    body: [
      {
        kind: 'if',
        cond: retiring
          ? bin('||', { kind: 'unary', op: '!', expr: name('mounted') }, name(retiring))
          : { kind: 'unary', op: '!', expr: name('mounted') },
        then: [{ kind: 'return' }],
      },
      ...(globalAttached
        ? [
            {
              kind: 'if' as const,
              cond: { kind: 'unary' as const, op: '!' as const, expr: name(globalAttached) },
              then: [
                {
                  kind: 'expr' as const,
                  expr: bin('=', name(globalAttached), { kind: 'bool', value: true }),
                },
                ...globalRoutes(ctx, 'add'),
              ],
            },
          ]
        : []),
      { kind: 'if', cond: name(viewMounted), then: [{ kind: 'return' }] },
      { kind: 'expr', expr: bin('=', name(viewMounted), { kind: 'bool', value: true }) },
      ...viewTasks.map((task) => ({
        kind: 'expr' as const,
        expr: call(member(name(taskGroups.get(task.fn)!), 'beginView')),
      })),
    ],
  };
}

export function buildObserverMethod(ctx: FlutterBodyContext): Member | undefined {
  const {
    body,
    observeInputs,
    observersReady,
    observerCache,
    inputObservers,
    dispatcher,
    lowered,
  } = ctx;
  if (!observeInputs) return undefined;
  const observerNames = createHostLocals(ctx);
  const nextLocals = new Map<string, string>();
  const runBody: Stmt[] = [];
  for (const id of observerCache.keys()) {
    const local = observerNames.take('next');
    nextLocals.set(id, local);
    runBody.push({ kind: 'final', name: local, init: lowered.value(id) });
  }
  const checks = inputObservers.map((observer) => {
    const changed = observerNames.take('changed');
    const expressions = observer.watched.map((id): Expr => {
      const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!.binding
        .type;
      return {
        kind: 'unary',
        op: '!',
        expr: call(name(lowered.sameHelper(watchedType)), [
          name(observerCache.get(id)!),
          name(nextLocals.get(id)!),
        ]),
      };
    });
    runBody.push({
      kind: 'final',
      name: changed,
      init: expressions
        .slice(1)
        .reduce((acc, expression) => bin('||', acc, expression), expressions[0]!),
    });
    return { changed, fn: observer.fn };
  });
  for (const [id, cache] of observerCache)
    runBody.push({ kind: 'expr', expr: bin('=', name(cache), name(nextLocals.get(id)!)) });
  for (const { changed, fn } of checks)
    runBody.push({
      kind: 'if',
      cond: name(changed),
      then: [{ kind: 'expr', expr: lowered.actionCall(fn) }],
    });
  return {
    kind: 'method',
    ret: { name: 'void' },
    name: observeInputs,
    body: [
      {
        kind: 'if',
        cond: { kind: 'unary', op: '!', expr: name(observersReady) },
        then: [
          ...[...observerCache].map(
            ([id, cache]): Stmt => ({
              kind: 'expr',
              expr: bin('=', name(cache), lowered.value(id)),
            })
          ),
          {
            kind: 'expr',
            expr: bin('=', name(observersReady), { kind: 'bool', value: true }),
          },
          { kind: 'return' },
        ],
      },
      {
        kind: 'expr',
        expr: call(
          member(name(dispatcher), 'run'),
          [{ kind: 'closure', body: runBody }],
          [{ name: 'void' }]
        ),
      },
    ],
  };
}
