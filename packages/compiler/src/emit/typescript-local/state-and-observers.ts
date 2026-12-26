/** Field storage, atomic publication cells, provider announcements, and input observer lowering. */
import ts from 'typescript';
import { lookupDataType, type ChangeObserver } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import type { NameAllocator } from '../names.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  readonlyField,
  withOrigin,
  withOriginAll,
} from '../typescript-ast.ts';
import { lowerEquality } from '../typescript-data.ts';
import {
  lowerObserverDiff,
  tsBlock as block,
  tsParam as param,
  tsReadParams as readParams,
  tsVariable as variable,
} from '../typescript-flow.ts';
import { controlledValue, fixedInputCheck } from '../typescript-input.ts';
import { checkFieldWrite, invokeBehavior, lowerBodyStatements } from './expressions.ts';
import {
  arrow,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
  type PublicationCell,
} from './types.ts';

export function emitStateAndPublicationCells(ctx: LowerBodyContext): void {
  const {
    ir,
    info,
    publicName,
    localName,
    host,
    isPublicModule,
    hasOwnerLease,
    names,
    publicOwner,
    captureInRender,
    typeOf,
    support,
    functions,
    fnNames,
    joined,
    fixed,
    hasFallback,
    admitsInputs,
    prevInput,
    published,
    inputObservers,
    fields,
    inputs,
    inputReads,
    inputPlaces,
    liveHostInputs,
    renderInputs,
    live,
    rendered,
    contextReads,
    sources,
    watching,
    logicalContexts,
    ownerInputs,
    anatomySetup,
    body,
  } = ctx;

  body.push(...anatomySetup, ...contextReads);
  // Vue setup precedes the render closure. Initializers capture one ordered
  // read here, while every render still validates the current inputs.
  if (
    !liveHostInputs &&
    !admitsInputs &&
    (!captureInRender || ir.fields.some(({ init }) => info.behaviors.get(init)!.readsInputs))
  )
    body.push(...inputs);
  const initial = liveHostInputs && hasOwnerLease ? names.take('$initialInputs') : '';
  const reader =
    hasOwnerLease && (joined || (publicOwner?.observe && inputObservers.length))
      ? id(names.take('$readInputs'))
      : undefined;
  let admitReader: ts.Identifier | undefined;
  if (publicOwner) {
    const prevParam = hasFallback
      ? f.createParameterDeclaration(
          undefined,
          undefined,
          prevInput!.text,
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
        )
      : undefined;
    const read = hasFallback
      ? f.createArrowFunction(
          undefined,
          undefined,
          fixed.length && host.inputAbsence === 'own-property'
            ? [param('_', f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)), prevParam!]
            : [prevParam!],
          undefined,
          undefined,
          ownerInputs(inputReads)
        )
      : arrow(ownerInputs(inputReads));
    const admitted = admitsInputs
      ? publicOwner.admit(
          read,
          fixed.length
            ? fixedInputCheck(
                fixed,
                host.inputAbsence === 'own-property' ? publicName : localName,
                support('HostValueError')
              )
            : undefined,
          hasFallback
        )
      : undefined;
    if (published) body.push(variable(published, admitted ?? ownerInputs(inputPlaces)));
    let base: ts.Identifier | undefined;
    if (!hasOwnerLease) {
      if (liveHostInputs) {
        admitReader = id(names.take('$admitInputs'));
        body.push(variable(admitReader, admitted ?? read));
      }
    } else if (reader) {
      // Only the watch samples an observed Context value: owner reads stay
      // lazy, and a rejected fixed candidate does not delay it.
      base = watching.length ? id(names.take('$accepted')) : undefined;
      if (base) body.push(variable(base, admitted ?? read));
      body.push(
        variable(
          reader,
          base
            ? arrow(
                f.createObjectLiteralExpression([f.createSpreadAssignment(call(base)), ...watching])
              )
            : (admitted ?? read)
        )
      );
      if (!joined) body.push(...publicOwner.initialize(reader, base ?? reader));
    } else {
      // Context providers can change independently of a rejected React prop candidate.
      const snapshot =
        published && admitted && sources.length
          ? f.createObjectLiteralExpression([f.createSpreadAssignment(published), ...sources])
          : (published ?? ownerInputs(inputPlaces));
      body.push(...publicOwner.initialize(snapshot, admitted ?? read));
    }
    if (liveHostInputs && hasOwnerLease)
      ctx.initialRead = {
        at: body.length,
        read: call(
          (!joined && !host.reactiveInputSync ? base : undefined) ??
            reader ??
            member(publicOwner.expression, 'read')
        ),
      };
    if (liveHostInputs || admitted) {
      for (const input of ir.props) {
        if (published || initial) live.set(input.id, member(published ?? id(initial), input.name));
        rendered.set(input.id, member(published ?? id(renderInputs), input.name));
      }
    }
  }
  for (const field of fields.values())
    body.push(
      ...withOriginAll(
        field.storage.initialize(
          checkFieldWrite(
            ctx,
            field.field.binding.id,
            invokeBehavior(ctx, field.field.init, [], live)
          )
        ),
        field.field.binding.source,
        field.field.binding.name
      )
    );
  // Initializers above see only preceding fields. Once they have run, replace
  // co-published places with members of the middle end's atomic storage cells.
  const cells = new Map<string, PublicationCell>();
  let inputKey = '$inputs';
  while (joined?.includes(inputKey)) inputKey += '_';
  const record = (
    keys: readonly string[],
    value: (key: string) => ts.Expression,
    cellInputs?: ts.Expression
  ) =>
    call(member(id('Object'), 'freeze'), [
      f.createObjectLiteralExpression([
        ...(cellInputs ? [property(inputKey, cellInputs)] : []),
        ...keys.map((key) => property(key, value(key))),
      ]),
    ]);
  if (isPublicModule)
    for (const keys of info.publicationCells) {
      const cellInputs = keys === joined ? id(initial) : undefined;
      const type = f.createTypeLiteralNode([
        ...(cellInputs ? [readonlyField(inputKey, f.createTypeQueryNode(cellInputs))] : []),
        ...keys.map((key) => readonlyField(key, typeOf(fields.get(key)!.field.binding.type))),
      ]);
      const storage = host.storage(names.take('stateCell'), type, true, 'stateCell');
      body.push(...storage.initialize(record(keys, (key) => live.get(key)!, cellInputs)));
      const cell = { storage, keys };
      for (const key of keys) {
        cells.set(key, cell);
        live.set(key, member(storage.live, key));
        rendered.set(key, member(storage.rendered, key));
      }
    }
  const publish = (keys: readonly string[], values: ReadonlyMap<string, ts.Expression>) => {
    const writes: ts.Statement[] = [],
      pending = new Set(keys);
    for (const field of pending) {
      const cell = cells.get(field);
      if (!cell) writes.push(...fields.get(field)!.storage.write(values.get(field)!));
      else {
        const next = record(
          cell.keys,
          (key) => (pending.has(key) ? values.get(key)! : live.get(key)!),
          cell.keys === joined ? member(cell.storage.live, inputKey) : undefined
        );
        writes.push(...cell.storage.write(next));
        for (const key of cell.keys) pending.delete(key);
      }
    }
    return writes;
  };
  for (const fn of functions.values()) {
    if (fn.phase !== 'action' || isPublicModule) continue;
    const scope = names.scope(),
      previous = new Map<string, ts.Expression>(),
      captures: ts.Statement[] = [],
      locals = new Map<string, string>();
    if (host.notify)
      for (const field of info.behaviors.get(fn.binding.id)!.writes) {
        const name = scope.take('before');
        captures.push(variable(name, fields.get(field)!.storage.live));
        previous.set(field, id(name));
      }
    body.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(fn.binding.id)!,
          undefined,
          [],
          typeOf(fn.binding.type),
          block([...captures, ...lowerBodyStatements(ctx, fn.body, live, locals, scope, previous)])
        ),
        fn.binding.source,
        fn.binding.name
      )
    );
  }
  const accepted = new Map([...live, ...logicalContexts]);
  if (!publicOwner && host.inputAbsence === 'defined-value')
    for (const [key, value] of inputReads) accepted.set(key, value);

  ctx.initial = initial;
  ctx.reader = reader;
  ctx.admitReader = admitReader;
  ctx.cells = cells;
  ctx.inputKey = inputKey;
  ctx.record = record;
  ctx.publish = publish;
  ctx.accepted = accepted;
}

