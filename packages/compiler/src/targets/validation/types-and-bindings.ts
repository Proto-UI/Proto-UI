/** Unit type/extern validation and per-body binding, prop, signal, and declaration validation. */
import {
  AUTHORING_PROP_EMPTY_MODES,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
} from '@proto.ui/core/internal';
import { isScalarText } from '@proto.ui/core/value-equality';
import { PREFERENCE_KEYS } from '../../capabilities.ts';
import {
  bitsToNumber,
  INPUT_EVENTS,
  lookupDataType,
  PROTO_TARGETS,
  type AnatomyFamilyIR,
  type Behavior,
  type Binding,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type ExternIR,
  type InputBinding,
  type SourceSpan,
  type ValueType,
} from '../../ir.ts';
import { reject, type BodyFail, type ValidateOptions } from './diagnostic.ts';
import { literalType, validSequence } from './literal.ts';
import {
  isObjectRecord,
  repeatCheck,
  requireBindingRecord,
  sourceSpanOf,
  type Raw,
} from './shape.ts';

export interface UnitValidationContext {
  readonly ir: ComponentIR;
  readonly rootSource: SourceSpan | undefined;
  readonly families: ReadonlyMap<string, AnatomyFamilyIR>;
  readonly partTypes: ReadonlySet<ValueType>;
  readonly keyMap: ReadonlyMap<string, Binding>;
  readonly externs: ReadonlyMap<string, ExternIR>;
  readonly externalCount: number;
  hasRole(family: unknown, role: unknown): boolean;
  dtOf(t?: ValueType): DataType | undefined;
  isText(t: ValueType): boolean;
  checkPrior(t: ValueType, before: number, src: SourceSpan | undefined): void;
  checkBinding(binding: Binding): void;
  uniqueBindings(bindings: readonly Binding[]): ReadonlySet<string>;
  unwrapPres(t: ValueType): ValueType;
}

export interface BodyValidationContext {
  readonly body: ComponentBody;
  readonly bodySource: SourceSpan | undefined;
  readonly fail: BodyFail;
  readonly domainBindings: readonly Binding[];
  readonly bindingIds: ReadonlySet<string>;
  readonly fns: ReadonlyMap<string, Behavior>;
  readonly props: ReadonlyMap<string, InputBinding>;
  readonly sigs: ReadonlyMap<string, Binding>;
  readonly states: ReadonlyMap<string, Binding>;
  readonly captures: ReadonlyMap<string, Binding>;
  readonly ctxs: ReadonlyMap<string, Binding>;
  readonly claimedFams: Set<string>;
  readonly controlledProps: Set<string>;
  behaviorRef(id: string, source: SourceSpan, phase?: Behavior['phase']): Behavior;
  pureRef(id: string, source: SourceSpan, expected?: ValueType): Behavior;
  actionRef(id: string, source: SourceSpan, noParams?: boolean): Behavior;
  sourceOf(id: string): SourceSpan;
}

