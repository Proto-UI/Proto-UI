/** Local/global input event lowering, key/pointer facts, focus wrapping, and focus-sync methods. */
import type { EventConnection, ValueType, ViewNode } from '../../ir.ts';
import type { Arg, Expr, Member, Stmt } from '../../emit/dart-ast.ts';
import {
  axisPressGuard,
  bin,
  call,
  capInputExpr,
  disabledExpr,
  createHostLocals,
  gateExpr,
  member,
  name,
  named,
  semanticsWidget,
  type FlutterBodyContext,
} from './ast.ts';

export interface PressGroup {
  readonly event: 'press.commit' | 'press.start' | 'press.end' | 'press.cancel';
  readonly prop: 'onTap' | 'onTapDown' | 'onTapUp' | 'onTapCancel';
  readonly takesArg: boolean;
  readonly list: readonly EventConnection[];
}

export function pointerFact(
  ctx: FlutterBodyContext,
  payloadType: ValueType,
  eventExpr: Expr
): Expr {
  return call(name(ctx.lowered.type(payloadType).name), [
    named(
      'pointerType',
      call(name(ctx.host.support('protoPointerType')), [member(eventExpr, 'kind')])
    ),
    named('pointerButtons', {
      kind: 'cond',
      test: bin('==', member(eventExpr, 'buttons'), { kind: 'int', value: 0 }),
      then: { kind: 'string', value: 'none' },
      else: { kind: 'string', value: 'active' },
    }),
  ]);
}

const readsPayload = (ctx: FlutterBodyContext, { fn }: EventConnection): boolean =>
  ctx.body.behaviors.find((behavior) => behavior.binding.id === fn)!.params.length > 0;

export function invokeConns(
  ctx: FlutterBodyContext,
  list: readonly EventConnection[],
  eventExpr?: Expr
): Stmt[] {
  return list.map((conn) => ({
    kind: 'expr',
    expr: call(
      ctx.lowered.entry(conn.fn),
      conn.payload && eventExpr && readsPayload(ctx, conn)
        ? [pointerFact(ctx, conn.payload, eventExpr)]
        : []
    ),
  }));
}

function modifierFacts(): Arg[] {
  const modifier = (key: string) =>
    member(member(name('HardwareKeyboard'), 'instance'), `is${key}Pressed`);
  return [
    named('altKey', modifier('Alt')),
    named('ctrlKey', modifier('Control')),
    named('metaKey', modifier('Meta')),
    named('shiftKey', modifier('Shift')),
  ];
}

function keyFact(ctx: FlutterBodyContext, payloadType: ValueType, event: Expr): Expr {
  return call(name(ctx.lowered.type(payloadType).name), [
    named('key', call(name(ctx.host.support('protoKey')), [event])),
    named('code', call(name(ctx.host.support('protoKeyCode')), [event])),
    named('repeat', { kind: 'is', expr: event, type: { name: 'KeyRepeatEvent' } }),
    ...modifierFacts(),
  ]);
}

/** The facts of a commit. `event` is the key that caused it, or null when no key did. */
function pressFact(ctx: FlutterBodyContext, payloadType: ValueType, event?: Expr): Expr {
  const none: Expr = { kind: 'string', value: '' };
  return call(name(ctx.lowered.type(payloadType).name), [
    named(
      'key',
      event
        ? {
            kind: 'cond',
            test: bin('==', event, { kind: 'null' }),
            then: none,
            else: call(name(ctx.host.support('protoKey')), [event]),
          }
        : none
    ),
    ...modifierFacts(),
  ]);
}

