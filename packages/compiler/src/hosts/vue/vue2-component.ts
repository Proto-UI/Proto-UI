/** Vue 2 Options API component assembly (`Vue.extend`, `data()`, hidden instance closure, `render(h)`). */
import ts from 'typescript';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
  readonlyField,
  scalarType,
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
  type VueLocalHandle,
  type VuePreparedModule,
} from './ast.ts';

// Vue 2 patches props sequentially in updateChildComponent. Publishing one frozen
// snapshot before the component renders keeps sync observers off torn prop states.
export function vue2InputFrame(
  vm: ts.Identifier,
  Vue: ts.Identifier,
  name: string,
  readName: string,
  nextName: string,
  props: readonly string[],
  markFrame?: ts.Statement
) {
  const read = id(readName);
  const value = member(id(name), 'value');
  const snapshot = call(member(id('Object'), 'freeze'), [
    object(props.map((prop) => property(prop, member(vm, prop)))),
  ]);
  return {
    setup: [
      variable(readName, arrow([], snapshot)),
      variable(name, call(member(Vue, 'observable'), [object([property('value', call(read))])])),
    ],
    watch: stmt(
      call(member(vm, '$watch'), [
        read,
        arrow(
          [param(nextName)],
          block([...(markFrame ? [markFrame] : []), stmt(f.createAssignment(value, id(nextName)))])
        ),
      ])
    ),
  };
}

// A slotless child gets no update for an omitted key after explicit undefined.
// Queue a child watcher before the parent patches. Vue runs it after the patch,
// ahead of the child's owner watchers, rendering, activation and updated hooks.
function vue2PropPresence(state: VueHostState, Vue: ts.Identifier) {
  const { names, vm, fallbackSource } = state;
  if (!fallbackSource || !('keys' in fallbackSource)) return;
  const { raw, tick: propTick, keys: vue2FallbackKeys } = fallbackSource;
  const keys = id(names.take('$fallbackKeys'));
  const schedule = id(names.take('$queuePresence'));
  const patch = member(propTick, 'patch');
  const framed = state.frameName ? id(names.take('$framedPatch')) : undefined;
  const before = id(names.take('$before'));
  const next = id(names.take('$next'));
  const key = id(names.take('$key'));
  const prevProp = id(state.imports.add('@proto.ui/compiler/support/values', 'prevProp'));
  const own = (record: ts.Identifier) => call(member(id('Object'), 'hasOwn'), [record, key]);
  const empty = (record: ts.Identifier) =>
    f.createStrictEquality(call(prevProp, [record, key]), id('undefined'));
  const changed = arrow(
    [param(key.text)],
    f.createLogicalAnd(
      f.createStrictInequality(own(before), own(next)),
      f.createLogicalAnd(empty(before), empty(next))
    )
  );
  const parent = member(vm, '$parent');
  const listen = (method: '$on' | '$off') =>
    stmt(call(member(parent, method), [f.createStringLiteral('hook:beforeUpdate'), schedule]));
  const read = arrow(
    [],
    f.createParenthesizedExpression(f.createBinaryExpression(patch, ts.SyntaxKind.CommaToken, raw))
  );
  // Changing the frozen frame already notified every reader, including sync
  // handle subscribers. Only publish a separate tick for an otherwise silent patch.
  const publish = arrow(
    [param(next.text), param(before.text)],
    block([
      ...(framed ? [f.createIfStatement(f.createStrictEquality(framed, patch), ret())] : []),
      f.createIfStatement(
        f.createLogicalAnd(
          f.createLogicalAnd(
            f.createStrictInequality(before, next),
            f.createLogicalAnd(before, next)
          ),
          call(member(keys, 'some'), [changed])
        ),
        stmt(f.createPostfixIncrement(member(propTick, 'value')))
      ),
    ])
  );
  return {
    setup: [
      variable(
        propTick,
        call(member(Vue, 'observable'), [
          object([
            property('patch', f.createNumericLiteral(0)),
            property('value', f.createNumericLiteral(0)),
          ]),
        ])
      ),
      variable(
        keys,
        f.createArrayLiteralExpression(vue2FallbackKeys.map((k) => f.createStringLiteral(k)))
      ),
      ...(framed ? [variable(framed, f.createNumericLiteral(0), undefined, true)] : []),
      variable(schedule, arrow([], block([stmt(f.createPostfixIncrement(patch))]))),
    ],
    markFrame: framed && stmt(f.createAssignment(framed, patch)),
    watch: f.createIfStatement(parent, stmt(call(member(vm, '$watch'), [read, publish]))),
    mount: f.createIfStatement(parent, listen('$on')),
    dispose: f.createIfStatement(parent, listen('$off')),
  };
}

