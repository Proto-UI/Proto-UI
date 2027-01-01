/** Native input and host value admission shared by the TypeScript language paths. */
import ts from 'typescript';
import type { NameAllocator } from './names.ts';
import type { BodyAnalysis } from '../middle.ts';
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import {
  inputShape,
  lookupDataType,
  numberBits,
  type Behavior,
  type ComponentBody,
  type EventConnection,
  type ComponentIR,
  type InputBinding,
  type ValueType,
} from '../ir.ts';
import {
  call,
  factory as f,
  identifier as id,
  literalNode,
  member,
  property,
} from './typescript-ast.ts';
import { tsBlock, tsParam, tsVariable } from './typescript-flow.ts';

export const SCALAR_READ: Readonly<Record<string, string>> = {
  bool: 'readBool',
  number: 'readNumber',
  unit: 'readUnit',
  text: 'readText',
  tokens: 'readTokens',
};
type Support = (name: string) => ts.Expression;
type ReadNested = (type: ValueType, raw: ts.Expression, origin: ts.Expression) => ts.Expression;
const str = f.createStringLiteral;
const array = (values: readonly string[]) =>
  f.createArrayLiteralExpression(values.map((value) => str(value)));
const arrow = (parameter: string, body: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [tsParam(parameter)], undefined, undefined, body);
const eq = (a: ts.Expression, b: ts.Expression) => f.createStrictEquality(a, b);
const freeze = (value: ts.Expression) => call(member(id('Object'), 'freeze'), [value]);
const record = (fields: readonly ts.ObjectLiteralElementLike[]) =>
  f.createObjectLiteralExpression(fields);
const cond = (test: ts.Expression, yes: ts.Expression, no: ts.Expression) =>
  f.createConditionalExpression(test, undefined, yes, undefined, no);

export function constraintLiteral(
  constraints: NumberConstraints | NumberListConstraints
): ts.ObjectLiteralExpression {
  const entries: ts.PropertyAssignment[] = [];
  if (constraints.integer !== undefined)
    entries.push(property('integer', constraints.integer ? f.createTrue() : f.createFalse()));
  if (constraints.min !== undefined)
    entries.push(
      property('min', literalNode({ kind: 'number', bits: numberBits(constraints.min) }))
    );
  if (constraints.max !== undefined)
    entries.push(
      property('max', literalNode({ kind: 'number', bits: numberBits(constraints.max) }))
    );
  if (constraints.step !== undefined)
    entries.push(
      property('step', literalNode({ kind: 'number', bits: numberBits(constraints.step) }))
    );
  if (constraints.stepBase !== undefined)
    entries.push(
      property('stepBase', literalNode({ kind: 'number', bits: numberBits(constraints.stepBase) }))
    );
  if ('sorted' in constraints && constraints.sorted !== undefined)
    entries.push(property('sorted', str(constraints.sorted)));
  if ('unique' in constraints && constraints.unique !== undefined)
    entries.push(property('unique', constraints.unique ? f.createTrue() : f.createFalse()));
  if ('minLength' in constraints && constraints.minLength !== undefined)
    entries.push(property('minLength', f.createNumericLiteral(constraints.minLength)));
  if ('maxLength' in constraints && constraints.maxLength !== undefined)
    entries.push(property('maxLength', f.createNumericLiteral(constraints.maxLength)));
  return record(entries);
}

/** Synchronous projection and Context consumers must not see a partially patched host prop set. */
export function projectsInputs(body: ComponentBody, facts: BodyAnalysis): boolean {
  const readsInputs = ({ fn }: { readonly fn: string }) => facts.behaviors.get(fn)!.readsInputs;
  return (
    body.props.length > 1 && (body.projections.some(readsInputs) || body.provides.some(readsInputs))
  );
}