/** A provider whose value reads committed state notifies once per commit, after every
 * field of it is visible and before observers run. */
export function announceProviderChanges(
  ctx: LowerBodyContext,
  keys: readonly string[],
  scope: NameAllocator
) {
  const { host, providerReads, live, fields, data } = ctx;
  const hook = host.publishProvider;
  const watched = hook
    ? keys.flatMap((key) =>
        providerReads.some((reads) => reads.has(key)) ? [[key, scope.take('provided')]] : []
      )
    : [];
  return {
    capture: watched.map(([key, name]) => variable(name!, live.get(key!)!)),
    notify: (committed: readonly string[]): ts.Statement[] => {
      const changed = new Map<string, ts.Expression>(),
        nodes: ts.Statement[] = [];
      for (const [key, name] of watched) {
        if (!committed.includes(key!)) continue;
        const flag = scope.take('changed');
        const type = fields.get(key!)!.field.binding.type;
        nodes.push(
          variable(
            flag,
            f.createLogicalNot(lowerEquality(data, type, id(name!), live.get(key!)!, true))
          )
        );
        changed.set(key!, id(flag));
      }
      providerReads.forEach((reads, index) => {
        const hit = [...changed].flatMap(([key, flag]) => (reads.has(key) ? [flag] : []));
        if (hit.length)
          nodes.push(
            f.createIfStatement(
              hit.reduce((left, right) => f.createLogicalOr(left, right)),
              hook!(index)
            )
          );
      });
      return nodes;
    },
  };
}

