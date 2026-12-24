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
  field,
  leave,
  memberIfSet,
  method,
  microtask,
  optional,
  optionalThunk,
  priv,
  stmt,
  typeRef,
  voidType,
} from './ast.ts';
import { NATIVE_CONTROL_INPUTS, type WcHostState, publishProvider, refuseWc } from './state.ts';
import { buildContextAndAnatomyFields } from './context-and-anatomy.ts';
import { hoistRenderInputs, lowerDomView } from './dom-tree.ts';
import { buildElementLifecycle } from './lifecycle.ts';

type WcModuleParams = Parameters<LocalHost['module']>;

function buildInputEffects(state: WcHostState, schedules: boolean) {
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
  return (name: string): ts.Statement[] => [
    ...(syncs.length && !syncAfterInputs ? [stmt(callIfSet(synchronizer))] : []),
    ...(windowResets.length && name === 'renderItem'
      ? [stmt(memberIfSet(opened, 'resetWindow'))]
      : []),
    ...(liveViewPublishes.length && name !== 'styleProjection' && name !== 'renderItem'
      ? [stmt(memberIfSet(opened, 'publishView'))]
      : []),
    ...(schedules ? [stmt(callIfSet(scheduler))] : []),
    ...(inputProviders.get(name) ?? []).map((at) => publishProvider(state, at)),
    ...(inputObserver &&
    name !== 'styleProjection' &&
    name !== 'preferenceSource' &&
    name !== 'materialProvider' &&
    name !== 'instanceAssociations' &&
    name !== 'puiTriggerParent' &&
    name !== 'renderItem'
      ? [stmt(memberIfSet(opened, 'observe'))]
      : []),
    ...(publishers.has(name) ? [stmt(memberIfSet(opened, publishers.get(name)![0]))] : []),
  ];
}

function buildSetProps(
  state: WcHostState,
  inputEffects: (name: string) => ts.Statement[]
): ts.ClassElement[] {
  const { inputs, names } = state;
  const nextPropsName = inputs.length ? names.take('$nextProps') : '';
  const inputRecordType = f.createTypeReferenceNode('Partial', [
    f.createTypeLiteralNode(
      inputs.map(({ name, type }) =>
        f.createPropertySignature(undefined, propertyName(name), undefined, optional(type))
      )
    ),
  ]);
  if (!inputs.length) return [];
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
        inputs.flatMap(({ name, type, field: key, setField }) => {
          const next = id(nextPropsName),
            present = call(member(id('Object'), 'hasOwn'), [next, f.createStringLiteral(name)]),
            value = f.createElementAccessExpression(next, f.createStringLiteral(name));
          return [
            f.createIfStatement(
              present,
              stmt(
                f.createAssignment(
                  member(f.createThis(), name),
                  f.createAsExpression(value, optional(type))
                )
              ),
              f.createIfStatement(
                setField ? priv(setField) : f.createStrictInequality(priv(key), id('undefined')),
                block([
                  ...(setField ? [assign(priv(setField), f.createFalse())] : []),
                  assign(priv(key), id('undefined')),
                  ...inputEffects(name),
                ])
              )
            ),
          ];
        })
      )
    ),
  ];
}