/** Compare only the mode. A supplied value may change throughout the instance. */
export function fixedInputCheck(
  inputs: readonly InputBinding[],
  component: string,
  error: ts.Expression
) {
  const kind = (side: string, name: string) => member(member(id(side), name), 'kind');
  return f.createArrowFunction(
    undefined,
    undefined,
    [tsParam('$before'), tsParam('$after')],
    undefined,
    undefined,
    tsBlock(
      inputs.map(({ name }) =>
        f.createIfStatement(
          f.createStrictInequality(kind('$before', name), kind('$after', name)),
          f.createThrowStatement(
            f.createNewExpression(error, undefined, [
              str('the same input presence for this instance'),
              str(`${component}.${name}`),
            ])
          )
        )
      )
    )
  );
}

/** Read and validate a value, not a framework-specific declaration. */
export function lowerReadValue(
  ir: Pick<ComponentIR, 'types'>,
  support: Support,
  type: ValueType,
  raw: ts.Expression,
  origin: ts.Expression,
  options?: readonly string[],
  trusted = false,
  readNested?: ReadNested,
  constraints?: NumberConstraints | NumberListConstraints
): ts.Expression {
  const invoke = (name: string, args: readonly ts.Expression[]) => call(support(name), args);
  const readEnum = (value: ts.Expression, choices: readonly string[]) =>
    invoke('readEnum', [value, array(choices), origin]);
  if (options) return readEnum(raw, options);
  if (type === 'number' && constraints)
    return invoke('readConstrainedNumber', [raw, constraintLiteral(constraints), origin]);
  if (SCALAR_READ[type])
    return trusted && (type === 'bool' || type === 'number')
      ? raw
      : invoke(SCALAR_READ[type]!, [raw, origin]);
  const data = lookupDataType(ir.types, type);
  if (!data) return raw;
  if (data.kind === 'text-list') return invoke('readTextList', [raw, origin]);
  if (data.kind === 'number-list')
    return constraints
      ? invoke('readConstrainedNumberList', [raw, constraintLiteral(constraints), origin])
      : invoke('readNumberList', [raw, origin]);
  if (data.kind === 'plain') return invoke('readPlain', [raw, origin]);
  if (data.kind === 'text-literal') return trusted ? raw : readEnum(raw, [data.value]);
  const own = (name: string) => invoke('ownMember', [id('o'), str(name), origin]);
  const wrap = (body: ts.Expression | ts.Block) =>
    call(arrow('o', body), [invoke('readObject', [raw, origin])]);
  const childOrigin = (name: string) =>
    f.createBinaryExpression(origin, ts.SyntaxKind.PlusToken, str(`.${name}`));
  const read = readNested ?? ((t, v, o) => lowerReadValue(ir, support, t, v, o));
  if (data.kind === 'optional')
    return cond(eq(raw, id('undefined')), id('undefined'), read(data.value, raw, origin));
  if (data.kind === 'nullable')
    return cond(eq(raw, f.createNull()), f.createNull(), read(data.value, raw, origin));
  const fields = (items: readonly { name: string; type: ValueType; optional?: true }[]) =>
    items.map((item) => {
      const entry = property(item.name, read(item.type, own(item.name), childOrigin(item.name)));
      return item.optional
        ? f.createSpreadAssignment(
            cond(
              call(member(id('Object'), 'hasOwn'), [id('o'), str(item.name)]),
              record([entry]),
              record([])
            )
          )
        : entry;
    });
  if (data.kind === 'presence')
    return wrap(
      cond(
        eq(readEnum(own('kind'), ['omitted', 'present']), str('omitted')),
        support('omittedInput'),
        invoke('presentInput', [read(data.value, own('value'), childOrigin('value'))])
      )
    );
  if (data.kind === 'record') return wrap(freeze(record(fields(data.fields))));
  if (data.kind !== 'tagged') return raw;
  const arms = data.cases.map((arm) => {
    const payload = lookupDataType(ir.types, arm.payload);
    return f.createCaseClause(str(arm.tag), [
      f.createReturnStatement(
        freeze(
          record([
            property(
              data.discriminant,
              f.createAsExpression(str(arm.tag), f.createTypeReferenceNode('const'))
            ),
            ...(payload?.kind === 'record' ? fields(payload.fields) : []),
          ])
        )
      ),
    ]);
  });
  return wrap(
    tsBlock([
      f.createSwitchStatement(
        readEnum(
          own(data.discriminant),
          data.cases.map((arm) => arm.tag)
        ),
        f.createCaseBlock(arms)
      ),
    ])
  );
}