/** Run one key event's listeners. Every predicate reads the state before the first action. */
export function keyBranches(
  ctx: FlutterBodyContext,
  list: readonly EventConnection[],
  event: Expr,
  keyEventResult = false
): Stmt[] {
  const { body, lowered } = ctx;
  return (['key.down', 'key.up'] as const).flatMap((eventName): Stmt[] => {
    const selected = list.filter((conn) => conn.event === eventName);
    if (!selected.length) return [];
    const is = (typeName: string): Expr => ({
      kind: 'is',
      expr: event,
      type: { name: typeName },
    });
    const locals = createHostLocals(ctx);
    const readsFacts = (fn: string) =>
      body.behaviors.find((behavior) => behavior.binding.id === fn)!.params.length > 0;
    const payload = selected.find(
      ({ fn, response }) => readsFacts(fn) || (response && readsFacts(response.when))
    )?.payload;
    const facts = payload ? locals.take('facts') : '';
    const args = (fn: string) => (readsFacts(fn) ? [name(facts)] : []);
    const tests = selected.flatMap(({ response }) =>
      response ? [{ fn: response.when, local: locals.take('prevented') }] : []
    );
    return [
      {
        kind: 'if',
        cond:
          eventName === 'key.down'
            ? bin('||', is('KeyDownEvent'), is('KeyRepeatEvent'))
            : is('KeyUpEvent'),
        then: [
          ...(payload
            ? [{ kind: 'final' as const, name: facts, init: keyFact(ctx, payload, event) }]
            : []),
          ...tests.map(({ fn, local }) => ({
            kind: 'final' as const,
            name: local,
            init: lowered.value(fn, undefined, args(fn)),
          })),
          ...selected.map(({ fn }) => ({
            kind: 'expr' as const,
            expr: call(lowered.entry(fn), args(fn)),
          })),
          ...(tests.length
            ? [
                {
                  kind: 'return' as const,
                  value: (() => {
                    const prevented = tests
                      .map(({ local }) => name(local))
                      .reduce((left, right) => bin('||', left, right));
                    if (!keyEventResult) return prevented;
                    const result = (kind: string): Expr =>
                      member(name(ctx.lib.fw('KeyEventResult')), kind);
                    return {
                      kind: 'cond' as const,
                      test: prevented,
                      then: result('handled'),
                      else: result('ignored'),
                    };
                  })(),
                },
              ]
            : []),
        ],
      },
    ];
  });
}

/** What a press runs. A listener that takes the facts of the commit gets them from `key`, the
 * parameter of a keyboard press; a tap has none. */
function pressHandler(ctx: FlutterBodyContext, group: PressGroup, key?: string): Expr {
  if (group.list.some((conn) => conn.payload))
    return {
      kind: 'closure',
      ...(key ? { params: [{ name: key }] } : {}),
      body: group.list.map((conn) => ({
        kind: 'expr',
        expr: call(
          ctx.lowered.entry(conn.fn),
          conn.payload ? [pressFact(ctx, conn.payload, key ? name(key) : undefined)] : []
        ),
      })),
    };
  return !group.takesArg && group.list.length === 1
    ? ctx.lowered.entry(group.list[0]!.fn)
    : {
        kind: 'closure',
        ...(group.takesArg ? { params: [{ name: '_' }] } : {}),
        body: invokeConns(ctx, group.list),
      };
}

