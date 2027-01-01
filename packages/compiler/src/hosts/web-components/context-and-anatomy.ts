/** Web Components Context-request protocol and Anatomy channel binding and emission. */
import ts from 'typescript';
import type { LocalHost } from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  arrow,
  assign,
  callIfSet,
  field,
  leave,
  memberIfSet,
  optional,
  optionalThunk,
  priv,
  readonly,
  release,
  stmt,
} from './ast.ts';
import { partDomain } from './surface.ts';
import { type WcHostState, elementsSupport, publishProvider, refuseWc } from './state.ts';

const contextKeyTypes = new WeakMap<ts.Expression, () => ts.TypeNode>();
const anatomyDomainTypes = new WeakMap<ts.Expression, () => ts.TypeNode>();

type WcContextKey = Parameters<LocalHost['contextKey']>[0];
type WcContextValue = Parameters<LocalHost['contextKey']>[1];
type WcContextProvideMeta = Parameters<LocalHost['contextProvide']>[3];

// Context follows the context-request protocol of the existing emitter: a key is an
// element context, a reader subscribes on every connection, and a provider answers
// from the element itself and notifies its subscribers when what it reads changes.
export function bindContextKey(
  state: WcHostState,
  key: WcContextKey,
  value: WcContextValue,
  imported?: string
): ts.Expression {
  const handle = state.declare.contextKey(key, value, imported);
  contextKeyTypes.set(handle, value.type);
  return handle;
}

export function bindContextRead(
  state: WcHostState,
  key: ts.Expression,
  type: ts.TypeNode,
  debugName: string,
  origin: string,
  isOptionalFlag?: boolean
): ReturnType<LocalHost['contextRead']> {
  const index = state.readers.length,
    isOptional = Boolean(isOptionalFlag),
    missing = isOptional
      ? id(state.imports.add('@proto.ui/compiler/support/context', 'absentContext'))
      : call(id(state.imports.add('@proto.ui/compiler/support/context', 'missingProvider')), [
          f.createStringLiteral(debugName),
          f.createStringLiteral(origin),
        ]),
    readerType = isOptional
      ? f.createTypeReferenceNode(
          id(
            state.imports.add(
              '@proto.ui/compiler/support/context',
              'ContextOption',
              'ContextOption',
              true
            )
          ),
          [type]
        )
      : type;
  state.readers.push({ key, type: readerType, missing, optional: isOptional, providers: [] });
  // A stable source: logical reads and renders reach the current provider.
  return {
    initialize: arrow([f.createReturnStatement(call(member(priv(`#ctx${index}`), 'read')))]),
    value: (source) => call(source),
  };
}

export function bindContextProvide(
  state: WcHostState,
  key: ts.Expression,
  read: ts.Expression,
  { index, inputs: reads, contexts }: WcContextProvideMeta
): ReturnType<LocalHost['contextProvide']> {
  const indirect = state.hasOwner || contexts.length > 0;
  state.providers.push({
    index,
    key,
    type: contextKeyTypes.get(key)?.() ?? refuseWc('a foreign Context key'),
    // Without a public owner or Context reads, a provided value reads inputs
    // only and can answer before the connection.
    read: indirect ? undefined : read,
  });
  for (const name of reads)
    (state.inputProviders.get(name) ?? state.inputProviders.set(name, []).get(name)!).push(index);
  for (const at of contexts) state.readers[at]!.providers.push(index);
  return {
    setup: indirect ? [assign(priv(`#provide${index}`), read)] : [],
    wrap: (view) => view,
  };
}