export function validateTypesAndExterns(
  ir: ComponentIR,
  rootSource: SourceSpan | undefined
): UnitValidationContext {
  const families = new Map((ir.families ?? []).map((f) => [f.id, f]));
  const hasRole = (family: unknown, role: unknown): boolean =>
    families.get(family as string)?.roles.some((item) => item.name === role) ?? false;
  const dtOf = (t?: ValueType) => (t ? lookupDataType(ir.types, t) : undefined);
  const partTypes = new Set<ValueType>();
  const isText = (t: ValueType): boolean => t === 'text' || dtOf(t)?.kind === 'text-literal';
  const checkPrior = (t: ValueType, before: number, src: SourceSpan | undefined): void => {
    if (
      !['bool', 'number', 'text', 'unit', 'tokens'].includes(t) &&
      !lookupDataType(ir.types, t, before)
    ) {
      reject('ir-shape', src, `Invalid or forward type reference ${t}.`);
    }
  };
  const checkBinding = (binding: Binding): void => {
    if (!isObjectRecord(binding)) reject('ir-shape', rootSource, 'Binding must be an object.');
    requireBindingRecord(binding, rootSource, 'Local');
    checkPrior(binding.type, ir.types.length, sourceSpanOf(binding.source) ?? rootSource);
  };
  const uniqueBindings = (bindings: readonly Binding[]): ReadonlySet<string> => {
    const ids = new Set<string>();
    for (const binding of bindings) {
      checkBinding(binding);
      if (ids.has(binding.id))
        reject(
          'ir-shape',
          sourceSpanOf(binding.source) ?? rootSource,
          `Duplicate binding ${binding.id}.`
        );
      ids.add(binding.id);
    }
    return ids;
  };
  ir.types.forEach((dt, i) => {
    if (
      ![
        'presence',
        'record',
        'tagged',
        'text-literal',
        'text-list',
        'number-list',
        'part',
        'parts',
      ].includes(dt.kind)
    )
      reject('ir-shape', dt.source, `Unknown data type ${dt.kind}.`);
    if (dt.kind === 'text-literal' && !isScalarText(dt.value))
      reject('ir-shape', dt.source, 'Invalid text literal type.');
    if (dt.kind === 'presence') checkPrior(dt.value, i, dt.source);
    else if (dt.kind === 'record') {
      const isRepeatedField = repeatCheck();
      for (const f of dt.fields) {
        if (!isScalarText(f.name)) reject('ir-shape', f.source, 'Invalid record field name.');
        if (isRepeatedField(f.name)) reject('ir-shape', dt.source, `Duplicate field ${f.name}.`);
        checkPrior(f.type, i, f.source);
      }
    } else if (dt.kind === 'tagged') {
      if (!isScalarText(dt.discriminant) || !dt.cases.length)
        reject(
          'ir-shape',
          dt.source,
          'A tagged type requires a discriminant and at least one case.'
        );
      const isRepeatedTag = repeatCheck();
      for (const arm of dt.cases) {
        if (!isScalarText(arm.tag)) reject('ir-shape', arm.source, 'Invalid tag text.');
        if (isRepeatedTag(arm.tag)) reject('ir-shape', arm.source, `Duplicate tag ${arm.tag}.`);
        checkPrior(arm.payload, i, arm.source);
        const payload = lookupDataType(ir.types, arm.payload, i);
        if (payload?.kind !== 'record')
          reject('ir-shape', arm.source, `Tagged arm ${arm.tag} requires record payload.`);
        if (payload.fields.some((field) => field.name === dt.discriminant))
          reject(
            'ir-shape',
            arm.source,
            `Payload would overwrite discriminant ${dt.discriminant}.`
          );
      }
    }
    if (
      dt.kind === 'part' ||
      dt.kind === 'parts' ||
      (dt.kind === 'presence'
        ? partTypes.has(dt.value)
        : dt.kind === 'record'
          ? dt.fields.some((f) => partTypes.has(f.type))
          : dt.kind === 'tagged' && dt.cases.some((c) => partTypes.has(c.payload)))
    )
      partTypes.add(`data:${i}`);
  });

  uniqueBindings(ir.externs.map((ext) => ext.binding));
  uniqueBindings(ir.keys.map((key) => key.binding));
  const keyMap = new Map(ir.keys.map((key) => [key.binding.id, key.binding]));
  const externs = new Map(ir.externs.map((ext) => [ext.binding.id, ext]));
  let externalCount = 0;
  for (const ext of ir.externs) {
    uniqueBindings(ext.params);
    if (ext.intrinsic !== undefined) {
      if (ext.intrinsic !== 'delay')
        reject('ir-shape', ext.binding.source, `Unknown intrinsic ${ext.intrinsic}.`);
      if (ext.binding.type !== 'unit' || ext.params.length > 0) {
        const rt = dtOf(ext.binding.type);
        const errArm = rt?.kind === 'tagged' ? rt.cases.find((c) => c.tag === 'err') : undefined;
        const errRec = dtOf(errArm?.payload);
        const errLit =
          errRec?.kind === 'record' ? dtOf(errRec.fields[0]?.type ?? 'unit') : undefined;
        if (
          ext.params.length !== 1 ||
          ext.params[0]!.type !== 'number' ||
          ext.targets.length !== PROTO_TARGETS.length ||
          rt?.kind !== 'tagged' ||
          !errArm ||
          errLit?.kind !== 'text-literal' ||
          errLit.value !== 'invalid-duration'
        ) {
          reject('ir-shape', ext.binding.source, 'Invalid intrinsic delay signature.');
        }
      }
    } else externalCount++;
  }
  const unwrapPres = (t: ValueType): ValueType => {
    const dt = dtOf(t);
    return dt?.kind === 'presence' ? dt.value : t;
  };
  return {
    ir,
    rootSource,
    families,
    partTypes,
    keyMap,
    externs,
    externalCount,
    hasRole,
    dtOf,
    isText,
    checkPrior,
    checkBinding,
    uniqueBindings,
    unwrapPres,
  };
}