/** Capture watched values, publish, then reserve every changed observer
 * before effect delivery can reenter. */
export function observeChanges(
  ctx: LowerBodyContext,
  observed: readonly ChangeObserver[],
  before: Environment,
  after: Environment,
  commit: readonly ts.Statement[],
  scope: NameAllocator
): ts.Statement[] {
  const { functions, data, actions, live } = ctx;
  const nodes: ts.Statement[] = [];
  const reserve = lowerObserverDiff(observed, (key) => {
    const previous = scope.take('previous');
    const watchedFn = functions.get(key)!;
    nodes.push(
      withOrigin(
        variable(previous, invokeBehavior(ctx, key, [], before)),
        watchedFn.binding.source,
        watchedFn.binding.name
      )
    );
    return () => {
      const changed = scope.take('changed');
      const same = lowerEquality(
        data,
        watchedFn.binding.type,
        id(previous),
        invokeBehavior(ctx, key, [], after),
        true
      );
      nodes.push(
        withOrigin(
          variable(changed, f.createLogicalNot(same)),
          watchedFn.binding.source,
          watchedFn.binding.name
        )
      );
      return id(changed);
    };
  });
  nodes.push(...commit);
  reserve((fn, changed, observer) =>
    nodes.push(
      withOrigin(
        f.createIfStatement(
          changed,
          withOrigin(
            exprStmt(call(actions('observeCallback'), [invokeBehavior(ctx, fn, [], live)])),
            observer.source,
            functions.get(fn)?.binding.name
          )
        ),
        observer.source,
        functions.get(fn)?.binding.name
      )
    )
  );
  return nodes;
}