export function createAnatomyHost(state: WcHostState): NonNullable<LocalHost['anatomy']> {
  return {
    // A synchronous DOM move keeps state and bindings, but ends the source connection.
    connectionEpoch: state.epoch,
    family(table, channel, imported) {
      const handle = state.declare.family(table, channel, imported);
      anatomyDomainTypes.set(handle, () => partDomain(state.imports, table));
      return handle;
    },
    bind(channel, participant, _hint) {
      const offField = `#anatomyOff${state.anatomyBindings.length}`;
      state.anatomyBindings.push({ channel, participant, offField });
      return [];
    },
    provide(channel, domain, view) {
      const index = state.anatomyProviders.length;
      state.anatomyProviders.push({
        index,
        channel,
        type: anatomyDomainTypes.get(channel)?.() ?? refuseWc('a foreign anatomy channel'),
        domain: f.createNonNullExpression(domain),
      });
      return view;
    },
  };
}

export interface ContextSubscriptionResult {
  readonly subscribe: ts.Statement[];
  readonly unsubscribe: (clear: boolean) => ts.Statement[];
  readonly unsubscribeAnatomy: (clear: boolean) => ts.Statement[];
}

export function buildContextSubscription(
  state: WcHostState,
  schedules: boolean
): ContextSubscriptionResult {
  const {
    names,
    imports,
    epoch,
    opened,
    scheduler,
    readers,
    anatomyBindings,
    liveViewPublishes,
    syncs,
    syncAfterInputs,
    synchronizer,
    inputObserver,
  } = state;
  // Readers subscribe per connection under the element's epoch, which a nested
  // connection or disconnection during delivery advances.
  const version = names.take('$epoch');
  const superseded = () => f.createStrictInequality(id(version), epoch);
  const live = () => f.createStrictEquality(id(version), epoch);
  const unsubscribe = (clear: boolean) =>
    readers.map((_, index) =>
      stmt(call(member(priv(`#ctx${index}`), 'unsubscribe'), clear ? [f.createTrue()] : []))
    );
  const unsubscribeAnatomy = (clear: boolean) =>
    anatomyBindings.flatMap(({ offField }) => release(priv(offField), clear));
  const subscribe: ts.Statement[] = readers.length
    ? [variable(version, f.createPrefixIncrement(epoch))]
    : [];
  const liveFn = readers.length
    ? f.createArrowFunction(undefined, undefined, [], undefined, undefined, live())
    : undefined;
  const liveVar = readers.length > 1 ? names.take('$live') : undefined;
  if (liveVar && liveFn) subscribe.push(variable(liveVar, liveFn));
  const liveRef = () => (liveVar ? id(liveVar) : liveFn!);
  readers.forEach(({ key, optional: isOptional, providers: dependents }, index) => {
    const obs = inputObserver?.captureName ? names.take('$obs') : undefined;
    const updateBody: ts.Statement[] = [
      ...(obs ? [variable(obs, memberIfSet(opened, 'captureObserved')), leave(superseded())] : []),
      ...(liveViewPublishes.length
        ? [stmt(memberIfSet(opened, 'publishView')), leave(superseded())]
        : []),
      // A draw alone does not reach what is kept in step outside it, such as the text of an editor.
      ...(syncs.length && !syncAfterInputs ? [stmt(callIfSet(synchronizer))] : []),
      ...(schedules ? [stmt(callIfSet(scheduler))] : []),
      ...dependents.flatMap((at) => [publishProvider(state, at), leave(superseded())]),
      ...(obs ? [stmt(callIfSet(id(obs))), leave(superseded())] : []),
    ];
    const onUpdate = updateBody.length
      ? f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          updateBody.length === 1 && ts.isExpressionStatement(updateBody[0]!)
            ? updateBody[0]!.expression
            : block(updateBody)
        )
      : id('undefined');
    const onMissing = isOptional
      ? undefined
      : inputObserver?.resetName
        ? f.createArrowFunction(
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            memberIfSet(opened, 'resetObserved')
          )
        : f.createArrowFunction(undefined, undefined, [], undefined, undefined, block([]));
    const args: ts.Expression[] = isOptional
      ? [
          f.createThis(),
          key,
          liveRef(),
          id(imports.add('@proto.ui/compiler/support/context', 'someContext')),
          ...(updateBody.length ? [onUpdate] : []),
        ]
      : [f.createThis(), key, liveRef(), onUpdate, ...(onMissing ? [onMissing] : [])];
    subscribe.push(
      leave(
        f.createLogicalNot(
          call(member(priv(`#ctx${index}`), isOptional ? 'subscribeWith' : 'subscribe'), args)
        )
      )
    );
  });
  return { subscribe, unsubscribe, unsubscribeAnatomy };
}

