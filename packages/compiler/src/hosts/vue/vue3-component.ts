/** Vue 3 Composition API component assembly (`defineComponent`, `setup`, lifecycle hooks, render). */
import ts from 'typescript';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  arrow,
  method,
  object,
  ret,
  stmt,
  type VueHostState,
  type VueInputFrame,
  type VueLocalHandle,
  type VuePreparedModule,
} from './ast.ts';

// Vue patches individual props in sequence. One pre-flush publication keeps sync
// observers of exposed getters on the last complete set until patching finishes.
export function vueInputFrame(
  props: string,
  name: string,
  vue: (name: string) => ts.Identifier
): VueInputFrame {
  const value = member(id(name), 'value');
  const init = f.createCallExpression(vue('shallowRef'), [f.createTypeQueryNode(id(props))], []);
  const publish = f.createAssignment(
    value,
    f.createObjectLiteralExpression([f.createSpreadAssignment(id(props))])
  );
  return {
    read: f.createNonNullExpression(value),
    setup: [
      variable(name, init),
      stmt(call(vue('watchEffect'), [arrow([], block([stmt(publish)]))])),
    ],
  };
}

function vue3PropPresence({
  names,
  vue,
  hasOwner,
  fallbackSource,
  beforeUpdateGeometry,
}: VueHostState) {
  if (!fallbackSource) return [];
  const { raw, tick, instance } = fallbackSource;
  const current = variable(instance.text, call(vue('getCurrentInstance')));
  if (!hasOwner) return [current];
  const last = id(names.take('$lastVnodeProps'));
  const next = id(names.take('$nextVnodeProps'));
  beforeUpdateGeometry.unshift(
    variable(next.text, raw),
    f.createIfStatement(
      f.createStrictInequality(next, last),
      block([
        stmt(f.createAssignment(last, next)),
        stmt(f.createPostfixIncrement(member(tick, 'value'))),
      ])
    )
  );
  return [
    current,
    variable(last.text, raw, undefined, true),
    variable(tick.text, call(vue('shallowRef'), [f.createNumericLiteral(0)])),
  ];
}