// Vue 2 can call render through a Proxy and hooks on the raw instance. A hidden
// property on the instance gives both receivers the same closure without data proxies.
export function vue2Instance(
  key: ts.Identifier,
  read: ts.Identifier,
  element: ts.TypeNode,
  vnode: ts.TypeNode,
  handle: string | undefined,
  provides: boolean,
  hooks: readonly string[]
) {
  const renderParams = [param('h', element)];
  const fields = [
    readonlyField('render', f.createFunctionTypeNode(undefined, renderParams, vnode)),
  ];
  const access = (field: string) => member(call(read, [f.createThis()]), field);
  const options: ts.ObjectLiteralElementLike[] = [
    method('render', renderParams, [ret(call(access('render'), [id('h')]))], vnode),
  ];
  if (handle) {
    const type = f.createTypeReferenceNode(handle);
    fields.push(readonlyField('handle', type));
    options.push(
      property('computed', object([method('handle', [], [ret(access('handle'))], type)]))
    );
  }
  if (provides) {
    const type = f.createTypeReferenceNode('Record', [
      f.createTypeReferenceNode('PropertyKey'),
      f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword),
    ]);
    fields.push(readonlyField('provide', f.createFunctionTypeNode(undefined, [], type)));
    options.push(method('provide', [], [ret(call(access('provide')))], type));
  }
  for (const name of hooks) {
    fields.push(readonlyField(name, f.createFunctionTypeNode(undefined, [], scalarType('unit'))));
    options.push(method(name, [], [stmt(call(access(name)))]));
  }
  const instance = f.createTypeLiteralNode([
    f.createPropertySignature(
      undefined,
      f.createComputedPropertyName(key),
      undefined,
      f.createTypeLiteralNode(fields)
    ),
  ]);
  const reader = arrow(
    [param('vm', f.createKeywordTypeNode(ts.SyntaxKind.ObjectKeyword))],
    f.createElementAccessExpression(f.createAsExpression(id('vm'), instance), key)
  );
  return { declarations: [variable(key, call(id('Symbol'))), variable(read, reader)], options };
}