/** The middle end groups all dynamic locals, including transitive co-writes. */
export function inputCell(facts: BodyAnalysis) {
  const first = facts.inputPublication.controlled[0];
  return first && facts.publicationCells.find((keys) => keys.includes(first.local));
}

/** Group by local so two legal owners of the same field retain declaration order. */
export function controlledInputs(body: ComponentBody, facts: BodyAnalysis) {
  const byLocal = new Map<string, string[]>();
  for (const { local, prop } of facts.inputPublication.controlled) {
    const names = byLocal.get(local) ?? [];
    names.push(body.props.find((p) => p.id === prop)!.name);
    byLocal.set(local, names);
  }
  return byLocal;
}

/** Fold the checked input publication in declaration order. Withdrawal retains
 * the local. An unrelated prop update does not replay an unchanged owner value. */
export function controlledValue(
  names: readonly string[],
  before: ts.Expression,
  after: ts.Expression,
  local: ts.Expression,
  same: (left: ts.Expression, right: ts.Expression) => ts.Expression
) {
  for (const name of names) {
    const prior = member(before, name),
      next = member(after, name);
    const value = member(next, 'value');
    const changed = f.createLogicalOr(
      eq(member(prior, 'kind'), str('omitted')),
      f.createLogicalNot(same(member(prior, 'value'), value))
    );
    local = cond(
      f.createLogicalAnd(eq(member(next, 'kind'), str('present')), changed),
      value,
      local
    );
  }
  return local;
}

export function inputSelector(
  names: readonly string[],
  same: (left: ts.Expression, right: ts.Expression) => ts.Expression
) {
  const args = ['$before', '$after', '$local'];
  return f.createArrowFunction(
    undefined,
    undefined,
    args.map((name) => tsParam(name)),
    undefined,
    undefined,
    controlledValue(names, id('$before'), id('$after'), id('$local'), same)
  );
}

/** The checked input contract decides missing/default/presence/enum behavior.
 * A host declares whether absence is observable as a missing own property. */
