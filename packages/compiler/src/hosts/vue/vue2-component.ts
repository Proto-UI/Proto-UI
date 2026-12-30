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
  props: readonly string[]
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
        arrow([param(nextName)], block([stmt(f.createAssignment(value, id(nextName)))])),
      ])
    ),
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
  const Vue = id(imports.addDefault('vue', 'Vue'));
  const frameSetup: ts.Statement[] = [];
  if (frameName && state.hasFallback) {
    const inputs = id(imports.add('@proto.ui/compiler/support/values', 'vue2Inputs'));
    const keys = Array.from(inputNames, (name) => f.createStringLiteral(name));
    frameSetup.push(variable(frameName, call(inputs, [Vue, vm, ...keys])));
  } else if (frameName) {
    const frame = vue2InputFrame(
      vm,
      Vue,
      frameName,
      names.take('$readProps'),
      names.take('$next'),
      [...inputNames]
    );
    frameSetup.push(...frame.setup);
    watchers.unshift(frame.watch);
  }

  const lifecycle = Object.entries({
    mounted: mount,
    beforeUpdate: beforeUpdateGeometry,
    updated: [...updated, ...preparedUpdated],
    activated: [...activityStep(true), ...bindRoot(true), ...activatedGeometry],
    deactivated: [...activityStep(false), ...bindRoot(false)],
    beforeDestroy: [...activityStep(false), ...beforeDispose, ...dispose],
  }).filter(([, steps]) => steps.length);
  const setup: ts.Statement[] = [];
  let instance: ReturnType<typeof vue2Instance> | undefined;
  if (state.hasFallback && !handle) {
    const options = member(vm, '$options');
    setup.push(stmt(f.createAssignment(member(options, 'render'), renderFn)));
    if (contextProviders)
      setup.push(stmt(f.createAssignment(member(options, 'provide'), object(contextProviders))));
    setup.push(...watchers);
    for (const [name, steps] of lifecycle) {
      setup.push(
        stmt(
          call(member(vm, '$on'), [f.createStringLiteral(`hook:${name}`), arrow([], block(steps))])
        )
      );
    }
  } else {
    if (watchers.length) lifecycle.unshift(['created', watchers]);
    const key = id(names.take(`${localName}Key`));
    instance = vue2Instance(
      key,
      id(names.take(`read${localName}Owner`)),
      createElementType,
      vnodeType,
      handle?.typeName,
      Boolean(contextProviders),
      lifecycle.map(([name]) => name)
    );
    const instanceState: ts.ObjectLiteralElementLike[] = [property('render', renderFn)];
    if (contextProviders)
      instanceState.push(method('provide', [], [ret(object(contextProviders))]));
    if (handle)
      instanceState.push(
        property('handle', call(member(id('Object'), 'freeze'), [object(handle.properties)]))
      );
    for (const [name, steps] of lifecycle) instanceState.push(method(name, [], steps));
    setup.push(
      stmt(
        call(member(id('Object'), 'defineProperty'), [
          vm,
          key,
          object([property('value', object(instanceState))]),
        ])
      )
    );
  }
  entries.push(
    method(
      'data',
      [],
      [
        variable(vm, f.createThis()),
        ...frameSetup,
        ...activity,
        ...body,
        ...hooks,
        ...setup,
        ret(object([])),
      ]
    ),
    ...(instance?.options ?? [])
  );
  if (state.portalAttrs) entries.push(property('inheritAttrs', f.createFalse()));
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
    ...(instance?.declarations ?? []),
    variable(localName, call(member(ctor, 'extend'), [object(entries)])),
  ];
}