export function assembleVue3Module(
  state: VueHostState,
  prepared: VuePreparedModule,
  view: ts.Expression,
  handle: VueLocalHandle
): readonly ts.Statement[] {
  const {
    names,
    localName,
    props,
    hasChildren,
    vue,
    slots,
    frame,
    emits,
    emit,
    mountedGeometry,
    mountedNativeViews,
    updatedNativeViews,
    activatedGeometry,
    beforeUpdateGeometry,
    updated,
    watchBindRoot,
    rootSvg,
    portalOwnerRef,
    usesWindowSlot,
    refreshTickRef,
    renderSteps,
    anatomyProvides,
  } = state;
  const {
    body,
    bind,
    created,
    updated: preparedUpdated,
    beforeDispose,
    epoch,
    rootToken,
    rootTokenDecls,
    activity,
    activityStep,
    buildDispose,
    entries,
  } = prepared;

  const mountedNativeRoot =
    watchBindRoot && mountedNativeViews.length ? id(names.take('$mountedRoot')) : undefined;
  const mountedNativeOwner =
    watchBindRoot && mountedNativeViews.length ? id(names.take('$mountedOwner')) : undefined;
  const needsNativeCommit =
    mountedNativeRoot && mountedNativeOwner && epoch && bind && updatedNativeViews.length
      ? id(names.take('$needsNativeCommit'))
      : undefined;

  const bindRoot = (on: boolean) =>
    epoch && bind
      ? [
          (() => {
            const callEpoch = stmt(
              call(epoch, [on ? (rootToken ?? member(id(bind.name), 'value')) : f.createNull()])
            );
            return on && watchBindRoot && portalOwnerRef
              ? f.createIfStatement(member(portalOwnerRef, 'value'), callEpoch)
              : callEpoch;
          })(),
        ]
      : [];

  const publishMountedNative =
    mountedNativeRoot && mountedNativeOwner && epoch && bind
      ? (root: ts.Expression, owner: ts.Expression) =>
          f.createIfStatement(
            f.createBinaryExpression(
              f.createBinaryExpression(root, ts.SyntaxKind.AmpersandAmpersandToken, owner),
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createBinaryExpression(
                f.createStrictInequality(root, mountedNativeRoot),
                ts.SyntaxKind.BarBarToken,
                f.createStrictInequality(owner, mountedNativeOwner)
              )
            ),
            block([
              ...(needsNativeCommit
                ? [stmt(f.createAssignment(needsNativeCommit, f.createFalse()))]
                : []),
              stmt(call(epoch, [root])),
              ...mountedNativeViews,
              stmt(f.createAssignment(mountedNativeRoot, root)),
              stmt(f.createAssignment(mountedNativeOwner, owner)),
            ])
          )
      : undefined;

  const clearMountedNative =
    mountedNativeRoot && mountedNativeOwner
      ? [
          stmt(f.createAssignment(mountedNativeRoot, f.createNull())),
          stmt(f.createAssignment(mountedNativeOwner, f.createNull())),
        ]
      : [];

  const mount = [
    ...(publishMountedNative ? [f.createEmptyStatement()] : bindRoot(true)),
    ...created,
    ...mountedGeometry,
  ];
  const dispose = buildDispose(bindRoot(false));
  const hooks =
    bind && epoch
      ? [
          ...rootTokenDecls,
          ...(needsNativeCommit
            ? [variable(needsNativeCommit.text, f.createFalse(), undefined, true)]
            : []),
          ...(mountedNativeRoot && mountedNativeOwner
            ? [
                variable(
                  mountedNativeRoot.text,
                  f.createNull(),
                  f.createUnionTypeNode([
                    f.createTypeReferenceNode('HTMLElement'),
                    f.createLiteralTypeNode(f.createNull()),
                  ]),
                  true
                ),
                variable(
                  mountedNativeOwner.text,
                  f.createNull(),
                  f.createUnionTypeNode([
                    f.createTypeReferenceNode('HTMLElement'),
                    f.createLiteralTypeNode(f.createNull()),
                  ]),
                  true
                ),
              ]
            : []),
          variable(epoch.text, bind.initializer),
        ]
      : [];

  const bindings: ts.BindingElement[] = [];
  if (hasChildren || usesWindowSlot)
    bindings.push(f.createBindingElement(undefined, 'slots', slots));
  if (state.portalAttrs && ts.isIdentifier(state.portalAttrs)) {
    entries.push(property('inheritAttrs', f.createFalse()));
    bindings.push(f.createBindingElement(undefined, 'attrs', state.portalAttrs));
  }
  if (emits.length) entries.push(property('emits', object(emits)));
  if (emit) bindings.push(f.createBindingElement(undefined, 'emit', emit));
  const params = [param(props)];

  const setupBody: ts.Statement[] = [
    ...vue3PropPresence(state),
    ...(frame?.setup ?? []),
    ...activity,
    ...body,
    ...anatomyProvides,
    ...hooks,
  ];

  if (bind && !rootToken)
    setupBody.push(
      variable(
        bind.name,
        f.createCallExpression(
          vue('shallowRef'),
          [
            f.createUnionTypeNode([
              f.createTypeReferenceNode(rootSvg ? 'Element' : 'HTMLElement'),
              f.createLiteralTypeNode(f.createNull()),
            ]),
          ],
          [f.createNull()]
        )
      )
    );

  if (bind && !rootToken && watchBindRoot) {
    const watchScope = names.scope();
    const el = id(watchScope.take('$el'));
    const prev = id(watchScope.take('$prev'));
    setupBody.push(
      stmt(
        call(vue('watch'), [
          id(bind.name),
          arrow(
            [param(el.text), param(prev.text)],
            block([
              f.createIfStatement(
                f.createBinaryExpression(
                  el,
                  ts.SyntaxKind.AmpersandAmpersandToken,
                  f.createBinaryExpression(
                    f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, prev),
                    ts.SyntaxKind.BarBarToken,
                    f.createStrictInequality(el, prev)
                  )
                ),
                block(
                  publishMountedNative
                    ? [publishMountedNative(el, member(portalOwnerRef!, 'value'))]
                    : []
                )
              ),
            ])
          ),
          object([property('flush', f.createStringLiteral('post'))]),
        ])
      )
    );
    if (portalOwnerRef) {
      const ownerScope = names.scope();
      const owner = id(ownerScope.take('$owner'));
      const previousOwner = id(ownerScope.take('$previousOwner'));
      setupBody.push(
        stmt(
          call(vue('watch'), [
            portalOwnerRef,
            arrow(
              [param(owner.text), param(previousOwner.text)],
              block([
                f.createIfStatement(
                  f.createBinaryExpression(
                    owner,
                    ts.SyntaxKind.AmpersandAmpersandToken,
                    f.createStrictInequality(owner, previousOwner)
                  ),
                  block(
                    publishMountedNative
                      ? [publishMountedNative(member(id(bind.name), 'value'), owner)]
                      : []
                  )
                ),
              ])
            ),
            object([property('flush', f.createStringLiteral('post'))]),
          ])
        )
      );
    }
  }

  const hook = (name: string, steps: ts.Statement[]) => {
    if (steps.length) setupBody.push(stmt(call(vue(name), [arrow([], block(steps))])));
  };
  hook('onMounted', mount);
  hook('onBeforeUpdate', beforeUpdateGeometry);
  if (needsNativeCommit && mountedNativeRoot && mountedNativeOwner && bind && portalOwnerRef) {
    updated.push(
      f.createIfStatement(
        f.createBinaryExpression(
          f.createBinaryExpression(
            f.createBinaryExpression(
              f.createBinaryExpression(
                needsNativeCommit,
                ts.SyntaxKind.AmpersandAmpersandToken,
                mountedNativeRoot
              ),
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createStrictEquality(member(id(bind.name), 'value'), mountedNativeRoot)
            ),
            ts.SyntaxKind.AmpersandAmpersandToken,
            mountedNativeOwner
          ),
          ts.SyntaxKind.AmpersandAmpersandToken,
          f.createStrictEquality(member(portalOwnerRef, 'value'), mountedNativeOwner)
        ),
        block([stmt(f.createAssignment(needsNativeCommit, f.createFalse())), ...updatedNativeViews])
      )
    );
  } else if (updatedNativeViews.length) {
    updated.push(...updatedNativeViews);
  }
  hook('onUpdated', [...updated, ...preparedUpdated]);
  hook('onActivated', [
    ...activityStep(true),
    ...(publishMountedNative
      ? [publishMountedNative(member(id(bind!.name), 'value'), member(portalOwnerRef!, 'value'))]
      : [...bindRoot(true), ...mountedNativeViews]),
    ...activatedGeometry,
  ]);
  hook('onDeactivated', [...activityStep(false), ...bindRoot(false), ...clearMountedNative]);
  hook('onBeforeUnmount', [
    ...activityStep(false),
    ...beforeDispose,
    ...dispose,
    ...clearMountedNative,
  ]);

  if (handle) {
    const expose = id(names.take('$expose'));
    bindings.push(f.createBindingElement(undefined, 'expose', expose));
    setupBody.push(stmt(call(expose, [object(handle.properties)])));
  }
  if (bindings.length)
    params.push(
      f.createParameterDeclaration(undefined, undefined, f.createObjectBindingPattern(bindings))
    );

  const steps = [
    ...(refreshTickRef ? [stmt(f.createVoidExpression(member(refreshTickRef, 'value')))] : []),
    ...(needsNativeCommit ? [stmt(f.createAssignment(needsNativeCommit, f.createTrue()))] : []),
    ...renderSteps,
  ];
  setupBody.push(ret(arrow([], steps.length ? block([...steps, ret(view)]) : view)));
  entries.push(method('setup', params, setupBody));
  return [variable(localName, call(vue('defineComponent'), [object(entries)]))];
}