export function lowerInputRead(
  ir: Pick<ComponentIR, 'types'>,
  input: InputBinding,
  raw: ts.Expression,
  origin: ts.Expression,
  support: Support,
  trusted: boolean,
  absence: 'own-property' | 'defined-value',
  own?: ts.Expression,
  readInner: (
    type: ValueType,
    value: ts.Expression,
    origin: ts.Expression,
    options: readonly string[] | undefined,
    trusted: boolean,
    constraints?: NumberConstraints | NumberListConstraints
  ) => ts.Expression = (type, value, label, options, trust, constraints) =>
    lowerReadValue(ir, support, type, value, label, options, trust, undefined, constraints),
  prev?: ts.Expression,
  choices?: ts.Expression
): ts.Expression {
  const { inner, presence } = inputShape(ir, input);
  const schema = lookupDataType(ir.types, inner);
  const checkedRecord = (value: ts.Expression) =>
    schema?.kind === 'record'
      ? call(support('readObject'), [value, origin, array(schema.fields.map(({ name }) => name))])
      : value;
  if (input.empty) {
    const check =
      absence === 'defined-value'
        ? f.createAsExpression(raw, f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword))
        : raw;
    const present = own ?? f.createStrictInequality(check, id('undefined'));
    const last = prev ? call(support('prevProp'), [prev, str(input.name)]) : id('undefined');
    if (input.empty === 'accept') {
      const value = call(support('readNullableNumber'), [
        present,
        raw,
        presence && prev ? call(support('acceptedInput'), [last]) : last,
        input.default ? literalNode(input.default) : id('undefined'),
      ]);
      return presence ? call(support('recoveredInput'), [value]) : value;
    }
    const kind = schema?.kind;
    // The schema is static. Keep range, step and ordering checks out of unconstrained bundles.
    let reader = 'readFallbackText';
    if (input.options) reader = 'readFallbackEnum';
    else if (inner === 'bool') reader = 'readFallbackBool';
    else if (inner === 'number')
      reader = input.constraints ? 'readFallbackNumber' : 'readFallbackFinite';
    else if (kind === 'text-list') reader = 'readFallbackTextList';
    else if (kind === 'number-list')
      reader = input.constraints ? 'readFallbackNumberList' : 'readFallbackFiniteList';
    else if (kind === 'record') reader = 'readFallbackRecord';
    const value = call(support(reader), [
      present,
      raw,
      presence && prev ? call(support('acceptedInput'), [last]) : last,
      input.default ? literalNode(input.default) : id('undefined'),
      ...(input.options ? [choices ?? array(input.options)] : []),
      ...(input.constraints ? [constraintLiteral(input.constraints)] : []),
      ...(kind === 'record'
        ? [arrow('v', readInner(inner, checkedRecord(id('v')), origin, undefined, false))]
        : []),
    ]);
    return presence ? call(support('recoveredInput'), [value]) : value;
  }
  const trustScalar =
    trusted &&
    !input.constraints &&
    (inner === 'bool' ||
      inner === 'number' ||
      lookupDataType(ir.types, inner)?.kind === 'text-literal');
  const valid = trustScalar && !input.options;
  const checked = checkedRecord(raw);
  const value = choices
    ? call(support('readEnum'), [raw, choices, origin])
    : readInner(inner, checked, origin, input.options, valid, input.constraints);
  // Own-property hosts keep their existing trusted ABI; defined-value hosts only
  // bypass scalar validation when a trusted scalar was actually declared.
  if (
    !presence &&
    !input.constraints &&
    (absence === 'own-property' ? trusted && (!own || input.default === undefined) : valid)
  )
    return value;
  const missing = () => call(support('missingInput'), [origin]);
  // The absence test widens its operand to unknown, which does not narrow a trusted value.
  const presentValue =
    own && valid
      ? f.createBinaryExpression(raw, ts.SyntaxKind.QuestionQuestionToken, missing())
      : valid && !own && absence === 'defined-value'
        ? f.createNonNullExpression(value)
        : value;
  const present = presence ? call(support('presentInput'), [presentValue]) : presentValue;
  const omitted = presence
    ? support('omittedInput')
    : input.default
      ? literalNode(input.default)
      : missing();
  // A host cannot supply undefined as a value of an optional input: it means omitted.
  if (own && !presence) return cond(own, present, omitted);
  const check =
    absence === 'defined-value'
      ? f.createAsExpression(raw, f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword))
      : raw;
  return cond(eq(check, id('undefined')), omitted, present);
}

/** One owner samples each scope and event independently. Keep every registration in order. */
export function domInputGroups(connections: readonly EventConnection[]) {
  const groups = new Map<string, EventConnection[]>();
  for (const c of connections) {
    const key = c.scope ? `global:${c.event}` : c.event;
    const group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }
  return groups;
}

/** Capture the union of transitive reads before the first observable native getter. */
export function responseSnapshot(
  scope: NameAllocator,
  before: ts.Statement[],
  predicates: readonly Behavior[],
  analysis: BodyAnalysis,
  read: (key: string) => ts.Expression,
  inputs?: () => ts.Statement,
  captures?: ReadonlyMap<string, readonly string[]>
) {
  const values = new Map<string, ts.Identifier>();
  for (const {
    binding: { id: key },
  } of predicates) {
    const facts = analysis.behaviors.get(key)!;
    if (facts.readsInputs && inputs) {
      before.push(inputs());
      inputs = undefined;
    }
    for (const dep of captures?.get(key) ?? facts.reads) {
      if (values.has(dep)) continue;
      const name = scope.take('snap');
      before.push(tsVariable(name, read(dep)));
      values.set(dep, id(name));
    }
  }
  return values;
}