export function buildAnatomyRebind(state: WcHostState): ts.Statement[] {
  return state.anatomyBindings.flatMap(({ channel, participant, offField }) => {
    const previous = state.names.take('$previous');
    return [
      block([
        variable(previous, priv(offField)),
        assign(priv(offField), id('undefined')),
        stmt(callIfSet(id(previous))),
      ]),
      assign(
        priv(offField),
        call(elementsSupport(state, 'requestContext'), [
          f.createThis(),
          channel,
          f.createArrowFunction(
            undefined,
            undefined,
            [param('read')],
            undefined,
            undefined,
            block([stmt(call(member(participant, 'bind'), [call(id('read'))]))])
          ),
        ])
      ),
      f.createIfStatement(
        f.createStrictEquality(priv(offField), id('undefined')),
        stmt(call(member(participant, 'bind'), [id('undefined')]))
      ),
    ];
  });
}

/** The fields of contexts and anatomy, and the providers that nothing publishes. Such a provider
 * only listens for requests, so the constructor makes it and no field holds it. */
export function buildContextAndAnatomyFields(state: WcHostState): {
  readonly fields: ts.ClassElement[];
  readonly unpublished: ts.Statement[];
} {
  const { readers, providers, anatomyBindings, anatomyProviders, hasOwner, opened } = state;
  const unpublished: ts.Statement[] = [];
  const provider = (key: ts.Expression, read: ts.Expression) =>
    f.createNewExpression(elementsSupport(state, 'ElementProvider'), undefined, [
      f.createThis(),
      key,
      read,
    ]);
  // The element answers its descendants for its whole life. With a public owner the
  // read follows the current view, which a request before the first connection opens.
  const fields = [
    ...readers.map(({ type, missing }, index) =>
      f.createPropertyDeclaration(
        readonly,
        f.createPrivateIdentifier(`#ctx${index}`),
        undefined,
        undefined,
        f.createNewExpression(elementsSupport(state, 'ContextSlot'), [type], [missing])
      )
    ),
    ...providers.flatMap(({ index, key, type, read }) => {
      const made = provider(
        key,
        read ??
          arrow([
            ...(hasOwner
              ? [f.createIfStatement(f.createLogicalNot(opened), stmt(call(priv('#open'))))]
              : []),
            f.createReturnStatement(call(f.createNonNullExpression(priv(`#provide${index}`)))),
          ])
      );
      const published = state.publishedProviders.has(index);
      if (!published) unpublished.push(stmt(made));
      return [
        ...(read
          ? []
          : [
              field(
                `#provide${index}`,
                optional(f.createParenthesizedType(f.createFunctionTypeNode(undefined, [], type)))
              ),
            ]),
        ...(published
          ? [
              f.createPropertyDeclaration(
                readonly,
                f.createPrivateIdentifier(`#provider${index}`),
                undefined,
                undefined,
                made
              ),
            ]
          : []),
      ];
    }),
    ...anatomyBindings.map(({ offField }) => field(offField, optionalThunk())),
    ...anatomyProviders.map(({ index, channel, type }) => {
      unpublished.push(
        stmt(
          provider(
            channel,
            arrow([
              f.createIfStatement(f.createLogicalNot(opened), stmt(call(priv('#open')))),
              f.createReturnStatement(
                call(f.createNonNullExpression(priv(`#anatomyProvide${index}`)))
              ),
            ])
          )
        )
      );
      return field(
        `#anatomyProvide${index}`,
        optional(f.createParenthesizedType(f.createFunctionTypeNode(undefined, [], type)))
      );
    }),
  ];
  return { fields, unpublished };
}