export function assembleWebComponentModule(
  state: WcHostState,
  body: WcModuleParams[0],
  view: WcModuleParams[1],
  rootSlot: WcModuleParams[2],
  handle: WcModuleParams[3],
  lifecycle: WcModuleParams[4],
  passThrough: WcModuleParams[5]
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
    inputs,
    readers,
    anatomyBindings,
    syncs,
  } = state;
  if (rootSlot ? !slotNodes.has(view) : !elements.has(view)) refuseWc('this module shell');

  const scopedBody = hoistRenderInputs(state, body);
  const lowered = lowerDomView(state, view, rootSlot, passThrough);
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
  } = buildElementLifecycle(state, lowered, scopedBody, rootSlot, handle, lifecycle);

  const inputEffects = buildInputEffects(state, schedules);
  const setProps = buildSetProps(state, inputEffects);
  // The effects of the inputs and of the lifecycle settle which providers are published.
  const { fields: contextFields, unpublished } = buildContextAndAnatomyFields(state);
  const { bind, created = [] } = lifecycle ?? {};
  const disconnected = () => f.createLogicalNot(member(f.createThis(), 'isConnected'));
  const nativeControlInputType = (name: string) => {
    const kind = NATIVE_CONTROL_INPUTS.get(name);
    if (kind === 'nullable-string')
      return f.createUnionTypeNode([
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        f.createLiteralTypeNode(f.createNull()),
      ]);
    if (kind === 'boolean') return f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword);
    return f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
  };
  const nativeControlInputFallback = (name: string) => {
    const kind = NATIVE_CONTROL_INPUTS.get(name);
    return kind === 'nullable-string'
      ? f.createNull()
      : kind === 'boolean'
        ? f.createFalse()
        : f.createStringLiteral('');
  };

  return [
    ...types,
    f.createClassDeclaration(
      undefined,
      localName,
      undefined,
      [
        f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
          f.createExpressionWithTypeArguments(id('HTMLElement'), undefined),
        ]),
      ],
      [
        ...(inputs.length || unpublished.length
          ? [
              f.createConstructorDeclaration(
                undefined,
                [],
                block([
                  stmt(call(f.createSuper())),
                  ...unpublished,
                  ...(inputs.length
                    ? [
                        stmt(
                          call(
                            id(
                              imports.add(
                                '@proto.ui/compiler/support/elements',
                                'upgradeProperties'
                              )
                            ),
                            [
                              f.createThis(),
                              f.createArrayLiteralExpression(
                                inputs.map(({ name }) => f.createStringLiteral(name))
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
        ...inputs.flatMap(({ name, type, field: key, setField }) => [
          field(key, optional(type)),
          ...(setField
            ? [
                field(
                  setField,
                  f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
                  f.createFalse()
                ),
              ]
            : []),
          ...(projected.has(name)
            ? []
            : [
                f.createGetAccessorDeclaration(
                  undefined,
                  propertyName(name),
                  [],
                  NATIVE_CONTROL_INPUTS.has(name) ? nativeControlInputType(name) : optional(type),
                  block([
                    f.createReturnStatement(
                      NATIVE_CONTROL_INPUTS.has(name)
                        ? f.createBinaryExpression(
                            priv(key),
                            ts.SyntaxKind.QuestionQuestionToken,
                            nativeControlInputFallback(name)
                          )
                        : priv(key)
                    ),
                  ])
                ),
              ]),
          f.createSetAccessorDeclaration(
            undefined,
            propertyName(name),
            [
              param(
                'value',
                NATIVE_CONTROL_INPUTS.has(name)
                  ? f.createUnionTypeNode([
                      nativeControlInputType(name),
                      f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
                    ])
                  : optional(type)
              ),
            ],
            block([
              ...(setField ? [assign(priv(setField), f.createTrue())] : []),
              assign(
                priv(key),
                NATIVE_CONTROL_INPUTS.has(name)
                  ? f.createAsExpression(
                      f.createParenthesizedExpression(
                        f.createBinaryExpression(
                          id('value'),
                          ts.SyntaxKind.QuestionQuestionToken,
                          id('undefined')
                        )
                      ),
                      optional(type)
                    )
                  : id('value')
              ),
              ...inputEffects(name),
            ])
          ),
        ]),
        ...setProps,
        field('#root', optional(rootType)),
        field('#epoch', typeRef('number'), f.createNumericLiteral(0)),
        ...shell,
        // One view owns its state. A move keeps both; retirement drops both.
        ...contextFields,
        method('connectedCallback', [
          // Every connection, a move included, asks its current providers again. A
          // view that binds a root, or an owner that runs creation, settles its own reentry.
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
        ]),
        method('disconnectedCallback', [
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
        ]),
      ]
    ),
  ];
}