export function validateBodyBindings(
  unit: UnitValidationContext,
  body: ComponentBody,
  bodySource: SourceSpan | undefined,
  fail: BodyFail,
  options: ValidateOptions
): BodyValidationContext {
  const { ir, partTypes, keyMap, dtOf, isText, uniqueBindings, unwrapPres } = unit;
  const domainBindings: Binding[] = [];
  const isRepeatedDomain = repeatCheck();
  for (const domain of body.domains ?? []) {
    if (options.realized)
      fail('ir-shape', domain.source, 'Domain declarations must be lowered before realization.');
    if (isRepeatedDomain(domain.kind))
      fail('ir-shape', domain.source, `Duplicate domain ${domain.kind}.`);
    const capabilities = body.capabilities.filter((capability) => capability.kind === domain.kind);
    if (capabilities.length !== 1)
      fail(
        'ir-shape',
        domain.source,
        `Domain ${domain.kind} requires exactly one matching capability.`
      );
    const capability = capabilities[0]!;
    if (
      (capability.kind === 'focus' || capability.kind === 'preferences') &&
      capability.meta?.publish !== undefined
    )
      fail('ir-shape', domain.source, `Domain ${domain.kind} cannot declare its own publisher.`);
    if (domain.kind === 'focus') {
      for (const binding of [domain.focused, domain.focusVisible]) {
        if (binding.type !== 'bool')
          fail('type-mismatch', binding.source, `Focus domain ${binding.id} must be bool.`);
        domainBindings.push(binding);
      }
    } else {
      const isRepeatedKey = repeatCheck();
      if (!domain.entries.length)
        fail('ir-shape', domain.source, 'Preferences domain requires at least one entry.');
      for (const entry of domain.entries) {
        if (!PREFERENCE_KEYS.includes(entry.key as (typeof PREFERENCE_KEYS)[number]))
          fail('ir-shape', entry.binding.source, `Unknown preference ${entry.key}.`);
        if (isRepeatedKey(entry.key))
          fail('ir-shape', entry.binding.source, `Duplicate preference ${entry.key}.`);
        if (entry.binding.type !== 'text')
          fail('type-mismatch', entry.binding.source, `Preference ${entry.key} must be text.`);
        domainBindings.push(entry.binding);
      }
    }
  }
  const bindingIds = uniqueBindings([
    ...body.props,
    ...body.signals,
    ...body.fields.map((f) => f.binding),
    ...domainBindings,
    ...body.consumes.map((c) => c.binding),
    ...body.behaviors.map((b) => b.binding),
  ]);
  const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
  const props = new Map(body.props.map((p) => [p.id, p]));
  const sigs = new Map(body.signals.map((s) => [s.id, s]));
  const states = new Map<string, Binding>();
  const captures = new Map<string, Binding>();
  for (const { kind, binding } of body.fields)
    (kind === 'state' ? states : captures).set(binding.id, binding);
  const ctxs = new Map(body.consumes.map((c) => [c.binding.id, c.binding]));
  const claimedFams = new Set<string>();
  const behaviorRef = (id: string, source: SourceSpan, phase?: Behavior['phase']) => {
    const fn = fns.get(id) ?? fail('unknown-binding', source, `Unknown behavior ${id}.`);
    if (phase && fn.phase !== phase)
      fail('invalid-phase', source, `Behavior ${id} must be ${phase}.`);
    return fn;
  };
  const pureRef = (id: string, source: SourceSpan, expected?: ValueType) => {
    const fn = behaviorRef(id, source, 'pure');
    if (fn.params.length)
      fail('wrong-arity', source, `Pure binding ${id} takes no arguments here.`);
    if (
      expected &&
      fn.binding.type !== expected &&
      !(expected === 'text' && isText(fn.binding.type))
    )
      fail('type-mismatch', source, `Pure binding ${id} must return ${expected}.`);
    return fn;
  };
  const actionRef = (id: string, source: SourceSpan, noParams = false) => {
    const fn = behaviorRef(id, source, 'action');
    if (noParams && fn.params.length)
      fail('wrong-arity', source, `Action ${id} takes no arguments here.`);
    return fn;
  };
  const checkConstraints = (single: boolean, spec: unknown, { name, source }: Binding) => {
    try {
      (single ? validateNumberConstraintsSpec : validateNumberListConstraintsSpec)(spec, name);
    } catch (error) {
      fail('ir-shape', source, (error as Error).message);
    }
  };
  for (const field of body.fields) {
    if (field.kind !== 'state' && field.kind !== 'capture')
      fail('ir-shape', field.binding.source, `Unknown field kind ${field.kind}.`);
    const init = behaviorRef(field.init, field.binding.source, 'init');
    if (init.params.length)
      fail('wrong-arity', field.binding.source, `Initializer ${field.init} takes no arguments.`);
    if (init.binding.type !== field.binding.type)
      fail('type-mismatch', field.binding.source, `Initializer ${field.init} type mismatch.`);
    if (field.constraints !== undefined) {
      const isNum = field.binding.type === 'number';
      const isNumList = dtOf(field.binding.type)?.kind === 'number-list';
      if (field.kind !== 'state' || (!isNum && !isNumList)) {
        fail(
          'type-mismatch',
          field.binding.source,
          `Field ${field.binding.name} constraints require a number or number-list state.`
        );
      }
      checkConstraints(isNum, field.constraints, field.binding);
    }
  }
  for (const context of body.consumes) {
    const key =
      keyMap.get(context.key) ??
      fail('unknown-binding', context.binding.source, `Unknown context key ${context.key}.`);
    if (context.optional) {
      const opt = lookupDataType(ir.types, context.binding.type);
      const arm = (tag: string) => {
        const payload = opt?.kind === 'tagged' && opt.cases.find((c) => c.tag === tag)?.payload;
        const record = payload && lookupDataType(ir.types, payload);
        return record && record.kind === 'record' ? record.fields : undefined;
      };
      const some = arm('some');
      const validOption =
        opt?.kind === 'tagged' &&
        opt.discriminant === 'kind' &&
        opt.cases.length === 2 &&
        arm('none')?.length === 0 &&
        some?.length === 1 &&
        some[0]!.name === 'value' &&
        some[0]!.type === key.type;
      if (!validOption)
        fail(
          'type-mismatch',
          context.binding.source,
          `Optional context ${context.binding.id} must have Option<${key.type}> type.`
        );
    } else if (key.type !== context.binding.type) {
      fail('type-mismatch', context.binding.source, `Context ${context.binding.id} type mismatch.`);
    }
  }
  for (const provided of body.provides) {
    const key =
      keyMap.get(provided.key) ??
      fail('unknown-binding', provided.source, `Unknown context key ${provided.key}.`);
    if (partTypes.has(pureRef(provided.fn, provided.source, key.type).binding.type))
      fail('type-mismatch', provided.source, 'Context provider cannot expose part.');
  }
  const sourceOf = (id: string): SourceSpan => fns.get(id)?.binding.source ?? body.source;
  for (const projection of body.projections) {
    const fn = pureRef(projection.fn, sourceOf(projection.fn));
    if (partTypes.has(fn.binding.type))
      fail(
        'type-mismatch',
        fn.binding.source,
        `Public projection ${projection.name} cannot expose part.`
      );
  }
  for (const action of body.actions) {
    const fn = actionRef(action.fn, sourceOf(action.fn));
    if (partTypes.has(fn.binding.type) || fn.params.some((p) => partTypes.has(p.type)))
      fail('type-mismatch', fn.binding.source, `Public action ${action.name} cannot expose part.`);
  }
  for (const created of body.created) actionRef(created, sourceOf(created), true);
  for (const behavior of body.behaviors)
    for (const dependency of behavior.dependencies) {
      if (!bindingIds.has(dependency) || sigs.has(dependency))
        fail('unknown-binding', behavior.binding.source, `Unknown dependency ${dependency}.`);
    }

  if (body.connections && !body.connections.length)
    fail('ir-shape', body.source, 'Omit connections when empty.');

  for (const p of body.props) {
    if (partTypes.has(p.type))
      fail('type-mismatch', p.source, `Public prop ${p.name} cannot expose part.`);
    if (
      p.options !== undefined &&
      (unwrapPres(p.type) !== 'text' || !validSequence(p.options) || !p.options.length)
    )
      fail('ir-shape', p.source, `Invalid enum options for ${p.name}.`);
    const unwrappedPropType = unwrapPres(p.type);
    const isNumProp = unwrappedPropType === 'number';
    const isNumListProp = dtOf(unwrappedPropType)?.kind === 'number-list';
    if (p.constraints !== undefined) {
      if (!isNumProp && !isNumListProp) {
        fail(
          'type-mismatch',
          p.source,
          `Prop ${p.name} constraints require a number or number-list prop.`
        );
      }
      checkConstraints(isNumProp, p.constraints, p);
    }
    const defaultType = p.default === undefined ? undefined : literalType(p.default);
    if (p.empty !== undefined) {
      if (!(AUTHORING_PROP_EMPTY_MODES as readonly string[]).includes(p.empty)) {
        fail('ir-shape', p.source, `Invalid empty policy ${String(p.empty)} for ${p.name}.`);
      }
      if (
        p.controlMode === 'fixed-instance' ||
        body.controlled?.some((pair) => pair.prop === p.id && pair.local === undefined)
      )
        fail('ir-shape', p.source, `Fixed-instance prop ${p.name} cannot declare empty.`);
      if (p.default === undefined && dtOf(p.type)?.kind !== 'presence') {
        fail('ir-shape', p.source, `Prop ${p.name} with empty: 'fallback' requires a default.`);
      }
      if (p.default !== undefined && !defaultType)
        fail('ir-shape', p.source, `Invalid default literal for ${p.name}.`);
      const bits =
        p.default?.kind === 'number'
          ? [p.default.bits]
          : p.default?.kind === 'numbers'
            ? p.default.values
            : [];
      if (bits.some((value) => !Number.isFinite(bitsToNumber(value))))
        fail(
          'ir-shape',
          p.source,
          `Prop ${p.name} with empty: 'fallback' requires a finite default.`
        );
    }
    if (p.default !== undefined) {
      const actual = defaultType;
      if (!actual) fail('ir-shape', p.source, `Invalid default literal for ${p.name}.`);
      const type = dtOf(p.type);
      const matchesDefault =
        type?.kind === 'text-literal'
          ? p.default.kind === 'text' && type.value === p.default.value
          : type?.kind === 'text-list'
            ? p.default.kind === 'texts'
            : type?.kind === 'number-list'
              ? p.default.kind === 'numbers'
              : p.type === actual;
      if (!matchesDefault) fail('type-mismatch', p.source, 'Default value mismatch.');
      if (p.options && p.default.kind === 'text' && !p.options.includes(p.default.value))
        fail('ir-shape', p.source, `Invalid enum default ${p.default.value}.`);
      if (p.constraints !== undefined) {
        const err =
          p.default.kind === 'number'
            ? numberConstraintViolation(bitsToNumber(p.default.bits), p.constraints)
            : p.default.kind === 'numbers' &&
              numberListConstraintViolation(p.default.values.map(bitsToNumber), p.constraints);
        if (err) fail('ir-shape', p.source, `Invalid constrained default for ${p.name}: ${err}.`);
      }
    }
  }
  for (const s of body.signals)
    if (partTypes.has(s.type))
      fail('type-mismatch', s.source, `Public signal ${s.name} cannot expose part.`);
  // One runtime expose registry holds every public name: projections, actions, events and handle commands.
  const isRepeatedName = repeatCheck();
  const commands = body.capabilities.flatMap(({ kind, meta, source }) =>
    (kind === 'focus'
      ? ['command', 'blurCommand']
      : kind === 'file-picker' || kind === 'text-control'
        ? ['reset']
        : []
    ).flatMap((key) => (meta && key in meta ? [{ name: (meta as Raw)[key], source }] : []))
  );
  for (const { name, source } of [
    ...[...body.projections, ...body.actions].map(({ name, fn }) => ({
      name,
      source: sourceOf(fn),
    })),
    ...body.signals,
    ...commands,
  ]) {
    if (typeof name !== 'string' || !name || isRepeatedName(name))
      fail('ir-shape', source, `Exposed name ${JSON.stringify(name)} is empty or not unique.`);
  }
  for (const obs of body.observers ?? []) {
    if (!obs.watched.length)
      fail('ir-shape', obs.source, 'Observer requires at least one watched binding.');
    for (const watched of obs.watched) behaviorRef(watched, obs.source, 'pure');
    actionRef(obs.fn, obs.source, true);
  }
  for (const c of body.connections ?? []) {
    if (!INPUT_EVENTS.includes(c.event))
      fail('ir-shape', c.source, `Unknown input event ${c.event}.`);
    actionRef(c.fn, c.source);
    if (c.response) behaviorRef(c.response.when, c.source, 'pure');
  }
  for (const id of body.unmounted ?? []) actionRef(id, sourceOf(id), true);
  const controlledProps = new Set<string>();
  for (const pair of body.controlled ?? []) {
    const prop =
      props.get(pair.prop) ??
      fail('unknown-binding', pair.source, `Unknown controlled prop ${pair.prop}.`);
    if (!sigs.has(pair.signal))
      fail('unknown-binding', pair.source, `Unknown controlled signal ${pair.signal}.`);
    controlledProps.add(pair.prop);
    if (pair.local !== undefined) {
      const st =
        states.get(pair.local) ??
        fail('unknown-binding', pair.source, `Unknown controlled state ${pair.local}.`);
      if (st.type !== unwrapPres(prop.type))
        fail('type-mismatch', pair.source, `Controlled state ${pair.local} type mismatch.`);
      if (prop.controlMode === 'fixed-instance')
        fail('ir-shape', pair.source, 'Fixed-instance controlled prop cannot declare local state.');
    } else if (prop.controlMode === 'dynamic') {
      fail('ir-shape', pair.source, 'Dynamic controlled prop requires local state.');
    }
  }
  return {
    body,
    bodySource,
    fail,
    domainBindings,
    bindingIds,
    fns,
    props,
    sigs,
    states,
    captures,
    ctxs,
    claimedFams,
    controlledProps,
    behaviorRef,
    pureRef,
    actionRef,
    sourceOf,
  };
}
