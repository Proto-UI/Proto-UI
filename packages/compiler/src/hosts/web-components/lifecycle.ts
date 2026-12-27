/** Web Components view invalidation, public-owner view shell, handle forwarding, and lifecycle. */
import ts from 'typescript';
import type { LocalHost } from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  propertyName,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  arrow,
  assign,
  bindType,
  callIfSet,
  either,
  field,
  leave,
  memberIfSet,
  memberName,
  microtask,
  observeHost,
  optional,
  optionalThunk,
  priv,
  readonly,
  release,
  stmt,
  thunk,
  typeRef,
  viewProperty,
  voidType,
} from './ast.ts';
import { type WcHostState, elementsSupport, refuseWc } from './state.ts';
import { buildAnatomyRebind, buildContextSubscription } from './context-and-anatomy.ts';
import type { LoweredDomView, WcRootView } from './dom-tree.ts';

type WcLocalHandle = Parameters<LocalHost['module']>[3];
type WcLocalLifecycle = Parameters<LocalHost['module']>[4];

export interface ElementLifecycleResult {
  readonly shell: ts.ClassElement[];
  readonly types: ts.Statement[];
  readonly connect: ts.Statement[];
  readonly detach: ts.Statement[];
  readonly retired: ts.Statement[];
  readonly pending: string;
  readonly projected: ReadonlySet<string>;
  readonly ownerRerender: boolean;
  readonly subscribe: ts.Statement[];
  readonly unsubscribe: (clear: boolean) => ts.Statement[];
  readonly unsubscribeAnatomy: (clear: boolean) => ts.Statement[];
}