export function assembleVue2Module(
  state: VueHostState,
  prepared: VuePreparedModule,
  view: ts.Expression,
  rootSlot: boolean,
  handle: VueLocalHandle
): readonly ts.Statement[] {
  const {
    names,
    imports,
    localName,
    vue,
    hName,
    h,
    vm,
    frameName,
    inputNames,
    watchers,
    mountedGeometry,
    activatedGeometry,
    beforeUpdateGeometry,
    updated,
    portalSurfaceRef,
    contextInjections,
    contextProviders,
    renderSteps,
  } = state;
  const {
    body,
    bind,
    created,
    epoch,
    rootToken,
    rootTokenDecls,
    activity,
    activityStep,
    buildDispose,
    entries,
  } = prepared;

  if (contextInjections.length) {
    entries.push(
      property(
        'inject',
        object(
          contextInjections.map(({ name, key }) =>
            property(name, object([property('from', key), property('default', id('undefined'))]))
          )
        )
      )
    );
  }

  const bindRoot = (on: boolean) =>
    epoch && bind
      ? [
          stmt(
            call(epoch, [
              on
                ? (rootToken ??
                  (portalSurfaceRef
                    ? f.createAsExpression(
                        member(member(vm, '$refs'), portalSurfaceRef),
                        f.createTypeReferenceNode('HTMLElement')
                      )
                    : member(vm, '$el')))
                : f.createNull(),
            ])
          ),
        ]
      : [];

  const mount = [...bindRoot(true), ...created, ...mountedGeometry];
  const dispose = buildDispose(bindRoot(false));
  const hooks = bind && epoch ? [...rootTokenDecls, variable(epoch.text, bind.initializer)] : [];

  const createElementType = f.createTypeReferenceNode(vue('CreateElement', true));
  const vnodeType = f.createTypeReferenceNode(vue('VNode', true));
  let renderBody: ts.Expression | ts.Block = renderSteps.length
    ? block([...renderSteps, ret(view)])
    : view;
  if (rootSlot) {
    const selected = id(names.take('children'));
    renderBody = block([
      ...renderSteps,
      variable(selected, view),
      ret(
        f.createConditionalExpression(
          f.createStrictEquality(member(selected, 'length'), f.createNumericLiteral(1)),
          undefined,
          f.createNonNullExpression(f.createElementAccessExpression(selected, 0)),
          undefined,
          call(h, [
            f.createStringLiteral('span'),
            object([
              property('style', object([property('display', f.createStringLiteral('contents'))])),
            ]),
            selected,
          ])
        )
      ),
    ]);
  }
  const renderFn = f.createArrowFunction(
    undefined,
    undefined,
    [param(hName, createElementType)],
    vnodeType,
    undefined,
    renderBody
  );
  const instanceState: ts.ObjectLiteralElementLike[] = [property('render', renderFn)];
  if (contextProviders) instanceState.push(method('provide', [], [ret(object(contextProviders))]));
  if (handle)
    instanceState.push(
      property('handle', call(member(id('Object'), 'freeze'), [object(handle.properties)]))
    );
  const Vue = id(imports.addDefault('vue', 'Vue'));
  const presence = vue2PropPresence(state, Vue);
  if (presence) {
    watchers.unshift(presence.watch);
    mount.unshift(presence.mount);
    dispose.unshift(presence.dispose);
  }
  const legacyFrame = frameName
    ? vue2InputFrame(
        vm,
        Vue,
        frameName,
        names.take('$readProps'),
        names.take('$next'),
        [...inputNames],
        presence?.markFrame
      )
    : undefined;
  if (legacyFrame) watchers.unshift(legacyFrame.watch);
  const hookNames: string[] = [];
  const hook = (name: string, steps: ts.Statement[]) => {
    if (!steps.length) return;
    hookNames.push(name);
    instanceState.push(method(name, [], steps));
  };
  hook('created', watchers);
  hook('mounted', mount);
  hook('beforeUpdate', beforeUpdateGeometry);
  hook('updated', updated);
  hook('activated', [...activityStep(true), ...bindRoot(true), ...activatedGeometry]);
  hook('deactivated', [...activityStep(false), ...bindRoot(false)]);
  hook('beforeDestroy', [...activityStep(false), ...dispose]);

  const key = id(names.take(`${localName}Key`));
  const instance = vue2Instance(
    key,
    id(names.take(`read${localName}Owner`)),
    createElementType,
    vnodeType,
    handle?.typeName,
    Boolean(contextProviders),
    hookNames
  );
  const attach = call(member(id('Object'), 'defineProperty'), [
    vm,
    key,
    object([property('value', object(instanceState))]),
  ]);
  entries.push(
    method(
      'data',
      [],
      [
        variable(vm, f.createThis()),
        ...(presence?.setup ?? []),
        ...(legacyFrame?.setup ?? []),
        ...activity,
        ...body,
        ...hooks,
        stmt(attach),
        ret(object([])),
      ]
    ),
    ...instance.options
  );
  // Vue 2 does not infer injected instance members from the inject option.
  const ctor = contextInjections.length
    ? f.createAsExpression(
        Vue,
        f.createTypeReferenceNode(vue('VueConstructor', true), [
          f.createIntersectionTypeNode([
            f.createTypeReferenceNode(Vue),
            f.createTypeLiteralNode(
              contextInjections.map(({ name, type }) =>
                f.createPropertySignature(
                  [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
                  propertyName(name),
                  f.createToken(ts.SyntaxKind.QuestionToken),
                  type
                )
              )
            ),
          ]),
        ])
      )
    : Vue;
  return [
    ...instance.declarations,
    variable(localName, call(member(ctor, 'extend'), [object(entries)])),
  ];
}
