/** Final Custom Element class assembly: properties, setProps, and lifecycle callbacks. */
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
  assign,
  callIfSet,
  either,
  elementClass,
  field,
  leave,
  memberIfSet,
  method,
  microtask,
  optional,
  optionalThunk,
  priv,
  stmt,
  voidType,
} from './ast.ts';
import {
  NATIVE_CONTROL_INPUTS,
  type WcHostState,
  type WcInputRecord,
  publishProvider,
  refuseWc,
} from './state.ts';
import { buildContextAndAnatomyFields } from './context-and-anatomy.ts';
import { hoistRenderInputs, lowerDomView } from './dom-tree.ts';
import { buildElementLifecycle } from './lifecycle.ts';

type WcModuleParams = Parameters<LocalHost['module']>;

interface PreparedInput extends WcInputRecord {
  readonly native: boolean;
  readonly property: ts.PropertyName;
  readonly literal: ts.StringLiteral;
  readonly effects: readonly ts.Statement[];
}

// Writes and withdrawals use the same ordered effects. Prepare their nodes once,
// before the context fields decide which providers need publishing.
function prepareInputs(state: WcHostState, schedules: boolean): PreparedInput[] {
  if (!state.inputs.length) return [];
  const {
    syncs,
    syncAfterInputs,
    synchronizer,
    windowResets,
    opened,
    liveViewPublishes,
    scheduler,
    inputProviders,
    inputObserver,
    publishers,
  } = state;
  const sync = syncs.length && !syncAfterInputs ? stmt(callIfSet(synchronizer)) : undefined;
  const publishView = liveViewPublishes.length
    ? stmt(memberIfSet(opened, 'publishView'))
    : undefined;
  const invalidate = schedules ? stmt(callIfSet(scheduler)) : undefined;
  const observe = inputObserver ? stmt(memberIfSet(opened, 'observe')) : undefined;
  return state.inputs.map(({ name, type, field, setField }) => {
    const effects: ts.Statement[] = [];
    if (sync) effects.push(sync);
    if (windowResets.length && name === 'renderItem')
      effects.push(stmt(memberIfSet(opened, 'resetWindow')));
    if (publishView && name !== 'styleProjection' && name !== 'renderItem')
      effects.push(publishView);
    if (invalidate) effects.push(invalidate);
    const providers = inputProviders.get(name);
    if (providers) for (const at of providers) effects.push(publishProvider(state, at));
    if (
      observe &&
      name !== 'styleProjection' &&
      name !== 'preferenceSource' &&
      name !== 'materialProvider' &&
      name !== 'instanceAssociations' &&
      name !== 'puiTriggerParent' &&
      name !== 'renderItem'
    )
      effects.push(observe);
    const publisher = publishers.get(name);
    if (publisher) effects.push(stmt(memberIfSet(opened, publisher[0])));
    return {
      name,
      native: NATIVE_CONTROL_INPUTS.has(name),
      property: propertyName(name),
      literal: f.createStringLiteral(name),
      type: optional(type),
      field,
      setField,
      effects,
    };
  });
}

function buildSetProps(state: WcHostState, inputs: readonly PreparedInput[]): ts.ClassElement[] {
  if (!inputs.length) return [];
  const nextPropsName = state.names.take('$nextProps');
  const next = id(nextPropsName);
  const inputRecordType = f.createTypeReferenceNode('Partial', [
    f.createTypeLiteralNode(
      inputs.map(({ property, type }) =>
        f.createPropertySignature(undefined, property, undefined, type)
      )
    ),
  ]);
  return [
    f.createMethodDeclaration(
      undefined,
      undefined,
      'setProps',
      undefined,
      undefined,
      [param(nextPropsName, inputRecordType)],
      voidType(),
      block(
        inputs.map(({ name, native, literal, type, field: key, setField, effects }) => {
          const value = f.createElementAccessExpression(next, literal);
          return f.createIfStatement(
            call(member(id('Object'), 'hasOwn'), [next, literal]),
            native
              ? block([
                  ...(setField ? [assign(priv(setField), f.createTrue())] : []),
                  assign(priv(key), value),
                  ...effects,
                ])
              : assign(member(f.createThis(), name), f.createAsExpression(value, type)),
            f.createIfStatement(
              setField ? priv(setField) : f.createStrictInequality(priv(key), id('undefined')),
              block([
                ...(setField ? [assign(priv(setField), f.createFalse())] : []),
                assign(priv(key), id('undefined')),
                ...effects,
              ])
            )
          );
        })
      )
    ),
  ];
}