export function buildElementLifecycle(
  state: WcHostState,
  lowered: LoweredDomView,
  scopedBody: readonly ts.Statement[],
  rootView: WcRootView,
  handle: WcLocalHandle,
  lifecycle: WcLocalLifecycle
): ElementLifecycleResult {
  const hostCarrier = rootView.kind !== 'inner';
  const separateTemplate = rootView.kind === 'host' && rootView.hasTemplate;
  const {
    names,
    imports,
    localName,
    hasOwner,
    root,
    render,
    invalidate,
    stale,
    owner,
    self,
    mounted,
    opened,
    detached,
    attached,
    scheduler,
    synchronizer,
    inputs,
    childNodes,
    anatomyBindings,
    anatomyProviders,
    publishers,
    liveViewPublishes,
    retireExtras,
    windowResets,
    syncedInputs,
    syncs,
    invalidates,
    capturesHost,
    inputObserver,
  } = state;
  const {
    build,
    patch,
    ownerChildren,
    slotMarkers,
    hostWrites,
    writesHost,
    releaseHost,
    rootType,
    templateType,
    hasGeometry,
    schedules,
    draws,
    reconnectRender,
  } = lowered;

  // A connection that throws leaves nothing on the caller's element.
  const failure = names.take('$error');
  const undress = (statements: readonly ts.Statement[]): readonly ts.Statement[] =>
    writesHost && statements.length
      ? [
          f.createTryStatement(
            block(statements),
            f.createCatchClause(
              failure,
              block([...releaseHost, f.createThrowStatement(id(failure))])
            ),
            undefined
          ),
        ]
      : statements;

  const viewDetached = hostCarrier ? f.createStrictInequality(mounted, f.createThis()) : detached;
  const viewAttached = hostCarrier ? f.createStrictEquality(mounted, f.createThis()) : attached;
  if (invalidates)
    build.push(
      variable(stale, f.createFalse(), undefined, true),
      variable(
        invalidate,
        arrow([
          leave(either(id(stale), viewDetached)),
          assign(id(stale), f.createTrue()),
          microtask([
            assign(id(stale), f.createFalse()),
            f.createIfStatement(viewAttached, stmt(call(id(render)))),
          ]),
        ])
      ),
      ...(schedules ? [assign(scheduler, id(invalidate))] : [])
    );
  if (draws) build.push(variable(render, arrow(patch)));
  if (reconnectRender)
    build.push(
      assign(
        priv('#rerender'),
        invalidates
          ? arrow([f.createIfStatement(f.createLogicalNot(id(stale)), stmt(call(id(render))))])
          : id(render)
      )
    );

  const pending = names.take('$epoch');
  const projected = new Set(
    handle?.properties.flatMap((item) =>
      ts.isGetAccessorDeclaration(item) ? [memberName(item)] : []
    )
  );
  const { bind, created = [], retire = [] } = lifecycle ?? {};
  const ownerRerender = hasOwner && childNodes.size > 0 && schedules;
  const assignSync = syncs.length
    ? [
        assign(
          synchronizer,
          syncedInputs || syncs.length !== 1
            ? arrow([
                ...(syncedInputs ? [syncedInputs.refresh] : []),
                ...syncs.map((fn) => stmt(call(fn))),
              ])
            : syncs[0]!
        ),
      ]
    : [];
  const clearSync = syncs.length ? [assign(synchronizer, id('undefined'))] : [];

  // A public owner outlives a move and serves its handle before the first connection.
  // Retirement releases it; the next connection opens a new view and state.
  const shell: ts.ClassElement[] = writesHost
    ? [
        f.createPropertyDeclaration(
          undefined,
          f.createPrivateIdentifier('#hostRoot'),
          undefined,
          undefined,
          f.createNewExpression(elementsSupport(state, 'HostRoot'), undefined, [f.createThis()])
        ),
        ...observeHost(hostWrites),
      ]
    : [];

  const mountTemplate = (template: ts.Expression) =>
    stmt(
      rootView.fragment
        ? call(member(template, 'mount'), [f.createThis()])
        : call(member(f.createThis(), 'append'), [template])
    );
  const disconnected = () => f.createLogicalNot(member(f.createThis(), 'isConnected'));
  const { subscribe, unsubscribe, unsubscribeAnatomy } = buildContextSubscription(state, schedules);

  let connect: ts.Statement[], retired: ts.Statement[];
  const detach: ts.Statement[] = [],
    types: ts.Statement[] = [];
  const bindSlot = ([start, end]: readonly [string, string]) =>
    call(id(imports.add('@proto.ui/compiler/support/elements', 'bindContentSlot')), [
      f.createThis(),
      id(root),
      id(start),
      id(end),
    ]);

  if (hasOwner) {
    // Like the existing emitter, a move detaches view listeners and view tasks at once
    // unless detaching runs authored cleanup, which waits for retirement.
    // Authored creation runs once per view, after a render that leaves the element
    // connected. A connection that a render undid retries on the next connection.
    const retireView = [
        stmt(call(member(id(owner), 'release'))),
        ...anatomyBindings.map(({ participant }) =>
          stmt(call(member(participant, 'bind'), [id('undefined')]))
        ),
        ...retireExtras,
        ...releaseHost,
        ...retire,
      ],
      done = names.take('$created'),
      draw = names.take('$draw'),
      unslot = slotMarkers ? names.take('$unslot') : undefined,
      mount =
        created.length || ownerChildren.length
          ? [
              leave(id(done)),
              ...ownerChildren,
              ...(draws ? [f.createIfStatement(id(draw), stmt(call(id(render))))] : []),
              leave(disconnected()),
              assign(id(done), f.createTrue()),
              ...created,
            ]
          : [];
    const members: (readonly [string, ts.TypeNode, ts.Expression])[] = [
      ['root', rootType, hostCarrier ? f.createThis() : id(root)],
      ...(separateTemplate ? ([['template', templateType, id(root)]] as const) : []),
      [
        'owner',
        typeRef(
          id(imports.add('@proto.ui/compiler/support/actions', 'LiveInputs', 'LiveInputs', true))
            .text,
          [f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)]
        ),
        id(owner),
      ],
      ...(draws ? ([['render', thunk(), id(render)]] as const) : []),
      ...(ownerRerender
        ? ([
            [
              'rerender',
              thunk(),
              invalidates
                ? arrow([
                    f.createIfStatement(f.createLogicalNot(id(stale)), stmt(call(id(render)))),
                  ])
                : id(render),
            ],
          ] as const)
        : []),
      ...(mount.length
        ? ([
            [
              'mount',
              f.createFunctionTypeNode(
                undefined,
                [param(draw, f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword))],
                voidType()
              ),
              f.createArrowFunction(
                undefined,
                undefined,
                draws ? [param(draw)] : [],
                undefined,
                undefined,
                block(mount)
              ),
            ],
          ] as const)
        : []),
      ...(bind ? ([['bind', bindType(), id(bind.name)]] as const) : []),
      ...(slotMarkers && unslot
        ? ([
            [
              'slot',
              thunk(),
              arrow([
                stmt(
                  f.createBinaryExpression(
                    id(unslot),
                    ts.SyntaxKind.QuestionQuestionEqualsToken,
                    bindSlot(slotMarkers)
                  )
                ),
              ]),
            ],
            ['unslot', thunk(), arrow(release(id(unslot)))],
          ] as const)
        : []),
      ...(anatomyBindings.length
        ? ([['rebindAnatomy', thunk(), arrow(buildAnatomyRebind(state))]] as const)
        : []),
      ['retire', thunk(), arrow(retireView)],
      ...(liveViewPublishes.length
        ? ([
            [
              'publishView',
              thunk(),
              arrow([leave(f.createLogicalNot(mounted)), ...liveViewPublishes]),
            ],
          ] as const)
        : []),
      ...(windowResets.length ? ([['resetWindow', thunk(), arrow(windowResets)]] as const) : []),
      ...(inputObserver ? ([['observe', thunk(), id(inputObserver.name)]] as const) : []),
      ...(inputObserver?.captureName
        ? ([
            [
              'captureObserved',
              f.createFunctionTypeNode(undefined, [], optionalThunk()),
              id(inputObserver.captureName),
            ],
          ] as const)
        : []),
      ...(inputObserver?.resetName
        ? ([['resetObserved', thunk(), id(inputObserver.resetName)]] as const)
        : []),
      ...[...publishers.values()].map(([key, publish]) => [key, thunk(), publish] as const),
    ];
    const viewName = names.take(`${localName}View`),
      viewType = typeRef(viewName);
    types.push(
      f.createTypeAliasDeclaration(
        undefined,
        viewName,
        undefined,
        f.createTypeLiteralNode([
          ...members.map(([name, type]) =>
            f.createPropertySignature(readonly, name, undefined, type)
          ),
          ...(handle
            ? [f.createPropertySignature(readonly, 'handle', undefined, typeRef(handle.typeName))]
            : []),
        ])
      )
    );
    const current = names.take('view');
    const instance = f.createBinaryExpression(
      opened,
      ts.SyntaxKind.QuestionQuestionToken,
      call(priv('#open'))
    );
    const handled = (name: string) =>
      member(member(f.createParenthesizedExpression(instance), 'handle'), name);
    shell.push(
      field('#view', optional(viewType)),
      f.createMethodDeclaration(
        undefined,
        undefined,
        f.createPrivateIdentifier('#open'),
        undefined,
        undefined,
        [],
        viewType,
        block([
          ...(capturesHost ? [variable(self, f.createThis())] : []),
          ...scopedBody,
          ...anatomyProviders.map(({ index, domain }) =>
            assign(priv(`#anatomyProvide${index}`), arrow([f.createReturnStatement(domain)]))
          ),
          ...assignSync,
          ...(bind ? [variable(bind.name, bind.initializer)] : []),
          ...(mount.length ? [variable(done, f.createFalse(), undefined, true)] : []),
          ...(unslot ? [variable(unslot, undefined, optionalThunk(), true)] : []),
          ...build,
          f.createReturnStatement(
            f.createAssignment(
              opened,
              f.createObjectLiteralExpression(
                [
                  ...members.map(([name, , value]) => viewProperty(name, value)),
                  ...(handle
                    ? [
                        viewProperty(
                          'handle',
                          call(member(id('Object'), 'freeze'), [
                            f.createObjectLiteralExpression(handle.properties, true),
                          ])
                        ),
                      ]
                    : []),
                ],
                true
              )
            )
          ),
        ])
      ),
      ...(handle?.properties ?? []).flatMap<ts.ClassElement>((item) => {
        const name = memberName(item);
        if (ts.isGetAccessorDeclaration(item)) {
          // Preserve the exposed flag, delegating native reflection (including until-found) to the platform.
          if (name === 'hidden') {
            const native = member(f.createSuper(), name);
            return [
              f.createGetAccessorDeclaration(
                undefined,
                propertyName(name),
                [],
                undefined,
                block([f.createReturnStatement(either(native, handled(name)))])
              ),
              f.createSetAccessorDeclaration(
                undefined,
                propertyName(name),
                [
                  param(
                    'value',
                    f.createIndexedAccessTypeNode(
                      typeRef('HTMLElement'),
                      f.createLiteralTypeNode(f.createStringLiteral(name))
                    )
                  ),
                ],
                block([assign(native, id('value'))])
              ),
            ];
          }
          return [
            f.createGetAccessorDeclaration(
              undefined,
              propertyName(name),
              [],
              // Beside an input's setter the read type is the projection's, not the input's.
              inputs.some((input) => input.name === name)
                ? f.createIndexedAccessTypeNode(
                    typeRef(handle!.typeName),
                    f.createLiteralTypeNode(f.createStringLiteral(name))
                  )
                : undefined,
              block([f.createReturnStatement(handled(name))])
            ),
          ];
        }
        const args = f.createParameterDeclaration(
          undefined,
          f.createToken(ts.SyntaxKind.DotDotDotToken),
          'args',
          undefined,
          typeRef('Parameters', [
            f.createIndexedAccessTypeNode(
              typeRef(handle!.typeName),
              f.createLiteralTypeNode(f.createStringLiteral(name))
            ),
          ])
        );
        return [
          f.createMethodDeclaration(
            undefined,
            undefined,
            propertyName(name),
            undefined,
            undefined,
            [args],
            undefined,
            block([
              f.createReturnStatement(call(handled(name), [f.createSpreadElement(id('args'))])),
            ])
          ),
        ];
      })
    );
    const rebind = (target: ts.Expression) => stmt(call(member(id(current), 'bind'), [target]));
    const renderMethod = ownerRerender ? 'rerender' : 'render';
    connect = [
      variable(current, opened, undefined, true),
      ...(bind || mount.length || anatomyBindings.length
        ? [
            f.createIfStatement(
              mounted,
              block([
                ...(anatomyBindings.length
                  ? [
                      stmt(
                        call(member(f.createNonNullExpression(id(current)), 'rebindAnatomy'), [])
                      ),
                    ]
                  : []),
                ...(bind
                  ? [stmt(call(member(f.createNonNullExpression(id(current)), 'bind'), [mounted]))]
                  : []),
                ...(hasGeometry && draws
                  ? [stmt(call(member(f.createNonNullExpression(id(current)), renderMethod), []))]
                  : []),
                ...(mount.length
                  ? [
                      stmt(
                        call(member(f.createNonNullExpression(id(current)), 'mount'), [
                          f.createTrue(),
                        ])
                      ),
                    ]
                  : []),
                f.createReturnStatement(),
              ])
            ),
          ]
        : []),
      f.createIfStatement(
        f.createLogicalNot(
          f.createCallChain(
            f.createPropertyAccessChain(
              f.createPropertyAccessChain(
                id(current),
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'owner'
              ),
              undefined,
              'active'
            ),
            undefined,
            undefined,
            []
          )
        ),
        assign(id(current), call(priv('#open')))
      ),
      ...(anatomyBindings.length ? [stmt(call(member(id(current), 'rebindAnatomy')))] : []),
      ...(inputObserver?.resetName ? [stmt(call(member(id(current), 'observe')))] : []),
      assign(mounted, hostCarrier ? f.createThis() : member(id(current), 'root')),
      ...(rootView.hasTemplate
        ? [mountTemplate(member(id(current), separateTemplate ? 'template' : 'root'))]
        : []),
      ...(slotMarkers ? [stmt(call(member(id(current), 'slot')))] : []),
      ...undress([
        ...(hasGeometry
          ? [
              ...(bind ? [rebind(member(id(current), 'root'))] : []),
              ...(draws ? [stmt(call(member(id(current), renderMethod)))] : []),
            ]
          : [
              ...(draws ? [stmt(call(member(id(current), renderMethod)))] : []),
              ...(bind ? [rebind(member(id(current), 'root'))] : []),
            ]),
        ...(mount.length ? [stmt(call(member(id(current), 'mount'), [f.createFalse()]))] : []),
      ]),
    ];
    const deferDetach = Boolean(bind?.cleanup || bind?.deferDetach);
    if (bind && !deferDetach) detach.push(stmt(memberIfSet(opened, 'bind', f.createNull())));
    // The retired view keeps serving its released handle until a new connection.
    // Failing authored cleanup must still remove the view and release its owner.
    const finish = [
      ...unsubscribe(true),
      ...unsubscribeAnatomy(true),
      ...(slotMarkers ? [stmt(call(member(id(current), 'unslot')))] : []),
      ...clearSync,
      assign(mounted, id('undefined')),
      ...(rootView.hasTemplate
        ? [
            stmt(
              call(member(separateTemplate ? member(id(current), 'template') : id(root), 'remove'))
            ),
          ]
        : []),
      stmt(call(member(id(current), 'retire'))),
    ];
    retired = [
      variable(current, f.createNonNullExpression(opened)),
      ...(deferDetach
        ? [
            f.createTryStatement(
              block([rebind(f.createNull())]),
              undefined,
              block([f.createIfStatement(disconnected(), block(finish))])
            ),
          ]
        : finish),
    ];
  } else {
    if (
      handle ||
      created.length ||
      retire.length ||
      bind?.cleanup ||
      anatomyBindings.length ||
      anatomyProviders.length
    )
      refuseWc('a lifecycle without a public owner');
    const unslot = slotMarkers ? priv('#unslot') : undefined;
    if (unslot) shell.push(field('#unslot', optionalThunk()));
    const template = priv('#template');
    if (separateTemplate) shell.push(field('#template', optional(templateType)));
    const binder = priv('#bind');
    if (bind) {
      shell.push(field('#bind', optional(f.createParenthesizedType(bindType()))));
      detach.push(stmt(callIfSet(binder, f.createNull())));
    }
    connect = [
      ...(bind
        ? [
            f.createIfStatement(
              mounted,
              block([stmt(callIfSet(binder, mounted)), f.createReturnStatement()])
            ),
          ]
        : reconnectRender
          ? [
              f.createIfStatement(
                mounted,
                block([stmt(callIfSet(priv('#rerender'))), f.createReturnStatement()])
              ),
            ]
          : []),
      ...scopedBody,
      ...assignSync,
      ...(bind ? [variable(bind.name, bind.initializer), assign(binder, id(bind.name))] : []),
      ...build,
      ...(separateTemplate ? [assign(template, id(root))] : []),
      assign(mounted, hostCarrier ? f.createThis() : id(root)),
      ...(rootView.hasTemplate ? [mountTemplate(id(root))] : []),
      ...(slotMarkers && unslot ? [assign(unslot, bindSlot(slotMarkers))] : []),
      ...undress([
        ...(draws ? [stmt(call(id(render)))] : []),
        ...(bind ? [stmt(call(id(bind.name), [hostCarrier ? f.createThis() : id(root)]))] : []),
      ]),
    ];
    retired = [
      ...unsubscribe(true),
      ...clearSync,
      ...(bind ? [assign(binder, id('undefined'))] : []),
      ...(reconnectRender ? [assign(priv('#rerender'), id('undefined'))] : []),
      ...(unslot ? release(unslot) : []),
      ...releaseHost,
      assign(mounted, id('undefined')),
      ...(separateTemplate
        ? [stmt(memberIfSet(template, 'remove')), assign(template, id('undefined'))]
        : rootView.hasTemplate
          ? [stmt(call(member(id(root), 'remove')))]
          : []),
    ];
  }

  return {
    shell,
    types,
    connect,
    detach,
    retired,
    pending,
    projected,
    ownerRerender,
    subscribe,
    unsubscribe,
    unsubscribeAnatomy,
  };
}