export function wrapLocalEvents(
  ctx: FlutterBodyContext,
  initialTree: Expr,
  root: Extract<ViewNode, { kind: 'element' }> | undefined
): { tree: Expr; pressGroups: PressGroup[] } {
  const {
    lib: { fw },
    localConnections,
    hasViewEpoch,
    viewKey,
    beginView,
    endView,
    detachInputs,
    host,
    lowered,
  } = ctx;
  let tree = initialTree;
  const pressPairs = [
    ['press.commit', 'onTap', false],
    ['press.start', 'onTapDown', true],
    ['press.end', 'onTapUp', true],
    ['press.cancel', 'onTapCancel', false],
  ] as const;
  const pressGroups: PressGroup[] = pressPairs
    .map(([event, prop, takesArg]) => ({
      event,
      prop,
      takesArg,
      list: localConnections.filter((conn) => conn.event === event),
    }))
    .filter((group) => group.list.length > 0);
  if (pressGroups.length) {
    const gestureArgs: Arg[] = [named('behavior', member(name(fw('HitTestBehavior')), 'opaque'))];
    // Two tap actions cannot merge: the accessible one would lose the content that names it.
    if (ctx.capOf('accessible')?.callback)
      gestureArgs.push(named('excludeFromSemantics', { kind: 'bool', value: true }));
    for (const group of pressGroups) {
      const handler = pressHandler(ctx, group);
      gestureArgs.push(
        named(
          group.prop,
          group.event === 'press.commit'
            ? gateExpr(lowered, root?.disabled, axisPressGuard(ctx, handler))
            : handler
        )
      );
    }
    gestureArgs.push(named('child', tree));
    tree = call(name(fw('GestureDetector')), gestureArgs);
    // An activated root or accessible capability already announces itself.
    if (root?.tag === 'button' && !root.activate && !ctx.capOf('accessible')) {
      tree = semanticsWidget(fw, lowered, true, root.disabled, tree);
    }
  }
  const doubles = localConnections.filter((conn) => conn.event === 'host:dblclick');
  if (doubles.length)
    tree = call(name(host.support('ProtoDoublePress')), [
      named(
        'onDoublePress',
        gateExpr(lowered, root?.disabled, { kind: 'closure', body: invokeConns(ctx, doubles) })
      ),
      named('child', tree),
    ]);
  const pointerArgs = (pairs: readonly (readonly [event: string, prop: string])[]): Arg[] =>
    pairs.flatMap(([event, prop]) => {
      const list = localConnections.filter((conn) => conn.event === event);
      if (!list.length) return [];
      const hasPayload = list.some((conn) => conn.payload && readsPayload(ctx, conn));
      const paramName = hasPayload ? 'e' : '_';
      return [
        named(prop, {
          kind: 'closure',
          params: [{ name: paramName }],
          body: invokeConns(ctx, list, hasPayload ? name(paramName) : undefined),
        }),
      ];
    });
  const listenerArgs = pointerArgs([
    ['pointer.down', 'onPointerDown'],
    ['pointer.move', 'onPointerMove'],
    ['pointer.up', 'onPointerUp'],
    ['pointer.cancel', 'onPointerCancel'],
  ]);
  if (listenerArgs.length) {
    tree = call(name(fw('Listener')), [...listenerArgs, named('child', tree)]);
  }
  const mouseArgs = pointerArgs([
    ['pointer.enter', 'onEnter'],
    ['pointer.leave', 'onExit'],
    ['pointer.move', 'onHover'],
  ]);
  if (mouseArgs.length) {
    tree = call(name(fw('MouseRegion')), [...mouseArgs, named('child', tree)]);
  }
  if (hasViewEpoch) {
    const told = (key: string, actions: readonly string[] = []) =>
      actions.length
        ? [
            named(key, {
              kind: 'closure',
              body: actions.map((fnId) => ({
                kind: 'if',
                cond: bin('&&', name('mounted'), name(ctx.viewMounted)),
                then: [{ kind: 'expr', expr: lowered.actionCall(fnId) }],
              })),
            }),
          ]
        : [];
    tree = call(name(host.support('ProtoViewEpoch')), [
      named('key', name(viewKey)),
      named('onMounted', name(beginView)),
      ...told('onCommitted', ctx.body.mounted),
      ...told('onUpdated', ctx.body.updated),
      named('onUnmounted', name(endView)),
      ...(detachInputs ? [named('onDetached', name(detachInputs))] : []),
      named('child', tree),
    ]);
  }
  return { tree, pressGroups };
}