export function assembleWebComponentModule(
  state: WcHostState,
  body: WcModuleParams[0],
  view: WcModuleParams[1],
  hostCarrier: WcModuleParams[2],
  handle: WcModuleParams[3],
  lifecycle: WcModuleParams[4]
): ts.Statement[] {
  const {
    imports,
    localName,
    hasOwner,
    root,
    mounted,
    epoch,
    slotNodes,
    elements,
    readers,
    anatomyBindings,
    syncs,
  } = state;
  if (hostCarrier && state.rootSurfaceAttributes === undefined)
    refuseWc('a host carrier without explicit Root Surface attributes');
  const rootView = {
    kind: hostCarrier ? ('host' as const) : ('inner' as const),
    hasTemplate:
      elements.has(view) || state.windowTracks.has(view) || ts.isArrayLiteralExpression(view),
    fragment: ts.isArrayLiteralExpression(view),
  };
  if (hostCarrier ? !slotNodes.has(view) && !rootView.hasTemplate : !rootView.hasTemplate)
    refuseWc('this module shell');

  const scopedBody = hoistRenderInputs(state, body);
  const lowered = lowerDomView(state, view, rootView);
  const { schedules, reconnectRender, rootType, ownerChildren } = lowered;
  const {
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
  } = buildElementLifecycle(state, lowered, scopedBody, rootView, handle, lifecycle);

  const inputs = prepareInputs(state, schedules);
  const setProps = buildSetProps(state, inputs);
  const { fields: contextFields, unpublished } = buildContextAndAnatomyFields(state);
  const { bind, created = [] } = lifecycle ?? {};
  const relocating = id(
    imports.add('@proto.ui/compiler/support/portal-relocation', 'isWebPortalRelocating')
  );
  const portalMove = () => call(relocating, [f.createThis()]);
  const disconnected = () => f.createLogicalNot(member(f.createThis(), 'isConnected'));
  const properties = inputs.filter(({ native }) => !native);

  return [
    ...types,
    elementClass(localName, [
      ...(properties.length || unpublished.length
        ? [
            f.createConstructorDeclaration(
              undefined,
              [],
              block([
                stmt(call(f.createSuper())),
                ...unpublished,
                ...(properties.length
                  ? [
                      stmt(
                        call(
                          id(
                            imports.add('@proto.ui/compiler/support/elements', 'upgradeProperties')
                          ),
                          [
                            f.createThis(),
                            f.createArrayLiteralExpression(
                              properties.map(({ literal }) => literal)
                            ),
                          ]
                        )
                      ),
                    ]
                  : []),
              ])
            ),
          ]
        : []),
      ...(schedules ? [field('#invalidate', optionalThunk())] : []),
      ...(reconnectRender ? [field('#rerender', optionalThunk())] : []),
      ...(syncs.length ? [field('#sync', optionalThunk())] : []),
      // A projection that shares an input's name reads the projection; writes set the input.
      ...inputs.flatMap(({ name, native, property, type, field: key, setField, effects }) => [
        field(key, type),
        ...(setField ? [field(setField, undefined, f.createFalse())] : []),
        ...(native
          ? []
          : [
              ...(projected.has(name)
                ? []
                : [
                    f.createGetAccessorDeclaration(
                      undefined,
                      property,
                      [],
                      type,
                      block([f.createReturnStatement(priv(key))])
                    ),
                  ]),
              f.createSetAccessorDeclaration(
                undefined,
                property,
                [param('value', type)],
                block([
                  ...(setField ? [assign(priv(setField), f.createTrue())] : []),
                  assign(priv(key), id('value')),
                  ...effects,
                ])
              ),
            ]),
      ]),
      ...setProps,
      field('#root', optional(rootType)),
      field('#epoch', undefined, f.createNumericLiteral(0)),
      ...shell,
      // One view owns its state. A move keeps both; retirement drops both.
      ...contextFields,
      method(
        'connectedCallback',
        [
          leave(portalMove()),
          // Caller connections and reparenting resolve current providers. The owned
          // portal move above preserves Context, anatomy and the existing view epoch.
          ...(bind ||
          anatomyBindings.length ||
          (hasOwner && (created.length || ownerChildren.length || ownerRerender)) ||
          reconnectRender
            ? [leave(disconnected()), ...subscribe]
            : hasOwner
              ? subscribe.length
                ? [leave(disconnected()), ...subscribe, leave(mounted)]
                : [leave(either(disconnected(), mounted))]
              : [leave(either(disconnected(), mounted))]),
          ...connect,
        ],
        voidType()
      ),
      method(
        'disconnectedCallback',
        [
          leave(portalMove()),
          ...detach,
          variable(root, mounted),
          readers.length || anatomyBindings.length
            ? f.createIfStatement(
                f.createLogicalNot(id(root)),
                block([
                  ...unsubscribe(false),
                  ...unsubscribeAnatomy(false),
                  f.createReturnStatement(),
                ])
              )
            : leave(f.createLogicalNot(id(root))),
          variable(pending, f.createPrefixIncrement(epoch)),
          microtask([
            leave(
              either(
                f.createStrictInequality(id(pending), epoch),
                member(f.createThis(), 'isConnected')
              )
            ),
            ...retired,
          ]),
        ],
        voidType()
      ),
    ]),
  ];
}
