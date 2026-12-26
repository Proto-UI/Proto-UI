/** Native capability init/update statements, view-epoch hooks, and input-observer methods. */
import type { Arg, Expr, Member, Stmt } from '../../emit/dart-ast.ts';
import type { ValueType } from '../../ir.ts';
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

function textEditFactsExpr(
  ctx: FlutterBodyContext,
  callback: string,
  vars: {
    type: string;
    value: string;
    composing: string;
    data: string;
    inputType: string;
    selection: string;
  }
): Expr {
  const { body, lib } = ctx;
  const { sharedData } = lib;
  const behavior = body.behaviors.find((candidate) => candidate.binding.id === callback);
  const dataType = behavior?.params[0]?.type;
  const record = sharedData.data(dataType);
  if (!record || record.kind !== 'record')
    throw new Error('Flutter text-control callback needs a facts record parameter');
  const optionField = (
    type: ValueType,
    sourceName: string,
    some: (payload: ValueType) => Expr
  ): Expr => {
    const dt = sharedData.data(type);
    if (dt?.kind !== 'tagged') return some(type);
    const none = dt.cases.find((arm) => arm.tag === 'none');
    const someArm = dt.cases.find((arm) => arm.tag === 'some');
    if (!none || !someArm) throw new Error('Flutter text-edit facts need a none/some option type');
    const nonePayload = sharedData.data(none.payload);
    if (!nonePayload || nonePayload.kind !== 'record' || nonePayload.fields.length)
      throw new Error('Flutter text-edit option none payload is not an empty record');
    const somePayload = sharedData.data(someArm.payload);
    if (!somePayload || somePayload.kind !== 'record' || somePayload.fields.length !== 1)
      throw new Error('Flutter text-edit option some payload is not a single-field record');
    const field = somePayload.fields[0]!;
    const payload = call(name(sharedData.type(someArm.payload).name), [
      named(field.name, some(field.type)),
    ]);
    return {
      kind: 'cond',
      test: bin('==', name(sourceName), { kind: 'null' }),
      then: call(name(sharedData.variant(type, 'none').name), [
        call(name(sharedData.type(none.payload).name), []),
      ]),
      else: call(name(sharedData.variant(type, 'some').name), [payload]),
    };
  };
  const someScalar = (type: ValueType, sourceName: string): Expr => {
    const dt = sharedData.data(type);
    if (dt?.kind === 'record') {
      const source = name(sourceName);
      const args = dt.fields.map((field) => {
        const known =
          field.name === 'start' || field.name === 'end' || field.name === 'direction'
            ? member(source, field.name)
            : undefined;
        if (!known)
          throw new Error(`Flutter text-selection facts have an unknown field "${field.name}"`);
        return named(field.name, known);
      });
      return call(name(sharedData.type(type).name), args);
    }
    return name(sourceName);
  };
  const fieldType = (name: string): ValueType => {
    const field = record.fields.find((candidate) => candidate.name === name);
    if (!field) throw new Error(`Flutter text-edit facts omit the "${name}" field`);
    return field.type;
  };
  const values: Readonly<Record<string, Expr>> = {
    type: name(vars.type),
    value: name(vars.value),
    composing: name(vars.composing),
    data: optionField(fieldType('data'), vars.data, (payload) => someScalar(payload, vars.data)),
    inputType: optionField(fieldType('inputType'), vars.inputType, (payload) =>
      someScalar(payload, vars.inputType)
    ),
    selection: optionField(fieldType('selection'), vars.selection, (payload) =>
      someScalar(payload, vars.selection)
    ),
  };
  const args = record.fields.map((field) => {
    const value = values[field.name];
    if (!value) throw new Error(`Flutter text-edit facts have an unknown field "${field.name}"`);
    return named(field.name, value);
  });
  return call(name(sharedData.type(dataType!).name), args);
}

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
    focusNode,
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
    const customizable = Boolean(textCap.callback || textCap.meta?.reset);
    const valInput = textCap.inputs.find((inp) => inp.name === 'value');
    const valBehavior = valInput
      ? body.behaviors.find((behavior) => behavior.binding.id === valInput.fn)
      : undefined;
    const valNullable = valBehavior ? lowered.type(valBehavior.binding.type).nullable : true;
    const val = valInput ? lowered.value(valInput.fn) : undefined;
    const defVal = capInputExpr(lowered, textCap, 'defaultValue');
    const initialText: Expr =
      val && defVal ? bin('??', val, defVal) : (val ?? defVal ?? { kind: 'string', value: '' });
    const controlled: Expr = val
      ? valNullable
        ? bin('!=', val, { kind: 'null' })
        : { kind: 'bool', value: true }
      : { kind: 'bool', value: false };
    const ctorArgs: Arg[] = [named('text', initialText)];
    if (customizable) {
      ctorArgs.push(named('defaultValue', defVal ?? { kind: 'string', value: '' }));
      ctorArgs.push(named('controlled', controlled));
    }
    nativeInitStmts.push({
      kind: 'expr',
      expr: bin(
        '=',
        name(textCtrl),
        call(
          name(customizable ? host.support('ProtoTextController') : fw('TextEditingController')),
          ctorArgs
        )
      ),
    });
    if (textCap.callback) {
      const eventType = 'eventType';
      const eventValue = 'eventValue';
      const eventComposing = 'eventComposing';
      const eventData = 'eventData';
      const eventInputType = 'eventInputType';
      const eventSelection = 'eventSelection';
      const facts = textEditFactsExpr(ctx, textCap.callback, {
        type: eventType,
        value: eventValue,
        composing: eventComposing,
        data: eventData,
        inputType: eventInputType,
        selection: eventSelection,
      });
      const listenerBody: Stmt[] = [
        { kind: 'expr', expr: call(lowered.entry(textCap.callback), [facts]) },
      ];
      if (valInput) {
        const nextText = createHostLocals(ctx).take('nextText');
        const nextValue = lowered.value(valInput.fn);
        const syncThen: Stmt[] = [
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
                expr: call(member(name(textCtrl), 'applyText'), [name(nextText)]),
              },
            ],
          },
        ];
        listenerBody.push({
          kind: 'expr',
          expr: call(
            member(member(name(fw('WidgetsBinding')), 'instance'), 'addPostFrameCallback'),
            [
              {
                kind: 'closure',
                params: [{ name: '_' }],
                body: [
                  {
                    kind: 'if',
                    cond: { kind: 'unary', op: '!', expr: name('mounted') },
                    then: [{ kind: 'return' }],
                  },
                  { kind: 'final', name: nextText, init: nextValue },
                  ...syncThen,
                ],
              },
            ]
          ),
        });
      }
      nativeInitStmts.push({
        kind: 'expr',
        expr: call(member(name(textCtrl), 'listen'), [
          {
            kind: 'closure',
            params: [
              { name: eventType, type: { name: 'String' } },
              { name: eventValue, type: { name: 'String' } },
              { name: eventComposing, type: { name: 'bool' } },
              { name: eventData, type: { name: 'String', nullable: true } },
              { name: eventInputType, type: { name: 'String', nullable: true } },
              {
                name: eventSelection,
                type: { name: host.support('ProtoTextSelection'), nullable: true },
              },
            ],
            body: listenerBody,
          },
        ]),
      });
      if (focusNode) {
        nativeInitStmts.push({
          kind: 'expr',
          expr: call(member(name(focusNode), 'addListener'), [
            {
              kind: 'closure',
              body: [
                {
                  kind: 'if',
                  cond: { kind: 'unary', op: '!', expr: member(name(focusNode), 'hasFocus') },
                  then: [
                    {
                      kind: 'expr',
                      expr: call(member(name(textCtrl), 'blur')),
                    },
                  ],
                },
              ],
            },
          ]),
        });
      }
    }
    if (customizable && defVal) {
      nativeUpdateStmts.push({
        kind: 'expr',
        expr: bin('=', member(name(textCtrl), 'defaultValue'), defVal),
      });
    }
    if (valInput) {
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
              expr: customizable
                ? call(member(name(textCtrl), 'applyText'), [name(nextText)])
                : bin('=', member(name(textCtrl), 'text'), name(nextText)),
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
    host,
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
        host.support,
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
        errors
      ),
      {
        kind: 'if',
        cond: bin('==', name(parentErrors), { kind: 'null' }),
        then: [reportCleanup(host.support, errors)],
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