export function wrapFocusAndKeys(
  ctx: FlutterBodyContext,
  initialTree: Expr,
  root: Extract<ViewNode, { kind: 'element' }> | undefined,
  pressGroups: readonly PressGroup[]
): Expr {
  const {
    lib: { fw },
    focusCap,
    focusNode,
    keyDown,
    keyUp,
    host,
    lowered,
  } = ctx;
  let tree = initialTree;
  const hasLocalKeys = keyDown.length > 0 || keyUp.length > 0;
  if (!focusCap && !hasLocalKeys) return tree;
  const participates = capInputExpr(lowered, focusCap, 'participates');
  // A text field holds the focus itself. What stands around it only hears its keys.
  const editor = focusCap && ctx.capOf('text-control');
  if (editor && !hasLocalKeys && !participates) return tree;
  const args: Arg[] = [];
  if (editor) {
    args.push(named('canRequestFocus', { kind: 'bool', value: false }));
    args.push(named('skipTraversal', { kind: 'bool', value: true }));
    if (participates) args.push(named('descendantsAreTraversable', participates));
  } else {
    const focusDisabled = disabledExpr(lowered, focusCap);
    if (focusDisabled)
      args.push(named('canRequestFocus', { kind: 'unary', op: '!', expr: focusDisabled }));
    if (participates)
      args.push(named('skipTraversal', { kind: 'unary', op: '!', expr: participates }));
    if (focusCap?.meta?.scopeEntry) args.push(named('autofocus', { kind: 'bool', value: true }));
    if (focusNode) args.push(named('focusNode', name(focusNode)));
  }
  if (hasLocalKeys) {
    args.push(
      named('onKeyEvent', {
        kind: 'closure',
        params: [{ name: '_' }, { name: 'e' }],
        body: [
          ...keyBranches(ctx, [...keyDown, ...keyUp], name('e'), true),
          { kind: 'return', value: member(name(fw('KeyEventResult')), 'ignored') },
        ],
      })
    );
  }
  args.push(named('child', tree));
  // A node that computes its stop must not be read by the widget that builds it.
  const computed =
    capInputExpr(lowered, focusCap, 'selected') ?? capInputExpr(lowered, focusCap, 'active');
  tree = call(name(hasLocalKeys || computed ? host.support('ProtoFocus') : fw('Focus')), args);
  // A focused surface takes the keys the app maps to activation, as Flutter's buttons do.
  const press = pressGroups.find((group) => group.event === 'press.commit');
  const key = press?.list.some((conn) => conn.payload) ? 'key' : undefined;
  if (focusCap && (press || root?.activate))
    tree = call(name(host.support(key ? 'ProtoKeyPress' : 'ProtoPress')), [
      named(
        'onPress',
        gateExpr(
          lowered,
          root?.disabled,
          press ? pressHandler(ctx, press, key) : lowered.entry(root!.activate!)
        )
      ),
      named('child', tree),
    ]);
  return tree;
}

export function globalRoutes(ctx: FlutterBodyContext, op: 'add' | 'remove'): Stmt[] {
  const { globalPointer, globalKey, host } = ctx;
  return [
    ...(globalPointer
      ? [
          {
            kind: 'expr' as const,
            expr: call(
              member(
                member(member(name('GestureBinding'), 'instance'), 'pointerRouter'),
                `${op}GlobalRoute`
              ),
              [name(globalPointer)]
            ),
          },
        ]
      : []),
    ...(globalKey
      ? [
          {
            kind: 'expr' as const,
            expr: call(member(name(host.support('ProtoKeys')), op), [name(globalKey)]),
          },
        ]
      : []),
  ];
}

export function buildGlobalInputMethods(ctx: FlutterBodyContext): Member[] {
  const {
    globalAttached,
    globalPointer,
    globalKey,
    globalViewId,
    detachInputs,
    pointerGlobals,
    keyGlobals,
    retiring,
  } = ctx;
  if (!globalAttached) return [];
  const eventParam = 'event';
  const branches: Stmt[] = [];
  const eventTests: readonly (readonly [string, Expr])[] = [
    ['pointer.down', { kind: 'is', expr: name(eventParam), type: { name: 'PointerDownEvent' } }],
    [
      'pointer.move',
      bin(
        '||',
        { kind: 'is', expr: name(eventParam), type: { name: 'PointerMoveEvent' } },
        { kind: 'is', expr: name(eventParam), type: { name: 'PointerHoverEvent' } }
      ),
    ],
    ['pointer.up', { kind: 'is', expr: name(eventParam), type: { name: 'PointerUpEvent' } }],
    [
      'pointer.cancel',
      { kind: 'is', expr: name(eventParam), type: { name: 'PointerCancelEvent' } },
    ],
  ];
  for (const [eventName, cond] of eventTests) {
    const selected = pointerGlobals.filter((conn) => conn.event === eventName);
    if (!selected.length) continue;
    branches.push({
      kind: 'if',
      cond,
      then: invokeConns(ctx, selected, name(eventParam)),
    });
  }
  const guardParts: Expr[] = [
    { kind: 'unary', op: '!', expr: name('mounted') },
    ...(retiring ? [name(retiring)] : []),
    { kind: 'unary', op: '!', expr: name(globalAttached) },
  ];
  const guardCond = guardParts.slice(1).reduce((acc, part) => bin('||', acc, part), guardParts[0]!);
  return [
    {
      kind: 'method',
      ret: { name: 'void' },
      name: detachInputs,
      body: [
        {
          kind: 'if',
          cond: { kind: 'unary', op: '!', expr: name(globalAttached) },
          then: [{ kind: 'return' }],
        },
        {
          kind: 'expr',
          expr: bin('=', name(globalAttached), { kind: 'bool', value: false }),
        },
        ...globalRoutes(ctx, 'remove'),
      ],
    },
    ...(globalPointer
      ? [
          {
            kind: 'method' as const,
            ret: { name: 'void' },
            name: globalPointer,
            params: [{ name: eventParam, type: { name: 'PointerEvent' } }],
            body: [
              {
                kind: 'if' as const,
                cond: bin(
                  '||',
                  guardCond,
                  bin('!=', member(name(eventParam), 'viewId'), name(globalViewId))
                ),
                then: [{ kind: 'return' as const }],
              },
              ...branches,
            ],
          },
        ]
      : []),
    ...(globalKey
      ? [
          {
            kind: 'method' as const,
            ret: { name: 'bool' },
            name: globalKey,
            params: [{ name: eventParam, type: { name: 'KeyEvent' } }],
            body: [
              {
                kind: 'if' as const,
                cond: guardCond,
                then: [{ kind: 'return' as const, value: { kind: 'bool', value: false } }],
              },
              ...keyBranches(ctx, keyGlobals, name(eventParam)),
              { kind: 'return' as const, value: { kind: 'bool', value: false } },
            ] as Stmt[],
          },
        ]
      : []),
  ];
}