export function emitInputObserversAndPublication(ctx: LowerBodyContext): void {
  const publicOwner = ctx.publicOwner!;
  const owner = publicOwner.expression;
  const {
    ir,
    info,
    names,
    data,
    actions,
    joined,
    dynamic,
    published,
    inputObservers,
    fields,
    live,
    observedContexts,
    reader,
    cells,
    inputKey,
    record,
    body,
  } = ctx;

  // Input acceptance is one owner dispatch: observers compare the accepted
  // record with its predecessor around the controlled local commit.
  const publication = (
    before: ts.Expression,
    after: ts.Expression,
    commit: readonly ts.Statement[],
    fieldsBefore?: (key: string) => ts.Expression | undefined,
    fieldsAfter?: (key: string) => ts.Expression | undefined
  ) => {
    const environment = (
      rec: ts.Expression,
      field?: (key: string) => ts.Expression | undefined
    ) => {
      const values = new Map(live);
      for (const input of ir.props) values.set(input.id, member(rec, input.name));
      for (const [key, name] of observedContexts) values.set(key, member(rec, name));
      for (const key of fields.keys()) values.set(key, field?.(key) ?? live.get(key)!);
      return values;
    };
    return withOrigin(
      call(actions('observeCallback'), [
        call(actions('dispatchAction'), [
          owner,
          arrow(
            block(
              observeChanges(
                ctx,
                inputObservers,
                environment(before, fieldsBefore),
                environment(after, fieldsAfter),
                commit,
                names.scope()
              )
            )
          ),
        ]),
      ]),
      inputObservers[0]?.source ?? ir.source
    );
  };

  if (reader) {
    const storage = joined ? cells.get(joined[0]!)!.storage : undefined;
    const after = id(names.take('$after')),
      prior = storage ? undefined : id(names.take('$before'));
    const before = storage ? member(storage.live, inputKey) : prior!;
    let commit: readonly ts.Statement[] = [];
    if (storage) {
      body.push(...publicOwner.initialize(before, arrow(before)));
      commit = storage.write(
        record(
          joined!,
          (key) => {
            const props = dynamic.get(key);
            const local = live.get(key)!;
            if (!props) return local;
            const type = fields.get(key)!.field.binding.type;
            return controlledValue(props, before, after, local, (a, b) =>
              lowerEquality(data, type, a, b, true)
            );
          },
          after
        )
      );
    } else if (dynamic.size) {
      const scope = names.scope();
      const keys = [...dynamic.keys()];
      const provided = announceProviderChanges(ctx, keys, scope);
      commit = [
        ...provided.capture,
        ...keys.flatMap((key) => {
          const props = dynamic.get(key)!;
          const local = live.get(key)!;
          const type = fields.get(key)!.field.binding.type;
          return fields.get(key)!.storage.write(
            checkFieldWrite(
              ctx,
              key,
              controlledValue(props, before, after, local, (a, b) =>
                lowerEquality(data, type, a, b, true)
              )
            )
          );
        }),
        ...provided.notify(keys),
      ];
    }
    const accept = publication(before, after, commit);
    body.push(
      ...publicOwner.observe!(
        reader,
        functionArrow(
          readParams([param(after.text), ...(prior ? [param(prior.text)] : [])], accept),
          accept
        )
      )
    );
  } else if (inputObservers.length) {
    if (!publicOwner.published) throw new TypeError('Host cannot observe input publication.');
    const before = id(names.take('$before')),
      after = id(names.take('$after'));
    const watched = [
      ...ir.props.map((input) => [input.id, input.name] as const),
      ...observedContexts,
    ].filter(([key]) => info.observers.inputDependencies.includes(key));
    const accept = publication(
      before,
      after,
      [],
      (key) => fields.get(key)!.storage.previous,
      (key) => (dynamic.has(key) ? fields.get(key)!.storage.rendered : undefined)
    );
    body.push(
      publicOwner.published(
        f.createObjectLiteralExpression(
          watched.map(([key, name]) => property(name, live.get(key)!)),
          true
        ),
        functionArrow(readParams([param(before.text), param(after.text)], accept), accept),
        watched.map(([key]) => {
          const value = live.get(key)!;
          const input = ir.props.find((item) => item.id === key);
          const type = input && lookupDataType(ir.types, input.type);
          if (type?.kind !== 'presence') return value;
          // Present unit and omission both have an undefined payload.
          return type.value === 'unit'
            ? member(value, 'kind')
            : f.createConditionalExpression(
                f.createStrictEquality(member(value, 'kind'), f.createStringLiteral('present')),
                undefined,
                member(value, 'value'),
                undefined,
                id('undefined')
              );
        })
      )
    );
  } else if (dynamic.size && !published) {
    // Without a selecting cell, each write of a controlled input publishes its present
    // value into the local, whether or not it changed.
    if (!publicOwner.publishInput)
      reject('host-lowering', ir.source, 'This host does not publish controlled inputs.');
    for (const [key, inputs] of dynamic)
      for (const name of inputs) {
        const scope = names.scope(),
          after = id(scope.take('$after')),
          value = member(after, name);
        const provided = announceProviderChanges(ctx, [key], scope);
        const commit = arrow(
          block([
            f.createIfStatement(
              f.createStrictEquality(member(value, 'kind'), f.createStringLiteral('present')),
              block([
                ...provided.capture,
                ...fields
                  .get(key)!
                  .storage.write(checkFieldWrite(ctx, key, member(value, 'value'))),
                ...provided.notify([key]),
              ])
            ),
          ])
        );
        publicOwner.publishInput(
          name,
          arrow(
            block([
              f.createIfStatement(
                f.createLogicalNot(call(member(owner, 'active'))),
                f.createReturnStatement()
              ),
              variable(after.text, call(member(owner, 'read'))),
              exprStmt(
                withOrigin(
                  call(actions('observeCallback'), [
                    call(actions('dispatchAction'), [owner, commit]),
                  ]),
                  fields.get(key)?.field.binding.source ?? ir.source
                )
              ),
            ])
          )
        );
      }
  }
}