export function lowerDomConnection(
  group: readonly EventConnection[],
  scope: NameAllocator,
  root: ts.Expression,
  signal: ts.Expression,
  elements: Support,
  functions: ReadonlyMap<string, Behavior>,
  dispatch: (fn: string, args: readonly ts.Expression[]) => ts.Expression,
  responses: (
    predicates: readonly Behavior[],
    args: (fn: Behavior) => readonly ts.Identifier[],
    before: ts.Statement[]
  ) => ts.Expression[],
  owns?: (event: ts.Expression) => ts.Expression
) {
  const { event, scope: target } = group[0]!;
  const sample = id(scope.take('sample'));
  const steps: ts.Statement[] = [];
  const stop = () => f.createIfStatement(member(signal, 'aborted'), f.createReturnStatement());
  if (owns)
    steps.push(
      f.createIfStatement(f.createLogicalNot(owns(sample)), f.createReturnStatement()),
      stop()
    );
  const payload = group.some((c) => c.payload);
  const facts = payload ? [id(scope.take('facts'))] : [];
  const args = (fn: Behavior) => (fn.params.length ? facts : []);
  const predicates = group.flatMap((c) => (c.response ? [functions.get(c.response.when)!] : []));
  const tests = predicates.length ? responses(predicates, args, steps) : [];
  if (payload) {
    const read = elements(
      event.startsWith('key.')
        ? 'keyFacts'
        : event === 'press.commit'
          ? 'pressCommitFacts'
          : 'pointerFacts'
    );
    steps.push(tsVariable(facts[0]!, call(read, [sample])), stop());
  }
  // An earlier registration may throw or retire its view. Keep the DOM's per-listener
  // error reporting and skip later deliveries once the original signal is aborted.
  function isolated(statement: ts.Statement) {
    const error = scope.take('error');
    steps.push(
      f.createTryStatement(
        tsBlock([statement]),
        f.createCatchClause(
          error,
          tsBlock([
            f.createExpressionStatement(call(member(id('globalThis'), 'reportError'), [id(error)])),
          ])
        ),
        undefined
      ),
      stop()
    );
  }
  if (tests.length) {
    // Evaluate all predicates. Only the native cancellation is coalesced.
    const decisions =
      tests.length === 1
        ? tests
        : tests.map((test) => {
            const name = scope.take('prevent');
            steps.push(tsVariable(name, test));
            return id(name);
          });
    const cancel = f.createIfStatement(
      f.createLogicalAnd(
        decisions.reduce((a, b) => f.createLogicalOr(a, b)),
        member(sample, 'cancelable')
      ),
      tsBlock([stop(), f.createExpressionStatement(call(member(sample, 'preventDefault')))])
    );
    if (group.length === 1) steps.push(cancel, stop());
    else isolated(cancel);
  }
  for (const [index, { fn }] of group.entries()) {
    const action = f.createExpressionStatement(dispatch(fn, args(functions.get(fn)!)));
    if (index === group.length - 1) steps.push(action);
    else isolated(action);
  }
  const handler = f.createArrowFunction(
    undefined,
    undefined,
    payload || tests.length || owns ? [tsParam(sample.text)] : [],
    undefined,
    undefined,
    tsBlock(steps)
  );
  if (event.startsWith('press.')) return { phase: event.slice(6), handler };
  const global = target === 'global';
  const listener = global
    ? f.createPropertyAccessChain(
        member(member(root, 'ownerDocument'), 'defaultView'),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        'addEventListener'
      )
    : member(root, 'addEventListener');
  const options = [property('signal', signal)];
  if (global && (event === 'pointer.enter' || event === 'pointer.leave'))
    options.push(property('capture', f.createTrue()));
  const nativeEvent = event.startsWith('host:')
    ? event.slice('host:'.length)
    : event.replace('.', '');
  const parameters = [str(nativeEvent), handler, record(options)];
  return {
    listen: f.createExpressionStatement(
      global
        ? f.createCallChain(listener, undefined, undefined, parameters)
        : call(listener, parameters)
    ),
  };
}