/** Both public commands and committed effects ask the real FocusNode. Flutter owns
 * highlight modality, and has no preventScroll option for a focus request. */
export function requestFocusBody(ctx: FlutterBodyContext, receiver?: Expr): Stmt[] {
  const disabled = disabledExpr(ctx.lowered, ctx.focusCap, receiver);
  const on = (key: string) => (receiver ? member(receiver, key) : name(key));
  const body: Stmt[] = [];
  if (disabled) body.push({ kind: 'if', cond: disabled, then: [{ kind: 'return' }] });
  body.push({ kind: 'expr', expr: call(member(on(ctx.focusNode), 'requestFocus')) });
  if (ctx.syncFocus) body.push({ kind: 'expr', expr: call(on(ctx.syncFocus)) });
  return body;
}

export function buildFocusSyncMethods(ctx: FlutterBodyContext): Member[] {
  const {
    lib: { fw },
    syncFocus,
    focusPublish,
    focusNode,
    highlightChanged,
    lowered,
  } = ctx;
  const methods: Member[] = [];
  if (ctx.host.requestFocus)
    methods.push({
      kind: 'method',
      ret: { name: 'void' },
      name: ctx.host.requestFocus,
      body: requestFocusBody(ctx),
    });
  if (!syncFocus || !focusPublish) return methods;
  const focused = createHostLocals(ctx).take('focused');
  const disabled = disabledExpr(lowered, ctx.focusCap);
  // Disabling siblings together can make Flutter restore the previously focused
  // sibling after it too became disabled. Let the host release it and notify us.
  const releaseDisabled: Stmt[] = disabled
    ? [
        {
          kind: 'if',
          cond: bin('&&', name(focused), disabled),
          then: [
            { kind: 'expr', expr: call(member(name(focusNode), 'unfocus')) },
            { kind: 'return' },
          ],
        },
      ]
    : [];
  return [
    ...methods,
    {
      kind: 'method',
      ret: { name: 'void' },
      name: syncFocus,
      body: [
        {
          kind: 'if',
          cond: { kind: 'unary', op: '!', expr: name('mounted') },
          then: [{ kind: 'return' }],
        },
        {
          kind: 'final',
          name: focused,
          init: member(name(focusNode), 'hasPrimaryFocus'),
        },
        ...releaseDisabled,
        {
          kind: 'expr',
          expr: call(lowered.entry(focusPublish), [
            name(focused),
            bin(
              '&&',
              name(focused),
              bin(
                '==',
                member(member(name(fw('FocusManager')), 'instance'), 'highlightMode'),
                member(name(fw('FocusHighlightMode')), 'traditional')
              )
            ),
          ]),
        },
      ],
    },
    {
      kind: 'method',
      ret: { name: 'void' },
      name: highlightChanged,
      params: [{ name: '_', type: { name: fw('FocusHighlightMode') } }],
      body: call(name(syncFocus)),
    },
  ];
}
